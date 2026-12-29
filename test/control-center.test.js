'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
  discoverWorkspaceProjects,
  ControlCenterView,
} = require('../src/control-center');

function createControlHarness(t, initial = {}) {
  const state = {
    project: initial.project || undefined,
    top: initial.top || undefined,
    discovered: initial.discovered || [],
    lintSnapshot: initial.lintSnapshot || { enabled: false, status: '已关闭' },
    config: { ...(initial.config || {}) },
    changes: 0,
    viewsDisposed: 0,
    eventsDisposed: 0,
    configSubsDisposed: 0,
    executedCommands: [],
    quickPicks: [],
    nextQuickPick: initial.nextQuickPick,
    treeViewId: '',
    treeViewOptions: null,
  };
  const configListeners = [];

  const vscode = {
    EventEmitter: class {
      constructor() { this.event = () => ({ dispose() {} }); }
      fire() { state.changes++; }
      dispose() { state.eventsDisposed++; }
    },
    TreeItem: class {
      constructor(label, collapsibleState) {
        this.label = label;
        this.collapsibleState = collapsibleState;
      }
    },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    ThemeIcon: class {
      constructor(id, color) {
        this.id = id;
        this.color = color;
      }
    },
    workspace: {
      getConfiguration(section) {
        return {
          get(key, fallback) {
            if (section !== 'fpgaWorkbench') return fallback;
            return Object.hasOwn(state.config, key) ? state.config[key] : fallback;
          },
        };
      },
      onDidChangeConfiguration(fn) {
        configListeners.push(fn);
        return { dispose() { state.configSubsDisposed++; } };
      },
    },
    window: {
      createTreeView(id, options) {
        state.treeViewId = id;
        state.treeViewOptions = options;
        return { dispose() { state.viewsDisposed++; } };
      },
      async showQuickPick(items, options) {
        state.quickPicks.push({ items, options });
        if (typeof state.nextQuickPick === 'function') {
          return state.nextQuickPick(items, options);
        }
        return state.nextQuickPick;
      },
    },
    commands: {
      async executeCommand(command, ...args) {
        state.executedCommands.push({ command, args });
      },
    },
  };

  const view = new ControlCenterView(vscode, {
    getProject: () => state.project,
    getTop: () => state.top || state.project?.top,
    getDiscoveredProjects: () => state.discovered,
    getLintSnapshot: () => state.lintSnapshot,
  });

  t.after(() => view.dispose());

  return {
    state,
    vscode,
    view,
    fireConfigChange(key = 'fpgaWorkbench.cursor.enabled') {
      for (const fn of configListeners) {
        fn({ affectsConfiguration: prefix => key.startsWith(prefix) });
      }
    },
  };
}

