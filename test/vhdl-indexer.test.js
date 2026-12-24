'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { HdlIndex, connectionExpression } = require('../src/indexer');
const { tokenizeVhdl, parseVhdlFile, vhdlConnectionExpression } = require('../src/vhdl-indexer');

function setup(files) {
  const index = new HdlIndex();
  for (const [filePath, text] of Object.entries(files)) index.update(filePath, text);
  const at = (filePath, marker, occurrence = 0, delta = 0) => {
    let offset = -1;
    for (let i = 0; i <= occurrence; i++) offset = files[filePath].indexOf(marker, offset + 1);
    assert.notEqual(offset, -1, `Missing marker "${marker}" in ${filePath}`);
    return offset + delta;
  };
  const defs = (filePath, marker, occurrence = 0, delta = 0) =>
    index.definitions(filePath, at(filePath, marker, occurrence, delta));
  return { index, at, defs };
}

test('VHDL tokenizer handles comments, strings, bit-strings, character literals vs attributes, extended identifiers, and operators', () => {
  const src = [
    '-- single line comment: entity fake_comment is end;',
    '/* VHDL-2008 block comment',
    '   signal hidden_sig : std_logic; */',
    'signal s_str : string := "ab""cd";',
    'signal s_bits : std_logic_vector(15 downto 0) := 16X"FF_00";',
    'signal s_ub : unsigned(7 downto 0) := 8UB"1010_0101";',
    'signal s_hex : std_logic_vector(7 downto 0) := X"A5";',
    "signal s_chr : std_logic := '0';",
    "if clk'event and clk = '1' and bus_v(3 downto 0)'length >= 4 and std_logic'('Z') /= 'X' then",
    "  case sel is when 'L' | 'H' | '-' => flag <= ?? en_i; end case;",
    'end if;',
    'signal \\Ext_Sig\\, \\ext_sig\\ : integer := 2 ** 4;',
    'x := a <= b and c /= d and e >= f;',
    'map_assoc(p => open, g => <>);'
  ].join('\n');

  const { tokens } = tokenizeVhdl(src);
  assert.ok(!tokens.some(t => t.lower === 'fake_comment' || t.lower === 'hidden_sig'));

  const literals = tokens.filter(t => t.kind === 'literal').map(t => t.value);
  for (const expected of ['"ab""cd"', '16X"FF_00"', '8UB"1010_0101"', 'X"A5"', "'0'", "'1'", "'Z'", "'X'", "'L'", "'H'", "'-'", '4', '2']) {
    assert.ok(literals.includes(expected), `Expected literal ${expected} in ${JSON.stringify(literals)}`);
  }

  // Attributes sig'event and (slice)'length must tokenize `'` as punctuation followed by identifier
  const eventIdx = tokens.findIndex(t => t.lower === 'event');
  assert.ok(eventIdx > 1);
  assert.equal(tokens[eventIdx - 1].value, "'");
  assert.equal(tokens[eventIdx - 1].kind, 'punctuation');
  assert.equal(tokens[eventIdx - 2].lower, 'clk');

  const lenIdx = tokens.findIndex(t => t.lower === 'length');
  assert.ok(lenIdx > 1);
  assert.equal(tokens[lenIdx - 1].value, "'");
  assert.equal(tokens[lenIdx - 2].value, ')');

  // Extended identifiers preserve exact case
  const extTokens = tokens.filter(t => t.escaped);
  assert.deepEqual(extTokens.map(t => [t.value, t.lower]), [['Ext_Sig', 'Ext_Sig'], ['ext_sig', 'ext_sig']]);

  // Multi-char operators
  const punct = tokens.filter(t => t.kind === 'punctuation').map(t => t.value);
  for (const op of [':=', '<=', '=>', '/=', '>=', '<>', '**', '??']) {
    assert.ok(punct.includes(op), `Expected multi-char operator ${op}`);
  }
});

test('entity generics, normalized port directions, and merged same-file entity+architecture ranges', () => {
  const src = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    '',
    'entity Packet_Fifo is',
    '  generic (',
    '    G_WIDTH, G_DEPTH : positive := 16;',
    '    constant G_MODE  : string := "SYNC"',
    '  );',
    '  port (',
    '    clk_i, rst_ni : in std_logic;',
    '    din_i         : in std_logic_vector(G_WIDTH - 1 downto 0);',
    '    dout_o        : out std_logic_vector(G_WIDTH - 1 downto 0);',
    '    level_buf_o   : buffer std_logic;',
    '    pad_io        : inout std_logic;',
    '     bus_lnk      : linkage bit;',
    '    default_in_p  : std_logic',
    '  );',
    'end entity Packet_Fifo;',
    '',
    'architecture rtl of packet_fifo is',
    '  signal r_data : std_logic_vector(G_WIDTH - 1 downto 0);',
    'begin',
    '  r_data <= din_i;',
    '  dout_o <= r_data;',
    'end architecture rtl;'
  ].join('\n');

  const { index, defs } = setup({ 'packet_fifo.vhd': src });
  const mods = index.modules();
  assert.equal(mods.length, 1);
  const mod = mods[0];
  assert.equal(mod.name, 'Packet_Fifo');
  assert.equal(mod.vhdl, true);
  assert.equal(src.slice(mod.start, mod.end), 'Packet_Fifo');
  assert.equal(mod.bodyStart, src.indexOf('entity Packet_Fifo'));
  assert.equal(mod.bodyEnd, src.indexOf('end architecture rtl;') + 'end architecture rtl;'.length);

  const params = mod.symbols.filter(s => s.kind === 'parameter').map(s => s.name);
  assert.deepEqual(params, ['G_WIDTH', 'G_DEPTH', 'G_MODE']);

  const ports = new Map(mod.symbols.filter(s => s.kind === 'port').map(s => [s.name, s.direction]));
  assert.equal(ports.get('clk_i'), 'input');
  assert.equal(ports.get('rst_ni'), 'input');
  assert.equal(ports.get('din_i'), 'input');
  assert.equal(ports.get('dout_o'), 'output');
  assert.equal(ports.get('level_buf_o'), 'output');
  assert.equal(ports.get('pad_io'), 'inout');
  assert.equal(ports.get('bus_lnk'), 'inout');
  assert.equal(ports.get('default_in_p'), 'input');

  // Generic referenced inside port range and architecture resolves to generic declaration
  const gDeclStart = src.indexOf('G_WIDTH');
  assert.equal(defs('packet_fifo.vhd', 'G_WIDTH - 1', 0)[0].start, gDeclStart);
  assert.equal(defs('packet_fifo.vhd', 'G_WIDTH - 1', 1)[0].start, gDeclStart);

  // Closing entity name & architecture header entity name resolve to entity declaration
  assert.equal(defs('packet_fifo.vhd', 'end entity Packet_Fifo', 0, 'end entity '.length)[0].start, mod.start);
  assert.equal(defs('packet_fifo.vhd', 'of packet_fifo', 0, 3)[0].start, mod.start);
  assert.equal(defs('packet_fifo.vhd', 'end architecture rtl', 0, 'end architecture '.length)[0].name, 'rtl');
});

