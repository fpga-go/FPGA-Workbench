'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  findMatchingBlock,
  findEnclosingBlock,
  scanPairedBlocks,
  computeHdlDocumentHighlights,
  provideHdlDocumentHighlights,
  jumpToMatchingBlock,
  selectMatchingBlock,
  offsetToPosition,
  positionToOffset
} = require('../src/block-nav');

function nthIndexOf(text, needle, occurrence = 1) {
  let idx = -1;
  let from = 0;
  for (let n = 0; n < occurrence; n++) {
    idx = text.indexOf(needle, from);
    assert.notEqual(idx, -1, `Could not find occurrence #${occurrence} of "${needle}"`);
    from = idx + needle.length;
  }
  return idx;
}

test('Verilog/SystemVerilog findMatchingBlock pairs nested modules, begin/end, case*, generate, subprograms, SV OOP, fork/join*, regions, and brackets while ignoring comments/strings', () => {
  const svSource = [
    '// #region 顶层包与接口区',
    'package bus_pkg;',
    '  typedef class fwd_only; // forward typedef must NOT need endclass!',
    '  import "DPI-C" function int c_helper(input int x); // DPI prototype must NOT need endfunction!',
    '  class pkt_cfg;',
    '    extern function void build();',
    '    function int calc(input int a);',
    '      return (a + 1);',
    '    endfunction',
    '  endclass',
    'endpackage',
    '',
    'interface axis_if(input logic aclk);',
    '  logic tvalid;',
    'endinterface',
    '// #endregion',
    '',
    'module top_ctrl #(',
    '  parameter int WIDTH = 8',
    ') (',
    '  input  logic             clk,',
    '  input  logic             rst_n,',
    '  input  logic [WIDTH-1:0] din',
    ');',
    '  // Fake keywords in comments: begin end case module endmodule ( [ {',
    '  localparam string BANNER = "begin module ( [ { endmodule end";',
    '  wire \\escaped(begin = 1\'b0;',
    '',
    '  generate',
    '    if (WIDTH > 4) begin : gen_wide',
    '      always_ff @(posedge clk or negedge rst_n) begin',
    '        if (!rst_n) begin',
    '          // reset branch',
    '        end else begin',
    '          casez (din[3:0])',
    '            4\'b1???: begin',
    '            end',
    '            default: ;',
    '          endcase',
    '        end',
    '      end',
    '    end',
    '  endgenerate',
    '',
    '  task automatic run_sim();',
    '    fork',
    '      begin : thread_a end',
    '    join_none',
    '    wait fork;',
    '    disable fork;',
    '  endtask',
    'endmodule'
  ].join('\n');

  // 1. #region <-> #endregion
  const regOpen = nthIndexOf(svSource, '#region');
  const regClose = nthIndexOf(svSource, '#endregion');
  assert.equal(findMatchingBlock(svSource, regOpen, 'systemverilog').target.start, regClose);
  assert.equal(findMatchingBlock(svSource, regClose + 3, 'systemverilog').target.start, regOpen);

  // 2. package <-> endpackage, class <-> endclass, function <-> endfunction (with typedef/DPI/extern prototypes ignored!)
  const pkgOpen = nthIndexOf(svSource, 'package');
  const pkgClose = nthIndexOf(svSource, 'endpackage');
  assert.equal(findMatchingBlock(svSource, pkgOpen, 'systemverilog').target.start, pkgClose);
  assert.equal(findMatchingBlock(svSource, pkgClose, 'systemverilog').target.start, pkgOpen);

  const clsOpen = svSource.indexOf('class pkt_cfg');
  const clsClose = nthIndexOf(svSource, 'endclass', 2); // first 'endclass' is inside comment
  assert.equal(findMatchingBlock(svSource, clsOpen, 'systemverilog').target.start, clsClose);
  assert.equal(findMatchingBlock(svSource, clsClose, 'systemverilog').target.start, clsOpen);

  const fnOpen = svSource.indexOf('function int calc');
  const fnClose = svSource.lastIndexOf('endfunction');
  assert.equal(findMatchingBlock(svSource, fnOpen, 'systemverilog').target.start, fnClose);

  // 3. interface <-> endinterface
  const ifOpen = nthIndexOf(svSource, 'interface');
  const ifClose = nthIndexOf(svSource, 'endinterface');
  assert.equal(findMatchingBlock(svSource, ifOpen, 'systemverilog').target.start, ifClose);
  assert.equal(findMatchingBlock(svSource, ifClose, 'systemverilog').target.start, ifOpen);

  // 4. module <-> endmodule (ignoring fake "module"/"endmodule" inside comment and string!)
  const modOpen = svSource.indexOf('\nmodule top_ctrl') + 1;
  const modClose = svSource.lastIndexOf('endmodule');
  assert.equal(findMatchingBlock(svSource, modOpen, 'systemverilog').target.start, modClose);
  assert.equal(findMatchingBlock(svSource, modClose, 'systemverilog').target.start, modOpen);

  // 5. generate <-> endgenerate & casez <-> endcase
  const genOpen = nthIndexOf(svSource, 'generate');
  const genClose = nthIndexOf(svSource, 'endgenerate');
  assert.equal(findMatchingBlock(svSource, genOpen, 'systemverilog').target.start, genClose);

  const caseOpen = nthIndexOf(svSource, 'casez');
  const caseClose = nthIndexOf(svSource, 'endcase');
  assert.equal(findMatchingBlock(svSource, caseOpen, 'systemverilog').target.start, caseClose);
  assert.equal(findMatchingBlock(svSource, caseClose, 'systemverilog').target.start, caseOpen);

  // 6. Nested begin <-> end (`begin : gen_wide` <-> its matching outer `end` right before `endgenerate`)
  const genBegin = svSource.indexOf('begin : gen_wide');
  const genBeginEnd = svSource.indexOf('    end\n  endgenerate') + 4;
  assert.equal(findMatchingBlock(svSource, genBegin, 'systemverilog').target.start, genBeginEnd);
  assert.equal(findMatchingBlock(svSource, genBeginEnd, 'systemverilog').target.start, genBegin);

  // 7. task <-> endtask and fork <-> join_none (ignoring `wait fork;` and `disable fork;`!)
  const taskOpen = svSource.indexOf('task automatic');
  const taskClose = svSource.indexOf('endtask');
  assert.equal(findMatchingBlock(svSource, taskOpen, 'systemverilog').target.start, taskClose);

  const forkOpen = svSource.indexOf('    fork\n') + 4;
  const joinClose = svSource.indexOf('join_none');
  assert.equal(findMatchingBlock(svSource, forkOpen, 'systemverilog').target.start, joinClose);
  assert.equal(findMatchingBlock(svSource, joinClose, 'systemverilog').target.start, forkOpen);

  // 8. Brackets () / [] / {} ignoring escaped `\escaped(begin` and string/comment brackets
  const paramParenOpen = svSource.indexOf('#(') + 1;
  const paramParenClose = svSource.indexOf(') (');
  assert.equal(findMatchingBlock(svSource, paramParenOpen, 'systemverilog').target.start, paramParenClose);
  assert.equal(findMatchingBlock(svSource, paramParenClose, 'systemverilog').target.start, paramParenOpen);

  const busBracketOpen = svSource.indexOf('[WIDTH-1:0]');
  const busBracketClose = busBracketOpen + '[WIDTH-1:0]'.length - 1;
  assert.equal(findMatchingBlock(svSource, busBracketOpen, 'systemverilog').target.start, busBracketClose);

  // Cursor inside string literal or comment returns null
  const inStringBegin = svSource.indexOf('"begin module') + 2;
  assert.equal(findMatchingBlock(svSource, inStringBegin, 'systemverilog'), null);
});

