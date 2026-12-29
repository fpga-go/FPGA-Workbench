'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const xpr = require('../src/xpr');
const indexer = require('../src/indexer');
const encoding = require('../src/encoding');
const projectTree = require('../src/project-tree');
const candidates = require('../src/candidates');

const rootDir = path.resolve(__dirname, '..');
const extensionSource = fs.readFileSync(path.join(rootDir, 'src/extension.js'), 'utf8');
const timeout = { timeout: 6000 };
const canonical = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);

class Emitter {
  constructor() { this.listeners = new Set(); this.disposed = false; }
  event = listener => {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  };
  fire(value) { if (!this.disposed) for (const listener of this.listeners) listener(value); }
  dispose() { this.disposed = true; this.listeners.clear(); }
}

function harness(t, options = {}) {
  const h = {
    state: new Map(), contexts: new Map(), commands: new Map(), watchers: [], timers: new Map(),
    loadCalls: [], starts: [], logs: [], infoMessages: [], warningMessages: [], errors: [], timerId: 0, executions: [],
    symbolRegistrations: [], backendChanges: [], openTextDocuments: [], quickPickCalls: [], openDialogCalls: [],
  };
  const disposable = () => ({ disposed: false, dispose() { this.disposed = true; } });
  const uri = file => ({ scheme: 'file', fsPath: path.resolve(file), toString() { return pathToFileURL(this.fsPath).href; } });
  h.uri = uri;

  h.read = options.realFs
    ? (...args) => encoding.readSource(...args)
    : async file => h.syntheticFiles.get(canonical(file)) ?? '';
  h.load = options.realFs
    ? (...args) => xpr.loadProject(...args)
    : async target => h.mockLoad(target);
  h.syntheticFiles = new Map();
  h.mockLoad = async target => ({
    projectType: 'nonproject',
    nonProjectMode: 'directory',
    entryFile: null,
    path: path.resolve(target),
    root: path.resolve(target),
    name: path.basename(path.resolve(target)),
    top: 'top',
    filesets: [{ name: '设计源码', type: 'DesignSrcs', top: 'top', srcSets: [] }],
    selectedFilesets: ['设计源码'],
    files: [],
    sourceFiles: [],
    ipReferences: [],
    includeSimulation: true,
    includeDirs: [path.resolve(target)],
    defines: [],
    warnings: [],
  });
  h.quickPick = async () => undefined;
  h.openDialog = async () => undefined;
  h.showTextDocument = async (targetUri, docOptions) => {
    h.openTextDocuments.push({ uri: targetUri, options: docOptions });
  };
  h.access = options.realFs
    ? (...args) => fsp.access(...args)
    : async p => {
      if (h.missingAccessPaths?.has(canonical(p))) {
        const err = new Error(`ENOENT: ${p}`);
        err.code = 'ENOENT';
        throw err;
      }
    };

  class Backend {
    constructor() { this.running = false; this.status = 'idle'; this.diagnosticsCounts = { errors: 0, warnings: 0 }; }
    async start(opts) {
      h.lastStartOptions = opts;
      h.starts.push(opts.project.name);
      this.running = Boolean(options.semantic);
      this.status = this.running ? 'running' : '结构索引';
      return this.running;
    }
    async stop() { this.running = false; this.status = 'stopped'; }
    definitions() { return []; }
    parentConnections() { return []; }
    references() { return []; }
    hierarchy() { return []; }
    instancePaths() { return []; }
    async changed(...args) { h.backendChanges.push(args); }
    async showHierarchy() {}
  }

  const workspaceFolders = (options.workspaceFolders ?? [path.resolve('synthetic-nonproject', 'workspace')])
    .map((folderPath, idx) => ({ name: `ws${idx}`, uri: uri(folderPath) }));
  const events = Object.fromEntries(
    ['change', 'open', 'close', 'configuration', 'folders', 'activeEditor', 'selection', 'hierVisibility']
      .map(name => [name, new Emitter()])
  );

  const vscode = {
    Uri: {
      file: uri,
      parse: value => {
        const parsed = new URL(value);
        return { scheme: parsed.protocol.slice(0, -1), path: parsed.pathname, toString: () => value };
      },
    },
    EventEmitter: Emitter,
    TreeItem: class { constructor(label, collapsibleState) { this.label = label; this.collapsibleState = collapsibleState; } },
    ThemeIcon: class { constructor(id) { this.id = id; } },
    Position: class { constructor(line, character) { this.line = line; this.character = character; } },
    Range: class { constructor(start, end) { this.start = start; this.end = end; } },
    Location: class { constructor(locationUri, range) { this.uri = locationUri; this.range = range; } },
    CodeLens: class { constructor(range, command) { Object.assign(this, { range, command }); } },
    SymbolInformation: class {},
    DocumentSymbol: class {
      constructor(name, detail, kind, range, selectionRange) {
        Object.assign(this, { name, detail, kind, range, selectionRange, children: [] });
      }
    },
    SymbolKind: { Module: 2 },
    CancellationTokenSource: class { constructor() { this.token = { isCancellationRequested: false }; } dispose() {} },
    RelativePattern: class { constructor(base, pattern) { this.base = base; this.pattern = pattern; } },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1 },
    StatusBarAlignment: { Left: 1 },
    window: {
      activeTextEditor: undefined,
      onDidChangeActiveTextEditor: events.activeEditor.event,
      onDidChangeTextEditorSelection: events.selection.event,
      createOutputChannel: () => ({ ...disposable(), appendLine: line => h.logs.push(line), show() {} }),
      createStatusBarItem: () => ({ ...disposable(), show() {} }),
      createTreeView: (id, opts) => {
        const view = { ...disposable(), id, options: opts, visible: true, selection: [], onDidChangeVisibility: events.hierVisibility.event };
        if (id === 'fpgaWorkbench.hierarchy') h.hierView = view;
        else if (id === 'fpgaWorkbench.files') h.fileView = view;
        return view;
      },
      withProgress: async (_opts, action) => action(),
      showOpenDialog: async (...args) => { h.openDialogCalls.push(args[0]); return h.openDialog(...args); },
      showQuickPick: async (items, opts) => { h.quickPickCalls.push({ items, options: opts }); return h.quickPick(items, opts); },
      showSaveDialog: async () => undefined,
      showTextDocument: (...args) => h.showTextDocument(...args),
      showErrorMessage: message => h.errors.push(message),
      showWarningMessage: message => { h.warningMessages.push(message); h.logs.push(message); },
      showInformationMessage: message => { h.infoMessages.push(message); h.logs.push(message); },
    },
    workspace: {
      registerTextDocumentContentProvider: () => disposable(),
      textDocuments: [],
      workspaceFolders,
      getWorkspaceFolder: targetUri => workspaceFolders.find(f => canonical(targetUri.fsPath).startsWith(canonical(f.uri.fsPath))),
      getConfiguration: () => ({
        get: (name, fallback) => name === 'watchFiles'
          ? (options.watchFiles ?? true)
          : name === 'extraIncludeDirs'
            ? (options.extraIncludeDirs ?? [])
            : name === 'nonProject.maxDepth'
              ? (options.maxDepth ?? fallback)
              : name === 'nonProject.maxFiles'
                ? (options.maxFiles ?? fallback)
                : name === 'nonProject.excludeDirs'
                  ? (options.excludeDirs ?? fallback)
                  : fallback,
      }),
      onDidChangeTextDocument: events.change.event,
      onDidOpenTextDocument: events.open.event,
      onDidCloseTextDocument: events.close.event,
      onDidChangeConfiguration: events.configuration.event,
      onDidChangeWorkspaceFolders: events.folders.event,
      createFileSystemWatcher: pattern => {
        const watcher = { ...disposable(), pattern };
        for (const [name, method] of [['change', 'onDidChange'], ['create', 'onDidCreate'], ['delete', 'onDidDelete']]) {
          const emitter = new Emitter();
          watcher[name] = emitter;
          watcher[method] = emitter.event;
        }
        h.watchers.push(watcher);
        return watcher;
      },
      fs: { writeFile: async () => { throw new Error('Test must not write via vscode.workspace.fs'); } },
    },
    languages: {
      registerDefinitionProvider: () => disposable(),
      registerCodeLensProvider: () => disposable(),
      registerReferenceProvider: () => disposable(),
      registerDocumentSymbolProvider: (_selector, provider) => {
        const reg = { provider, disposed: false, dispose() { this.disposed = true; } };
        h.symbolRegistrations.push(reg);
        return reg;
      },
    },
    commands: {
      registerCommand: (name, callback) => { h.commands.set(name, callback); return disposable(); },
      executeCommand: async (name, ...args) => {
        h.executions.push({ name, args });
        if (name === 'setContext') h.contexts.set(args[0], args[1]);
        else if (h.commands.has(name)) return h.commands.get(name)(...args);
      },
    },
  };

  const context = {
    subscriptions: [],
    extensionPath: rootDir,
    globalStorageUri: uri(path.resolve('synthetic-storage')),
    workspaceState: {
      get: name => h.state.get(name),
      update: async (name, value) => { if (value === undefined) h.state.delete(name); else h.state.set(name, value); },
    },
  };

  const mod = { exports: {} };
  const imports = {
    vscode,
    'node:path': path,
    'node:fs/promises': { access: (...args) => h.access(...args) },
    './xpr': { loadProject: (...args) => { h.loadCalls.push(args[0]); return h.load(...args); }, filelist: xpr.filelist },
    './candidates': candidates,
    './indexer': indexer,
    './slang': { SlangBackend: Backend },
    './encoding': { readSource: (...args) => h.read(...args) },
    './project-tree': projectTree,
    './minimap-headers': require('../src/minimap-headers'),
    './cursor-guides': require('../src/cursor-guides'),
    './encoding-guard': require('../src/encoding-guard'),
    './control-center': require('../src/control-center'),
    './completion': require('../src/completion'),
    './editing-tools': require('../src/editing-tools'),
    './block-nav': require('../src/block-nav'),
    './lint-explain': require('../src/lint-explain'),
    './ip-filter': require('../src/ip-filter'),
    './highlighting': { HdlHighlighter: class { dispose() {} } },
    './lint-view': { LintView: class { update() {} dispose() {} } },
    './linting': { HdlLinter: class { constructor() {} dispose() {} projectChanged() {} reset() {} run() {} showOutput() {} setEnabled() {} configure() {} selectTool() {} selectManualTool() {} } },
  };

  vm.runInNewContext(extensionSource, {
    module: mod,
    exports: mod.exports,
    process: { platform: process.platform },
    Buffer,
    require: name => {
      if (!(name in imports)) throw new Error(`Unexpected import: ${name}`);
      return imports[name];
    },
    setTimeout: (callback, delay) => { const id = ++h.timerId; h.timers.set(id, { callback, delay }); return id; },
    clearTimeout: id => h.timers.delete(id),
  }, { filename: 'extension.js' });

  h.app = mod.exports.activate(context).workbench;
  h.vscode = vscode;
  h.context = context;
  h.events = events;
  h.liveWatchers = () => h.watchers.filter(w => !w.disposed);
  t.after(async () => {
    await h.app.dispose();
    for (const sub of context.subscriptions) sub.dispose();
  });
  return h;
}