test('all 3 VHDL instantiation forms, sliced/type-converted formals, and vhdlConnectionExpression with open', () => {
  const files = {
    'sub_a.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity sub_a is',
      '  generic (G_W : integer := 8);',
      '  port (',
      '    clk_i    : in std_logic;',
      '    data_o   : out std_logic_vector(7 downto 0);',
      '    bit_o    : out std_logic;',
      '    idx_o    : out std_logic;',
      '    conv_o   : out integer;',
      '    unused_o : out std_logic',
      '  );',
      'end entity;',
      'architecture rtl of sub_a is begin end architecture;'
    ].join('\n'),
    'sub_b.vhd': [
      'entity sub_b is port (clk : in bit; q : out bit); end entity;',
      'architecture rtl of sub_b is begin q <= clk; end architecture;'
    ].join('\n'),
    'top.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity top_ctrl is',
      '  port (sys_clk : in std_logic; en_a, en_b : in std_logic);',
      'end entity;',
      'architecture rtl of top_ctrl is',
      '  constant C_BIT_IDX : natural := 2;',
      '  component sub_b is port (clk : in bit; q : out bit); end component;',
      '  component blackbox_cell is',
      '    generic (G_INIT : integer := 0);',
      '    port (ck_i : in std_logic; dout_o : out std_logic);',
      '  end component;',
      '  signal w_data : std_logic_vector(7 downto 0);',
      '  signal w_bit, w_idx, w_bb : std_logic;',
      '  signal w_int : integer;',
      '  signal b_clk, b_q1, b_q2 : bit;',
      '  procedure helper_proc(signal s : inout std_logic) is begin end procedure;',
      'begin',
      '  -- Labeled concurrent assignment and procedure call must NOT be parsed as instances',
      '  l_assign : w_bit <= en_a and en_b;',
      '  l_proc   : helper_proc(w_bit);',
      '',
      '  -- Form 1: entity [lib.]target(arch)',
      '  u_ent : entity work.SUB_A(rtl)',
      '    generic map ( G_W => 8 )',
      '    port map (',
      '      clk_i             => /* lead */ sys_clk, -- trail',
      '      data_o(7 downto 0)=> w_data(7 downto 0),',
      '      bit_o             => en_a and en_b,',
      '      idx_o(C_BIT_IDX)  => w_idx,',
      '      to_int(conv_o)    => w_int,',
      '      unused_o          => OPEN',
      '    );',
      '',
      '  -- Form 2: component target',
      '  u_comp_kw : component sub_b port map (clk => b_clk, q => b_q1);',
      '',
      '  -- Form 3: bare component target (one resolved to entity, one fallback to component)',
      '  u_comp_bare : sub_b port map (clk => b_clk, q => b_q2);',
      '  u_blackbox  : blackbox_cell generic map (G_INIT => 1) port map (ck_i => sys_clk, dout_o => w_bb);',
      'end architecture;'
    ].join('\n')
  };

  const { index, at, defs } = setup(files);
  const topMod = index.modules().find(m => m.name === 'top_ctrl');
  assert.deepEqual(topMod.instances.map(i => [i.name, i.type]), [
    ['u_ent', 'SUB_A'],
    ['u_comp_kw', 'sub_b'],
    ['u_comp_bare', 'sub_b'],
    ['u_blackbox', 'blackbox_cell']
  ]);

  // Form 1 typeStart points directly to `SUB_A` (not `work`)
  const uEnt = topMod.instances[0];
  assert.equal(files['top.vhd'].slice(uEnt.typeStart, uEnt.typeEnd), 'SUB_A');
  assert.equal(defs('top.vhd', 'SUB_A')[0].path, 'sub_a.vhd');
  assert.equal(defs('top.vhd', 'u_ent')[0].path, 'sub_a.vhd');
  assert.equal(defs('top.vhd', 'u_comp_kw')[0].path, 'sub_b.vhd');
  assert.equal(defs('top.vhd', 'u_comp_bare')[0].path, 'sub_b.vhd');

  // Blackbox component falls back to local `component blackbox_cell` and its ports/generics
  const bbDef = defs('top.vhd', 'u_blackbox');
  assert.equal(bbDef.length, 1);
  assert.equal(bbDef[0].path, 'top.vhd');
  assert.equal(bbDef[0].kind, 'component');
  assert.equal(defs('top.vhd', 'ck_i =>')[0].start, at('top.vhd', 'ck_i : in'));
  assert.equal(defs('top.vhd', 'G_INIT =>')[0].start, at('top.vhd', 'G_INIT : integer'));

  // Sliced, constant-indexed, and function-wrapped formals extract exact port tokens
  assert.deepEqual(uEnt.ports.map(p => p.name), ['clk_i', 'data_o', 'bit_o', 'idx_o', 'conv_o', 'unused_o']);
  assert.equal(defs('top.vhd', 'data_o(7 downto 0)=>')[0].path, 'sub_a.vhd');
  assert.equal(defs('top.vhd', 'idx_o(C_BIT_IDX)')[0].name, 'idx_o');
  assert.equal(defs('top.vhd', 'C_BIT_IDX)')[0].name, 'C_BIT_IDX');
  assert.equal(defs('top.vhd', 'conv_o)')[0].path, 'sub_a.vhd');
  assert.equal(defs('top.vhd', 'conv_o)')[0].name, 'conv_o');

  // vhdlConnectionExpression & connectionExpression trim comments and return undefined for `open`
  const topSrc = files['top.vhd'];
  const exprMap = Object.fromEntries(uEnt.ports.map(p => {
    const expr = connectionExpression(topSrc, p);
    return [p.name, expr ? topSrc.slice(expr.start, expr.end) : undefined];
  }));
  assert.deepEqual(exprMap, {
    clk_i: 'sys_clk',
    data_o: 'w_data(7 downto 0)',
    bit_o: 'en_a and en_b',
    idx_o: 'w_idx',
    conv_o: 'w_int',
    unused_o: undefined
  });
  assert.equal(vhdlConnectionExpression(topSrc, uEnt.ports.find(p => p.name === 'unused_o')), undefined);
});

