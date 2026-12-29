'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { HdlIndex } = require('../src/indexer');
const {
  HdlCompletionProvider,
  ConstraintCompletionProvider,
  AutoCloseBlocks,
  isCommentOrStringAtOffset,
  isConstraintCommentAtOffset,
  expandBusPortRange,
  extractTopPorts,
} = require('../src/completion');

class Position {
  constructor(line, character) {
    this.line = line;
    this.character = character;
  }
}

class Range {
  constructor(startLine, startChar, endLine, endChar) {
    if (typeof startLine === 'object') {
      this.start = startLine;
      this.end = startChar;
    } else {
      this.start = new Position(startLine, startChar);
      this.end = new Position(endLine, endChar);
    }
  }
}

class Selection extends Range {
  constructor(anchor, active) {
    super(anchor, active);
    this.anchor = anchor;
    this.active = active;
    this.isEmpty = anchor.line === active.line && anchor.character === active.character;
  }
}

class CompletionItem {
  constructor(label, kind) {
    this.label = label;
    this.kind = kind;
  }
}

const CompletionItemKind = {
  Field: 4,
  Variable: 5,
  Interface: 7,
  Module: 8,
  Keyword: 13,
  Constant: 20,
};

function createMockDoc(text, languageId = 'verilog', fsPath = 'c:\\proj\\rtl\\demo.v') {
  let currentText = text;
  const getLines = () => currentText.split(/\r?\n/);
  const offsetAt = pos => {
    const eolLen = currentText.includes('\r\n') ? 2 : 1;
    const lines = getLines();
    let off = 0;
    for (let i = 0; i < pos.line && i < lines.length; i++) {
      off += lines[i].length + eolLen;
    }
    return Math.min(currentText.length, off + pos.character);
  };
  const positionAt = offset => {
    const clamped = Math.max(0, Math.min(currentText.length, offset));
    const sub = currentText.slice(0, clamped);
    const parts = sub.split(/\r?\n/);
    return new Position(parts.length - 1, parts.at(-1).length);
  };
  return {
    uri: { scheme: 'file', fsPath },
    languageId,
    getText(range) {
      if (!range) return currentText;
      return currentText.slice(offsetAt(range.start), offsetAt(range.end));
    },
    setText(next) {
      currentText = next;
    },
    lineAt(line) {
      const lines = getLines();
      return { text: lines[line] ?? '' };
    },
    offsetAt,
    positionAt,
  };
}

function createMockVscode(settings = {}) {
  const listeners = [];
  const state = {
    activeTextEditor: null,
    lastEditOptions: null,
  };
  const vscode = {
    Position,
    Range,
    Selection,
    CompletionItem,
    CompletionItemKind,
    window: {
      get activeTextEditor() {
        return state.activeTextEditor;
      },
      set activeTextEditor(ed) {
        state.activeTextEditor = ed;
      },
    },
    workspace: {
      getConfiguration() {
        return {
          get(key, defVal) {
            return Object.prototype.hasOwnProperty.call(settings, key) ? settings[key] : defVal;
          },
        };
      },
      onDidChangeTextDocument(fn) {
        listeners.push(fn);
        return {
          dispose() {
            const idx = listeners.indexOf(fn);
            if (idx >= 0) listeners.splice(idx, 1);
          },
        };
      },
    },
    _fireDocChange(event) {
      for (const fn of [...listeners]) fn(event);
    },
    _state: state,
  };
  return vscode;
}

