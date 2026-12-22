'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { loadProject, filelist } = require('../src/xpr');
const { buildProjectTree } = require('../src/project-tree');
const { main: runFilelistCli } = require('../src/filelist-cli');

const scratch = path.resolve(__dirname, '../test-tmp');

async function makeFixtureDir(t, prefix = 'vhdl-proj-') {
  await fs.mkdir(scratch, { recursive: true });
  const root = await fs.mkdtemp(path.join(scratch, prefix));
  t.after(async () => {
    const relative = path.relative(scratch, root);
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    await fs.rm(root, { recursive: true, force: true });
  });
  return root;
}

async function writeFiles(root, map) {
  for (const [rel, content] of Object.entries(map)) {
    const full = path.join(root, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }
}

const activeLines = text => text.split('\n').filter(line => line && !line.startsWith('//'));

test('Vivado .xpr loads pure VHDL and mixed Verilog/VHDL sources plus *_stub.vhd IP artifacts', async t => {
  const root = await makeFixtureDir(t, 'vhdl-xpr-');
  await writeFiles(root, {
    'proj.srcs/sources_1/new/types_pkg.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'package types_pkg is',
      '  constant C_WIDTH : integer := 8;',
      'end package types_pkg;',
    ].join('\n'),
    'proj.srcs/sources_1/new/sub_calc.vhdl': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity sub_calc is',
      '  port (clk_i : in std_logic; dout_o : out std_logic);',
      'end entity sub_calc;',
      'architecture rtl of sub_calc is',
      'begin',
      '  dout_o <= clk_i;',
      'end architecture rtl;',
    ].join('\n'),
    'proj.srcs/sources_1/new/vlog_helper.v': 'module vlog_helper(input wire clk, output wire tick); assign tick = clk; endmodule\n',
    'proj.srcs/sources_1/new/ordinary_stub.vhd': 'entity ordinary_stub is end entity;\n',
    'proj.srcs/sources_1/new/disabled_unit.vhd': 'entity disabled_unit is end entity;\n',
    'proj.srcs/sources_1/new/top_ctrl.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity top_ctrl is',
      '  port (sys_clk : in std_logic; led_o : out std_logic);',
      'end entity top_ctrl;',
      'architecture rtl of top_ctrl is',
      '  signal s_tick : std_logic;',
      'begin',
      '  u_vlog : entity work.vlog_helper port map (clk => sys_clk, tick => s_tick);',
      '  u_calc : entity work.sub_calc port map (clk_i => s_tick, dout_o => led_o);',
      'end architecture rtl;',
    ].join('\n'),
    'proj.srcs/sources_1/ip/fifo_core/fifo_core.xci': '<spirit:component xmlns:spirit="http://www.spiritconsortium.org/XMLSchema/SPIRIT/1685-2009"/>\n',
    'proj.gen/sources_1/ip/fifo_core/fifo_core_stub.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity fifo_core is',
      '  port (clk : in std_logic; empty : out std_logic);',
      'end fifo_core;',
    ].join('\n'),
    'proj.gen/sources_1/ip/fifo_core/fifo_core_sim_netlist.vhd': '-- generated VHDL simulation netlist\n',
    'proj.srcs/sim_1/new/tb_top_ctrl.vhd': 'entity tb_top_ctrl is end entity;\n',
    'proj.srcs/constrs_1/new/pins.xdc': 'set_property PACKAGE_PIN W5 [get_ports sys_clk]\n',
  });

  const xprPath = path.join(root, 'proj.xpr');
  const xprXml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Product Version: Vivado v2023.2 (64-bit) -->