test('package manifests expose openNonProject, setNonProjectScope, nonProject settings, version 0.4.2, and preserve grammars', timeout, () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(rootDir, 'package-lock.json'), 'utf8'));
  assert.equal(pkg.version, '0.4.2');
  assert.equal(lock.version, '0.4.2');
  assert.equal(lock.packages[''].version, '0.4.2');

  const cmd = pkg.contributes.commands.find(c => c.command === 'fpgaWorkbench.openNonProject');
  assert.deepEqual(cmd, {
    command: 'fpgaWorkbench.openNonProject',
    title: '非工程模式：打开源码目录或文件',
    category: 'FPGA',
    icon: '$(folder-library)',
  });

  const scopeCmd = pkg.contributes.commands.find(c => c.command === 'fpgaWorkbench.setNonProjectScope');
  assert.deepEqual(scopeCmd, {
    command: 'fpgaWorkbench.setNonProjectScope',
    title: '非工程模式：设置扫描范围',
    category: 'FPGA',
    icon: '$(target)',
  });

  assert.equal(pkg.contributes.viewsWelcome.length, 1);
  assert.equal(pkg.contributes.viewsWelcome[0].view, 'fpgaWorkbench.files');
  assert.equal(pkg.contributes.viewsWelcome[0].when, '!fpgaWorkbench.hasProject');
  assert.match(pkg.contributes.viewsWelcome[0].contents, /\[非工程模式（目录 \/ 源码）\]\(command:fpgaWorkbench\.openNonProject\)/);

  const viewTitle = pkg.contributes.menus['view/title'].filter(m => m.command === 'fpgaWorkbench.openNonProject');
  assert.equal(viewTitle.length, 2);
  assert.ok(viewTitle.some(m => m.when === 'view == fpgaWorkbench.files && !fpgaWorkbench.hasProject' && m.group === 'navigation@2'));
  assert.ok(viewTitle.some(m => m.when === 'view == fpgaWorkbench.files && fpgaWorkbench.hasProject'));

  const scopeTitle = pkg.contributes.menus['view/title'].find(m => m.command === 'fpgaWorkbench.setNonProjectScope');
  assert.ok(scopeTitle);
  assert.equal(scopeTitle.when, 'view == fpgaWorkbench.files && fpgaWorkbench.loaded && fpgaWorkbench.nonProject');
  assert.equal(scopeTitle.group, 'navigation@2');

  const scopeItemCtx = pkg.contributes.menus['view/item/context'].find(m => m.command === 'fpgaWorkbench.setNonProjectScope');
  assert.ok(scopeItemCtx);
  assert.equal(scopeItemCtx.when, 'view == fpgaWorkbench.files && viewItem == fpgaWorkbench.project && fpgaWorkbench.nonProject');
  assert.equal(scopeItemCtx.group, 'project@0');

  const explorerCtx = pkg.contributes.menus['explorer/context'].find(m => m.command === 'fpgaWorkbench.openNonProject');
  assert.ok(explorerCtx);
  assert.equal(explorerCtx.when, 'explorerResourceIsFolder || resourceExtname =~ /\\.(v|sv|vh|svh|vhd|vhdl)$/i');
  assert.equal(explorerCtx.group, 'navigation@10');

  const editorCtx = pkg.contributes.menus['editor/context'].find(m => m.command === 'fpgaWorkbench.openNonProject');
  assert.ok(editorCtx);
  assert.equal(editorCtx.when, '!fpgaWorkbench.editorInProject && resourceExtname =~ /\\.(v|sv|vh|svh|vhd|vhdl)$/i');
  assert.equal(editorCtx.group, 'navigation@15');

  const props = pkg.contributes.configuration.properties;
  assert.equal(props['fpgaWorkbench.nonProject.maxDepth'].default, 10);
  assert.equal(props['fpgaWorkbench.nonProject.maxFiles'].default, 5000);
  assert.deepEqual(props['fpgaWorkbench.nonProject.excludeDirs'].default, []);

  assert.deepEqual(pkg.contributes.languages.map(l => l.id), ['verilog', 'systemverilog', 'vhdl', 'tcl', 'xdc', 'sdc', 'pdc', 'lpf', 'qsf', 'cst']);
  assert.equal(pkg.contributes.grammars.length, 10);
});