test('declarations, enum literals, record fields, process/subprogram scopes, and generate/block scopes', () => {
  const src = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity fsm_unit is',
    '  generic (G_LANES : positive := 2; G_FAST : boolean := true);',
    '  port (clk : in std_logic; rst_n : in std_logic; dout : out std_logic);',
    'end entity;',
    'architecture rtl of fsm_unit is',
    '  type state_t is (ST_IDLE, ST_RUN, ST_DONE);',
    '  type ctrl_rec_t is record',
    '    valid : std_logic;',
    '    lane  : std_logic_vector(1 downto 0);',
    '  end record ctrl_rec_t;',
    '  subtype ctrl_sub_t is ctrl_rec_t;',
    '  type ctrl_arr_t is array (0 to 1) of ctrl_sub_t;',
    '  constant C_LIMIT : natural := 4;',
    '  signal state     : state_t := ST_IDLE;',
    '  signal r_ctrl    : ctrl_rec_t;',
    '  signal r_arr     : ctrl_arr_t;',
    '  signal shadow_v  : std_logic;',
    '  shared variable sv_cnt : integer := 0;',
    '  alias rst_alias is rst_n;',
    '',
    '  function calc_next(val_in : std_logic) return std_logic is',
    '    variable shadow_v : std_logic;',
    '  begin',
    '    shadow_v := val_in;',
    '    return shadow_v;',
    '  end function calc_next;',
    'begin',
    '  p_main : process(clk, rst_n)',
    '    variable shadow_v : integer := 0;',
    '  begin',
    '    if rst_alias = \'0\' then',
    '      state <= ST_IDLE;',
    '      r_ctrl.valid <= \'0\';',
    '    elsif rising_edge(clk) then',
    '      shadow_v := shadow_v + C_LIMIT;',
    '      for idx in 0 to 1 loop',
    '        r_arr(idx).lane <= "01";',
    '      end loop;',
    '      if state = ST_IDLE then',
    '        state <= ST_RUN;',
    '      else',
    '        state <= ST_DONE;',
    '      end if;',
    '    end if;',
    '  end process p_main;',
    '',
    '  b_guard : block is',
    '    signal blk_sig : std_logic;',
    '  begin',
    '    blk_sig <= calc_next(r_ctrl.valid);',
    '    dout <= blk_sig;',
    '  end block b_guard;',
    '',
    '  g_for : for g_i in 0 to G_LANES - 1 generate',
    '    signal gen_sig : std_logic;',
    '  begin',
    '    g_if : if G_FAST generate',
    '      gen_sig <= clk;',
    '    else generate',
    '      gen_sig <= \'0\';',
    '    end generate g_if;',
    '  end generate g_for;',
    'end architecture rtl;'
  ].join('\n');

  const { index, at, defs } = setup({ 'fsm_unit.vhd': src });
  const mod = index.modules()[0];
  assert.match(mod.warnings.join(' '), /not elaborated/);

  // Enum type and enum literals resolve accurately
  assert.equal(defs('fsm_unit.vhd', ': state_t', 0, 2)[0].start, at('fsm_unit.vhd', 'state_t'));
  assert.equal(defs('fsm_unit.vhd', 'state <= ST_RUN', 0, 'state <= '.length)[0].start, at('fsm_unit.vhd', 'ST_RUN'));
  assert.equal(index.references('fsm_unit.vhd', at('fsm_unit.vhd', 'ST_IDLE'), false).length, 3);

  // Record fields (direct and through array + subtype indirection) resolve to field declarations
  const validFieldStart = at('fsm_unit.vhd', 'valid : std_logic');
  const laneFieldStart = at('fsm_unit.vhd', 'lane  : std_logic_vector');
  assert.equal(defs('fsm_unit.vhd', 'r_ctrl.valid', 0, 'r_ctrl.'.length)[0].start, validFieldStart);
  assert.equal(defs('fsm_unit.vhd', 'r_arr(idx).lane', 0, 'r_arr(idx).'.length)[0].start, laneFieldStart);
  assert.equal(index.references('fsm_unit.vhd', validFieldStart, false).length, 2);

  // Subprogram & process local variables shadow architecture signal `shadow_v` without leaking
  const fnVarDecl = at('fsm_unit.vhd', 'variable shadow_v : std_logic', 0, 'variable '.length);
  const procVarDecl = at('fsm_unit.vhd', 'variable shadow_v : integer', 0, 'variable '.length);
  assert.equal(defs('fsm_unit.vhd', 'shadow_v := val_in')[0].start, fnVarDecl);
  assert.equal(defs('fsm_unit.vhd', 'shadow_v := shadow_v +', 0)[0].start, procVarDecl);
  assert.equal(defs('fsm_unit.vhd', 'val_in;', 0)[0].start, at('fsm_unit.vhd', 'val_in : std_logic'));

  const procLocal = index.localSignal('fsm_unit.vhd', procVarDecl);
  assert.equal(procLocal.certain, true);
  assert.equal(procLocal.references.length, 2);
  assert.equal(index.localSignal('fsm_unit.vhd', at('fsm_unit.vhd', 'signal shadow_v', 0, 'signal '.length)).references.length, 0);

  // Loop parameter `idx`, alias, function call, block signal, and generate parameter
  assert.equal(defs('fsm_unit.vhd', 'idx).lane')[0].start, at('fsm_unit.vhd', 'idx in 0'));
  assert.equal(defs('fsm_unit.vhd', 'rst_alias =')[0].start, at('fsm_unit.vhd', 'rst_alias is'));
  assert.equal(defs('fsm_unit.vhd', 'calc_next(r_ctrl')[0].kind, 'function');
  assert.equal(defs('fsm_unit.vhd', 'dout <= blk_sig', 0, 'dout <= '.length)[0].start, at('fsm_unit.vhd', 'blk_sig :'));
  assert.equal(defs('fsm_unit.vhd', 'g_i in 0')[0].kind, 'parameter');

  // Generate-scoped signals report `certain: false`
  const genLocal = index.localSignal('fsm_unit.vhd', at('fsm_unit.vhd', 'gen_sig <= clk'));
  assert.equal(genLocal.certain, false);
});