function createMockEditor(doc, cursorPos, options = { tabSize: 4, insertSpaces: true }) {
  const editor = {
    document: doc,
    options,
    selection: new Selection(cursorPos, cursorPos),
    selections: [],
    lastEditOptions: undefined,
    async edit(callback, editOptions) {
      editor.lastEditOptions = editOptions;
      const ops = [];
      const builder = {
        insert(pos, text) {
          ops.push({ type: 'insert', start: doc.offsetAt(pos), end: doc.offsetAt(pos), text });
        },
        replace(range, text) {
          ops.push({ type: 'replace', start: doc.offsetAt(range.start), end: doc.offsetAt(range.end), text });
        },
      };
      callback(builder);
      ops.sort((a, b) => b.start - a.start);
      let next = doc.getText();
      for (const op of ops) {
        next = next.slice(0, op.start) + op.text + next.slice(op.end);
      }
      doc.setText(next);
      return true;
    },
  };
  editor.selections = [editor.selection];
  return editor;
}

test('isCommentOrStringAtOffset detects line comments, block comments, and strings in Verilog and VHDL', () => {
  const vSrc = [
    'module m;',
    '    // line comment clk',
    '    /* block',
    '       comment rst_n */ wire ok;',
    '    initial $display("hello clk \\" still string");',
    'endmodule',
  ].join('\n');

  assert.equal(isCommentOrStringAtOffset(vSrc, vSrc.indexOf('clk'), 'verilog'), true);
  assert.equal(isCommentOrStringAtOffset(vSrc, vSrc.indexOf('rst_n'), 'verilog'), true);
  assert.equal(isCommentOrStringAtOffset(vSrc, vSrc.indexOf('wire ok'), 'verilog'), false);
  assert.equal(isCommentOrStringAtOffset(vSrc, vSrc.indexOf('hello clk') + 3, 'verilog'), true);
  assert.equal(isCommentOrStringAtOffset(vSrc, vSrc.indexOf('still string'), 'verilog'), true);
  assert.equal(isCommentOrStringAtOffset(vSrc, vSrc.indexOf('endmodule') + 2, 'verilog'), false);

  const vhdlSrc = [
    'architecture rtl of m is',
    '    -- vhdl line comment sig_a',
    'begin',
    '    if clk\'event and clk = \'1\' then',
    '        report "string sig_b ""escaped"" end";',
    '    end if;',
    'end architecture;',
  ].join('\n');

  assert.equal(isCommentOrStringAtOffset(vhdlSrc, vhdlSrc.indexOf('sig_a'), 'vhdl'), true);
  // Attribute tick clk'event must NOT open an unclosed string!
  assert.equal(isCommentOrStringAtOffset(vhdlSrc, vhdlSrc.indexOf('and clk'), 'vhdl'), false);
  assert.equal(isCommentOrStringAtOffset(vhdlSrc, vhdlSrc.indexOf('sig_b'), 'vhdl'), true);
  assert.equal(isCommentOrStringAtOffset(vhdlSrc, vhdlSrc.indexOf('end if'), 'vhdl'), false);
});

