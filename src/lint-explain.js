'use strict';

const HINT_PREFIX = '💡 白话提示：';

/**
 * Ordered high-frequency HDL diagnostic rules across iverilog, Vivado xvlog/xvhdl,
 * ModelSim/Questa vlog/vcom, and slang-server.
 * Specific semantic rules MUST precede broad syntax-error fallback rules.
 */
const DIAGNOSTIC_HINT_RULES = Object.freeze([
  // 1. Include file not found
  {
    id: 'include-not-found',
    patterns: [
      /cannot open include file/i,
      /could not open `include/i,
      /included file .* not found/i,
      /cannot find include file/i,
      /no such file or directory.*include/i,
    ],
    explain: () => '找不到 `include 引用的头文件；请检查头文件名拼写，或确认头文件所在目录已加入工程 include 路径。',
  },

  // 2. Undefined preprocessor macro
  {
    id: 'undefined-macro',
    patterns: [
      /macro\s+[`'"<]?([A-Za-z_]\w*)[`'">]?\s+is\s+(?:undefined|not defined)/i,
      /undefined macro[:\s]+[`'"<]?([A-Za-z_]\w*)?/i,
      /\bundefined macro\b/i,
      /macro\s+`([A-Za-z_]\w*)'\s+undefined/i,
    ],
    explain: match => {
      const sym = match?.[1];
      return sym
        ? `宏 \`${sym} 未定义；请检查是否漏写了 \`include 头文件，或在工程设置中补充宏定义。`
        : '使用了未定义的宏（`MACRO）；请确认已包含对应头文件，或在工程设置中补充宏定义。';
    },
  },

  // 3. Procedural assignment to wire / net (always / initial driving a wire)
  {
    id: 'procedural-assign-to-wire',
    patterns: [
      /procedural assignment to a non-variable/i,
      /lh-value .* not a valid reg/i,
      /is not a valid l-value/i,
      /cannot be driven by (?:a )?procedural/i,
      /illegal assignment to net/i,
      /illegal reference to net/i,
      /cannot assign to non-variable/i,
      /procedural assignment to net/i,
    ],
    explain: () => '在 always 或 initial 过程块中不能给 wire 线网赋值；请将该信号改为 reg（Verilog）或 logic（SystemVerilog），或移到块外使用 assign。',
  },

  // 4. Continuous assign to reg / variable
  {
    id: 'continuous-assign-to-reg',
    patterns: [
      /cannot be driven by primitives or continuous/i,
      /cannot be driven by (?:a )?continuous/i,
      /concurrent assignment to a non-net/i,
      /continuous assignment to (?:a )?variable/i,
      /illegal assignment to type ['"]?reg['"]?/i,
    ],
    explain: () => 'assign 连续赋值只能驱动 wire 线网（或 SystemVerilog 的 logic），不能驱动 Verilog 的 reg 变量；请将其声明改为 wire 或移入 always 块。',
  },

  // 5. Multiple drivers
  {
    id: 'multiple-drivers',
    patterns: [
      /multiple drivers/i,
      /multiply driven/i,
      /driven by multiple/i,
      /driven by both continuous and procedural/i,
      /has more than one driver/i,
    ],
    explain: () => '同一信号在多个 always 块或 assign 语句中被同时驱动（多驱动冲突）；硬件中一个信号只能由一个逻辑块负责赋值。',
  },

  // 6. Mixed blocking (=) and non-blocking (<=)
  {
    id: 'mixed-blocking-nonblocking',
    patterns: [
      /mixed blocking and non-blocking/i,
      /mixing blocking and nonblocking/i,
      /blocking and non-blocking assignments to/i,
    ],
    explain: () => '同一信号混用了阻塞赋值 = 与非阻塞赋值 <=；建议时序逻辑（always @(posedge clk)）统一用 <=，组合逻辑（always @(*)）统一用 =。',
  },

  // 7. Clock edge / sensitivity list misuse (single-edge + double-edge / mixed edge & level)
  {
    id: 'mixed-edge-sensitivity',
    patterns: [
      /single-edge and double-edge/i,
      /cannot mix (?:posedge|negedge) with/i,
      /mix(?:ing)? edge and (?:non-edge|level)/i,
      /edges and non-edges in sensitivity/i,
    ],
    explain: () => 'always 敏感列表不能混用边沿（posedge/negedge）与普通电平信号；如果使用异步复位，复位信号也必须写明 posedge rst 或 negedge rst_n。',
  },

  // 8. Incomplete sensitivity list
  {
    id: 'sensitivity-list',
    patterns: [
      /sensitivity list/i,
      /missing from sensitivity/i,
      /not in (?:the )?event control/i,
    ],
    explain: () => '组合逻辑 always 敏感列表可能遗漏了读取的输入信号，会导致仿真与实际电路不一致；建议改用 always @(*) 或 always_comb。',
  },

  // 9. Inferred latch
  {
    id: 'inferred-latch',
    patterns: [
      /latch inferred/i,
      /inferred latch/i,
      /inferring latch/i,
      /does not assign a value in all branches/i,
      /not assigned in all control paths/i,
    ],
    explain: () => '组合逻辑的 if / case 分支没有覆盖全部情况，会综合出意外锁存器（Latch）；请在 always 块开头先赋默认值，或补全 else 与 default 分支。',
  },

  // 10. Port size mismatch in module instantiation
  {
    id: 'port-width-mismatch',
    patterns: [
      /port size does not match/i,
      /port connection .* width mismatch/i,
      /port .* expects \d+ bits/i,
      /size mismatch in port/i,
    ],
    explain: () => '模块例化端口连接的信号位宽与子模块端口定义不一致；请核对连线信号的 [MSB:LSB] 位宽声明，避免高位被截断或悬空。',
  },

  // 11. General width / bit-length mismatch & truncation
  {
    id: 'width-mismatch',
    patterns: [
      /width mismatch/i,
      /size mismatch/i,
      /\btruncates\b/i,
      /implicit truncation/i,
      /\bbit-length\b/i,
      /expression size \d+ truncated/i,
    ],
    explain: () => '赋值左右两侧位宽不匹配（可能发生高位截断或自动补零）；请核对信号 [MSB:LSB] 位宽定义以及常数位宽前缀（如 8\'d0）。',
  },

  // 12. Array / bit-select / part-select index out of bounds
  {
    id: 'index-out-of-bounds',
    patterns: [
      /index .* out of bounds/i,
      /(?:bit-select|part-select|index) .* out of range/i,
      /out of declared bounds/i,
      /range .* is out of bounds/i,
    ],
    explain: () => '位选或数组下标超出了信号声明的 [MSB:LSB] 范围；请检查信号位宽上下界及索引数值。',
  },

  // 13. Reversed part-select / range direction
  {
    id: 'part-select-direction',
    patterns: [
      /part-select endianness/i,
      /part-select direction/i,
      /range direction/i,
      /msb .* lsb .* reversed/i,
      /endianness .* opposite/i,
    ],
    explain: () => '截取位选的升降序方向与信号声明相反（例如声明为 [7:0] 却写成 [0:3]）；请与声明保持同一方向，或改用 [base +: width] 语法。',
  },

  // 14. Unknown module / entity not found
  {
    id: 'unknown-module',
    patterns: [
      /unknown module type[:\s]+[`'"<]?([A-Za-z_]\w*)?/i,
      /\bunknown module type\b/i,
      /module\s+[`'"<]?([A-Za-z_]\w*)[`'">]?\s+is not defined/i,
      /instantiates unknown module[:\s]+[`'"<]?([A-Za-z_]\w*)?/i,
      /\binstantiates unknown module\b/i,
      /design unit\s+[`'"<]?([A-Za-z_.\w]*)[`'">]?\s+not found/i,
      /unresolved module[:\s]+[`'"<]?([A-Za-z_]\w*)?/i,
      /entity\s+[`'"<]?([A-Za-z_.\w]*)[`'">]?\s+(?:is not compiled|not found)/i,
    ],
    explain: match => {
      const modName = match?.[1];
      return modName
        ? `找不到被例化的模块或实体 '${modName}'；请检查名称拼写，并确认其源文件已添加进当前工程。`
        : '找不到被例化的子模块或实体定义；请检查模块名拼写，并确认对应源文件已加入当前工程。';
    },
  },

  // 15. Unknown / non-existent port in instantiation
  {
    id: 'unknown-port',
    patterns: [
      /port\s+[`'"<]?([A-Za-z_]\w*)[`'">]?\s+is not a port of/i,
      /named port\s+[`'"<]?([A-Za-z_]\w*)[`'">]?\s+does not exist/i,
      /no port named\s+[`'"<]?([A-Za-z_]\w*)/i,
      /cannot find port\s+[`'"<]?([A-Za-z_]\w*)/i,
    ],
    explain: match => {
      const portName = match?.[1];
      return portName
        ? `子模块中不存在名为 '${portName}' 的端口；请打开子模块核对端口名称拼写（注意大小写）。`
        : '例化连接的端口名在子模块声明中不存在；请核对子模块的端口列表拼写。';
    },
  },

  // 16. Duplicate port connection
  {
    id: 'duplicate-port-connection',
    patterns: [
      /duplicate port connection/i,
      /port .* is already connected/i,
      /port .* connected more than once/i,
    ],
    explain: () => '例化子模块时同一个端口被重复连接了多次；请删除重复的 .port(...) 项。',
  },

  // 17. Too many / too few port connections
  {
    id: 'port-count-mismatch',
    patterns: [
      /too many port connections/i,
      /too few port connections/i,
      /port count mismatch/i,
    ],
    explain: () => '例化连接的端口数量与子模块定义不一致；强烈建议改用命名端口例化 .port_name(signal) 代替按位置顺序连线。',
  },

  // 18. Unconnected port
  {
    id: 'unconnected-port',
    patterns: [
      /unconnected port/i,
      /port .* is not connected/i,
      /port .* has no connection/i,
      /missing connection for port/i,
    ],
    explain: () => '子模块存在未连接的端口（若输入端口悬空容易引发硬件功能异常）；请补齐输入信号或确认输出允许悬空。',
  },

  // 19. Duplicate declaration / redefinition
  {
    id: 'duplicate-declaration',
    patterns: [
      /redeclaration of/i,
      /already declared in this scope/i,
      /previously declared/i,
      /duplicate declaration/i,
    ],
    explain: () => '信号、参数或模块名在同一作用域内被重复声明（注意 ANSI 端口列表中已写 output reg 的信号不能在模块体内再次声明 reg）。',
  },

  // 20. Undeclared identifier / symbol not declared (Verilog/SV)
  {
    id: 'undeclared-identifier',
    patterns: [
      /undeclared identifier[:\s]+[`'"<]?([A-Za-z_]\w*)?/i,
      /\bundeclared identifier\b/i,
      /unknown identifier[:\s]+[`'"<]?([A-Za-z_]\w*)?/i,
      /\bunknown identifier\b/i,
      /[`'"<]([A-Za-z_]\w*)[`'">]\s+is not declared/i,
      /\bis not declared\b/i,
      /not declared in this scope/i,
      /unable to bind wire\/reg\/memory[:\s]+[`'"<]?([A-Za-z_]\w*)?/i,
      /undefined variable[:\s]+[`'"<]?([A-Za-z_]\w*)?/i,
      /has not been declared/i,
    ],
    explain: match => {
      const sym = match?.[1];
      return sym
        ? `标识符 '${sym}' 未声明；请检查信号名拼写（Verilog 区分大小写），或在使用前先用 wire / reg / logic 声明。`
        : '使用了未声明的信号或参数；请检查拼写（注意大小写），或在使用前补充 wire / reg / logic 声明。';
    },
  },

  // 21. Division by zero
  {
    id: 'division-by-zero',
    patterns: [
      /division by zero/i,
      /divide by zero/i,
    ],
    explain: () => '表达式出现除以 0 错误；请检查参数计算或分母信号取值。',
  },

  // 22. Non-constant expression in parameter / width / generate
  {
    id: 'non-constant-expression',
    patterns: [
      /not a constant expression/i,
      /must be a constant/i,
      /requires a constant expression/i,
    ],
    explain: () => '此处（如位宽定义、parameter / localparam 或 generate 条件）只能使用编译期固定常量，不能使用运行期变化的普通信号。',
  },

  // 23. VHDL: Identifier not visible
  {
    id: 'vhdl-not-visible',
    patterns: [
      /[`'"<]?([A-Za-z_]\w*)[`'">]?\s+is not visible/i,
      /not directly visible/i,
    ],
    explain: match => {
      const sym = match?.[1];
      return sym
        ? `VHDL 标识符或类型 '${sym}' 不可见；请检查是否在 architecture ... is 与 begin 之间声明，或文件顶部是否缺少 library ieee; use ieee.std_logic_1164.all; use ieee.numeric_std.all;。`
        : 'VHDL 标识符或类型不可见；请检查信号声明位置，或确认文件顶部已导入对应的 library ieee / use 包声明。';
    },
  },

  // 24. VHDL: Type mismatch
  {
    id: 'vhdl-type-mismatch',
    patterns: [
      /type mark .* does not match/i,
      /type of .* is incompatible/i,
      /type error near/i,
      /cannot convert type/i,
      /expression has type .* expected type/i,
    ],
    explain: () => 'VHDL 强类型不匹配（如 std_logic_vector、unsigned 与 integer 不能直接混用赋值）；请使用 unsigned(...)、std_logic_vector(...) 或 to_unsigned(...) 进行显式类型转换。',
  },

  // 25. VHDL: No feasible entries for infix operator (+, -, etc. on std_logic_vector)
  {
    id: 'vhdl-operator-overload',
    patterns: [
      /no feasible entries for infix operator/i,
      /no feasible entries for subprogram/i,
      /operator .* is not defined for/i,
    ],
    explain: () => '当前 VHDL 类型不支持该运算符（标准 VHDL 中 std_logic_vector 不能直接做加减比较）；请导入 use ieee.numeric_std.all; 并先转换为 unsigned 或 signed。',
  },

  // 26. VHDL: Signal <= vs Variable := misuse
  {
    id: 'vhdl-signal-vs-variable-assign',
    patterns: [
      /target of signal assignment is not a signal/i,
      /target of variable assignment is not a variable/i,
      /cannot assign to signal .* with ':='/i,
    ],
    explain: () => 'VHDL 信号（signal）赋值必须使用 <=，而变量（variable）赋值或声明初值才使用 :=；请检查赋值符号是否写反。',
  },

  // 27. VHDL: Trailing semicolon before ')' in port / generic list
  {
    id: 'vhdl-interface-list-semicolon',
    patterns: [
      /interface declaration.*near ['")]/i,
      /expecting identifier.*near ['"]?\)/i,
    ],
    explain: () => 'VHDL 的 port(...) 或 generic(...) 列表中，最后一个端口末尾不能写分号 ;（分号应放在右括号外面 `);`）。',
  },

  // 28. Unmatched endmodule / endcase / end / EOF
  {
    id: 'unmatched-endmodule',
    patterns: [
      /expected ['"`]?endmodule['"`]?/i,
      /expecting ['"`]?endmodule['"`]?/i,
      /missing ['"`]?endmodule['"`]?/i,
    ],
    explain: () => '缺少模块结束关键字 endmodule，或模块内有未闭合的 begin / case / generate 块。',
  },
  {
    id: 'unmatched-endcase',
    patterns: [
      /expected ['"`]?endcase['"`]?/i,
      /expecting ['"`]?endcase['"`]?/i,
    ],
    explain: () => 'case 分支语句缺少对应的结束关键字 endcase。',
  },
  {
    id: 'unmatched-block-end',
    patterns: [
      /expected ['"`]?end['"`]?/i,
      /expecting ['"`]?end['"`]?/i,
      /unexpected end of file/i,
      /premature end of file/i,
      /reached end of file/i,
    ],
    explain: () => '代码块未闭合就到达了文件末尾；请检查 begin 与 end、module 与 endmodule、或 /* ... */ 注释是否成对匹配。',
  },

  // 29. Missing semicolon explicitly reported
  {
    id: 'missing-semicolon',
    patterns: [
      /expected ['"`]?;['"`]?/i,
      /expecting ['"`]?;['"`]?/i,
      /missing ['"`]?;['"`]?/i,
    ],
    explain: () => '语句末尾缺少分号 ;；请检查本行或上一行结尾是否漏写了分号，或括号未闭合。',
  },

  // 30. Unexpected keyword (classic symptom of missing ';' on previous line!)
  {
    id: 'unexpected-keyword-after-missing-semi',
    patterns: [
      /near\s+[`'"<]?(?:always|always_ff|always_comb|always_latch|assign|wire|reg|logic|input|output|inout|parameter|localparam|endmodule|initial|generate|else)\b/i,
      /unexpected\s+(?:token\s+)?[`'"<]?(?:always|always_ff|always_comb|assign|wire|reg|logic|endmodule|else)\b/i,
    ],
    explain: () => '关键字附近出现语法错误；最常见的原因是「上一行语句末尾漏写了分号 ;」，或上一处 begin...end / 括号没有正确闭合。',
  },

  // 31. Syntax error near ')' (classic trailing comma in module port list)
  {
    id: 'syntax-near-rparen',
    patterns: [
      /near\s+[`'"<]?\)['"`>]?/i,
      /unexpected\s+[`'"<]?\)['"`>]?/i,
    ],
    explain: () => '右括号 ) 附近语法错误；请检查模块端口列表的最后一个端口后面是否多写了逗号 ,，或表达式左括号数量不匹配。',
  },

  // 32. Generic syntax error / unexpected token fallback
  {
    id: 'generic-syntax-error',
    patterns: [
      /\bsyntax error\b/i,
      /\bunexpected token\b/i,
      /\bparse error\b/i,
    ],
    explain: () => '语法解析失败；请重点检查本行与上一行是否漏写分号 ;、括号/begin-end 是否配对，以及是否误用了 Verilog/VHDL 保留关键字作为信号名。',
  },
]);

/**
 * Return a plain-Chinese diagnostic explanation (`💡 白话提示：...`), or `''` if
 * disabled or no high-frequency beginner pattern matches.
 */
function explainDiagnosticMessage(message, options = {}) {
  if (options && options.enabled === false) return '';
  if (typeof message !== 'string') return '';
  const trimmed = message.trim();
  if (!trimmed) return '';

  const existingIdx = trimmed.indexOf(HINT_PREFIX);
  if (existingIdx >= 0) {
    return trimmed.slice(existingIdx).split(/\r?\n/)[0].trim();
  }

  for (const rule of DIAGNOSTIC_HINT_RULES) {
    for (const pattern of rule.patterns) {
      const match = pattern.exec(trimmed);
      if (match) {
        const body = rule.explain(match, trimmed);
        return body ? `${HINT_PREFIX}${body}` : '';
      }
    }
  }
  return '';
}

/**
 * Idempotently append `💡 白话提示：...` to a compiler/LSP diagnostic message.
 * Returns original `message` untouched if `options.enabled === false`,
 * if `💡 白话提示：` is already present, or if no rule matches.
 */
function appendChineseDiagnosticHint(message, options = {}) {
  if (typeof message !== 'string' || !message) return message;
  if (options && options.enabled === false) return message;
  if (message.includes(HINT_PREFIX)) return message;

  const hint = explainDiagnosticMessage(message, options);
  if (!hint) return message;

  const separator = typeof options?.separator === 'string' ? options.separator : '\n';
  return `${message}${separator}${hint}`;
}

module.exports = {
  HINT_PREFIX,
  DIAGNOSTIC_HINT_RULES,
  explainDiagnosticMessage,
  appendChineseDiagnosticHint,
};
