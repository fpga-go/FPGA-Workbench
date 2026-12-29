'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { extractModuleTemplates, formatInstantiation, resolvePortBitWidth } = require('../src/instantiation');

const sv = (text, extension = 'sv') => extractModuleTemplates('sample.' + extension, text);
const vhdl = text => extractModuleTemplates('sample.VHDL', text);
const names = items => items.map(i => i.name);

test('Verilog headers preserve declaration order, offsets, literal spelling and port types', () => {
  const source = [
    '// module ignored;',
    'module decoder #(parameter integer RATE = 50_000_000, MODE = "IDLE", parameter MASK = 8\'hFF)',
    '  (input wire clk, input wire [7:0] d, output reg valid, inout wire pad);',
    'endmodule',
    'module empty(); endmodule'
  ].join('\n');
  for (const ext of ['v', 'vh', 'sv', 'SVH']) {
    const [m, empty] = sv(source, ext);
    assert.equal(m.vhdl, false);
    assert.equal(source.slice(m.start, m.end), 'decoder');
    assert.equal(source.slice(m.bodyStart, m.bodyEnd), source.split('\n').slice(1, 4).join('\n'));
    assert.deepEqual(m.parameters, [
      { name: 'RATE', typeText: 'integer', defaultValue: '50_000_000' },
      { name: 'MODE', typeText: 'integer', defaultValue: '"IDLE"' },
      { name: 'MASK', typeText: '', defaultValue: "8'hFF" }
    ]);
    assert.deepEqual(m.ports.map(p => [p.name, p.direction, p.typeText, p.rangeText]), [
      ['clk', 'input', 'wire', ''], ['d', 'input', 'wire', '[7:0]'],
      ['valid', 'output', 'reg', ''], ['pad', 'inout', 'wire', '']
    ]);
    assert.equal(formatInstantiation(empty), 'empty u_empty ();');
  }
  assert.deepEqual(extractModuleTemplates('sample.txt', source), []);
});

test('non-ANSI ports follow header order and merge separate direction, net and variable declarations', () => {
  const [m] = sv([
    'module sample(z, a, b, y);',
    'parameter W = 8, H = 2; localparam IGNORE = 4;',
    'output [W-1:0] z; reg [W-1:0] z;',
    'input wire a, b;',
    'reg [H-1:0] y; output [H-1:0] y;',
    'wire internal_net;',
    'endmodule'
  ].join('\n'), 'v');
  assert.deepEqual(names(m.parameters), ['W', 'H']);
  assert.deepEqual(m.ports.map(p => [p.name, p.direction, p.typeText, p.rangeText]), [
    ['z', 'output', 'reg', '[W-1:0]'], ['a', 'input', 'wire', ''], ['b', 'input', 'wire', ''],
    ['y', 'output', 'reg', '[H-1:0]']
  ]);
});

test('SystemVerilog parameter forms, declaration inheritance, port arrays and modports', () => {
  const [m] = sv([
    'module automatic stream import pkg::*; #(',
    '  parameter int W = max(8, 16), H = W, localparam int Z = 3, Q = Z + 1,',
    '  parameter type T = logic [W-1:0], parameter logic [1:0] V [2] = \'{2\'b01, 2\'b11}',
    ') ((* keep = "yes" *) input logic signed [3:0][W-1:0] data [H], extra [2],',
    '   link_if.sink sink, sink2, output var pkg::word_t result, const ref T ref_i, inout wire pad);',
    'parameter BODY_CONSTANT = 4;',
    'endmodule : stream'
  ].join('\n'));
  assert.deepEqual(m.parameters.map(p => [p.name, p.typeText, p.defaultValue]), [
    ['W', 'int', 'max(8, 16)'], ['H', 'int', 'W'], ['T', 'type', 'logic [W-1:0]'],
    ['V', 'logic [1:0] [2]', "'{2'b01, 2'b11}"]
  ]);
  assert.deepEqual(m.ports.map(p => [p.name, p.direction, p.typeText, p.rangeText]), [
    ['data', 'input', 'logic signed', '[3:0][W-1:0] [H]'],
    ['extra', 'input', 'logic signed', '[3:0][W-1:0] [2]'],
    ['sink', 'interface', 'link_if.sink', ''], ['sink2', 'interface', 'link_if.sink', ''],
    ['result', 'output', 'var pkg::word_t', ''], ['ref_i', 'ref', 'T', ''], ['pad', 'inout', 'wire', '']
  ]);
  assert.equal(m.ports[0].unpackedRangeText, '[H]');
});

