'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { extractModuleTemplates } = require('../src/instantiation');
const {
  alignHdlText,
  alignEditorCode,
  buildTestbenchCode,
  generateTestbenchWizard,
  buildNewModuleCode,
  createModuleWizard,
  computeMissingInstanceWires,
  declareInstanceWires,
  EditingTools,
  encodeTextFallback,
} = require('../src/editing-tools');

class Position {
  constructor(line, character) {
    this.line = line;
    this.character = character;
  }
}

class Range {
  constructor(start, end) {
    this.start = start;
    this.end = end;
  }
}

class Selection extends Range {
  constructor(start, end) {
    super(start, end);
    this.anchor = start;
    this.active = end;
    this.isEmpty = start.line === end.line && start.character === end.character;
  }
}

function createEditorHarness(initialText, languageId = 'verilog', fsPath = 'c:\\proj\\rtl\\top.v', selection = null) {
  let text = initialText;
  let editCalls = 0;
  const infoMessages = [];
  const linesOf = () => text.split(/\r?\n/);
  const offsetAt = pos => {
    const eolLen = text.includes('\r\n') ? 2 : 1;
    const lines = linesOf();
    let off = 0;
    for (let i = 0; i < pos.line && i < lines.length; i++) off += lines[i].length + eolLen;
    return Math.min(text.length, off + pos.character);
  };
  const positionAt = offset => {
    const sub = text.slice(0, Math.max(0, Math.min(text.length, offset)));
    const parts = sub.split(/\r?\n/);
    return new Position(parts.length - 1, parts.at(-1).length);
  };
  const doc = {
    uri: { scheme: 'file', fsPath },
    languageId,
    getText(range) {
      if (!range) return text;
      return text.slice(offsetAt(range.start), offsetAt(range.end));
    },
    lineAt(line) {
      return { text: linesOf()[line] ?? '' };
    },
    offsetAt,
    positionAt,
  };
  const sel = selection || new Selection(new Position(0, 0), new Position(0, 0));
  const editor = {
    document: doc,
    selection: sel,
    async edit(fn) {
      editCalls++;
      const ops = [];
      fn({
        insert(pos, ins) {
          const off = offsetAt(pos);
          ops.push({ start: off, end: off, text: ins });
        },
        replace(range, rep) {
          ops.push({ start: offsetAt(range.start), end: offsetAt(range.end), text: rep });
        },
      });
      ops.sort((a, b) => b.start - a.start);
      for (const op of ops) {
        text = text.slice(0, op.start) + op.text + text.slice(op.end);
      }
      return true;
    },
  };
  const vscode = {
    Position,
    Range,
    Selection,
    Uri: { file: p => ({ scheme: 'file', fsPath: p }) },
    window: {
      activeTextEditor: editor,
      showInformationMessage: msg => { infoMessages.push(msg); },
    },
    workspace: { textDocuments: [doc] },
  };
  return {
    vscode,
    editor,
    doc,
    getText: () => text,
    getEditCalls: () => editCalls,
    infoMessages,
  };
}

