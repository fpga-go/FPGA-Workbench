'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');
const { pathToFileURL } = require('node:url');
const { HdlIndex } = require('../src/indexer');
const { SlangBackend, semanticFilelist } = require('../src/slang');

const root = path.resolve(__dirname, '..');
const extensionSource = fs.readFileSync(path.join(root, 'src/extension.js'), 'utf8');
const timeout = { timeout: 5000 };
const canonical = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);

test('unresolved Verilog instances survive semantic generate scopes and resolve after reload', {
  skip: process.platform !== 'win32', timeout: 30000
}, async t => {
  const scratch = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fpga-unresolved-'));
  const h = harness(t, path.join(scratch, 'cache'));
  t.after(async () => { await h.app.backend.stop(); fs.rmSync(scratch,{recursive:true,force:true}); });
  const text = `\`ifdef UNUSED_VARIANT
  module shell; endmodule
  \`else
  module shell;
    missing u_root();
    for(genvar i=0;i<2;i++) begin : lanes
      missing u_scl(); missing u_sda();
      \`ifdef UNUSED_INNER
      missing u_macro_off();
      \`endif
      if(0) missing u_off();
      if(0) begin : disabled missing u_hidden(); end
      for(genvar j=0;j<1;j++) begin : nested missing u_nested(); end
    end
  endmodule
  \`endif`;
  const file = h.setSource(path.join(scratch,'shell.sv'),text);
  fs.writeFileSync(file,text);
  const xpr = path.join(scratch,'test.xpr');
  h.projectFixture = {path:xpr,root:scratch,name:'test',top:'shell',warnings:[],sourceFiles:[file],includeDirs:[],defines:[],filesets:[],files:[]};
  const load = async () => {
    const original = Module._load;
    Module._load = function(request,...args) {return request==='vscode' ? h.vscode : original.call(this,request,...args);};
    try {await h.app.selectProject(xpr);} finally {Module._load=original;}
  };
  await load();
  const [root] = await h.app.hierChildren();
  const children = await h.app.hierChildren(root);
  assert.equal(children.find(n=>n.instName==='u_root').kind,'UnresolvedInstance');
  const lanes = children.find(n=>n.instName==='lanes');
  const iterations = await h.app.hierChildren(lanes);
  assert.equal(iterations.length,2);
  const ids = new Set();
  for(const scope of iterations) {
    const items = await h.app.hierChildren(scope);
    assert.deepEqual(Array.from(items,n=>n.instName).sort(),['nested','u_scl','u_sda']);
    for(const name of ['u_scl','u_sda']) {
      const item = items.find(n=>n.instName===name);
      assert.equal(item.kind,'UnresolvedInstance');
      assert.equal(item.collapsibleState,h.vscode.TreeItemCollapsibleState.None);
      assert.equal(item.description,'missing · 未解析');
      assert.ok(!ids.has(item.id)); ids.add(item.id);
      await h.app.openLocation(...item.command.arguments);
      assert.equal(canonical(h.lastOpenedDoc.uri.fsPath),canonical(file));
      assert.equal(h.app.offset(text,h.lastOpenedDoc.options.selection.start),text.indexOf(name));
    }
    const [nestedScope] = await h.app.hierChildren(items.find(n=>n.instName==='nested'));
    const nested = await h.app.hierChildren(nestedScope);
    assert.deepEqual(Array.from(nested,n=>n.instName),['u_nested']);
  }
  const model = h.setSource(path.join(scratch,'missing.v'),'module missing; endmodule');
  fs.writeFileSync(model,'module missing; endmodule');
  h.projectFixture.sourceFiles.push(model);
  await load();
  const [resolvedRoot] = await h.app.hierChildren();
  const resolved = await h.app.hierChildren(resolvedRoot);
  assert.equal(resolved.filter(n=>n.instName==='u_root').length,1);
  assert.equal(resolved.find(n=>n.instName==='u_root').kind,'Instance');
});
class Emitter {
  constructor() { this.listeners = new Set(); this.disposed = false; }
  event = listener => {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  };
  fire(value) { if (!this.disposed) for (const listener of this.listeners) listener(value); }
  dispose() { this.disposed = true; this.listeners.clear(); }
}

