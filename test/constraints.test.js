'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  isConstraintFile,
  parseConstraintFile,
  ConstraintIndex,
  formatConstraintSummary,
  formatConstraintMarkdown,
} = require('../src/constraints');

function assertExactPortOffsets(text, parsed) {
  assert.ok(Array.isArray(parsed.portRefs));
  for (const ref of parsed.portRefs) {
    assert.equal(text.slice(ref.start, ref.end), ref.name,
      `portRef offset mismatch for ${ref.name}: got "${text.slice(ref.start, ref.end)}"`);
    assert.ok(ref.statementStart <= ref.start && ref.end <= ref.statementEnd,
      `portRef ${ref.name} outside statement range`);
    assert.equal(ref.path, parsed.path);
    assert.equal(ref.kind, parsed.kind);
  }
}

test('isConstraintFile recognizes all supported extensions case-insensitively', () => {
  for (const p of [
    'pins.xdc', 'a/b/TOP.XDC',
    'timing.sdc', 'synth.fdc', 'impl.ndc',
    'board.lpf', 'legacy.PRF',
    'io.pdc', 'dir/CORE.PDC',
  ]) {
    assert.equal(isConstraintFile(p), true, p);
  }
  for (const p of [
    'top.v', 'top.sv', 'top.vhd', 'top.vhdl', 'proj.xpr', 'notes.xdc.bak', 'README.md', '',
  ]) {
    assert.equal(isConstraintFile(p), false, p);
  }
});

test('parseConstraintFile handles XDC single set_property, -dict, multiline backslash, buses, and create_clock', () => {
  const filePath = 'C:/proj/pins.xdc';
  const text = [
    '# 系统时钟约束与管脚分配',
    'set_property PACKAGE_PIN A1 [get_ports sys_clk]',
    'set_property IOSTANDARD LVCMOS33 [get_ports -quiet "sys_clk"]',
    'set_property -dict { \\',
    '  PACKAGE_PIN B2 \\',
    '  IOSTANDARD  LVCMOS25 \\',
    '  PULLUP      true \\',
    '  DRIVE       8 \\',
    '  SLEW        FAST \\',
    '} [get_ports { \\',
    '  rst_n \\',
    '}]',
    'set_property PACKAGE_PIN C1 [get_ports {led[0]}]',
    'set_property PACKAGE_PIN C2 [get_ports led[1]]',
    'set_property IOSTANDARD LVCMOS33 [get_ports {led[0] led[1]}]',
    'set_property DIFF_TERM TRUE [get_ports diff_p[*]]',
    'set_property \\',
    '  PACKAGE_PIN D4 \\',
    '  [get_ports btn_in]',
    'create_clock -period 10.000 -name sys_clk -waveform {0 5} [get_ports sys_clk]',
    'create_clock -period 8 [get_ports clk_125m]',
    'create_generated_clock -name div_clk -source [get_ports sys_clk] -divide_by 2 [get_ports clk_out]',
  ].join('\r\n');

  const parsed = parseConstraintFile(filePath, text);
  assert.equal(parsed.path, filePath);
  assert.equal(parsed.kind, 'xdc');
  assert.ok(parsed.banks instanceof Map);
  assert.equal(parsed.banks.size, 0);
  assertExactPortOffsets(text, parsed);

  const sysPin = parsed.entries.find(e => e.baseName === 'sys_clk' && e.type === 'pin');
  assert.equal(sysPin?.pin, 'A1');

  const sysIo = parsed.entries.find(e => e.baseName === 'sys_clk' && e.type === 'io');
  assert.equal(sysIo?.iostd, 'LVCMOS33');

  const rstEntry = parsed.entries.find(e => e.baseName === 'rst_n');
  assert.equal(rstEntry?.type, 'pin');
  assert.equal(rstEntry?.pin, 'B2');
  assert.equal(rstEntry?.iostd, 'LVCMOS25');
  assert.equal(rstEntry?.attrs.PULLUP, 'true');
  assert.equal(rstEntry?.attrs.DRIVE, '8');
  assert.equal(rstEntry?.attrs.SLEW, 'FAST');

  const ledRefs = parsed.portRefs.filter(r => r.baseName === 'led');
  assert.equal(ledRefs.length, 4);
  assert.deepEqual(ledRefs.map(r => r.indexText), ['[0]', '[1]', '[0]', '[1]']);

  const wildRef = parsed.portRefs.find(r => r.name === 'diff_p[*]');
  assert.equal(wildRef?.baseName, 'diff_p');
  assert.equal(wildRef?.indexText, '[*]');

  const btnEntry = parsed.entries.find(e => e.baseName === 'btn_in');
  assert.equal(btnEntry?.pin, 'D4');

  const clk100 = parsed.entries.find(e => e.baseName === 'sys_clk' && e.type === 'clock');
  assert.equal(clk100?.clockName, 'sys_clk');
  assert.equal(clk100?.period, '10.000 ns');
  assert.equal(clk100?.freqMHz, '100 MHz');

  const clk125 = parsed.entries.find(e => e.baseName === 'clk_125m' && e.type === 'clock');
  assert.equal(clk125?.period, '8 ns');
  assert.equal(clk125?.freqMHz, '125 MHz');

  const genRef = parsed.entries.find(e => e.baseName === 'sys_clk' && e.type === 'ref');
  assert.equal(genRef?.clockName, 'div_clk');
  const genOut = parsed.entries.find(e => e.baseName === 'clk_out' && e.type === 'clock');
  assert.equal(genOut?.clockName, 'div_clk');
});