test('discoverWorkspaceProjects scans depth 0..2, skips build/git dirs, and ranks primary projects ahead of .lpf', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-discover-'));
  t.after(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  // Depth 0 standalone .lpf
  await fs.writeFile(path.join(root, 'board_pins.lpf'), '');
  // Depth 1 Quartus & Gowin projects
  await fs.mkdir(path.join(root, 'quartus_prj'), { recursive: true });
  await fs.writeFile(path.join(root, 'quartus_prj', 'motor_ctrl.qpf'), '');
  await fs.mkdir(path.join(root, 'gowin_prj'), { recursive: true });
  await fs.writeFile(path.join(root, 'gowin_prj', 'hdmi_tx.gprj'), '');
  // Depth 2 Vivado project
  await fs.mkdir(path.join(root, 'hw', 'vivado'), { recursive: true });
  await fs.writeFile(path.join(root, 'hw', 'vivado', 'soc_top.xpr'), '');
  // Depth 3 project (should be ignored when maxDepth defaults to 2)
  await fs.mkdir(path.join(root, 'a', 'b', 'c'), { recursive: true });
  await fs.writeFile(path.join(root, 'a', 'b', 'c', 'too_deep.xpr'), '');
  // Skipped directories (.Xil, impl_1, synth_1, node_modules, .git, dist, output)
  for (const skipped of ['node_modules', '.git', 'dist', 'output', '.Xil', 'impl_1', 'synth_1']) {
    await fs.mkdir(path.join(root, skipped), { recursive: true });
    await fs.writeFile(path.join(root, skipped, 'ignored.xpr'), '');
  }

  const results = await discoverWorkspaceProjects([root]);
  assert.deepEqual(
    results.map(item => ({ name: item.name, ext: item.ext, toolLabel: item.toolLabel })),
    [
      { name: 'motor_ctrl', ext: '.qpf', toolLabel: 'Quartus' },
      { name: 'hdmi_tx', ext: '.gprj', toolLabel: 'Gowin' },
      { name: 'soc_top', ext: '.xpr', toolLabel: 'Vivado' },
      { name: 'board_pins', ext: '.lpf', toolLabel: 'Diamond LPF' },
    ]
  );
  for (const item of results) {
    assert.deepEqual(Object.keys(item), ['path', 'name', 'ext', 'toolLabel']);
  }

  // Verify .ldf and .prjx discovery and maxEntries cap
  await fs.writeFile(path.join(root, 'diamond_top.ldf'), '');
  await fs.writeFile(path.join(root, 'libero_soc.prjx'), '');
  const fullResults = await discoverWorkspaceProjects([{ uri: { fsPath: root } }]);
  assert.equal(fullResults[0].name, 'diamond_top');
  assert.equal(fullResults[0].toolLabel, 'Diamond');
  assert.equal(fullResults[1].name, 'libero_soc');
  assert.equal(fullResults[1].toolLabel, 'Libero');
  assert.equal(fullResults.at(-1).ext, '.lpf');

  const capped = await discoverWorkspaceProjects(root, { maxEntries: 3 });
  assert.equal(capped.length <= 3, true);
});