function harness(t, liveStorage) {
  const h = {
    state: new Map(), contexts: new Map(), commands: new Map(), watchers: [], timers: new Map(),
    loadCalls: [], starts: [], logs: [], errors: [], timerId: 0, executions: [],
    symbolRegistrations: [], definitionSelectors: [], referenceSelectors: [], reveals: [], backendChanges: [],
    files: new Map(),
  };
  const disposable = () => ({ disposed: false, dispose() { this.disposed = true; } });
  const uri = file => ({ scheme: 'file', fsPath: path.resolve(file), toString() { return pathToFileURL(this.fsPath).href; } });
  h.uri = uri;
  h.setSource = (relPath, content) => {
    const full = path.resolve('synthetic-vhdl', relPath);
    h.files.set(canonical(full), { path: full, text: content });
    return full;
  };
  h.document = fullPath => {
    const entry = h.files.get(canonical(fullPath));
    return {
      uri: uri(fullPath),
      getText: () => entry?.text ?? '',
      offsetAt: pos => h.app.offset(entry?.text ?? '', pos),
    };
  };
  h.read = async file => {
    const entry = h.files.get(canonical(file));
    if (!entry) throw new Error(`Missing synthetic source: ${file}`);
    return entry.text;
  };
  h.load = async xpr => h.projectFixture;
  h.backendShouldRun = true;
  h.backendStatusWhenStopped = '结构索引 (VHDL)';
  h.definition = async () => [];
  h.parentConnections = async () => [];
  h.reference = async () => [];
  h.hierarchy = async () => [];
  h.instancePaths = async () => [];

  class Backend {
    constructor() { this.running = false; this.status = 'idle'; this.diagnosticsCounts = { errors: 0, warnings: 0 }; }
    async start(options) {
      h.lastStartOptions = options;
      h.starts.push(options.project);
      this.onChange = options.onChange;
      if (!(options.project.sourceFiles || []).some(file => /\.(sv|v)$/i.test(file))) {
        this.running = false;
        this.status = '结构索引 (VHDL)';
        return false;
      }
      if (!h.backendShouldRun) {
        this.running = false;
        this.status = h.backendStatusWhenStopped;
        return false;
      }
      this.running = true;
      this.status = 'running';
      return true;
    }
    async stop() { this.running = false; this.status = 'stopped'; }
    definitions(...args) { return h.definition(...args); }
    parentConnections(...args) { return h.parentConnections(...args); }
    references(...args) { return h.reference(...args); }
    hierarchy(...args) { return h.hierarchy(...args); }
    instancePaths(...args) { return h.instancePaths(...args); }
    async changed(...args) { h.backendChanges.push(args); }
    async showHierarchy() {}
  }

  const workspaceRoot = uri(path.resolve('synthetic-vhdl'));
  const events = Object.fromEntries(['change', 'open', 'close', 'configuration', 'folders', 'activeEditor', 'selection', 'hierVisibility'].map(name => [name, new Emitter()]));
  const vscode = {
    Uri: { file: uri, parse: value => { const parsed = new URL(value); return { scheme: parsed.protocol.slice(0, -1), fsPath: path.resolve(decodeURIComponent(parsed.pathname.replace(/^\/([A-Za-z]:)/, '$1'))), path: parsed.pathname, toString: () => value }; } },
    EventEmitter: Emitter,
    TreeItem: class { constructor(label, collapsibleState) { this.label = label; this.collapsibleState = collapsibleState; } },
    ThemeIcon: class { constructor(id) { this.id = id; } },
    Position: class { constructor(line, character) { this.line = line; this.character = character; } },
    Range: class {
      constructor(start, end, endLine, endChar) {
        this.start = typeof start === 'number' ? { line: start, character: end } : start;
        this.end = typeof start === 'number' ? { line: endLine, character: endChar } : end;
      }
    },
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
    TreeItemCollapsibleState: { None: 0, Collapsed: 1 }, StatusBarAlignment: { Left: 1 },
    window: {
      onDidChangeActiveTextEditor: events.activeEditor.event,
      onDidChangeTextEditorSelection: events.selection.event,
      createOutputChannel: () => ({ ...disposable(), appendLine: line => h.logs.push(line), show() {} }),
      createStatusBarItem: alignment => { const item = { ...disposable(), alignment, show() {}, hide() {} }; if (alignment === 1 || !h.statusBar) h.statusBar = item; return item; },
      createTreeView: (id, options) => {
        const view = {
          ...disposable(), id, options, visible: true, selection: [],
          onDidChangeVisibility: events.hierVisibility.event,
          reveal: async (item, revealOptions) => {
            if (revealOptions?.select !== false) view.selection = [item];
            h.reveals.push({ item, options: revealOptions });
          },
        };
        if (id === 'fpgaWorkbench.hierarchy') h.hierView = view;
        else if (id === 'fpgaWorkbench.files') h.fileView = view;
        return view;
      },
      withProgress: async (_options, action) => action(),
      showOpenDialog: async () => undefined,
      showQuickPick: async () => undefined,
      showSaveDialog: async () => undefined,
      showTextDocument: async (docUri, options) => { h.lastOpenedDoc = { uri: docUri, options }; },
      showErrorMessage: message => h.errors.push(message),
      showInformationMessage: message => h.logs.push(message),
    },
    workspace: {
      registerTextDocumentContentProvider: () => disposable(),
      textDocuments: [], workspaceFolders: [{ name: 'workspace', uri: workspaceRoot }],
      getWorkspaceFolder: () => undefined,
      getConfiguration: () => ({ get: (name, fallback) => name === 'watchFiles' ? true : fallback }),
      onDidSaveTextDocument: () => disposable(),
      onDidChangeTextDocument: events.change.event,
      onDidOpenTextDocument: events.open.event,
      onDidCloseTextDocument: events.close.event,
      onDidChangeConfiguration: events.configuration.event,
      onDidChangeWorkspaceFolders: events.folders.event,
      createFileSystemWatcher: pattern => {
        const watcher = { ...disposable(), pattern };
        for (const [name, method] of [['change', 'onDidChange'], ['create', 'onDidCreate'], ['delete', 'onDidDelete']]) {
          const emitter = new Emitter(); watcher[name] = emitter; watcher[method] = emitter.event;
        }
        h.watchers.push(watcher);
        return watcher;
      },
      fs: { writeFile: async () => {} },
    },
    languages: {
      registerDefinitionProvider: (sel, provider) => {
        if (sel?.scheme === 'fpga-candidates') return disposable();
        if (Array.isArray(sel) && sel.some(s => /\bxdc\b/i.test(s?.pattern || ''))) h.constraintDefinitionProvider = provider;
        else { h.definitionSelectors.push(sel); h.definitionProvider = provider; }
        return disposable();
      },
      registerCodeLensProvider: (sel, provider) => {
        if (sel?.scheme !== 'fpga-candidates') h.portCodeLensProvider = provider;
        return disposable();
      },
      registerHoverProvider: (sel, provider) => {
        if (Array.isArray(sel) && sel.some(s => /\bxdc\b/i.test(s?.pattern || ''))) h.constraintHoverProvider = provider;
        else h.hoverProvider = provider;
        return disposable();
      },
      createDiagnosticCollection: name => {
        const entries = new Map();
        const col = { ...disposable(), name, entries, set: (u, d) => entries.set(u.toString(), d), clear: () => entries.clear() };
        h.diagnosticCollections ??= new Map();
        h.diagnosticCollections.set(name, col);
        return col;
      },
      registerReferenceProvider: (sel, provider) => { h.referenceSelectors.push(sel); h.referenceProvider = provider; return disposable(); },
      registerDocumentSymbolProvider: (sel, provider) => {
        h.symbolSelector = sel; h.symbolProvider = provider;
        const reg = { selector: sel, provider, disposed: false, dispose() { this.disposed = true; } };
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
    subscriptions: [], extensionPath: root, globalStorageUri: uri(liveStorage || path.resolve('synthetic-vhdl-storage')),
    workspaceState: {
      get: name => h.state.get(name),
      update: async (name, value) => { if (value === undefined) h.state.delete(name); else h.state.set(name, value); },
    },
  };
  const mod = { exports: {} };
  const imports = {
    vscode, 'node:path': path, 'node:fs/promises': { access: async () => {} },
    './xpr': { loadProject: async (...args) => { h.loadCalls.push(args[0]); return h.load(...args); }, filelist: () => '// synthetic\n' },
    './candidates': require('../src/candidates'),
    './indexer': { HdlIndex }, './slang': { SlangBackend: liveStorage ? SlangBackend : Backend }, './encoding': { readSource: (...args) => h.read(...args) },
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
    './lint-view': { LintView: class { update() {} dispose() {} } },
    './linting': { HdlLinter: class { dispose() {} projectChanged() {} reset() {} run() {} showOutput() {} setEnabled() {} configure() {} selectTool() {} selectManualTool() {} } },
  };
  vm.runInNewContext(extensionSource, {
    module: mod, exports: mod.exports, process: { platform: process.platform }, Buffer,
    require: name => { if (!(name in imports)) throw new Error(`Unexpected import: ${name}`); return imports[name]; },
    setTimeout: (callback, delay) => { const id = ++h.timerId; h.timers.set(id, { callback, delay }); return id; },
    clearTimeout: id => h.timers.delete(id),
  }, { filename: 'extension.js' });
  h.app = mod.exports.activate(context).workbench;
  h.vscode = vscode; h.context = context; h.events = events;
  h.flushSelectionTimer = async () => {
    for (const [id, entry] of [...h.timers.entries()]) {
      if (entry.delay === 80) { h.timers.delete(id); entry.callback(); }
    }
    await new Promise(resolve => setImmediate(resolve));
  };
  t.after(async () => {
    await h.app.dispose();
    for (const subscription of context.subscriptions) subscription.dispose();
  });
  return h;
}

test('manifest wires both VHDL extensions to the editor configuration and native TextMate grammar', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(manifest.keywords.includes('VHDL'));
  assert.ok(manifest.activationEvents.includes('onLanguage:vhdl'));
  assert.equal(manifest.contributes.grammars.find(entry => entry.language === 'vhdl')?.scopeName, 'source.vhdl');

  const vhdlLang = manifest.contributes.languages.find(lang => lang.id === 'vhdl');
  assert.ok(vhdlLang, 'vhdl language contribution exists');
  assert.deepEqual(vhdlLang.extensions, ['.vhd', '.vhdl']);
  assert.equal(vhdlLang.configuration, 'vhdl-language-configuration.json');

  for (const cmd of ['fpgaWorkbench.peekDefinition', 'fpgaWorkbench.gotoDefinition', 'fpgaWorkbench.parentConnections']) {
    const item = manifest.contributes.menus['editor/context'].find(entry => entry.command === cmd);
    assert.ok(item, `editor/context menu has ${cmd}`);
    assert.match(item.when, /vhd\|vhdl/);
  }

  const langCfg = JSON.parse(fs.readFileSync(path.join(root, 'vhdl-language-configuration.json'), 'utf8'));
  const vscodeignore = fs.readFileSync(path.join(root, '.vscodeignore'), 'utf8');
  assert.match(vscodeignore, /^!vhdl-language-configuration\.json$/m, '.vscodeignore must bundle vhdl-language-configuration.json');
  assert.equal(langCfg.comments.lineComment, '--');
  assert.deepEqual(langCfg.comments.blockComment, ['/*', '*/']);
  const foldStart = new RegExp(langCfg.folding.markers.start);
  const foldEnd = new RegExp(langCfg.folding.markers.end);
  for (const line of [
    'entity synth_top is',
    '  ENTITY Core_Unit IS',
    'architecture rtl of synth_top is',
    '  p_sync : process(clk)',
    '  PROCESS (clk)',
    '  g_lane : for i in 0 to 3 generate',
    '  guard_a : BLOCK (enable)',
    'package common_pkg is',
    'package body common_pkg is',
  ]) assert.match(line, foldStart);
  for (const line of [
    'end entity synth_top;',
    'END ARCHITECTURE rtl;',
    '  end process p_sync;',
    '  end generate g_lane;',
    '  end block guard_a;',
    'end package common_pkg;',
    'end rtl;',
  ]) assert.match(line, foldEnd);
  for (const nonFoldEnd of ['    end if;', '    END CASE;', '    end loop;']) {
    assert.doesNotMatch(nonFoldEnd, foldEnd, `${nonFoldEnd} must not close outer foldable blocks`);
  }
});

test('SlangBackend.start skips spawning slang-server on pure VHDL projects and semanticFilelist filters VHDL', async () => {
  const originalLoad = Module._load;
  let fsChecked = false;
  const mockVscode = {
    workspace: {
      getConfiguration: () => ({ get: (_name, fallback) => fallback }),
      textDocuments: [],
    },
  };
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'vscode') return mockVscode;
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    const backend = new SlangBackend();
    const logs = [];
    const started = await backend.start({
      context: {
        extensionPath: path.join(root, 'nonexistent-slang-dir'),
        globalStorageUri: { fsPath: path.join(root, 'nonexistent-cache') },
      },
      project: {
        name: 'pure_vhdl_proj',
        path: path.resolve('synthetic-vhdl', 'pure_vhdl_proj.xpr'),
        top: 'synth_top',
        sourceFiles: [
          path.resolve('synthetic-vhdl', 'synth_top.vhd'),
          path.resolve('synthetic-vhdl', 'sub_unit.vhdl'),
        ],
      },
      output: { appendLine: line => { fsChecked = true; logs.push(line); } },
    });
    assert.equal(started, false);
    assert.equal(backend.running, false);
    assert.equal(backend.status, '结构索引 (VHDL)');
    assert.equal(fsChecked, false, 'pure VHDL project must return before probing slang-server executable');
    assert.equal(logs.length, 0);
  } finally {
    Module._load = originalLoad;
  }

  const flist = semanticFilelist({
    top: 'mixed_top',
    sourceFiles: ['C:/proj/mixed_top.v', 'C:/proj/core.vhd', 'C:/proj/pkg.vhdl', 'C:/proj/leaf.sv'],
  });
  assert.match(flist, /mixed_top\.v/);
  assert.match(flist, /leaf\.sv/);
  assert.doesNotMatch(flist, /\.vhdl?/i);
});