test('HdlCompletionProvider returns ports first, parameters, local signals, project modules, and keywords', () => {
  const index = new HdlIndex();
  index.update('c:\\proj\\rtl\\uart_rx.v', 'module uart_rx(input wire clk, output wire [7:0] rx_byte); endmodule');
  index.update('c:\\proj\\rtl\\fifo_sync.sv', 'module fifo_sync(input logic clk); endmodule');

  const topText = [
    'module top #(',
    '    parameter WIDTH = 32',
    ') (',
    '    input  wire [31:0] data_in,',
    '    output reg         valid_out',
    ');',
    '    localparam DEPTH = 16;',
    '    logic [7:0] rx_buf;',
    '    wire        ready_flag;',
    '    ',
    'endmodule',
  ].join('\n');
  index.update('c:\\proj\\rtl\\top.sv', topText);

  const vscode = createMockVscode();
  const provider = new HdlCompletionProvider(vscode, () => ({ index }));
  const doc = createMockDoc(topText, 'systemverilog', 'c:\\proj\\rtl\\top.sv');

  const items = provider.provideCompletionItems(doc, new Position(9, 4));
  const byLabel = new Map(items.map(item => [item.label, item]));

  // 1. Ports
  const pIn = byLabel.get('data_in');
  assert.ok(pIn);
  assert.equal(pIn.kind, CompletionItemKind.Interface);
  assert.equal(pIn.detail, '输入端口 wire [31:0]');
  assert.ok(pIn.sortText.startsWith('0_'));

  const pOut = byLabel.get('valid_out');
  assert.ok(pOut);
  assert.equal(pOut.detail, '输出端口 reg');

  // 2. Parameters & Localparams
  const paramW = byLabel.get('WIDTH');
  assert.ok(paramW);
  assert.equal(paramW.kind, CompletionItemKind.Constant);
  assert.equal(paramW.detail, '参数 = 32');
  assert.ok(paramW.sortText.startsWith('1_'));

  const paramD = byLabel.get('DEPTH');
  assert.ok(paramD);
  assert.equal(paramD.kind, CompletionItemKind.Constant);
  assert.equal(paramD.detail, '参数 = 16');

  // 3. Local Signals
  const sigBuf = byLabel.get('rx_buf');
  assert.ok(sigBuf);
  assert.equal(sigBuf.kind, CompletionItemKind.Variable);
  assert.equal(sigBuf.detail, '内部信号 logic [7:0]');
  assert.ok(sigBuf.sortText.startsWith('2_'));

  const sigReady = byLabel.get('ready_flag');
  assert.ok(sigReady);
  assert.equal(sigReady.detail, '内部信号 wire');

  // 4. Project Modules (excluding self `top`)
  assert.equal(byLabel.has('top'), false);
  const modUart = byLabel.get('uart_rx');
  assert.ok(modUart);
  assert.equal(modUart.kind, CompletionItemKind.Module);
  assert.equal(modUart.detail, '工程模块 (uart_rx.v)');
  assert.ok(modUart.sortText.startsWith('3_'));

  // 5. Keywords
  const kwFf = byLabel.get('always_ff');
  assert.ok(kwFf);
  assert.equal(kwFf.kind, CompletionItemKind.Keyword);
  assert.ok(kwFf.sortText.startsWith('4_'));

  // Verify ports sort strictly ahead of parameters, signals, modules, and keywords
  assert.ok(pIn.sortText < paramW.sortText);
  assert.ok(paramW.sortText < sigBuf.sortText);
  assert.ok(sigBuf.sortText < modUart.sortText);
  assert.ok(modUart.sortText < kwFf.sortText);
});

test('HdlCompletionProvider supports VHDL entities/architectures and respects completion.enabled + comment suppression', () => {
  const vhdlText = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity ctrl is',
    '    generic ( G_WIDTH : integer := 12 );',
    '    port (',
    '        clk_i : in std_logic;',
    '        dout_o : out std_logic_vector(7 downto 0)',
    '    );',
    'end entity ctrl;',
    'architecture rtl of ctrl is',
    '    constant C_LIMIT : integer := 64;',
    '    signal cnt_s : std_logic_vector(7 downto 0);',
    'begin',
    '    -- comment line',
    '    ',
    'end architecture rtl;',
  ].join('\n');

  const vscode = createMockVscode();
  const provider = new HdlCompletionProvider(vscode, () => ({}));
  const doc = createMockDoc(vhdlText, 'vhdl', 'c:\\proj\\rtl\\ctrl.vhd');

  // Inside `-- comment line` -> suppressed!
  assert.deepEqual(provider.provideCompletionItems(doc, new Position(13, 10)), []);

  // Active code line
  const items = provider.provideCompletionItems(doc, new Position(14, 4));
  const byLabel = new Map(items.map(i => [i.label, i]));
  assert.equal(byLabel.get('clk_i')?.detail, '输入端口 std_logic');
  assert.equal(byLabel.get('dout_o')?.detail, '输出端口 std_logic_vector(7 downto 0)');
  assert.equal(byLabel.get('G_WIDTH')?.detail, '参数 = 12');
  assert.equal(byLabel.get('C_LIMIT')?.detail, '参数 = 64');
  assert.equal(byLabel.get('cnt_s')?.detail, '内部信号 std_logic_vector(7 downto 0)');
  assert.equal(byLabel.get('rising_edge')?.kind, CompletionItemKind.Keyword);

  // Disabled via setting
  const disabledVscode = createMockVscode({ 'completion.enabled': false });
  const disabledProvider = new HdlCompletionProvider(disabledVscode, () => ({}));
  assert.deepEqual(disabledProvider.provideCompletionItems(doc, new Position(14, 4)), []);
});

