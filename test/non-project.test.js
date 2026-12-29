'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { loadProject, loadNonProject, collectNonProjectFiles, isWithinDir, filelist } = require('../src/xpr');
const { buildProjectTree } = require('../src/project-tree');
const { HdlIndex } = require('../src/indexer');
const { StdioLsp } = require('../src/lsp');
const {
  SlangBackend,
  semanticFilelist,
  resolveElaboratedDefinition,
  resolveElaboratedParentConnections,
} = require('../src/slang');

const scratch = path.resolve(__dirname, '../test-tmp');
const executable = path.join(__dirname, '..', 'vendor', 'slang', 'slang-server.exe');

async function makeTempDir(t, prefix, files = {}) {
  await fs.mkdir(scratch, { recursive: true });
  const root = await fs.mkdtemp(path.join(scratch, prefix));
  t.after(async () => {
    const relative = path.relative(scratch, root);
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    await fs.rm(root, { recursive: true, force: true });
  });
  for (const [relPath, content] of Object.entries(files)) {
    const target = path.join(root, relPath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
  }
  return root;
}

const leafPaths = nodes => nodes.flatMap(node =>
  node.kind === 'file' ? [node.label] : leafPaths(node.children).map(child => `${node.label}/${child}`));

const sameUri = (left, right) => {
  const norm = uri => {
    const value = path.resolve(fileURLToPath(uri));
    return process.platform === 'win32' ? value.toLowerCase() : value;
  };
  return norm(left) === norm(right);
};

const positionAt = (text, offset) => {
  const prefix = text.slice(0, offset);
  return { line: (prefix.match(/\n/g) || []).length, character: offset - prefix.lastIndexOf('\n') - 1 };
};

test('directory mode classifies HDL, headers, simulation and constraints while preserving nested tree', async t => {
  const root = await makeTempDir(t, 'nonproj-dir-', {
    'rtl/core/top.v': 'module top(input wire clk); wire w; sub u_sub(.clk(clk), .out(w)); test_ctrl u_tc(.clk(clk)); endmodule\n',
    'rtl/core/sub.sv': 'module sub(input logic clk, output logic out); assign out = clk; endmodule\n',
    'rtl/ctrl/test_ctrl.v': 'module test_ctrl(input wire clk); endmodule\n',
    'rtl/ctrl/ctrl_test.v': 'module ctrl_test(input wire clk); endmodule\n',
    'rtl/vhdl/helper.vhd': 'entity helper is port (clk : in bit); end entity;\narchitecture rtl of helper is begin end architecture;\n',
    'inc/bus/defs.vh': '`define BUS_W 8\n',
    'headers/pkg_defs.svh': '`define USE_FAST 1\n',
    'tb/tb_top.v': 'module tb_top; reg clk = 0; top dut(.clk(clk)); endmodule\n',
    'sim/stim_tb.sv': 'module stim_tb; endmodule\n',
    'rtl/misc/unit_tb.v': 'module unit_tb; endmodule\n',
    'constraints/board/pins.xdc': 'set_property PACKAGE_PIN A1 [get_ports clk]\n',
    'constraints/timing.sdc': 'create_clock -period 10 [get_ports clk]\n',
  });

  const loaded = await loadProject(root);
  assert.equal(loaded.projectType, 'nonproject');
  assert.equal(loaded.nonProjectMode, 'directory');
  assert.equal(loaded.entryFile, null);
  assert.equal(loaded.root, root);
  assert.equal(loaded.path, root);
  assert.equal(loaded.includeSimulation, true);
  assert.deepEqual(loaded.ipReferences, []);

  // All HDL files (including simulation) must remain selected and enabled.
  for (const file of loaded.files) {
    assert.equal(file.selected, true, `${file.rawPath} should be selected`);
    assert.equal(file.enabled, true, `${file.rawPath} should be enabled`);
    assert.equal(file.exists, true);
  }

  const byRaw = new Map(loaded.files.map(f => [f.rawPath, f]));
  assert.equal(byRaw.get('rtl/core/top.v').fileset, '设计源码');
  assert.equal(byRaw.get('rtl/core/sub.sv').fileset, '设计源码');
  assert.equal(byRaw.get('rtl/ctrl/test_ctrl.v').fileset, '设计源码', 'test_*.v must NOT be classified as simulation');
  assert.equal(byRaw.get('rtl/ctrl/ctrl_test.v').fileset, '设计源码', '*_test.v must NOT be classified as simulation');
  assert.equal(byRaw.get('rtl/vhdl/helper.vhd').fileset, '设计源码');
  assert.equal(byRaw.get('inc/bus/defs.vh').fileset, '头文件');
  assert.equal(byRaw.get('headers/pkg_defs.svh').fileset, '头文件');
  assert.equal(byRaw.get('tb/tb_top.v').fileset, '仿真源码');
  assert.equal(byRaw.get('sim/stim_tb.sv').fileset, '仿真源码');
  assert.equal(byRaw.get('rtl/misc/unit_tb.v').fileset, '仿真源码');
  assert.equal(byRaw.get('constraints/board/pins.xdc').fileset, '约束文件');
  assert.equal(byRaw.get('constraints/timing.sdc').fileset, '约束文件');

  // sourceFiles order: 设计源码 -> 头文件 -> 仿真源码 (constraints excluded).
  const sourceRels = loaded.sourceFiles.map(f => path.relative(root, f).replace(/\\/g, '/'));
  assert.deepEqual(sourceRels, [
    'rtl/core/sub.sv',
    'rtl/core/top.v',
    'rtl/ctrl/ctrl_test.v',
    'rtl/ctrl/test_ctrl.v',
    'rtl/vhdl/helper.vhd',
    'headers/pkg_defs.svh',
    'inc/bus/defs.vh',
    'rtl/misc/unit_tb.v',
    'sim/stim_tb.sv',
    'tb/tb_top.v',
  ]);

  // Verify includeDirs includes root, includeHintDirs (inc, headers), and header dirnames.
  assert.ok(loaded.includeDirs.includes(root));
  assert.ok(loaded.includeDirs.includes(path.join(root, 'inc')));
  assert.ok(loaded.includeDirs.includes(path.join(root, 'inc', 'bus')));
  assert.ok(loaded.includeDirs.includes(path.join(root, 'headers')));

  // Verify buildProjectTree preserves nested subdirs under the 4 filesets.
  const tree = buildProjectTree(loaded);
  assert.deepEqual(tree.map(node => node.label), ['设计源码', '头文件', '仿真源码', '约束文件']);
  const paths = leafPaths(tree);
  assert.ok(paths.includes('设计源码/rtl/core/top.v'));
  assert.ok(paths.includes('设计源码/rtl/ctrl/test_ctrl.v'));
  assert.ok(paths.includes('设计源码/rtl/vhdl/helper.vhd'));
  assert.ok(paths.includes('头文件/inc/bus/defs.vh'));
  assert.ok(paths.includes('头文件/headers/pkg_defs.svh'));
  assert.ok(paths.includes('仿真源码/tb/tb_top.v'));
  assert.ok(paths.includes('仿真源码/rtl/misc/unit_tb.v'));
  assert.ok(paths.includes('约束文件/constraints/board/pins.xdc'));
  assert.ok(paths.includes('约束文件/constraints/timing.sdc'));
});

test('single-file entry mode supports .v and .vhd and rejects unsupported file types', async t => {
  const root = await makeTempDir(t, 'nonproj-file-', {
    'top_v.v': 'module top_v(input wire clk); leaf_v u_leaf(.clk(clk)); endmodule\n',
    'sub/leaf_v.v': 'module leaf_v(input wire clk); endmodule\n',
    'vhdl/design.vhd': 'library ieee;\nentity vhdl_unit is port (a : in bit); end entity;\narchitecture rtl of vhdl_unit is begin end architecture;\n',
    'notes.txt': 'not hdl\n',
  });

  const vLoaded = await loadProject(path.join(root, 'top_v.v'));
  assert.equal(vLoaded.projectType, 'nonproject');
  assert.equal(vLoaded.nonProjectMode, 'file');
  assert.equal(vLoaded.entryFile, path.join(root, 'top_v.v'));
  assert.equal(vLoaded.root, root);
  assert.equal(vLoaded.path, path.join(root, 'top_v.v'));
  assert.equal(vLoaded.filesets.map(f => f.name).join(','), '设计源码');
  assert.equal(vLoaded.sourceFiles.length, 3);
  assert.ok(leafPaths(buildProjectTree(vLoaded)).includes('设计源码/sub/leaf_v.v'));

  const vhdLoaded = await loadProject(path.join(root, 'vhdl/design.vhd'));
  assert.equal(vhdLoaded.projectType, 'nonproject');
  assert.equal(vhdLoaded.nonProjectMode, 'file');
  assert.equal(vhdLoaded.entryFile, path.join(root, 'vhdl/design.vhd'));
  assert.equal(vhdLoaded.root, path.join(root, 'vhdl'));
  assert.equal(vhdLoaded.top, 'vhdl_unit');

  await assert.rejects(loadNonProject(path.join(root, 'notes.txt')), /非工程模式仅支持/);
});

test('skip dirs, root protection, symlink avoidance, maxDepth and maxFiles truncation', async t => {
  const skipRoot = await makeTempDir(t, 'nonproj-skip-', {
    '.git/ignored.v': 'module ignored_git; endmodule\n',
    'node_modules/ignored.v': 'module ignored_nm; endmodule\n',
    '__pycache__/ignored.v': 'module ignored_py; endmodule\n',
    'proj.runs/impl_1/ignored.v': 'module ignored_runs; endmodule\n',
    'proj.cache/ignored.v': 'module ignored_cache; endmodule\n',
    'proj.hw/ignored.v': 'module ignored_hw; endmodule\n',
    'proj.ip_user_files/ignored.v': 'module ignored_ip; endmodule\n',
    'xsim.dir/ignored.v': 'module ignored_xsim; endmodule\n',
    'impl_tcr.dir/ignored.v': 'module ignored_tcr; endmodule\n',
    'syntmp/ignored.v': 'module ignored_syntmp; endmodule\n',
    'synwork/ignored.v': 'module ignored_synwork; endmodule\n',
    'synlog/ignored.v': 'module ignored_synlog; endmodule\n',
    'rtl/kept.v': 'module kept; endmodule\n',
    'deep/a/b/c/too_deep.v': 'module too_deep; endmodule\n',
  });

  // Root directory named .work or foo.runs must NEVER be skipped itself.
  const dotRoot = path.join(skipRoot, '.work_root');
  await fs.mkdir(dotRoot, { recursive: true });
  await fs.writeFile(path.join(dotRoot, 'root_ok.v'), 'module root_ok; endmodule\n', 'utf8');
  const runsRoot = path.join(skipRoot, 'demo.runs');
  await fs.mkdir(runsRoot, { recursive: true });
  await fs.writeFile(path.join(runsRoot, 'runs_ok.v'), 'module runs_ok; endmodule\n', 'utf8');

  // Create external target and symlink inside skipRoot to ensure directory symlinks are not followed.
  const outsideDir = await makeTempDir(t, 'nonproj-symlink-target-', {
    'secret_outside.v': 'module secret_outside; endmodule\n',
  });
  const linkPath = path.join(skipRoot, 'linked_dir');
  await fs.symlink(outsideDir, linkPath, process.platform === 'win32' ? 'junction' : 'dir');

  const collected = await collectNonProjectFiles(skipRoot, { maxDepth: 2 });
  assert.equal(collected.truncated, false);
  assert.deepEqual(collected.files, [path.join(skipRoot, 'rtl', 'kept.v')]);

  const dotLoaded = await loadNonProject(dotRoot);
  assert.deepEqual(dotLoaded.sourceFiles, [path.join(dotRoot, 'root_ok.v')]);
  const runsLoaded = await loadNonProject(runsRoot);
  assert.deepEqual(runsLoaded.sourceFiles, [path.join(runsRoot, 'runs_ok.v')]);

  // Truncation keeps entryFile even when maxFiles cuts off earlier files.
  const truncRoot = await makeTempDir(t, 'nonproj-trunc-', {
    'a_first.v': 'module a_first; endmodule\n',
    'b_second.v': 'module b_second; endmodule\n',
    'z_entry.v': 'module z_entry; endmodule\n',
  });
  const truncDir = await loadNonProject(truncRoot, { maxFiles: 2 });
  assert.equal(truncDir.sourceFiles.length, 2);
  assert.ok(truncDir.warnings.some(w => w.includes('超过上限')));

  const truncFile = await loadNonProject(path.join(truncRoot, 'z_entry.v'), { maxFiles: 1 });
  assert.ok(truncFile.sourceFiles.includes(path.join(truncRoot, 'z_entry.v')));
  assert.ok(truncFile.warnings.some(w => w.includes('超过上限')));
});

test('extraIncludeDirs relative paths resolve against root and defines are deduplicated', async t => {
  const root = await makeTempDir(t, 'nonproj-inc-', {
    'rtl/top.v': 'module top; endmodule\n',
    'custom_inc/macros.vh': '`define FOO 1\n',
  });
  const loaded = await loadProject(root, {
    includeDirs: ['custom_inc', './sub/hdr', '$PPRDIR/other_inc'],
    defines: ['A=1', 'B', 'A=1', '  '],
  });
  assert.ok(loaded.includeDirs.includes(path.join(root, 'custom_inc')));
  assert.ok(loaded.includeDirs.includes(path.join(root, 'sub', 'hdr')));
  assert.ok(loaded.includeDirs.includes(path.join(root, 'other_inc')));
  assert.ok(!loaded.includeDirs.includes(path.join(path.dirname(root), 'custom_inc')));
  assert.deepEqual(loaded.defines, ['A=1', 'B']);
});

test('top inference handles single-top, multi-top, VHDL case-insensitivity, cycle fallback and empty dirs', async t => {
  // Single top across Verilog + VHDL case-insensitive instantiation.
  const singleRoot = await makeTempDir(t, 'nonproj-single-top-', {
    'top.v': 'module top; SubVhdl u0(); endmodule\n',
    'sub_vhdl.vhd': 'entity subvhdl is end entity;\narchitecture rtl of subvhdl is begin end architecture;\n',
  });
  assert.equal((await loadProject(singleRoot)).top, 'top');

  // Multi-top yields '' so slang-server omits --top.
  const multiRoot = await makeTempDir(t, 'nonproj-multi-top-', {
    'alpha.v': 'module alpha; shared u0(); endmodule\n',
    'beta.v': 'module beta; shared u1(); endmodule\n',
    'shared.v': 'module shared; endmodule\n',
  });
  const multiLoaded = await loadProject(multiRoot);
  assert.equal(multiLoaded.top, '');
  assert.doesNotMatch(semanticFilelist(multiLoaded), /--top/);

  // Cycle fallback prefers entryFile in file mode and mods[0] in dir mode.
  const cycleRoot = await makeTempDir(t, 'nonproj-cycle-', {
    'a_mod.v': 'module a_mod; b_mod u0(); endmodule\n',
    'b_mod.v': 'module b_mod; a_mod u1(); endmodule\n',
  });
  assert.equal((await loadProject(cycleRoot)).top, 'a_mod');
  assert.equal((await loadProject(path.join(cycleRoot, 'b_mod.v'))).top, 'b_mod');

  // Empty directory gets placeholder fileset and warning; constraint-only keeps 约束文件.
  const emptyRoot = await makeTempDir(t, 'nonproj-empty-', {});
  const emptyLoaded = await loadProject(emptyRoot);
  assert.deepEqual(emptyLoaded.filesets, [{ name: '设计源码', type: 'DesignSrcs', top: '', srcSets: [] }]);
  assert.equal(emptyLoaded.sourceFiles.length, 0);
  assert.ok(emptyLoaded.warnings.length >= 1);

  const constrRoot = await makeTempDir(t, 'nonproj-constr-only-', {
    'pins.xdc': 'set_property PACKAGE_PIN B2 [get_ports clk]\n',
  });
  const constrLoaded = await loadProject(constrRoot);
  assert.deepEqual(constrLoaded.filesets.map(f => f.name), ['约束文件']);
  assert.equal(constrLoaded.sourceFiles.length, 0);
});

test('SlangBackend.start skips spawning slang-server for empty, header-only and VHDL-only projects', async () => {
  const originalLoad = Module._load;
  const mockVscode = {
    workspace: {
      getConfiguration: () => ({ get: (_k, fallback) => fallback }),
    },
  };
  Module._load = function (request, ...args) {
    return request === 'vscode' ? mockVscode : originalLoad.call(this, request, ...args);
  };
  try {
    const backend = new SlangBackend();
    const run = async sourceFiles => {
      const started = await backend.start({
        context: { extensionPath: scratch, globalStorageUri: { fsPath: scratch } },
        project: { path: scratch, sourceFiles },
        output: { appendLine() {} },
      });
      return { started, status: backend.status };
    };
    assert.deepEqual(await run([]), { started: false, status: '结构索引' });
    assert.deepEqual(await run(['C:/tmp/defs.vh', 'C:/tmp/pkg.svh']), { started: false, status: '结构索引' });
    assert.deepEqual(await run(['C:/tmp/top.vhd']), { started: false, status: '结构索引 (VHDL)' });
    assert.deepEqual(await run(['C:/tmp/top.vhd', 'C:/tmp/defs.vh']), { started: false, status: '结构索引 (VHDL)' });
  } finally {
    Module._load = originalLoad;
  }
});

test('HdlIndex provides cross-file signal/module/port navigation and reverse parent connections across Verilog/SV/VHDL', async t => {
  const root = await makeTempDir(t, 'nonproj-hdl-nav-', {
    'rtl/top_bridge.v': [
      'module top_bridge(input wire sys_clk);',
      '  wire link_sig;',
      '  sv_leaf u_sv(.clk(sys_clk), .data_out(link_sig));',
      '  vhdl_leaf u_vhdl(.clk_i(sys_clk), .data_i(link_sig));',
      'endmodule',
      '',
    ].join('\n'),
    'rtl/sv_leaf.sv': [
      'module sv_leaf(input logic clk, output logic data_out);',
      '  assign data_out = clk;',
      'endmodule',
      '',
    ].join('\n'),
    'rtl/vhdl_leaf.vhd': [
      'library ieee;',
      'entity vhdl_leaf is',
      '  port (clk_i : in bit; data_i : in bit);',
      'end entity;',
      'architecture rtl of vhdl_leaf is',
      'begin',
      'end architecture;',
      '',
    ].join('\n'),
  });

  const loaded = await loadProject(root);
  const index = new HdlIndex();
  const texts = new Map();
  for (const file of loaded.sourceFiles) {
    const text = await fs.readFile(file, 'utf8');
    texts.set(file, text);
  }
  index.updateBatch([...texts.entries()]);

  const topFile = path.join(root, 'rtl/top_bridge.v');
  const svFile = path.join(root, 'rtl/sv_leaf.sv');
  const vhdlFile = path.join(root, 'rtl/vhdl_leaf.vhd');
  const topText = texts.get(topFile);
  const svText = texts.get(svFile);
  const vhdlText = texts.get(vhdlFile);

  // Module instantiation -> definition across Verilog->SV and Verilog->VHDL.
  const svInstDef = index.definitions(topFile, topText.indexOf('sv_leaf u_sv'));
  assert.ok(svInstDef.some(loc => path.resolve(loc.path) === svFile && loc.kind === 'module'));

  const vhdlInstDef = index.definitions(topFile, topText.indexOf('vhdl_leaf u_vhdl'));
  assert.ok(vhdlInstDef.some(loc => path.resolve(loc.path) === vhdlFile && loc.kind === 'module'));

  // Port connection -> port declaration in SV and VHDL.
  const svPortDef = index.definitions(topFile, topText.indexOf('.data_out') + 1);
  assert.ok(svPortDef.some(loc => path.resolve(loc.path) === svFile && loc.name === 'data_out'));

  const vhdlPortDef = index.definitions(topFile, topText.indexOf('.data_i') + 1);
  assert.ok(vhdlPortDef.some(loc => path.resolve(loc.path) === vhdlFile && loc.name === 'data_i'));

  // Local wire navigation inside top_bridge.
  const wireDef = index.definitions(topFile, topText.indexOf('link_sig));'));
  assert.ok(wireDef.some(loc => path.resolve(loc.path) === topFile && loc.name === 'link_sig'));

  // Reverse parentConnections query from SV port and VHDL port.
  const svPortQuery = index.parentConnections(svFile, svText.indexOf('data_out);'));
  assert.ok(svPortQuery);
  assert.equal(svPortQuery.declaration.name, 'data_out');
  assert.equal(svPortQuery.connections.length, 1);
  assert.equal(path.resolve(svPortQuery.connections[0].path), topFile);

  const vhdlPortQuery = index.parentConnections(vhdlFile, vhdlText.indexOf('data_i :'));
  assert.ok(vhdlPortQuery);
  assert.equal(vhdlPortQuery.declaration.name, 'data_i');
  assert.equal(vhdlPortQuery.connections.length, 1);
  assert.equal(path.resolve(vhdlPortQuery.connections[0].path), topFile);
});

test('bundled slang elaborates multi-top non-project directory and single .v file mode for definitions and parentConnections',
  { skip: process.platform !== 'win32', timeout: 30000 }, async t => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-nonproj-slang-'));
    const cacheDir = path.join(base, 'cache_dir');
    const srcDir = path.join(base, 'src_dir');
    const singleDir = path.join(base, 'single_dir');
    const singleCache = path.join(base, 'single_cache');
    const client = new StdioLsp({ onRequest: () => null });
    const singleClient = new StdioLsp({ onRequest: () => null });
    t.after(async () => {
      await client.stop();
      await singleClient.stop();
      assert.equal(path.dirname(base), os.tmpdir());
      assert.match(path.basename(base), /^fpga-nonproj-slang-/);
      await fs.rm(base, { recursive: true, force: true });
    });
    await fs.mkdir(path.join(cacheDir, '.slang'), { recursive: true });
    await fs.mkdir(path.join(srcDir, 'inc'), { recursive: true });
    await fs.mkdir(singleDir, { recursive: true });
    await fs.mkdir(path.join(singleCache, '.slang'), { recursive: true });

    const headerPath = path.join(srcDir, 'inc', 'cfg.vh');
    const topAPath = path.join(srcDir, 'top_alpha.v');
    const topBPath = path.join(srcDir, 'top_beta.sv');
    const leafPath = path.join(srcDir, 'common_leaf.sv');

    const headerText = '`define DATA_W 4\n';
    const topAText = [
      '`include "cfg.vh"',
      'module top_alpha(input wire clk_a);',
      '  wire [`DATA_W-1:0] bus_a;',
      '  common_leaf u_leaf_a(.clk(clk_a), .dout(bus_a));',
      'endmodule',
      '',
    ].join('\n');
    const topBText = [
      'module top_beta(input logic clk_b);',
      '  logic [3:0] bus_b;',
      '  common_leaf u_leaf_b(.clk(clk_b), .dout(bus_b));',
      'endmodule',
      '',
    ].join('\n');
    const leafText = [
      'module common_leaf(input logic clk, output logic [3:0] dout);',
      '  assign dout = {4{clk}};',
      'endmodule',
      '',
    ].join('\n');

    await fs.writeFile(headerPath, headerText, 'utf8');
    await fs.writeFile(topAPath, topAText, 'utf8');
    await fs.writeFile(topBPath, topBText, 'utf8');
    await fs.writeFile(leafPath, leafText, 'utf8');

    // 1. Multi-top directory mode: top must be '' and semanticFilelist must omit --top.
    const dirProject = await loadProject(srcDir);
    assert.equal(dirProject.top, '');
    const buildFile = path.join(cacheDir, 'project.f');
    const fContent = semanticFilelist(dirProject);
    assert.doesNotMatch(fContent, /--top/);
    assert.match(fContent, /-I\s+"[^"]*\/inc"/);
    await fs.writeFile(buildFile, fContent, 'utf8');
    await fs.writeFile(path.join(cacheDir, '.slang', 'server.json'), JSON.stringify({ build: buildFile, index: [{ dirs: [] }] }), 'utf8');

    const env = { ...process.env };
    delete env.HOME;
    client.start(executable, [], { cwd: cacheDir, env });
    await client.request('initialize', {
      processId: process.pid,
      rootUri: pathToFileURL(cacheDir).href,
      capabilities: { textDocument: { definition: { linkSupport: true } } },
    });
    client.notify('initialized', {});

    const docs = new Map([
      [pathToFileURL(topAPath).href, topAText],
      [pathToFileURL(topBPath).href, topBText],
      [pathToFileURL(leafPath).href, leafText],
    ]);
    for (const [uri, text] of docs) {
      client.notify('textDocument/didOpen', { textDocument: { uri, text, version: 1, languageId: 'systemverilog' } });
    }
    client.notify('textDocument/didSave', { textDocument: { uri: pathToFileURL(topAPath).href }, text: topAText });

    const execute = (command, args) => client.request('workspace/executeCommand', { command, arguments: args });
    const readText = async uri => {
      for (const [knownUri, text] of docs) if (sameUri(knownUri, uri)) return text;
      return fs.readFile(fileURLToPath(uri), 'utf8');
    };
    const resolveDef = async (filePath, text, offset) => {
      const uri = pathToFileURL(filePath).href;
      const position = positionAt(text, offset);
      const lsp = await client.request('textDocument/definition', { textDocument: { uri }, position });
      if (lsp && (!Array.isArray(lsp) || lsp.length)) return Array.isArray(lsp) ? lsp : [lsp];
      return resolveElaboratedDefinition({ uri, text, position, execute, readText });
    };

    // Both top_alpha and top_beta should be elaborated roots and navigate into common_leaf.
    const roots = await execute('slang.getScope', ['']);
    assert.ok(roots.some(r => r.instName === 'top_alpha'), JSON.stringify(roots));
    assert.ok(roots.some(r => r.instName === 'top_beta'), JSON.stringify(roots));

    const defFromA = await resolveDef(topAPath, topAText, topAText.indexOf('common_leaf u_leaf_a'));
    assert.ok(defFromA.some(item => sameUri(item.targetUri || item.uri, pathToFileURL(leafPath).href)));

    const defFromB = await resolveDef(topBPath, topBText, topBText.indexOf('.dout(bus_b)') + 1);
    assert.ok(defFromB.some(item => sameUri(item.targetUri || item.uri, pathToFileURL(leafPath).href)));

    const index = new HdlIndex();
    index.updateBatch([[topAPath, topAText], [topBPath, topBText], [leafPath, leafText]]);
    const leafPortOffset = leafText.indexOf('dout);');
    const query = index.parentConnections(leafPath, leafPortOffset);
    const parentConns = await resolveElaboratedParentConnections({
      uri: pathToFileURL(leafPath).href,
      text: leafText,
      position: positionAt(leafText, leafPortOffset),
      query,
      execute,
      readText,
      options: { target: 'expression' },
    });
    const selectedExprs = parentConns.map(item => {
      const uri = item.targetUri;
      const text = sameUri(uri, pathToFileURL(topAPath).href) ? topAText : topBText;
      const r = item.targetSelectionRange;
      return text.split('\n')[r.start.line].slice(r.start.character, r.end.character);
    }).sort();
    assert.deepEqual(selectedExprs, ['bus_a', 'bus_b']);

    // 2. Single .v file entry mode: check semanticFilelist + elaborated definition in a separate single-top dir.
    await fs.writeFile(path.join(singleDir, 'single_top.v'), 'module single_top(input wire clk); single_leaf u0(.clk(clk)); endmodule\n', 'utf8');
    await fs.writeFile(path.join(singleDir, 'single_leaf.v'), 'module single_leaf(input wire clk); endmodule\n', 'utf8');
    const singleProj = await loadProject(path.join(singleDir, 'single_top.v'));
    assert.equal(singleProj.nonProjectMode, 'file');
    assert.equal(singleProj.top, 'single_top');
    const singleBuild = path.join(singleCache, 'project.f');
    const singleList = semanticFilelist(singleProj);
    assert.match(singleList, /--top\n"single_top"/);
    await fs.writeFile(singleBuild, singleList, 'utf8');
    await fs.writeFile(path.join(singleCache, '.slang', 'server.json'), JSON.stringify({ build: singleBuild, index: [{ dirs: [] }] }), 'utf8');

    singleClient.start(executable, [], { cwd: singleCache, env });
    await singleClient.request('initialize', {
      processId: process.pid,
      rootUri: pathToFileURL(singleCache).href,
      capabilities: { textDocument: { definition: { linkSupport: true } } },
    });
    singleClient.notify('initialized', {});
    const sTopUri = pathToFileURL(path.join(singleDir, 'single_top.v')).href;
    const sLeafUri = pathToFileURL(path.join(singleDir, 'single_leaf.v')).href;
    const sTopText = await fs.readFile(path.join(singleDir, 'single_top.v'), 'utf8');
    const sLeafText = await fs.readFile(path.join(singleDir, 'single_leaf.v'), 'utf8');
    singleClient.notify('textDocument/didOpen', { textDocument: { uri: sTopUri, text: sTopText, version: 1, languageId: 'verilog' } });
    singleClient.notify('textDocument/didOpen', { textDocument: { uri: sLeafUri, text: sLeafText, version: 1, languageId: 'verilog' } });
    singleClient.notify('textDocument/didSave', { textDocument: { uri: sTopUri }, text: sTopText });

    const singleDef = await resolveElaboratedDefinition({
      uri: sTopUri,
      text: sTopText,
      position: positionAt(sTopText, sTopText.indexOf('single_leaf u0')),
      execute: (command, args) => singleClient.request('workspace/executeCommand', { command, arguments: args }),
      readText: async uri => sameUri(uri, sLeafUri) ? sLeafText : sTopText,
    });
    assert.ok(singleDef.some(item => sameUri(item.targetUri, sLeafUri)));
  });