test('pure VHDL project renders full hierarchy, dark selection highlight, symbols, and signal/port navigation', timeout, async t => {
  const h = harness(t);
  assert.deepEqual(JSON.parse(JSON.stringify(h.definitionSelectors)), [[{ scheme: 'file', pattern: '**/*.{v,sv,vh,svh,vhd,vhdl}' }]]);
  assert.deepEqual(JSON.parse(JSON.stringify(h.referenceSelectors)), [[{ scheme: 'file', pattern: '**/*.{v,sv,vh,svh,vhd,vhdl}' }]]);

  const topText = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity Synth_Top is',
    '  port (',
    '    sys_clk : in std_logic;',
    '    dout_o  : out std_logic',
    '  );',
    'end entity Synth_Top;',
    'architecture rtl of Synth_Top is',
    '  signal core_sig : std_logic;',
    'begin',
    '  u_sub : entity work.vhdl_sub port map (clk_i => sys_clk, data_o => core_sig);',
    '  dout_o <= core_sig;',
    'end architecture rtl;',
    '',
  ].join('\n');

  const subText = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity VHDL_SUB is',
    '  port (',
    '    clk_i  : in std_logic;',
    '    data_o : out std_logic',
    '  );',
    'end entity VHDL_SUB;',
    'architecture rtl of VHDL_SUB is',
    '  signal pipe_q : std_logic;',
    'begin',
    '  pipe_q <= clk_i;',
    '  data_o <= pipe_q;',
    'end architecture rtl;',
    '',
  ].join('\n');

  const topFile = h.setSource('pure/synth_top.vhd', topText);
  const subFile = h.setSource('pure/vhdl_sub.vhdl', subText);
  const xpr = path.resolve('synthetic-vhdl', 'pure', 'pure.xpr');
  h.projectFixture = {
    path: xpr, root: path.dirname(xpr), name: 'pure_vhdl', top: 'synth_top', warnings: [],
    sourceFiles: [topFile, subFile], includeDirs: [], defines: [],
    filesets: [{ name: 'sources_1', type: 'DesignSrcs' }],
    files: [
      { path: topFile, fileset: 'sources_1', exists: true, enabled: true },
      { path: subFile, fileset: 'sources_1', exists: true, enabled: true },
    ],
  };

  await h.app.selectProject(xpr);
  assert.equal(h.app.backend.running, false);
  assert.equal(h.app.backend.status, '结构索引 (VHDL)');
  assert.match(h.statusBar.text, /结构索引 \(VHDL\)/);
  assert.deepEqual(JSON.parse(JSON.stringify(h.symbolSelector)), [{ scheme: 'file', pattern: '**/*.{v,sv,vh,svh,vhd,vhdl}' }]);

  // DocumentSymbols for Sticky Scroll / Outline
  const topDoc = h.document(topFile);
  const subDoc = h.document(subFile);
  const symbols = h.symbolProvider.provideDocumentSymbols(topDoc, { isCancellationRequested: false });
  assert.equal(symbols.length, 2);
  assert.equal(symbols[0].name, 'Synth_Top');

  // Hierarchy View: Synth_Top -> u_sub : VHDL_SUB (case-insensitive entity matching)
  const roots = await h.app.hierChildren();
  assert.equal(roots.length, 1);
  assert.equal(roots[0].label, 'Synth_Top');
  const children = await h.app.hierChildren(roots[0]);
  assert.equal(children.length, 1);
  assert.equal(children[0].label, 'u_sub : VHDL_SUB');

  // Dark selection highlight in hierarchy view when selecting u_sub in synth_top.vhd
  const instPos = h.app.position(topText, topText.indexOf('u_sub : entity'));
  const editor = { document: topDoc, selection: { active: instPos, anchor: instPos, start: instPos, end: instPos } };
  h.vscode.window.activeTextEditor = editor;
  h.events.selection.fire({ textEditor: editor });
  await h.flushSelectionTimer();
  assert.equal(h.reveals.length, 1);
  assert.equal(h.reveals[0].item.label, 'u_sub : VHDL_SUB');
  assert.deepEqual({ ...h.reveals[0].options }, { select: true, focus: false, expand: false });

  // Forward entity & port jump from synth_top.vhd -> vhdl_sub.vhdl
  const subTypePos = h.app.position(topText, topText.indexOf('vhdl_sub'));
  const subDefs = await h.app.definitionTargets(topDoc, subTypePos);
  assert.equal(subDefs.length, 1);
  assert.equal(canonical(subDefs[0].uri.fsPath), canonical(subFile));

  const formalPos = h.app.position(topText, topText.indexOf('clk_i =>'));
  const portDefs = await h.app.definitionTargets(topDoc, formalPos);
  assert.equal(portDefs.length, 1);
  assert.equal(canonical(portDefs[0].uri.fsPath), canonical(subFile));

  // Local signal references + upper port map navigation in vhdl_sub.vhdl
  const sigPos = h.app.position(subText, subText.indexOf('pipe_q <='));
  const sigLocs = await h.app.definitions(subDoc, sigPos);
  assert.equal(sigLocs.length, 3, 'signal declaration plus two uses in architecture');
  assert.ok(sigLocs.every(item => canonical(item.uri.fsPath) === canonical(subFile)));

  const childClkPos = h.app.position(subText, subText.indexOf('clk_i;'));
  const clkLocs = await h.app.definitions(subDoc, childClkPos);
  assert.ok(clkLocs.some(item => canonical(item.uri.fsPath) === canonical(subFile)), 'includes local port/use');
  assert.ok(clkLocs.some(item => canonical(item.uri.fsPath) === canonical(topFile)), 'includes parent port map in synth_top.vhd');

  const peekLocs = await h.app.peekDefinitions(subDoc, childClkPos);
  const topPeek = peekLocs.find(item => canonical(item.uri.fsPath) === canonical(topFile));
  assert.ok(topPeek, 'peekDefinitions includes parent actual signal');
  assert.equal(topText.slice(h.app.offset(topText, topPeek.range.start), h.app.offset(topText, topPeek.range.end)), 'sys_clk');

  // Saving a .vhd member file updates incrementally without restarting backend
  const watcher = h.watchers.find(w => !w.disposed);
  assert.ok(watcher);
  const prevSourceRev = h.app.sourceRevision;
  watcher.change.fire(h.uri(topFile));
  assert.ok(h.app.sourceRevision > prevSourceRev);
  assert.equal(h.app.refreshTimer, undefined, 'saving .vhd must not trigger full project reload');
});