test('empty public interfaces omit local subroutine, class and generate declarations', () => {
  const [m, legacy] = sv([
    'module bare #();',
    'parameter BODY = 1; localparam INTERNAL = 2;',
    'function int inc(input int x); parameter F = 2; return x + F; endfunction',
    'class C; parameter C_VALUE = 3; endclass',
    'generate if (1) begin : branch parameter G = 4; end endgenerate',
    'endmodule',
    'module legacy; task job; input task_input; parameter TASK_CONSTANT = 3; endtask',
    'parameter PUBLIC = 8; endmodule'
  ].join('\n'));
  assert.deepEqual(m.ports, []);
  assert.deepEqual(m.parameters, []);
  assert.deepEqual(legacy.ports, []);
  assert.deepEqual(names(legacy.parameters), ['PUBLIC']);
  assert.equal(formatInstantiation(m), 'bare u_bare ();');
  assert.equal(formatInstantiation(m, { targetLanguage: 'vhdl' }), 'u_bare : component bare;');
});

test('extern prototypes and generate-local parameters do not hide the public body interface', () => {
  const [m, next] = sv([
    'extern module sample(input logic placeholder);',
    'module sample(data);',
    '(* flag = "yes" *) parameter WIDTH = 8;',
    '(* keep = 1 *) input wire [WIDTH-1:0] data;',
    'if (1) parameter HIDDEN = 2;',
    'endmodule',
    'module next_unit(input enum bit [1:0] { FIRST, SECOND } choice); endmodule'
  ].join('\n'));
  assert.deepEqual(names(m.parameters), ['WIDTH']);
  assert.deepEqual(m.ports, [{ name: 'data', direction: 'input', typeText: 'wire', rangeText: '[WIDTH-1:0]' }]);
  assert.equal(next.ports[0].typeText, 'enum bit [1:0] { FIRST, SECOND }');
  assert.equal(next.ports[0].rangeText, '');
});

test('nested expressions, literal punctuation, and escaped identifiers survive snippets', () => {
  const expression = 'lookup($clog2(8), "{}, // text", {a, b})';
  const [m] = sv('module \\stream.unit #(parameter \\cfg$} = ' + expression +
    ', parameter P = "x\\\\y") (input wire \\[,port} ); endmodule');
  assert.equal(m.name, 'stream.unit');
  assert.equal(m.escaped, true);
  assert.deepEqual(names(m.parameters), ['cfg$}', 'P']);
  assert.equal(m.parameters[0].defaultValue, expression);
  assert.deepEqual(names(m.ports), ['[,port}']);
  const plain = formatInstantiation(m);
  const snippet = formatInstantiation(m, { snippet: true, indent: '  ' });
  assert.ok(plain.startsWith('\\stream.unit #('));
  assert.ok(plain.includes(') \\u_stream.unit ('));
  assert.ok(snippet.includes('$' + '{1:\\\\u_stream.unit}'));
  assert.ok(snippet.includes('\\\\cfg\\$\\}'));
  assert.ok(snippet.includes('\\$clog2('));
  assert.ok(snippet.includes('"x\\\\\\\\y"'));
  // Decode the one editable field and all literal snippet escapes; the HDL must match.
  const expanded = snippet.replace(/\$\{1:((?:\\.|[^\\}])*)\}/, '$1').replace(/\\([\\$}])/g, '$1');
  assert.equal(expanded, plain);
});