<Project Version="7" Minor="65">
  <Configuration>
    <Option Name="Part" Val="xc7a35tcpg236-1"/>
    <Option Name="TargetLanguage" Val="VHDL"/>
    <Option Name="DefaultLib" Val="xil_defaultlib"/>
    <Option Name="ActiveSimSet" Val="sim_1"/>
  </Configuration>
  <FileSets>
    <FileSet Name="sources_1" Type="DesignSrcs">
      <File Path="$PSRCDIR/sources_1/new/types_pkg.vhd"/>
      <File Path="$PSRCDIR/sources_1/new/sub_calc.vhdl"/>
      <File Path="$PSRCDIR/sources_1/new/vlog_helper.v"/>
      <File Path="$PSRCDIR/sources_1/new/ordinary_stub.vhd"/>
      <File Path="$PSRCDIR/sources_1/new/disabled_unit.vhd">
        <FileInfo><Attr Name="IsEnabled" Val="false"/></FileInfo>
      </File>
      <File Path="$PSRCDIR/sources_1/new/top_ctrl.vhd"/>
      <File Path="$PSRCDIR/sources_1/ip/fifo_core/fifo_core.xci"/>
      <File Path="$PGENDIR/sources_1/ip/fifo_core/fifo_core_sim_netlist.vhd"/>
      <Config><Option Name="TopModule" Val="top_ctrl"/></Config>
    </FileSet>
    <FileSet Name="constrs_1" Type="Constrs">
      <File Path="$PSRCDIR/constrs_1/new/pins.xdc"/>
    </FileSet>
    <FileSet Name="sim_1" Type="SimulationSrcs">
      <File Path="$PSRCDIR/sim_1/new/tb_top_ctrl.vhd"/>
      <Config><Option Name="SrcSet" Val="sources_1"/></Config>
    </FileSet>
  </FileSets>
</Project>`;
  await fs.writeFile(xprPath, xprXml, 'utf8');

  const loaded = await loadProject(xprPath);
  assert.equal(loaded.top, 'top_ctrl');
  assert.equal(loaded.part, 'xc7a35tcpg236-1');
  assert.equal(loaded.vivadoVersion, '2023.2');

  const stubEntry = loaded.files.find(f => f.generated && f.path?.endsWith('fifo_core_stub.vhd'));
  assert.ok(stubEntry, 'expected generated VHDL IP stub entry');
  assert.equal(stubEntry.type, 'VHDL IP Stub');
  assert.equal(stubEntry.origin, path.join(root, 'proj.srcs/sources_1/ip/fifo_core/fifo_core.xci'));

  const vhdEntry = loaded.files.find(f => f.path?.endsWith('top_ctrl.vhd'));
  const vhdlEntry = loaded.files.find(f => f.path?.endsWith('sub_calc.vhdl'));
  assert.equal(vhdEntry.type, 'VHDL');
  assert.equal(vhdlEntry.type, 'VHDL');

  assert.deepEqual(
    loaded.sourceFiles,
    [
      'proj.srcs/sources_1/new/types_pkg.vhd',
      'proj.srcs/sources_1/new/sub_calc.vhdl',
      'proj.srcs/sources_1/new/vlog_helper.v',
      'proj.srcs/sources_1/new/ordinary_stub.vhd',
      'proj.srcs/sources_1/new/top_ctrl.vhd',
      'proj.gen/sources_1/ip/fifo_core/fifo_core_sim_netlist.vhd',
      'proj.gen/sources_1/ip/fifo_core/fifo_core_stub.vhd',
    ].map(rel => path.join(root, rel))
  );

  assert.equal(loaded.ipReferences.length, 1);
  assert.equal(
    loaded.ipReferences[0].netlistPath,
    path.join(root, 'proj.gen/sources_1/ip/fifo_core/fifo_core_sim_netlist.vhd')
  );
  assert.equal(loaded.ipReferences[0].netlistExistence, 'exists');

  const exported = filelist(loaded, root);
  assert.match(exported, /NOT elaborated compile order/);
  assert.match(exported, /XCI references 1/);
  assert.match(exported, /Simulation netlist candidate \[exists\]: proj\.gen\/sources_1\/ip\/fifo_core\/fifo_core_sim_netlist\.vhd/);
  assert.deepEqual(activeLines(exported), [
    'proj.srcs/sources_1/new/types_pkg.vhd',
    'proj.srcs/sources_1/new/sub_calc.vhdl',
    'proj.srcs/sources_1/new/vlog_helper.v',
    'proj.srcs/sources_1/new/ordinary_stub.vhd',
    'proj.srcs/sources_1/new/top_ctrl.vhd',
  ]);

  const withSim = await loadProject(xprPath, { includeSimulation: true });
  assert.ok(withSim.sourceFiles.includes(path.join(root, 'proj.srcs/sim_1/new/tb_top_ctrl.vhd')));

  const noStubs = await loadProject(xprPath, { includeIpStubs: false });
  assert.ok(!noStubs.sourceFiles.some(p => p.endsWith('fifo_core_stub.vhd')));

  for (const protectedRel of [
    'proj.srcs/sources_1/new/top_ctrl.vhd',
    'proj.gen/sources_1/ip/fifo_core/fifo_core_stub.vhd',
    'proj.gen/sources_1/ip/fifo_core/fifo_core_sim_netlist.vhd',
  ]) {
    let errText = '';
    const code = await runFilelistCli(['--xpr', xprPath, '--out', path.join(root, protectedRel), '--force'], {
      stdout: { write: () => {} },
      stderr: { write: s => { errText += s; } },
    });
    assert.equal(code, 1);
    assert.match(errText, /工程输入文件或 IP 参考工件/);
  }
});

test('Lattice .ldf/.lpf loads VHDL entities, top_level_vhdl .ipx stubs and infers VHDL top entity', async t => {
  const root = await makeFixtureDir(t, 'vhdl-lattice-ldf-');
  await writeFiles(root, {
    'rtl/leaf_gate.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity leaf_gate is',
      '  port (din : in std_logic; dout : out std_logic);',
      'end entity;',
      'architecture rtl of leaf_gate is',
      'begin',
      '  dout <= din;',
      'end architecture;',
    ].join('\n'),
    'rtl/sys_top.vhdl': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity sys_top is',
      '  port (clk_in : in std_logic; rst_n : in std_logic; led_out : out std_logic);',
      'end entity sys_top;',
      'architecture rtl of sys_top is',
      '  component leaf_gate is',
      '    port (din : in std_logic; dout : out std_logic);',
      '  end component;',
      '  signal pll_clk : std_logic;',
      'begin',
      '  u_pll : entity work.pll_unit port map (clki => clk_in, clko => pll_clk);',
      '  u_leaf : leaf_gate port map (din => pll_clk, dout => led_out);',
      'end architecture rtl;',
    ].join('\n'),
    'sim/tb_sys.vhd': 'entity tb_sys is end entity;\n',
    'ip/pll_unit/pll_unit.ipx': `<?xml version="1.0" encoding="UTF-8"?>