test('mixed Verilog + VHDL project renders cross-language hierarchy, highlights VHDL instances, and jumps across Verilog <-> VHDL in both directions', timeout, async t => {
  const h = harness(t);

  const vTopText = [
    'module verilog_top(input wire sys_clk, output wire top_out);',
    '  vhdl_bridge u_bridge(.clk_i(sys_clk), .dout_o(top_out));',
    'endmodule',
    '',
  ].join('\n');

  const vhdlBridgeText = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity Vhdl_Bridge is',
    '  port (',
    '    clk_i  : in std_logic;',
    '    dout_o : out std_logic',
    '  );',
    'end entity Vhdl_Bridge;',
    'architecture rtl of Vhdl_Bridge is',
    '  signal mid_clk : std_logic;',
    'begin',
    '  mid_clk <= clk_i;',
    '  u_leaf : entity work.verilog_leaf port map (clk => mid_clk, y => dout_o);',
    'end architecture rtl;',
    '',
  ].join('\n');

  const vLeafText = [
    'module verilog_leaf(input wire clk, output wire y);',
    '  assign y = clk;',
    'endmodule',
    '',
  ].join('\n');

  const vTopFile = h.setSource('mixed/verilog_top.v', vTopText);
  const bridgeFile = h.setSource('mixed/vhdl_bridge.vhd', vhdlBridgeText);
  const vLeafFile = h.setSource('mixed/verilog_leaf.v', vLeafText);
  const xpr = path.resolve('synthetic-vhdl', 'mixed', 'mixed.xpr');
  h.projectFixture = {
    path: xpr, root: path.dirname(xpr), name: 'mixed_proj', top: 'verilog_top', warnings: [],
    sourceFiles: [vTopFile, bridgeFile, vLeafFile], includeDirs: [], defines: [],
    filesets: [{ name: 'sources_1', type: 'DesignSrcs' }],
    files: [
      { path: vTopFile, fileset: 'sources_1', exists: true, enabled: true },
      { path: bridgeFile, fileset: 'sources_1', exists: true, enabled: true },
      { path: vLeafFile, fileset: 'sources_1', exists: true, enabled: true },
    ],
  };

  // Real slang-server omits unresolved VHDL instances from slang.getScope('verilog_top')
  h.hierarchy = async scope => {
    if (scope === '') return [{ kind: 'Instance', instName: 'verilog_top', declName: 'verilog_top', hasChildren: true }];
    if (scope === 'verilog_top') return [{ kind: 'Port', instName: 'sys_clk' }, { kind: 'Port', instName: 'top_out' }];
    return [];
  };
  h.instancePaths = async modName => modName === 'verilog_top' ? ['verilog_top'] : [];

  await h.app.selectProject(xpr);
  assert.equal(h.app.backend.running, true);
  assert.equal(h.lastStartOptions.project.top, 'verilog_top');

  // 1. Mixed Hierarchy: verilog_top (slang) -> u_bridge (VHDL) -> u_leaf : verilog_leaf (Verilog)
  const roots = await h.app.hierChildren();
  assert.equal(roots.length, 1);
  assert.equal(roots[0].hierPath, 'verilog_top');

  const midNodes = await h.app.hierChildren(roots[0]);
  assert.equal(midNodes.length, 1);
  assert.equal(midNodes[0].instName, 'u_bridge');
  assert.equal(midNodes[0].declName, 'Vhdl_Bridge');
  assert.equal(midNodes[0].command.command, 'fpgaWorkbench.openLocation');
  assert.equal(canonical(midNodes[0].command.arguments[0].path), canonical(bridgeFile));

  const leafNodes = await h.app.hierChildren(midNodes[0]);
  assert.equal(leafNodes.length, 1);
  assert.equal(leafNodes[0].label, 'u_leaf : verilog_leaf');
  assert.equal(canonical(leafNodes[0].module.path), canonical(vLeafFile));

  // 2. Dark selection highlight on VHDL instance in verilog_top.v AND Verilog instance in vhdl_bridge.vhd
  const vTopDoc = h.document(vTopFile);
  const bridgeDoc = h.document(bridgeFile);
  const vLeafDoc = h.document(vLeafFile);

  h.reveals.length = 0;
  h.hierView.selection = [];
  const bridgeInstPos = h.app.position(vTopText, vTopText.indexOf('u_bridge('));
  const vTopEditor = { document: vTopDoc, selection: { active: bridgeInstPos, anchor: bridgeInstPos } };
  h.vscode.window.activeTextEditor = vTopEditor;
  h.events.selection.fire({ textEditor: vTopEditor });
  await h.flushSelectionTimer();
  assert.equal(h.reveals.length, 1);
  assert.equal(h.reveals[0].item.instName, 'u_bridge');
  assert.deepEqual({ ...h.reveals[0].options }, { select: true, focus: false, expand: false });

  h.reveals.length = 0;
  const leafInstPos = h.app.position(vhdlBridgeText, vhdlBridgeText.indexOf('u_leaf : entity'));
  const bridgeEditor = { document: bridgeDoc, selection: { active: leafInstPos, anchor: leafInstPos } };
  h.vscode.window.activeTextEditor = bridgeEditor;
  h.events.selection.fire({ textEditor: bridgeEditor });
  await h.flushSelectionTimer();
  assert.equal(h.reveals.length, 1);
  assert.equal(h.reveals[0].item.label, 'u_leaf : verilog_leaf');
  assert.deepEqual({ ...h.reveals[0].options }, { select: true, focus: false, expand: false });

  // 3. Verilog -> VHDL forward jump (entity & port) when slang returns empty
  h.definition = async () => [];
  const jumpToVhdlEntity = await h.app.definitionTargets(vTopDoc, h.app.position(vTopText, vTopText.indexOf('vhdl_bridge')));
  assert.equal(jumpToVhdlEntity.length, 1);
  assert.equal(canonical(jumpToVhdlEntity[0].uri.fsPath), canonical(bridgeFile));

  const jumpToVhdlPort = await h.app.definitionTargets(vTopDoc, h.app.position(vTopText, vTopText.indexOf('.clk_i') + 1));
  assert.equal(jumpToVhdlPort.length, 1);
  assert.equal(canonical(jumpToVhdlPort[0].uri.fsPath), canonical(bridgeFile));
  assert.equal(vhdlBridgeText.slice(h.app.offset(vhdlBridgeText, jumpToVhdlPort[0].range.start), h.app.offset(vhdlBridgeText, jumpToVhdlPort[0].range.end)), 'clk_i');

  // 4. VHDL -> Verilog reverse jump (from Vhdl_Bridge entity & clk_i port to verilog_top.v)
  const reverseFromVhdlEntity = await h.app.definitionTargets(bridgeDoc, h.app.position(vhdlBridgeText, vhdlBridgeText.indexOf('Vhdl_Bridge')));
  assert.equal(reverseFromVhdlEntity.length, 1);
  assert.equal(canonical(reverseFromVhdlEntity[0].uri.fsPath), canonical(vTopFile));

  const bridgeClkPos = h.app.position(vhdlBridgeText, vhdlBridgeText.indexOf('clk_i;'));
  const bridgeClkDefs = await h.app.definitions(bridgeDoc, bridgeClkPos);
  assert.ok(bridgeClkDefs.some(item => canonical(item.uri.fsPath) === canonical(vTopFile)), 'VHDL port Ctrl+Click includes Verilog parent .clk_i');
  const bridgeClkPeek = await h.app.peekDefinitions(bridgeDoc, bridgeClkPos);
  const verilogParentExpr = bridgeClkPeek.find(item => canonical(item.uri.fsPath) === canonical(vTopFile));
  assert.ok(verilogParentExpr);
  assert.equal(vTopText.slice(h.app.offset(vTopText, verilogParentExpr.range.start), h.app.offset(vTopText, verilogParentExpr.range.end)), 'sys_clk');

  // 5. VHDL -> Verilog forward jump (from vhdl_bridge.vhd to verilog_leaf.v)
  const jumpToVerilogMod = await h.app.definitionTargets(bridgeDoc, h.app.position(vhdlBridgeText, vhdlBridgeText.indexOf('verilog_leaf')));
  assert.equal(jumpToVerilogMod.length, 1);
  assert.equal(canonical(jumpToVerilogMod[0].uri.fsPath), canonical(vLeafFile));

  const jumpToVerilogPort = await h.app.definitionTargets(bridgeDoc, h.app.position(vhdlBridgeText, vhdlBridgeText.indexOf('clk =>')));
  assert.equal(jumpToVerilogPort.length, 1);
  assert.equal(canonical(jumpToVerilogPort[0].uri.fsPath), canonical(vLeafFile));

  // 6. Verilog -> VHDL reverse jump (from verilog_leaf.v back to vhdl_bridge.vhd while backend.running = true!)
  h.parentConnections = async () => [];
  const reverseFromLeafMod = await h.app.definitionTargets(vLeafDoc, h.app.position(vLeafText, vLeafText.indexOf('verilog_leaf')));
  assert.equal(reverseFromLeafMod.length, 1);
  assert.equal(canonical(reverseFromLeafMod[0].uri.fsPath), canonical(bridgeFile));
  assert.equal(vhdlBridgeText.slice(h.app.offset(vhdlBridgeText, reverseFromLeafMod[0].range.start), h.app.offset(vhdlBridgeText, reverseFromLeafMod[0].range.end)), 'u_leaf');

  const leafClkDecl = h.app.location({ path: vLeafFile, start: vLeafText.indexOf('clk,'), end: vLeafText.indexOf('clk,') + 3 });
  const leafClkUse = h.app.location({ path: vLeafFile, start: vLeafText.indexOf('clk;'), end: vLeafText.indexOf('clk;') + 3 });
  h.definition = async () => [leafClkDecl];
  h.reference = async () => [leafClkUse];

  const leafClkPos = h.app.position(vLeafText, vLeafText.indexOf('clk,'));
  const leafClkDefs = await h.app.definitions(vLeafDoc, leafClkPos);
  assert.ok(leafClkDefs.some(item => canonical((item.targetUri || item.uri).fsPath) === canonical(vLeafFile)));
  const vhdlCallerPort = leafClkDefs.find(item => canonical((item.targetUri || item.uri).fsPath) === canonical(bridgeFile));
  assert.ok(vhdlCallerPort, 'Verilog port Ctrl+Click includes VHDL parent port map formal');
  assert.equal(vhdlBridgeText.slice(h.app.offset(vhdlBridgeText, vhdlCallerPort.range.start), h.app.offset(vhdlBridgeText, vhdlCallerPort.range.end)), 'clk');

  const leafClkPeek = await h.app.peekDefinitions(vLeafDoc, leafClkPos);
  const vhdlCallerExpr = leafClkPeek.find(item => canonical((item.targetUri || item.uri).fsPath) === canonical(bridgeFile));
  assert.ok(vhdlCallerExpr, 'Verilog port peekDefinitions includes VHDL parent actual expression');
  assert.equal(vhdlBridgeText.slice(h.app.offset(vhdlBridgeText, vhdlCallerExpr.range.start), h.app.offset(vhdlBridgeText, vhdlCallerExpr.range.end)), 'mid_clk');

  const leafRefs = await h.app.references(vLeafDoc, leafClkPos, false);
  assert.ok(leafRefs.some(item => canonical((item.targetUri || item.uri).fsPath) === canonical(bridgeFile)), 'Verilog port references include VHDL port map');
});

