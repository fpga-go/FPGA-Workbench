'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
  selectTopFromModules,
  scanTopModules,
  inferTopFromSources,
  inferNonProjectTop,
} = require('../src/top-scanner');
const { loadProject } = require('../src/xpr');
const { HdlIndex } = require('../src/indexer');

async function makeTempDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-wb-top-scanner-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

async function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }
}

test('top-scanner does not import indexer or vhdl-indexer', async () => {
  const src = await fs.readFile(path.join(__dirname, '..', 'src', 'top-scanner.js'), 'utf8');
  const requires = [...src.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map(m => m[1]);
  assert.deepEqual(requires.sort(), ['./encoding', './verilog-tokens', 'node:path']);
});

test('Verilog/SV scanner handles ANSI, non-ANSI, macromodule, extern skip, and body skips', () => {
  const entries = [
    ['extern.sv', `
      extern module ghost_mod (input logic clk, output logic q);
    `],
    ['leaf.v', `
      macromodule leaf(a, b, y);
        input wire a, b;
        output reg y;
        wire internal_sig;
        and g1(internal_sig, a, b);
        always @* y = internal_sig;
      endmodule
    `],
    ['mid.sv', `
      module mid #(parameter int W = 8) (
        input logic clk,
        input logic [W-1:0] din = '0,
        output logic [W-1:0] dout
      );
        extern function void ext_fn();
        import "DPI-C" function int dpi_fn(input int x);
        function automatic logic helper(input logic x);
          fake_in_func u_fake(.a(x));
          return x;
        endfunction
        task automatic do_work(input logic x);
          fake_in_task u_fake(.a(x));
        endtask
        class helper_cls;
          fake_in_class u_fake();
        endclass
        property p_chk;
          fake_in_prop u_fake();
        endproperty
        sequence s_chk;
          fake_in_seq u_fake();
        endsequence
        clocking cb @(posedge clk);
          fake_in_clk u_fake();
        endclocking
        covergroup cg @(posedge clk);
          fake_in_cg u_fake();
        endgroup
        specify
          fake_in_spec u_fake();
        endspecify
        if (W > 4)
          leaf u_leaf_cond(.a(din[0]), .b(din[1]), .y(dout[0]));
        leaf u_leaf_arr [1:0] (.a(din[1:0]), .b(din[3:2]), .y(dout[2:1])),
             u_leaf_b (.a(din[4]), .b(din[5]), .y(dout[3]));
      endmodule
    `],
    ['top.sv', `
      module top_design import my_pkg::*; #(parameter W = 8) (
        input logic sys_clk,
        output logic done_o
      );
        mid #(.W(W)) u_mid(.clk(sys_clk), .din('0), .dout());
      endmodule
    `],
  ];

  const mods = scanTopModules(entries);
  assert.deepEqual(mods.map(m => m.name), ['leaf', 'mid', 'top_design']);

  const leaf = mods.find(m => m.name === 'leaf');
  assert.deepEqual(leaf.ports.sort(), ['a', 'b', 'y']);
  assert.deepEqual(leaf.instances, []);

  const mid = mods.find(m => m.name === 'mid');
  assert.deepEqual(mid.ports.sort(), ['clk', 'din', 'dout']);
  assert.deepEqual([...new Set(mid.instances.map(i => i.type))], ['leaf']);

  const top = mods.find(m => m.name === 'top_design');
  assert.deepEqual(top.ports.sort(), ['done_o', 'sys_clk']);
  assert.deepEqual(top.instances, [{ type: 'mid' }]);

  assert.equal(selectTopFromModules(mods, { kind: 'sources' }), 'top_design');
  assert.equal(selectTopFromModules(mods, { kind: 'nonproject' }), 'top_design');
});

test('VHDL scanner handles split-file entity/arch, multi-name ports, generate bindings, comments, and literals', () => {
  const entries = [
    ['leaf.v', 'module leaf(input d); endmodule'],
    ['body.vhdl', [
      '-- line comment mentioning entity fake is end;',
      '/* block comment with architecture bad of fake is end; */',
      'architecture rtl of shell is',
      '  signal msg : string := "entity not_real is ""quoted"" end;";',
      '  signal ch  : bit := \'0\';',
      '  procedure helper_proc is begin null; end procedure;',
      'begin',
      '  p_tick : process(d) begin',
      '    if d\'event then null; end if;',
      '  end process;',
      '  h_call : helper_proc;',
      '  g : for i in 0 to 1 generate',
      '    component tap port(d : in bit); end component;',
      '    for all : tap use entity work.leaf;',
      '  begin',
      '    a : tap port map(d => d);',
      '  end generate;',
      'end architecture rtl;',
    ].join('\n')],
    ['shell.vhd', [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity shell is',
      '  generic (W : integer := 4);',
      '  port (',
      '    clk, rst_n : in std_logic;',
      '    d          : in bit;',
      '    \\OutData\\ : out std_logic_vector(W-1 downto 0)',
      '  );',
      'end entity shell;',
    ].join('\n')],
  ];

  const mods = scanTopModules(entries);
  assert.deepEqual(mods.map(m => m.name), ['leaf', 'shell']);
  const shell = mods.find(m => m.name === 'shell');
  assert.equal(shell.vhdl, true);
  assert.deepEqual(shell.ports.sort(), ['OutData', 'clk', 'd', 'rst_n']);
  assert.deepEqual(shell.instances, [{ type: 'leaf' }]);
  assert.equal(selectTopFromModules(mods, { kind: 'sources' }), 'shell');
  assert.equal(selectTopFromModules(mods, { kind: 'sources', lpf: { ports: ['CLK', 'OUTDATA'] } }), 'shell');
  assert.equal(selectTopFromModules(mods, { kind: 'nonproject' }), 'shell');
});

test('selectTopFromModules handles nonproject single root, multi-root, and cyclic + entryFile', () => {
  const multiRoot = scanTopModules([
    ['a.v', 'module mod_a(input x); endmodule'],
    ['b.v', 'module mod_b(input y); endmodule'],
  ]);
  assert.equal(selectTopFromModules(multiRoot, { kind: 'nonproject' }), '');

  const cyclic = scanTopModules([
    ['a.v', 'module cyc_a(input x); cyc_b u_b(.x(x)); endmodule'],
    ['b.v', 'module cyc_b(input x); cyc_a u_a(.x(x)); endmodule'],
  ]);
  assert.equal(selectTopFromModules(cyclic, { kind: 'nonproject', entryFile: 'b.v' }), 'cyc_b');
  assert.equal(selectTopFromModules(cyclic, { kind: 'nonproject' }), 'cyc_a');

  const single = scanTopModules([
    ['leaf.v', 'module leaf(input x); endmodule'],
    ['top.v', 'module root_top(input x); leaf u0(.x(x)); endmodule'],
  ]);
  assert.equal(selectTopFromModules(single, { kind: 'nonproject' }), 'root_top');
});

test('selectTopFromModules has exact parity with HdlIndex.modules() including LPF scoring and config bindings', () => {
  const entries = [
    ['leaf.vhd', 'entity leaf is port (clk : in bit; q : out bit); end; architecture rtl of leaf is begin q <= clk; end;'],
    ['mid.vhd', [
      'entity mid is port (clk : in bit; q : out bit); end;',
      'architecture rtl of mid is',
      '  component sub_c port (clk : in bit; q : out bit); end component;',
      'begin',
      '  u_sub : sub_c port map (clk => clk, q => q);',
      'end;',
      'configuration cfg_mid of mid is',
      '  for rtl',
      '    for u_sub : sub_c use entity work.leaf;',
      '    end for;',
      '  end for;',
      'end;',
    ].join('\n')],
    ['alpha.v', 'module alpha(input CLK, output Y); endmodule'],
    ['beta.v', 'module beta(input clk, output y); endmodule'],
    ['vlog_top.v', 'module vlog_top(input sys_clk); MID u_m(.clk(sys_clk)); endmodule'],
  ];

  const scanned = scanTopModules(entries);
  const index = new HdlIndex();
  index.updateBatch(entries);
  const indexed = index.modules();

  const specs = [
    { kind: 'nonproject' },
    { kind: 'nonproject', entryFile: 'alpha.v' },
    { kind: 'sources', lpf: { ports: ['clk', 'y'] } },
    { kind: 'sources', lpf: { ports: ['CLK', 'Y'] } },
    { kind: 'sources', preferredName: 'BETA' },
    { kind: 'sources', lpf: { ports: ['SYS_CLK'] }, preferredName: 'nonexistent' },
  ];

  for (const spec of specs) {
    assert.equal(
      selectTopFromModules(scanned, spec),
      selectTopFromModules(indexed, spec),
      `parity mismatch for ${JSON.stringify(spec)}`
    );
    assert.equal(selectTopFromModules(scanned, spec), index.inferTop(spec));
  }

  // Case-sensitive Verilog LPF scoring must pick beta for lowercase clk/y and alpha for uppercase CLK/Y
  assert.equal(selectTopFromModules(scanned, { kind: 'sources', lpf: { ports: ['clk', 'y'] } }), 'beta');
  assert.equal(selectTopFromModules(scanned, { kind: 'sources', lpf: { ports: ['CLK', 'Y'] } }), 'alpha');
});

test('deferTopInference skips reading HDL sources for nonproject and standalone LPF and matches HdlIndex.inferTop', async t => {
  const root = await makeTempDir(t);
  const npDir = path.join(root, 'np');
  const lpfDir = path.join(root, 'lpf');
  await writeFiles(npDir, {
    'leaf.v': 'module np_leaf(input a, output b); assign b = a; endmodule\n',
    'top.v': 'module np_top(input a, output b); np_leaf u0(.a(a), .b(b)); endmodule\n',
  });
  await writeFiles(lpfDir, {
    'board.lpf': 'LOCATE COMP "pin_clk" SITE "A1";\nLOCATE COMP "pin_led" SITE "B1";\n',
    'other.v': 'module other_mod(input x); endmodule\n',
    'board_top.vhd': [
      'entity board_top is',
      '  port (PIN_CLK, pin_led : in bit);',
      'end entity;',
      'architecture rtl of board_top is begin end architecture;',
    ].join('\n'),
  });

  const fsp = require('node:fs/promises');
  const origReadFile = fsp.readFile;
  const readPaths = [];
  fsp.readFile = async function patchedReadFile(target, ...rest) {
    readPaths.push(String(target));
    return origReadFile.call(this, target, ...rest);
  };
  t.after(() => { fsp.readFile = origReadFile; });

  // 1. Non-project deferred load reads 0 HDL files
  readPaths.length = 0;
  const npDeferred = await loadProject(npDir, { deferTopInference: true });
  assert.equal(npDeferred.top, '');
  assert.deepEqual(npDeferred.topInference, { kind: 'nonproject', entryFile: null });
  assert.equal(npDeferred.filesets.find(s => s.type === 'DesignSrcs').top, '');
  assert.deepEqual(readPaths.filter(p => /\.(?:v|sv|vhd|vhdl)$/i.test(p)), []);

  // Compare with normal loadProject and HdlIndex.inferTop
  const npNormal = await loadProject(npDir);
  assert.equal(npNormal.top, 'np_top');
  const npIdx = new HdlIndex();
  const npEntries = await Promise.all(npDeferred.sourceFiles.map(async f => [f, await origReadFile(f, 'utf8')]));
  npIdx.updateBatch(npEntries);
  assert.equal(npIdx.inferTop(npDeferred.topInference), npNormal.top);
  assert.equal(await inferNonProjectTop(npDeferred.sourceFiles, null), npNormal.top);

  // 2. Standalone LPF deferred load reads only .lpf, not HDL sources
  readPaths.length = 0;
  const lpfPath = path.join(lpfDir, 'board.lpf');
  const lpfDeferred = await loadProject(lpfPath, { deferTopInference: true });
  assert.equal(lpfDeferred.top, '');
  assert.equal(lpfDeferred.topInference.kind, 'sources');
  assert.equal(lpfDeferred.topInference.preferredName, 'board');
  assert.deepEqual(lpfDeferred.filesets[0].top, '');
  assert.deepEqual(readPaths.filter(p => /\.(?:v|sv|vhd|vhdl)$/i.test(p)), []);

  const lpfNormal = await loadProject(lpfPath);
  assert.equal(lpfNormal.top, 'board_top');
  const lpfIdx = new HdlIndex();
  const lpfEntries = await Promise.all(lpfDeferred.sourceFiles.map(async f => [f, await origReadFile(f, 'utf8')]));
  lpfIdx.updateBatch(lpfEntries);
  assert.equal(lpfIdx.inferTop(lpfDeferred.topInference), lpfNormal.top);
  assert.equal(await inferTopFromSources(lpfDeferred.sourceFiles, lpfDeferred.lpf, 'board'), lpfNormal.top);
});
