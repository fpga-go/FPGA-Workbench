'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { before, after, test } = require('node:test');
const textmate = require('vscode-textmate');
const oniguruma = require('vscode-oniguruma');

const root = path.join(__dirname, '..');
const languages = ['tcl', 'xdc', 'sdc', 'pdc', 'lpf', 'vhdl'];
const theme = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/themes/atom-one-light/OneLight.json'), 'utf8'));
let registry;

before(async () => {
  const wasm = fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
  await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
  registry = new textmate.Registry({
    theme: { settings: [
      { settings: { foreground: theme.colors['editor.foreground'], background: theme.colors['editor.background'] } },
      ...theme.tokenColors
    ] },
    onigLib: Promise.resolve({
      createOnigScanner: patterns => new oniguruma.OnigScanner(patterns),
      createOnigString: value => new oniguruma.OnigString(value)
    }),
    loadGrammar: async scope => {
      const language = languages.find(value => scope === 'source.' + value);
      assert.ok(language, 'Unexpected grammar dependency: ' + scope);
      const filename = path.join(root, 'syntaxes', language + '.tmLanguage.json');
      return textmate.parseRawGrammar(fs.readFileSync(filename, 'utf8'), filename);
    }
  });
});
after(() => registry?.dispose());

async function tokenize(language, lines) {
  const grammar = await registry.loadGrammar('source.' + language);
  let state = textmate.INITIAL;
  return lines.map(line => {
    const result = grammar.tokenizeLine(line, state, 1000);
    const binary = grammar.tokenizeLine2(line, state, 1000);
    assert.equal(result.stoppedEarly || binary.stoppedEarly, false, language + ' tokenizer timed out');
    state = result.ruleStack;
    return { line, tokens: result.tokens, colors: binary.tokens };
  });
}
function token(row, spelling, occurrence = 0) {
  let offset = -1;
  for (let i = 0; i <= occurrence; ++i) offset = row.line.indexOf(spelling, offset + 1);
  assert.ok(offset >= 0, 'Missing fixture text: ' + spelling);
  const found = row.tokens.find(t => t.startIndex <= offset && t.endIndex >= offset + spelling.length);
  assert.ok(found, spelling + ' spans tokens: ' + JSON.stringify(row.tokens));
  return found;
}
function scoped(row, spelling, scope, occurrence) {
  const { scopes } = token(row, spelling, occurrence);
  assert.ok(scopes.some(s => s === scope || s.startsWith(scope + '.')),
    spelling + ' expected ' + scope + ', got ' + scopes.join(' '));
}
function neutral(row, spelling, scope) {
  const found = token(row, spelling);
  scoped(row, spelling, scope);
  assert.ok(!found.scopes.some(s => /^(?:keyword|variable|entity|support|storage|string|constant|comment)\./.test(s)),
    spelling + ' must have a neutral lexical scope: ' + found.scopes.join(' '));
  let run = 0;
  while (run + 2 < row.colors.length && row.colors[run + 2] <= found.startIndex) run += 2;
  const color = registry.getColorMap()[(row.colors[run + 1] >>> 15) & 0x1ff];
  assert.equal(color.toUpperCase(), theme.colors['editor.foreground'].toUpperCase(), spelling);
}

test('Tcl and LPF editor configurations pair brackets, quotes and comment-based folding markers', () => {
  for (const language of ['tcl', 'lpf']) {
    const config = JSON.parse(fs.readFileSync(path.join(root, language + '-language-configuration.json'), 'utf8'));
    assert.equal(config.comments.lineComment, '#');
    assert.deepEqual(config.brackets, [['{', '}'], ['[', ']'], ['(', ')']]);
    assert.deepEqual(config.autoClosingPairs.map(({ open, close }) => [open, close]), config.surroundingPairs);
    assert.ok(config.surroundingPairs.some(([open, close]) => open === '"' && close === '"'));
    const start = new RegExp(config.folding.markers.start);
    const end = new RegExp(config.folding.markers.end);
    const prefixes = language === 'lpf' ? ['#', '// '] : ['#'];
    for (const prefix of prefixes) {
      assert.match('  ' + prefix + 'region pins', start);
      assert.match('  ' + prefix + 'endregion', end);
      assert.doesNotMatch('  ' + prefix + 'regions', start);
    }
    if (language === 'lpf') assert.deepEqual(config.comments.blockComment, ['/*', '*/']);
  }
});