test('ConstraintCompletionProvider suggests top ports and <=64-bit bus indices across XDC/SDC/LPF/PDC/QSF/CST', () => {
  const topPorts = [
    { name: 'sys_clk', direction: 'input', typeText: 'wire', rangeText: '' },
    { name: 'led', direction: 'output', typeText: 'wire', rangeText: '[3:0]' },
    { name: 'wide_bus', direction: 'input', typeText: 'wire', rangeText: '[127:0]' },
    { name: 'sw', direction: 'input', typeText: 'wire', rangeText: '[7:0]' },
  ];

  const vscode = createMockVscode();
  const provider = new ConstraintCompletionProvider(vscode, () => topPorts);

  // 1. XDC get_ports with bus name prefix -> returns base `led` AND `led[0]..led[3]`
  const xdcDoc = createMockDoc('set_property PACKAGE_PIN R4 [get_ports {le', 'xdc', 'c:\\proj\\constrs\\top.xdc');
  const xdcItems = provider.provideCompletionItems(xdcDoc, new Position(0, 42));
  const xdcLabels = xdcItems.map(i => i.label);
  assert.ok(xdcLabels.includes('led'));
  assert.ok(xdcLabels.includes('led[0]'));
  assert.ok(xdcLabels.includes('led[3]'));
  assert.equal(xdcItems.find(i => i.label === 'led').detail, '顶层输出端口 [3:0]');
  assert.equal(xdcItems.find(i => i.label === 'sys_clk').detail, '顶层输入端口');
  // 128-bit bus exceeds 64-bit expansion cap -> base port only, no bit explosion
  assert.equal(xdcLabels.includes('wide_bus[0]'), false);

  // 2. Gowin CST inside quotes with `[` typed -> replaces `sw[` cleanly with `sw[0]..sw[7]`
  const cstLine = 'IO_LOC "sw[';
  const cstDoc = createMockDoc(cstLine, 'cst', 'c:\\proj\\constrs\\pins.cst');
  const cstItems = provider.provideCompletionItems(cstDoc, new Position(0, cstLine.length));
  assert.equal(cstItems.length, 8);
  assert.equal(cstItems[0].label, 'sw[0]');
  assert.equal(cstItems[7].label, 'sw[7]');
  assert.equal(cstItems[0].detail, '顶层输入端口 [7:0]');
  assert.equal(cstItems[0].range.start.character, 8); // points right at `sw[`

  // 3. Quartus QSF, Lattice LPF/PRF, Microchip PDC, SDC/FDC/NDC contexts (all 9 constraint extensions)
  const dialectCases = [
    ['set_property IOSTANDARD LVCMOS33 [get_ports ', 'xdc', 'top.xdc'],
    ['set_location_assignment PIN_E1 -to ', 'qsf', 'top.qsf'],
    ['IO_PORT "', 'cst', 'top.cst'],
    ['LOCATE COMP "', 'lpf', 'top.lpf'],
    ['IOBUF PORT "', 'prf', 'top.prf'],
    ['set_io -port_name {', 'pdc', 'top.pdc'],
    ['create_clock -period 10 [get_ports ', 'sdc', 'top.sdc'],
    ['get_ports ', 'fdc', 'top.fdc'],
    ['get_ports ', 'ndc', 'top.ndc'],
  ];
  for (const [line, lang, file] of dialectCases) {
    const d = createMockDoc(line, lang, `c:\\proj\\${file}`);
    const res = provider.provideCompletionItems(d, new Position(0, line.length));
    assert.ok(res.some(i => i.label === 'sys_clk'), `expected sys_clk in ${file}`);
  }

  // 4. Suppress inside `#` comments (XDC/QSF) and `//` or `/* */` comments (CST/LPF)
  const xdcComment = createMockDoc('# get_ports {led', 'xdc', 'c:\\proj\\top.xdc');
  assert.deepEqual(provider.provideCompletionItems(xdcComment, new Position(0, 16)), []);
  const cstComment = createMockDoc('// IO_LOC "led', 'cst', 'c:\\proj\\top.cst');
  assert.deepEqual(provider.provideCompletionItems(cstComment, new Position(0, 14)), []);
  assert.equal(isConstraintCommentAtOffset('/* IO_LOC "led */', 12, 'top.cst'), true);

  // 5. expandBusPortRange & extractTopPorts helper check
  assert.deepEqual(expandBusPortRange('(3 downto 0)'), [0, 1, 2, 3]);
  const idx = new HdlIndex();
  const rtlSrc = 'module demo_top(input wire clk, output wire [1:0] led); endmodule';
  const mods = idx.update('c:\\proj\\demo_top.v', rtlSrc);
  const texts = new Map([[process.platform === 'win32' ? 'c:\\proj\\demo_top.v' : '/proj/demo_top.v', rtlSrc]]);
  const extracted = extractTopPorts({ topModules: mods, texts });
  assert.deepEqual(extracted.map(p => [p.name, p.direction, p.rangeText]), [
    ['clk', 'input', ''],
    ['led', 'output', '[1:0]'],
  ]);
});