test('parseConstraintFile handles SDC/FDC/NDC clocks, IO delays, and timing exceptions', () => {
  for (const ext of ['sdc', 'fdc', 'ndc']) {
    const filePath = `/proj/timing.${ext}`;
    const text = [
      'create_clock -name core_clk -period 20.0 [get_ports core_clk]',
      'set_input_delay -clock [get_clocks core_clk] -max 2.5 [get_ports {data_in[0] data_in[1]}]',
      'set_output_delay -clock core_clk 1.25 [get_ports data_out]',
      'set_false_path -from [get_ports async_rst] -to [get_ports status_led]',
      'set_max_delay 6.5 -from [get_ports src_a] -to [get_ports dst_b]',
      'set_min_delay 0.5 -from [get_ports src_a] -to [get_ports dst_b]',
      'set_multicycle_path -setup 2 -from [get_ports slow_en]',
    ].join('\n');

    const parsed = parseConstraintFile(filePath, text);
    assert.equal(parsed.kind, 'sdc');
    assertExactPortOffsets(text, parsed);

    const clk = parsed.entries.find(e => e.baseName === 'core_clk' && e.type === 'clock');
    assert.equal(clk?.clockName, 'core_clk');
    assert.equal(clk?.freqMHz, '50 MHz');

    const inDelays = parsed.entries.filter(e => e.baseName === 'data_in' && e.type === 'delay');
    assert.equal(inDelays.length, 2);
    assert.equal(inDelays[0].delayKind, 'input');
    assert.equal(inDelays[0].delay, '2.5');
    assert.equal(inDelays[0].clockName, 'core_clk');

    const outDelay = parsed.entries.find(e => e.baseName === 'data_out' && e.type === 'delay');
    assert.equal(outDelay?.delayKind, 'output');
    assert.equal(outDelay?.delay, '1.25');
    assert.equal(outDelay?.clockName, 'core_clk');

    assert.ok(parsed.portRefs.some(r => r.baseName === 'async_rst'));
    assert.ok(parsed.portRefs.some(r => r.baseName === 'status_led'));
    assert.ok(parsed.portRefs.some(r => r.baseName === 'slow_en'));
    assert.ok(parsed.entries.some(e => e.baseName === 'src_a' && e.delayKind === 'max' && e.delay === '6.5'));
    assert.ok(parsed.entries.some(e => e.baseName === 'dst_b' && e.delayKind === 'min' && e.delay === '0.5'));
  }
});

