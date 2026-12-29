'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { recommendedEncodingForProject } = require('./encoding-guard');

const PROJECT_EXT_INFO = Object.freeze({
  '.xpr': Object.freeze({ toolLabel: 'Vivado', tier: 0, order: 0 }),
  '.qpf': Object.freeze({ toolLabel: 'Quartus', tier: 0, order: 1 }),
  '.gprj': Object.freeze({ toolLabel: 'Gowin', tier: 0, order: 2 }),
  '.ldf': Object.freeze({ toolLabel: 'Diamond', tier: 0, order: 3 }),
  '.prjx': Object.freeze({ toolLabel: 'Libero', tier: 0, order: 4 }),
  '.lpf': Object.freeze({ toolLabel: 'Diamond LPF', tier: 1, order: 5 }),
});

const SKIP_DIR_RE = /^(?:node_modules|\.git|dist|output|\.xil|impl_.*|synth_.*)$/i;

const canonicalPath = filePath =>
  process.platform === 'win32' ? path.resolve(filePath).toLowerCase() : path.resolve(filePath);

function normalizeRootPaths(workspacePaths) {
  if (!workspacePaths) return [];
  const rawList = Array.isArray(workspacePaths) ? workspacePaths : [workspacePaths];
  const roots = [];
  const seen = new Set();
  for (const item of rawList) {
    const fsPath = typeof item === 'string' ? item : item?.uri?.fsPath || item?.fsPath;
    if (typeof fsPath !== 'string' || !fsPath.trim()) continue;
    const resolved = path.resolve(fsPath);
    const key = canonicalPath(resolved);
    if (!seen.has(key)) {
      seen.add(key);
      roots.push(resolved);
    }
  }
  return roots;
}

function projectToolLabel(project) {
  if (!project) return 'FPGA';
  switch (project.projectType) {
    case 'nonproject':
      return '非工程模式';
    case 'quartus':
      return 'Quartus';
    case 'gowin':
      return 'Gowin';
    case 'lattice':
      return 'Diamond';
    case 'libero':
      return 'Libero';
    case 'vivado':
    default:
      return 'Vivado';
  }
}

async function discoverWorkspaceProjects(workspacePaths, options = {}) {
  const roots = normalizeRootPaths(workspacePaths);
  if (!roots.length) return [];

  const maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth >= 0 ? options.maxDepth : 2;
  const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries >= 1 ? options.maxEntries : 400;
  const readdir = options.readdir || ((dir, opts) => fs.readdir(dir, opts));

  const queue = roots.map(dir => ({ dir, depth: 0 }));
  const visitedDirs = new Set(roots.map(canonicalPath));
  const seenFiles = new Set();
  const discovered = [];
  let inspectedEntries = 0;

  // Breadth-first scan ensures shallower project files are always found before deeper subfolders consume maxEntries.
  while (queue.length > 0 && inspectedEntries < maxEntries) {
    const { dir, depth } = queue.shift();
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    if (!Array.isArray(entries)) continue;
    entries.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

    for (const entry of entries) {
      if (inspectedEntries >= maxEntries) break;
      const entryName = typeof entry === 'string' ? entry : entry?.name;
      if (!entryName || entryName === '.' || entryName === '..') continue;
      inspectedEntries++;

      const fullPath = path.join(dir, entryName);
      const isDir = typeof entry?.isDirectory === 'function' ? entry.isDirectory() : false;
      const isFile = typeof entry?.isFile === 'function' ? entry.isFile() : !isDir;

      if (isDir) {
        if (depth < maxDepth && !SKIP_DIR_RE.test(entryName)) {
          const dirKey = canonicalPath(fullPath);
          if (!visitedDirs.has(dirKey)) {
            visitedDirs.add(dirKey);
            queue.push({ dir: fullPath, depth: depth + 1 });
          }
        }
        continue;
      }

      if (!isFile) continue;
      const ext = path.extname(entryName).toLowerCase();
      const info = PROJECT_EXT_INFO[ext];
      if (!info) continue;

      const fileKey = canonicalPath(fullPath);
      if (seenFiles.has(fileKey)) continue;
      seenFiles.add(fileKey);

      discovered.push({
        path: fullPath,
        name: path.basename(entryName, path.extname(entryName)),
        ext,
        toolLabel: info.toolLabel,
        _tier: info.tier,
        _depth: depth,
        _order: info.order,
      });
    }
  }

  discovered.sort((a, b) =>
    a._tier - b._tier ||
    a._depth - b._depth ||
    a._order - b._order ||
    a.name.localeCompare(b.name) ||
    a.path.localeCompare(b.path)
  );

  return discovered.map(({ path: filePath, name, ext, toolLabel }) => ({
    path: filePath,
    name,
    ext,
    toolLabel,
  }));
}