test('packages and package bodies resolve constants, types, enums, functions, records, and components across files', () => {
  const files = {
    'common_pkg.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'package common_pkg is',
      '  constant C_BUS_W : positive := 32;',
      '  type op_mode_t is (OP_NOP, OP_ADD, OP_XOR);',
      '  subtype word_t is std_logic_vector(C_BUS_W - 1 downto 0);',
      '  type pkt_t is record',
      '    hdr  : std_logic;',
      '    data : word_t;',
      '  end record;',
      '  component bus_ip is',
      '    port (clk_i : in std_logic; word_o : out word_t);',
      '  end component;',
      '  function parity_bit(v : word_t) return std_logic;',
      'end package common_pkg;',
      '',
      'package body common_pkg is',
      '  constant C_PRIVATE_SEED : integer := 7;',
      '  function parity_bit(v : word_t) return std_logic is',
      '    variable acc : std_logic := \'0\';',
      '  begin',
      '    return acc;',
      '  end function parity_bit;',
      'end package body common_pkg;'
    ].join('\n'),
    'extra_pkg.vhd': [
      'package extra_pkg is',
      '  constant C_EXTRA_TAG : integer := 99;',
      'end package extra_pkg;'
    ].join('\n'),
    'consumer.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'use work.common_pkg.all;',
      'use work.extra_pkg.C_EXTRA_TAG;',
      '',
      'entity consumer is',
      '  port (clk : in std_logic; y_o : out std_logic);',
      'end entity;',
      'architecture rtl of consumer is',
      '  signal r_pkt  : pkt_t;',
      '  signal r_mode : op_mode_t := OP_ADD;',
      '  signal r_tag  : integer := C_EXTRA_TAG;',
      '  signal r_qual : positive := common_pkg.C_BUS_W;',
      '  signal r_priv : integer := C_PRIVATE_SEED;',
      'begin',
      '  u_ip : bus_ip port map (clk_i => clk, word_o => r_pkt.data);',
      '  y_o <= parity_bit(r_pkt.data);',
      'end architecture;'
    ].join('\n')
  };

  const { index, at, defs } = setup(files);
  // Packages must NOT appear as top-level hierarchy modules
  assert.deepEqual(index.modules().map(m => m.name), ['consumer']);

  // `use` clause navigation
  assert.equal(defs('consumer.vhd', 'common_pkg.all')[0].path, 'common_pkg.vhd');
  assert.equal(defs('consumer.vhd', 'common_pkg.all')[0].kind, 'package');
  assert.equal(defs('consumer.vhd', 'use work.extra_pkg.C_EXTRA_TAG', 0, 'use work.extra_pkg.'.length)[0].path, 'extra_pkg.vhd');

  // Imported types, enum literals, constants, functions, record fields, and component fallback
  assert.equal(defs('consumer.vhd', ': pkt_t', 0, 2)[0].path, 'common_pkg.vhd');
  assert.equal(defs('consumer.vhd', 'OP_ADD')[0].start, at('common_pkg.vhd', 'OP_ADD'));
  assert.equal(defs('consumer.vhd', ':= C_EXTRA_TAG', 0, 3)[0].start, at('extra_pkg.vhd', 'C_EXTRA_TAG'));
  assert.equal(defs('consumer.vhd', 'common_pkg.C_BUS_W', 0, 'common_pkg.'.length)[0].start, at('common_pkg.vhd', 'C_BUS_W'));
  assert.equal(defs('consumer.vhd', 'common_pkg.C_BUS_W', 0, 0)[0].kind, 'package');
  assert.equal(defs('consumer.vhd', 'parity_bit(r_pkt')[0].path, 'common_pkg.vhd');
  assert.equal(defs('consumer.vhd', 'r_pkt.data', 0, 'r_pkt.'.length)[0].start, at('common_pkg.vhd', 'data : word_t'));
  assert.equal(defs('consumer.vhd', 'u_ip')[0].start, at('common_pkg.vhd', 'bus_ip'));
  assert.equal(defs('consumer.vhd', 'word_o =>')[0].start, at('common_pkg.vhd', 'word_o : out'));

  // Package body private constant must NOT leak through `use work.common_pkg.all;`
  assert.deepEqual(defs('consumer.vhd', ':= C_PRIVATE_SEED', 0, 3), []);

  // Cross-file Find References from package constant declaration
  const busWRefs = index.references('common_pkg.vhd', at('common_pkg.vhd', 'C_BUS_W'), false);
  assert.deepEqual(busWRefs.map(r => [r.path, r.start]), [
    ['common_pkg.vhd', at('common_pkg.vhd', 'C_BUS_W - 1')],
    ['consumer.vhd', at('consumer.vhd', 'common_pkg.C_BUS_W', 0, 'common_pkg.'.length)]
  ]);
});

