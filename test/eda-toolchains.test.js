'use strict';

const assert = require('node:assert/strict');
const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { before, after, test } = require('node:test');
const textmate = require('vscode-textmate');
const oniguruma = require('vscode-oniguruma');

const {
  loadQuartusProject,
  loadGowinProject,
  parseQsfConstraints,
  parseCstConstraints,
  discoverInstalledEdaTools,
} = require('../src/eda-toolchains');
const { buildProjectTree } = require('../src/project-tree');

const repoRoot = path.join(__dirname, '..');
const theme = JSON.parse(
  fsSync.readFileSync(path.join(__dirname, 'fixtures/themes/atom-one-light/OneLight.json'), 'utf8')
);

let registry;
let tmpBase;

before(async () => {
  tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-wb-eda-test-'));
  const wasm = fsSync.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
  await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
  registry = new textmate.Registry({
    theme: {
      settings: [
        {
          settings: {
            foreground: theme.colors['editor.foreground'],
            background: theme.colors['editor.background'],
          },
        },
        ...theme.tokenColors,
      ],
    },
    onigLib: Promise.resolve({
      createOnigScanner: patterns => new oniguruma.OnigScanner(patterns),
      createOnigString: value => new oniguruma.OnigString(value),
    }),
    loadGrammar: async scope => {
      const lang = ['qsf', 'cst'].find(v => scope === `source.${v}`);
      assert.ok(lang, `Unexpected grammar scope: ${scope}`);
      const filename = path.join(repoRoot, 'syntaxes', `${lang}.tmLanguage.json`);
      return textmate.parseRawGrammar(fsSync.readFileSync(filename, 'utf8'), filename);
    },
  });
});

after(async () => {
  registry?.dispose();
  if (tmpBase) {
    await fs.rm(tmpBase, { recursive: true, force: true }).catch(() => {});
  }
});

async function makeTempDir(prefix) {
  return fs.mkdtemp(path.join(tmpBase, `${prefix}-`));
}

function assertExactPortRefs(text, parsed, expectedKind) {
  assert.equal(parsed.kind, expectedKind);
  assert.ok(Array.isArray(parsed.portRefs));
  for (const ref of parsed.portRefs) {
    assert.equal(ref.offset, ref.start);
    assert.equal(ref.endOffset, ref.end);
    assert.equal(ref.portName, ref.baseName);
    assert.equal(text.slice(ref.offset, ref.endOffset), ref.name, `Port offset mismatch for ${ref.name}`);
    assert.ok(ref.statementStart <= ref.start && ref.end <= ref.statementEnd);
    assert.equal(ref.path, parsed.path);
    assert.equal(ref.kind, expectedKind);
    assert.ok(Number.isInteger(ref.line) && ref.line >= 0);
    assert.ok(Number.isInteger(ref.character) && ref.character >= 0);
  }
}

// ============================================================================
// 1. Quartus .qsf & Gowin .cst Constraint Parsers
// ============================================================================