test('parseConstraintFile handles LPF/PRF comments, LOCATE COMP, IOBUF PORT, and FREQUENCY units', () => {
  const filePath = '/proj/board.lpf';
  const text = [
    '# Hash comment',
    '// Double-slash comment',
    '/* Block comment with ; and "ignored_port" and',
    '   LOCATE COMP "fake_pin" SITE "Z9"; */',
    'LOCATE COMP "clk_in" SITE "P1"; // trailing comment',
    'LOCATE COMP "led[0]" SITE "E2";',
    'IOBUF PORT "clk_in" IO_TYPE=LVCMOS33 PULLMODE=UP DRIVE=8 SLEW=FAST;',
    'IOBUF PORT "led[0]" IO_TYPE = LVCMOS25;',
    'FREQUENCY PORT "clk_in" 100.000000 MHz;',
    'FREQUENCY PORT "fast_clk" 1.25 GHz;',
    'FREQUENCY NET "slow_clk" 500 kHz;',
    'FREQUENCY PORT "tick_clk" 25000000 Hz;',
  ].join('\n');

  const parsed = parseConstraintFile(filePath, text);
  assert.equal(parsed.kind, 'lpf');
  assertExactPortOffsets(text, parsed);
  assert.equal(parsed.portRefs.some(r => r.name === 'fake_pin'), false);
  assert.equal(parsed.portRefs.some(r => r.name === 'ignored_port'), false);

  const clkPin = parsed.entries.find(e => e.baseName === 'clk_in' && e.type === 'pin');
  assert.equal(clkPin?.pin, 'P1');

  const clkIo = parsed.entries.find(e => e.baseName === 'clk_in' && e.type === 'io');
  assert.equal(clkIo?.iostd, 'LVCMOS33');
  assert.equal(clkIo?.attrs.PULLMODE, 'UP');
  assert.equal(clkIo?.attrs.DRIVE, '8');
  assert.equal(clkIo?.attrs.SLEW, 'FAST');

  const ledIo = parsed.entries.find(e => e.baseName === 'led' && e.type === 'io');
  assert.equal(ledIo?.iostd, 'LVCMOS25');

  assert.equal(parsed.entries.find(e => e.baseName === 'clk_in' && e.type === 'clock')?.freqMHz, '100 MHz');
  assert.equal(parsed.entries.find(e => e.baseName === 'fast_clk' && e.type === 'clock')?.freqMHz, '1250 MHz');
  assert.equal(parsed.entries.find(e => e.baseName === 'slow_clk' && e.type === 'clock')?.freqMHz, '0.5 MHz');
  assert.equal(parsed.entries.find(e => e.baseName === 'tick_clk' && e.type === 'clock')?.freqMHz, '25 MHz');

  // Also verify .prf maps to kind 'lpf'
  const prf = parseConstraintFile('/proj/board.prf', 'LOCATE COMP "sig_a" SITE "K3";');
  assert.equal(prf.kind, 'lpf');
  assert.equal(prf.entries[0]?.pin, 'K3');
});

test('parseConstraintFile handles PDC positional and flag-based set_io plus set_iobank', () => {
  const filePath = 'C:\\proj\\io.pdc';
  const text = [
    '# PDC constraints',
    'set_iobank -bank_name Bank0 -vcci 3.30 -fixed yes',
    'set_iobank Bank1 -vcci 1.80 -vref 0.90',
    'set_io clk_in -pinname A1 -iostd LVCMOS33 -res_pull Up',
    'set_io -port_name {data_bus[0]} -pin_name B1 -io_std LVCMOS25 \\',
    '  -RES_PULL Down -fixed yes',
    'set_io -port_name "rst_n" -pin_name C3 -io_std LVCMOS18',
  ].join('\n');

  const parsed = parseConstraintFile(filePath, text);
  assert.equal(parsed.kind, 'pdc');
  assertExactPortOffsets(text, parsed);

  assert.equal(parsed.banks.size, 2);
  assert.equal(parsed.banks.get('Bank0')?.vcci, '3.30');
  assert.equal(parsed.banks.get('Bank0')?.fixed, 'yes');
  assert.equal(parsed.banks.get('Bank1')?.vcci, '1.80');
  assert.equal(parsed.banks.get('Bank1')?.vref, '0.90');

  const clk = parsed.entries.find(e => e.baseName === 'clk_in');
  assert.equal(clk?.type, 'pin');
  assert.equal(clk?.pin, 'A1');
  assert.equal(clk?.iostd, 'LVCMOS33');
  assert.equal(clk?.attrs.RES_PULL, 'Up');

  const bus0 = parsed.entries.find(e => e.baseName === 'data_bus');
  assert.equal(bus0?.port, 'data_bus[0]');
  assert.equal(bus0?.indexText, '[0]');
  assert.equal(bus0?.pin, 'B1');
  assert.equal(bus0?.iostd, 'LVCMOS25');
  assert.equal(bus0?.attrs.RES_PULL, 'Down');
  assert.equal(bus0?.attrs.FIXED, 'yes');

  const rst = parsed.entries.find(e => e.baseName === 'rst_n');
  assert.equal(rst?.pin, 'C3');
  assert.equal(rst?.iostd, 'LVCMOS18');
});