test('mixed project with VHDL top entity skips unelaborated slang root and expands VHDL -> Verilog tree', timeout, async t => {
  const h = harness(t);

  const vhdlTopText = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity Vhdl_Top is',
    '  port (clk_i : in std_logic; y_o : out std_logic);',
    'end entity Vhdl_Top;',
    'architecture rtl of Vhdl_Top is',
    'begin',
    '  u_leaf : entity work.verilog_leaf port map (clk => clk_i, y => y_o);',
    'end architecture rtl;',
    '',
  ].join('\n');

  const vLeafText = 'module verilog_leaf(input wire clk, output wire y);\n  assign y = clk;\nendmodule\n';
  const topFile = h.setSource('vhd_top/vhdl_top.vhd', vhdlTopText);
  const leafFile = h.setSource('vhd_top/verilog_leaf.v', vLeafText);
  const xpr = path.resolve('synthetic-vhdl', 'vhd_top', 'vhd_top.xpr');
  h.projectFixture = {
    path: xpr, root: path.dirname(xpr), name: 'vhd_top_proj', top: 'vhdl_top', warnings: [],
    sourceFiles: [topFile, leafFile], includeDirs: [], defines: [],
    filesets: [{ name: 'sources_1', type: 'DesignSrcs' }],
    files: [
      { path: topFile, fileset: 'sources_1', exists: true, enabled: true },
      { path: leafFile, fileset: 'sources_1', exists: true, enabled: true },
    ],
  };

  // Even if slang-server is running for verilog_leaf.v, root must render Vhdl_Top instead of verilog_leaf
  h.hierarchy = async scope => scope === '' ? [{ kind: 'Instance', instName: 'verilog_leaf', declName: 'verilog_leaf', hasChildren: false }] : [];

  await h.app.selectProject(xpr);
  assert.equal(h.app.backend.running, true);
  assert.equal(h.lastStartOptions.project.top, undefined, 'VHDL-only top must not pass --top vhdl_top to slang-server');

  const roots = await h.app.hierChildren();
  assert.equal(roots.length, 1);
  assert.equal(roots[0].label, 'Vhdl_Top');
  const children = await h.app.hierChildren(roots[0]);
  assert.equal(children.length, 1);
  assert.equal(children[0].label, 'u_leaf : verilog_leaf');
});