test('parseQsfConstraints extracts pins, IO standards, drive/pull/slew, bus bitIndex, and exact portRefs', () => {
  const qsfPath = 'C:/fpga/demo/top.qsf';
  const qsfText = [
    '# Quartus pin & IO constraints',
    'set_location_assignment PIN_E1 -to sys_clk',
    'set_instance_assignment -name IO_STANDARD "3.3-V LVTTL" -to sys_clk',
    'set_location_assignment PIN_M1 -to "rst_n" # active-low reset',
    'set_instance_assignment -name WEAK_PULL_UP_RESISTOR ON -to rst_n',
    'set_instance_assignment -name IO_STANDARD "3.3-V LVCMOS" \\',
    '  -to {led[3]}',
    'set_location_assignment PIN_A8 -to {led[3]}',
    'set_instance_assignment -name CURRENT_STRENGTH_NEW 8MA -to {led[3]}',
    'set_instance_assignment -name SLEW_RATE 2 -to {led[3]}',
    'set_location_assignment IOBANK_3A -to ddr_clk',
    'set_location_assignment PIN_Z9 -to disabled_sig -disable',
    'set_location_assignment LCCOMB_X10_Y4_N2 -to "u_core|internal_ff"',
    'set_instance_assignment -name PARTITION_HIERARCHY root_partition -to | -section_id Top',
  ].join('\r\n');

  const parsed = parseQsfConstraints(qsfText, qsfPath);
  assert.equal(parsed.path, qsfPath);
  assertExactPortRefs(qsfText, parsed, 'qsf');

  // Ignored internal/disabled assignments
  assert.equal(parsed.portRefs.some(r => r.baseName === 'disabled_sig'), false);
  assert.equal(parsed.portRefs.some(r => r.name.includes('internal_ff')), false);
  assert.equal(parsed.portRefs.some(r => r.name === '|'), false);

  const clkPin = parsed.pins.find(p => p.port === 'sys_clk');
  assert.ok(clkPin);
  assert.equal(clkPin.pin, 'E1');
  assert.equal(clkPin.iostandard, '3.3-V LVTTL');
  assert.equal(clkPin.bitIndex, null);
  assert.equal(clkPin.line, 1);

  const rstPin = parsed.pins.find(p => p.port === 'rst_n');
  assert.ok(rstPin);
  assert.equal(rstPin.pin, 'M1');
  assert.equal(rstPin.pull, 'UP');

  // IO_STANDARD came BEFORE set_location_assignment on led[3] — verify merge works regardless of order
  const led3 = parsed.pins.find(p => p.port === 'led[3]');
  assert.ok(led3);
  assert.equal(led3.portName, 'led');
  assert.equal(led3.baseName, 'led');
  assert.equal(led3.indexText, '[3]');
  assert.equal(led3.bitIndex, 3);
  assert.equal(led3.pin, 'A8');
  assert.equal(led3.iostandard, '3.3-V LVCMOS');
  assert.equal(led3.drive, '8MA');
  assert.equal(led3.slew, '2');
  assert.equal(qsfText.slice(led3.offset, led3.endOffset), 'led[3]');

  const bankPin = parsed.pins.find(p => p.port === 'ddr_clk');
  assert.equal(bankPin?.pin, 'IOBANK_3A');
  assert.equal(bankPin?.bank, '3A');

  // Swapped (filePath, text) call compatibility for parseConstraintFile callers
  const swapped = parseQsfConstraints(qsfPath, qsfText);
  assert.equal(swapped.path, qsfPath);
  assert.equal(swapped.pins.length, parsed.pins.length);
});

test('parseCstConstraints strips // and /* */ comments while preserving exact offsets, differential pins, and IO_PORT attributes', () => {
  const cstPath = 'C:/gowin/tang_nano/pins.cst';
  const cstText = [
    '// Gowin Tang Nano 9K constraints',
    '/* Multi-line block comment:',
    '   IO_LOC "fake_port" 99;',
    '   IO_PORT "fake_port" IO_TYPE=LVCMOS18; */',
    'IO_LOC "sys_clk" 52;',
    'IO_PORT "sys_clk" IO_TYPE=LVCMOS33 PULL_MODE=NONE;',
    'IO_PORT "led[0]" IO_TYPE=LVCMOS18 PULL_MODE=UP DRIVE=8 BANK_VCCIO=1.8 SLEW_RATE=FAST;',
    'IO_LOC "led[0]" 10; // active low LED',
    'IO_LOC "diff_clk_p" 11,12;',
    'IO_LOC "lvds_tx_p" 25, 26;',
    'CLOCK_LOC "sys_clk" BUFG;',
  ].join('\n');

  const parsed = parseCstConstraints(cstText, cstPath);
  assert.equal(parsed.path, cstPath);
  assertExactPortRefs(cstText, parsed, 'cst');
  assert.equal(parsed.portRefs.some(r => r.baseName === 'fake_port'), false);

  const clk = parsed.pins.find(p => p.port === 'sys_clk');
  assert.ok(clk);
  assert.equal(clk.pin, '52');
  assert.equal(clk.iostandard, 'LVCMOS33');
  assert.equal(clk.pull, 'NONE');
  assert.equal(clk.line, 4);
  assert.equal(clk.character, 8);
  assert.equal(cstText.slice(clk.offset, clk.endOffset), 'sys_clk');

  const led0 = parsed.pins.find(p => p.port === 'led[0]');
  assert.ok(led0);
  assert.equal(led0.portName, 'led');
  assert.equal(led0.bitIndex, 0);
  assert.equal(led0.pin, '10');
  assert.equal(led0.iostandard, 'LVCMOS18');
  assert.equal(led0.pull, 'UP');
  assert.equal(led0.drive, '8');
  assert.equal(led0.bank, '1.8');
  assert.equal(led0.slew, 'FAST');

  const diff1 = parsed.pins.find(p => p.port === 'diff_clk_p');
  assert.equal(diff1?.pin, '11,12');

  const diff2 = parsed.pins.find(p => p.port === 'lvds_tx_p');
  assert.equal(diff2?.pin, '25,26');

  // Fault tolerance on broken / unclosed CST input
  const broken = parseCstConstraints('IO_LOC "ok_sig" 35\nIO_PORT "ok_sig" IO_TYPE=LVCMOS33\n/* unclosed', cstPath);
  assert.equal(broken.pins.find(p => p.port === 'ok_sig')?.pin, '35');
  assert.equal(broken.pins.find(p => p.port === 'ok_sig')?.iostandard, 'LVCMOS33');
});