test('Tcl separates command starts from ordinary arguments, comments and continued lines', async () => {
  const rows = await tokenize('tcl', [
    '   # before a command \\',
    'puts still-comment',
    'set name #literal ; # rest',
    'puts \\;#data',
    'puts first \\',
    '  #argument ; incr count',
    'puts "first ; # string',
    'second \\"quote\\" \\n $::ns::item ${item key} $table($i) [llength [list a b]]"',
    'set set puts',
    'create_project demo . ; launch_runs synth_1',
    'proc ::demo::measure {value {step 2}} {',
    '  return [list $value $step]',
    '}',
    'set port {data[3] {literal',
    '  $name #lit \\} other}} ; puts recovered',
    'set escaped\\ space prefix{literal ; puts done',
    'set combined keep"literal ; puts again',
    'set backslashes \\\\',
    '# new comment',
    'puts [# inside a nested script',
    '  list recovered]'
  ]);
  scoped(rows[0], 'before', 'comment');
  scoped(rows[1], 'still-comment', 'comment');
  neutral(rows[2], 'literal', 'meta.identifier');
  scoped(rows[2], 'rest', 'comment');
  neutral(rows[3], 'data', 'meta.identifier');
  neutral(rows[5], 'argument', 'meta.identifier');
  scoped(rows[5], 'incr', 'support.function');
  scoped(rows[6], '# string', 'string.quoted');
  scoped(rows[7], '\\"', 'constant.character.escape');
  scoped(rows[7], '\\n', 'constant.character.escape');
  scoped(rows[7], '$::ns::item', 'variable.other');
  scoped(rows[7], 'item key', 'variable.other.braced');
  scoped(rows[7], '$table(', 'variable.other.array');
  scoped(rows[7], '$i', 'variable.other');
  scoped(rows[7], 'llength', 'support.function');
  scoped(rows[7], 'list', 'support.function');
  scoped(rows[8], 'set', 'meta.identifier', 1);
  neutral(rows[8], 'puts', 'meta.identifier');
  scoped(rows[9], 'create_project', 'support.function.eda');
  scoped(rows[9], 'launch_runs', 'support.function.eda');
  scoped(rows[10], '::demo::measure', 'entity.name.function');
  scoped(rows[11], 'return', 'keyword.control');
  scoped(rows[13], 'data', 'meta.braced');
  neutral(rows[14], 'name', 'meta.identifier');
  scoped(rows[14], 'puts', 'support.function');
  scoped(rows[15], 'puts', 'support.function');
  scoped(rows[16], 'puts', 'support.function');
  scoped(rows[18], 'new comment', 'comment');
  scoped(rows[19], 'inside', 'comment');
  scoped(rows[20], 'list', 'support.function');
});

