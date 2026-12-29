'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const indexer = require('../src/indexer');

const extensionSource = fs.readFileSync(path.join(__dirname, '../src/extension.js'), 'utf8');
const timeout = { timeout: 4000 };

class Emitter {
  constructor() { this.listeners = new Set(); this.disposed = false; }
  event = listener => {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  };
  fire(value) { if (!this.disposed) for (const listener of this.listeners) listener(value); }
  dispose() { this.disposed = true; this.listeners.clear(); }
}

function positionAt(text, offset) {
  const before = text.slice(0, offset);
  const lines = before.split('\n');
  return { line: lines.length - 1, character: lines.at(-1).length };
}

function offsetAt(text, pos) {
  let off = 0;
  for (let i = 0; i < pos.line; i++) {
    const idx = text.indexOf('\n', off);
    if (idx < 0) return text.length;
    off = idx + 1;
  }
  return Math.min(text.length, off + pos.character);
}

function createHarness(t, initialConfig = {}) {
  const configValues = new Map(Object.entries({
    watchFiles: true,
    'constraints.portCodeLens': false,
    'diagnostics.slang': 'off',
    'minimap.sectionHeaderFontSize': 12,
    ...initialConfig,
  }));
  const configInspected = new Map();
  const configUpdates = [];
  const langConfigGlobal = new Map();
  const langConfigWorkspace = new Map();
  const langConfigUpdates = [];
  const globalState = new Map();

  const h = {
    state: new Map(),
    contexts: new Map(),
    commands: new Map(),
    watchers: [],
    timers: new Map(),
    timerId: 0,
    logs: [],
    errors: [],
    starts: [],
    loads: [],
    files: new Map(),
    diagnosticsData: [],
    slangHoverResult: null,
    slangHoverCalls: 0,
    codeLensChangeCount: 0,
    quickPickResult: undefined,
    quickPickItems: undefined,
    configValues,
    configInspected,
    configUpdates,
    langConfigGlobal,
    langConfigWorkspace,
    langConfigUpdates,
    globalState,
    diagnosticCollections: new Map(),
    lintSlangSnapshots: [],
    syncedExternalDocs: [],
    liveDiagFlags: [],
  };

  const disposable = () => ({ disposed: false, dispose() { this.disposed = true; } });
  const uri = file => ({
    scheme: 'file',
    fsPath: path.resolve(file),
    toString() { return pathToFileURL(this.fsPath).href; },
  });

  const makeDoc = (filePath, getTextFn) => {
    const full = path.resolve(filePath);
    const getText = typeof getTextFn === 'function' ? getTextFn : () => h.files.get(full) ?? '';
    return {
      uri: uri(full),
      getText,
      offsetAt: pos => offsetAt(getText(), pos),
      positionAt: off => positionAt(getText(), off),
    };
  };
  h.makeDoc = makeDoc;

  class Backend {
    constructor() {
      this.running = false;
      this.status = 'idle';
      this.diagnosticsCounts = { errors: 0, warnings: 0 };
    }
    async start(options) {
      h.starts.push(options.project.name);
      this.onChange = options.onChange;
      this.onDiagnostics = options.onDiagnostics;
      h.backend = this;
      this.running = Boolean(h.enableBackend);
      this.status = this.running ? 'running' : '结构索引';
      return this.running;
    }
    async stop() { this.running = false; this.status = 'stopped'; }
    definitions() { return []; }
    parentConnections() { return []; }
    references() { return []; }
    hierarchy() { return []; }
    instancePaths() { return []; }
    async hover(doc, pos, token) {
      h.slangHoverCalls++;
      return typeof h.slangHoverResult === 'function' ? h.slangHoverResult(doc, pos, token) : h.slangHoverResult;
    }
    getDiagnostics() {
      return h.diagnosticsData;
    }
    setLiveDiagnostics(flag) {
      h.liveDiagFlags.push(flag);
    }
    syncExternalDocument(doc) {
      h.syncedExternalDocs.push(doc?.uri?.fsPath);
      return true;
    }
    async changed() {}
    async showHierarchy() {}
  }

  const events = Object.fromEntries([
    'change', 'open', 'close', 'save', 'configuration', 'folders', 'activeEditor', 'selection', 'hierVisibility',
  ].map(name => [name, new Emitter()]));
  h.events = events;

  const workspaceRoot = uri(path.resolve('synthetic-v030', 'workspace'));
  const vscode = {
    Uri: {
      file: uri,
      parse: value => {
        const parsed = new URL(value);
        return {
          scheme: parsed.protocol.slice(0, -1),
          path: parsed.pathname,
          toString: () => value,
        };
      },
    },
    EventEmitter: Emitter,
    TreeItem: class { constructor(label, collapsibleState) { this.label = label; this.collapsibleState = collapsibleState; } },
    ThemeIcon: class { constructor(id) { this.id = id; } },
    Position: class { constructor(line, character) { this.line = line; this.character = character; } },
    Range: class { constructor(start, end) { this.start = start; this.end = end; } },
    Location: class { constructor(locationUri, range) { this.uri = locationUri; this.range = range; } },
    MarkdownString: class { constructor(value = '') { this.value = value; this.isTrusted = false; } },
    Hover: class { constructor(contents, range) { this.contents = contents; this.range = range; } },
    CodeLens: class { constructor(range, command) { Object.assign(this, { range, command }); } },
    Diagnostic: class { constructor(range, message, severity) { Object.assign(this, { range, message, severity }); } },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    DiagnosticTag: { Unnecessary: 1, Deprecated: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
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
      visibleTextEditors: [],
      onDidChangeActiveTextEditor: events.activeEditor.event,
      onDidChangeTextEditorSelection: events.selection.event,
      createOutputChannel: () => ({ ...disposable(), appendLine: line => h.logs.push(line), show() {} }),
      createStatusBarItem: () => ({ ...disposable(), show() {} }),
      createTreeView: (id, options) => ({
        ...disposable(), id, options, visible: true, selection: [],
        onDidChangeVisibility: events.hierVisibility.event,
        reveal: async () => {},
      }),
      withProgress: async (_options, action) => action(),
      showOpenDialog: async () => undefined,
      showQuickPick: async items => {
        h.quickPickItems = items;
        return typeof h.quickPickResult === 'function' ? h.quickPickResult(items) : h.quickPickResult;
      },
      showSaveDialog: async () => undefined,
      showTextDocument: async () => {},
      showErrorMessage: message => h.errors.push(message),
      showInformationMessage: message => h.logs.push(message),
    },
    workspace: {
      registerTextDocumentContentProvider: () => disposable(),
      textDocuments: [],
      workspaceFolders: [{ name: 'workspace', uri: workspaceRoot }],
      getWorkspaceFolder: () => undefined,
      getConfiguration: (section, scope) => {
        if (section === 'editor.minimap' && scope?.languageId) {
          const langId = scope.languageId;
          const getMap = target => target === 2 ? langConfigWorkspace : langConfigGlobal;
          const langKey = name => `${langId}:${name}`;
          return {
            get: (name, fallback) => {
              const k = langKey(name);
              if (langConfigWorkspace.has(k)) return langConfigWorkspace.get(k);
              if (langConfigGlobal.has(k)) return langConfigGlobal.get(k);
              return fallback;
            },
            inspect: name => {
              const k = langKey(name);
              return {
                globalLanguageValue: langConfigGlobal.get(k),
                workspaceLanguageValue: langConfigWorkspace.get(k),
              };
            },
            update: async (name, value, target, overrideInLanguage) => {
              langConfigUpdates.push({ section, languageId: langId, name, value, target, overrideInLanguage });
              const map = getMap(target);
              const k = langKey(name);
              if (value === undefined) map.delete(k);
              else map.set(k, value);
            },
          };
        }
        return {
          get: (name, fallback) => configValues.has(name) ? configValues.get(name) : fallback,
          inspect: name => configInspected.get(name),
          update: async (name, value, target) => {
            configUpdates.push({ name, value, target });
            configValues.set(name, value);
          },
        };
      },
      onDidChangeTextDocument: events.change.event,
      onDidOpenTextDocument: events.open.event,
      onDidCloseTextDocument: events.close.event,
      onDidSaveTextDocument: events.save.event,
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
      fs: { writeFile: async () => {} },
    },
    languages: {
      registerDefinitionProvider: (selector, provider) => {
        if (selector?.scheme === 'fpga-candidates') h.candidateDefinitionProvider = provider;
        else if (Array.isArray(selector) && selector.some(s => /\bxdc\b/i.test(s?.pattern || ''))) h.constraintDefinitionProvider = provider;
        else { h.definitionSelector = selector; h.definitionProvider = provider; }
        return disposable();
      },
      registerHoverProvider: (selector, provider) => {
        if (Array.isArray(selector) && selector.some(s => /\bxdc\b/i.test(s?.pattern || ''))) h.constraintHoverProvider = provider;
        else h.hoverProvider = provider;
        return disposable();
      },
      registerCodeLensProvider: (selector, provider) => {
        if (selector?.scheme === 'fpga-candidates') h.candidateLensProvider = provider;
        else {
          h.portCodeLensProvider = provider;
          provider.onDidChangeCodeLenses?.(() => { h.codeLensChangeCount++; });
        }
        return disposable();
      },
      registerReferenceProvider: (_selector, provider) => { h.referenceProvider = provider; return disposable(); },
      registerDocumentSymbolProvider: (_selector, provider) => { h.symbolProvider = provider; return disposable(); },
      createDiagnosticCollection: name => {
        const entries = new Map();
        const col = {
          ...disposable(),
          name,
          entries,
          setCount: 0,
          deleteCount: 0,
          clearCount: 0,
          set: (u, diags) => { col.setCount++; entries.set(u.toString(), diags); },
          delete: u => { col.deleteCount++; entries.delete(u.toString()); },
          clear: () => { col.clearCount++; entries.clear(); },
        };
        h.diagnosticCollections.set(name, col);
        return col;
      },
    },
    commands: {
      registerCommand: (name, callback) => { h.commands.set(name, callback); return disposable(); },
      executeCommand: async (name, ...args) => {
        if (name === 'setContext') h.contexts.set(args[0], args[1]);
        else if (h.commands.has(name)) return h.commands.get(name)(...args);
      },
    },
  };
  h.vscode = vscode;

  const context = {
    subscriptions: [],
    extensionPath: path.resolve(__dirname, '..'),
    globalStorageUri: uri(path.resolve('synthetic-v030', 'storage')),
    globalState: {
      get: (name, fallback) => globalState.has(name) ? globalState.get(name) : fallback,
      update: async (name, value) => { if (value === undefined) globalState.delete(name); else globalState.set(name, value); },
    },
    workspaceState: {
      get: name => h.state.get(name),
      update: async (name, value) => { if (value === undefined) h.state.delete(name); else h.state.set(name, value); },
    },
  };

  h.projectData = undefined;
  const imports = {
    vscode,
    'node:path': path,
    'node:fs/promises': { access: async () => {} },
    './xpr': {
      loadProject: async target => { h.loads.push(target); return h.projectData; },
      filelist: () => '// synthetic\n',
    },
    './candidates': require('../src/candidates'),
    './indexer': indexer,
    './slang': { SlangBackend: Backend },
    './encoding': {
      readSource: async file => {
        const resolved = path.resolve(file);
        if (!h.files.has(resolved)) throw new Error(`Missing synthetic file: ${resolved}`);
        return h.files.get(resolved);
      },
    },
    './project-tree': require('../src/project-tree'),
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
    './lint-view': { LintView: class {
      update() {}
      updateSlang(snap) { h.lintSlangSnapshots.push(snap); }
      dispose() {}
    } },
    './linting': {
      HdlLinter: class {
        dispose() {} projectChanged() {} reset() {} run() {} showOutput() {}
        setEnabled() {} configure() {} selectTool() {} selectManualTool() {}
      },
    },
  };

  const mod = { exports: {} };
  // Enforce zero new require(...) targets in src/extension.js.
  vm.runInNewContext(extensionSource, {
    module: mod,
    exports: mod.exports,
    process: { platform: process.platform },
    Buffer,
    URL,
    require: name => {
      if (!(name in imports)) throw new Error(`Unexpected require in extension.js: ${name}`);
      return imports[name];
    },
    setTimeout: (cb, delay) => { const id = ++h.timerId; h.timers.set(id, { cb, delay }); return id; },
    clearTimeout: id => h.timers.delete(id),
  }, { filename: 'extension.js' });

  const activated = mod.exports.activate(context);
  h.activated = activated;
  h.app = activated.workbench;
  h.cursorGuides = activated.cursorGuides;
  h.fireConfig = key => events.configuration.fire({
    affectsConfiguration: name => name === key || name === `fpgaWorkbench.${key}`,
  });
  h.flushRefreshTimers = () => {
    for (const [id, entry] of [...h.timers.entries()]) {
      if (entry.delay === 600) { h.timers.delete(id); entry.cb(); }
    }
  };
  t.after(async () => {
    await h.app.dispose();
    for (const sub of context.subscriptions) sub.dispose();
  });
  return h;
}