class ControlCenterView {
  constructor(vscode, providers = {}) {
    this.vscode = vscode;
    this.providers = providers || {};
    this.disposed = false;
    this.generation = 0;
    this.discoveredProjects = Array.isArray(providers.discoveredProjects) ? [...providers.discoveredProjects] : [];
    this.lintSnapshot = providers.lintSnapshot || null;
    this.subscriptions = [];

    this.change = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.change.event;
    this.view = vscode.window.createTreeView('fpgaWorkbench.controls', {
      treeDataProvider: this,
      showCollapseAll: false,
    });

    if (vscode?.workspace?.onDidChangeConfiguration) {
      const sub = vscode.workspace.onDidChangeConfiguration(event => {
        if (!event || typeof event.affectsConfiguration !== 'function' || event.affectsConfiguration('fpgaWorkbench')) {
          this.refresh();
        }
      });
      if (sub) this.subscriptions.push(sub);
    }

    ++this.generation;
    this.roots = this.buildRoots();
  }

  config() {
    return this.vscode?.workspace?.getConfiguration?.('fpgaWorkbench');
  }

  getCfg(key, fallback) {
    const cfg = this.config();
    return typeof cfg?.get === 'function' ? cfg.get(key, fallback) : fallback;
  }

  getProject() {
    return typeof this.providers.getProject === 'function' ? this.providers.getProject() : undefined;
  }

  getTop(project = this.getProject()) {
    if (typeof this.providers.getTop === 'function') {
      const top = this.providers.getTop();
      if (top) return top;
    }
    return project?.top || '';
  }

  getDiscoveredProjects() {
    if (typeof this.providers.getDiscoveredProjects === 'function') {
      const list = this.providers.getDiscoveredProjects();
      if (Array.isArray(list)) return list;
    }
    return this.discoveredProjects;
  }

  setDiscoveredProjects(projects) {
    this.discoveredProjects = Array.isArray(projects) ? [...projects] : [];
    this.refresh();
  }

  async discoverProjects(workspacePaths, options) {
    const targets = workspacePaths ?? this.vscode?.workspace?.workspaceFolders ?? [];
    const found = await discoverWorkspaceProjects(targets, options);
    if (!this.disposed) {
      this.setDiscoveredProjects(found);
    }
    return found;
  }

  getLintSnapshot() {
    if (typeof this.providers.getLintSnapshot === 'function') {
      return this.providers.getLintSnapshot() || { enabled: false };
    }
    return this.lintSnapshot || { enabled: false };
  }

  setLintSnapshot(snapshot) {
    this.lintSnapshot = snapshot || { enabled: false };
    this.refresh();
  }

  createGroup(label, id, iconId, children) {
    const states = this.vscode.TreeItemCollapsibleState;
    const item = new this.vscode.TreeItem(label, states.Expanded);
    item.id = id;
    item.kind = 'group';
    item.children = children;
    item.generation = this.generation;
    if (iconId && this.vscode.ThemeIcon) {
      item.iconPath = new this.vscode.ThemeIcon(iconId);
    }
    return item;
  }

  createLeaf(label, id, options = {}) {
    const states = this.vscode.TreeItemCollapsibleState;
    const item = new this.vscode.TreeItem(label, states.None);
    item.id = id;
    item.kind = options.kind || 'action';
    item.generation = this.generation;
    if (options.description !== undefined) item.description = options.description;
    if (options.tooltip !== undefined) item.tooltip = options.tooltip;
    if (options.contextValue) item.contextValue = options.contextValue;
    if (options.icon && this.vscode.ThemeIcon) {
      item.iconPath = new this.vscode.ThemeIcon(options.icon);
    }
    if (options.command) {
      item.command = {
        command: options.command,
        title: options.commandTitle || label,
        ...(options.arguments ? { arguments: options.arguments } : {}),
      };
    }
    return item;
  }

  createToggleLeaf(label, id, enabled, command, extraDescription = '', tooltip = '') {
    const stateLabel = enabled ? (extraDescription ? `已开启 (${extraDescription})` : '已开启') : '已关闭';
    return this.createLeaf(label, id, {
      kind: 'toggle',
      description: stateLabel,
      tooltip: tooltip || `当前${stateLabel}，点击立即切换或配置。`,
      icon: enabled ? 'check' : 'circle-large-outline',
      command,
    });
  }