test('mixed hierarchy also attaches VHDL module metadata when slang reports a blackbox Instance node inside generate scopes', timeout, async t => {
  const h = harness(t);
  const vTopText = 'module verilog_top(input wire clk);\n  if (1) begin : g_wrap\n    vhdl_sub u_vhdl(.clk_i(clk));\n  end\nendmodule\n';
  const vhdlSubText = [
    'entity VHDL_SUB is port (clk_i : in bit); end entity VHDL_SUB;',
    'architecture rtl of VHDL_SUB is',
    'begin',
    '  u_inner : entity work.verilog_inner port map (c => clk_i);',
    'end architecture rtl;',
    '',
  ].join('\n');
  const vInnerText = 'module verilog_inner(input wire c);\nendmodule\n';

  const topFile = h.setSource('gen_mix/verilog_top.v', vTopText);
  const subFile = h.setSource('gen_mix/vhdl_sub.vhd', vhdlSubText);
  const innerFile = h.setSource('gen_mix/verilog_inner.v', vInnerText);
  const xpr = path.resolve('synthetic-vhdl', 'gen_mix', 'gen_mix.xpr');
  h.projectFixture = {
    path: xpr, root: path.dirname(xpr), name: 'gen_mix', top: 'verilog_top', warnings: [],
    sourceFiles: [topFile, subFile, innerFile], includeDirs: [], defines: [],
    filesets: [{ name: 'sources_1', type: 'DesignSrcs' }],
    files: [topFile, subFile, innerFile].map(p => ({ path: p, fileset: 'sources_1', exists: true, enabled: true })),
  };

  h.hierarchy = async scope => {
    if (scope === '') return [{ kind: 'Instance', instName: 'verilog_top', declName: 'verilog_top' }];
    if (scope === 'verilog_top') return [{ kind: 'GenerateBlock', instName: 'g_wrap', declName: 'g_wrap' }];
    if (scope === 'verilog_top.g_wrap') return [{ kind: 'Instance', instName: 'u_vhdl', declName: 'vhdl_sub', hasChildren: false }];
    return [];
  };
  h.instancePaths = async modName => modName === 'verilog_top' ? ['verilog_top'] : [];

  await h.app.selectProject(xpr);
  const roots = await h.app.hierChildren();
  const genNodes = await h.app.hierChildren(roots[0]);
  const vhdlNodes = await h.app.hierChildren(genNodes[0]);
  assert.equal(vhdlNodes.length, 1);
  assert.equal(vhdlNodes[0].instName, 'u_vhdl');
  assert.equal(vhdlNodes[0].declName, 'VHDL_SUB');
  assert.equal(vhdlNodes[0].collapsibleState, h.vscode.TreeItemCollapsibleState.Collapsed, 'VHDL child with sub-instances stays expandable');
  assert.equal(vhdlNodes[0].command.command, 'fpgaWorkbench.openLocation');

  const innerNodes = await h.app.hierChildren(vhdlNodes[0]);
  assert.equal(innerNodes.length, 1);
  assert.equal(innerNodes[0].label, 'u_inner : verilog_inner');
});

test('split-file VHDL entity and architecture resolves port definitions, local references, upper port map, and hierarchy selection across files', timeout, async t => {
  const h = harness(t);

  const topText = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity split_top is',
    '  port (sys_clk : in std_logic; top_y : out std_logic);',
    'end entity split_top;',
    'architecture rtl of split_top is',
    'begin',
    '  u_proc : entity work.proc_unit port map (clk_i => sys_clk, y_o => top_y);',
    'end architecture rtl;',
    '',
  ].join('\n');

  // Deliberately use very different header comment lengths between entity and architecture files
  const entText = [
    '-- Header line 1 with extra padding to make line offsets differ substantially from architecture file',
    '-- Header line 2 with extra padding to ensure entity declaration byte offsets differ from arch file',
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity proc_unit is',
    '  port (',
    '    clk_i : in std_logic;',
    '    y_o   : out std_logic',
    '  );',
    'end entity proc_unit;',
    '',
  ].join('\n');

  const archText = [
    'architecture rtl of proc_unit is',
    '  signal stage_q : std_logic;',
    'begin',
    '  stage_q <= clk_i;',
    '  y_o <= stage_q;',
    'end architecture rtl;',
    '',
  ].join('\n');

  const topFile = h.setSource('split/split_top.vhd', topText);
  const entFile = h.setSource('split/proc_unit_ent.vhd', entText);
  const archFile = h.setSource('split/proc_unit_rtl.vhd', archText);
  const xpr = path.resolve('synthetic-vhdl', 'split', 'split.xpr');
  h.projectFixture = {
    path: xpr, root: path.dirname(xpr), name: 'split_vhdl', top: 'split_top', warnings: [],
    sourceFiles: [topFile, entFile, archFile], includeDirs: [], defines: [],
    filesets: [{ name: 'sources_1', type: 'DesignSrcs' }],
    files: [topFile, entFile, archFile].map(p => ({ path: p, fileset: 'sources_1', exists: true, enabled: true })),
  };

  await h.app.selectProject(xpr);
  const archDoc = h.document(archFile);
  const clkUsePos = h.app.position(archText, archText.indexOf('clk_i;'));

  const locations = await h.app.definitions(archDoc, clkUsePos);
  assert.ok(locations.some(item => canonical(item.uri.fsPath) === canonical(entFile)), 'includes port declaration in proc_unit_ent.vhd');
  assert.ok(locations.some(item => canonical(item.uri.fsPath) === canonical(archFile)), 'includes local port reference in proc_unit_rtl.vhd');
  assert.ok(locations.some(item => canonical(item.uri.fsPath) === canonical(topFile)), 'includes upper port map caller in split_top.vhd');

  const peek = await h.app.peekDefinitions(archDoc, clkUsePos);
  const upperExpr = peek.find(item => canonical(item.uri.fsPath) === canonical(topFile));
  assert.ok(upperExpr, 'peekDefinitions from split architecture resolves upper caller expression');
  assert.equal(topText.slice(h.app.offset(topText, upperExpr.range.start), h.app.offset(topText, upperExpr.range.end)), 'sys_clk');
});



