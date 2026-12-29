'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  HINT_PREFIX,
  DIAGNOSTIC_HINT_RULES,
  explainDiagnosticMessage,
  appendChineseDiagnosticHint,
} = require('../src/lint-explain');

test('DIAGNOSTIC_HINT_RULES defines 25+ high-frequency beginner HDL diagnostic rules', () => {
  assert.ok(Array.isArray(DIAGNOSTIC_HINT_RULES));
  assert.ok(DIAGNOSTIC_HINT_RULES.length >= 25, `Expected >= 25 rules, got ${DIAGNOSTIC_HINT_RULES.length}`);
});

test('explainDiagnosticMessage covers 25+ real Verilog/SystemVerilog/VHDL compiler & slang diagnostics', () => {
  const cases = [
    // 1. Undeclared identifier
    ["[VRFC 10-2063] Module <foo> not found? Wait: 'cnt_reg' is not declared", 'cnt_reg', '未声明'],
    ["error: use of undeclared identifier 'rx_valid'", 'rx_valid', '未声明'],
    ["(vlog-2730) Undefined variable: 'state_next'.", 'state_next', '未声明'],
    ["top.v:18: error: Unable to bind wire/reg/memory `led_r'", 'led_r', '未声明'],

    // 2. Procedural assignment to wire / net
    ["[VRFC 10-3236] procedural assignment to a non-variable led_o is not permitted", 'wire', 'always'],
    ["top.v:22: error: led_o is not a valid l-value in blink_top.", 'wire', 'reg'],
    ['** Error: (vlog-2110) Illegal reference to net "tx_done".', 'wire', 'always'],
    ["cannot be driven by procedural assignment", 'wire', 'always'],

    // 3. Continuous assign to reg
    ["reg data_q; cannot be driven by primitives or continuous assignment.", 'assign', 'wire'],
    ["[VRFC 10-1280] concurrent assignment to a non-net 'cnt' is not permitted", 'assign', 'wire'],

    // 4. Multiple drivers
    ["variable 'dout' is driven by multiple structural/procedural drivers", '多驱动', '同一信号'],
    ["Signal 'bus_ack' is multiply driven.", '多驱动', '同一信号'],

    // 5. Width / size mismatch & truncation
    ["warning: Port 2 (q) of sub expects 8 bits, got 4. Port size does not match.", '位宽', '端口'],
    ["expression size 32 truncated to fit target size 8; implicit truncation", '位宽', '截断'],
    ["width mismatch in assignment: 16 vs 8 bits", '位宽', '[MSB:LSB]'],

    // 6. Missing semicolon / unexpected keyword
    ["syntax error, unexpected token 'always', expecting ';'", '分号', ';'],
    ['near "assign": syntax error, unexpected assign', '上一行', '分号'],
    ['near "endmodule": syntax error', '上一行', ';'],
    ['near ")": syntax error, unexpected \')\'', '右括号', '逗号'],

    // 7. Unmatched begin / end / endmodule / endcase
    ["expected 'endmodule' before end of file", 'endmodule', '未闭合'],
    ["syntax error: expected 'endcase'", 'endcase', 'case'],
    ["unexpected end of file while parsing block", '未闭合', 'begin'],

    // 8. Unknown module / entity not found
    ["Unknown module type: uart_tx_core", 'uart_tx_core', '模块'],
    ["design unit 'fifo_sync' not found in library work", 'fifo_sync', '工程'],
    ["module 'spi_master' is not defined", 'spi_master', '模块'],

    // 9. Port errors in instantiation (unknown, duplicate, count, unconnected)
    ["port 'clk_i' is not a port of 'u_pll'", 'clk_i', '端口'],
    ["named port 'rstn' does not exist on module 'counter'", 'rstn', '端口'],
    ["duplicate port connection for port 'din'", '重复连接', '端口'],
    ["too many port connections to module 'alu'", '数量', '命名端口'],
    ["warning: unconnected port 'ena' on instance 'u_ram'", '未连接', '悬空'],

    // 10. Inferred latch
    ["warning: latch inferred for variable 'next_state'", '锁存器', 'Latch'],
    ["variable 'out_mux' does not assign a value in all branches", '锁存器', 'default'],

    // 11. Sensitivity list & mixed blocking/non-blocking & mixed edges
    ["mixed blocking and non-blocking assignments to 'cnt'", '阻塞', '<='],
    ["cannot mix single-edge and double-edge expressions in sensitivity", '边沿', 'posedge'],
    ["signal 'sel' is read in block but missing from sensitivity list", '敏感列表', 'always @(*)'],

    // 12. Index out of bounds & part-select endianness
    ["bit-select index 16 out of bounds for 'data_bus[7:0]'", '超出', '[MSB:LSB]'],
    ["part-select endianness [0:3] is opposite of declared range [7:0]", '方向', '[7:0]'],

    // 13. Include / macro / redeclaration / constant / div-by-zero
    ["cannot open include file 'params.vh'", 'include', '头文件'],
    ["macro `DATA_W' undefined", 'DATA_W', '宏'],
    ["redeclaration of 'clk_div' in module top", '重复声明', 'output reg'],
    ["division by zero in constant expression", '除以 0', '分母'],
    ["range bound is not a constant expression", '常量', 'parameter'],

    // 14. VHDL common errors
    ["'std_logic_vector' is not visible", 'std_logic_vector', 'ieee'],
    ["type mark 'unsigned' does not match integer literal", 'VHDL', '类型转换'],
    ['no feasible entries for infix operator "+"', 'numeric_std', 'unsigned'],
    ["target of signal assignment is not a signal", '<=', ':='],
  ];

  for (const [rawMsg, substr1, substr2] of cases) {
    const hint = explainDiagnosticMessage(rawMsg);
    assert.ok(hint.startsWith(HINT_PREFIX), `Expected hint prefix for: ${rawMsg}, got: "${hint}"`);
    assert.ok(hint.includes(substr1), `Expected "${substr1}" in "${hint}" for "${rawMsg}"`);
    assert.ok(hint.includes(substr2), `Expected "${substr2}" in "${hint}" for "${rawMsg}"`);
  }
});

test('appendChineseDiagnosticHint is idempotent, respects enabled:false, and leaves unrecognized messages untouched', () => {
  const raw = "error: 'clk_50m' is not declared";
  const once = appendChineseDiagnosticHint(raw);
  assert.ok(once.startsWith(raw + '\n' + HINT_PREFIX));

  // Idempotent: calling 2x or 3x never duplicates 💡 白话提示：
  const twice = appendChineseDiagnosticHint(once);
  const thrice = appendChineseDiagnosticHint(twice);
  assert.equal(twice, once);
  assert.equal(thrice, once);
  assert.equal(once.split(HINT_PREFIX).length - 1, 1);

  // Respects enabled: false
  assert.equal(appendChineseDiagnosticHint(raw, { enabled: false }), raw);
  assert.equal(explainDiagnosticMessage(raw, { enabled: false }), '');

  // Unrecognized message stays untouched
  const obscure = 'INFO: Elaborating design unit work.top(rtl) with seed 42.';
  assert.equal(explainDiagnosticMessage(obscure), '');
  assert.equal(appendChineseDiagnosticHint(obscure), obscure);

  // Null / empty safety
  assert.equal(explainDiagnosticMessage(''), '');
  assert.equal(explainDiagnosticMessage(null), '');
  assert.equal(appendChineseDiagnosticHint(''), '');
});