// ============================================================================
// 2. Quartus Project Loader (.qpf / .qsf / .qip)
// ============================================================================

test('loadQuartusProject loads .qpf + .qsf + shallow .qip, infers top when omitted, and indexes .qsf in constrs_1', async () => {
  const dir = await makeTempDir('quartus-proj');
  await fs.mkdir(path.join(dir, 'rtl'), { recursive: true });
  await fs.mkdir(path.join(dir, 'inc'), { recursive: true });
  await fs.mkdir(path.join(dir, 'ip', 'pll'), { recursive: true });

  await fs.writeFile(
    path.join(dir, 'inc', 'defs.vh'),
    '`define CLK_DIV 4\n',
    'utf8'
  );
  await fs.writeFile(
    path.join(dir, 'ip', 'pll', 'sys_pll.v'),
    'module sys_pll(input wire inclk0, output wire c0); assign c0 = inclk0; endmodule\n',
    'utf8'
  );
  await fs.writeFile(
    path.join(dir, 'ip', 'pll', 'sys_pll.qip'),
    'set_global_assignment -name VERILOG_FILE [file join $::quartus(qip_path) "sys_pll.v"]\n',
    'utf8'
  );
  await fs.writeFile(
    path.join(dir, 'rtl', 'uart_Lib.vhd'),
    'library ieee;\nuse ieee.std_logic_1164.all;\nentity uart_core is port(clk : in std_logic); end entity;\n',
    'utf8'
  );
  await fs.writeFile(
    path.join(dir, 'rtl', 'blink_top.v'),
    [
      'module blink_top(input wire sys_clk, input wire rst_n, output wire [3:0] led);',
      '  wire pll_clk;',
      '  sys_pll u_pll(.inclk0(sys_clk), .c0(pll_clk));',
      '  assign led = {4{pll_clk & rst_n}};',
      'endmodule',
    ].join('\n'),
    'utf8'
  );
  await fs.writeFile(path.join(dir, 'timing.sdc'), 'create_clock -period 20.000 [get_ports sys_clk]\n', 'utf8');

  const qpfFile = path.join(dir, 'demo_board.qpf');
  await fs.writeFile(
    qpfFile,
    [
      'QUARTUS_VERSION = "23.1"',
      'PROJECT_REVISION = "old_missing_rev"',
      'PROJECT_REVISION = "demo_rev"',
    ].join('\n'),
    'utf8'
  );

  const qsfFile = path.join(dir, 'demo_rev.qsf');
  await fs.writeFile(
    qsfFile,
    [
      'set_global_assignment -name FAMILY "Cyclone IV E"',
      'set_global_assignment -name DEVICE EP4CE10F17C8',
      'set_global_assignment -name LAST_QUARTUS_VERSION "23.1std.0 Lite Edition"',
      'set_global_assignment -name SEARCH_PATH inc',
      'set_global_assignment -name VERILOG_MACRO "USE_PLL=1"',
      'set_global_assignment -name VERILOG_FILE rtl/blink_top.v',
      'set_global_assignment -library custom_lib -name VHDL_FILE rtl/uart_Lib.vhd',
      'set_global_assignment -name QIP_FILE ip/pll/sys_pll.qip',
      'set_global_assignment -name SDC_FILE timing.sdc',
      'set_global_assignment -name VERILOG_FILE rtl/ghost_missing.v',
      'set_location_assignment PIN_E1 -to sys_clk',
      'set_location_assignment PIN_M1 -to rst_n',
      'set_location_assignment PIN_A8 -to {led[0]}',
    ].join('\n'),
    'utf8'
  );

  const proj = await loadQuartusProject(qpfFile);
  assert.equal(proj.projectType, 'quartus');
  assert.equal(proj.path, qpfFile);
  assert.equal(proj.qpfPath, qpfFile);
  assert.equal(proj.qsfPath, qsfFile);
  assert.equal(proj.part, 'EP4CE10F17C8 (Cyclone IV E)');
  assert.equal(proj.vivadoVersion, '23.1std.0 Lite Edition');
  assert.equal(proj.top, 'blink_top');
  assert.deepEqual(proj.defines, ['USE_PLL=1']);
  assert.ok(proj.includeDirs.some(d => path.basename(d) === 'inc'));

  // Includes blink_top.v, uart_Lib.vhd, AND sys_pll.v extracted from sys_pll.qip!
  const baseSources = proj.sourceFiles.map(f => path.basename(f));
  assert.ok(baseSources.includes('blink_top.v'));
  assert.ok(baseSources.includes('uart_Lib.vhd'));
  assert.ok(baseSources.includes('sys_pll.v'));

  // Preserves custom VHDL library
  const vhdlEntry = proj.files.find(f => f.path && path.basename(f.path) === 'uart_Lib.vhd');
  assert.equal(vhdlEntry?.library, 'custom_lib');

  // Registers both timing.sdc AND demo_rev.qsf in constrs_1
  const constrFiles = proj.files.filter(f => f.fileset === 'constrs_1').map(f => path.basename(f.path));
  assert.ok(constrFiles.includes('timing.sdc'));
  assert.ok(constrFiles.includes('demo_rev.qsf'));

  // Reports missing source file warning
  assert.ok(proj.warnings.some(w => w.includes('ghost_missing.v')));

  // Tree view builder accepts returned project shape cleanly
  const tree = buildProjectTree(proj);
  assert.ok(tree.some(n => n.label === 'sources_1' && n.count >= 3));
  assert.ok(tree.some(n => n.label === 'constrs_1' && n.count === 2));

  // Loading directly via .qsf auto-associates sibling .qpf!
  const viaQsf = await loadQuartusProject(qsfFile);
  assert.equal(viaQsf.path, qsfFile);
  assert.equal(viaQsf.qpfPath, qpfFile);
  assert.equal(viaQsf.qsfPath, qsfFile);
  assert.equal(viaQsf.top, 'blink_top');
});