test('bundled slang serves a mixed design through Workbench navigation and tree selection', {
  skip: process.platform !== 'win32', timeout: 30000
}, async t => {
  const scratch = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fpga-mixed-'));
  const h = harness(t, path.join(scratch, 'cache'));
  t.after(async () => {
    await h.app.backend.stop();
    fs.rmSync(scratch, { recursive: true, force: true });
  });
  const sources = {
    'shell.sv': 'module shell(input wire sys_clk);\n bridge u_bridge(.clk(sys_clk));\n for(genvar i=0;i<2;i++) begin : lanes\n bridge u_lane(.clk(sys_clk));\n if (0) bridge u_off(.clk(sys_clk));\n end\nendmodule\n',
    'bridge.vhd': 'entity bridge is port(clk : in bit); end;\n',
    'rtl.vhd': [
      'architecture rtl of bridge is',
      '  component leaf port(p : in bit); end component;',
      '  signal stage : bit;',
      'begin',
      '  stage <= clk;',
      '  u_leaf : leaf port map(p => stage);',
      'end;',
    ].join('\n'),
    'leaf.v': 'module leaf(input wire p);\n wire used = p;\nendmodule\n',
  };
  const files = {};
  for (const [name, source] of Object.entries(sources)) {
    files[name] = h.setSource(path.join(scratch, name), source);
    fs.writeFileSync(files[name], source);
  }
  const xpr = path.join(scratch, 'mixed.xpr');
  h.projectFixture = { path: xpr, root: scratch, name: 'mixed', top: 'shell', warnings: [],
    sourceFiles: Object.values(files), includeDirs: [], defines: [], filesets: [], files: [] };
  const originalLoad = Module._load;
  Module._load = function(request, ...args) {
    return request === 'vscode' ? h.vscode : originalLoad.call(this, request, ...args);
  };
  try {
    await h.app.selectProject(xpr);
  } finally {
    Module._load = originalLoad;
  }
  assert.equal(h.app.backend.running, true, h.logs.join('\n'));
  assert.ok(h.app.backend.client.child?.pid || h.app.backend.version);
  const [shell] = await h.app.hierChildren();
  const shellNodes = await h.app.hierChildren(shell);
  assert.deepEqual(Array.from(shellNodes, n => n.instName).sort(), ['lanes', 'u_bridge']);
  const bridge = shellNodes.find(n => n.instName === 'u_bridge');
  const lanes = shellNodes.find(n => n.instName === 'lanes');
  const iterations = await h.app.hierChildren(lanes);
  assert.equal(iterations.length, 2);
  const laneNodes = await h.app.hierChildren(iterations[0]);
  assert.equal(laneNodes.length, 1);
  const [lane] = laneNodes;
  assert.equal(lane?.instName, 'u_lane');
  const [leaf] = await h.app.hierChildren(bridge);
  assert.equal(bridge.module.path, files['bridge.vhd']);
  assert.equal(leaf.module.path, files['leaf.v']);
  const position = (name, marker) => {
    const start = sources[name].indexOf(marker);
    assert.notEqual(start, -1);
    return h.app.position(sources[name], start);
  };
  for (const [name, marker, expected] of [['shell.sv', 'u_bridge', bridge], ['shell.sv', 'u_lane', lane], ['rtl.vhd', 'u_leaf', leaf],
    ['rtl.vhd', 'signal stage', bridge]]) {
    const pos = position(name, marker);
    const selected = await h.app.syncHierarchySelection({ document: h.document(files[name]), selection: { active: pos, anchor: pos } });
    assert.equal(selected?.id, expected.id);
    assert.equal(h.hierView.selection[0]?.id, expected.id);
  }
  const check = async (method, name, marker, target, word) => {
    const doc = h.document(files[name]);
    const args = method === 'references' ? [false] : [];
    const items = await h.app[method](doc, position(name, marker), ...args);
    assert.ok(items.some(item => {
      const uri = item.targetUri || item.uri, range = item.targetSelectionRange || item.range;
      return canonical(uri.fsPath) === canonical(files[target]) &&
        sources[target].slice(h.app.offset(sources[target], range.start), h.app.offset(sources[target], range.end)) === word;
    }), method + ' ' + name + ' ' + marker + ' -> ' + target + ' ' + word + ': ' + JSON.stringify(items));
  };
  await check('definitionTargets', 'shell.sv', 'bridge u_bridge', 'bridge.vhd', 'bridge');
  await check('definitionTargets', 'shell.sv', 'clk(sys_clk)', 'bridge.vhd', 'clk');
  await check('definitionTargets', 'rtl.vhd', 'leaf port map', 'leaf.v', 'leaf');
  await check('definitionTargets', 'rtl.vhd', 'p =>', 'leaf.v', 'p');
  await check('definitionTargets', 'rtl.vhd', 'stage);', 'rtl.vhd', 'stage');
  await check('definitions', 'leaf.v', 'p);', 'rtl.vhd', 'p');
  await check('definitionTargets', 'leaf.v', 'leaf(', 'rtl.vhd', 'u_leaf');
  await check('peekDefinitions', 'leaf.v', 'p);', 'rtl.vhd', 'stage');
  await check('references', 'leaf.v', 'p);', 'rtl.vhd', 'p');
  await check('references', 'shell.sv', 'clk(sys_clk)', 'shell.sv', 'clk');
});