test('VHDL uses the entity interface and precise spans for every matching architecture', () => {
  const source = [
    'ENTITY Stage IS',
    '  GENERIC (constant G, H : positive := max(2, 8); TAG : string := "a;""b"; type T);',
    '  PORT (clk_i, rst_i : IN std_logic; data_o : OUT std_logic_vector(G-1 downto 0);',
    '        shared_io : inout T; count : integer range 0 to G);',
    'END ENTITY Stage;',
    'entity Neighbor is end;',
    'architecture first of stage is begin end architecture;',
    'package body helper is end package body;',
    'architecture rtl of Neighbor is begin end;',
    'architecture second of STAGE is begin end second;'
  ].join('\n');
  const [m, other] = vhdl(source);
  assert.equal(m.name, 'Stage');
  assert.deepEqual(m.parameters.map(p => [p.name, p.typeText, p.defaultValue]), [
    ['G', 'positive', 'max(2, 8)'], ['H', 'positive', 'max(2, 8)'], ['TAG', 'string', '"a;""b"'], ['T', 'type', '']
  ]);
  assert.deepEqual(m.ports.map(p => [p.name, p.direction, p.typeText, p.rangeText]), [
    ['clk_i', 'in', 'std_logic', ''], ['rst_i', 'in', 'std_logic', ''],
    ['data_o', 'out', 'std_logic_vector', '(G-1 downto 0)'], ['shared_io', 'inout', 'T', ''],
    ['count', 'in', 'integer', 'range 0 to G']
  ]);
  const ranges = m.bodyRanges.map(r => source.slice(r.start, r.end));
  assert.equal(ranges.length, 3);
  assert.ok(ranges[0].endsWith('END ENTITY Stage;'));
  assert.ok(ranges[1].startsWith('architecture first'));
  assert.ok(ranges[2].startsWith('architecture second'));
  assert.equal(m.bodyEnd, source.length);
  assert.deepEqual(other.bodyRanges.map(r => source.slice(r.start, r.end)), [
    'entity Neighbor is end;', 'architecture rtl of Neighbor is begin end;'
  ]);
});

test('plain and snippet formatting align association columns and honor indentation and comments', () => {
  const [m] = sv('module sample #(parameter WIDTH = 8, N = 1024) (input wire a, output reg [7:0] result); endmodule');
  const plain = formatInstantiation(m, { indent: '  ', indentUnit: '\t', instanceName: 'u_receiver' });
  assert.ok(plain.split('\n').every(line => line.startsWith('  ')));
  assert.ok(plain.includes('  ) u_receiver ('));
  const rows = plain.split('\n').filter(line => line.startsWith('  \t.'));
  for (const group of [rows.slice(0, 2), rows.slice(2)]) {
    for (const sigil of ['(', ')']) assert.equal(group[0].indexOf(sigil), group[1].indexOf(sigil));
  }
  assert.equal(rows[2].indexOf('//'), rows[3].indexOf('//'));
  assert.match(rows[2], /, \/\/ input\s+wire 1bit$/);
  assert.match(rows[3], /\)  \/\/ output reg\s+8bit \[7:0\]$/);
  const snippet = formatInstantiation(m, { snippet: true, indent: '  ', indentUnit: '\t', includeComments: false });
  assert.ok(snippet.startsWith('sample #(\n\t.WIDTH'));
  assert.ok(snippet.includes(') $' + '{1:u_sample} ('));
  assert.doesNotMatch(snippet, /\/\//);
});

test('long and multiline defaults do not widen adjacent parameters or the port list', () => {
  const literal = '"' + 'A'.repeat(8192) + '"';
  const expression = 'pick(\n  1,\n  2\n)';
  const portNames = Array.from({ length: 64 }, (_, i) => 'pin' + i);
  const [m] = sv('module bounded #(parameter MASK = ' + literal + ', N = 4, MULTI = ' + expression +
    ') (input wire ' + portNames.join(', ') + '); endmodule');
  const code = formatInstantiation(m);
  assert.ok(code.includes(literal));
  assert.ok(code.includes(expression));
  assert.match(code, /\.N\s+\( 4 \),/);
  assert.equal(code.split('\n').filter(line => line.includes('//')).length, portNames.length);
  assert.ok(code.split('\n').filter(line => line.includes('//')).every(line => line.length < 60));
  assert.ok(code.length < literal.length + 4000);
});

test('types and ranges spanning source lines occupy a single generated HDL comment', () => {
  const [m] = sv('module sample(input struct packed {\r\n logic [2:0] field;\r\n} item,' +
    ' output logic [7:\n0] data); endmodule');
  const plain = formatInstantiation(m);
  const portLines = plain.split('\n').filter(line => line.includes('//'));
  assert.equal(plain.split('\n').length, 4);
  assert.match(portLines[0], /\/\/ input\s+struct packed \{ logic \[2:0\] field; \}$/);
  assert.match(portLines[1], /\/\/ output\s+logic\s+8bit\s+\[7: 0\]$/);
  const [e] = vhdl('entity Sample is port (data : in bit_vector(\r\n  7 downto\n 0)); end;');
  const vhdlCode = formatInstantiation(e, { targetLanguage: 'vhdl' });
  assert.match(vhdlCode, /-- in bit_vector\( 7 downto 0\) 8bit$/m);
  assert.equal(vhdlCode.split('\n').length, 4);
});