test('ConstraintIndex supports update, updateBatch, remove, clear, portReferenceAt, and caseInsensitive lookup', () => {
  const idx = new ConstraintIndex();
  assert.equal(idx.size, 0);

  const xdcPath = 'C:\\proj\\pins.xdc';
  const xdcText = [
    'set_property PACKAGE_PIN A1 [get_ports sys_clk]',
    'set_property IOSTANDARD LVCMOS33 [get_ports sys_clk]',
    'create_clock -period 10 -name sys_clk [get_ports sys_clk]',
  ].join('\n');

  const sdcPath = 'C:\\proj\\timing.sdc';
  const sdcText = 'set_input_delay -clock sys_clk 2.0 [get_ports data_in]';

  idx.updateBatch([
    [xdcPath, xdcText],
    [sdcPath, sdcText],
    ['C:\\proj\\ignored.v', 'module top; endmodule'],
  ]);
  assert.equal(idx.size, 2);

  // Path casing & slash insensitivity on Windows
  const hitOffset = xdcText.indexOf('sys_clk') + 2;
  const ref = idx.portReferenceAt('c:/proj/pins.xdc', hitOffset);
  assert.equal(ref?.name, 'sys_clk');
  assert.equal(xdcText.slice(ref.start, ref.end), 'sys_clk');
  assert.equal(idx.portReferenceAt(xdcPath, 0), undefined);

  // Case-sensitive vs case-insensitive
  assert.equal(idx.constraintsForPort('SYS_CLK'), null);
  const ci = idx.constraintsForPort('SYS_CLK', { caseInsensitive: true });
  assert.ok(ci);
  assert.equal(ci.port, 'SYS_CLK');
  assert.equal(ci.pins[0]?.pin, 'A1');
  assert.deepEqual(ci.iostds, ['LVCMOS33']);
  assert.equal(ci.clocks[0]?.freqMHz, '100 MHz');

  // Update replaces existing file cleanly
  idx.update(xdcPath, 'set_property PACKAGE_PIN F9 [get_ports sys_clk]');
  const updated = idx.constraintsForPort('sys_clk');
  assert.equal(updated?.pins.length, 1);
  assert.equal(updated?.pins[0]?.pin, 'F9');
  assert.equal(updated?.clocks.length, 0);

  // Remove
  idx.remove('c:/proj/timing.sdc');
  assert.equal(idx.size, 1);
  assert.equal(idx.constraintsForPort('data_in'), null);

  // Clear
  idx.clear();
  assert.equal(idx.size, 0);
  assert.equal(idx.constraintsForPort('sys_clk'), null);
});