test('Outline, Sticky Scroll and hierarchy selection distinguish alternate architectures with identical instance offsets', timeout, async t => {
  const h = harness(t);
  const shell = 'entity shell is port(clock_in : in bit); end; architecture demo of shell is begin\n' +
    'a : entity work.stage(one) port map(clk => clock_in);\nb : entity work.stage(two) port map(clk => clock_in);\nend;';
  const ent = 'entity stage is port(clk : in bit); begin assert clk = clk; end entity;';
  const body = name => [
    'architecture ' + name + ' of stage is begin',
    '  group_a : block begin',
    '    lanes : for i in 0 to 3 generate',
    '      u : entity work.leaf port map(p => clk);',
    '    end generate;',
    '    modes : if true generate',
    '      v : entity work.leaf port map(p => clk);',
    '    elsif false generate',
    '      w : entity work.leaf port map(p => clk);',
    '    else generate',
    '      signal buf : bit;',
    '    begin',
    '      buf <= clk;',
    '      x : entity work.leaf port map(p => buf);',
    '    end generate;',
    '  end block;',
    'end architecture;',
  ].join('\n');
  const top = h.setSource('archs/shell.vhd', shell);
  const entity = h.setSource('archs/ent.vhd', ent);
  const first = h.setSource('archs/one.vhd', body('one'));
  const second = h.setSource('archs/two.vhdl', body('two'));
  const leaf = h.setSource('archs/leaf.vhd', 'entity leaf is port(p : in bit); end;');
  const xpr = path.join(path.dirname(entity), 'project.xpr');
  h.projectFixture = { path: xpr, root: path.dirname(entity), name: 'archs', top: 'shell', warnings: [],
    sourceFiles: [second, first, entity, leaf, top], includeDirs: [], defines: [], filesets: [], files: [] };
  await h.app.selectProject(xpr);

  const at = (doc, marker) => h.app.position(doc.getText(), doc.getText().indexOf(marker));
  const selection = (file, marker) => {
    const document = h.document(file), pos = at(document, marker);
    return h.app.syncHierarchySelection({document, selection:{active:pos, anchor:pos}});
  };
  for (const [file, label, parent] of [[first, 'one', 'a'], [second, 'two', 'b']]) {
    const doc = h.document(file);
    const [symbol] = h.symbolProvider.provideDocumentSymbols(doc);
    assert.ok(symbol instanceof h.vscode.DocumentSymbol);
    assert.equal(symbol.name, label);
    assert.equal(doc.offsetAt(symbol.range.start), 0);
    assert.equal(doc.offsetAt(symbol.range.end), doc.getText().length);
    assert.equal(doc.getText().slice(doc.offsetAt(symbol.selectionRange.start), doc.offsetAt(symbol.selectionRange.end)), label);
    const enclosing = await selection(file, 'architecture');
    assert.equal(enclosing.instName, parent);
    const [block] = await h.app.hierChildren(enclosing);
    assert.equal(block.label, 'group_a');
    const groups = await h.app.hierChildren(block);
    assert.deepEqual(Array.from(groups, n => n.label), ['lanes', 'modes']);
    for (const [scope, labels] of [[groups[0], ['u']], [groups[1], ['v', 'w', 'x']]]) {
      const children = await h.app.hierChildren(scope);
      assert.deepEqual(Array.from(children, n => n.instName), labels);
      for (const child of children) {
        assert.equal((await selection(file, child.instName + ' :')).id, child.id);
        assert.equal(h.hierView.selection[0].parentModulePath, file);
        assert.equal(h.reveals.at(-1).options.select, true);
      }
    }
  }
  const leafDoc = h.document(leaf);
  const leafPos = at(leafDoc, 'p :');
  const leafPorts = await h.app.definitions(leafDoc, leafPos);
  const leafActuals = await h.app.peekDefinitions(leafDoc, leafPos);
  for (const file of [first, second]) {
    assert.equal(leafPorts.filter(l => canonical(l.uri.fsPath) === canonical(file)).length, 4);
    const values = leafActuals.filter(l => canonical(l.uri.fsPath) === canonical(file)).map(l => {
      const doc = h.document(file);
      return doc.getText().slice(doc.offsetAt(l.range.start), doc.offsetAt(l.range.end));
    });
    assert.deepEqual(Array.from(values), ['clk', 'clk', 'clk', 'buf']);
  }
  assert.equal(h.symbolProvider.provideDocumentSymbols(h.document(entity))[0].name, 'stage');
  for (const [file, marker] of [[entity, 'clk :'], [second, 'clk);']]) {
    const doc = h.document(file), pos = at(doc, marker);
    const locations = await h.app.definitions(doc, pos);
    const refs = await h.app.references(doc, pos, true);
    for (const list of [locations, refs]) {
      const counts = [top, entity, first, second].map(p => list.filter(l => canonical(l.uri.fsPath) === canonical(p)).length);
      assert.deepEqual(counts, [2, 3, 4, 4]);
    }
    const peek = await h.app.peekDefinitions(doc, pos);
    const callers = peek.filter(l => canonical(l.uri.fsPath) === canonical(top));
    assert.deepEqual(Array.from(callers, l => shell.slice(h.app.offset(shell,l.range.start),h.app.offset(shell,l.range.end))), ['clock_in', 'clock_in']);
  }
});

test('external configurations select distinct component implementations under the same block', timeout, async t => {
  const h = harness(t);
  const top = h.setSource('cfg/top.vhd', 'entity shell is end; architecture rtl of shell is begin ' +
    'a : configuration work.cfg_a; b : configuration work.cfg_b; end;');
  const midText = 'entity middle is end; architecture rtl of middle is begin bank : block ' +
    'component sock port(pin : in bit); end component; begin u : sock port map(pin => \'1\'); end block; end;';
  const mid = h.setSource('cfg/middle.vhd', midText);
  const files = [top, mid];
  for (const tag of ['a', 'b']) {
    files.push(h.setSource('cfg/' + tag + '.vhd', 'entity leaf_' + tag + ' is port(d : in bit); end; ' +
      'architecture impl of leaf_' + tag + ' is begin end; configuration cfg_' + tag +
      ' of middle is for rtl for bank for all : sock use entity work.leaf_' + tag + '(impl) port map(d => pin); ' +
      'end for; end for; end for; end configuration;'));
  }
  const xpr = path.join(path.dirname(top), 'cfg.xpr');
  h.projectFixture = { path: xpr, root: path.dirname(top), name: 'cfg', top: 'shell', warnings: [],
    sourceFiles: files, includeDirs: [], defines: [], filesets: [], files: [] };
  await h.app.selectProject(xpr);
  const [root] = await h.app.hierChildren();
  const parents = await h.app.hierChildren(root);
  assert.equal(parents.length, 2);
  for (const parent of parents) {
    const [bank] = await h.app.hierChildren(parent);
    const [instance] = await h.app.hierChildren(bank);
    assert.equal(instance.module?.name, 'leaf_' + parent.instName);
  }
  for (const marker of ['sock port map', 'pin =>']) {
    const doc = h.document(mid);
    const items = await h.app.definitionTargets(doc, h.app.position(midText, midText.indexOf(marker)));
    assert.deepEqual(Array.from(items, l => path.basename(l.uri.fsPath)).sort(), ['a.vhd', 'b.vhd']);
  }
  for (const file of files.slice(2)) {
    const doc = h.document(file);
    const items = await h.app.peekDefinitions(doc, h.app.position(doc.getText(), doc.getText().indexOf('d :')));
    const caller = items.find(l => l.uri.fsPath === mid);
    assert.ok(caller);
    assert.equal(midText.slice(h.app.offset(midText,caller.range.start),h.app.offset(midText,caller.range.end)), "'1'");
  }
});