test('VHDL emits direct entity associations, aligned comments, and only populated maps', () => {
  const [m, empty] = vhdl('entity Timer is generic (G : integer := 8); port (a : in bit; ready : out bit); end;' +
    'entity Bare is end entity Bare;');
  const code = formatInstantiation(m, { targetLanguage: 'vhdl', indentUnit: '  ' });
  assert.ok(code.startsWith('u_Timer : entity work.Timer\n  generic map (\n    G => 8\n  )\n  port map ('));
  const rows = code.split('\n').filter(line => line.includes('--'));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].indexOf('=>'), rows[1].indexOf('=>'));
  assert.equal(rows[0].indexOf('--'), rows[1].indexOf('--'));
  assert.ok(rows[0].includes('a,'));
  assert.ok(code.endsWith('\n  );'));
  assert.equal(formatInstantiation(empty, { targetLanguage: 'vhdl' }), 'u_Bare : entity work.Bare;');
  assert.doesNotMatch(formatInstantiation(m, { targetLanguage: 'vhdl', includeComments: false }), /--/);
});

test('cross-language templates retain portable literals, substitute foreign expressions and quote reserved formals', () => {
  const [m] = sv('module sample #(parameter COUNT = 12, MASK = 8\'hFF, W = $clog2(8), TAG = "OK")' +
    ' (input wire signal, input wire read$valid); endmodule');
  const code = formatInstantiation(m, { targetLanguage: 'vhdl', includeComments: false });
  assert.ok(code.startsWith('u_sample : component sample'));
  for (const regex of [/COUNT\s+=> 12,/, /MASK\s+=> MASK,/, /W\s+=> W,/, /TAG\s+=> "OK"/,
    /\\signal\\\s+=> \\signal\\,/, /\\read\$valid\\\s+=> \\read\$valid\\/]) assert.match(code, regex);
  assert.doesNotMatch(code, /\$clog2|8'hFF/);

  const [entity] = vhdl('entity Sample is generic (G : integer := 50_000; B : bit := \'1\';' +
    ' V : bit_vector := (others => \'1\'); BITS : bit_vector := "01"; TAG : string := "OK"); port (wire : in bit); end;');
  const verilog = formatInstantiation(entity, { includeComments: false });
  for (const regex of [/\.G\s+\( 50_000\s+\)/, /\.B\s+\( B\s+\)/, /\.V\s+\( V\s+\)/,
    /\.BITS\s+\( BITS\s+\)/, /\.TAG\s+\( "OK"\s+\)/, /\.\\wire\s+\( \\wire\s+\)/]) assert.match(verilog, regex);
  assert.doesNotMatch(verilog, /others|=>|'1'|"01"/);
});

test('extended VHDL identifier spelling and case are preserved in native snippets', () => {
  const [m] = vhdl('entity \\Stage.X\\ is port (\\Input$}\\ : in bit); end;');
  const options = { targetLanguage: 'vhdl', includeComments: false };
  const code = formatInstantiation(m, options);
  assert.ok(code.startsWith('\\u_Stage.X\\ : entity work.\\Stage.X\\'));
  assert.ok(code.includes('\\Input$}\\ => \\Input$}\\'));
  const snippet = formatInstantiation(m, { ...options, snippet: true });
  const expanded = snippet.replace(/\$\{1:((?:\\.|[^\\}])*)\}/, '$1').replace(/\\([\\$}])/g, '$1');
  assert.equal(expanded, code);
});

