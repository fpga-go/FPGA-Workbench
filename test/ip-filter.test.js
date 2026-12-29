'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  IP_DESCRIPTOR_EXTENSIONS,
  isIpDescriptorFile,
  shouldSkipIpSubdir,
  filterIpArtifacts,
  resolveExternalXprIpStubs,
  shouldSuppressIpDiagnostic,
} = require('../src/ip-filter');

test('IP_DESCRIPTOR_EXTENSIONS recognizes all multi-vendor IP core descriptors', () => {
  for (const file of [
    'ip/clk_pll_0/clk_pll_0.xci',
    'ip/axis_fifo.xcix',
    'legacy/bram_core.xco',
    'quartus_ip/sys_pll.qip',
    'quartus_ip/eth_mac.ip',
    'lattice_ip/ddr3_mc.ipx',
    'lattice_ip/serdes_pcs.sbx',
    'lattice_ip/fifo_dc.lpc',
    'libero_ip/pf_ccc_0.cxf',
    'libero_ip/core_uart.cxz',
    'libero_ip/core_spi.ccz',
    'gowin_ip/gw_rpll/gw_rpll.ipc',
  ]) {
    assert.equal(isIpDescriptorFile(file), true, `Expected ${file} to be recognized as IP descriptor`);
  }
  for (const nonIp of ['rtl/top.v', 'rtl/pkg.sv', 'constr/board.xdc', 'prj/demo.xpr']) {
    assert.equal(isIpDescriptorFile(nonIp), false);
  }
  assert.ok(IP_DESCRIPTOR_EXTENSIONS.has('.xci'));
  assert.ok(IP_DESCRIPTOR_EXTENSIONS.has('.qip'));
  assert.ok(IP_DESCRIPTOR_EXTENSIONS.has('.ipc'));
});

test('shouldSkipIpSubdir prunes *.gen and IP internal directories while preserving BD wrappers and user top-level sim/', () => {
  // Inside *.gen/**/ip/<ip_name>: skip hdl, sim, synth, doc, example_design, simulation, etc.
  for (const sub of [
    'hdl', 'sim', 'synth', 'doc', 'example_design', 'exdes', 'simulation', 'synthesis', 'testbench', 'greybox_tmp', 'ipshared',
  ]) {
    assert.equal(
      shouldSkipIpSubdir(sub, 'C:/workspace/synth_app.gen/sources_1/ip/clk_gen_0'),
      true,
      `Expected ${sub} under *.gen/ip to be skipped`
    );
  }

  // Exception: preserve *.gen/**/bd/<bd_name>/hdl so <bd_name>_wrapper.{v,vhd} is discovered!
  assert.equal(
    shouldSkipIpSubdir('hdl', 'C:/workspace/synth_app.gen/sources_1/bd/soc_system'),
    false,
    'Must preserve *.gen/**/bd/<bd_name>/hdl for BD wrapper'
  );
  // Still skip sim, synth, ipshared under *.gen/**/bd/<bd_name>
  assert.equal(shouldSkipIpSubdir('sim', 'C:/workspace/synth_app.gen/sources_1/bd/soc_system'), true);
  assert.equal(shouldSkipIpSubdir('synth', 'C:/workspace/synth_app.gen/sources_1/bd/soc_system'), true);
  assert.equal(shouldSkipIpSubdir('ipshared', 'C:/workspace/synth_app.gen/sources_1/bd/soc_system'), true);
  // And skip hdl inside individual BD cell IPs *.gen/**/bd/<bd_name>/ip/<cell_ip>/hdl
  assert.equal(shouldSkipIpSubdir('hdl', 'C:/workspace/synth_app.gen/sources_1/bd/soc_system/ip/soc_axi_gpio_0'), true);

  // Inside IP directory under ip/<ip_name> or sibling descriptor
  assert.equal(shouldSkipIpSubdir('sim', { parentDir: 'C:/workspace/ip/fifo_sync_0' }), true);
  assert.equal(shouldSkipIpSubdir('simulation', { parentDir: 'C:/workspace/cores/my_pll', siblingNames: ['my_pll.qip', 'my_pll.v'] }), true);

  // User's own top-level sim/ or rtl/ directory must NEVER be skipped!
  assert.equal(shouldSkipIpSubdir('sim', 'C:/workspace'), false);
  assert.equal(shouldSkipIpSubdir('testbench', 'C:/workspace'), false);
  assert.equal(shouldSkipIpSubdir('rtl', 'C:/workspace/synth_app.gen/sources_1/ip/clk_gen_0'), false);
});