test('openNonProject handles direct folder/file URIs inside workspace, rejects outside URIs, and selectProject HDL filter', timeout, async t => {
  const ws = path.resolve('synthetic-nonproject', 'workspace');
  const h = harness(t, { workspaceFolders: [ws] });
  const folder = path.join(ws, 'rtl_dir');
  const file = path.join(folder, 'top.sv');
  const outsideDir = path.resolve('synthetic-nonproject', 'outside_dir');
  const outsideFile = path.join(outsideDir, 'ext.v');

  await h.commands.get('fpgaWorkbench.openNonProject')(h.vscode.Uri.file(folder));
  assert.equal(canonical(h.loadCalls.at(-1)), canonical(folder));

  await h.commands.get('fpgaWorkbench.openNonProject')(folder);
  assert.equal(canonical(h.loadCalls.at(-1)), canonical(folder));

  await h.commands.get('fpgaWorkbench.openNonProject')(h.vscode.Uri.file(file));
  assert.equal(canonical(h.loadCalls.at(-1)), canonical(file));

  await h.commands.get('fpgaWorkbench.openNonProject')({ resourceUri: h.vscode.Uri.file(file) });
  assert.equal(canonical(h.loadCalls.at(-1)), canonical(file));

  // Direct URI outside opened workspace folder is blocked
  const callsBeforeOutside = h.loadCalls.length;
  await h.commands.get('fpgaWorkbench.openNonProject')(h.vscode.Uri.file(outsideDir));
  await h.commands.get('fpgaWorkbench.openNonProject')(h.vscode.Uri.file(outsideFile));
  assert.equal(h.loadCalls.length, callsBeforeOutside);

  await h.app.selectProject({ resourceUri: h.vscode.Uri.file(folder) });
  assert.equal(canonical(h.loadCalls.at(-1)), canonical(folder));

  let capturedDialog;
  h.openDialog = async opts => { capturedDialog = opts; return [h.vscode.Uri.file(file)]; };
  await h.app.selectProject();
  const entries = Object.entries(capturedDialog.filters);
  assert.deepEqual(Array.from(entries[0][1]), ['xpr', 'qpf', 'qsf', 'gprj', 'cst', 'lpf', 'ldf', 'prjx', 'f']);
  assert.deepEqual(Array.from(capturedDialog.filters['HDL 源码（非工程模式）']), ['v', 'sv', 'vh', 'svh', 'vhd', 'vhdl']);
  assert.ok(entries.some(([, exts]) => Array.from(exts).includes('*')));
});