test('ControlCenterView registers fpgaWorkbench.controls with 4 expanded beginner groups and live toggles', t => {
  const h = createControlHarness(t);
  assert.equal(h.state.treeViewId, 'fpgaWorkbench.controls');
  assert.equal(h.state.treeViewOptions.treeDataProvider, h.view);
  assert.equal(h.state.treeViewOptions.showCollapseAll, false);

  const groups = h.view.getChildren();
  assert.deepEqual(groups.map(g => g.label), [
    '工程与编码状态',
    '灵活写代码工具箱',
    '阅读与 gVim 视觉开关',
    '语法体检与新手入门',
  ]);
  for (const group of groups) {
    assert.equal(group.collapsibleState, h.vscode.TreeItemCollapsibleState.Expanded);
    assert.equal(h.view.getTreeItem(group), group);
  }

  // Group 1 unloaded without candidate
  const g1Initial = h.view.getChildren(groups[0]);
  assert.deepEqual(g1Initial.map(i => i.label), [
    '选择或打开 FPGA 工程',
    '非工程模式：打开源码目录',
    '推荐编码：UTF-8',
  ]);
  assert.equal(g1Initial[0].command.command, 'fpgaWorkbench.selectProject');

  // Group 1 unloaded WITH discovered candidate
  h.state.discovered = [{ path: 'C:/fpga/uart.xpr', name: 'uart', ext: '.xpr', toolLabel: 'Vivado' }];
  const g1Discovered = h.view.getChildren(h.view.getChildren()[0]);
  assert.equal(g1Discovered[0].label, '发现工程：uart（点击一键加载）');
  assert.equal(g1Discovered[0].command.command, 'fpgaWorkbench.selectProject');
  assert.deepEqual(g1Discovered[0].command.arguments, ['C:/fpga/uart.xpr']);

  // Group 1 loaded legacy Vivado project (2023.2 -> GB2312)
  h.state.project = {
    name: 'uart',
    path: 'C:/fpga/uart.xpr',
    projectType: 'vivado',
    vivadoVersion: '2023.2',
    top: 'uart_top',
    part: 'xc7a35t',
    sourceFiles: ['C:/fpga/uart_top.v', 'C:/fpga/uart_rx.v'],
  };
  const g1Loaded = h.view.getChildren(h.view.getChildren()[0]);
  assert.deepEqual(g1Loaded.map(i => i.label), [
    'uart (Vivado)',
    '刷新工程索引',
    '非工程模式：打开源码目录',
    '顶层模块：uart_top',
    '推荐编码：GB2312',
  ]);
  assert.equal(g1Loaded[0].contextValue, 'fpgaWorkbench.ccProject');
  assert.equal(g1Loaded[0].command.command, 'fpgaWorkbench.switchProject');
  assert.equal(g1Loaded[1].id, 'cc:project:refresh');
  assert.equal(g1Loaded[1].iconPath.id, 'refresh');
  assert.equal(g1Loaded[1].command.command, 'fpgaWorkbench.refresh');
  assert.equal(g1Loaded[1].description, '2 个源文件 · 手动同步文件与诊断');
  assert.equal(g1Loaded[3].command.command, 'fpgaWorkbench.selectTop');
  assert.equal(g1Loaded[4].command.command, 'fpgaWorkbench.encodingAdvice');
  assert.match(g1Loaded[4].description, /2024\.2 以前/);

  // Group 1 non-project mode switches action to setNonProjectScope
  h.state.project = { name: 'rtl_src', projectType: 'nonproject', top: 'alu_top' };
  const g1NonProject = h.view.getChildren(h.view.getChildren()[0]);
  assert.equal(g1NonProject[1].id, 'cc:project:refresh');
  assert.equal(g1NonProject[1].description, '0 个源文件 · 手动同步文件与诊断');
  assert.equal(g1NonProject[2].label, '非工程模式：调整扫描范围');
  assert.equal(g1NonProject[2].command.command, 'fpgaWorkbench.setNonProjectScope');

  // Group 2 editing toolbox commands
  const g2 = h.view.getChildren(h.view.getChildren()[1]);
  assert.deepEqual(g2.map(i => i.command.command), [
    'fpgaWorkbench.createModule',
    'fpgaWorkbench.generateTestbench',
    'fpgaWorkbench.alignCode',
    'fpgaWorkbench.declareInstanceWires',
    'fpgaWorkbench.jumpToMatchingBlock',
    'fpgaWorkbench.insertInstantiation',
  ]);

  // Group 3 default visual switches match 0.3.1/0.4.0 defaults
  const g3Default = h.view.getChildren(h.view.getChildren()[2]);
  assert.equal(g3Default[0].label, 'gVim 方块十字光标');
  assert.equal(g3Default[0].description, '已开启');
  assert.equal(g3Default[0].iconPath.id, 'check');
  assert.equal(g3Default[1].description, 'inherit / block');
  assert.equal(g3Default[2].description, '已关闭');
  assert.equal(g3Default[2].iconPath.id, 'circle-large-outline');
  assert.equal(g3Default[3].description, '已关闭');
  assert.equal(g3Default[4].description, '已关闭');
  assert.equal(g3Default[5].description, '已关闭');
  assert.equal(g3Default[6].description, '已关闭');

  // Flip visual & lint settings and verify auto-refresh updates icons and descriptions
  Object.assign(h.state.config, {
    'cursor.enabled': false,
    'cursor.cursorStyle': 'outline',
    'cursor.style': 'crosshair',
    'cursor.colorColumns': [16, 32, 80],
    'cursor.statusBar': true,
    'hover.enabled': true,
    'constraints.portCodeLens': true,
    'minimap.commentHeaders': true,
    'diagnostics.slang': 'errors',
  });
  h.state.lintSnapshot = { enabled: true, status: 'xvlog 就绪' };
  const prevChanges = h.state.changes;
  h.fireConfigChange('fpgaWorkbench.cursor.colorColumns');
  assert.equal(h.state.changes, prevChanges + 1);

  const freshGroups = h.view.getChildren();
  const g3Updated = h.view.getChildren(freshGroups[2]);
  assert.equal(g3Updated[0].description, '已关闭');
  assert.equal(g3Updated[0].iconPath.id, 'circle-large-outline');
  assert.equal(g3Updated[1].description, 'outline / crosshair');
  assert.equal(g3Updated[2].description, '已开启 (16, 32, 80)');
  assert.equal(g3Updated[2].iconPath.id, 'check');
  assert.equal(g3Updated[3].description, '已开启');
  assert.equal(g3Updated[4].description, '已开启');
  assert.equal(g3Updated[5].description, '已开启');
  assert.equal(g3Updated[6].description, '已开启');

  const g4Updated = h.view.getChildren(freshGroups[3]);
  assert.equal(g4Updated[0].description, '已开启 (仅错误)');
  assert.equal(g4Updated[0].iconPath.id, 'check');
  assert.equal(g4Updated[0].command.command, 'fpgaWorkbench.configureSlangDiagnostics');
  assert.equal(g4Updated[1].description, '已开启 (xvlog 就绪)');
  assert.equal(g4Updated[1].iconPath.id, 'check');
  assert.equal(g4Updated[1].command.command, 'fpgaWorkbench.configureLint');
  assert.equal(g4Updated[2].command.command, 'fpgaWorkbench.openWalkthrough');
});