// ============================================================================
// 3. Gowin Project Loader (.gprj / .cst)
// ============================================================================

test('loadGowinProject parses .gprj XML with DOCTYPE, respects enable="0", and auto-associates parent .gprj from .cst', async () => {
  const dir = await makeTempDir('gowin-proj');
  const srcDir = path.join(dir, 'src');
  await fs.mkdir(srcDir, { recursive: true });

  await fs.writeFile(
    path.join(srcDir, 'sub_counter.v'),
    'module sub_counter(input wire clk, output reg [3:0] q); always @(posedge clk) q <= q + 1\'b1; endmodule\n',
    'utf8'
  );
  await fs.writeFile(
    path.join(srcDir, 'tang_top.sv'),
    [
      'module tang_top(input logic sys_clk, output logic [3:0] led);',
      '  sub_counter u_cnt(.clk(sys_clk), .q(led));',
      'endmodule',
    ].join('\n'),
    'utf8'
  );
  await fs.writeFile(
    path.join(srcDir, 'legacy_disabled.v'),
    'module legacy_disabled(input wire a); endmodule\n',
    'utf8'
  );
  const cstFile = path.join(srcDir, 'tang_nano.cst');
  await fs.writeFile(
    cstFile,
    [
      'IO_LOC "sys_clk" 52;',
      'IO_PORT "sys_clk" IO_TYPE=LVCMOS33;',
      'IO_LOC "led[0]" 10;',
    ].join('\n'),
    'utf8'
  );
  await fs.writeFile(path.join(srcDir, 'tang_nano.sdc'), 'create_clock -name sys_clk -period 37.037 [get_ports {sys_clk}]\n', 'utf8');

  const gprjFile = path.join(dir, 'tang_nano_9k.gprj');
  await fs.writeFile(
    gprjFile,
    [
      '<?xml version="1" encoding="UTF-8"?>',
      '<!DOCTYPE gowin-fpga-project>',
      '<Project>',
      '    <Template>FPGA</Template>',
      '    <Version>5</Version>',
      '    <Device name="GW1NR-9C" pn="GW1NR-LV9QN88PC6/I5">gw1nr9c-004</Device>',
      '    <FileList>',
      '        <File path="src/sub_counter.v" type="file.verilog" enable="1"/>',
      '        <File path="src/tang_top.sv" type="file.verilog" enable="1"/>',
      '        <File path="src/legacy_disabled.v" type="file.verilog" enable="0"/>',
      '        <File path="src/tang_nano.cst" type="file.cst" enable="1"/>',
      '        <File path="src/tang_nano.sdc" type="file.sdc" enable="1"/>',
      '    </FileList>',
      '</Project>',
    ].join('\n'),
    'utf8'
  );

  const proj = await loadGowinProject(gprjFile);
  assert.equal(proj.projectType, 'gowin');
  assert.equal(proj.gprjPath, gprjFile);
  assert.equal(proj.cstPath, cstFile);
  assert.equal(proj.vivadoVersion, '5');
  assert.equal(proj.part, 'GW1NR-LV9QN88PC6/I5 (GW1NR-9C)');
  assert.equal(proj.top, 'tang_top');

  const activeBase = proj.sourceFiles.map(f => path.basename(f));
  assert.deepEqual(activeBase, ['sub_counter.v', 'tang_top.sv']);
  assert.equal(activeBase.includes('legacy_disabled.v'), false);

  const disabledEntry = proj.files.find(f => f.path && path.basename(f.path) === 'legacy_disabled.v');
  assert.equal(disabledEntry?.enabled, false);

  // Loading from src/tang_nano.cst auto-associates parent tang_nano_9k.gprj!
  const viaCst = await loadGowinProject(cstFile);
  assert.equal(viaCst.path, cstFile);
  assert.equal(viaCst.gprjPath, gprjFile);
  assert.equal(viaCst.cstPath, cstFile);
  assert.equal(viaCst.top, 'tang_top');

  const tree = buildProjectTree(proj);
  assert.ok(tree.some(n => n.label === 'sources_1'));
  assert.ok(tree.some(n => n.label === 'constrs_1'));
});