test('openNonProject QuickPick enforces workspace bounds, picks active file dir, pickDir/pickFile/cancel, and avoids reopening active file', timeout, async t => {
  const wsList = Array.from({ length: 6 }, (_, i) => path.resolve('synthetic-nonproject', `ws_${i}`));
  const h = harness(t, { workspaceFolders: wsList });
  const activeFile = path.join(wsList[0], 'active_dir', 'main.v');
  const pickedDir = path.join(wsList[0], 'chosen_dir');
  const pickedFile = path.join(wsList[0], 'chosen_file_dir', 'entry.sv');
  const outsideDir = path.resolve('synthetic-nonproject', 'outside_dir');
  const outsideFile = path.join(outsideDir, 'ext.v');

  h.vscode.window.activeTextEditor = { document: { uri: h.vscode.Uri.file(activeFile) } };

  // 1. Choose active file directory (loads activeFile so entryFile & default file dir scope are preserved)
  h.quickPick = async items => {
    assert.equal(items[0].label, '$(file-code) 使用当前文件所在目录');
    assert.equal(items[0].description, path.dirname(activeFile));
    const wsItems = items.filter(i => i.label === '$(root-folder) 使用当前工作区目录');
    assert.equal(wsItems.length, 5, 'workspace folder entries are capped at 5');
    assert.ok(items.some(i => i.action === 'pickDir'));
    assert.ok(items.some(i => i.action === 'pickFile'));
    return items[0];
  };
  await h.app.openNonProject();
  assert.equal(canonical(h.loadCalls.at(-1)), canonical(activeFile));
  assert.equal(h.openTextDocuments.length, 0);

  // 2. Active editor outside workspace must NOT appear in QuickPick
  h.vscode.window.activeTextEditor = { document: { uri: h.vscode.Uri.file(outsideFile) } };
  h.quickPick = async items => {
    assert.ok(!items.some(i => i.label === '$(file-code) 使用当前文件所在目录'));
    return items.find(i => i.label === '$(root-folder) 使用当前工作区目录');
  };
  await h.app.openNonProject();
  assert.equal(canonical(h.loadCalls.at(-1)), canonical(wsList[0]));

  // 3. pickDir inside workspace succeeds; outside workspace is rejected
  const countBeforeOutsidePick = h.loadCalls.length;
  h.quickPick = async items => items.find(i => i.action === 'pickDir');
  h.openDialog = async () => [h.vscode.Uri.file(outsideDir)];
  await h.app.openNonProject();
  assert.equal(h.loadCalls.length, countBeforeOutsidePick);

  h.openDialog = async opts => {
    assert.equal(opts.canSelectFiles, false);
    assert.equal(opts.canSelectFolders, true);
    assert.equal(opts.canSelectMany, false);
    return [h.vscode.Uri.file(pickedDir)];
  };
  await h.app.openNonProject();
  assert.equal(canonical(h.loadCalls.at(-1)), canonical(pickedDir));
  assert.equal(h.openTextDocuments.length, 0);

  // 4. pickFile outside workspace is rejected
  const countBeforeOutsideFile = h.loadCalls.length;
  h.quickPick = async items => items.find(i => i.action === 'pickFile');
  h.openDialog = async () => [h.vscode.Uri.file(outsideFile)];
  await h.app.openNonProject();
  assert.equal(h.loadCalls.length, countBeforeOutsideFile);

  // 5. pickFile inside workspace opens document when not active
  h.mockLoad = async target => ({
    projectType: 'nonproject',
    nonProjectMode: 'file',
    entryFile: path.resolve(target),
    path: path.resolve(target),
    root: path.dirname(path.resolve(target)),
    boundaryRoot: wsList[0],
    scopeRoot: path.dirname(path.resolve(target)),
    name: path.basename(path.dirname(path.resolve(target))),
    top: 'entry',
    filesets: [{ name: '设计源码', type: 'DesignSrcs', top: 'entry', srcSets: [] }],
    selectedFilesets: ['设计源码'],
    files: [{ path: path.resolve(target), fileset: '设计源码', type: 'SystemVerilog', exists: true, enabled: true, selected: true }],
    sourceFiles: [path.resolve(target)],
    ipReferences: [],
    includeSimulation: true,
    includeDirs: [path.dirname(path.resolve(target))],
    defines: [],
    warnings: [],
  });
  h.quickPick = async items => items.find(i => i.action === 'pickFile');
  h.openDialog = async opts => {
    assert.equal(opts.canSelectFiles, true);
    assert.equal(opts.canSelectFolders, false);
    assert.deepEqual(Array.from(opts.filters['HDL 源码 (.v, .sv, .vh, .svh, .vhd, .vhdl)']), ['v', 'sv', 'vh', 'svh', 'vhd', 'vhdl']);
    return [h.vscode.Uri.file(pickedFile)];
  };
  await h.app.openNonProject();
  assert.equal(canonical(h.loadCalls.at(-1)), canonical(pickedFile));
  assert.equal(h.openTextDocuments.length, 1);
  assert.equal(canonical(h.openTextDocuments[0].uri.fsPath), canonical(pickedFile));
  assert.deepEqual({ ...h.openTextDocuments[0].options }, { preview: false });

  // 6. pickFile does NOT reopen when selected file is already active
  h.vscode.window.activeTextEditor = { document: { uri: h.vscode.Uri.file(pickedFile) } };
  await h.app.openNonProject();
  assert.equal(h.openTextDocuments.length, 1);

  // 7. Cancelled QuickPick does not load
  const countBeforeCancel = h.loadCalls.length;
  h.quickPick = async () => undefined;
  await h.app.openNonProject();
  assert.equal(h.loadCalls.length, countBeforeCancel);

  // 8. Cancelled openDialog does not load
  h.quickPick = async items => items.find(i => i.action === 'pickDir');
  h.openDialog = async () => undefined;
  await h.app.openNonProject();
  assert.equal(h.loadCalls.length, countBeforeCancel);
});