test('VHDL findMatchingBlock pairs entity, architecture, package, component, record, subprograms, process, if, case, loop, and generate cleanly', () => {
  const vhdlSource = [
    '-- #region 数据包定义',
    'package ctrl_pkg is',
    '  type cfg_rec is record',
    '    en : bit;',
    '  end record cfg_rec;',
    '  function proto_only(x : integer) return integer; -- prototype has NO end function!',
    'end package ctrl_pkg;',
    '',
    'package body ctrl_pkg is',
    '  function proto_only(x : integer) return integer is',
    '  begin',
    '    return (x + 1);',
    '  end function proto_only;',
    '  procedure reset_proc(signal s : out bit) is',
    '  begin',
    '    s <= \'0\';',
    '  end procedure;',
    'end package body ctrl_pkg;',
    '-- #endregion',
    '',
    'entity top_ent is',
    '  port (clk : in bit; rst : in bit);',
    'end top_ent;',
    '',
    'architecture rtl of top_ent is',
    '  component sub_comp is',
    '    port (a : in bit);',
    '  end component;',
    '  constant QUOTE_TEST : string := "if process ( end if;";',
    '  constant CHAR_PAREN : character := \'(\';',
    'begin',
    '  u_sub : entity work.sub_mod port map (a => clk); -- direct entity instantiation has NO end!',
    '',
    '  gen_if : if true generate',
    '    gen_for : for i in 0 to 3 generate',
    '      p_main : postponed process(clk)',
    '      begin',
    '        if rst = \'1\' then',
    '          for k in 0 to 1 loop',
    '            case k is',
    '              when 0 => null;',
    '              when others => null;',
    '            end case;',
    '          end loop;',
    '        end if;',
    '      end postponed process p_main;',
    '    end generate gen_for;',
    '  end generate gen_if;',
    'end rtl;'
  ].join('\n');

  // package & package body
  const pkgOpen = vhdlSource.indexOf('package ctrl_pkg');
  const pkgClose = vhdlSource.indexOf('end package ctrl_pkg');
  assert.equal(findMatchingBlock(vhdlSource, pkgOpen, 'vhdl').target.start, pkgClose);
  assert.equal(findMatchingBlock(vhdlSource, pkgClose + 5, 'vhdl').target.start, pkgOpen);

  const pkgBodyOpen = vhdlSource.indexOf('package body ctrl_pkg');
  const pkgBodyClose = vhdlSource.indexOf('end package body ctrl_pkg');
  assert.equal(findMatchingBlock(vhdlSource, pkgBodyOpen, 'vhdl').target.start, pkgBodyClose);
  assert.equal(findMatchingBlock(vhdlSource, pkgBodyClose + 13, 'vhdl').target.start, pkgBodyOpen);

  // record <-> end record
  const recOpen = vhdlSource.indexOf('record\n');
  const recClose = vhdlSource.indexOf('end record');
  assert.equal(findMatchingBlock(vhdlSource, recOpen, 'vhdl').target.start, recClose);

  // function body <-> end function (prototype skipped!) and procedure <-> end procedure
  const fnBodyOpen = vhdlSource.indexOf('  function proto_only(x : integer) return integer is') + 2;
  const fnBodyClose = vhdlSource.indexOf('end function proto_only');
  assert.equal(findMatchingBlock(vhdlSource, fnBodyOpen, 'vhdl').target.start, fnBodyClose);

  const procSubOpen = vhdlSource.indexOf('procedure reset_proc');
  const procSubClose = vhdlSource.indexOf('end procedure');
  assert.equal(findMatchingBlock(vhdlSource, procSubOpen, 'vhdl').target.start, procSubClose);

  // entity <-> bare `end top_ent;` and architecture <-> bare `end rtl;` (ignoring `u_sub : entity work.sub_mod`!)
  const entOpen = vhdlSource.indexOf('entity top_ent');
  const entClose = vhdlSource.indexOf('end top_ent');
  assert.equal(findMatchingBlock(vhdlSource, entOpen, 'vhdl').target.start, entClose);
  assert.equal(findMatchingBlock(vhdlSource, entClose, 'vhdl').target.start, entOpen);

  const archOpen = vhdlSource.indexOf('architecture rtl');
  const archClose = vhdlSource.lastIndexOf('end rtl');
  assert.equal(findMatchingBlock(vhdlSource, archOpen, 'vhdl').target.start, archClose);
  assert.equal(findMatchingBlock(vhdlSource, archClose, 'vhdl').target.start, archOpen);

  // component <-> end component
  const compOpen = vhdlSource.indexOf('component sub_comp');
  const compClose = vhdlSource.indexOf('end component');
  assert.equal(findMatchingBlock(vhdlSource, compOpen, 'vhdl').target.start, compClose);

  // `if true generate` -> `generate` pairs with outer `end generate gen_if` (NOT confused with inner `if rst = '1' then ... end if`!)
  const outerGenOpen = vhdlSource.indexOf('generate\n    gen_for');
  const outerGenClose = vhdlSource.indexOf('end generate gen_if');
  assert.equal(findMatchingBlock(vhdlSource, outerGenOpen, 'vhdl').target.start, outerGenClose);

  const innerGenOpen = vhdlSource.indexOf('generate\n      p_main');
  const innerGenClose = vhdlSource.indexOf('end generate gen_for');
  assert.equal(findMatchingBlock(vhdlSource, innerGenOpen, 'vhdl').target.start, innerGenClose);

  // process <-> end postponed process, if <-> end if, loop <-> end loop, case <-> end case
  const procOpen = vhdlSource.indexOf('process(clk)');
  const procClose = vhdlSource.indexOf('end postponed process');
  assert.equal(findMatchingBlock(vhdlSource, procOpen, 'vhdl').target.start, procClose);
  assert.equal(findMatchingBlock(vhdlSource, procClose + 15, 'vhdl').target.start, procOpen);

  const ifOpen = vhdlSource.indexOf('if rst =');
  const ifClose = vhdlSource.lastIndexOf('end if'); // first 'end if' is inside string literal QUOTE_TEST
  assert.equal(findMatchingBlock(vhdlSource, ifOpen, 'vhdl').target.start, ifClose);

  const loopOpen = vhdlSource.indexOf('loop\n');
  const loopClose = vhdlSource.indexOf('end loop');
  assert.equal(findMatchingBlock(vhdlSource, loopOpen, 'vhdl').target.start, loopClose);

  const caseOpen = vhdlSource.indexOf('case k is');
  const caseClose = vhdlSource.indexOf('end case');
  assert.equal(findMatchingBlock(vhdlSource, caseOpen, 'vhdl').target.start, caseClose);
});