test('ControlCenterView openQuickMenu exposes projectInfo and executes selected command with arguments', async t => {
  const h = createControlHarness(t, {
    discovered: [{ path: 'C:/work/led.gprj', name: 'led', ext: '.gprj', toolLabel: 'Gowin' }],
  });

  // Pick discovered project item -> executes selectProject with candidate path
  h.state.nextQuickPick = items => items.find(item => item.command === 'fpgaWorkbench.selectProject' && item.arguments);
  const pickedCandidate = await h.view.openQuickMenu();
  assert.ok(pickedCandidate);
  assert.deepEqual(h.state.executedCommands[0], {
    command: 'fpgaWorkbench.selectProject',
    args: ['C:/work/led.gprj'],
  });

  // Verify refresh and projectInfo are included and executable from status bar quick menu
  const unloadedQuickItems = h.view.buildQuickMenuItems();
  const unloadedRefresh = unloadedQuickItems.find(item => item.command === 'fpgaWorkbench.refresh');
  assert.ok(unloadedRefresh);
  assert.equal(unloadedRefresh.label, '$(refresh) 刷新工程索引');
  assert.equal(unloadedRefresh.description, '重新扫描工作区工程或当前文件诊断');

  h.state.project = { name: 'led', projectType: 'gowin', sourceFiles: ['C:/work/led.v'] };
  const loadedQuickItems = h.view.buildQuickMenuItems();
  assert.equal(loadedQuickItems[0].command, 'fpgaWorkbench.switchProject');
  assert.deepEqual(loadedQuickItems[1], {
    label: '$(refresh) 刷新工程索引',
    description: '1 个源文件 · 重新扫描文件与诊断',
    command: 'fpgaWorkbench.refresh',
  });
  h.state.nextQuickPick = items => items.find(item => item.command === 'fpgaWorkbench.refresh');
  const pickedRefresh = await h.view.openQuickMenu();
  assert.ok(pickedRefresh);
  assert.deepEqual(h.state.executedCommands[1], {
    command: 'fpgaWorkbench.refresh',
    args: [],
  });

  h.state.nextQuickPick = items => items.find(item => item.command === 'fpgaWorkbench.projectInfo');
  const pickedInfo = await h.view.openQuickMenu();
  assert.ok(pickedInfo);
  assert.match(pickedInfo.label, /查看工程路径与索引详情/);
  assert.deepEqual(h.state.executedCommands[2], {
    command: 'fpgaWorkbench.projectInfo',
    args: [],
  });

  // Generation invalidation & dispose cleanup
  const staleGroup = h.view.getChildren()[0];
  h.view.refresh();
  assert.deepEqual(h.view.getChildren(staleGroup), []);

  h.view.dispose();
  h.view.dispose();
  assert.equal(h.state.viewsDisposed, 1);
  assert.equal(h.state.eventsDisposed, 1);
  assert.equal(h.state.configSubsDisposed, 1);
  assert.deepEqual(h.view.getChildren(), []);
});