<DiamondModule name="pll_unit" module="PLL" VendorName="Lattice Semiconductor Corporation" type="Module" source_format="VHDL">
  <Package>
    <File name="pll_unit.lpc" type="lpc"/>
    <File name="pll_unit.vhd" type="top_level_vhdl"/>
    <File name="pll_unit_tmpl.vhd" type="template_vhdl"/>
  </Package>
</DiamondModule>`,
    'ip/pll_unit/pll_unit.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity pll_unit is',
      '  port (clki : in std_logic; clko : out std_logic);',
      'end entity pll_unit;',
    ].join('\n'),
    'diamond/board.lpf': [
      'BLOCK RESETPATHS ;',
      'LOCATE COMP "CLK_IN" SITE "A10" ;',
      'LOCATE COMP "RST_N" SITE "B4" ;',
      'LOCATE COMP "LED_OUT" SITE "C8" ;',
    ].join('\n'),
    'diamond/board.ldf': `<?xml version="1.0" encoding="UTF-8"?>
<BaliProject version="3.2" title="demo_vhdl_lattice" device="LCMXO3LF-6900C-5BG256C" default_implementation="impl1">
  <Options/>
  <Implementation title="impl1" dir="impl1" description="impl1" synthesis="synplify" default_strategy="Strategy1">
    <Options/>
    <Source name="../rtl/leaf_gate.vhd" type="VHDL" type_short="VHDL"><Options/></Source>
    <Source name="../rtl/sys_top.vhdl" type="VHDL" type_short="VHDL"><Options/></Source>
    <Source name="../sim/tb_sys.vhd" type="VHDL" type_short="VHDL" syn_sim="SimOnly"><Options/></Source>
    <Source name="../ip/pll_unit/pll_unit.ipx" type="sbx" type_short="IPX"><Options/></Source>
    <Source name="board.lpf" type="Logic Preference" type_short="LPF"><Options/></Source>
  </Implementation>