test('loadGowinProject supports standalone .cst when no .gprj exists', async () => {
  const dir = await makeTempDir('gowin-standalone-cst');
  await fs.writeFile(
    path.join(dir, 'top_led.v'),
    'module top_led(input wire clk_27m, output wire led_o); assign led_o = clk_27m; endmodule\n',
    'utf8'
  );
  const cstFile = path.join(dir, 'board.cst');
  await fs.writeFile(cstFile, 'IO_LOC "clk_27m" 4;\nIO_LOC "led_o" 15;\n', 'utf8');

  const proj = await loadGowinProject(cstFile);
  assert.equal(proj.projectType, 'gowin');
  assert.equal(proj.gprjPath, null);
  assert.equal(proj.cstPath, cstFile);
  assert.equal(proj.top, 'top_led');
  assert.equal(proj.sourceFiles.length, 1);
});

// ============================================================================
// 4. Zero-PATH Local EDA Compiler Discovery
// ============================================================================

function createMockWinFs(fileList, unreadablePaths = new Set()) {
  const files = new Set();
  const dirs = new Map(); // dirLower -> Map(entryLower -> { name, isDir })

  const norm = p => path.win32.normalize(p);
  const addDir = d => {
    const cur = norm(d);
    const low = cur.toLowerCase();
    if (!dirs.has(low)) dirs.set(low, new Map());
    const parent = path.win32.dirname(cur);
    if (parent && parent.toLowerCase() !== low) {
      addDir(parent);
      const base = path.win32.basename(cur);
      dirs.get(parent.toLowerCase()).set(base.toLowerCase(), { name: base, isDir: true });
    }
  };

  for (const rawFile of fileList) {
    const f = norm(rawFile);
    files.add(f.toLowerCase());
    const parent = path.win32.dirname(f);
    addDir(parent);
    const base = path.win32.basename(f);
    dirs.get(parent.toLowerCase()).set(base.toLowerCase(), { name: base, isDir: false });
  }

  return {
    async stat(target) {
      const low = norm(target).toLowerCase();
      if (unreadablePaths.has(low)) {
        const err = new Error('EACCES');
        err.code = 'EACCES';
        throw err;
      }
      if (files.has(low)) return { isFile: () => true, isDirectory: () => false };
      if (dirs.has(low)) return { isFile: () => false, isDirectory: () => true };
      const err = new Error('ENOENT');
      err.code = 'ENOENT';
      throw err;
    },
    async readdir(target) {
      const low = norm(target).toLowerCase();
      if (unreadablePaths.has(low)) {
        const err = new Error('EPERM');
        err.code = 'EPERM';
        throw err;
      }
      const children = dirs.get(low);
      if (!children) {
        const err = new Error('ENOENT');
        err.code = 'ENOENT';
        throw err;
      }
      return [...children.values()].map(item => ({
        name: item.name,
        isDirectory: () => item.isDir,
        isFile: () => !item.isDir,
      }));
    },
  };
}