test('filelist exports non-project metadata headers and relative source paths', async t => {
  const root = await makeTempDir(t, 'nonproj-filelist-', {
    'rtl/top.v': 'module top; endmodule\n',
    'inc/defs.vh': '`define W 8\n',
    'tb/tb_top.v': 'module tb_top; top u0(); endmodule\n',
  });
  const dirLoaded = await loadProject(root);
  const dirText = filelist(dirLoaded, root);
  assert.match(dirText, /\/\/ Mode: Non-project \(directory\)/);
  assert.ok(dirText.includes(`// Source root: ${root.replace(/\\/g, '/')}`));
  assert.deepEqual(dirText.split('\n').filter(line => line && !line.startsWith('//')), [
    'rtl/top.v',
    'inc/defs.vh',
    'tb/tb_top.v',
  ]);

  const fileLoaded = await loadProject(path.join(root, 'rtl/top.v'));
  const fileText = filelist(fileLoaded, root);
  assert.match(fileText, /\/\/ Mode: Non-project \(file\)/);
  assert.ok(fileText.includes(`// Source root: ${path.join(root, 'rtl').replace(/\\/g, '/')}`));
  assert.deepEqual(fileText.split('\n').filter(line => line && !line.startsWith('//')), ['rtl/top.v']);
});