test('filterIpArtifacts deduplicates 900+-style Vivado/Quartus/Gowin IP bloat down to at most 1 clean stub per IP', () => {
  const ipDescriptorFiles = [
    'C:/repo/ip/clk_mmcm_0/clk_mmcm_0.xci',
    'C:/repo/ip/axis_fifo_0/axis_fifo_0.xci',
    'C:/repo/ip/unbuilt_mac_0/unbuilt_mac_0.xci', // XCI in git, no stub generated yet
    'C:/repo/ip/q_pll/q_pll.qip',
    'C:/repo/ip/gw_pll/gw_pll.ipc',
  ];

  const hdlFiles = [
    // Genuine user RTL (including a module whose name starts with an IP prefix + _ctrl, and an ordinary *_stub.v in rtl/)
    'C:/repo/rtl/system_top.sv',
    'C:/repo/rtl/clk_mmcm_0_ctrl.v',
    'C:/repo/rtl/ordinary_bus_stub.v',

    // Block design top wrapper inside *.gen/**/bd/<bd>/hdl (no user copy -> must be preserved!)
    'C:/repo/demo.gen/sources_1/bd/sys_bd/hdl/sys_bd_wrapper.v',
    // Random internal BD cell files inside *.gen -> must be excluded
    'C:/repo/demo.gen/sources_1/bd/sys_bd/sim/sys_bd.v',
    'C:/repo/demo.gen/sources_1/bd/sys_bd/ip/sys_bd_xbar_0/sim/sys_bd_xbar_0.v',

    // Vivado clk_mmcm_0 deliverables: _stub.v, _stub.vhd, _sim_netlist.v, _sim_netlist.vhd, _clk_wiz.v, _rfs.v
    'C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/clk_mmcm_0_stub.v',
    'C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/clk_mmcm_0_stub.vhd',
    'C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/clk_mmcm_0_sim_netlist.v',
    'C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/clk_mmcm_0_sim_netlist.vhd',
    'C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/clk_mmcm_0.v',
    'C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/clk_mmcm_0_clocks.v',
    'C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/hdl/clk_wiz_v6_0_rfs.v',

    // Vivado axis_fifo_0 deliverables (both .gen stub and local ip/ stub -> .gen _stub.v wins, only 1 kept!)
    'C:/repo/demo.gen/sources_1/ip/axis_fifo_0/axis_fifo_0_stub.v',
    'C:/repo/ip/axis_fifo_0/axis_fifo_0_stub.v',
    'C:/repo/ip/axis_fifo_0/axis_fifo_0_funcsim.v',
    'C:/repo/ip/axis_fifo_0/axis_fifo_0_example_design.v',
    'C:/repo/ip/axis_fifo_0/axis_fifo_0_support.v',

    // Quartus q_pll deliverables: _bb.v (preferred blackbox), full behavioral q_pll.v, bare template q_pll_inst.v, netlist q_pll_syn.v, internal q_pll_0002.v
    'C:/repo/ip/q_pll/q_pll_bb.v',
    'C:/repo/ip/q_pll/q_pll.v',
    'C:/repo/ip/q_pll/q_pll_inst.v',
    'C:/repo/ip/q_pll/q_pll_syn.v',
    'C:/repo/ip/q_pll/q_pll/q_pll_0002.v',

    // Gowin gw_pll deliverables: gw_pll.v (valid wrapper next to .ipc) + gw_pll_tmp.v (bare template fragment -> must exclude!)
    'C:/repo/ip/gw_pll/gw_pll.v',
    'C:/repo/ip/gw_pll/gw_pll_tmp.v',
  ];

  const res = filterIpArtifacts({ hdlFiles, ipDescriptorFiles });

  // 1. User RTL keeps exact 3 user files + 1 BD wrapper
  assert.deepEqual(res.userHdlFiles, [
    'C:/repo/rtl/system_top.sv',
    'C:/repo/rtl/clk_mmcm_0_ctrl.v',
    'C:/repo/rtl/ordinary_bus_stub.v',
    'C:/repo/demo.gen/sources_1/bd/sys_bd/hdl/sys_bd_wrapper.v',
  ]);

  // 2. Exactly 1 clean stub/declaration selected per built IP (4 built IPs -> 4 stub files)
  assert.equal(res.ipStubFiles.length, 4);
  for (const stub of res.ipStubFiles) {
    assert.equal(stub.isIpStub, true);
    assert.ok(stub.ipName);
  }
  const byIp = new Map(res.ipStubFiles.map(s => [s.ipName, s.path]));
  assert.equal(byIp.get('clk_mmcm_0'), 'C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/clk_mmcm_0_stub.v');
  assert.equal(byIp.get('axis_fifo_0'), 'C:/repo/demo.gen/sources_1/ip/axis_fifo_0/axis_fifo_0_stub.v');
  assert.equal(byIp.get('q_pll'), 'C:/repo/ip/q_pll/q_pll_bb.v');
  assert.equal(byIp.get('gw_pll'), 'C:/repo/ip/gw_pll/gw_pll.v');

  // 3. All 5 IP names (including unbuilt_mac_0) are recorded in ipNames
  for (const name of ['clk_mmcm_0', 'axis_fifo_0', 'unbuilt_mac_0', 'q_pll', 'gw_pll']) {
    assert.equal(res.ipNames.has(name), true, `Missing ${name} in ipNames`);
  }

  // 4. Excluded list contains _tmp.v, _inst.v, _syn.v, _sim_netlist.v, _rfs.v, duplicate _stub.vhd, etc.
  assert.ok(res.excludedIpFiles.includes('C:/repo/ip/gw_pll/gw_pll_tmp.v'));
  assert.ok(res.excludedIpFiles.includes('C:/repo/ip/q_pll/q_pll_inst.v'));
  assert.ok(res.excludedIpFiles.includes('C:/repo/ip/q_pll/q_pll_syn.v'));
  assert.ok(res.excludedIpFiles.includes('C:/repo/ip/q_pll/q_pll.v'));
  assert.ok(res.excludedIpFiles.includes('C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/clk_mmcm_0_stub.vhd'));
  assert.ok(res.excludedIpFiles.includes('C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/hdl/clk_wiz_v6_0_rfs.v'));
});