test('AutoCloseBlocks auto-closes unbalanced begin, case, generate, fork, and VHDL blocks on single Enter', async () => {
  const vscode = createMockVscode();
  const autoClose = new AutoCloseBlocks(vscode);

  // 1. Nested `if (en) begin` inside already-closed `always ... begin ... end`
  const doc = createMockDoc([
    'module m(input clk, input en);',
    '    always @(posedge clk) begin',
    '        if (en) begin',
    '            ',
    '    end',
    'endmodule',
  ].join('\n'), 'verilog');
  const editor = createMockEditor(doc, new Position(3, 12));
  vscode.window.activeTextEditor = editor;

  vscode._fireDocChange({
    document: doc,
    contentChanges: [{
      range: new Range(2, 21, 2, 21),
      rangeLength: 0,
      text: '\n            ',
    }],
  });
  const changed = await autoClose.lastEditPromise;
  assert.equal(changed, true);
  assert.deepEqual(editor.lastEditOptions, { undoStopBefore: false, undoStopAfter: false });
  assert.equal(doc.getText(), [
    'module m(input clk, input en);',
    '    always @(posedge clk) begin',
    '        if (en) begin',
    '            ',
    '        end',
    '    end',
    'endmodule',
  ].join('\n'));
  assert.equal(editor.selection.active.line, 3);
  assert.equal(editor.selection.active.character, 12);

  // 2. Pressing Enter again on an ALREADY-BALANCED `begin...end` must NOT insert duplicate `end`
  doc.setText([
    'module m(input clk, input en);',
    '    always @(posedge clk) begin',
    '        if (en) begin',
    '            ',
    '            q <= 1;',
    '        end',
    '    end',
    'endmodule',
  ].join('\n'));
  vscode._fireDocChange({
    document: doc,
    contentChanges: [{
      range: new Range(2, 21, 2, 21),
      rangeLength: 0,
      text: '\n            ',
    }],
  });
  assert.equal(await autoClose.lastEditPromise, false);

  // 3. `case (state)`, `begin : named_blk // comment`, `generate`, and `fork`
  for (const [openerLine, expectedCloser] of [
    ['    casez (sel[1:0]) // 选择', '    endcase'],
    ['    begin : u_blk // 命名块', '    end'],
    ['    generate', '    endgenerate'],
    ['    fork', '    join'],
  ]) {
    const d = createMockDoc(`module t;\n${openerLine}\n    \nendmodule`, 'systemverilog');
    const ed = createMockEditor(d, new Position(2, 4));
    vscode.window.activeTextEditor = ed;
    vscode._fireDocChange({
      document: d,
      contentChanges: [{ range: new Range(1, openerLine.length, 1, openerLine.length), rangeLength: 0, text: '\n    ' }],
    });
    assert.equal(await autoClose.lastEditPromise, true, `should close ${openerLine}`);
    assert.ok(d.getText().includes(`\n        \n${expectedCloser}\nendmodule`));
    assert.equal(ed.selection.active.line, 2);
    assert.equal(ed.selection.active.character, 8);
  }

  // 4. Multi-line paste or comment line must NOT trigger
  const pasteDoc = createMockDoc('module t;\n    begin\n        a = 1;\nendmodule', 'verilog');
  vscode.window.activeTextEditor = createMockEditor(pasteDoc, new Position(2, 14));
  vscode._fireDocChange({
    document: pasteDoc,
    contentChanges: [{ range: new Range(1, 9, 1, 9), rangeLength: 0, text: '\n        a = 1;' }],
  });
  assert.equal(await autoClose.lastEditPromise, false);

  const commentDoc = createMockDoc('module t;\n    // if (a) begin\n    \nendmodule', 'verilog');
  vscode.window.activeTextEditor = createMockEditor(commentDoc, new Position(2, 4));
  vscode._fireDocChange({
    document: commentDoc,
    contentChanges: [{ range: new Range(1, 19, 1, 19), rangeLength: 0, text: '\n    ' }],
  });
  assert.equal(await autoClose.lastEditPromise, false);

  // Block comment spanning over `begin` must NOT trigger
  const blockCommentDoc = createMockDoc('module t;\n/*\n    if (a) begin\n    \n*/\nendmodule', 'verilog');
  vscode.window.activeTextEditor = createMockEditor(blockCommentDoc, new Position(3, 4));
  vscode._fireDocChange({
    document: blockCommentDoc,
    contentChanges: [{ range: new Range(2, 16, 2, 16), rangeLength: 0, text: '\n    ' }],
  });
  assert.equal(await autoClose.lastEditPromise, false);

  // VHDL `if ... then` auto-closes `end if;`, while `elsif ... then` inside closed `if` does NOT duplicate
  const vhdlIfDoc = createMockDoc('architecture rtl of t is\nbegin\n    if rst_n = \'0\' then\n        \nend architecture;', 'vhdl');
  vscode.window.activeTextEditor = createMockEditor(vhdlIfDoc, new Position(3, 8));
  vscode._fireDocChange({
    document: vhdlIfDoc,
    contentChanges: [{ range: new Range(2, 23, 2, 23), rangeLength: 0, text: '\n        ' }],
  });
  assert.equal(await autoClose.lastEditPromise, true);
  assert.ok(vhdlIfDoc.getText().includes('    end if;\nend architecture;'));

  // 5. Respects `editing.autoCloseBlocks = false`
  const offVscode = createMockVscode({ 'editing.autoCloseBlocks': false });
  const offAuto = new AutoCloseBlocks(offVscode);
  const offDoc = createMockDoc('module t;\n    begin\n        \nendmodule', 'verilog');
  offVscode.window.activeTextEditor = createMockEditor(offDoc, new Position(2, 8));
  offVscode._fireDocChange({
    document: offDoc,
    contentChanges: [{ range: new Range(1, 9, 1, 9), rangeLength: 0, text: '\n        ' }],
  });
  assert.equal(await offAuto.lastEditPromise, false);

  autoClose.dispose();
  offAuto.dispose();
});