  buildRoots() {
    const project = this.getProject();
    const candidates = this.getDiscoveredProjects();
    const candidate = !project && candidates.length > 0 ? candidates[0] : null;
    const rec = recommendedEncodingForProject(project);

    // Group 1: 工程与编码状态
    const projectChildren = [];
    if (project) {
      const toolLabel = projectToolLabel(project);
      projectChildren.push(
        this.createLeaf(`${project.name} (${toolLabel})`, 'cc:project:current', {
          description: project.part || '点击切换工程',
          tooltip: `${project.path || project.root || project.name}\n点击切换其他 FPGA 工程`,
          icon: 'circuit-board',
          contextValue: 'fpgaWorkbench.ccProject',
          command: 'fpgaWorkbench.switchProject',
        }),
        this.createLeaf('刷新工程索引', 'cc:project:refresh', {
          description: `${project.sourceFiles?.length ?? 0} 个源文件 · 手动同步文件与诊断`,
          tooltip: '手动重新扫描工程/目录文件、模块层级与实时诊断',
          icon: 'refresh',
          command: 'fpgaWorkbench.refresh',
        })
      );
    } else if (candidate) {
      projectChildren.push(
        this.createLeaf(`发现工程：${candidate.name}（点击一键加载）`, 'cc:project:discovered', {
          description: candidates.length > 1 ? `${candidate.toolLabel} · 共 ${candidates.length} 个` : candidate.toolLabel,
          tooltip: `${candidate.path}\n点击直接加载此工程`,
          icon: 'sparkle',
          command: 'fpgaWorkbench.selectProject',
          arguments: [candidate.path],
        })
      );
    } else {
      projectChildren.push(
        this.createLeaf('选择或打开 FPGA 工程', 'cc:project:select', {
          description: 'Vivado / Quartus / Gowin / Diamond / Libero',
          tooltip: '选择 .xpr / .qpf / .gprj / .ldf / .prjx / .lpf 工程文件',
          icon: 'folder-opened',
          command: 'fpgaWorkbench.selectProject',
        })
      );
    }

    if (project?.projectType === 'nonproject') {
      projectChildren.push(
        this.createLeaf('非工程模式：调整扫描范围', 'cc:project:nonproject', {
          description: project.name || '当前目录',
          tooltip: '调整非工程模式的源码扫描目录范围与排除规则',
          icon: 'target',
          command: 'fpgaWorkbench.setNonProjectScope',
        })
      );
    } else {
      projectChildren.push(
        this.createLeaf('非工程模式：打开源码目录', 'cc:project:nonproject', {
          description: '无工程文件直接索引',
          tooltip: '无需建工程，直接扫描文件夹内的 Verilog/SystemVerilog/VHDL 与约束文件',
          icon: 'folder-library',
          command: 'fpgaWorkbench.openNonProject',
        })
      );
    }

    if (project) {
      const top = this.getTop(project) || '自动识别';
      projectChildren.push(
        this.createLeaf(`顶层模块：${top}`, 'cc:project:top', {
          description: '点击切换',
          tooltip: '选择层次树与管脚约束对应的顶层模块',
          icon: 'type-hierarchy',
          command: 'fpgaWorkbench.selectTop',
        })
      );
    }

    projectChildren.push(
      this.createLeaf(`推荐编码：${rec.label}`, 'cc:project:encoding', {
        description: rec.reason,
        tooltip: `${rec.reason}\n点击查看当前文件编码诊断与防乱码设置`,
        icon: 'file-code',
        command: 'fpgaWorkbench.encodingAdvice',
      })
    );

    // Group 2: 灵活写代码工具箱
    const editChildren = [
      this.createLeaf('新建 FPGA 模块向导', 'cc:edit:createModule', {
        description: '时钟/复位/接口模板',
        icon: 'new-file',
        command: 'fpgaWorkbench.createModule',
      }),
      this.createLeaf('由当前模块一键生成 Testbench', 'cc:edit:generateTb', {
        description: '自动连线与激励骨架',
        icon: 'beaker',
        command: 'fpgaWorkbench.generateTestbench',
      }),
      this.createLeaf('代码列对齐（端口/信号/例化）', 'cc:edit:alignCode', {
        description: '整齐对齐位宽与注释',
        icon: 'list-flat',
        command: 'fpgaWorkbench.alignCode',
      }),
      this.createLeaf('自动声明例化未定义连线 (wire)', 'cc:edit:declareWires', {
        description: '自动推导位宽补齐声明',
        icon: 'wand',
        command: 'fpgaWorkbench.declareInstanceWires',
      }),
      this.createLeaf('跳转到配对块 (begin↔end)', 'cc:edit:jumpBlock', {
        description: 'gVim % 配对跳转',
        icon: 'arrow-swap',
        command: 'fpgaWorkbench.jumpToMatchingBlock',
      }),
      this.createLeaf('插入工程模块实例化模板', 'cc:edit:insertInst', {
        description: '搜索模块一键例化',
        icon: 'symbol-module',
        command: 'fpgaWorkbench.insertInstantiation',
      }),
    ];

    // Group 3: 阅读与 gVim 视觉开关
    const cursorEnabled = this.getCfg('cursor.enabled', true) !== false;
    const cursorStyle = String(this.getCfg('cursor.cursorStyle', 'inherit') || 'inherit');
    const guideStyle = String(this.getCfg('cursor.style', 'block') || 'block');
    const rawColorColumns = this.getCfg('cursor.colorColumns', []);
    const colorColumns = Array.isArray(rawColorColumns) ? rawColorColumns : [];
    const colorColumnsEnabled = colorColumns.length > 0;
    const rulerEnabled = Boolean(
      this.getCfg('cursor.inlinePosition', false) || this.getCfg('cursor.statusBar', false)
    );
    const hoverEnabled = this.getCfg('hover.enabled', false) === true;
    const portCodeLensEnabled = this.getCfg('constraints.portCodeLens', false) === true;
    const minimapEnabled = this.getCfg('minimap.commentHeaders', false) === true;

    const visualChildren = [
      this.createToggleLeaf(
        'gVim 方块十字光标',
        'cc:visual:cursorEnabled',
        cursorEnabled,
        'fpgaWorkbench.toggleCursorGuides'
      ),
      this.createLeaf('十字光标形状与样式...', 'cc:visual:cursorStyle', {
        description: `${cursorStyle} / ${guideStyle}`,
        tooltip: '选择实心/空心小方框光标与色块/准星/细线样式',
        icon: 'symbol-color',
        command: 'fpgaWorkbench.configureCursorGuides',
      }),
      this.createToggleLeaf(
        '仿 Vim 固定列暗色分块',
        'cc:visual:colorColumns',
        colorColumnsEnabled,
        'fpgaWorkbench.configureColorColumns',
        colorColumnsEnabled ? colorColumns.join(', ') : ''
      ),
      this.createToggleLeaf(
        '实时行号与列号提示',
        'cc:visual:cursorRuler',
        rulerEnabled,
        'fpgaWorkbench.toggleCursorRuler'
      ),
      this.createToggleLeaf(
        '信号与约束悬停提示',
        'cc:visual:hover',
        hoverEnabled,
        'fpgaWorkbench.toggleHover'
      ),
      this.createToggleLeaf(
        '顶层端口管脚与时钟摘要',
        'cc:visual:portCodeLens',
        portCodeLensEnabled,
        'fpgaWorkbench.togglePortCodeLens'
      ),
      this.createToggleLeaf(
        '右侧缩略图注释标题放大',
        'cc:visual:minimapHeaders',
        minimapEnabled,
        'fpgaWorkbench.configureMinimapCommentHeaders'
      ),
    ];

    // Group 4: 语法体检与新手入门
    const slangValue = this.getCfg('diagnostics.slang', 'off');
    const slangEnabled = Boolean(slangValue && slangValue !== 'off');
    const slangExtra = slangValue === 'all' ? '全部' : slangValue === 'errors' ? '仅错误' : '';
    const lintSnapshot = this.getLintSnapshot();
    const lintEnabled = Boolean(lintSnapshot?.enabled);
    const lintExtra =
      lintEnabled && lintSnapshot?.status && lintSnapshot.status !== '就绪' && lintSnapshot.status !== '已开启'
        ? lintSnapshot.status
        : '';

    const lintChildren = [
      this.createToggleLeaf(
        '内置实时语义报错 (slang)',
        'cc:lint:slang',
        slangEnabled,
        'fpgaWorkbench.configureSlangDiagnostics',
        slangExtra
      ),
      this.createToggleLeaf(
        '编译器语法检查 (免配 PATH)',
        'cc:lint:compiler',
        lintEnabled,
        'fpgaWorkbench.configureLint',
        lintExtra
      ),
      this.createLeaf('3 分钟中文图文新手向导', 'cc:lint:walkthrough', {
        description: '零基础分步上手',
        tooltip: '打开 5 步中文图文向导：打开工程、追信号、写代码、防乱码与语法体检',
        icon: 'mortar-board',
        command: 'fpgaWorkbench.openWalkthrough',
      }),
    ];

    return [
      this.createGroup('工程与编码状态', 'cc:group:project', 'project', projectChildren),
      this.createGroup('灵活写代码工具箱', 'cc:group:edit', 'edit', editChildren),
      this.createGroup('阅读与 gVim 视觉开关', 'cc:group:visual', 'eye', visualChildren),
      this.createGroup('语法体检与新手入门', 'cc:group:lint', 'verified', lintChildren),
    ];
  }