test('jumpToMatchingBlock and selectMatchingBlock move cursor, scan current line, and select enclosing HDL blocks in editor', () => {
  const code = [
    'module demo(input wire clk);',
    '  always @(posedge clk) begin',
    '    // inside body line',
    '  end',
    'endmodule'
  ].join('\n');

  const messages = [];
  const revealed = [];
  const editor = {
    document: {
      languageId: 'verilog',
      getText: () => code,
      offsetAt: pos => positionToOffset(code, pos),
      positionAt: off => offsetToPosition(code, off)
    },
    selection: {
      anchor: { line: 1, character: 2 }, // on `always` before `@(posedge clk) begin`
      active: { line: 1, character: 2 },
      start: { line: 1, character: 2 },
      end: { line: 1, character: 2 }
    },
    revealRange(range, type) {
      revealed.push({ range, type });
    }
  };
  editor.selections = [editor.selection];

  const vscode = {
    Position: class { constructor(l, c) { this.line = l; this.character = c; } },
    Range: class { constructor(a, b) { this.start = a; this.end = b; } },
    Selection: class {
      constructor(a, b) {
        this.anchor = a;
        this.active = b;
        this.start = a;
        this.end = b;
      }
    },
    TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
    window: {
      activeTextEditor: editor,
      showInformationMessage: msg => messages.push(msg)
    }
  };

  // Place cursor on `begin` at line 1 char 24 -> jumpToMatchingBlock lands on `end` at line 3 char 2
  editor.selection = new vscode.Selection(new vscode.Position(1, 24), new vscode.Position(1, 24));
  const jump1 = jumpToMatchingBlock(vscode);
  assert.equal(jump1.pairType, 'begin');
  assert.deepEqual({ line: editor.selection.active.line, character: editor.selection.active.character }, { line: 3, character: 2 });
  assert.equal(revealed.length, 1);

  // Jump back from `end` -> lands back on `begin` at line 1 char 24!
  jumpToMatchingBlock(vscode);
  assert.deepEqual({ line: editor.selection.active.line, character: editor.selection.active.character }, { line: 1, character: 24 });

  // Place cursor inside the comment line 2 (`// inside body line`) where no paired token exists on that line ->
  // selectMatchingBlock selects the innermost enclosing `begin ... end` block!
  editor.selection = new vscode.Selection(new vscode.Position(2, 6), new vscode.Position(2, 6));
  const enclosing = findEnclosingBlock(code, positionToOffset(code, { line: 2, character: 6 }), 'verilog');
  assert.equal(enclosing.pairType, 'begin');

  const selected = selectMatchingBlock(vscode);
  assert.equal(selected.pairType, 'begin');
  assert.deepEqual({ line: editor.selection.start.line, character: editor.selection.start.character }, { line: 1, character: 24 });
  assert.deepEqual({ line: editor.selection.end.line, character: editor.selection.end.character }, { line: 3, character: 5 });

  // Unpaired plain text shows friendly Chinese info message
  editor.document.getText = () => 'wire orphan;';
  assert.equal(jumpToMatchingBlock(vscode), null);
  assert.equal(messages.at(-1), '当前位置未找到可配对的代码块或括号。');
  assert.equal(scanPairedBlocks('wire orphan;', 'verilog').length, 0);
});