test('discoverInstalledEdaTools discovers Xilinx/AMDDesignTools Vivado, iverilog, ModelSim/Questa, Quartus and ranks preferredVivadoVersion first', async () => {
  const mockFs = createMockWinFs(
    [
      'C:\\iverilog\\bin\\iverilog.exe',
      'D:\\Xilinx\\Vivado\\2023.2\\bin\\xvlog.bat',
      'D:\\Xilinx\\Vivado\\2023.2\\bin\\xvhdl.bat',
      'D:\\Xilinx\\Vivado\\2024.2\\bin\\xvlog.bat',
      'D:\\Xilinx\\Vivado\\2024.2\\bin\\unwrapped\\win64.o\\xvlog.exe',
      'E:\\AMDDesignTools\\2025.1\\Vivado\\bin\\xvlog.bat',
      'E:\\eda\\AMDDesignTools\\2025.2\\Vivado\\bin\\xvlog.bat',
      'D:\\questasim64_2024.1\\win64\\vlog.exe',
      'D:\\questasim64_2024.1\\win64\\vcom.exe',
      'D:\\questasim64_2024.1\\win64\\vlib.exe',
      'D:\\questasim64_2024.1\\win64\\vmap.exe',
      'D:\\intelFPGA_lite\\23.1std\\questa_fse\\win64\\vlog.exe',
      'D:\\intelFPGA_lite\\23.1std\\questa_fse\\win64\\vlib.exe',
      'D:\\intelFPGA_lite\\23.1std\\quartus\\bin64\\quartus_map.exe',
    ],
    new Set(['f:\\'])
  );

  // Without preferredVivadoVersion: newest version (2025.2 -> 2025.1 -> 2024.2 -> 2023.2) first
  const newestFirst = await discoverInstalledEdaTools({
    fsApi: mockFs,
    platform: 'win32',
    env: {},
    roots: ['C:\\', 'D:\\', 'E:\\', 'F:\\', 'Z:\\'],
  });

  assert.equal(newestFirst.iverilog.length, 1);
  assert.equal(newestFirst.iverilog[0].executable, 'C:\\iverilog\\bin\\iverilog.exe');

  assert.deepEqual(
    newestFirst.xsim.map(item => item.version),
    ['2025.2', '2025.1', '2024.2', '2023.2']
  );

  assert.equal(newestFirst.modelsim.length, 2);
  assert.equal(newestFirst.modelsim[0].executable, 'D:\\questasim64_2024.1\\win64\\vlog.exe');
  assert.equal(newestFirst.modelsim[0].vhdlExecutable, 'D:\\questasim64_2024.1\\win64\\vcom.exe');

  assert.equal(newestFirst.quartus.length, 1);
  assert.equal(newestFirst.quartus[0].executable, 'D:\\intelFPGA_lite\\23.1std\\quartus\\bin64\\quartus_map.exe');

  // With preferredVivadoVersion: exact match 2023.2 ranks FIRST!
  const preferred = await discoverInstalledEdaTools({
    fsApi: mockFs,
    platform: 'win32',
    env: {},
    roots: ['C:\\', 'D:\\', 'E:\\'],
    preferredVivadoVersion: '2023.2',
  });
  assert.equal(preferred.xsim[0].version, '2023.2');
  assert.equal(preferred.xsim[1].version, '2025.2');
});

test('discoverInstalledEdaTools honors env vars, VS Code settings hints, Linux roots, and runs < 150ms on live host', async () => {
  const mockFs = createMockWinFs([
    'G:\\CustomTools\\Vivado_2024_1\\bin\\xvlog.bat',
    'H:\\MyModelSim\\win32aloem\\vlog.exe',
    'H:\\MyModelSim\\win32aloem\\vlib.exe',
  ]);

  const res = await discoverInstalledEdaTools({
    fsApi: mockFs,
    platform: 'win32',
    roots: [],
    env: {
      MODEL_TECH: 'H:\\MyModelSim\\win32aloem',
    },
    editorSettings: {
      'vivadoAI.vivadoPath': 'G:\\CustomTools\\Vivado_2024_1',
    },
  });
  assert.equal(res.xsim[0]?.executable, 'G:\\CustomTools\\Vivado_2024_1\\bin\\xvlog.bat');
  assert.equal(res.xsim[0]?.source, 'settings');
  assert.equal(res.modelsim[0]?.executable, 'H:\\MyModelSim\\win32aloem\\vlog.exe');
  assert.equal(res.modelsim[0]?.source, 'env');

  // Linux /tools/Xilinx & /opt/intelFPGA* scan test
  const posixFiles = new Set([
    '/usr/bin/iverilog',
    '/tools/Xilinx/Vivado/2024.1/bin/xvlog',
    '/tools/Xilinx/Vivado/2024.1/bin/xvhdl',
    '/opt/AMDDesignTools/2025.1/Vivado/bin/xvlog',
    '/opt/intelFPGA_pro/24.1/questa_fse/bin/vlog',
    '/opt/intelFPGA_pro/24.1/questa_fse/bin/vlib',
    '/opt/intelFPGA_pro/24.1/quartus/bin/quartus_map',
  ]);
  const posixDirs = new Map();
  const addPosixDir = d => {
    const cur = path.posix.normalize(d);
    if (!posixDirs.has(cur)) posixDirs.set(cur, new Map());
    const parent = path.posix.dirname(cur);
    if (parent && parent !== cur) {
      addPosixDir(parent);
      posixDirs.get(parent).set(path.posix.basename(cur), true);
    }
  };
  for (const f of posixFiles) {
    const parent = path.posix.dirname(f);
    addPosixDir(parent);
    posixDirs.get(parent).set(path.posix.basename(f), false);
  }
  const mockLinuxFs = {
    async stat(p) {
      const n = path.posix.normalize(p);
      if (posixFiles.has(n)) return { isFile: () => true, isDirectory: () => false };
      if (posixDirs.has(n)) return { isFile: () => false, isDirectory: () => true };
      const err = new Error('ENOENT'); err.code = 'ENOENT'; throw err;
    },
    async readdir(p) {
      const children = posixDirs.get(path.posix.normalize(p));
      if (!children) { const err = new Error('ENOENT'); err.code = 'ENOENT'; throw err; }
      return [...children.entries()].map(([name, isDir]) => ({
        name,
        isDirectory: () => isDir,
        isFile: () => !isDir,
      }));
    },
  };
  const linuxRes = await discoverInstalledEdaTools({
    fsApi: mockLinuxFs,
    platform: 'linux',
    env: {},
    roots: ['/tools', '/opt', '/usr'],
  });
  assert.equal(linuxRes.iverilog[0]?.executable, '/usr/bin/iverilog');
  assert.deepEqual(linuxRes.xsim.map(x => x.version), ['2025.1', '2024.1']);
  assert.equal(linuxRes.modelsim[0]?.executable, '/opt/intelFPGA_pro/24.1/questa_fse/bin/vlog');
  assert.equal(linuxRes.quartus[0]?.executable, '/opt/intelFPGA_pro/24.1/quartus/bin/quartus_map');

  // Live host timing & fault-tolerance sanity check (< 150ms)
  const t0 = performance.now();
  const live = await discoverInstalledEdaTools();
  const elapsedMs = performance.now() - t0;
  assert.ok(Array.isArray(live.xsim));
  assert.ok(Array.isArray(live.iverilog));
  assert.ok(Array.isArray(live.modelsim));
  assert.ok(elapsedMs < 150, `Expected Zero-PATH discovery < 150ms, took ${elapsedMs.toFixed(1)}ms`);
});