test('non-project UI renders tree, status, info, chooseFileset, navigate empty message, restore, and closeProject', timeout, async t => {
  const wsDir = path.resolve('synthetic-nonproject', 'ws');
  const h = harness(t, { workspaceFolders: [wsDir] });
  const subDir = path.join(wsDir, 'ip_rtl');
  const entry = path.join(subDir, 'top.v');
  const leaf = path.join(subDir, 'sub', 'leaf.v');
  const hdr = path.join(subDir, 'inc', 'defs.vh');
  const tb = path.join(subDir, 'sim', 'tb_top.v');
  const xdc = path.join(subDir, 'constr', 'pins.xdc');

  for (const [f, txt] of [
    [entry, 'module top; leaf u0(); endmodule\n'],
    [leaf, 'module leaf; endmodule\n'],
    [hdr, '`define W 8\n'],
    [tb, 'module tb_top; endmodule\n'],
    [xdc, 'set_property PACKAGE_PIN A1 [get_ports clk]\n'],
  ]) {
    h.syntheticFiles.set(canonical(f), txt);
  }

  h.mockLoad = async target => ({
    projectType: 'nonproject',
    nonProjectMode: 'file',
    entryFile: entry,
    path: path.resolve(target),
    root: subDir,
    name: 'ip_rtl',
    top: 'top',
    filesets: [
      { name: '设计源码', type: 'DesignSrcs', top: 'top', srcSets: [] },
      { name: '头文件', type: 'Headers', top: '', srcSets: [] },
      { name: '仿真源码', type: 'SimulationSrcs', top: '', srcSets: [] },
      { name: '约束文件', type: 'Constrs', top: '', srcSets: [] },
    ],
    selectedFilesets: ['设计源码', '头文件', '仿真源码', '约束文件'],
    files: [
      { path: entry, rawPath: 'top.v', fileset: '设计源码', type: 'Verilog', exists: true, enabled: true, selected: true },
      { path: leaf, rawPath: 'sub/leaf.v', fileset: '设计源码', type: 'Verilog', exists: true, enabled: true, selected: true },
      { path: hdr, rawPath: 'inc/defs.vh', fileset: '头文件', type: 'Verilog Header', exists: true, enabled: true, selected: true },
      { path: tb, rawPath: 'sim/tb_top.v', fileset: '仿真源码', type: 'Verilog', exists: true, enabled: true, selected: true },
      { path: xdc, rawPath: 'constr/pins.xdc', fileset: '约束文件', type: 'XDC', exists: true, enabled: true, selected: true },
    ],
    sourceFiles: [entry, leaf, hdr, tb],
    ipReferences: [],
    includeSimulation: true,
    includeDirs: [subDir, path.join(subDir, 'inc')],
    defines: ['SIM=1'],
    warnings: ['示例提示'],
  });

  await h.app.openNonProject(h.vscode.Uri.file(entry));

  // Status bar
  assert.equal(h.app.status.text, '$(circuit-board) ip_rtl（非工程）· 结构索引');
  assert.ok(h.app.status.tooltip.includes(`非工程模式：${subDir}`));
  assert.ok(h.app.status.tooltip.includes(`\n入口文件：${entry}`));
  assert.ok(h.app.status.tooltip.includes('4 个源文件；1 条提示'));

  // File tree root & classified subfolders
  const [rootNode] = h.app.fileChildren();
  assert.equal(rootNode.label, 'ip_rtl');
  assert.equal(rootNode.contextValue, 'fpgaWorkbench.project');
  assert.equal(rootNode.description, '非工程 · ip_rtl');
  assert.equal(rootNode.iconPath.id, 'folder-library');
  assert.ok(rootNode.tooltip.includes(`非工程模式：${subDir}`));
  assert.ok(rootNode.tooltip.includes(`\n入口文件：${entry}`));
  assert.ok(rootNode.tooltip.includes('工作区 → 目录：ip_rtl'));

  const categories = h.app.fileChildren(rootNode);
  assert.deepEqual(categories.map(c => c.label), ['设计源码', '头文件', '仿真源码', '约束文件']);
  const designItems = h.app.fileChildren(categories[0]);
  assert.equal(designItems[0].label, 'sub');
  assert.equal(designItems[1].label, 'top.v');
  assert.equal(h.app.fileChildren(designItems[0])[0].label, 'leaf.v');

  // When root equals workspace folder, description is '非工程模式'
  h.vscode.workspace.workspaceFolders = [{ name: 'ip_rtl', uri: h.vscode.Uri.file(subDir) }];
  const [sameWsRoot] = h.app.fileChildren();
  assert.equal(sameWsRoot.description, '非工程模式');
  assert.ok(sameWsRoot.tooltip.includes('工作区 → 目录：.'));

  // chooseFileset informs without reload
  const loadCountBeforeFileset = h.loadCalls.length;
  await h.app.chooseFileset();
  assert.equal(h.loadCalls.length, loadCountBeforeFileset);
  assert.equal(h.infoMessages.at(-1), '非工程模式按目录自动归类源文件，无需切换文件集。');

  // info() logs nonproject metadata
  h.logs.length = 0;
  await h.app.info();
  const infoText = h.logs.join('\n');
  assert.match(infoText, /模式：非工程模式（源文件入口）/);
  assert.match(infoText, new RegExp(`扫描范围：${subDir.replace(/\\/g, '\\\\')}`));
  assert.match(infoText, new RegExp(`入口文件：${entry.replace(/\\/g, '\\\\')}`));
  assert.match(infoText, /工作区 ip_rtl → 目录：\./);

  // navigate() empty target message in nonproject mode
  h.vscode.window.activeTextEditor = {
    document: { uri: h.vscode.Uri.file(entry), getText: () => h.syntheticFiles.get(canonical(entry)), offsetAt: () => 0 },
    selection: { active: new h.vscode.Position(0, 0) },
  };
  await h.app.navigate(false);
  assert.equal(h.infoMessages.at(-1), '当前目录中没有找到定义。请检查源码文件、宏定义和 include 路径。');

  // restore() when path is missing logs updated message
  await h.app.closeProject();
  assert.equal(h.app.project, undefined);
  assert.equal(h.contexts.get('fpgaWorkbench.hasProject'), false);

  h.state.set('project', { absolutePath: entry });
  h.missingAccessPaths = new Set([canonical(entry)]);
  h.logs.length = 0;
  await h.app.restore();
  assert.equal(h.logs.at(-1), '保存的工程或源码路径不存在，请重新选择。');

  // restore() succeeds when accessible
  h.missingAccessPaths.clear();
  await h.app.restore();
  assert.equal(h.app.project.projectType, 'nonproject');
  assert.equal(canonical(h.app.project.entryFile), canonical(entry));
});