test('provideHdlDocumentHighlights highlights ONLY the matched begin/end pair at the current nesting level and scopes signal occurrences cleanly', () => {
  // Exact 4-level nested always -> if begin -> else begin -> if begin ... end / end / end regression fixture
  const rtl = [
    'module eth_rx_ctrl (',
    '  input  wire       clk,',
    '  input  wire       rst_n,',
    '  input  wire       pkt_rx_valid,',
    '  output reg  [7:0] rx_data',
    ');',
    '  // pkt_rx_valid mentioned in comment along with end and begin',
    '  localparam [63:0] MSG = "pkt_rx_valid end begin";',
    '  always @(posedge clk or negedge rst_n) begin',
    '    if (!rst_n) begin',
    '      rx_data <= 8\'d0;',
    '    end',
    '    else begin',
    '      if (pkt_rx_valid) begin',
    '        rx_data <= 8\'h55;',
    '      end',
    '    end',
    '  end',
    'endmodule',
    '',
    'module sibling_mod (input wire pkt_rx_valid);',
    '  wire dummy = pkt_rx_valid;',
    'endmodule'
  ].join('\n');

  const doc = {
    languageId: 'verilog',
    getText: () => rtl,
    offsetAt: pos => positionToOffset(rtl, pos),
    positionAt: off => offsetToPosition(rtl, off)
  };

  const vscode = {
    Position: class { constructor(l, c) { this.line = l; this.character = c; } },
    Range: class { constructor(s, e) { this.start = s; this.end = e; } },
    DocumentHighlightKind: { Text: 0, Read: 1, Write: 2 },
    DocumentHighlight: class { constructor(range, kind = 0) { this.range = range; this.kind = kind; } }
  };

  // 1. Clicking inner `end` (line 15: `      end` closing `if (pkt_rx_valid) begin` on line 13)
  // Test BOTH inside `e|nd` AND at trailing word edge `end|` (default Line caret behavior!)
  const innerBeginOffset = rtl.indexOf('if (pkt_rx_valid) begin') + 'if (pkt_rx_valid) '.length;
  const innerEndOffset = rtl.indexOf('      end\n    end\n  end') + 6;

  for (const probeOffset of [innerEndOffset, innerEndOffset + 1, innerEndOffset + 3, innerBeginOffset]) {
    const pos = offsetToPosition(rtl, probeOffset);
    const highlights = provideHdlDocumentHighlights(vscode, doc, pos);
    assert.equal(highlights.length, 2, `Expected ONLY 2 highlights for inner begin/end pair at offset ${probeOffset}`);
    assert.deepEqual(highlights[0].range.start, offsetToPosition(rtl, innerBeginOffset));
    assert.deepEqual(highlights[0].range.end, offsetToPosition(rtl, innerBeginOffset + 5));
    assert.deepEqual(highlights[1].range.start, offsetToPosition(rtl, innerEndOffset));
    assert.deepEqual(highlights[1].range.end, offsetToPosition(rtl, innerEndOffset + 3));
  }

  // 2. Unmatched `end` while user is mid-edit returns 1-element non-empty array so VS Code never falls back to all `end`s
  const incomplete = 'module m;\n  always @(*) begin\n    end\n    end\nendmodule';
  const orphanEndOffset = incomplete.lastIndexOf('end\nendmodule');
  const orphanSpans = computeHdlDocumentHighlights(incomplete, orphanEndOffset, 'verilog');
  assert.equal(orphanSpans.length, 1);
  assert.equal(orphanSpans[0].start, orphanEndOffset);

  // 3. Non-paired reserved keywords (`if`, `wire`, `always`, `posedge`) return 1-element non-empty array
  const ifOffset = rtl.indexOf('if (pkt_rx_valid)');
  const ifHighlights = provideHdlDocumentHighlights(vscode, doc, offsetToPosition(rtl, ifOffset));
  assert.equal(ifHighlights.length, 1);
  assert.equal(rtl.slice(doc.offsetAt(ifHighlights[0].range.start), doc.offsetAt(ifHighlights[0].range.end)), 'if');

  // 4. Signal identifier `pkt_rx_valid` inside `eth_rx_ctrl` highlights ONLY the 2 code occurrences in `eth_rx_ctrl`
  // (excludes comment, excludes string literal, and excludes `sibling_mod`'s `pkt_rx_valid`!)
  const sigOffset = rtl.indexOf('pkt_rx_valid)');
  const sigHighlights = provideHdlDocumentHighlights(vscode, doc, offsetToPosition(rtl, sigOffset));
  assert.equal(sigHighlights.length, 2);
  for (const hl of sigHighlights) {
    assert.equal(rtl.slice(doc.offsetAt(hl.range.start), doc.offsetAt(hl.range.end)), 'pkt_rx_valid');
    assert.ok(hl.range.start.line < 19, 'Must stay scoped inside enclosing module eth_rx_ctrl');
  }

  // 5. Clicking `end` inside a comment returns 1-element highlight on that comment word so VS Code does not highlight code `end`s
  const commentEndOffset = rtl.indexOf('end and begin');
  const commentHighlights = provideHdlDocumentHighlights(vscode, doc, offsetToPosition(rtl, commentEndOffset));
  assert.equal(commentHighlights.length, 1);

  // 6. VHDL case-insensitive identifier highlights & paired `if ... end if` highlight
  const vhdl = [
    'architecture rtl of demo is',
    '  signal Pkt_Rx_Valid : std_logic;',
    'begin',
    '  process(Pkt_Rx_Valid)',
    '  begin',
    '    if pkt_rx_valid = \'1\' then',
    '      if PKT_RX_VALID = \'1\' then',
    '        null;',
    '      end if;',
    '    end if;',
    '  end process;',
    'end rtl;'
  ].join('\n');
  const vhdlInnerEndIf = vhdl.indexOf('      end if;') + 6;
  const vhdlPairSpans = computeHdlDocumentHighlights(vhdl, vhdlInnerEndIf, 'vhdl');
  assert.equal(vhdlPairSpans.length, 2);
  assert.equal(vhdl.slice(vhdlPairSpans[0].start, vhdlPairSpans[0].end), 'if');
  assert.equal(vhdl.slice(vhdlPairSpans[1].start, vhdlPairSpans[1].end), 'end if');

  const vhdlSigSpans = computeHdlDocumentHighlights(vhdl, vhdl.indexOf('pkt_rx_valid ='), 'vhdl');
  assert.equal(vhdlSigSpans.length, 4, 'VHDL signal occurrences must match case-insensitively');

  const vhdlTypeSpans = computeHdlDocumentHighlights(vhdl, vhdl.indexOf('std_logic'), 'vhdl');
  assert.equal(vhdlTypeSpans.length, 1, 'Standard VHDL type keyword returns single self-highlight');
});