test('resolvePortBitWidth and formatInstantiation emit aligned 1bit / Nbit comments across parameterized Verilog, SV, uppercase legacy wrappers, and VHDL', () => {
  // 1. Exact aligned Verilog bit-width columns (scalars, fixed buses, parameterized buses, untyped ports)
  const [core] = sv([
    'module packet_fifo #(parameter DATA_W = 32, HALF_W = DATA_W / 2, DEPTH = 256) (',
    '  input wire clk,',
    '  input wire [7:0] din,',
    '  output reg [DATA_W-1:0] dout,',
    '  output vld_o,',
    '  input logic [3:0][7:0] matrix_i,',
    '  output logic [$clog2(DEPTH)-1:0] wr_ptr_o,',
    '  input logic [HALF_W-1:0] half_i [4],',
    '  input int count_i,',
    '  input byte tag_i,',
    '  input shortint offset_i,',
    '  input longint timestamp_i,',
    '  input real analog_i,',
    '  bus_if.slave s_bus,',
    '  input logic [`UNKNOWN_MACRO-1:0] ext_i',
    ');',
    'endmodule'
  ].join('\n'));

  const expectedWidths = [
    ['clk', '1bit'],
    ['din', '8bit'],
    ['dout', '32bit'],
    ['vld_o', '1bit'],
    ['matrix_i', '32bit'],
    ['wr_ptr_o', '8bit'],
    ['half_i', '16bit×4'],
    ['count_i', '32bit'],
    ['tag_i', '8bit'],
    ['offset_i', '16bit'],
    ['timestamp_i', '64bit'],
    ['analog_i', ''],
    ['s_bus', ''],
    ['ext_i', '']
  ];
  assert.deepEqual(
    core.ports.map(p => [p.name, resolvePortBitWidth(p, core.parameters, false)]),
    expectedWidths
  );

  // Verify exact clean 4-port Verilog block alignment
  const [simple4] = sv([
    'module simple_stage #(parameter DATA_W = 32) (',
    '  input wire clk,',
    '  input wire [7:0] din,',
    '  output reg [DATA_W-1:0] dout,',
    '  output vld_o',
    ');',
    'endmodule'
  ].join('\n'), 'v');
  const verilogOut = formatInstantiation(simple4);
  assert.equal(verilogOut, [
    'simple_stage #(',
    '    .DATA_W ( 32 )',
    ') u_simple_stage (',
    '    .clk   ( clk   ), // input  wire 1bit',
    '    .din   ( din   ), // input  wire 8bit  [7:0]',
    '    .dout  ( dout  ), // output reg  32bit [DATA_W-1:0]',
    '    .vld_o ( vld_o )  // output      1bit',
    ');'
  ].join('\n'));

  // 2. Uppercase legacy / IP wrapper keywords (MODULE, PARAMETER, INPUT, OUTPUT, WIRE, REG, ENDMODULE)
  const [upperMod] = sv([
    'MODULE legacy_wrapper #(PARAMETER DATA_W = 8\'d16) (',
    '  INPUT WIRE clk_i,',
    '  OUTPUT REG [DATA_W-1:0] sample_o',
    ');',
    'ENDMODULE'
  ].join('\n'), 'v');
  assert.ok(upperMod);
  assert.equal(upperMod.name, 'legacy_wrapper');
  assert.equal(upperMod.parameters.length, 1);
  assert.deepEqual(
    upperMod.ports.map(p => [p.name, p.direction, resolvePortBitWidth(p, upperMod.parameters, false)]),
    [
      ['clk_i', 'input', '1bit'],
      ['sample_o', 'output', '16bit']
    ]
  );

  // Non-ANSI uppercase wrapper
  const [upperNonAnsi] = sv([
    'MODULE legacy_non_ansi(clk_i, q_o);',
    'PARAMETER W = 4\'h8;',
    'INPUT WIRE clk_i;',
    'OUTPUT REG [W-1:0] q_o;',
    'ENDMODULE'
  ].join('\n'), 'v');
  assert.deepEqual(
    upperNonAnsi.ports.map(p => [p.name, p.direction, resolvePortBitWidth(p, upperNonAnsi.parameters, false)]),
    [
      ['clk_i', 'input', '1bit'],
      ['q_o', 'output', '8bit']
    ]
  );

  // 3. VHDL entity instantiation bit-width comments
  const [vhdlUnit] = vhdl([
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity stream_node is',
    '  generic ( G_WIDTH : positive := 8 );',
    '  port (',
    '    clk_i  : in  std_logic;',
    '    data_o : out std_logic_vector(G_WIDTH-1 downto 0)',
    '  );',
    'end entity stream_node;'
  ].join('\n'));
  const vhdlOut = formatInstantiation(vhdlUnit, { targetLanguage: 'vhdl' });
  assert.equal(vhdlOut, [
    'u_stream_node : entity work.stream_node',
    '    generic map (',
    '        G_WIDTH => 8',
    '    )',
    '    port map (',
    '        clk_i  => clk_i,  -- in  std_logic 1bit',
    '        data_o => data_o  -- out std_logic_vector(G_WIDTH-1 downto 0) 8bit',
    '    );'
  ].join('\n'));
});