  buildQuickMenuItems() {
    const project = this.getProject();
    const candidates = this.getDiscoveredProjects();
    const candidate = !project && candidates.length > 0 ? candidates[0] : null;
    const rec = recommendedEncodingForProject(project);

    const cursorEnabled = this.getCfg('cursor.enabled', true) !== false;
    const cursorStyle = String(this.getCfg('cursor.cursorStyle', 'inherit') || 'inherit');
    const guideStyle = String(this.getCfg('cursor.style', 'block') || 'block');
    const rawColorColumns = this.getCfg('cursor.colorColumns', []);
    const colorColumns = Array.isArray(rawColorColumns) ? rawColorColumns : [];
    const rulerEnabled = Boolean(
      this.getCfg('cursor.inlinePosition', false) || this.getCfg('cursor.statusBar', false)
    );
    const hoverEnabled = this.getCfg('hover.enabled', false) === true;
    const portCodeLensEnabled = this.getCfg('constraints.portCodeLens', false) === true;
    const minimapEnabled = this.getCfg('minimap.commentHeaders', false) === true;
    const slangValue = this.getCfg('diagnostics.slang', 'off');
    const slangEnabled = Boolean(slangValue && slangValue !== 'off');
    const lintSnapshot = this.getLintSnapshot();
    const lintEnabled = Boolean(lintSnapshot?.enabled);

    const items = [];

    if (project) {
      const toolLabel = projectToolLabel(project);
      items.push({
        label: `$(circuit-board) 切换工程（当前：${project.name} · ${toolLabel}）`,
        description: project.part || '工程状态',
        command: 'fpgaWorkbench.switchProject',
      });
    } else if (candidate) {
      items.push({
        label: `$(sparkle) 发现工程：${candidate.name}（点击一键加载）`,
        description: candidate.toolLabel,
        detail: candidate.path,
        command: 'fpgaWorkbench.selectProject',
        arguments: [candidate.path],
      });
      items.push({
        label: '$(folder-opened) 选择其他 FPGA 工程...',
        description: '浏览磁盘选择工程文件',
        command: 'fpgaWorkbench.selectProject',
      });
    } else {
      items.push({
        label: '$(folder-opened) 选择或打开 FPGA 工程',
        description: '支持 Vivado / Quartus / Gowin / Diamond / Libero',
        command: 'fpgaWorkbench.selectProject',
      });
    }

    items.push({
      label: '$(refresh) 刷新工程索引',
      description: project
        ? `${project.sourceFiles?.length ?? 0} 个源文件 · 重新扫描文件与诊断`
        : '重新扫描工作区工程或当前文件诊断',
      command: 'fpgaWorkbench.refresh',
    });

    items.push({
      label: '$(info) 查看工程路径与索引详情',
      description: project ? `${project.sourceFiles?.length ?? 0} 个源文件` : '输出面板查看详情',
      command: 'fpgaWorkbench.projectInfo',
    });

    items.push(
      project?.projectType === 'nonproject'
        ? {
            label: '$(target) 非工程模式：调整扫描范围',
            description: project.name || '当前目录',
            command: 'fpgaWorkbench.setNonProjectScope',
          }
        : {
            label: '$(folder-library) 非工程模式：打开源码目录',
            description: '无工程文件直接索引目录',
            command: 'fpgaWorkbench.openNonProject',
          }
    );

    if (project) {
      const top = this.getTop(project) || '自动识别';
      items.push({
        label: `$(type-hierarchy) 顶层模块：${top}`,
        description: '点击切换顶层模块',
        command: 'fpgaWorkbench.selectTop',
      });
    }

    items.push(
      {
        label: `$(file-code) 推荐编码：${rec.label}`,
        description: rec.reason,
        command: 'fpgaWorkbench.encodingAdvice',
      },
      {
        label: '$(new-file) 新建 FPGA 模块向导',
        description: '灵活写代码工具箱',
        command: 'fpgaWorkbench.createModule',
      },
      {
        label: '$(beaker) 由当前模块一键生成 Testbench',
        description: '灵活写代码工具箱',
        command: 'fpgaWorkbench.generateTestbench',
      },
      {
        label: '$(list-flat) 代码列对齐（端口/信号/例化）',
        description: '灵活写代码工具箱',
        command: 'fpgaWorkbench.alignCode',
      },
      {
        label: '$(wand) 自动声明例化未定义连线 (wire)',
        description: '灵活写代码工具箱',
        command: 'fpgaWorkbench.declareInstanceWires',
      },
      {
        label: '$(arrow-swap) 跳转到配对块 (begin↔end)',
        description: '灵活写代码工具箱',
        command: 'fpgaWorkbench.jumpToMatchingBlock',
      },
      {
        label: '$(symbol-module) 插入工程模块实例化模板',
        description: '灵活写代码工具箱',
        command: 'fpgaWorkbench.insertInstantiation',
      },
      {
        label: '$(check) gVim 方块十字光标',
        description: cursorEnabled ? '已开启' : '已关闭',
        command: 'fpgaWorkbench.toggleCursorGuides',
      },
      {
        label: '$(symbol-color) 十字光标形状与样式...',
        description: `${cursorStyle} / ${guideStyle}`,
        command: 'fpgaWorkbench.configureCursorGuides',
      },
      {
        label: '$(split-horizontal) 仿 Vim 固定列暗色分块',
        description: colorColumns.length ? `已开启 (${colorColumns.join(', ')})` : '已关闭',
        command: 'fpgaWorkbench.configureColorColumns',
      },
      {
        label: '$(Milestone) 实时行号与列号提示',
        description: rulerEnabled ? '已开启' : '已关闭',
        command: 'fpgaWorkbench.toggleCursorRuler',
      },
      {
        label: '$(comment) 信号与约束悬停提示',
        description: hoverEnabled ? '已开启' : '已关闭',
        command: 'fpgaWorkbench.toggleHover',
      },
      {
        label: '$(circuit-board) 顶层端口管脚与时钟摘要',
        description: portCodeLensEnabled ? '已开启' : '已关闭',
        command: 'fpgaWorkbench.togglePortCodeLens',
      },
      {
        label: '$(book) 右侧缩略图注释标题放大',
        description: minimapEnabled ? '已开启' : '已关闭',
        command: 'fpgaWorkbench.configureMinimapCommentHeaders',
      },
      {
        label: '$(pulse) 内置实时语义报错 (slang)',
        description: slangEnabled ? '已开启' : '已关闭',
        command: 'fpgaWorkbench.configureSlangDiagnostics',
      },
      {
        label: '$(checklist) 编译器语法检查 (免配 PATH)',
        description: lintEnabled ? '已开启' : '已关闭',
        command: 'fpgaWorkbench.configureLint',
      },
      {
        label: '$(mortar-board) 3 分钟中文图文新手向导',
        description: '零基础分步上手',
        command: 'fpgaWorkbench.openWalkthrough',
      }
    );

    return items;
  }