test('XDC recognizes properties and nested selectors while keeping port names neutral', async () => {
  const rows = await tokenize('xdc', [
    'set_property PACKAGE_PIN N2 [get_ports {payload[0]}]',
    'set_property -dict { PACKAGE_PIN N2 IOSTANDARD LVCMOS33 DRIVE 8 } [get_ports data_out]',
    'set_property BITSTREAM.CONFIG.SPI_BUSWIDTH 4 [current_design]',
    'create_clock -name fabric -period 12.5 [get_pins core/clk]',
    'set text "pin [get_ports clk]"',
    'get_ports PACKAGE_PIN',
    'puts create_clock'
  ]);
  scoped(rows[0], 'set_property', 'support.function.constraint.xdc');
  scoped(rows[0], 'PACKAGE_PIN', 'support.constant.property.xdc');
  scoped(rows[0], 'get_ports', 'support.function.constraint.xdc');
  neutral(rows[0], 'payload', 'meta.identifier');
  scoped(rows[1], '-dict', 'entity.other.attribute-name.option');
  scoped(rows[1], 'PACKAGE_PIN', 'support.constant.property.xdc');
  scoped(rows[1], 'IOSTANDARD', 'support.constant.property.xdc');
  scoped(rows[1], 'DRIVE', 'support.constant.property.xdc');
  scoped(rows[2], 'BITSTREAM.CONFIG.SPI_BUSWIDTH', 'support.constant.property.xdc');
  scoped(rows[2], '4', 'constant.numeric');
  scoped(rows[3], '-period', 'entity.other.attribute-name.option');
  scoped(rows[3], '12.5', 'constant.numeric');
  scoped(rows[4], 'get_ports', 'support.function.constraint.xdc');
  neutral(rows[5], 'PACKAGE_PIN', 'meta.identifier');
  neutral(rows[6], 'create_clock', 'meta.identifier');
});

test('SDC handles synthesis constraints and timing queries inside Tcl substitutions', async () => {
  const rows = await tokenize('sdc', [
    'derive_pll_clocks ; derive_clock_uncertainty',
    'set_false_path -from [get_registers first] -to [get_keepers next]',
    'define_attribute {n:data} syn_keep {1}',
    'define_global_attribute syn_allow_retiming {1} ; set_input_delay -0.25 [all_inputs]',
    'puts "derive_pll_clocks" ; # ignore get_ports',
    'define_attribute {i:counter} {syn_encoding} {safe}'
  ]);
  for (const [n, spelling] of [[0, 'derive_pll_clocks'], [0, 'derive_clock_uncertainty'],
    [1, 'set_false_path'], [1, 'get_registers'], [1, 'get_keepers'], [2, 'define_attribute'],
    [3, 'define_global_attribute'], [3, 'all_inputs']]) scoped(rows[n], spelling, 'support.function.constraint.sdc');
  for (const [n, spelling] of [[2, 'syn_keep'], [3, 'syn_allow_retiming'], [5, 'syn_encoding']])
    scoped(rows[n], spelling, 'entity.other.attribute-name.sdc');
  scoped(rows[3], '-0.25', 'constant.numeric');
  scoped(rows[4], 'derive_pll_clocks', 'string.quoted');
  scoped(rows[4], 'get_ports', 'comment');
});

test('PDC recognizes Libero and Radiant physical constraints', async () => {
  const rows = await tokenize('pdc', [
    'set_io -port_name input_clk -io_std LVCMOS33',
    'set_iobank bank0 ; assign_net_macros -net selected',
    'ldc_set_location -site {A4} [get_ports input_clk]',
    'ldc_set_port -iobuf {IO_TYPE=LVCMOS18 DRIVE=8} [get_ports {output_led}]',
    'get_ports LVDS'
  ]);
  scoped(rows[0], 'set_io', 'support.function.constraint.pdc');
  scoped(rows[0], '-io_std', 'entity.other.attribute-name.option');
  scoped(rows[0], 'LVCMOS33', 'constant.language.io-standard');
  for (const [index, command] of [[1, 'set_iobank'], [1, 'assign_net_macros'], [2, 'ldc_set_location'],
    [2, 'get_ports'], [3, 'ldc_set_port']]) scoped(rows[index], command, 'support.function.constraint.pdc');
  scoped(rows[3], 'IO_TYPE', 'entity.other.attribute-name');
  scoped(rows[3], 'LVCMOS18', 'constant.language.io-standard');
  neutral(rows[3], 'output_led', 'meta.identifier');
  neutral(rows[4], 'LVDS', 'meta.identifier');
});