test('split-file entity + architecture links child instances, ports, localSignal, and hierarchyTarget idempotently', () => {
  const leafSrc = [
    'entity split_leaf is port (ck : in bit; d : in bit; q : out bit); end entity;',
    'architecture rtl of split_leaf is begin q <= d; end architecture;'
  ].join('\n');
  const entSrc = [
    'entity Split_Core is',
    '  generic (G_W : integer := 4);',
    '  port (i_clk : in bit; i_din : in bit; o_dout : out bit);',
    'end entity Split_Core;'
  ].join('\n');
  const archSrc = [
    'architecture rtl of split_core is',
    '  signal s_stage : bit;',
    'begin',
    '  u_stage : entity work.split_leaf port map (ck => i_clk, d => i_din, q => s_stage);',
    '  o_dout <= s_stage;',
    'end architecture rtl;'
  ].join('\n');
  const parentSrc = [
    'entity sys_shell is port (clk : in bit; y : out bit); end entity;',
    'architecture rtl of sys_shell is',
    'begin',
    '  u_core : entity work.SPLIT_CORE port map (i_clk => clk, i_din => clk, o_dout => y);',
    'end architecture;'
  ].join('\n');

  const files = {
    'split_leaf.vhd': leafSrc,
    'split_core_ent.vhd': entSrc,
    'split_core_rtl.vhdl': archSrc,
    'sys_shell.vhd': parentSrc
  };
  const { index, at, defs } = setup(files);

  // Split architecture must NOT create a duplicate `Split_Core` module; its instances merge onto `Split_Core`
  const coreMods = index.modules().filter(m => m.name.toLowerCase() === 'split_core');
  assert.equal(coreMods.length, 1);
  assert.equal(coreMods[0].name, 'Split_Core');
  assert.equal(coreMods[0].path, 'split_core_ent.vhd');
  assert.equal(coreMods[0].instances.length, 1);
  assert.equal(coreMods[0].instances[0].name, 'u_stage');

  // Inside split architecture file, entity ports & instances resolve across files
  assert.equal(defs('split_core_rtl.vhdl', '=> i_clk', 0, 3)[0].path, 'split_core_ent.vhd');
  assert.equal(defs('split_core_rtl.vhdl', 'of split_core', 0, 3)[0].path, 'split_core_ent.vhd');
  assert.equal(defs('split_core_rtl.vhdl', 'u_stage')[0].path, 'split_leaf.vhd');

  // localSignal works for both split-arch local signal and split-entity port
  const sigLocal = index.localSignal('split_core_rtl.vhdl', at('split_core_rtl.vhdl', 's_stage;'));
  assert.equal(sigLocal.declaration.path, 'split_core_rtl.vhdl');
  assert.equal(sigLocal.references.length, 2);

  const portLocal = index.localSignal('split_core_ent.vhd', at('split_core_ent.vhd', 'i_clk'));
  assert.equal(portLocal.declaration.path, 'split_core_ent.vhd');
  assert.deepEqual(portLocal.references.map(r => [r.path, r.start]), [
    ['split_core_rtl.vhdl', at('split_core_rtl.vhdl', '=> i_clk', 0, 3)]
  ]);

  // hierarchyTarget in split architecture points parent metadata to canonical entity file
  const instTarget = index.hierarchyTarget('split_core_rtl.vhdl', at('split_core_rtl.vhdl', 'u_stage'));
  assert.equal(instTarget.kind, 'instance');
  assert.equal(instTarget.instName, 'u_stage');
  assert.equal(instTarget.parentPath, 'split_core_ent.vhd');
  assert.equal(instTarget.parentModule, 'Split_Core');

  // Reverse parentConnections from split_leaf finds u_stage in split_core_rtl.vhdl
  const leafParents = index.parentConnections('split_leaf.vhd', at('split_leaf.vhd', 'ck'), { target: 'expression' });
  assert.equal(leafParents.connections.length, 1);
  assert.equal(leafParents.connections[0].path, 'split_core_rtl.vhdl');
  assert.equal(archSrc.slice(leafParents.connections[0].start, leafParents.connections[0].end), 'i_clk');

  // Updating another file re-runs _rebuild() without duplicating linked instances
  index.update('sys_shell.vhd', parentSrc + '\n');
  assert.equal(index.modules().find(m => m.name === 'Split_Core').instances.length, 1);
});

test('localSignal in VHDL is case-insensitive and excludes formal port maps, attributes, and record suffixes', () => {
  const src = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity child_box is port (clk : in std_logic); end entity;',
    'architecture rtl of child_box is begin end architecture;',
    '',
    'entity sig_owner is',
    '  port (Clk : in std_logic);',
    'end entity;',
    'architecture rtl of sig_owner is',
    '  type rec_t is record clk : std_logic; end record;',
    '  signal r_rec  : rec_t;',
    '  signal length : integer := 0;',
    '  signal vec    : std_logic_vector(3 downto 0);',
    '  signal sink   : std_logic;',
    'begin',
    '  p0 : process(CLK)',
    '  begin',
    '    if clk\'event and Clk = \'1\' then',
    '      r_rec.clk <= \'0\';',
    '      length <= vec\'length;',
    '      sink <= CLK;',
    '    end if;',
    '  end process;',
    '  u0 : entity work.child_box port map (clk => clk);',
    'end architecture;'
  ].join('\n');

  const { index, at } = setup({ 'sig.vhd': src });
  const clkQuery = index.localSignal('sig.vhd', at('sig.vhd', 'sink <= CLK', 0, 8));
  assert.equal(clkQuery.certain, true);
  assert.equal(clkQuery.declaration.start, at('sig.vhd', 'Clk : in'));
  // Expected uses: process(CLK), clk'event, Clk = '1', sink <= CLK, and RHS of clk => clk (5 uses)
  assert.equal(clkQuery.references.length, 5);
  assert.ok(!clkQuery.references.some(r => r.start === at('sig.vhd', 'clk =>')));
  assert.ok(!clkQuery.references.some(r => r.start === at('sig.vhd', 'r_rec.clk', 0, 6)));

  // Formal port left of `=>`, attribute `'event`/`'length`, and record field `.clk` must return undefined for localSignal
  assert.equal(index.localSignal('sig.vhd', at('sig.vhd', 'clk =>')), undefined);
  assert.equal(index.localSignal('sig.vhd', at('sig.vhd', "'event", 0, 1)), undefined);
  assert.equal(index.localSignal('sig.vhd', at('sig.vhd', "'length", 0, 1)), undefined);
  assert.equal(index.localSignal('sig.vhd', at('sig.vhd', 'r_rec.clk', 0, 6)), undefined);

  // `signal length` must NOT falsely match `vec'length`
  const lenQuery = index.localSignal('sig.vhd', at('sig.vhd', 'signal length', 0, 7));
  assert.equal(lenQuery.references.length, 1);
  assert.equal(lenQuery.references[0].start, at('sig.vhd', 'length <='));
});