test('HDL hover merges slangHover, parentLinks, top-port constraints, VHDL structural hover, and respects hover.enabled', timeout, async t => {
  const h = createHarness(t);
  const root = path.resolve('synthetic-v030', 'hover_proj');
  const xpr = path.join(root, 'hover_proj.xpr');
  const topFile = path.join(root, 'top_mod.sv');
  const leafFile = path.join(root, 'leaf_mod.sv');
  const xdcFile = path.join(root, 'pins.xdc');

  const topText = [
    'module top_mod(',
    '  input  logic sys_clk,',
    '  output logic [3:0] led_bus',
    ');',
    '  logic [3:0] internal_bus;',
    '  leaf_mod u_leaf(',
    '    .clk_i(sys_clk),',
    '    .data_o(internal_bus)',
    '  );',
    '  assign led_bus = internal_bus;',
    'endmodule',
  ].join('\n');
  const leafText = [
    'module leaf_mod(',
    '  input  logic clk_i,',
    '  output logic [3:0] data_o',
    ');',
    '  assign data_o = {4{clk_i}};',
    'endmodule',
  ].join('\n');
  const xdcText = [
    'set_property PACKAGE_PIN A1 [get_ports sys_clk]',
    'set_property IOSTANDARD LVCMOS33 [get_ports sys_clk]',
    'create_clock -period 10 -name clk_100 [get_ports sys_clk]',
  ].join('\n');

  h.files.set(topFile, topText);
  h.files.set(leafFile, leafText);
  h.files.set(xdcFile, xdcText);
  h.enableBackend = true;
  h.slangHoverResult = { markdown: '```systemverilog\ninput logic sys_clk\n```' };
  h.projectData = {
    path: xpr, root, name: 'hover_proj', top: 'top_mod', warnings: [],
    sourceFiles: [topFile, leafFile], includeDirs: [], defines: [],
    filesets: [{ name: 'sources_1', type: 'DesignSrcs' }, { name: 'constrs_1', type: 'Constrs' }],
    files: [
      { path: topFile, fileset: 'sources_1', exists: true, enabled: true },
      { path: leafFile, fileset: 'sources_1', exists: true, enabled: true },
      { path: xdcFile, fileset: 'constrs_1', exists: true, enabled: true },
    ],
  };

  await h.app.load(xpr);

  // 0. Default hover.enabled is false out of the box (no config key set).
  const topDoc = h.makeDoc(topFile);
  const clkPos = positionAt(topText, topText.indexOf('sys_clk'));
  assert.equal(await h.hoverProvider.provideHover(topDoc, clkPos), null);

  // 1. Enabling hover.enabled shows slangHover + constraint markdown on top-module port.
  h.configValues.set('hover.enabled', true);
  const topHover = await h.hoverProvider.provideHover(topDoc, clkPos);
  assert.ok(topHover, 'expected hover on top port');
  assert.equal(topHover.contents.isTrusted, true);
  assert.match(topHover.contents.value, /input logic sys_clk/);
  assert.match(topHover.contents.value, /管脚与时序约束/);
  assert.match(topHover.contents.value, /A1/);
  assert.match(topHover.contents.value, /100 MHz/);
  assert.ok(h.slangHoverCalls >= 1, 'should query slang backend hover for SV');

  // 2. Child-module port hover includes parentLinks (and NOT top-port constraints).
  h.enableBackend = false;
  h.backend.running = false;
  const leafDoc = h.makeDoc(leafFile);
  const leafPos = positionAt(leafText, leafText.indexOf('clk_i'));
  const leafHover = await h.hoverProvider.provideHover(leafDoc, leafPos);
  assert.ok(leafHover, 'expected hover on child port');
  assert.match(leafHover.contents.value, /上层连接/);
  assert.match(leafHover.contents.value, /sys_clk/);
  assert.doesNotMatch(leafHover.contents.value, /管脚与时序约束/);

  // 3. Disabling hover.enabled returns null immediately.
  h.configValues.set('hover.enabled', false);
  assert.equal(await h.hoverProvider.provideHover(topDoc, clkPos), null);

  // 4. VHDL structural hover matches constraint case-insensitively.
  h.configValues.set('hover.enabled', true);
  const vhdlTop = path.join(root, 'vhdl_top.vhd');
  const lpfFile = path.join(root, 'board.lpf');
  const vhdlText = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity Vhdl_Top is',
    '  port (',
    '    Sys_Clk : in std_logic',
    '  );',
    'end entity Vhdl_Top;',
  ].join('\n');
  const lpfText = 'LOCATE COMP "sys_clk" SITE "C4";\nIOBUF PORT "sys_clk" IO_TYPE=LVCMOS33;\n';
  h.files.set(vhdlTop, vhdlText);
  h.files.set(lpfFile, lpfText);
  h.projectData = {
    path: path.join(root, 'vhdl.ldf'), root, name: 'vhdl_proj', top: 'vhdl_top',
    lpfPath: lpfFile, warnings: [],
    sourceFiles: [vhdlTop], includeDirs: [], defines: [],
    filesets: [{ name: 'sources_1', type: 'DesignSrcs' }],
    files: [
      { path: vhdlTop, fileset: 'sources_1', exists: true, enabled: true },
      { path: lpfFile, fileset: 'constrs_1', exists: true, enabled: true },
    ],
  };
  await h.app.load(h.projectData.path);
  const vhdlDoc = h.makeDoc(vhdlTop);
  const vhdlPos = positionAt(vhdlText, vhdlText.indexOf('Sys_Clk'));
  const vhdlHover = await h.hoverProvider.provideHover(vhdlDoc, vhdlPos);
  assert.ok(vhdlHover, 'expected VHDL structural hover');
  assert.match(vhdlHover.contents.value, /```vhdl/);
  assert.match(vhdlHover.contents.value, /C4/);
});

test('constraint files support definition jump, hover, and incremental updates without backend restart', timeout, async t => {
  const h = createHarness(t);
  const root = path.resolve('synthetic-v030', 'constr_proj');
  const xpr = path.join(root, 'constr_proj.xpr');
  const topFile = path.join(root, 'top_io.v');
  const xdcFile = path.join(root, 'pins.xdc');
  const sdcFile = path.join(root, 'timing.sdc');
  const lpfFile = path.join(root, 'board.lpf');
  const pdcFile = path.join(root, 'io.pdc');

  const topText = [
    'module top_io(',
    '  input wire clk_in,',
    '  output wire [1:0] led_out',
    ');',
    'endmodule',
  ].join('\n');
  let xdcText = 'set_property PACKAGE_PIN B2 [get_ports clk_in]\n';
  const sdcText = 'create_clock -period 20 -name sdc_clk [get_ports clk_in]\n';
  const lpfText = 'LOCATE COMP "led_out[0]" SITE "D1";\n';
  const pdcText = 'set_io led_out[1] -pinname E2 -iostd LVCMOS18\n';

  h.files.set(topFile, topText);
  h.files.set(xdcFile, xdcText);
  h.files.set(sdcFile, sdcText);
  h.files.set(lpfFile, lpfText);
  h.files.set(pdcFile, pdcText);
  h.projectData = {
    path: xpr, root, name: 'constr_proj', top: 'top_io', lpfPath: lpfFile, pdcPath: pdcFile, warnings: [],
    sourceFiles: [topFile], includeDirs: [], defines: [],
    filesets: [{ name: 'sources_1', type: 'DesignSrcs' }],
    files: [
      { path: topFile, fileset: 'sources_1', exists: true, enabled: true },
      { path: xdcFile, fileset: 'constrs_1', exists: true, enabled: true },
      { path: sdcFile, fileset: 'constrs_1', exists: true, enabled: true },
      { path: path.join(root, 'disabled.xdc'), fileset: 'constrs_1', exists: true, enabled: false },
      { path: path.join(root, 'missing.xdc'), fileset: 'constrs_1', exists: false, enabled: true },
    ],
  };

  await h.app.load(xpr);
  assert.equal(h.starts.length, 1);
  assert.equal(h.app.constraints.size, 4, 'only enabled existing constraint files are indexed');
  assert.equal(h.app.members.size, 1, 'members stays HDL-only');

  // Default hover.enabled is false for constraint hover while definition jump still works.
  {
    const doc = h.makeDoc(xdcFile, () => xdcText);
    const pos = positionAt(xdcText, xdcText.indexOf('clk_in') + 1);
    assert.equal(h.constraintDefinitionProvider.provideDefinition(doc, pos).length, 1);
    assert.equal(h.constraintHoverProvider.provideHover(doc, pos), null);
  }
  h.configValues.set('hover.enabled', true);

  // Jump from each constraint format to top RTL port, and hover when hover.enabled is true.
  for (const [file, text, token] of [
    [xdcFile, xdcText, 'clk_in'],
    [sdcFile, sdcText, 'clk_in'],
    [lpfFile, lpfText, 'led_out[0]'],
    [pdcFile, pdcText, 'led_out[1]'],
  ]) {
    const doc = h.makeDoc(file, () => text);
    const pos = positionAt(text, text.indexOf(token) + 1);
    const defs = h.constraintDefinitionProvider.provideDefinition(doc, pos);
    assert.equal(defs.length, 1, `expected jump for ${path.basename(file)}`);
    assert.equal(defs[0].uri.fsPath, topFile);
    const hover = h.constraintHoverProvider.provideHover(doc, pos);
    assert.ok(hover, `expected constraint hover for ${path.basename(file)}`);
    assert.equal(hover.contents.isTrusted, true);
    assert.match(hover.contents.value, /command:fpgaWorkbench\.openLocation/);
  }

  // Incremental edit updates constraint index + fires CodeLens refresh without restarting backend.
  const lensBefore = h.codeLensChangeCount;
  let indexUpdates = 0;
  const origUpdate = h.app.index.update.bind(h.app.index);
  h.app.index.update = (...args) => { indexUpdates++; return origUpdate(...args); };

  xdcText = 'set_property PACKAGE_PIN H8 [get_ports clk_in]\n';
  const liveXdcDoc = h.makeDoc(xdcFile, () => xdcText);
  h.events.change.fire({ document: liveXdcDoc });
  h.flushRefreshTimers();

  assert.equal(indexUpdates, 0, 'constraint edits must not call index.update');
  assert.equal(h.starts.length, 1, 'constraint edits must not restart slang-server');
  assert.ok(h.codeLensChangeCount > lensBefore, 'constraint edits fire codeLensChange');
  assert.equal(h.app.constraints.constraintsForPort('clk_in').pins[0].pin, 'H8');

  // FileSystemWatcher modify event on tracked constraint file also updates incrementally without restart.
  h.files.set(xdcFile, 'set_property PACKAGE_PIN K9 [get_ports clk_in]\n');
  h.watchers[0].change.fire(h.vscode.Uri.file(xdcFile));
  await new Promise(resolve => setImmediate(resolve));
  h.flushRefreshTimers();
  assert.equal(h.starts.length, 1, 'watcher modify on constraint file must not restart slang-server');
  assert.equal(h.app.constraints.constraintsForPort('clk_in').pins[0].pin, 'K9');

  // Closing constraint document restores disk text without restarting backend.
  h.files.set(xdcFile, 'set_property PACKAGE_PIN M4 [get_ports clk_in]\n');
  await h.app.closedDocument(liveXdcDoc);
  assert.equal(h.starts.length, 1, 'closing constraint document must not restart slang-server');
  assert.equal(h.app.constraints.constraintsForPort('clk_in').pins[0].pin, 'M4');
});

test('top port CodeLens respects constraints.portCodeLens and emits jump command', timeout, async t => {
  const h = createHarness(t, { 'constraints.portCodeLens': false });
  const root = path.resolve('synthetic-v030', 'lens_proj');
  const xpr = path.join(root, 'lens_proj.xpr');
  const topFile = path.join(root, 'top_lens.v');
  const xdcFile = path.join(root, 'pins.xdc');

  const topText = 'module top_lens(input wire sys_clk, output wire done_o);\nendmodule\n';
  const xdcText = [
    'set_property PACKAGE_PIN A1 [get_ports sys_clk]',
    'set_property IOSTANDARD LVCMOS33 [get_ports sys_clk]',
    'create_clock -period 10 -name main_clk [get_ports sys_clk]',
  ].join('\n');
  h.files.set(topFile, topText);
  h.files.set(xdcFile, xdcText);
  h.projectData = {
    path: xpr, root, name: 'lens_proj', top: 'top_lens', warnings: [],
    sourceFiles: [topFile], includeDirs: [], defines: [],
    filesets: [{ name: 'sources_1', type: 'DesignSrcs' }],
    files: [
      { path: topFile, fileset: 'sources_1', exists: true, enabled: true },
      { path: xdcFile, fileset: 'constrs_1', exists: true, enabled: true },
    ],
  };

  await h.app.load(xpr);
  const topDoc = h.makeDoc(topFile);
  assert.equal(h.portCodeLensProvider.provideCodeLenses(topDoc).length, 0);

  const before = h.codeLensChangeCount;
  h.configValues.set('constraints.portCodeLens', true);
  h.fireConfig('constraints.portCodeLens');
  assert.ok(h.codeLensChangeCount > before);

  const lenses = h.portCodeLensProvider.provideCodeLenses(topDoc);
  assert.equal(lenses.length, 1);
  assert.equal(lenses[0].command.command, 'fpgaWorkbench.openLocation');
  assert.match(lenses[0].command.title, /A1/);
  assert.match(lenses[0].command.title, /LVCMOS33/);
  assert.match(lenses[0].command.title, /100 MHz/);
  assert.equal(lenses[0].command.arguments[0].path, xdcFile);
});

test('built-in slang diagnostics diff per-URI without clear(), default to activeFile with lastActiveHdlPath retention, suppress IP noise, sync LintView, and support standalone files', timeout, async t => {
  const h = createHarness(t, { 'diagnostics.slang': 'off' });
  const root = path.resolve('synthetic-v030', 'diag_proj');
  const xpr = path.join(root, 'diag_proj.xpr');
  const topFile = path.join(root, 'top_diag.sv');
  const siblingFile = path.join(root, 'sub_unit.sv');
  const stubFile = path.join(root, 'diag_proj.gen', 'sources_1', 'ip', 'clk_wiz_core', 'clk_wiz_core_stub.v');
  const outsideFile = path.join(root, 'other.sv');

  h.files.set(topFile, 'module top_diag(input logic clk);\nendmodule\n');
  h.files.set(siblingFile, 'module sub_unit(input logic clk);\nendmodule\n');
  h.files.set(stubFile, 'module clk_wiz_core(input clk_in1, output clk_out1);\nendmodule\n');
  h.projectData = {
    path: xpr, root, name: 'diag_proj', top: 'top_diag', warnings: [],
    sourceFiles: [topFile, siblingFile, stubFile], includeDirs: [], defines: [],
    ipNames: ['clk_wiz_core', 'unbuilt_fifo_ip'],
    ipReferences: [{ path: path.join(root, 'ip', 'unbuilt_fifo_ip.xci'), artifactPaths: [stubFile] }],
    filesets: [{ name: 'sources_1', type: 'DesignSrcs' }],
    files: [
      { path: topFile, fileset: 'sources_1', exists: true, enabled: true },
      { path: siblingFile, fileset: 'sources_1', exists: true, enabled: true },
      { path: stubFile, fileset: 'sources_1', exists: true, enabled: true, generated: true },
    ],
  };

  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } };
  h.diagnosticsData = [
    [pathToFileURL(topFile).href, [
      { severity: 1, message: 'undeclared signal', code: 'E01', range },
      { severity: 1, message: "unknown module 'unbuilt_fifo_ip'", code: 'E-IP', range },
      { severity: 2, message: 'unused port', code: 'W01', tags: [1], range },
    ]],
    [pathToFileURL(siblingFile).href, [
      { severity: 1, message: 'background sibling error', code: 'E02', range },
    ]],
    [pathToFileURL(stubFile).href, [
      { severity: 1, message: 'generated stub internal noise', code: 'E-STUB', range },
    ]],
    [pathToFileURL(outsideFile).href, [
      { severity: 1, message: 'should be filtered out', range },
    ]],
  ];

  h.enableBackend = true;
  const topDoc = h.makeDoc(topFile);
  const siblingDoc = h.makeDoc(siblingFile);
  h.vscode.window.activeTextEditor = { document: topDoc };
  h.vscode.window.visibleTextEditors = [{ document: topDoc }];

  await h.app.load(xpr);
  const col = h.diagnosticCollections.get('fpga-workbench-slang');
  assert.ok(col, 'diagnostic collection created');
  assert.equal(col.entries.size, 0, 'off mode emits no diagnostics');
  assert.equal(col.clearCount, 0, 'startup off mode must not call clear() when empty');

  // Switch to errors via config event (default slangScope === 'activeFile', no reload).
  h.configValues.set('diagnostics.slang', 'errors');
  h.fireConfig('diagnostics.slang');
  assert.equal(h.loads.length, 1, 'config change must not reload project');
  assert.equal(col.entries.size, 1, 'activeFile scope publishes ONLY active topFile, hiding background sibling & stub');
  assert.equal(col.clearCount, 0, 'incremental publish must NEVER call clear()');
  const errOnly = [...col.entries.values()][0];
  assert.equal(errOnly.length, 1, 'unbuilt_fifo_ip unknown-module false positive must be suppressed');
  assert.equal(errOnly[0].source, 'FPGA Workbench (slang)');
  assert.equal(errOnly[0].message, 'undeclared signal');
  assert.equal(errOnly[0].code, 'E01');
  assert.equal(h.lintSlangSnapshots.at(-1).mode, 'errors');
  assert.equal(h.lintSlangSnapshots.at(-1).scope, 'activeFile');
  assert.equal(h.lintSlangSnapshots.at(-1).diagnostics.length, 1);

  // Re-running onDiagnostics with identical payload performs ZERO set/delete/clear calls!
  const prevSetCount = col.setCount;
  h.backend.onDiagnostics();
  assert.equal(col.setCount, prevSetCount, 'identical diagnostics signature must skip set()');
  assert.equal(col.clearCount, 0);

  // CRITICAL UX: Clicking into Lint tree / Problems panel sets activeTextEditor = undefined;
  // lastActiveHdlPath MUST retain topFile diagnostics so the list never vanishes!
  h.vscode.window.activeTextEditor = undefined;
  h.vscode.window.visibleTextEditors = [];
  h.events.activeEditor.fire(undefined);
  assert.equal(col.entries.size, 1, 'diagnostics must NOT vanish when activeTextEditor is undefined');
  assert.equal(h.lintSlangSnapshots.at(-1).activeFile, path.resolve(topFile));
  assert.equal(col.clearCount, 0);

  // Switching active tab to siblingFile deletes topFile and sets siblingFile with ZERO clear() calls!
  h.vscode.window.activeTextEditor = { document: siblingDoc };
  h.vscode.window.visibleTextEditors = [{ document: siblingDoc }];
  h.events.activeEditor.fire(h.vscode.window.activeTextEditor);
  assert.equal(col.entries.size, 1);
  assert.equal(col.deleteCount, 1, 'previous active URI deleted cleanly');
  assert.equal(col.clearCount, 0, 'tab switch must never call clear()');
  assert.equal([...col.entries.values()][0][0].message, 'background sibling error');

  // Switch back to topDoc and test one-step configureSlangDiagnostics QuickPick (updates both mode + scope).
  h.vscode.window.activeTextEditor = { document: topDoc };
  h.vscode.window.visibleTextEditors = [{ document: topDoc }];
  h.events.activeEditor.fire(h.vscode.window.activeTextEditor);
  h.quickPickResult = items => items.find(i => i.value === 'all');
  await h.commands.get('fpgaWorkbench.configureSlangDiagnostics')();
  assert.ok(h.configUpdates.some(u => u.name === 'diagnostics.slang' && u.value === 'all' && u.target === h.vscode.ConfigurationTarget.Global));
  assert.ok(h.configUpdates.some(u => u.name === 'diagnostics.slangScope' && u.value === 'activeFile'));
  const allDiags = [...col.entries.values()][0];
  assert.equal(allDiags.length, 2);
  assert.deepEqual(allDiags[1].tags, [h.vscode.DiagnosticTag.Unnecessary]);

  // Selecting 'errors:project' in QuickPick switches scope to 'project' (still suppressing generated stubFile!).
  h.configInspected.set('diagnostics.slang', { workspaceValue: 'all' });
  h.quickPickResult = items => items.find(i => i.value === 'errors:project');
  await h.commands.get('fpgaWorkbench.configureSlangDiagnostics')();
  assert.equal(h.configValues.get('diagnostics.slang'), 'errors');
  assert.equal(h.configValues.get('diagnostics.slangScope'), 'project');
  assert.equal(h.configUpdates.at(-1).target, h.vscode.ConfigurationTarget.Workspace);
  assert.equal(col.entries.size, 2, 'project scope includes topFile + siblingFile while suppressing generated stubFile & outsideFile');
  assert.equal(col.clearCount, 0);

  // Backend onDiagnostics callback refreshes changed diagnostics in-place without clear().
  h.diagnosticsData = [
    [pathToFileURL(topFile).href, [
      { severity: 1, message: 'updated error', range },
    ]],
  ];
  h.backend.onDiagnostics();
  assert.equal(col.entries.size, 1);
  assert.equal([...col.entries.values()][0][0].message, 'updated error');
  assert.equal(col.clearCount, 0);

  // Switching mode to 'off' calls clear() once.
  h.quickPickResult = items => items.find(i => i.value === 'off');
  await h.commands.get('fpgaWorkbench.configureSlangDiagnostics')();
  assert.equal(col.entries.size, 0);
  assert.equal(col.clearCount, 1);

  // Re-enable errors and closeProject (with no active editor) removes entries cleanly; standalone file starts standalone backend.
  h.vscode.window.activeTextEditor = undefined;
  h.vscode.window.visibleTextEditors = [];
  h.app.lastActiveHdlPath = undefined;
  h.configValues.set('diagnostics.slang', 'errors');
  h.configValues.set('diagnostics.slangScope', 'activeFile');
  await h.app.closeProject();
  assert.equal(col.entries.size, 0);

  const scratchSolo = path.join(root, 'standalone_scratch.v');
  h.files.set(scratchSolo, 'module standalone_scratch(input wire a); endmodule\n');
  const soloDoc = h.makeDoc(scratchSolo);
  h.vscode.window.activeTextEditor = { document: soloDoc };
  h.vscode.window.visibleTextEditors = [{ document: soloDoc }];
  h.events.activeEditor.fire(h.vscode.window.activeTextEditor);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(h.starts.includes('standalone_scratch.v'), 'standalone open .v file starts standalone SlangBackend without .xpr');
});

test('minimap comment headers default to off with zero writes, write style regex when enabled, restore cleanly, and preserve custom user regex', timeout, async t => {
  const { DEFAULT_FPGA_MINIMAP_REGEX, buildMinimapMarkRegex } = require('../src/minimap-headers');
  const h = createHarness(t);
  await h.app.minimapSyncing;
  const languages = ['verilog', 'systemverilog', 'vhdl', 'xdc', 'sdc', 'pdc', 'lpf', 'tcl'];

  // 1. Default false produces zero language config writes on startup.
  assert.equal(h.langConfigUpdates.length, 0);

  // 2. Toggle ON writes DEFAULT_FPGA_MINIMAP_REGEX + font size 12 with overrideInLanguage: true across all 8 languages.
  const onResult = await h.commands.get('fpgaWorkbench.toggleMinimapCommentHeaders')();
  assert.equal(onResult, true);
  assert.equal(h.configValues.get('minimap.commentHeaders'), true);
  for (const lang of languages) {
    assert.equal(h.langConfigGlobal.get(`${lang}:markSectionHeaderRegex`), DEFAULT_FPGA_MINIMAP_REGEX, lang);
    assert.equal(h.langConfigGlobal.get(`${lang}:sectionHeaderFontSize`), 12, lang);
  }
  assert.ok(h.langConfigUpdates.every(u => u.overrideInLanguage === true && u.target === h.vscode.ConfigurationTarget.Global));

  // 3. Custom font size while ON updates sectionHeaderFontSize across all 8 languages.
  h.langConfigUpdates.length = 0;
  h.configValues.set('minimap.sectionHeaderFontSize', 15);
  h.fireConfig('minimap.sectionHeaderFontSize');
  await h.app.minimapSyncing;
  for (const lang of languages) {
    assert.equal(h.langConfigGlobal.get(`${lang}:markSectionHeaderRegex`), DEFAULT_FPGA_MINIMAP_REGEX, lang);
    assert.equal(h.langConfigGlobal.get(`${lang}:sectionHeaderFontSize`), 15, lang);
  }

  // 4. Toggle OFF restores all 8 language overrides back to undefined and clears minimapManaged.
  h.langConfigUpdates.length = 0;
  const offResult = await h.commands.get('fpgaWorkbench.toggleMinimapCommentHeaders')();
  assert.equal(offResult, false);
  assert.equal(h.configValues.get('minimap.commentHeaders'), false);
  for (const lang of languages) {
    assert.equal(h.langConfigGlobal.has(`${lang}:markSectionHeaderRegex`), false, lang);
    assert.equal(h.langConfigGlobal.has(`${lang}:sectionHeaderFontSize`), false, lang);
  }
  assert.equal(h.globalState.get('minimapManaged'), undefined);

  // 5. User-custom regex on [verilog] is preserved when toggling ON and back OFF.
  h.configValues.set('minimap.sectionHeaderFontSize', 12);
  const customRegex = '// CUSTOM:(?<label>.*)$';
  h.langConfigGlobal.set('verilog:markSectionHeaderRegex', customRegex);
  await h.commands.get('fpgaWorkbench.toggleMinimapCommentHeaders')();
  assert.equal(h.langConfigGlobal.get('verilog:markSectionHeaderRegex'), customRegex);
  for (const lang of languages.filter(l => l !== 'verilog')) {
    assert.equal(h.langConfigGlobal.get(`${lang}:markSectionHeaderRegex`), DEFAULT_FPGA_MINIMAP_REGEX, lang);
  }
  await h.commands.get('fpgaWorkbench.toggleMinimapCommentHeaders')();
  assert.equal(h.langConfigGlobal.get('verilog:markSectionHeaderRegex'), customRegex);
  for (const lang of languages.filter(l => l !== 'verilog')) {
    assert.equal(h.langConfigGlobal.has(`${lang}:markSectionHeaderRegex`), false, lang);
  }

  // 6. configureMinimapCommentHeaders updates commentStyles and auto-enables commentHeaders; cursor defaults match spec.
  h.langConfigGlobal.delete('verilog:markSectionHeaderRegex');
  h.quickPickResult = items => items.filter(i => i.value === 'block' || i.value === 'divider');
  const configured = await h.commands.get('fpgaWorkbench.configureMinimapCommentHeaders')();
  assert.deepEqual(configured, { enabled: true, styles: ['block', 'divider'] });
  const expectedComboRegex = buildMinimapMarkRegex(['block', 'divider']);
  for (const lang of languages) {
    assert.equal(h.langConfigGlobal.get(`${lang}:markSectionHeaderRegex`), expectedComboRegex, lang);
  }

  assert.ok(h.cursorGuides, 'activate() must return cursorGuides');
  const cursorSnap = h.cursorGuides.snapshot();
  assert.equal(cursorSnap.config.enabled, true);
  assert.equal(cursorSnap.config.style, 'block');
  assert.equal(cursorSnap.config.cursorStyle, 'inherit');
  assert.equal(cursorSnap.config.inlinePosition, false);
  assert.equal(cursorSnap.config.statusBar, false);
  assert.equal(await h.commands.get('fpgaWorkbench.toggleCursorGuides')(), false);
  assert.equal(await h.commands.get('fpgaWorkbench.toggleCursorGuides')(), true);
  assert.equal(typeof h.commands.get('fpgaWorkbench.configureCursorGuides'), 'function');
});