test('filterIpArtifacts discovers IP cores from *.gen/*_stub.v even when .xci descriptors were outside scan scope, and honors entryFile', () => {
  const hdlFiles = [
    'C:/repo/rtl/top_core.v',
    'C:/repo/app.gen/sources_1/ip/pcie_phy_0/pcie_phy_0_stub.v',
    'C:/repo/app.gen/sources_1/ip/pcie_phy_0/pcie_phy_0_sim_netlist.v',
  ];
  const res = filterIpArtifacts({ hdlFiles });
  assert.deepEqual(res.userHdlFiles, ['C:/repo/rtl/top_core.v']);
  assert.deepEqual(res.ipStubPaths, ['C:/repo/app.gen/sources_1/ip/pcie_phy_0/pcie_phy_0_stub.v']);
  assert.ok(res.ipNames.has('pcie_phy_0'));

  // When user explicitly opens a netlist as single-file entryFile, entryFile is preserved
  const entryRes = filterIpArtifacts({
    hdlFiles,
    entryFile: 'C:/repo/app.gen/sources_1/ip/pcie_phy_0/pcie_phy_0_sim_netlist.v',
  });
  assert.ok(entryRes.userHdlFiles.includes('C:/repo/app.gen/sources_1/ip/pcie_phy_0/pcie_phy_0_sim_netlist.v'));
});