test('mixed Verilog/SystemVerilog <-> VHDL bidirectional definitions, parentConnections, and references', () => {
  const files = {
    'uart_rx.v': [
      'module uart_rx #(parameter integer BAUD = 9600)(',
      '  input  wire clk_i,',
      '  input  wire rx_i,',
      '  output wire valid_o',
      ');',
      '  assign valid_o = clk_i & rx_i;',
      'endmodule'
    ].join('\n'),
    'vhdl_core.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity vhdl_core is',
      '  generic (G_WIDTH : integer := 8);',
      '  port (',
      '    sys_clk : in std_logic;',
      '    rxd_in  : in std_logic;',
      '    rdy_out : out std_logic',
      '  );',
      'end entity vhdl_core;',
      'architecture rtl of vhdl_core is',
      '  signal s_vld : std_logic;',
      'begin',
      '  u_rx : entity work.UART_RX',
      '    generic map (baud => 115200)',
      '    port map (CLK_I => sys_clk, RX_I => rxd_in, VALID_O => s_vld);',
      '  g_unused : if false generate',
      '    u_rx_gen : entity work.UART_RX port map (CLK_I => sys_clk, RX_I => rxd_in, VALID_O => open);',
      '  end generate;',
      '  rdy_out <= s_vld;',
      'end architecture rtl;'
    ].join('\n'),
    'soc_top.sv': [
      'module soc_top(input logic clk, input logic rx, output logic ok);',
      '  VHDL_CORE #(.g_width(16)) u_core(',
      '    .SYS_CLK(clk),',
      '    .RXD_IN(rx),',
      '    .RDY_OUT(ok)',
      '  );',
      'endmodule'
    ].join('\n')
  };

  const { index, at, defs } = setup(files);

  // 1. Verilog -> VHDL forward definitions (case-insensitive module, generic, and ports)
  assert.deepEqual(defs('soc_top.sv', 'VHDL_CORE').map(d => [d.path, d.name, d.kind]), [['vhdl_core.vhd', 'vhdl_core', 'module']]);
  assert.equal(defs('soc_top.sv', '.g_width', 0, 1)[0].name, 'G_WIDTH');
  assert.equal(defs('soc_top.sv', '.SYS_CLK', 0, 1)[0].name, 'sys_clk');
  assert.equal(defs('soc_top.sv', '.RDY_OUT', 0, 1)[0].name, 'rdy_out');

  // 2. VHDL -> Verilog reverse parentConnections (from vhdl_core.vhd to soc_top.sv)
  const coreModParents = index.parentConnections('vhdl_core.vhd', at('vhdl_core.vhd', 'vhdl_core'));
  assert.deepEqual(coreModParents.connections.map(c => [c.path, c.name, c.parentModule]), [['soc_top.sv', 'u_core', 'soc_top']]);

  const corePortExpr = index.parentConnections('vhdl_core.vhd', at('vhdl_core.vhd', 'sys_clk'), { target: 'expression' });
  assert.equal(corePortExpr.connections.length, 1);
  assert.equal(files['soc_top.sv'].slice(corePortExpr.connections[0].start, corePortExpr.connections[0].end), 'clk');

  // 3. VHDL -> Verilog forward definitions (case-insensitive module, parameter, and ports)
  assert.deepEqual(defs('vhdl_core.vhd', 'UART_RX').map(d => [d.path, d.name, d.kind]), [['uart_rx.v', 'uart_rx', 'module']]);
  assert.equal(defs('vhdl_core.vhd', 'baud =>')[0].name, 'BAUD');
  assert.equal(defs('vhdl_core.vhd', 'CLK_I =>')[0].name, 'clk_i');

  // 4. Verilog -> VHDL reverse parentConnections (excludes unelaborated VHDL generate instance `u_rx_gen`)
  const rxModParents = index.parentConnections('uart_rx.v', at('uart_rx.v', 'uart_rx'));
  assert.deepEqual(rxModParents.connections.map(c => [c.path, c.name]), [['vhdl_core.vhd', 'u_rx']]);

  const rxPortExpr = index.parentConnections('uart_rx.v', at('uart_rx.v', 'clk_i'), { target: 'expression' });
  assert.equal(rxPortExpr.connections.length, 1);
  assert.equal(files['vhdl_core.vhd'].slice(rxPortExpr.connections[0].start, rxPortExpr.connections[0].end), 'sys_clk');

  // 5. Cross-language Find References
  const clkRefs = index.references('uart_rx.v', at('uart_rx.v', 'clk_i'), false);
  assert.equal(clkRefs.length, 3); // 1 in uart_rx.v + 2 formal port maps in vhdl_core.vhd
  assert.equal(clkRefs.filter(r => r.path === 'vhdl_core.vhd').length, 2);

  const vhdlPortRefs = index.references('vhdl_core.vhd', at('vhdl_core.vhd', 'sys_clk'), false);
  assert.ok(vhdlPortRefs.some(r => r.path === 'soc_top.sv'));
  assert.ok(vhdlPortRefs.some(r => r.path === 'vhdl_core.vhd'));
});