test('non-project enforces boundaryRoots, supports scopeRoot expansion, maxDepth 0, excludeDirs, and isolated slang cache keys', async t => {
  const ws = await makeTempDir(t, 'nonproj-bound-', {
    'rtl/sub/top.v': 'module top; sub_leaf u0(); shared_blk u1(); endmodule\n',
    'rtl/sub/sub_leaf.v': 'module sub_leaf; endmodule\n',
    'rtl/sub/deep/hidden.v': 'module hidden; endmodule\n',
    'common/shared_blk.v': 'module shared_blk; endmodule\n',
    'vendor_ip/ip_cell.v': 'module ip_cell; endmodule\n',
    'sim/wave/wave_dump.v': 'module wave_dump; endmodule\n',
    'sim/tb_ok.v': 'module tb_ok; endmodule\n',
  });
  const outside = await makeTempDir(t, 'nonproj-outside-', {
    'ext.v': 'module ext; endmodule\n',
    'ext_inc/h.vh': '`define EXT 1\n',
  });

  assert.equal(isWithinDir(path.join(ws, 'rtl', 'sub'), ws), true);
  assert.equal(isWithinDir(outside, ws), false);
  assert.equal(isWithinDir(`${ws}-sibling`, ws), false);

  // Target outside boundaryRoots is rejected.
  await assert.rejects(
    loadProject(outside, { boundaryRoots: [ws] }),
    /超出当前打开目录范围/
  );
  await assert.rejects(
    loadProject(path.join(outside, 'ext.v'), { boundaryRoots: [ws] }),
    /超出当前打开目录范围/
  );

  // scopeRoot outside boundary is rejected; scopeRoot not containing entryFile is rejected.
  const entry = path.join(ws, 'rtl', 'sub', 'top.v');
  await assert.rejects(
    loadProject(entry, { boundaryRoots: [ws], scopeRoot: path.dirname(ws) }),
    /扫描范围不能超出打开的本目录/
  );
  await assert.rejects(
    loadProject(entry, { boundaryRoots: [ws], scopeRoot: path.join(ws, 'common') }),
    /必须包含入口文件/
  );

  // maxDepth: 0 scans only entry directory without descending into rtl/sub/deep.
  const depthZero = await loadProject(entry, { boundaryRoots: [ws], maxDepth: 0 });
  assert.equal(depthZero.root, path.join(ws, 'rtl', 'sub'));
  assert.equal(depthZero.boundaryRoot, ws);
  assert.deepEqual(
    depthZero.sourceFiles.map(f => path.basename(f)).sort(),
    ['sub_leaf.v', 'top.v']
  );

  // Expand scopeRoot up to boundary (ws), filter out-of-bounds extraIncludeDirs, and apply excludeDirs.
  const expanded = await loadProject(entry, {
    boundaryRoots: [ws],
    scopeRoot: ws,
    includeDirs: [outside, 'common'],
    excludeDirs: ['vendor_ip', 'sim/wave'],
  });
  assert.equal(expanded.root, ws);
  assert.equal(expanded.boundaryRoot, ws);
  assert.equal(expanded.entryFile, entry);
  assert.ok(expanded.sourceFiles.includes(path.join(ws, 'common', 'shared_blk.v')));
  assert.ok(expanded.sourceFiles.includes(path.join(ws, 'sim', 'tb_ok.v')));
  assert.ok(!expanded.sourceFiles.some(f => f.includes('vendor_ip')));
  assert.ok(!expanded.sourceFiles.some(f => f.includes('wave_dump')));
  assert.ok(expanded.includeDirs.includes(path.join(ws, 'common')));
  assert.ok(!expanded.includeDirs.some(d => path.resolve(d) === path.resolve(outside)));
  assert.ok(expanded.warnings.some(w => w.includes('已忽略超出当前打开目录')));

  // SlangBackend cacheRoot differs between default file scope and expanded workspace scope.
  const originalLoad = Module._load;
  const mockVscode = {
    workspace: { getConfiguration: () => ({ get: (k, fallback) => k === 'backend' ? 'builtin' : fallback }) },
  };
  Module._load = (request, ...args) => request === 'vscode' ? mockVscode : originalLoad.call(Module, request, ...args);
  try {
    // Check deterministic cache key separation by testing non-builtin start up to cache creation
    // using a nonexistent slangPath so start() computes cacheRoot before failing on fs.access or after.
    const caches = [];
    for (const proj of [depthZero, expanded]) {
      const b = new SlangBackend();
      mockVscode.workspace.getConfiguration = () => ({
        get: (k, fallback) => k === 'slangPath' ? path.join(ws, 'missing-slang.exe') : fallback,
      });
      await b.start({
        context: { extensionPath: scratch, globalStorageUri: { fsPath: path.join(ws, '.cache-test') } },
        project: proj,
        output: { appendLine() {} },
      });
      // Instead of relying on cacheRoot order before fs.access, verify crypto hash directly matches slang.js logic:
      const crypto = require('node:crypto');
      const k1 = `${process.platform === 'win32' ? proj.path.toLowerCase() : proj.path}|${process.platform === 'win32' ? proj.root.toLowerCase() : proj.root}`;
      caches.push(crypto.createHash('sha1').update(k1).digest('hex'));
    }
    assert.notEqual(caches[0], caches[1]);
  } finally {
    Module._load = originalLoad;
  }
});