  async openQuickMenu() {
    if (this.disposed) return undefined;
    const items = this.buildQuickMenuItems();
    const picked = await this.vscode?.window?.showQuickPick?.(items, {
      title: 'FPGA Workbench · 中文快捷控制台',
      placeHolder: '一键切换工程、写代码工具、gVim 视觉开关或新手向导',
      matchOnDescription: true,
      matchOnDetail: true,
    });
    if (!picked || this.disposed) return undefined;
    if (picked.command) {
      await this.vscode?.commands?.executeCommand?.(picked.command, ...(picked.arguments || []));
    }
    return picked;
  }

  refresh() {
    if (this.disposed) return;
    ++this.generation;
    this.roots = this.buildRoots();
    this.change.fire(undefined);
  }

  getTreeItem(element) {
    return element;
  }

  getChildren(element) {
    if (this.disposed) return [];
    if (!element) {
      this.roots = this.buildRoots();
      return this.roots;
    }
    return element.generation === this.generation ? element.children || [] : [];
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.roots = [];
    for (const sub of this.subscriptions.splice(0)) {
      sub?.dispose?.();
    }
    this.view?.dispose?.();
    this.change?.dispose?.();
  }
}

module.exports = {
  discoverWorkspaceProjects,
  projectToolLabel,
  ControlCenterView,
};