test('VHDL connectionPreview, multiline instancePreview, candidateSummaries, and hierarchyTarget selections', () => {
  const src = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity top_view is',
    '  generic (G_TOP : integer := 8);',
    '  port (clk_i : in std_logic);',
    'end entity;',
    'architecture rtl of top_view is',
    '  signal w_bus : std_logic_vector(7 downto 0);',
    'begin',
    '  u_single : entity work.sub_ leaf',
    '    port map (a_i => w_bus, b_i      =>   w_bus(3 downto 0), c_i => (\n      w_bus\n    ));',
    '',
    '  u_multi :',
    '    entity work.sub_unit(rtl)',
    '      generic map (G_W => 16)',
    '      port map (clk => clk_i);',
    'end architecture;'
  ].join('\n').replace('work.sub_ leaf', 'work.sub_leaf');

  const { index, at } = setup({ 'top_view.vhd': src });
  const [uSingle, uMulti] = index.modules()[0].instances;

  // connectionPreview isolates single-line VHDL associations and skips multiline associations
  const pA = index.connectionPreview('top_view.vhd', uSingle.ports[0].start, uSingle.ports[0].end);
  assert.equal(src.slice(pA.start, pA.end), 'a_i => w_bus');
  const pBExprStart = src.indexOf('w_bus(3 downto 0)');
  const pB = index.connectionPreview('top_view.vhd', pBExprStart, pBExprStart + 5);
  assert.equal(src.slice(pB.start, pB.end), 'b_i      =>   w_bus(3 downto 0)');
  assert.equal(index.connectionPreview('top_view.vhd', uSingle.ports[2].start, uSingle.ports[2].end), undefined);

  // instancePreview returns undefined for single-line `u_single : entity work.sub_leaf` and expands multiline `u_multi :\n entity work.sub_unit`
  assert.equal(index.instancePreview('top_view.vhd', uSingle.start, uSingle.end), undefined);
  const multiSpan = index.instancePreview('top_view.vhd', uMulti.start, uMulti.end);
  assert.ok(multiSpan);
  assert.ok(multiSpan.start < multiSpan.end);
  assert.equal(src.slice(multiSpan.start, multiSpan.end), 'u_multi :\n    entity work.sub_unit');

  // candidateSummaries renders clean VHDL summaries
  assert.equal(index.candidateSummaries('top_view.vhd', uSingle.start, uSingle.end)[0].label, 'sub_leaf u_single');
  assert.equal(index.candidateSummaries('top_view.vhd', uMulti.start, uMulti.end)[0].label, 'sub_unit generic map () u_multi');
  assert.equal(index.candidateSummaries('top_view.vhd', uSingle.ports[1].start, uSingle.ports[1].end)[0].label, 'sub_leaf u_single (b_i => w_bus(3 downto 0))');
  assert.equal(index.candidateSummaries('top_view.vhd', uMulti.parameters[0].start, uMulti.parameters[0].end)[0].label, 'sub_unit generic map (G_W => 16) u_multi');

  // hierarchyTarget handles caret, label double-click, entity-name double-click, and drag selection
  assert.equal(index.hierarchyTarget('top_view.vhd', at('top_view.vhd', 'u_multi')).instName, 'u_multi');
  assert.equal(index.hierarchyTarget('top_view.vhd', uMulti.start, uMulti.end).instName, 'u_multi');
  assert.equal(index.hierarchyTarget('top_view.vhd', uMulti.typeStart, uMulti.typeEnd).instName, 'u_multi');
  assert.equal(index.hierarchyTarget('top_view.vhd', uMulti.start, uMulti.typeEnd).instName, 'u_multi');
  assert.equal(index.hierarchyTarget('top_view.vhd', at('top_view.vhd', 'signal w_bus')).kind, 'module');
  assert.equal(index.hierarchyTarget('top_view.vhd', at('top_view.vhd', 'signal w_bus')).moduleName, 'top_view');
});

test('unfinished VHDL entity and architecture use current source end during live editing', () => {
  const index = new HdlIndex();
  const partialEntity = 'entity live_edit is\n  port (clk : in bit);\n';
  index.update('live.vhd', partialEntity);
  assert.equal(index.modules()[0].bodyEnd, partialEntity.length);

  const partialArch = partialEntity + 'end entity;\narchitecture rtl of live_edit is\n  signal s : bit;\nbegin\n  s <= clk;\n';
  index.update('live.vhd', partialArch);
  assert.equal(index.modules()[0].bodyEnd, partialArch.length);

  const finished = partialArch + 'end architecture rtl;\n';
  index.update('live.vhd', finished);
  assert.equal(index.modules()[0].bodyEnd, finished.trimEnd().length);
  const parseDirect = parseVhdlFile('live.vhd', finished);
  assert.equal(parseDirect.modules.length, 1);
});