test('formatConstraintSummary and formatConstraintMarkdown handle scalar, bus >4 collapse, and bus >8 overflow', () => {
  assert.equal(formatConstraintSummary(null), '');
  assert.equal(formatConstraintSummary({ pins: [], iostds: [], clocks: [], delays: [], attrs: [] }), '');
  assert.equal(formatConstraintMarkdown(null), '');
  assert.equal(formatConstraintMarkdown({ pins: [], iostds: [], clocks: [], delays: [], attrs: [] }), '');

  const idx = new ConstraintIndex();
  const scalarXdc = [
    'set_property -dict { PACKAGE_PIN A1 IOSTANDARD LVCMOS33 PULLUP true SLEW FAST DRIVE 8 DIFF_TERM FALSE } [get_ports sys_clk]',
    'create_clock -period 10 -name sys_clk [get_ports sys_clk]',
    'set_input_delay -clock sys_clk 1.5 [get_ports sys_clk]',
  ].join('\n');
  idx.update('/proj/scalar.xdc', scalarXdc);
  const scalarInfo = idx.constraintsForPort('sys_clk');
  assert.equal(formatConstraintSummary(scalarInfo), 'Pin A1 · LVCMOS33 · 100 MHz');

  const md = formatConstraintMarkdown(scalarInfo, entry => `[scalar.xdc](file://${entry.path})`);
  assert.ok(md.startsWith('**管脚与时序约束**'));
  assert.ok(md.includes('`A1`'));
  assert.ok(md.includes('`LVCMOS33`'));
  assert.ok(md.includes('`10 ns`'));
  assert.ok(md.includes('`100 MHz`'));
  assert.ok(md.includes('input delay `1.5 ns`'));
  assert.ok(md.includes('`PULLUP=true`'));
  assert.ok(md.includes('`SLEW=FAST`'));
  assert.ok(md.includes('`DRIVE=8`'));
  assert.ok(md.includes('[scalar.xdc](file:///proj/scalar.xdc)'));

  // Bus with 10 pins (unsorted input to verify natural numeric sort [0]..[9])
  const busLines = [];
  for (let i = 9; i >= 0; i--) {
    busLines.push(`set_property PACKAGE_PIN A${i + 1} [get_ports led[${i}]]`);
  }
  busLines.push('set_property IOSTANDARD LVCMOS33 [get_ports led[0]]');
  idx.update('/proj/bus.xdc', busLines.join('\n'));
  const busInfo = idx.constraintsForPort('led');
  assert.equal(
    formatConstraintSummary(busInfo),
    'Pins: [0] A1, [1] A2, [2] A3, [3] A4 (+6) · LVCMOS33'
  );

  const busMd = formatConstraintMarkdown(busInfo);
  assert.ok(busMd.startsWith('**管脚与时序约束**'));
  assert.ok(busMd.includes('共 10 项'));
  assert.ok(busMd.includes('`[7]` `A8`'));
  assert.equal(busMd.includes('`[8]` `A9`'), false);
  assert.ok(busMd.includes('(+2)'));
});

test('parseConstraintFile is fault-tolerant on malformed and incomplete lines across all formats', () => {
  const brokenXdc = [
    'set_property PACKAGE_PIN',
    'set_property -dict { PACKAGE_PIN } [get_ports foo]',
    'create_clock -period not_a_number [get_ports bad_clk]',
    'set_property PACKAGE_PIN G7 [get_ports good_port]',
    'set_property PACKAGE_PIN H8 [get_ports unclosed_bus[0',
  ].join('\n');
  const px = parseConstraintFile('/proj/broken.xdc', brokenXdc);
  assert.equal(px.entries.find(e => e.baseName === 'good_port')?.pin, 'G7');

  const brokenLpf = [
    'LOCATE COMP "half_done";',
    'IOBUF PORT "empty_io";',
    'FREQUENCY PORT "bad_freq" xyz MHz;',
    'LOCATE COMP "ok_pin" SITE "K1";',
    '/* unclosed block comment',
  ].join('\n');
  const pl = parseConstraintFile('/proj/broken.lpf', brokenLpf);
  assert.equal(pl.entries.find(e => e.baseName === 'ok_pin')?.pin, 'K1');

  const brokenPdc = [
    'set_io',
    'set_io -pinname',
    'set_iobank',
    'set_io valid_sig -pinname M4 -iostd LVCMOS33',
    'set_io "unclosed_quote',
  ].join('\n');
  const pp = parseConstraintFile('/proj/broken.pdc', brokenPdc);
  assert.equal(pp.entries.find(e => e.baseName === 'valid_sig')?.pin, 'M4');

  // Empty / null input never throws
  assert.equal(parseConstraintFile('/proj/empty.xdc', '').entries.length, 0);
  assert.equal(parseConstraintFile('/proj/null.lpf', null).entries.length, 0);
});