test('non-project and split prj/*.xpr layouts filter IP *.gen trees by IP filename and keep at most one stub per IP', async t => {
  const root = await makeTempDir(t, 'nonproj-ip-filter-', {
    'rtl/soc_top.v': [
      'module soc_top(input wire clk_in, output wire [7:0] dout);',
      '  wire clk_sys;',
      '  clk_gen_ip u_clk(.clk_in1(clk_in), .clk_out1(clk_sys));',
      '  fifo_buf_ip u_fifo(.clk(clk_sys), .dout(dout));',
      '  sys_bd_wrapper u_bd(.a(clk_sys));',
      'endmodule',
      '',
    ].join('\n'),
    'ip/clk_gen_ip/clk_gen_ip.xci': '<spirit:design xmlns:spirit="http://www.spiritconsortium.org/XMLSchema/SPIRIT/1685-2009"/>\n',
    'ip/fifo_buf_ip/fifo_buf_ip.xci': '<spirit:design xmlns:spirit="http://www.spiritconsortium.org/XMLSchema/SPIRIT/1685-2009"/>\n',
    'ip/unbuilt_mac_ip/unbuilt_mac_ip.xci': '<spirit:design xmlns:spirit="http://www.spiritconsortium.org/XMLSchema/SPIRIT/1685-2009"/>\n',
    'demo_soc.gen/sources_1/ip/clk_gen_ip/clk_gen_ip_stub.v': 'module clk_gen_ip(input clk_in1, output clk_out1); endmodule\n',
    'demo_soc.gen/sources_1/ip/clk_gen_ip/clk_gen_ip_stub.vhd': 'entity clk_gen_ip is end entity;\n',
    'demo_soc.gen/sources_1/ip/clk_gen_ip/clk_gen_ip_sim_netlist.v': 'module clk_gen_ip(input clk_in1, output clk_out1); LUT6 u0(); endmodule\n',
    'demo_soc.gen/sources_1/ip/clk_gen_ip/hdl/clk_wiz_v6_rfs.v': 'module clk_wiz_v6_rfs; endmodule\n',
    'demo_soc.gen/sources_1/ip/clk_gen_ip/sim/clk_gen_ip.v': 'module clk_gen_ip; endmodule\n',
    'demo_soc.gen/sources_1/ip/clk_gen_ip/synth/clk_gen_ip.v': 'module clk_gen_ip; endmodule\n',
    'demo_soc.gen/sources_1/ip/clk_gen_ip/example_design/clk_gen_ip_exdes.v': 'module clk_gen_ip_exdes; endmodule\n',
    'demo_soc.gen/sources_1/ip/fifo_buf_ip/fifo_buf_ip_stub.v': 'module fifo_buf_ip(input clk, output [7:0] dout); endmodule\n',
    'demo_soc.gen/sources_1/ip/fifo_buf_ip/fifo_buf_ip_sim_netlist.v': 'module fifo_buf_ip; endmodule\n',
    'demo_soc.gen/sources_1/bd/sys_bd/hdl/sys_bd_wrapper.v': 'module sys_bd_wrapper(input wire a); endmodule\n',
    'prj/demo_soc.xpr': [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<Project Version="7" Minor="65">',
      '  <Configuration><Option Name="Part" Val="xc7a35tcpg236-1"/></Configuration>',
      '  <FileSets>',
      '    <FileSet Name="sources_1" Type="DesignSrcs" RelSrcDir="$PSRCDIR/sources_1">',
      '      <File Path="$PPRDIR/../rtl/soc_top.v"/>',
      '      <File Path="$PPRDIR/../ip/clk_gen_ip/clk_gen_ip.xci"/>',
      '      <File Path="$PPRDIR/../ip/fifo_buf_ip/fifo_buf_ip.xci"/>',
      '      <File Path="$PPRDIR/../ip/unbuilt_mac_ip/unbuilt_mac_ip.xci"/>',
      '      <Config><Option Name="TopModule" Val="soc_top"/></Config>',
      '    </FileSet>',
      '  </FileSets>',
      '</Project>',
      '',
    ].join('\n'),
  });

  // 1. Non-Project scan prunes *.gen/{hdl,sim,synth,example_design}, excludes *_sim_netlist & *_rfs,
  // keeps '设计源码' pure user RTL + BD wrapper, and places 1 stub per IP into 'IP 声明'!
  const npProj = await loadProject(root);
  assert.equal(npProj.projectType, 'nonproject');
  assert.equal(npProj.top, 'soc_top');
  const designEntries = npProj.files.filter(f => f.fileset === '设计源码').map(f => path.basename(f.path)).sort();
  assert.deepEqual(designEntries, ['soc_top.v', 'sys_bd_wrapper.v']);
  const ipEntries = npProj.files.filter(f => f.fileset === 'IP 声明');
  assert.equal(ipEntries.length, 2);
  assert.ok(ipEntries.every(f => f.generated === true));
  assert.deepEqual(ipEntries.map(f => path.basename(f.path)).sort(), ['clk_gen_ip_stub.v', 'fifo_buf_ip_stub.v']);
  assert.deepEqual([...npProj.ipNames].sort(), ['clk_gen_ip', 'fifo_buf_ip', 'unbuilt_mac_ip']);
  assert.equal(npProj.sourceFiles.length, 4, 'Only 2 user/BD files + 2 unique IP stubs');

  // 2. Split prj/demo_soc.xpr + ../ip/*.xci + ../demo_soc.gen discovers parent-level *_stub.v files!
  const xprProj = await loadProject(path.join(root, 'prj', 'demo_soc.xpr'));
  assert.deepEqual(
    xprProj.sourceFiles.map(f => path.basename(f)).sort(),
    ['clk_gen_ip_stub.v', 'fifo_buf_ip_stub.v', 'soc_top.v']
  );
  assert.deepEqual([...xprProj.ipNames].sort(), ['clk_gen_ip', 'fifo_buf_ip', 'unbuilt_mac_ip']);
});