</BaliProject>`,
  });

  const ldfPath = path.join(root, 'diamond/board.ldf');
  const loaded = await loadProject(ldfPath);
  assert.equal(loaded.projectType, 'lattice');
  assert.equal(loaded.top, 'sys_top');
  assert.deepEqual(
    loaded.sourceFiles,
    ['rtl/leaf_gate.vhd', 'rtl/sys_top.vhdl', 'ip/pll_unit/pll_unit.vhd'].map(rel => path.join(root, rel))
  );
  const stub = loaded.files.find(f => f.generated && f.path?.endsWith('pll_unit.vhd'));
  assert.ok(stub);
  assert.equal(stub.type, 'VHDL IP Stub');

  const exported = filelist(loaded, path.join(root, 'diamond'));
  assert.deepEqual(activeLines(exported), ['../rtl/leaf_gate.vhd', '../rtl/sys_top.vhdl']);

  const withSim = await loadProject(ldfPath, { includeSimulation: true });
  assert.ok(withSim.sourceFiles.includes(path.join(root, 'sim/tb_sys.vhd')));
});

test('standalone .lpf discovers .vhd/.vhdl entities and infers top entity with case-insensitive LPF port scoring', async t => {
  const root = await makeFixtureDir(t, 'vhdl-standalone-lpf-');
  await writeFiles(root, {
    // Uncalled decoy entity placed alphabetically first to verify LPF port scoring wins
    'rtl/aaa_decoy_root.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity aaa_decoy_root is',
      '  port (unrelated_a : in std_logic; unrelated_b : out std_logic);',
      'end entity aaa_decoy_root;',
      'architecture rtl of aaa_decoy_root is',
      'begin',
      '  unrelated_b <= unrelated_a;',
      'end architecture rtl;',
    ].join('\n'),
    'rtl/uart_rx.v': 'module uart_rx(input wire clk, input wire rx, output wire valid); assign valid = clk & rx; endmodule\n',
    // Split entity + architecture across two files with comments, generics and attributes
    'rtl/panel_top_ent.vhd': [
      '-- entity fake_in_comment is port (SYS_CLK : in std_logic); end entity;',
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity Panel_Top is',
      '  generic (G_DIV : integer := 4);',
      '  port (',
      '    osc_25m, ext_rst_n : in std_logic;',
      '    uart_rxd           : in std_logic;',
      '    status_led         : out std_logic',
      '  );',
      'end entity Panel_Top;',
    ].join('\n'),
    'rtl/panel_top_arch.vhdl': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'architecture rtl of panel_top is',
      '  signal rx_ok : std_logic := \'0\';',
      '  function inv_bit(x : std_logic) return std_logic is',
      '  begin',
      '    return not x;',
      '  end function;',
      'begin',
      '  p_sync : process(osc_25m)',
      '  begin',
      '    if osc_25m\'event and osc_25m = \'1\' then',
      '      status_led <= inv_bit(rx_ok) and ext_rst_n;',
      '    end if;',
      '  end process;',
      '  u_rx : entity work.UART_RX',
      '    port map (clk => osc_25m, rx => uart_rxd, valid => rx_ok);',
      'end architecture rtl;',
    ].join('\n'),
    'rtl/tb_panel_top.vhd': 'entity tb_panel_top is end entity;\n',
    'constraints.lpf': [
      'BLOCK RESETPATHS ;',
      'LOCATE COMP "OSC_25M" SITE "L2" ;',
      'LOCATE COMP "EXT_RST_N" SITE "G2" ;',
      'LOCATE COMP "UART_RXD" SITE "F4" ;',
      'LOCATE COMP "STATUS_LED" SITE "E9" ;',
      'IOBUF PORT "OSC_25M" IO_TYPE=LVCMOS33 ;',
    ].join('\n'),
  });

  const lpfPath = path.join(root, 'constraints.lpf');
  const loaded = await loadProject(lpfPath);
  assert.equal(loaded.projectType, 'lattice');
  assert.equal(loaded.ldfPath, null);
  assert.equal(loaded.top, 'Panel_Top');
  assert.deepEqual(
    loaded.sourceFiles,
    [
      'rtl/aaa_decoy_root.vhd',
      'rtl/panel_top_arch.vhdl',
      'rtl/panel_top_ent.vhd',
      'rtl/uart_rx.v',
    ].map(rel => path.join(root, rel))
  );
});

test('Microsemi Libero .prjx loads VHDL sources, ActiveRoot top_ent::work, and .cxf with vhdlSource', async t => {
  const workspace = await makeFixtureDir(t, 'vhdl-libero-');
  const legacyPrefix = 'Z:\\legacy_host\\build_area';
  const legacyProjDir = `${legacyPrefix}\\unit_a\\libero\\vhdl_ctrl`;

  await writeFiles(workspace, {
    'shared/sync_cell.vhdl': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity sync_cell is',
      '  port (clk : in std_logic; d : in std_logic; q : out std_logic);',
      'end entity sync_cell;',
      'architecture rtl of sync_cell is',
      'begin',
      '  q <= d and clk;',
      'end architecture rtl;',
    ].join('\n'),
    'unit_a/rtl/top_ent.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity top_ent is',
      '  port (ref_clk : in std_logic; rst_n : in std_logic; ready_o : out std_logic);',
      'end entity top_ent;',
      'architecture rtl of top_ent is',
      '  signal pll_clk, core_rdy : std_logic;',
      'begin',
      '  u_pll : entity work.clk_gen port map (CLKA => ref_clk, GLA => pll_clk);',
      '  u_core : entity work.bus_core port map (clk => pll_clk, ok => core_rdy);',
      '  u_sync : entity work.sync_cell port map (clk => pll_clk, d => core_rdy, q => ready_o);',
      'end architecture rtl;',
    ].join('\n'),
    'unit_a/rtl/io_pins.pdc': [
      '# Family: PolarFire , Die: MPF100T , Package: FCVG484 , Speed grade: -1',
      'set_iobank Bank0 -vcci 3.30',
      'set_io REF_CLK -iostd LVCMOS33 -pinname E18',
      'set_io RST_N -iostd LVCMOS33 -pinname AB10',
      'set_io READY_O -iostd LVCMOS33 -pinname R21',
    ].join('\n'),
    'unit_a/libero/vhdl_ctrl/smartgen/clk_gen/clk_gen.cxf': `<?xml version="1.0" encoding="UTF-8"?>