test('alignHdlText aligns Verilog ports, signals/params, connections, assignments, and preserves CRLF + block comments', () => {
  const input = [
    '/*',
    'input wire [31:0] untouched_in_comment,',
    'output reg untouched_out',
    '*/',
    'module demo #(',
    '    parameter WIDTH = 8, // 位宽',
    '    parameter integer MAX_COUNT = 1000 // 最大值',
    ') (',
    '    input clk, // 时钟',
    '    input wire [31:0] s_tdata, // 输入数据',
    '    output reg signed [15:0] m_tdata // 输出数据',
    ');',
    '    wire en = 1\'b1; // 使能',
    '    reg [15:0] counter_val = 16\'d0; // 计数',
    '    logic valid_flag;',
    '',
    '    assign ready = en & valid_flag; // 握手',
    '    assign result_bus = counter_val; // 输出',
    '',
    '    always @(posedge clk) begin',
    '        q <= d; // 寄存1',
    '        long_register <= next_val; // 寄存2',
    '    end',
    '',
    '    sub_unit u_sub (',
    '        .clk(clk), // 时钟',
    '        .data_bus_in(s_tdata), // 数据',
    '        .valid_o(valid_flag) // 有效',
    '    );',
    'endmodule',
  ].join('\r\n');

  const aligned = alignHdlText(input, 'systemverilog');
  assert.ok(aligned.includes('\r\n'), 'preserves CRLF line endings');
  const lines = aligned.split('\r\n');

  // Block comment untouched
  assert.equal(lines[1], 'input wire [31:0] untouched_in_comment,');
  assert.equal(lines[2], 'output reg untouched_out');

  // Ports aligned across direction, type, range, name, and `//` comment
  const portLines = lines.slice(8, 11);
  const portCommentCols = portLines.map(l => l.indexOf('//'));
  assert.equal(new Set(portCommentCols).size, 1);
  assert.equal(portLines[0].indexOf('clk,'), portLines[1].indexOf('s_tdata,'));
  assert.equal(portLines[1].indexOf('s_tdata,'), portLines[2].indexOf('m_tdata'));

  // Signal declarations aligned
  const sigLines = lines.slice(12, 15);
  assert.equal(sigLines[0].indexOf('='), sigLines[1].indexOf('='));
  assert.equal(sigLines[0].indexOf('//'), sigLines[1].indexOf('//'));

  // Continuous assignments aligned
  assert.equal(lines[16].indexOf('='), lines[17].indexOf('='));
  assert.equal(lines[16].indexOf('//'), lines[17].indexOf('//'));

  // Procedural non-blocking assignments aligned
  assert.equal(lines[20].indexOf('<='), lines[21].indexOf('<='));
  assert.equal(lines[20].indexOf('//'), lines[21].indexOf('//'));

  // Instance port connections aligned
  const connLines = lines.slice(25, 28);
  assert.equal(new Set(connLines.map(l => l.indexOf('('))).size, 1);
  assert.equal(new Set(connLines.map(l => l.indexOf(')'))).size, 1);
  assert.equal(new Set(connLines.map(l => l.indexOf('//'))).size, 1);
});

test('alignHdlText aligns VHDL entity ports and architecture signal/constant declarations', () => {
  const vhdl = [
    'entity demo is',
    '    port (',
    '        clk : in std_logic; -- 时钟',
    '        data_bus : out std_logic_vector(15 downto 0) -- 数据',
    '    );',
    'end entity;',
    'architecture rtl of demo is',
    '    signal cnt : unsigned(7 downto 0) := (others => \'0\'); -- 计数器',
    '    constant MAX_V : integer := 255; -- 上限',
    'begin',
    'end architecture;',
  ].join('\n');

  const aligned = alignHdlText(vhdl, 'vhdl');
  const lines = aligned.split('\n');
  assert.equal(lines[2].indexOf(':'), lines[3].indexOf(':'));
  assert.equal(lines[2].indexOf('--'), lines[3].indexOf('--'));
  assert.equal(lines[7].indexOf(':'), lines[8].indexOf(':'));
  assert.equal(lines[7].indexOf(':='), lines[8].indexOf(':='));
  assert.equal(lines[7].indexOf('--'), lines[8].indexOf('--'));
});

test('alignEditorCode aligns selected lines or whole document and skips edit when already aligned', async () => {
  const src = [
    'wire a;',
    'wire [7:0] long_b;',
    '',
    'wire c;',
    'wire [15:0] untouched_d;',
  ].join('\n');

  // Selection covering only lines 0..1
  const h1 = createEditorHarness(src, 'verilog', 'c:\\proj\\a.v', new Selection(new Position(0, 0), new Position(1, 5)));
  const changed1 = await alignEditorCode(h1.vscode);
  assert.equal(changed1, true);
  assert.equal(h1.getEditCalls(), 1);
  assert.deepEqual(h1.infoMessages, ['已完成代码列对齐。']);
  const afterSel = h1.getText().split('\n');
  assert.equal(afterSel[0], 'wire       a;');
  assert.equal(afterSel[1], 'wire [7:0] long_b;');
  assert.equal(afterSel[3], 'wire c;'); // untouched outside selection

  // Align full document, then run again -> second run makes 0 edits!
  const h2 = createEditorHarness(h1.getText(), 'verilog', 'c:\\proj\\a.v');
  assert.equal(await alignEditorCode(h2.vscode), true);
  assert.equal(h2.getEditCalls(), 1);
  assert.equal(await alignEditorCode(h2.vscode), false);
  assert.equal(h2.getEditCalls(), 1);
});