// ============================================================================
// 5. TextMate Grammars: syntaxes/qsf.tmLanguage.json & syntaxes/cst.tmLanguage.json
// ============================================================================

async function tokenizeGrammar(language, lines) {
  const grammar = await registry.loadGrammar(`source.${language}`);
  let state = textmate.INITIAL;
  return lines.map(line => {
    const result = grammar.tokenizeLine(line, state, 1000);
    const binary = grammar.tokenizeLine2(line, state, 1000);
    assert.equal(result.stoppedEarly || binary.stoppedEarly, false, `${language} tokenizer timed out`);
    state = result.ruleStack;
    return { line, tokens: result.tokens, colors: binary.tokens };
  });
}

function findToken(row, spelling, occurrence = 0) {
  let offset = -1;
  for (let i = 0; i <= occurrence; i++) offset = row.line.indexOf(spelling, offset + 1);
  assert.ok(offset >= 0, `Missing text "${spelling}" in line: ${row.line}`);
  const found = row.tokens.find(t => t.startIndex <= offset && t.endIndex >= offset + spelling.length);
  assert.ok(found, `"${spelling}" spans multiple tokens: ${JSON.stringify(row.tokens)}`);
  return found;
}

function assertScoped(row, spelling, expectedScope, occurrence = 0) {
  const { scopes } = findToken(row, spelling, occurrence);
  assert.ok(
    scopes.some(s => s === expectedScope || s.startsWith(`${expectedScope}.`)),
    `"${spelling}" expected ${expectedScope}, got ${scopes.join(' ')}`
  );
}

function assertNeutralIdentifier(row, spelling) {
  const found = findToken(row, spelling);
  assertScoped(row, spelling, 'meta.identifier');
  assert.ok(
    !found.scopes.some(s => /^(?:keyword|variable|entity|support|storage|string|constant|comment)\./.test(s)),
    `"${spelling}" must keep a neutral scope, got: ${found.scopes.join(' ')}`
  );
  let run = 0;
  while (run + 2 < row.colors.length && row.colors[run + 2] <= found.startIndex) run += 2;
  const color = registry.getColorMap()[(row.colors[run + 1] >>> 15) & 0x1ff];
  assert.equal(color.toUpperCase(), theme.colors['editor.foreground'].toUpperCase(), spelling);
}