<Component xmlns="http://actel.com/sweng/afi">
  <name>clk_gen</name>
  <fileSets>
    <fileSet fileSetId="HDL_FILESET">
      <file fileid="0"><name>clk_gen.vhd</name><fileType>vhdlSource</fileType></file>
    </fileSet>
  </fileSets>
</Component>`,
    'unit_a/libero/vhdl_ctrl/smartgen/clk_gen/clk_gen.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity clk_gen is port (CLKA : in std_logic; GLA : out std_logic); end entity;',
    ].join('\n'),
    'unit_a/libero/vhdl_ctrl/component/work/bus_core/bus_core.cxf': `<?xml version="1.0" encoding="UTF-8"?>
<Component xmlns="http://actel.com/sweng/afi">
  <name>bus_core</name>
  <fileSets>
    <fileSet fileSetId="VHDL_FILESET">
      <file fileid="0"><name>hdl/bus_core.vhd</name><fileType>vhdlSource</fileType></file>
    </fileSet>
  </fileSets>
</Component>`,
    'unit_a/libero/vhdl_ctrl/component/work/bus_core/hdl/bus_core.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity bus_core is port (clk : in std_logic; ok : out std_logic); end entity;',
    ].join('\n'),
    'unit_a/libero/vhdl_ctrl/component/work/bus_core/bus_core_sim_netlist.vhd': '-- vhdl netlist\n',
    'unit_a/libero/vhdl_ctrl/stimulus/tb_top_ent.vhd': 'entity tb_top_ent is end entity;\n',
    'unit_a/libero/vhdl_ctrl/vhdl_ctrl.prjx': [
      'KEY LIBERO "12.6"',
      'KEY HDLTechnology "VHDL"',
      'KEY VendorTechnology_Family "PolarFire"',
      'KEY VendorTechnology_Package "FCVG484"',
      'KEY VendorTechnology_Speed "-1"',
      `KEY ProjectLocation "${legacyProjDir}"`,
      'KEY ActiveRoot "top_ent::work"',
      'LIST REVISIONS',
      'VALUE="Impl1",NUM=1',
      'CURREV=1',
      'ENDLIST',
      'LIST FileManager',
      'VALUE "<project>\\smartgen\\clk_gen\\clk_gen.cxf,actgen_cxf"',
      'STATE="utd"',
      'ENDFILE',
      'VALUE "<project>\\smartgen\\clk_gen\\clk_gen.vhd,hdl"',
      'STATE="utd"',
      'PARENT="<project>\\smartgen\\clk_gen\\clk_gen.cxf"',
      'ENDFILE',
      'VALUE "<project>\\component\\work\\bus_core\\bus_core.cxf,sd_cxf"',
      'STATE="utd"',
      'ENDFILE',
      'VALUE "<project>\\stimulus\\tb_top_ent.vhd,tb_hdl"',
      'STATE="utd"',
      'ENDFILE',
      `VALUE "${legacyPrefix}\\shared\\sync_cell.vhdl,hdl"`,
      'STATE="utd"',
      'ENDFILE',
      `VALUE "${legacyPrefix}\\unit_a\\rtl\\top_ent.vhd,hdl"`,
      'STATE="utd"',
      'ENDFILE',
      `VALUE "${legacyPrefix}\\unit_a\\rtl\\io_pins.pdc,pdc"`,
      'STATE="utd"',
      'ENDFILE',
      'ENDLIST',
    ].join('\r\n'),
  });

  const prjxPath = path.join(workspace, 'unit_a/libero/vhdl_ctrl/vhdl_ctrl.prjx');
  const loaded = await loadProject(prjxPath);
  assert.equal(loaded.projectType, 'libero');
  assert.equal(loaded.top, 'top_ent');
  assert.equal(loaded.part, 'PolarFire MPF100T-FCVG484-1');
  assert.equal(loaded.ipReferences.length, 2);

  const generatedStubs = loaded.files.filter(f => f.generated);
  assert.equal(generatedStubs.length, 2);
  for (const stub of generatedStubs) assert.equal(stub.type, 'VHDL IP Stub');

  const busCoreRef = loaded.ipReferences.find(r => r.path.endsWith('bus_core.cxf'));
  assert.equal(busCoreRef.netlistExistence, 'exists');
  assert.ok(busCoreRef.netlistPath.endsWith('bus_core_sim_netlist.vhd'));

  assert.deepEqual(
    loaded.sourceFiles,
    [
      'unit_a/libero/vhdl_ctrl/smartgen/clk_gen/clk_gen.vhd',
      'shared/sync_cell.vhdl',
      'unit_a/rtl/top_ent.vhd',
      'unit_a/libero/vhdl_ctrl/component/work/bus_core/hdl/bus_core.vhd',
    ].map(rel => path.join(workspace, rel))
  );

  const tree = buildProjectTree(loaded);
  assert.equal(tree[0].label, 'Impl1');

  const exported = filelist(loaded, path.dirname(prjxPath));
  assert.match(exported, /Libero PRJX:/);
  assert.deepEqual(activeLines(exported), ['../../../shared/sync_cell.vhdl', '../../rtl/top_ent.vhd']);

  const withSim = await loadProject(prjxPath, { includeSimulation: true });
  assert.ok(withSim.sourceFiles.includes(path.join(workspace, 'unit_a/libero/vhdl_ctrl/stimulus/tb_top_ent.vhd')));

  // Verify PDC case-insensitive VHDL top inference when ActiveRoot is omitted
  const prjxNoActiveRoot = path.join(workspace, 'unit_a/libero/vhdl_ctrl/inferred_ctrl.prjx');
  const rawPrjx = await fs.readFile(prjxPath, 'utf8');
  await fs.writeFile(prjxNoActiveRoot, rawPrjx.replace('KEY ActiveRoot "top_ent::work"\r\n', ''), 'utf8');
  const inferred = await loadProject(prjxNoActiveRoot);
  assert.equal(inferred.top, 'top_ent');
});

test('Filelist .f loads .vhd and .vhdl files alongside Verilog and infers VHDL top entity', async t => {
  const root = await makeFixtureDir(t, 'vhdl-filelist-');
  await writeFiles(root, {
    'rtl dir/pkg_defs.vhd': 'package pkg_defs is constant C_VER : integer := 1; end package;\n',
    'rtl dir/leaf_unit.vhdl': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity leaf_unit is port (a : in std_logic; y : out std_logic); end entity;',
      'architecture rtl of leaf_unit is begin y <= a; end architecture;',
    ].join('\n'),
    'rtl dir/bridge_v.v': 'module bridge_v(input wire d, output wire q); assign q = d; endmodule\n',
    'rtl dir/fl_vhdl_top.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity fl_vhdl_top is port (clk : in std_logic; dout : out std_logic); end entity;',
      'architecture rtl of fl_vhdl_top is',
      '  signal mid : std_logic;',
      'begin',
      '  u_bridge : component bridge_v port map (d => clk, q => mid);',
      '  u_leaf : entity work.LEAF_UNIT port map (a => mid, y => dout);',
      'end architecture;',
    ].join('\n'),
  });

  const flPath = path.join(root, 'sources.f');
  await fs.writeFile(
    flPath,
    [
      '# Mixed HDL filelist',
      '-work work',
      '"rtl dir/pkg_defs.vhd"',
      '"rtl dir/leaf_unit.vhdl"',
      '"rtl dir/bridge_v.v"',
      '"rtl dir/fl_vhdl_top.vhd"',
    ].join('\n'),
    'utf8'
  );

  const loaded = await loadProject(flPath);
  assert.equal(loaded.projectType, 'filelist');
  assert.equal(loaded.top, 'fl_vhdl_top');
  assert.deepEqual(
    loaded.sourceFiles,
    [
      'rtl dir/pkg_defs.vhd',
      'rtl dir/leaf_unit.vhdl',
      'rtl dir/bridge_v.v',
      'rtl dir/fl_vhdl_top.vhd',
    ].map(rel => path.join(root, rel))
  );
  assert.equal(loaded.files.find(f => f.path.endsWith('pkg_defs.vhd')).type, 'VHDL');
  assert.equal(loaded.files.find(f => f.path.endsWith('leaf_unit.vhdl')).type, 'VHDL');

  const exported = filelist(loaded, root);
  assert.deepEqual(activeLines(exported), [
    '"rtl dir/pkg_defs.vhd"',
    '"rtl dir/leaf_unit.vhdl"',
    '"rtl dir/bridge_v.v"',
    '"rtl dir/fl_vhdl_top.vhd"',
  ]);
});

test('pure VHDL Vivado .xpr contains only .vhd/.vhdl sourceFiles including external XCI *_stub.vhd', async t => {
  const root = await makeFixtureDir(t, 'vhdl-pure-xpr-');
  await writeFiles(root, {
    'rtl/datapath.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity datapath is port (clk : in std_logic; dout : out std_logic); end entity;',
      'architecture rtl of datapath is begin dout <= clk; end architecture;',
    ].join('\n'),
    'rtl/pure_top.vhdl': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity pure_top is port (clk : in std_logic; y : out std_logic); end entity;',
      'architecture rtl of pure_top is',
      '  signal c0 : std_logic;',
      'begin',
      '  u_clk : entity work.clk_wiz port map (clk_in1 => clk, clk_out1 => c0);',
      '  u_dp  : entity work.datapath port map (clk => c0, dout => y);',
      'end architecture;',
    ].join('\n'),
    'ext_ip/clk_wiz/clk_wiz.xci': '<spirit:component xmlns:spirit="http://www.spiritconsortium.org/XMLSchema/SPIRIT/1685-2009"/>\n',
    'ext_ip/clk_wiz/clk_wiz_stub.vhd': 'entity clk_wiz is port (clk_in1 : in bit; clk_out1 : out bit); end clk_wiz;\n',
  });

  const xprPath = path.join(root, 'pure_vhdl.xpr');
  await fs.writeFile(
    xprPath,
    `<?xml version="1.0" encoding="UTF-8"?>