test('buildTestbenchCode detects clock and active-low/active-high resets across Verilog, SV, and VHDL', () => {
  const rtl = [
    'module pkt_proc #(parameter WIDTH = 16) (',
    '    input  wire             sys_clk,',
    '    input  wire             sys_rst_n,',
    '    input  wire [WIDTH-1:0] din,',
    '    output wire [WIDTH-1:0] dout',
    ');',
    'endmodule',
  ].join('\n');
  const [tpl] = extractModuleTemplates('pkt_proc.v', rtl);

  const tbV = buildTestbenchCode(tpl, { targetLanguage: 'verilog' });
  assert.ok(tbV.includes('`timescale 1ns / 1ps'));
  assert.ok(tbV.includes('module tb_pkt_proc;'));
  assert.ok(tbV.includes('WIDTH'));
  assert.ok(tbV.includes('CLK_PERIOD = 10'));
  assert.ok(/reg\s+sys_clk;/.test(tbV));
  assert.ok(/reg\s+\[WIDTH-1:0\]\s+din;/.test(tbV));
  assert.ok(/wire\s+\[WIDTH-1:0\]\s+dout;/.test(tbV));
  assert.ok(tbV.includes('always #(CLK_PERIOD/2) sys_clk = ~sys_clk;'));
  assert.ok(/sys_rst_n\s*=\s*0;/.test(tbV)); // active-low asserted
  assert.ok(tbV.includes('@(posedge sys_clk);'));
  assert.ok(/sys_rst_n\s*=\s*1;/.test(tbV)); // active-low released
  assert.ok(tbV.includes('// 在此添加测试激励'));
  assert.ok(tbV.includes('$finish;'));
  assert.ok(tbV.includes('u_pkt_proc'));
  assert.match(tbV, /\/\/ input\s+wire\s+1bit$/m);
  assert.match(tbV, /\/\/ output\s+wire\s+16bit\s+\[WIDTH-1:0\]$/m);

  // Active-high reset + SystemVerilog `logic`
  const [tplHi] = extractModuleTemplates('hi.sv', 'module hi(input logic aclk, input logic rst, output logic ok); endmodule');
  const tbSv = buildTestbenchCode(tplHi, { targetLanguage: 'systemverilog' });
  assert.ok(/logic\s+aclk;/.test(tbSv));
  assert.ok(/logic\s+ok;/.test(tbSv));
  assert.ok(/rst\s*=\s*1;/.test(tbSv));
  assert.ok(/rst\s*=\s*0;/.test(tbSv));

  // VHDL entity testbench
  const [tplVhdl] = extractModuleTemplates('cnt.vhd', [
    'entity cnt is',
    '  generic ( G_MAX : integer := 10 );',
    '  port ( clk : in std_logic; rst_n : in std_logic; q : out std_logic_vector(3 downto 0) );',
    'end entity;',
  ].join('\n'));
  const tbVhdl = buildTestbenchCode(tplVhdl, { targetLanguage: 'vhdl' });
  assert.ok(tbVhdl.includes('entity tb_cnt is'));
  assert.match(tbVhdl, /constant\s+CLK_PERIOD\s*:\s*time\s*:=\s*10 ns;/);
  assert.ok(tbVhdl.includes('u_cnt : entity work.cnt'));
  assert.ok(tbVhdl.includes("rst_n <= '0';"));
  assert.ok(tbVhdl.includes('wait until rising_edge(clk);'));
  assert.ok(tbVhdl.includes("rst_n <= '1';"));
  assert.ok(tbVhdl.includes('-- 在此添加测试激励'));

  // Strict GB2312 round-trip check on generated Chinese comments
  const gbBytes = encodeTextFallback(tbV, 'gb2312');
  assert.equal(new TextDecoder('gb18030').decode(gbBytes), tbV);
});