test('split architectures preserve every lexical port use and isolate signals and packages by design unit', () => {
  const ent = 'entity stage is port(clk : in bit; q : out bit); begin assert clk = clk; end;';
  const impl = name => [
    'architecture ' + name + ' of stage is',
    '  signal temp : bit;',
    'begin',
    '  b : block begin',
    '    g : for i in 0 to 3 generate u : entity work.cell port map(p => clk); end generate;',
    '  end block;',
    '  process(clk) begin if rising_edge(clk) then temp <= clk; end if; end process;',
    '  q <= temp;',
    'end architecture;',
  ].join('\n');
  const pkg = 'package middle is constant count : natural := 2; end;';
  const files = {
    'stage.vhd': ent + '\n' + pkg + '\n' + impl('first'),
    'other.vhd': impl('second') + '\n' + impl('third'),
    'cell.vhd': 'entity cell is port(p : in bit); end;',
  };
  const { index, at, defs } = setup(files);
  assert.equal(defs('stage.vhd', 'count :')[0].kind, 'constant');
  assert.equal(index.hierarchyTarget('stage.vhd', at('stage.vhd', 'count :')), undefined);
  for (const [file, text] of Object.entries(files).slice(0, 2)) {
    const q = index.localSignal(file, at(file, 'p => clk', 0, 5));
    assert.equal(q.declaration.path, 'stage.vhd');
    assert.equal(q.declaration.start, ent.indexOf('clk'));
    const expected = Object.entries(files).flatMap(([path, source]) =>
      Array.from(source.matchAll(/\bclk\b/g), m => [path, m.index])).slice(1);
    assert.deepEqual(q.references.map(r => [r.path, r.start]), expected);
    for (const m of text.matchAll(/temp :/g)) {
      const local = index.localSignal(file, m.index);
      assert.deepEqual(local.references.map(r => r.start), [text.indexOf('temp <=', m.index), text.indexOf('temp;', m.index)]);
    }
  }
  assert.deepEqual(index.documentUnits('other.vhd').map(u => [u.name, u.bodyStart, u.bodyEnd]), [
    ['second', 0, impl('second').length],
    ['third', impl('second').length + 1, files['other.vhd'].length],
  ]);
  const caller = 'entity shell is end; architecture rtl of shell is begin u : entity work.stage(third) port map(clk => \'0\', q => open); end;';
  index.update('shell.vhd', caller);
  const [arch] = index.definitions('shell.vhd', caller.indexOf('third'));
  assert.deepEqual([arch.path, arch.start], ['other.vhd', at('other.vhd', 'third')]);
  index.remove('other.vhd');
  assert.deepEqual(index.definitions('shell.vhd', caller.indexOf('third')), []);
});

test('binding specifications, configuration instances and indexed formals use the linked interfaces', () => {
  const files = {
    'shell.vhd': 'entity shell is generic(idx : natural := 2); port(d : in bit_vector(3 downto 0)); end;',
    'rtl.vhd': [
      'architecture rtl of shell is',
      '  component sock port(p : in bit_vector(3 downto 0)); end component;',
      '  for a : sock use entity work.leaf(fast) port map(bus_p => p);',
      '  for others : sock use configuration work.leaf_slow port map(bus_p => p);',
      'begin',
      '  a : component sock port map(p => d);',
      '  b : sock port map(p(idx) => d(idx), p(1 downto 0) => d(1 downto 0));',
      '  c : configuration work.leaf_slow port map(bus_p => d);',
      'end;',
    ].join('\n'),
    'leaf.vhd': 'entity leaf is port(bus_p : in bit_vector(3 downto 0)); end;\narchitecture fast of leaf is begin end;\narchitecture slow of leaf is begin end;',
    'cfg.vhd': 'configuration leaf_slow of leaf is for slow end for; end configuration;',
  };
  const { index, at, defs } = setup(files);
  const shell = index.modules().find(m => m.name === 'shell');
  assert.deepEqual(shell.instances.map(i => [i.name, i.type, i.architecture]), [
    ['a', 'leaf', 'fast'], ['b', 'leaf', 'slow'], ['c', 'leaf', 'slow'],
  ]);
  for (const marker of ['a : component', 'b : sock', 'c : configuration']) assert.equal(defs('rtl.vhd', marker)[0].name, 'leaf');
  for (const marker of ['p => d', 'p(idx)', 'p(1']) assert.equal(defs('rtl.vhd', marker)[0].name, 'bus_p');
  assert.equal(defs('rtl.vhd', 'idx)')[0].path, 'shell.vhd');
  const targets = opt => index.parentConnections('leaf.vhd', at('leaf.vhd', 'bus_p'), {target: opt}).connections;
  const spelling = c => files[c.path].slice(c.start, c.end);
  assert.deepEqual(targets('port').map(spelling), ['p', 'p', 'p', 'bus_p']);
  assert.deepEqual(targets('expression').map(spelling), ['d', 'd(idx)', 'd(1 downto 0)', 'd']);
  index.remove('cfg.vhd');
  assert.deepEqual(defs('rtl.vhd', 'c : configuration'), []);
  index.update('cfg.vhd', files['cfg.vhd'].replace('for slow', 'for fast'));
  assert.equal(index.modules().find(m => m.name === 'shell').instances[2].architecture, 'fast');
});

test('overloaded imported functions retain their declarations and unfinished generate alternatives terminate', () => {
  const pkg = 'package math_ops is function f(x : bit) return bit; function f(x : integer) return integer; end;';
  const src = 'use work.math_ops.all; entity unit_a is end; architecture rtl of unit_a is signal s : bit; begin s <= f(s); g : if true generate elsif false';
  const { index, defs } = setup({'pkg.vhd': pkg, 'unit.vhd': src});
  assert.deepEqual(defs('unit.vhd', 'f(s)').map(loc => loc.start), [pkg.indexOf('f(x'), pkg.lastIndexOf('f(x')]);
  assert.equal(defs('pkg.vhd', 'f(x : integer').length, 1);
  assert.equal(index.documentUnits('unit.vhd')[1].bodyEnd, src.length);
});

test('record fields follow the declaring scope through selected types and shadowed package names', () => {
  const pkg = 'package flags is type payload is record valid : bit; end record; end;';
  const rtl = [
    'use work.flags.all;',
    'entity top is port(d : in payload); end;',
    'architecture impl of top is',
    '  type payload is record valid : integer; end record;',
    '  signal flags : payload;',
    '  signal outer_rec : work.flags.payload;',
    'begin',
    '  flags.valid <= 4;',
    '  outer_rec.valid <= d.valid;',
    'end;',
  ].join('\n');
  const { defs, at } = setup({'flags.vhd': pkg, 'top.vhd': rtl});
  assert.equal(defs('top.vhd', 'flags.valid')[0].kind, 'signal');
  assert.equal(defs('top.vhd', 'valid <= 4')[0].start, at('top.vhd', 'valid : integer'));
  for (const marker of ['valid <= d', 'valid;']) {
    const def = defs('top.vhd', marker)[0];
    assert.deepEqual([def.path, def.start], ['flags.vhd', pkg.indexOf('valid')]);
  }
});