test('Adversarial completion & AutoCloseBlocks edge cases: non-ANSI ports, multi-module scoping, directives, CRLF, flags', async () => {
  const vscode = createMockVscode();
  const hdlProvider = new HdlCompletionProvider(vscode, () => ({}));

  // 1. Non-ANSI ports + comma-separated signal list + multi-module isolation
  const multiSrc = [
    'module first(a);',
    '    input a;',
    '    wire secret_first_only;',
    'endmodule',
    'module second(clk, dout);',
    '    input clk;',
    '    output [7:0] dout;',
    '    reg [7:0] dout;',
    '    wire [3:0] lane_a, lane_b;',
    '    ',
  ].join('\n'); // Notice `second` is even unclosed (no `endmodule` typed yet!)
  const multiDoc = createMockDoc(multiSrc, 'verilog', 'c:\\proj\\multi.v');

  // Cancelled token returns []
  assert.deepEqual(hdlProvider.provideCompletionItems(multiDoc, new Position(9, 4), { isCancellationRequested: true }), []);

  const items = hdlProvider.provideCompletionItems(multiDoc, new Position(9, 4));
  const byLabel = new Map(items.map(i => [i.label, i]));
  assert.equal(byLabel.has('secret_first_only'), false, 'must isolate symbols to enclosing module');
  assert.equal(items.filter(i => i.label === 'dout').length, 1, 'non-ANSI output+reg port must not duplicate');
  assert.equal(byLabel.get('dout')?.detail, '输出端口 reg [7:0]');
  assert.equal(byLabel.get('lane_a')?.detail, '内部信号 wire [3:0]');
  assert.equal(byLabel.get('lane_b')?.detail, '内部信号 wire [3:0]');

  // 2. ConstraintCompletionProvider: flag prefix `-to` vs `-to `, parameterized bus, `[0:2]` ascending bus, blank line
  const constrProvider = new ConstraintCompletionProvider(vscode, () => [
    { name: 'asc_bus', direction: 'inout', typeText: 'wire', rangeText: '[0:2]' },
    { name: 'param_bus', direction: 'input', typeText: 'wire', rangeText: '[W-1:0]' },
  ]);
  const blankXdc = createMockDoc('   ', 'xdc', 'c:\\proj\\top.xdc');
  assert.deepEqual(constrProvider.provideCompletionItems(blankXdc, new Position(0, 3)), []);

  const flagQsf = createMockDoc('set_location_assignment PIN_A1 -to', 'qsf', 'c:\\proj\\top.qsf');
  assert.deepEqual(constrProvider.provideCompletionItems(flagQsf, new Position(0, 34)), []);

  const ascXdc = createMockDoc('get_ports asc_', 'xdc', 'c:\\proj\\top.xdc');
  const ascItems = constrProvider.provideCompletionItems(ascXdc, new Position(0, 14));
  assert.deepEqual(ascItems.map(i => i.label), ['asc_bus', 'asc_bus[0]', 'asc_bus[1]', 'asc_bus[2]', 'param_bus']);
  assert.equal(ascItems[0].detail, '顶层双向端口 [0:2]');

  const paramXdc = createMockDoc('get_ports param_', 'xdc', 'c:\\proj\\top.xdc');
  const paramItems = constrProvider.provideCompletionItems(paramXdc, new Position(0, 16));
  assert.deepEqual(paramItems.map(i => i.label), ['asc_bus', 'param_bus']);

  // 3. AutoCloseBlocks: CRLF preservation, `begin_keywords directive, Undo/Redo skip, VHDL elsif/case/loop
  const autoClose = new AutoCloseBlocks(vscode);

  // `begin_keywords directive must NOT auto-close
  const dirDoc = createMockDoc('`begin_keywords "1364-2005"\n', 'verilog');
  vscode.window.activeTextEditor = createMockEditor(dirDoc, new Position(1, 0));
  vscode._fireDocChange({
    document: dirDoc,
    contentChanges: [{ range: new Range(0, 27, 0, 27), rangeLength: 0, text: '\n' }],
  });
  assert.equal(await autoClose.lastEditPromise, false);

  // Undo reason (1) must NOT auto-close
  const undoDoc = createMockDoc('module m;\n    begin\n        \nendmodule', 'verilog');
  vscode.window.activeTextEditor = createMockEditor(undoDoc, new Position(2, 8));
  vscode._fireDocChange({
    document: undoDoc,
    reason: 1,
    contentChanges: [{ range: new Range(1, 9, 1, 9), rangeLength: 0, text: '\n        ' }],
  });
  assert.equal(await autoClose.lastEditPromise, false);

  // CRLF preservation
  const crlfDoc = createMockDoc('module m;\r\n    begin\r\n        \r\nendmodule', 'verilog');
  vscode.window.activeTextEditor = createMockEditor(crlfDoc, new Position(2, 8));
  vscode._fireDocChange({
    document: crlfDoc,
    contentChanges: [{ range: new Range(1, 9, 1, 9), rangeLength: 0, text: '\r\n        ' }],
  });
  assert.equal(await autoClose.lastEditPromise, true);
  assert.equal(crlfDoc.getText(), 'module m;\r\n    begin\r\n        \r\n    end\r\nendmodule');

  // Standalone `module foo(input clk);` + Enter auto-closes `endmodule` when missing
  const modOpenDoc = createMockDoc('module blink(input wire clk);\n', 'verilog');
  const modOpenEd = createMockEditor(modOpenDoc, new Position(1, 0));
  vscode.window.activeTextEditor = modOpenEd;
  vscode._fireDocChange({
    document: modOpenDoc,
    contentChanges: [{ range: new Range(0, 29, 0, 29), rangeLength: 0, text: '\n' }],
  });
  assert.equal(await autoClose.lastEditPromise, true);
  assert.equal(modOpenDoc.getText(), 'module blink(input wire clk);\n    \nendmodule');
  assert.equal(modOpenEd.selection.active.line, 1);
  assert.equal(modOpenEd.selection.active.character, 4);

  // VHDL `elsif` inside balanced `if ... end if;` must NOT add another `end if;`, while `case` and `loop` close properly
  const elsifDoc = createMockDoc([
    'architecture rtl of m is',
    'begin',
    '    if a = \'1\' then',
    '        y <= \'0\';',
    '    elsif b = \'1\' then',
    '        ',
    '    end if;',
    'end architecture;',
  ].join('\n'), 'vhdl');
  vscode.window.activeTextEditor = createMockEditor(elsifDoc, new Position(5, 8));
  vscode._fireDocChange({
    document: elsifDoc,
    contentChanges: [{ range: new Range(4, 22, 4, 22), rangeLength: 0, text: '\n        ' }],
  });
  assert.equal(await autoClose.lastEditPromise, false);

  for (const [vhdlOpener, vhdlCloser] of [
    ['    case state is', '    end case;'],
    ['    for i in 0 to 7 loop', '    end loop;'],
  ]) {
    const vd = createMockDoc(`architecture rtl of m is\nbegin\n${vhdlOpener}\n        \nend architecture;`, 'vhdl');
    vscode.window.activeTextEditor = createMockEditor(vd, new Position(3, 8));
    vscode._fireDocChange({
      document: vd,
      contentChanges: [{ range: new Range(2, vhdlOpener.length, 2, vhdlOpener.length), rangeLength: 0, text: '\n        ' }],
    });
    assert.equal(await autoClose.lastEditPromise, true);
    assert.ok(vd.getText().includes(`\n${vhdlCloser}\nend architecture;`));
  }

  autoClose.dispose();
});