<Project><FileSets>
  <FileSet Name="sources_1" Type="DesignSrcs">
    <File Path="$PPRDIR/rtl/datapath.vhd"/>
    <File Path="$PPRDIR/rtl/pure_top.vhdl"/>
    <File Path="$PPRDIR/ext_ip/clk_wiz/clk_wiz.xci"/>
    <Config><Option Name="TopModule" Val="pure_top"/></Config>
  </FileSet>
</FileSets></Project>`,
    'utf8'
  );

  const loaded = await loadProject(xprPath);
  assert.equal(loaded.top, 'pure_top');
  assert.ok(loaded.sourceFiles.length === 3);
  assert.ok(loaded.sourceFiles.every(f => /\.(?:vhd|vhdl)$/i.test(f)));
  assert.equal(loaded.files.find(f => f.generated).type, 'VHDL IP Stub');
  assert.deepEqual(activeLines(filelist(loaded, root)), ['rtl/datapath.vhd', 'rtl/pure_top.vhdl']);
});

test('inferTopFromSources handles Verilog top instantiating VHDL entity case-insensitively and generate blocks', async t => {
  const root = await makeFixtureDir(t, 'vhdl-mixed-vtop-');
  await writeFiles(root, {
    'vhdl_leaf.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity vhdl_leaf is port (clk : in std_logic; q : out std_logic); end entity;',
      'architecture rtl of vhdl_leaf is begin q <= clk; end architecture;',
    ].join('\n'),
    'vhdl_mid.vhd': [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'entity vhdl_mid is port (clk : in std_logic; y : out std_logic); end entity;',
      'architecture rtl of vhdl_mid is',
      '  component vhdl_leaf is port (clk : in std_logic; q : out std_logic); end component;',
      'begin',
      '  g_stage : if true generate',
      '    u_leaf : vhdl_leaf port map (clk => clk, q => y);',
      '  end generate;',
      'end architecture;',
    ].join('\n'),
    'vlog_top.v': [
      'module vlog_top(input wire sys_clk, output wire done_o);',
      '  VHDL_MID u_mid(.clk(sys_clk), .y(done_o));',
      'endmodule',
    ].join('\n'),
  });

  const flPath = path.join(root, 'mixed.f');
  await fs.writeFile(flPath, ['vhdl_leaf.vhd', 'vhdl_mid.vhd', 'vlog_top.v'].join('\n'), 'utf8');
  const loaded = await loadProject(flPath);
  assert.equal(loaded.top, 'vlog_top');
});

test('filelist infers the mixed top through a bound component in a split VHDL architecture', async t => {
  const root = await makeFixtureDir(t);
  await writeFiles(root, {
    'leaf.v': 'module leaf(input d); endmodule',
    'shell.vhd': 'entity shell is port(d : in bit); end;',
    'body.vhdl': [
      'architecture rtl of shell is begin',
      '  g : for i in 0 to 1 generate',
      '    component tap port(d : in bit); end component;',
      '    for all : tap use entity work.leaf;',
      '  begin a : tap port map(d => d); end generate;',
      'end;',
    ].join('\n'),
    'mixed.f': 'leaf.v\nbody.vhdl\nshell.vhd\n',
  });
  const project = await loadProject(path.join(root, 'mixed.f'));
  assert.equal(project.top, 'shell');
  assert.deepEqual(activeLines(filelist(project, root)), ['leaf.v', 'body.vhdl', 'shell.vhd']);
});