test('QSF grammar highlights commands, options, properties, PIN_*, Tcl substitutions, and keeps port names neutral', async () => {
  const rows = await tokenizeGrammar('qsf', [
    '# Quartus Settings File comment',
    'set_global_assignment -name TOP_LEVEL_ENTITY blink_top',
    'set_global_assignment -name VERILOG_FILE [file join $::quartus(qip_path) "rtl/blink_top.v"]',
    'set_location_assignment PIN_E1 -to pin_rx',
    'set_instance_assignment -name IO_STANDARD "3.3-V LVTTL" -to {led_out}',
  ]);

  assertScoped(rows[0], 'Quartus Settings File', 'comment.line');
  assertScoped(rows[1], 'set_global_assignment', 'support.function.constraint.qsf');
  assertScoped(rows[1], '-name', 'entity.other.attribute-name.option.qsf');
  assertScoped(rows[1], 'TOP_LEVEL_ENTITY', 'support.constant.property.qsf');
  assertNeutralIdentifier(rows[1], 'blink_top');

  assertScoped(rows[2], 'VERILOG_FILE', 'support.constant.property.qsf');
  assertScoped(rows[2], 'file', 'support.function.builtin.qsf');
  assertScoped(rows[2], '$::quartus(', 'variable.other');
  assertScoped(rows[2], 'rtl/blink_top.v', 'string.quoted.double.qsf');

  assertScoped(rows[3], 'set_location_assignment', 'support.function.constraint.qsf');
  assertScoped(rows[3], 'PIN_E1', 'constant.other.pin.qsf');
  assertScoped(rows[3], '-to', 'entity.other.attribute-name.option.qsf');
  assertNeutralIdentifier(rows[3], 'pin_rx');

  assertScoped(rows[4], 'set_instance_assignment', 'support.function.constraint.qsf');
  assertScoped(rows[4], 'IO_STANDARD', 'support.constant.property.qsf');
  assertScoped(rows[4], '3.3-V LVTTL', 'string.quoted.double.qsf');
  assertNeutralIdentifier(rows[4], 'led_out');
});

test('CST grammar highlights keywords, attributes, IO standards, numbers/units, comments, and keeps port names neutral', async () => {
  const rows = await tokenizeGrammar('cst', [
    '// Gowin line comment',
    '/* multi-line',
    '   IO_LOC ignored */ IO_LOC sys_clk 52;',
    'IO_PORT "led[0]" IO_TYPE=LVCMOS33 PULL_MODE=UP DRIVE=8 BANK_VCCIO=3.3;',
    'CLOCK_LOC user_clk BUFG;',
  ]);

  assertScoped(rows[0], 'Gowin line comment', 'comment.line.cst');
  assertScoped(rows[1], 'multi-line', 'comment.block.cst');
  assertScoped(rows[2], 'IO_LOC', 'comment.block.cst', 0);
  assertScoped(rows[2], 'IO_LOC', 'keyword.other.constraint.cst', 1);
  assertNeutralIdentifier(rows[2], 'sys_clk');
  assertScoped(rows[2], '52', 'constant.numeric.cst');
  assertScoped(rows[2], ';', 'punctuation.terminator.statement.cst');

  assertScoped(rows[3], 'IO_PORT', 'keyword.other.constraint.cst');
  assertScoped(rows[3], 'led[0]', 'string.quoted.double.cst');
  assertScoped(rows[3], 'IO_TYPE', 'entity.other.attribute-name.cst');
  assertScoped(rows[3], 'LVCMOS33', 'constant.language.io-standard.cst');
  assertScoped(rows[3], 'PULL_MODE', 'entity.other.attribute-name.cst');
  assertScoped(rows[3], 'DRIVE', 'entity.other.attribute-name.cst');
  assertScoped(rows[3], 'BANK_VCCIO', 'entity.other.attribute-name.cst');
  assertScoped(rows[3], '3.3', 'constant.numeric.cst');

  assertScoped(rows[4], 'CLOCK_LOC', 'keyword.other.constraint.cst');
  assertNeutralIdentifier(rows[4], 'user_clk');
  assertScoped(rows[4], 'BUFG', 'keyword.other.constraint.cst');
});

test('QSF and CST grammars both recover after a >5000-character line without tokenizer timeout', async () => {
  const qsfRows = await tokenizeGrammar('qsf', [
    'set_global_assignment -name SEARCH_PATH {' + 'dir_seg '.repeat(800),
    '} ; set_location_assignment PIN_E1 -to recovered_port',
  ]);
  assert.ok(qsfRows[0].line.length > 5000);
  assertNeutralIdentifier(qsfRows[1], 'recovered_port');

  const cstRows = await tokenizeGrammar('cst', [
    '/* ' + 'long_comment '.repeat(500),
    '*/ IO_LOC recovered_port 10;',
  ]);
  assert.ok(cstRows[0].line.length > 5000);
  assertNeutralIdentifier(cstRows[1], 'recovered_port');
});