test('LPF recognizes statements, attributes, fractions and units, and isolates all three comment styles', async () => {
  const rows = await tokenize('lpf', [
    'LOCATE COMP "data#//" SITE "B4"; # IOBUF',
    'IOBUF PORT led IO_TYPE=LVCMOS33; // BLOCK',
    '/* SYSCONFIG',
    'LOCATE */ FREQUENCY NET clk 62.5 MHz;',
    'PERIOD net_link 8ns; BLOCK RD_DURING_WR_PATHS;'
  ]);
  scoped(rows[0], 'LOCATE', 'keyword.other.preference');
  scoped(rows[0], 'data#//', 'string.quoted');
  scoped(rows[0], ';', 'punctuation.terminator');
  scoped(rows[0], 'IOBUF', 'comment');
  neutral(rows[1], 'led', 'meta.identifier');
  scoped(rows[1], 'IO_TYPE', 'entity.other.attribute-name');
  scoped(rows[1], 'BLOCK', 'comment');
  scoped(rows[2], 'SYSCONFIG', 'comment.block');
  scoped(rows[3], 'LOCATE', 'comment.block');
  scoped(rows[3], 'FREQUENCY', 'keyword.other.preference');
  scoped(rows[3], '62.5', 'constant.numeric');
  scoped(rows[3], 'MHz', 'keyword.other.unit');
  scoped(rows[4], '8', 'constant.numeric');
  scoped(rows[4], 'ns', 'keyword.other.unit');
  scoped(rows[4], 'RD_DURING_WR_PATHS', 'keyword.other.preference');
});

test('VHDL keeps names neutral and separates literal, declaration and attribute scopes', async () => {
  const rows = await tokenize('vhdl', [
    'ENTITY PortUnit IS',
    '  port (input_clk : in std_logic);',
    'architecture rtl of PortUnit is',
    'signal reg_data : std_logic_vector(7 downto 0);',
    'package body converters is',
    'function convert(data : signed) return integer;',
    'procedure update_led; component buffer_unit is',
    'IF rising_edge(input_clk) and input_clk\'event THEN',
    "  reg_data <= B\"1010\" & 16X\"FF\" & UB\"01\"; count <= 16#F.F#E+1;",
    "  bit_x <= '0'; bit_y <= 'Z'; bit_z <= '-'; flag <= character'('X');",
    '  report "say ""--"" /*literal*/"; -- report',
    '/* entity fake is --',
    'still /* plain */ signal recovered : std_logic;',
    '\\if\\ <= \\name\\\\with space\\;',
    'n <= reg_data\'length; for i in reg_data\'reverse_range loop',
    'u_reader : entity work.PortUnit(rtl);',
    'report "unfinished',
    'signal next_value : bit;'
  ]);
  for (const [index, name] of [[0,'PortUnit'], [2,'rtl'], [4,'converters'], [6,'buffer_unit']])
    scoped(rows[index], name, 'entity.name.type.vhdl');
  for (const [index, name] of [[5,'convert'], [6,'update_led']]) scoped(rows[index], name, 'entity.name.function.vhdl');
  for (const [index, name] of [[1,'input_clk'],[3,'reg_data'],[5,'data'],[12,'recovered'],
    [13,'\\if\\'],[13,'\\name\\\\with space\\'],[15,'u_reader'],[15,'work'],[17,'next_value']])
    neutral(rows[index], name, 'meta.identifier');
  scoped(rows[3], 'std_logic_vector', 'support.type');
  scoped(rows[7], 'IF', 'keyword.control');
  scoped(rows[7], 'rising_edge', 'support.function');
  scoped(rows[7], "'event", 'support.function.attribute');
  for (const literal of ['B"1010"', '16X"FF"', 'UB"01"', '16#F.F#E+1']) scoped(rows[8], literal, 'constant.numeric');
  for (const literal of ["'0'","'Z'","'-'","'X'"]) scoped(rows[9], literal, 'constant.character');
  scoped(rows[10], '""', 'constant.character.escape');
  scoped(rows[10], '/*literal*/', 'string.quoted');
  scoped(rows[10], 'report', 'comment', 1);
  scoped(rows[11], 'entity', 'comment.block');
  scoped(rows[12], 'still', 'comment.block');
  scoped(rows[14], "'length", 'support.function.attribute');
  scoped(rows[14], "'reverse_range", 'support.function.attribute');
});