test('non-project watchers reload on structural add/delete, ignore skipped and excludeDirs, and incrementally update member HDL edits', timeout, async t => {
  const ws = path.resolve('synthetic-nonproject', 'workspace');
  const root = path.join(ws, 'watch_proj');
  const outsideInc = path.join(ws, 'ext_inc');
  const h = harness(t, { semantic: true, workspaceFolders: [ws], extraIncludeDirs: [outsideInc], excludeDirs: ['backup', 'sim/wave'] });
  const entryFile = path.join(root, 'top.v');
  const subFile = path.join(root, 'rtl', 'sub.v');

  h.syntheticFiles.set(canonical(entryFile), 'module top; sub u0(); endmodule\n');
  h.syntheticFiles.set(canonical(subFile), 'module sub; endmodule\n');

  h.mockLoad = async target => ({
    projectType: 'nonproject',
    nonProjectMode: 'file',
    entryFile,
    path: path.resolve(target),
    root,
    name: 'watch_proj',
    top: 'top',
    filesets: [{ name: '设计源码', type: 'DesignSrcs', top: 'top', srcSets: [] }],
    selectedFilesets: ['设计源码'],
    files: [
      { path: entryFile, rawPath: 'top.v', fileset: '设计源码', type: 'Verilog', exists: true, enabled: true, selected: true },
      { path: subFile, rawPath: 'rtl/sub.v', fileset: '设计源码', type: 'Verilog', exists: true, enabled: true, selected: true },
    ],
    sourceFiles: [entryFile, subFile],
    ipReferences: [],
    includeSimulation: true,
    includeDirs: [root, outsideInc],
    defines: [],
    warnings: [],
  });

  await h.app.openNonProject(h.vscode.Uri.file(entryFile));
  const watchers = h.liveWatchers();
  assert.equal(watchers.length, 2);
  assert.equal(canonical(watchers[0].pattern.base), canonical(root));
  assert.equal(watchers[0].pattern.pattern, '**/*.{cst,fdc,lpf,ndc,pdc,prf,qsf,sdc,sv,svh,v,vh,vhd,vhdl,xdc}');
  assert.equal(canonical(watchers[1].pattern.base), canonical(outsideInc));
  assert.equal(watchers[1].pattern.pattern, '*.{sv,svh,v,vh,vhd,vhdl}');

  const rootWatcher = watchers[0];

  // Modify existing entryFile (type === 2) -> incremental update, NO refreshTimer
  const revBefore = h.app.sourceRevision;
  h.syntheticFiles.set(canonical(entryFile), 'module top; wire sig_new; sub u0(); endmodule\n');
  rootWatcher.change.fire(h.vscode.Uri.file(entryFile));
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(h.app.sourceRevision > revBefore);
  assert.equal(h.backendChanges.length, 1);
  assert.equal(h.backendChanges[0][1], 2);
  assert.equal(h.app.refreshTimer, undefined, 'modifying entryFile must stay incremental without full reload');
  assert.equal(h.starts.length, 1);

  // Ignored dirs and non-HDL extensions do NOT schedule refresh
  for (const ignored of [
    path.join(root, '.git', 'temp.v'),
    path.join(root, 'node_modules', 'pkg', 'a.sv'),
    path.join(root, 'xsim.dir', 'work', 'snap.v'),
    path.join(root, 'proj.runs', 'synth_1', 'gen.v'),
    path.join(root, 'demo_tcr.dir', 'tmp.vhd'),
    path.join(root, 'syntmp', 'out.v'),
    path.join(root, 'backup', 'old.v'),
    path.join(root, 'sim', 'wave', 'dump.v'),
    path.join(root, 'notes.txt'),
  ]) {
    rootWatcher.create.fire(h.vscode.Uri.file(ignored));
    rootWatcher.delete.fire(h.vscode.Uri.file(ignored));
  }
  assert.equal(h.app.refreshTimer, undefined);

  // Creating a new .v inside root schedules refresh
  rootWatcher.create.fire(h.vscode.Uri.file(path.join(root, 'rtl', 'added.v')));
  assert.notEqual(h.app.refreshTimer, undefined);

  // Deleting an HDL/constraint file inside root also schedules refresh
  clearTimeout(h.app.refreshTimer);
  h.app.refreshTimer = undefined;
  rootWatcher.delete.fire(h.vscode.Uri.file(path.join(root, 'constr', 'pins.xdc')));
  assert.notEqual(h.app.refreshTimer, undefined);
});