test('buildNewModuleCode generates valid parsable skeletons for standard, fsm, comb, and axis across Verilog/SV/VHDL', () => {
  for (const language of ['verilog', 'systemverilog', 'vhdl']) {
    const ext = language === 'vhdl' ? 'vhd' : language === 'systemverilog' ? 'sv' : 'v';
    for (const preset of ['standard', 'fsm', 'comb', 'axis']) {
      const code = buildNewModuleCode({ name: `demo_${preset}`, language, preset });
      const parsed = extractModuleTemplates(`demo_${preset}.${ext}`, code);
      assert.equal(parsed.length, 1, `expected 1 parsable module for ${language}/${preset}`);
      assert.equal(parsed[0].name, `demo_${preset}`);
      assert.ok(parsed[0].ports.length >= 2);
      // Verify strict GB2312 compatibility of all generated Chinese comments
      const gb = encodeTextFallback(code, 'gb2312');
      assert.equal(new TextDecoder('gb18030').decode(gb), code);
    }
  }
  assert.throws(() => buildNewModuleCode({ name: '123_bad' }), /非法模块名称/);
});

test('createModuleWizard and generateTestbenchWizard respect Vivado <24.2 GB2312 recommendation and write encoded files', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'fpga-wb-edit-'));
  try {
    const simDir = path.join(tmpDir, 'sim');
    await fsp.mkdir(simDir, { recursive: true });

    const modSavePath = path.join(tmpDir, 'uart_tx.v');
    const tbSavePath = path.join(simDir, 'tb_uart_tx.v');
    const openedUris = [];
    const writtenFiles = new Map();

    let quickPickStep = 0;
    const mockVscode = {
      Uri: { file: p => ({ scheme: 'file', fsPath: p }) },
      workspace: {
        workspaceFolders: [{ uri: { scheme: 'file', fsPath: tmpDir } }],
        fs: {
          async writeFile(uri, bytes) {
            writtenFiles.set(uri.fsPath, Buffer.from(bytes));
            await fsp.writeFile(uri.fsPath, bytes);
          },
        },
      },
      window: {
        activeTextEditor: null,
        async showInputBox(opts) {
          assert.equal(opts.validateInput('9bad') !== null, true);
          assert.equal(opts.validateInput('uart_tx'), null);
          return 'uart_tx';
        },
        async showQuickPick(items) {
          quickPickStep++;
          // Pick Verilog -> FSM -> first (recommended GB2312!) item
          if (quickPickStep === 1) return items.find(i => i.language === 'verilog');
          if (quickPickStep === 2) return items.find(i => i.preset === 'fsm');
          // Verify GB2312 is pre-selected first for Vivado 2023.2!
          assert.equal(items[0].encoding, 'gb2312');
          assert.ok(items[0].label.includes('[推荐] GB2312'));
          return items[0];
        },
        async showSaveDialog(opts) {
          if (opts.defaultUri.fsPath.includes('tb_')) {
            // Verify sim/ directory was auto-detected!
            assert.equal(path.dirname(opts.defaultUri.fsPath), simDir);
            return { scheme: 'file', fsPath: tbSavePath };
          }
          return { scheme: 'file', fsPath: modSavePath };
        },
        async showTextDocument(uri) {
          openedUris.push(uri.fsPath);
        },
        showInformationMessage() {},
      },
    };

    const helpers = {
      getRecommendedEncoding: () => ({
        encoding: 'gb2312',
        label: 'GB2312',
        isLegacyVivado: true,
        reason: 'Vivado 2023.2 默认使用 GB2312',
      }),
      encodeText: encodeTextFallback,
      getProject: () => ({ root: tmpDir, projectType: 'vivado', vivadoVersion: '2023.2' }),
    };

    const tools = new EditingTools(mockVscode, helpers);
    const created = await tools.createModule();
    assert.equal(created.encoding, 'gb2312');
    assert.equal(created.preset, 'fsm');
    assert.ok(writtenFiles.has(modSavePath));
    // Confirm written bytes are GB2312 (not UTF-8!)
    assert.throws(() => new TextDecoder('utf-8', { fatal: true }).decode(writtenFiles.get(modSavePath)));
    assert.equal(new TextDecoder('gb18030').decode(writtenFiles.get(modSavePath)), created.code);

    // Now open the created module in activeTextEditor and run generateTestbenchWizard
    const h = createEditorHarness(created.code, 'verilog', modSavePath);
    mockVscode.window.activeTextEditor = h.editor;
    const tbRes = await tools.generateTestbench();
    assert.equal(tbRes.encoding, 'gb2312');
    assert.ok(tbRes.code.includes('module tb_uart_tx;'));
    assert.equal(new TextDecoder('gb18030').decode(writtenFiles.get(tbSavePath)), tbRes.code);
    assert.deepEqual(openedUris, [modSavePath, tbSavePath]);
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

test('computeMissingInstanceWires & declareInstanceWires insert only undeclared bare wires with matching signedness and ranges', async () => {
  const childSrc = [
    'module dsp_core #(',
    '    parameter WIDTH = 16',
    ') (',
    '    input  wire                    clk,',
    '    input  wire                    rst_n,',
    '    input  wire signed [WIDTH-1:0] sample_in,',
    '    output wire        [31:0]      acc_out,',
    '    output wire                    valid_out,',
    '    output wire        [7:0]       status_out,',
    '    output wire                    unused_out',
    ');',
    'endmodule',
  ].join('\n');
  const [childTpl] = extractModuleTemplates('dsp_core.v', childSrc);

  const parentSrc = [
    'module top (',
    '    input  wire clk,',
    '    input  wire rst_n',
    ');',
    '    localparam FIXED = 1;',
    '    reg [7:0] existing_bus;',
    '',
    '    dsp_core #(',
    '        .WIDTH(24)',
    '    ) u_dsp (',
    '        .clk        ( clk             ),',
    '        .rst_n      ( ~rst_n          ),',
    '        .sample_in  ( w_sample        ),',
    '        .acc_out    ( w_acc           ),',
    '        .valid_out  ( w_valid         ),',
    '        .status_out ( existing_bus[7:0] ),',
    '        .unused_out (                 )',
    '    );',
    'endmodule',
  ].join('\n');

  const cursorOffset = parentSrc.indexOf('u_dsp');
  const res = computeMissingInstanceWires(parentSrc, 'top.v', cursorOffset, name => (name === 'dsp_core' ? childTpl : undefined));

  assert.equal(res.wires.length, 3);
  assert.deepEqual(res.wires.map(w => [w.name, w.signed, w.rangeText]), [
    ['w_sample', true, '[23:0]'], // WIDTH=24 parameter override simplified 24-1 -> 23!
    ['w_acc', false, '[31:0]'],
    ['w_valid', false, ''],
  ]);

  // Apply via declareInstanceWires editor command
  const harness = createEditorHarness(
    parentSrc,
    'verilog',
    'c:\\proj\\rtl\\top.v',
    new Selection(new Position(9, 6), new Position(9, 6))
  );
  const cmdRes = await declareInstanceWires(harness.vscode, {
    lookupModuleTemplate: name => (name === 'dsp_core' ? childTpl : undefined),
  });
  assert.equal(cmdRes.count, 3);
  assert.deepEqual(harness.infoMessages, ['已自动补充 3 条连线声明。']);

  const updated = harness.getText();
  assert.ok(updated.includes([
    '    wire signed [23:0] w_sample;',
    '    wire        [31:0] w_acc;',
    '    wire               w_valid;',
    '    dsp_core #(',
  ].join('\n')));

  // Running a second time finds 0 missing wires and makes no further edit!
  const secondRun = await declareInstanceWires(harness.vscode, {
    lookupModuleTemplate: name => (name === 'dsp_core' ? childTpl : undefined),
  });
  assert.equal(secondRun.count, 0);
  assert.equal(harness.getEditCalls(), 1);
});

test('beginner snippet JSON files are valid JSON, GB2312-compatible, and contain zero unescaped literal $ errors', () => {
  const hdlSnippetsPath = path.join(__dirname, '..', 'snippets', 'hdl-beginner.json');
  const constrSnippetsPath = path.join(__dirname, '..', 'snippets', 'constraints-beginner.json');

  const hdlSnippets = JSON.parse(fs.readFileSync(hdlSnippetsPath, 'utf8'));
  const constrSnippets = JSON.parse(fs.readFileSync(constrSnippetsPath, 'utf8'));

  const hdlPrefixes = new Set(Object.values(hdlSnippets).map(s => s.prefix));
  for (const req of [
    'fpga-module', 'fpga-ff', 'fpga-ff-sync', 'fpga-comb',
    'fpga-fsm3', 'fpga-cnt', 'fpga-edge', 'fpga-sync2', 'fpga-tb',
  ]) {
    assert.ok(hdlPrefixes.has(req), `missing HDL snippet prefix ${req}`);
  }

  const constrPrefixes = new Set(Object.values(constrSnippets).map(s => s.prefix));
  for (const req of [
    'fpga-xdc-clk', 'fpga-xdc-pin', 'fpga-xdc-async', 'fpga-qsf-pin', 'fpga-cst-pin',
  ]) {
    assert.ok(constrPrefixes.has(req), `missing constraint snippet prefix ${req}`);
  }

  // Every `$` in snippet body must either be escaped `\$`, a numeric tabstop `$0`/`$1`, or placeholder `${1:...}`
  for (const [fileLabel, group] of [['hdl-beginner.json', hdlSnippets], ['constraints-beginner.json', constrSnippets]]) {
    for (const [name, entry] of Object.entries(group)) {
      assert.ok(Array.isArray(entry.body) && entry.body.length > 0, `${fileLabel}:${name} body must be non-empty array`);
      const text = entry.body.join('\n');
      // Verify snippet body and description are strictly GB2312-compatible
      assert.equal(new TextDecoder('gb18030').decode(encodeTextFallback(text, 'gb2312')), text);
      assert.equal(new TextDecoder('gb18030').decode(encodeTextFallback(entry.description, 'gb2312')), entry.description);
      for (let i = 0; i < text.length; i++) {
        if (text[i] !== '$') continue;
        if (i > 0 && text[i - 1] === '\\') continue; // properly escaped `\$` (e.g. `\$finish`)
        const rest = text.slice(i);
        const validTabstop = /^\$(?:\d+|\{\d+(?::[^{}]*)?\})/.test(rest);
        assert.ok(validTabstop, `unescaped literal $ in ${fileLabel} -> "${name}" at: ${rest.slice(0, 25)}`);
      }
    }
  }
});

test('Adversarial aligner & missing-wire edge cases: control lines, multi-conn lines, implicit SV ports, dedup, CRLF', async () => {
  // 1. Aligner must never corrupt `if (a == b)`, `for (...)`, `.a(1), .b(2)` one-liners, or inline `/* keep */`
  const tricky = [
    'module t;',
    '    wire /* synthesis_keep */ raw_sig;',
    '    if (a == b) begin',
    '        for (i = 0; i < 8; i = i + 1) begin',
    '            sub u0 (.a(x), .b(y));',
    '        end',
    '    end',
    'endmodule',
  ].join('\n');
  assert.equal(alignHdlText(tricky, 'verilog'), tricky);

  // 2. computeMissingInstanceWires: child default parameter, duplicate actual signal, SV implicit `.port`, typedef var
  const [childTpl] = extractModuleTemplates('sub.sv', [
    'module sub #(parameter W = 12) (',
    '    input  logic [W-1:0] in_a,',
    '    input  logic [W-1:0] in_b,',
    '    output logic [3:0]   imp_bus,',
    '    input  logic         typed_in',
    ');',
    'endmodule',
  ].join('\n'));

  const parentCrlf = [
    'module parent;',
    '    typedef logic my_bit_t;',
    '    my_bit_t existing_typed;',
    '    sub u_sub (',
    '        .in_a(shared_unseen),',
    '        .in_b(shared_unseen),',
    '        .imp_bus,',
    '        .typed_in(existing_typed)',
    '    );',
    'endmodule',
  ].join('\r\n');

  const res = computeMissingInstanceWires(parentCrlf, 'parent.sv', parentCrlf.indexOf('u_sub'), () => childTpl);
  assert.deepEqual(res.wires.map(w => [w.name, w.rangeText]), [
    ['shared_unseen', '[11:0]'], // deduplicated & child default W=12 applied!
    ['imp_bus', '[3:0]'],        // SV implicit `.imp_bus` detected!
  ]);
  assert.ok(res.textToInsert.endsWith('\r\n'));

  // 3. Unknown child module gracefully informs user without editing
  const hUnknown = createEditorHarness(parentCrlf, 'systemverilog', 'c:\\proj\\parent.sv');
  const unknownRes = await declareInstanceWires(hUnknown.vscode, { lookupModuleTemplate: () => undefined });
  assert.equal(unknownRes.count, 0);
  assert.equal(hUnknown.getEditCalls(), 0);
  assert.ok(hUnknown.infoMessages[0].includes('sub'));
});