test('XDC and SDC scope unit arguments and keep similarly named nets neutral', async () => {
  for (const language of ['xdc', 'sdc']) {
    const rows = await tokenize(language, [
      'set_units -capacitance pF -time ns',
      'set_units -capacitance 1pF',
      'get_nets ns'
    ]);
    scoped(rows[0], 'set_units', 'support.function.constraint.' + language);
    scoped(rows[0], 'pF', 'keyword.other.unit');
    scoped(rows[0], 'ns', 'keyword.other.unit');
    scoped(rows[1], '1', 'constant.numeric');
    scoped(rows[1], 'pF', 'keyword.other.unit');
    neutral(rows[2], 'ns', 'meta.identifier');
  }
});

test('Tcl recognizes project commands and common braced loop bodies', async () => {
  const rows = await tokenize('tcl', [
    'foreach pin $selected {',
    '  set value [list $pin]',
    '  while {$value ne {}} {',
    '    puts $value ; break',
    '  }',
    '}',
    'foreach label {puts return} { puts $label }',
    'set example {puts ignored ; # data}',
    'project_open demo ; execute_flow -compile',
    'prj_project save ; prj_run Map',
    'new_project -name demo ; run_tool -name {SYNTHESIZE}',
    'split $line ; join $fields ; concat $a $b ; eof $channel',
    'puts $' + ':'.repeat(5000) + 'tail',
    'puts recovered',
    'set_property top demo [current_fileset] ; puts get_property',
    'create_clock -period 10 [get_ports clk]'
  ]);
  scoped(rows[1], 'set', 'support.function.builtin');
  scoped(rows[2], 'while', 'keyword.control');
  scoped(rows[3], 'puts', 'support.function.builtin');
  scoped(rows[3], 'break', 'keyword.control');
  neutral(rows[6], 'puts', 'meta.identifier');
  scoped(rows[6], 'puts', 'support.function.builtin', 1);
  neutral(rows[7], 'puts', 'meta.identifier');
  for (const [index, command] of [[8, 'project_open'], [8, 'execute_flow'], [9, 'prj_project'],
    [9, 'prj_run'], [10, 'new_project'], [10, 'run_tool']]) scoped(rows[index], command, 'support.function.eda');
  for (const command of ['split', 'join', 'concat', 'eof']) scoped(rows[11], command, 'support.function.builtin');
  scoped(rows[12], 'tail', 'variable.other');
  neutral(rows[13], 'recovered', 'meta.identifier');
  scoped(rows[14], 'set_property', 'support.function.eda');
  scoped(rows[14], 'current_fileset', 'support.function.eda');
  neutral(rows[14], 'get_property', 'meta.identifier');
  scoped(rows[15], 'create_clock', 'support.function.eda');
  scoped(rows[15], 'get_ports', 'support.function.eda');
});

test('all six grammars recover after a 5000-character line with no tokenizer timeout', async () => {
  const samples = {
    tcl: ['set value {' + 'abc '.repeat(1250), '} ; puts recovered'],
    xdc: ['set value "long ' + 'abc '.repeat(1250), '" ; get_ports recovered'],
    sdc: ['# ' + 'abc '.repeat(1250) + ' \\', 'still comment', 'get_ports recovered'],
    pdc: ['ldc_set_location -site {' + 'abc '.repeat(1250), '} [get_ports recovered]'],
    lpf: ['/* ' + 'abc '.repeat(1250), '*/ LOCATE COMP recovered SITE "A4";'],
    vhdl: ['signal broad_name : bit; -- ' + 'abc '.repeat(1250), 'signal recovered : bit;']
  };
  for (const language of languages) {
    const rows = await tokenize(language, samples[language]);
    assert.ok(rows[0].line.length > 5000);
    neutral(rows.at(-1), 'recovered', 'meta.identifier');
  }
});