test('non-project end-to-end with real loadProject supports hierarchy and cross-file signal navigation', timeout, async t => {
  const scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'fpga-nonproj-e2e-'));
  t.after(async () => { await fsp.rm(scratch, { recursive: true, force: true }); });

  await fsp.mkdir(path.join(scratch, 'rtl'), { recursive: true });
  await fsp.mkdir(path.join(scratch, 'inc'), { recursive: true });
  await fsp.mkdir(path.join(scratch, 'sim'), { recursive: true });
  await fsp.mkdir(path.join(scratch, 'constr'), { recursive: true });
  await fsp.mkdir(path.join(scratch, '.git'), { recursive: true });

  const topFile = path.join(scratch, 'rtl', 'top.v');
  const subFile = path.join(scratch, 'rtl', 'sub.v');
  const hdrFile = path.join(scratch, 'inc', 'defs.vh');
  const simFile = path.join(scratch, 'sim', 'tb_top.v');
  const xdcFile = path.join(scratch, 'constr', 'board.xdc');
  const ignoredFile = path.join(scratch, '.git', 'scratch.v');

  const topSrc = [
    '`include "defs.vh"',
    'module top(input wire sys_clk, output wire done);',
    '  wire bus_sig;',
    '  sub u_sub(.clk(sys_clk), .q(bus_sig));',
    '  assign done = bus_sig;',
    'endmodule',
    '',
  ].join('\n');
  const subSrc = [
    'module sub(input wire clk, output wire q);',
    '  wire local_w;',
    '  assign local_w = clk;',
    '  assign q = local_w;',
    'endmodule',
    '',
  ].join('\n');

  await fsp.writeFile(topFile, topSrc, 'utf8');
  await fsp.writeFile(subFile, subSrc, 'utf8');
  await fsp.writeFile(hdrFile, '`define WIDTH 8\n', 'utf8');
  await fsp.writeFile(simFile, 'module tb_top; reg c; wire d; top u_dut(.sys_clk(c), .done(d)); endmodule\n', 'utf8');
  await fsp.writeFile(xdcFile, 'set_property PACKAGE_PIN B2 [get_ports sys_clk]\n', 'utf8');
  await fsp.writeFile(ignoredFile, 'module ignored_mod; endmodule\n', 'utf8');

  const h = harness(t, { realFs: true, workspaceFolders: [scratch] });
  await h.commands.get('fpgaWorkbench.openNonProject')(h.vscode.Uri.file(scratch));

  assert.equal(h.app.project.projectType, 'nonproject');
  assert.equal(h.app.project.nonProjectMode, 'directory');
  assert.equal(h.app.project.top, 'tb_top');
  assert.ok(h.app.members.has(canonical(topFile)));
  assert.ok(h.app.members.has(canonical(subFile)));
  assert.ok(h.app.members.has(canonical(hdrFile)));
  assert.ok(h.app.members.has(canonical(simFile)));
  assert.equal(h.app.members.has(canonical(ignoredFile)), false);

  const [rootNode] = h.app.fileChildren();
  const categories = h.app.fileChildren(rootNode);
  assert.deepEqual(categories.map(c => c.label), ['设计源码', '头文件', '仿真源码', '约束文件']);

  // Hierarchy navigation: tb_top -> u_dut : top -> u_sub : sub
  const hierRoots = await h.app.hierChildren();
  assert.equal(hierRoots.length, 1);
  assert.equal(hierRoots[0].label, 'tb_top');
  const topNodes = await h.app.hierChildren(hierRoots[0]);
  assert.equal(topNodes[0].label, 'u_dut : top');
  const subNodes = await h.app.hierChildren(topNodes[0]);
  assert.equal(subNodes[0].label, 'u_sub : sub');

  // Signal definitions, peekDefinitions, and references inside sub.v
  const subDoc = {
    uri: h.vscode.Uri.file(subFile),
    getText: () => subSrc,
    offsetAt: pos => h.app.offset(subSrc, pos),
  };
  const clkOffset = subSrc.indexOf('clk;');
  const clkPos = h.app.position(subSrc, clkOffset);
  const defs = await h.app.definitions(subDoc, clkPos);
  assert.ok(defs.some(loc => canonical(loc.uri.fsPath) === canonical(subFile)));
  assert.ok(defs.some(loc => canonical(loc.uri.fsPath) === canonical(topFile)), 'port definition resolves parent named-port connection');

  const peeked = await h.app.peekDefinitions(subDoc, clkPos);
  assert.ok(peeked.some(loc => canonical(loc.uri.fsPath) === canonical(subFile)));
  assert.ok(peeked.some(loc => {
    if (canonical(loc.uri.fsPath) !== canonical(topFile)) return false;
    return topSrc.slice(h.app.offset(topSrc, loc.range.start), h.app.offset(topSrc, loc.range.end)) === 'sys_clk';
  }), 'peekDefinitions resolves upper connected expression sys_clk');

  const refs = await h.app.references(subDoc, clkPos, true);
  assert.ok(refs.some(loc => canonical(loc.uri.fsPath) === canonical(subFile)));
  assert.ok(refs.some(loc => canonical(loc.uri.fsPath) === canonical(topFile)));

  // Also test file-entry nonproject mode on top.v (default scope = rtl/), then expand scope via setNonProjectScope to workspace root without creating .vscode
  await h.commands.get('fpgaWorkbench.openNonProject')(h.vscode.Uri.file(topFile));
  assert.equal(h.app.project.projectType, 'nonproject');
  assert.equal(h.app.project.nonProjectMode, 'file');
  assert.equal(canonical(h.app.project.entryFile), canonical(topFile));
  assert.equal(canonical(h.app.project.root), canonical(path.join(scratch, 'rtl')));
  assert.equal(canonical(h.app.project.boundaryRoot), canonical(scratch));
  assert.equal(h.app.members.has(canonical(simFile)), false, 'file entry defaults to current file directory only');
  assert.equal(h.contexts.get('fpgaWorkbench.nonProject'), true);

  // setNonProjectScope enumerates rtl -> scratch (never above scratch), expands to scratch, restores scope, and leaves no .vscode
  h.quickPick = async items => {
    const scopeItems = items.filter(i => i.action === 'scope');
    assert.deepEqual(
      Array.from(scopeItems, i => canonical(i.target)),
      [canonical(path.join(scratch, 'rtl')), canonical(scratch)]
    );
    assert.ok(scopeItems[0].description.includes('当前范围'));
    assert.ok(scopeItems[0].description.includes('当前文件目录'));
    assert.ok(scopeItems[1].description.includes('打开的本目录（最大范围）'));
    return scopeItems[1];
  };
  await h.commands.get('fpgaWorkbench.setNonProjectScope')();
  assert.deepEqual(h.errors, []);
  assert.equal(canonical(h.app.project.root), canonical(scratch));
  assert.equal(canonical(h.app.project.entryFile), canonical(topFile));
  assert.ok(h.app.members.has(canonical(simFile)), 'expanding scope to workspace root indexes sibling sim/ dir');
  assert.equal(h.state.get('project').scopeRelativePath, '');

  // Out-of-bounds pickSubdir in setNonProjectScope is rejected
  const rootBeforeReject = h.app.project.root;
  h.quickPick = async items => items.find(i => i.action === 'pickSubdir');
  h.openDialog = async () => [h.vscode.Uri.file(path.dirname(scratch))];
  await h.commands.get('fpgaWorkbench.setNonProjectScope')();
  assert.equal(canonical(h.app.project.root), canonical(rootBeforeReject));

  // restore() keeps expanded scopeRelativePath
  const savedProject = h.state.get('project');
  await h.app.closeProject();
  assert.equal(h.contexts.get('fpgaWorkbench.nonProject'), false);
  h.state.set('project', savedProject);
  await h.app.restore();
  assert.equal(canonical(h.app.project.root), canonical(scratch));
  assert.equal(canonical(h.app.project.entryFile), canonical(topFile));

  // Changing nonProject.excludeDirs config triggers scheduleRefresh()
  h.events.configuration.fire({ affectsConfiguration: s => s === 'fpgaWorkbench.nonProject.excludeDirs' });
  assert.notEqual(h.app.refreshTimer, undefined);
  clearTimeout(h.app.refreshTimer);
  h.app.refreshTimer = undefined;

  // Verify no .vscode folder was ever created in the opened workspace directory
  assert.equal(fs.existsSync(path.join(scratch, '.vscode')), false);
});