test('resolveExternalXprIpStubs finds stubs across standard .srcs/.gen and split prj/*.xpr + ../ip/*.xci + ../<stem>.gen layouts', () => {
  // Split enterprise layout: prj/radar_top.xpr + ip/jesd_core/jesd_core.xci + radar_top.gen/sources_1/ip/jesd_core/jesd_core_stub.v
  const candidates = resolveExternalXprIpStubs(
    'C:\\work\\project_a\\ip\\jesd_core\\jesd_core.xci',
    'C:\\work\\project_a\\prj\\radar_top.xpr',
    'sources_custom'
  );

  // 1. Same-dir prj/radar_top.gen comes before parent, parent radar_top.gen comes before xciDir
  const parentCustomStub = 'C:\\work\\project_a\\radar_top.gen\\sources_custom\\ip\\jesd_core\\jesd_core_stub.v';
  const parentDefaultStub = 'C:\\work\\project_a\\radar_top.gen\\sources_1\\ip\\jesd_core\\jesd_core_stub.v';
  const siblingStub = 'C:\\work\\project_a\\ip\\jesd_core\\jesd_core_stub.v';

  assert.ok(candidates.includes(parentCustomStub));
  assert.ok(candidates.includes(parentDefaultStub));
  assert.ok(candidates.includes(siblingStub));
  assert.ok(candidates.indexOf(parentCustomStub) < candidates.indexOf(parentDefaultStub));
  assert.ok(candidates.indexOf(parentDefaultStub) < candidates.indexOf(siblingStub));

  // Standard .srcs layout puts exact .gen relative path FIRST
  const std = resolveExternalXprIpStubs(
    'C:\\work\\demo\\demo.srcs\\sources_1\\ip\\fifo_0\\fifo_0.xci',
    'C:\\work\\demo\\demo.xpr',
    'sources_1'
  );
  assert.equal(std[0], 'C:\\work\\demo\\demo.gen\\sources_1\\ip\\fifo_0\\fifo_0_stub.v');
  assert.equal(std[1], 'C:\\work\\demo\\demo.gen\\sources_1\\ip\\fifo_0\\fifo_0_stub.vhd');
});

test('shouldSuppressIpDiagnostic suppresses background IP stub noise and unbuilt-IP unknown-module errors while keeping real user errors', () => {
  const ipNames = new Set(['clk_mmcm_0', 'unbuilt_eth_pcs']);
  const generatedFiles = ['C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/clk_mmcm_0_stub.v'];
  const activeRtl = 'C:/repo/rtl/top_app.sv';

  // 1. Undriven output port warning inside background *_stub.v -> SUPPRESSED
  assert.equal(
    shouldSuppressIpDiagnostic({
      filePath: 'C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/clk_mmcm_0_stub.v',
      message: "output port 'clk_out1' has no driver",
      ipNames,
      generatedFiles,
      activeFilePath: activeRtl,
    }),
    true
  );

  // 2. If user explicitly opens clk_mmcm_0_stub.v as activeFilePath -> NOT suppressed by Rule 1
  assert.equal(
    shouldSuppressIpDiagnostic({
      filePath: 'C:/repo/demo.gen/sources_1/ip/clk_mmcm_0/clk_mmcm_0_stub.v',
      message: "output port 'clk_out1' has no driver",
      ipNames,
      generatedFiles,
      activeFilePath: 'c:\\repo\\demo.gen\\sources_1\\ip\\clk_mmcm_0\\clk_mmcm_0_stub.v',
    }),
    false
  );

  // 3. Unknown module error in user's active RTL for an IP whose .xci exists in ipNames -> SUPPRESSED
  for (const msg of [
    "unknown module 'unbuilt_eth_pcs'",
    "Unknown module type: unbuilt_eth_pcs",
    "[VRFC 10-2063] Module <unbuilt_eth_pcs> not found while processing module <top_app>",
    "design unit 'work.unbuilt_eth_pcs' not found",
  ]) {
    assert.equal(
      shouldSuppressIpDiagnostic({
        filePath: activeRtl,
        message: msg,
        ipNames,
        generatedFiles,
        activeFilePath: activeRtl,
      }),
      true,
      `Expected IP blackbox message to be suppressed: ${msg}`
    );
  }

  // 4. Genuine typo on an unknown user sub-module NOT in ipNames -> MUST NOT suppress!
  assert.equal(
    shouldSuppressIpDiagnostic({
      filePath: activeRtl,
      message: "unknown module 'my_typo_submodule'",
      ipNames,
      generatedFiles,
      activeFilePath: activeRtl,
    }),
    false
  );

  // 5. Genuine signal error in user's active RTL -> MUST NOT suppress!
  assert.equal(
    shouldSuppressIpDiagnostic({
      filePath: activeRtl,
      message: "use of undeclared identifier 'bad_wire'",
      ipNames,
      generatedFiles,
      activeFilePath: activeRtl,
    }),
    false
  );
});