test('non-project load reads each HDL source file exactly once and infers top via HdlIndex', timeout, async t => {
  const scratch = await fsp.mkdtemp(path.join(os.tmpdir(), 'fpga-nonproj-readonce-'));
  t.after(async () => { await fsp.rm(scratch, { recursive: true, force: true }); });

  await fsp.mkdir(path.join(scratch, 'rtl'), { recursive: true });
  const topFile = path.join(scratch, 'rtl', 'top.v');
  const midFile = path.join(scratch, 'rtl', 'mid.sv');
  const leafFile = path.join(scratch, 'rtl', 'leaf.vhd');

  await fsp.writeFile(topFile, 'module top(input wire clk);\n  mid u_mid(.clk(clk));\nendmodule\n', 'utf8');
  await fsp.writeFile(midFile, 'module mid(input logic clk);\n  leaf u_leaf(.clk(clk));\nendmodule\n', 'utf8');
  await fsp.writeFile(leafFile, 'library ieee;\nentity leaf is port (clk : in bit); end entity;\narchitecture rtl of leaf is begin end architecture;\n', 'utf8');

  const diskReadCounts = new Map();
  const extReadCounts = new Map();
  const origReadFile = fsp.readFile;
  fsp.readFile = async function patchedReadFile(target, ...rest) {
    if (typeof target === 'string' && canonical(target).startsWith(canonical(scratch))) {
      const k = canonical(target);
      diskReadCounts.set(k, (diskReadCounts.get(k) || 0) + 1);
    }
    return origReadFile.call(this, target, ...rest);
  };
  t.after(() => { fsp.readFile = origReadFile; });

  const h = harness(t, { realFs: true, workspaceFolders: [scratch] });
  const origRead = h.read;
  h.read = async (file, ...args) => {
    const k = canonical(file);
    extReadCounts.set(k, (extReadCounts.get(k) || 0) + 1);
    return origRead(file, ...args);
  };

  await h.app.openNonProject(h.vscode.Uri.file(scratch));

  assert.equal(h.app.project.top, 'top');
  assert.equal(h.app.project.filesets.find(s => /^(designsrcs|design)$/i.test(s.type))?.top, 'top');
  for (const file of [topFile, midFile, leafFile]) {
    const k = canonical(file);
    assert.equal(extReadCounts.get(k), 1, `extension readSource should read ${path.basename(file)} exactly once`);
    assert.equal(diskReadCounts.get(k), 1, `disk readFile should read ${path.basename(file)} exactly once`);
  }
});
