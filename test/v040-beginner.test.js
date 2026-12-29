'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { minimatch } = require('minimatch');

const rootDir = path.resolve(__dirname, '..');
const extensionSource = fs.readFileSync(path.join(rootDir, 'src/extension.js'), 'utf8');
const xprMod = require('../src/xpr');
const indexer = require('../src/indexer');
const { discoverLintTools, resolveLintExecutable } = require('../src/lint-process');
const { encodeText } = require('../src/encoding-guard');

class Emitter {
  constructor() { this.listeners = new Set(); }
  event = fn => { this.listeners.add(fn); return { dispose: () => this.listeners.delete(fn) }; };
  fire(val) { for (const fn of [...this.listeners]) fn(val); }
  dispose() { this.listeners.clear(); }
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

function createV040Harness(t, workspaceFolderPath, initialConfig = {}) {
  const configValues = new Map(Object.entries(initialConfig));
  const langConfigGlobal = new Map();
  const state = new Map();
  const globalState = new Map();
  const disposable = () => ({ disposed: false, dispose() { this.disposed = true; } });
  const uri = file => ({
    scheme: 'file',
    fsPath: path.resolve(file),
    toString() { return pathToFileURL(this.fsPath).href; },
  });

  const events = Object.fromEntries([
    'change', 'open', 'close', 'save', 'willSave', 'configuration', 'folders', 'activeEditor', 'selection', 'visibleRanges',
  ].map(name => [name, new Emitter()]));

  const h = {
    uri,
    events,
    configValues,
    langConfigGlobal,
    state,
    globalState,
    commands: new Map(),
    executedCommands: [],
    treeViews: new Map(),
    statusItems: [],
    decorations: [],
    diagnosticCollections: new Map(),
    logs: [],
    infos: [],
    warnings: [],
    errors: [],
    nextInfoChoice: undefined,
    nextWarningChoice: undefined,
    nextQuickPick: undefined,
    nextInputBox: undefined,
    nextSaveUri: undefined,
    diagnosticsData: [],
  };

  class Position { constructor(line, character) { this.line = line; this.character = character; } }
  class Range {
    constructor(a, b, c, d) {
      this.start = typeof a === 'number' ? new Position(a, b) : a;
      this.end = typeof a === 'number' ? new Position(c, d) : b;
    }
  }
  class Selection extends Range {
    constructor(a, b, c, d) {
      const anchor = typeof a === 'number' ? new Position(a, b) : a;
      const active = typeof a === 'number' ? new Position(c, d) : b;
      const forward = anchor.line < active.line || (anchor.line === active.line && anchor.character <= active.character);
      super(forward ? anchor : active, forward ? active : anchor);
      this.anchor = anchor;
      this.active = active;
      this.isEmpty = anchor.line === active.line && anchor.character === active.character;
    }
  }

  class Backend {
    constructor() { this.running = false; this.status = '结构索引'; this.diagnosticsCounts = { errors: 0, warnings: 0 }; }
    async start(opts) {
      this.onDiagnostics = opts.onDiagnostics;
      h.backend = this;
      return false;
    }
    async stop() { this.running = false; }
    definitions() { return []; }
    parentConnections() { return []; }
    references() { return []; }
    hierarchy() { return []; }
    instancePaths() { return []; }
    getDiagnostics() { return h.diagnosticsData; }
    async changed() {}
    async showHierarchy() {}
  }

  const vscode = {
    Uri: {
      file: uri,
      parse: value => {
        const parsed = new URL(value);
        let p = decodeURIComponent(parsed.pathname);
        if (process.platform === 'win32') p = p.replace(/^\/([A-Za-z]:)/, '$1');
        return { scheme: parsed.protocol.slice(0, -1), fsPath: path.resolve(p), path: parsed.pathname, toString: () => value };
      },
    },
    EventEmitter: Emitter,
    Position,
    Range,
    Selection,
    Location: class { constructor(u, r) { this.uri = u; this.range = r; } },
    TreeItem: class { constructor(label, collapsibleState) { this.label = label; this.collapsibleState = collapsibleState; } },
    ThemeIcon: class { constructor(id) { this.id = id; } },
    ThemeColor: class { constructor(id) { this.id = id; } },
    MarkdownString: class { constructor(value = '') { this.value = value; this.isTrusted = false; } },
    Hover: class { constructor(contents, range) { this.contents = contents; this.range = range; } },
    CodeLens: class { constructor(range, command) { this.range = range; this.command = command; } },
    CompletionItem: class { constructor(label, kind) { this.label = label; this.kind = kind; } },
    CompletionItemKind: { Interface: 7, Field: 4, Constant: 20, Variable: 5, Module: 8, Keyword: 13 },
    DocumentHighlight: class { constructor(range, kind = 0) { this.range = range; this.kind = kind; } },
    DocumentHighlightKind: { Text: 0, Read: 1, Write: 2 },
    SnippetString: class { constructor(value) { this.value = value; } },
    Diagnostic: class { constructor(range, message, severity) { this.range = range; this.message = message; this.severity = severity; } },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    DiagnosticTag: { Unnecessary: 1, Deprecated: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    TextEditorCursorStyle: { Line: 1, Block: 2, Underline: 3, LineThin: 4, BlockOutline: 5, UnderlineThin: 6 },
    TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
    DecorationRangeBehavior: { ClosedClosed: 1 },
    ColorThemeKind: { Light: 1, Dark: 2 },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    DocumentSymbol: class {
      constructor(name, detail, kind, range, selectionRange) {
        Object.assign(this, { name, detail, kind, range, selectionRange, children: [] });
      }
    },
    SymbolKind: { Module: 2 },
    CancellationTokenSource: class { constructor() { this.token = { isCancellationRequested: false }; } dispose() {} },
    RelativePattern: class { constructor(base, pattern) { this.base = base; this.pattern = pattern; } },
    window: {
      state: { focused: true },
      activeTextEditor: undefined,
      visibleTextEditors: [],
      activeColorTheme: { kind: 2 },
      onDidChangeWindowState: () => disposable(),
      onDidChangeActiveTextEditor: events.activeEditor.event,
      onDidChangeVisibleTextEditors: () => disposable(),
      onDidChangeTextEditorSelection: events.selection.event,
      onDidChangeTextEditorVisibleRanges: events.visibleRanges.event,
      onDidChangeTextEditorOptions: () => disposable(),
      onDidChangeActiveColorTheme: () => disposable(),
      createOutputChannel: () => ({ ...disposable(), appendLine: line => h.logs.push(line), show() {} }),
      createStatusBarItem: (alignment, priority) => {
        const item = { ...disposable(), alignment, priority, show() { this.shown = true; }, hide() { this.shown = false; } };
        h.statusItems.push(item);
        return item;
      },
      createTextEditorDecorationType: opts => {
        const dec = { ...disposable(), opts };
        h.decorations.push(dec);
        return dec;
      },
      createTreeView: (id, options) => {
        const view = { ...disposable(), id, options, visible: true, selection: [], onDidChangeVisibility: () => disposable(), reveal: async () => {} };
        h.treeViews.set(id, view);
        return view;
      },
      withProgress: async (_opts, fn) => fn(),
      showOpenDialog: async () => undefined,
      showSaveDialog: async () => h.nextSaveUri,
      showInputBox: async opts => (typeof h.nextInputBox === 'function' ? h.nextInputBox(opts) : h.nextInputBox),
      showQuickPick: async (items, opts) => (typeof h.nextQuickPick === 'function' ? h.nextQuickPick(items, opts) : h.nextQuickPick),
      showTextDocument: async docOrUri => { h.lastShownDoc = docOrUri; return docOrUri; },
      showInformationMessage: async (msg, ...actions) => {
        h.infos.push({ msg, actions });
        return typeof h.nextInfoChoice === 'function' ? h.nextInfoChoice(msg, actions) : h.nextInfoChoice;
      },
      showWarningMessage: async (msg, ...actions) => {
        h.warnings.push({ msg, actions });
        return typeof h.nextWarningChoice === 'function' ? h.nextWarningChoice(msg, actions) : h.nextWarningChoice;
      },
      showErrorMessage: msg => h.errors.push(msg),
    },
    workspace: {
      isTrusted: true,
      textDocuments: [],
      workspaceFolders: workspaceFolderPath ? [{ name: 'ws', uri: uri(workspaceFolderPath) }] : [],
      getWorkspaceFolder: u => (workspaceFolderPath && u?.fsPath?.startsWith(path.resolve(workspaceFolderPath)) ? { name: 'ws', uri: uri(workspaceFolderPath) } : undefined),
      registerTextDocumentContentProvider: () => disposable(),
      openTextDocument: async u => h.makeDoc(u.fsPath || u),
      getConfiguration: (section, scope) => {
        if ((section === 'editor.minimap' || section === 'files') && scope?.languageId) {
          const prefix = `${section}:${scope.languageId}:`;
          return {
            get: (k, fb) => (langConfigGlobal.has(prefix + k) ? langConfigGlobal.get(prefix + k) : fb),
            inspect: k => ({ globalLanguageValue: langConfigGlobal.get(prefix + k) }),
            update: async (k, val) => {
              if (val === undefined) langConfigGlobal.delete(prefix + k);
              else langConfigGlobal.set(prefix + k, val);
            },
          };
        }
        return {
          get: (k, fb) => (configValues.has(k) ? configValues.get(k) : fb),
          inspect: () => ({}),
          update: async (k, val) => {
            if (val === undefined) configValues.delete(k);
            else configValues.set(k, val);
            events.configuration.fire({ affectsConfiguration: name => name === 'fpgaWorkbench' || name === `fpgaWorkbench.${k}` });
          },
        };
      },
      onDidChangeTextDocument: events.change.event,
      onDidOpenTextDocument: events.open.event,
      onDidCloseTextDocument: events.close.event,
      onDidSaveTextDocument: events.save.event,
      onWillSaveTextDocument: events.willSave.event,
      onDidChangeConfiguration: events.configuration.event,
      onDidChangeWorkspaceFolders: events.folders.event,
      createFileSystemWatcher: () => ({ ...disposable(), onDidChange: () => disposable(), onDidCreate: () => disposable(), onDidDelete: () => disposable() }),
      fs: { writeFile: async (u, bytes) => fsp.writeFile(u.fsPath, Buffer.from(bytes)) },
    },
    languages: {
      registerDefinitionProvider: (sel, provider) => {
        if (Array.isArray(sel) && sel.some(s => /qsf/i.test(s?.pattern || ''))) h.constraintDefinitionProvider = provider;
        else if (!sel?.scheme || sel.scheme !== 'fpga-candidates') h.hdlDefinitionProvider = provider;
        return disposable();
      },
      registerHoverProvider: (sel, provider) => {
        if (Array.isArray(sel) && sel.some(s => /qsf/i.test(s?.pattern || ''))) h.constraintHoverProvider = provider;
        else h.hdlHoverProvider = provider;
        return disposable();
      },
      registerCodeLensProvider: (sel, provider) => {
        if (sel?.scheme !== 'fpga-candidates') h.portCodeLensProvider = provider;
        return disposable();
      },
      registerCompletionItemProvider: (sel, provider) => {
        if (Array.isArray(sel) && sel.some(s => /qsf/i.test(s?.pattern || ''))) h.constraintCompletionProvider = provider;
        else h.hdlCompletionProvider = provider;
        return disposable();
      },
      registerReferenceProvider: () => disposable(),
      registerDocumentHighlightProvider: (sel, provider) => {
        h.documentHighlightSelector = sel;
        h.documentHighlightProvider = provider;
        return disposable();
      },
      registerDocumentSymbolProvider: () => disposable(),
      createDiagnosticCollection: name => {
        const entries = new Map();
        const col = {
          ...disposable(),
          name,
          entries,
          clearCount: 0,
          set: (u, d) => entries.set(u.fsPath || u.toString(), d),
          delete: u => entries.delete(u.fsPath || u.toString()),
          clear: () => { col.clearCount++; entries.clear(); },
        };
        h.diagnosticCollections.set(name, col);
        return col;
      },
    },
    commands: {
      registerCommand: (name, fn) => { h.commands.set(name, fn); return disposable(); },
      executeCommand: async (name, ...args) => {
        h.executedCommands.push({ name, args });
        if (h.commands.has(name)) return h.commands.get(name)(...args);
      },
    },
  };

  h.makeDoc = (filePath, textOverride, languageIdOverride) => {
    const full = path.resolve(filePath);
    let currentText = textOverride ?? fs.readFileSync(full, 'utf8');
    const ext = path.extname(full).toLowerCase();
    const langMap = { '.v': 'verilog', '.sv': 'systemverilog', '.vhd': 'vhdl', '.xdc': 'xdc', '.sdc': 'sdc', '.qsf': 'qsf', '.cst': 'cst', '.lpf': 'lpf', '.pdc': 'pdc' };
    const doc = {
      uri: uri(full),
      languageId: languageIdOverride || langMap[ext] || 'verilog',
      version: 1,
      get lineCount() { return currentText.split(/\r\n|\n|\r/).length; },
      lineAt: idx => ({ text: currentText.split(/\r\n|\n|\r/)[idx] ?? '' }),
      getText: range => {
        if (!range) return currentText;
        return currentText.slice(offsetAt(currentText, range.start), offsetAt(currentText, range.end));
      },
      offsetAt: pos => offsetAt(currentText, pos),
      positionAt: off => positionAt(currentText, off),
      _setText(next) { currentText = next; this.version++; },
    };
    return doc;
  };

  h.makeEditor = (doc, line = 0, character = 0) => {
    const editor = {
      document: doc,
      selection: new Selection(line, character, line, character),
      selections: [new Selection(line, character, line, character)],
      visibleRanges: [{ start: { line: 0 }, end: { line: Math.max(0, doc.lineCount - 1) } }],
      options: { tabSize: 4, insertSpaces: true, cursorStyle: 1 },
      setDecorations() {},
      revealRange() {},
      edit: async fn => {
        const edits = [];
        const builder = {
          insert: (pos, txt) => edits.push({ start: doc.offsetAt(pos), end: doc.offsetAt(pos), txt }),
          replace: (rng, txt) => edits.push({ start: doc.offsetAt(rng.start), end: doc.offsetAt(rng.end), txt }),
        };
        fn(builder);
        edits.sort((a, b) => b.start - a.start);
        let next = doc.getText();
        for (const e of edits) next = next.slice(0, e.start) + e.txt + next.slice(e.end);
        doc._setText(next);
        return true;
      },
    };
    vscode.window.activeTextEditor = editor;
    vscode.window.visibleTextEditors = [editor];
    return editor;
  };

  const context = {
    subscriptions: [],
    extensionPath: rootDir,
    globalStorageUri: uri(path.join(workspaceFolderPath || os.tmpdir(), '.storage')),
    globalState: {
      get: (k, fb) => (globalState.has(k) ? globalState.get(k) : fb),
      update: async (k, v) => { if (v === undefined) globalState.delete(k); else globalState.set(k, v); },
    },
    workspaceState: {
      get: (k, fb) => (state.has(k) ? state.get(k) : fb),
      update: async (k, v) => { if (v === undefined) state.delete(k); else state.set(k, v); },
    },
  };

  const imports = {
    vscode,
    'node:path': path,
    'node:fs/promises': fsp,
    './xpr': xprMod,
    './candidates': require('../src/candidates'),
    './indexer': indexer,
    './slang': { SlangBackend: Backend },
    './encoding': require('../src/encoding'),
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
    './lint-view': require('../src/lint-view'),
    './linting': require('../src/linting'),
  };

  const mod = { exports: {} };
  vm.runInNewContext(extensionSource, {
    module: mod,
    exports: mod.exports,
    process: { platform: process.platform, env: process.env },
    Buffer,
    URL,
    require: name => {
      if (!(name in imports)) throw new Error(`Unexpected require in extension.js: ${name}`);
      return imports[name];
    },
    setTimeout,
    clearTimeout,
  }, { filename: 'extension.js' });

  h.activated = mod.exports.activate(context);
  h.app = h.activated.workbench;
  h.vscode = vscode;
  h.context = context;

  t.after(async () => {
    await mod.exports.deactivate();
    for (const sub of context.subscriptions) sub?.dispose?.();
  });
  return h;
}

test('0.4.2 manifest ships walkthroughs, beginner snippets, QSF/CST grammars, Control Center view, manual refresh icons, and preserved defaults', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(rootDir, 'package-lock.json'), 'utf8'));
  assert.equal(pkg.version, '0.4.2');
  assert.equal(lock.version, '0.4.2');
  assert.equal(lock.packages[''].version, '0.4.2');

  const props = pkg.contributes.configuration.properties;
  assert.equal(props['fpgaWorkbench.cursor.style'].default, 'block');
  assert.equal(props['fpgaWorkbench.cursor.cursorStyle'].default, 'inherit');
  assert.equal(props['fpgaWorkbench.cursor.inlinePosition'].default, false);
  assert.equal(props['fpgaWorkbench.cursor.statusBar'].default, false);
  assert.deepEqual(props['fpgaWorkbench.cursor.colorColumns'].default, []);
  assert.equal(props['fpgaWorkbench.constraints.portCodeLens'].default, false);
  assert.equal(props['fpgaWorkbench.hover.enabled'].default, false);
  assert.equal(props['fpgaWorkbench.minimap.commentHeaders'].default, false);
  assert.equal(props['fpgaWorkbench.diagnostics.slangScope'].default, 'activeFile');
  assert.equal(props['fpgaWorkbench.encoding.guard'].default, true);
  assert.equal(props['fpgaWorkbench.completion.enabled'].default, true);
  assert.equal(props['fpgaWorkbench.editing.autoCloseBlocks'].default, true);
  assert.equal(props['fpgaWorkbench.diagnostics.chineseHints'].default, true);

  // Control Center is the top view in sidebar and exposes circular $(refresh) across all sidebar headers & inline project rows
  assert.equal(pkg.contributes.views.fpgaWorkbench[0].id, 'fpgaWorkbench.controls');
  const titleRefresh = pkg.contributes.menus['view/title'].filter(m => m.command === 'fpgaWorkbench.refresh');
  assert.ok(titleRefresh.some(m => m.when === 'view == fpgaWorkbench.controls' && m.group === 'navigation@1'));
  assert.ok(titleRefresh.some(m => m.when === 'view == fpgaWorkbench.files && fpgaWorkbench.hasProject' && m.group === 'navigation@3'));
  assert.ok(titleRefresh.some(m => m.when === 'view == fpgaWorkbench.files && !fpgaWorkbench.hasProject' && m.group === 'navigation@3'));
  assert.ok(titleRefresh.some(m => m.when === 'view == fpgaWorkbench.hierarchy && fpgaWorkbench.hasProject' && m.group === 'navigation@2'));
  assert.ok(titleRefresh.some(m => m.when === 'view == fpgaWorkbench.lint' && m.group === 'navigation@4'));

  const itemRefresh = pkg.contributes.menus['view/item/context'].filter(m => m.command === 'fpgaWorkbench.refresh');
  assert.ok(itemRefresh.some(m => m.when === 'view == fpgaWorkbench.controls && viewItem == fpgaWorkbench.ccProject' && m.group === 'inline@1'));
  assert.ok(itemRefresh.some(m => m.when === 'view == fpgaWorkbench.files && viewItem == fpgaWorkbench.project' && m.group === 'inline@1'));
  assert.ok(itemRefresh.some(m => m.when === 'view == fpgaWorkbench.files && viewItem == fpgaWorkbench.project' && m.group === 'project@2'));
  assert.ok(itemRefresh.some(m => m.when === 'view == fpgaWorkbench.lint && viewItem == fpgaWorkbench.lintSlang' && m.group === 'inline@1'));

  // QSF & CST languages + grammars exist
  for (const langId of ['qsf', 'cst']) {
    assert.ok(pkg.contributes.languages.some(l => l.id === langId), `Missing language ${langId}`);
    const grammar = pkg.contributes.grammars.find(g => g.language === langId);
    assert.ok(grammar && fs.existsSync(path.join(rootDir, grammar.path)), `Missing grammar for ${langId}`);
  }

  // Walkthroughs & snippets are valid and allowed into VSIX by .vscodeignore
  const ignoreLines = fs.readFileSync(path.join(rootDir, '.vscodeignore'), 'utf8').split(/\r?\n/);
  const isAllowed = relPath => ignoreLines.some(p => p.startsWith('!') && minimatch(relPath.replace(/\\/g, '/'), p.slice(1)));

  const wt = pkg.contributes.walkthroughs.find(w => w.id === 'fpgaBeginner');
  assert.ok(wt && wt.steps.length === 5);
  for (const step of wt.steps) {
    const mdRel = step.media.markdown;
    assert.ok(fs.existsSync(path.join(rootDir, mdRel)), `Missing walkthrough ${mdRel}`);
    assert.ok(isAllowed(mdRel), `.vscodeignore must allow ${mdRel}`);
  }
  for (const snip of pkg.contributes.snippets) {
    const rel = snip.path.replace(/^\.\//, '');
    JSON.parse(fs.readFileSync(path.join(rootDir, rel), 'utf8'));
    assert.ok(isAllowed(rel), `.vscodeignore must allow ${rel}`);
  }

  // Every contributed command in menusexists in contributes.commands
  const declaredCommands = new Set(pkg.contributes.commands.map(c => c.command));
  for (const group of Object.values(pkg.contributes.menus)) {
    for (const entry of group) {
      assert.ok(declaredCommands.has(entry.command), `Menu references undeclared command ${entry.command}`);
    }
  }
});

test('end-to-end Quartus (.qpf/.qsf) and Gowin (.gprj/.cst) load, jump to top RTL, complete ports, and show constraints', async t => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'fpga-v040-eda-'));
  t.after(async () => fsp.rm(tmp, { recursive: true, force: true }));

  // 1. Quartus project
  const qDir = path.join(tmp, 'quartus_demo');
  await fsp.mkdir(qDir, { recursive: true });
  const qRtl = path.join(qDir, 'top_q.v');
  const qpf = path.join(qDir, 'demo.qpf');
  const qsf = path.join(qDir, 'demo.qsf');
  await fsp.writeFile(qRtl, [
    'module top_q (',
    '  input  wire       sys_clk,',
    '  output wire [3:0] led',
    ');',
    '  wire [3:0] inner_cnt;',
    '  assign led = inner_cnt;',
    'endmodule',
  ].join('\n'));
  await fsp.writeFile(qpf, 'PROJECT_REVISION = "demo"\n');
  await fsp.writeFile(qsf, [
    'set_global_assignment -name FAMILY "Cyclone IV E"',
    'set_global_assignment -name DEVICE EP4CE10F17C8',
    'set_global_assignment -name TOP_LEVEL_ENTITY top_q',
    'set_global_assignment -name LAST_QUARTUS_VERSION "23.1std.0 Lite Edition"',
    'set_global_assignment -name VERILOG_FILE top_q.v',
    'set_location_assignment PIN_E1 -to sys_clk',
    'set_instance_assignment -name IO_STANDARD "3.3-V LVTTL" -to sys_clk',
    'set_location_assignment PIN_D11 -to led[0]',
  ].join('\n'));

  // 2. Gowin project
  const gDir = path.join(tmp, 'gowin_demo');
  await fsp.mkdir(gDir, { recursive: true });
  const gRtl = path.join(gDir, 'top_gw.v');
  const gprj = path.join(gDir, 'gw_demo.gprj');
  const cst = path.join(gDir, 'pins.cst');
  await fsp.writeFile(gRtl, [
    'module top_gw (',
    '  input  wire clk_27m,',
    '  output wire tx_o',
    ');',
    '  assign tx_o = clk_27m;',
    'endmodule',
  ].join('\n'));
  await fsp.writeFile(cst, [
    'IO_LOC "clk_27m" 52;',
    'IO_PORT "clk_27m" IO_TYPE=LVCMOS33 PULL_MODE=UP;',
    'IO_LOC "tx_o" 17;',
  ].join('\n'));
  await fsp.writeFile(gprj, [
    '<?xml version="1" encoding="UTF-8"?>',
    '<!DOCTYPE gowin-fpga-project>',
    '<Project>',
    '  <Template>FPGA</Template>',
    '  <Version>1.9.9</Version>',
    '  <Device name="GW1NR-9C" pn="GW1NR-LV9QN88PC6/I5">gw1nr9c-004</Device>',
    '  <FileList>',
    '    <File path="top_gw.v" type="file.verilog" enable="1"/>',
    '    <File path="pins.cst" type="file.cst" enable="1"/>',
    '  </FileList>',
    '</Project>',
  ].join('\n'));

  const h = createV040Harness(t, qDir);
  await h.app.restoring;

  // Startup auto-discovery found demo.qpf in qDir; manual refresh before project load re-discovers workspace projects cleanly
  let ccRootsBefore = h.activated.controlCenter.getChildren();
  assert.equal(ccRootsBefore.length, 4);
  assert.match(ccRootsBefore[0].children[0].label, /发现工程：demo/);
  await h.commands.get('fpgaWorkbench.refresh')();
  ccRootsBefore = h.activated.controlCenter.getChildren();
  assert.match(ccRootsBefore[0].children[0].label, /发现工程：demo/);

  // Load Quartus project and verify manual refresh reloads project index and renders Control Center refresh row
  await h.commands.get('fpgaWorkbench.selectProject')(qpf);
  assert.equal(h.app.project.projectType, 'quartus');
  assert.equal(h.app.project.top, 'top_q');
  const revBeforeRefresh = h.app.revision;
  await h.commands.get('fpgaWorkbench.refresh')();
  assert.ok(h.app.revision > revBeforeRefresh, 'fpgaWorkbench.refresh reloads active project');
  const ccProjectKids = h.activated.controlCenter.getChildren()[0].children;
  assert.equal(ccProjectKids[0].contextValue, 'fpgaWorkbench.ccProject');
  assert.equal(ccProjectKids[1].id, 'cc:project:refresh');
  assert.equal(ccProjectKids[1].command.command, 'fpgaWorkbench.refresh');
  await h.commands.get('fpgaWorkbench.projectInfo')();
  assert.ok(h.logs.some(line => line.includes('Quartus：23.1std.0 Lite Edition')));

  // Jump from QSF pin constraint back to top_q.v
  const qsfDoc = h.makeDoc(qsf);
  const qsfText = qsfDoc.getText();
  const qsfPos = qsfDoc.positionAt(qsfText.indexOf('sys_clk') + 2);
  const defs = h.constraintDefinitionProvider.provideDefinition(qsfDoc, qsfPos);
  assert.equal(defs.length, 1);
  assert.equal(defs[0].uri.fsPath, qRtl);

  // Toggle hover & CodeLens commands from Control Center
  assert.equal(await h.commands.get('fpgaWorkbench.toggleHover')(), true);
  const qsfHover = h.constraintHoverProvider.provideHover(qsfDoc, qsfPos);
  assert.ok(qsfHover);
  assert.match(qsfHover.contents.value, /E1/);

  assert.equal(await h.commands.get('fpgaWorkbench.togglePortCodeLens')(), true);
  const qRtlDoc = h.makeDoc(qRtl);
  const lenses = h.portCodeLensProvider.provideCodeLenses(qRtlDoc);
  assert.ok(lenses.some(l => l.command.title.includes('E1')));

  // HDL Completion & Constraint Completion
  const hdlItems = h.hdlCompletionProvider.provideCompletionItems(
    qRtlDoc,
    qRtlDoc.positionAt(qRtlDoc.getText().indexOf('inner_cnt;'))
  );
  assert.ok(hdlItems.some(i => i.label === 'sys_clk'));
  assert.ok(hdlItems.some(i => i.label === 'inner_cnt'));

  const qsfEditDoc = h.makeDoc(qsf, qsfText + '\nset_location_assignment PIN_F3 -to le');
  const cstCompItems = h.constraintCompletionProvider.provideCompletionItems(
    qsfEditDoc,
    qsfEditDoc.positionAt(qsfEditDoc.getText().length)
  );
  assert.ok(cstCompItems.some(i => i.label === 'led[0]'));

  // Load Gowin project & jump from CST to top_gw.v
  await h.commands.get('fpgaWorkbench.selectProject')(gprj);
  assert.equal(h.app.project.projectType, 'gowin');
  assert.equal(h.app.project.top, 'top_gw');
  const cstDoc = h.makeDoc(cst);
  const cstDefs = h.constraintDefinitionProvider.provideDefinition(
    cstDoc,
    cstDoc.positionAt(cstDoc.getText().indexOf('clk_27m') + 2)
  );
  assert.equal(cstDefs.length, 1);
  assert.equal(cstDefs[0].uri.fsPath, gRtl);
});

test('end-to-end editing tools, block jump, colorColumns, encoding guard, zero-PATH lint discovery, and Chinese hints', async t => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'fpga-v040-tools-'));
  t.after(async () => fsp.rm(tmp, { recursive: true, force: true }));

  const childFile = path.join(tmp, 'uart_tx.v');
  const topFile = path.join(tmp, 'top_sys.v');
  const xprFile = path.join(tmp, 'legacy.xpr');
  await fsp.writeFile(childFile, [
    'module uart_tx (',
    '  input wire clk,',
    '  input wire rst_n,',
    '  output wire [7:0] tx_data,',
    '  output wire tx_valid',
    ');',
    '  always @(posedge clk) begin',
    '    if (!rst_n) begin',
    '    end',
    '  end',
    'endmodule',
  ].join('\n'));
  await fsp.writeFile(topFile, [
    'module top_sys(',
    'input wire clk,',
    'input wire rst_n',
    ');',
    '  uart_tx u_tx (',
    '    .clk(clk),',
    '    .rst_n(rst_n),',
    '    .tx_data(auto_tx_bus),',
    '    .tx_valid(auto_tx_vld)',
    '  );',
    'endmodule',
  ].join('\n'));
  await fsp.writeFile(xprFile, [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!-- Product Version: Vivado v2023.2 (64-bit) -->',
    '<Project Version="7" Minor="65" Path="legacy.xpr">',
    '  <Configuration><Option Name="Part" Val="xc7a35tfgg484-2"/></Configuration>',
    '  <FileSets>',
    '    <FileSet Name="sources_1" Type="DesignSrcs" RelSrcDir="$PSRCDIR/sources_1">',
    '      <File Path="$PPRDIR/uart_tx.v"/>',
    '      <File Path="$PPRDIR/top_sys.v"/>',
    '      <Config><Option Name="TopModule" Val="top_sys"/></Config>',
    '    </FileSet>',
    '  </FileSets>',
    '</Project>',
  ].join('\n'));

  const h = createV040Harness(t, tmp);
  await h.commands.get('fpgaWorkbench.selectProject')(xprFile);

  // 1. Vivado 2023.2 (< 2024.2) recommends GB2312
  const advice = await h.commands.get('fpgaWorkbench.encodingAdvice')();
  assert.equal(advice.recommendation.encoding, 'gb2312');

  // 2. GB2312 disk file opened with \uFFFD triggers mojibake warning without rewriting disk
  const gbkFile = path.join(tmp, 'gbk_comment.v');
  const gbkBytes = encodeText('// 中文状态机注释\nmodule gbk_m; endmodule\n', 'gb2312');
  await fsp.writeFile(gbkFile, gbkBytes);
  const mojibakeDoc = h.makeDoc(gbkFile, '// \uFFFD\uFFFD\uFFFD\nmodule gbk_m; endmodule\n');
  await h.activated.encodingGuard.inspectDocument(mojibakeDoc, { onSave: true });
  assert.ok(h.warnings.some(w => w.msg.includes('GB2312')));
  assert.deepEqual(await fsp.readFile(gbkFile), gbkBytes, 'Must never silently rewrite source file');

  // 3. Auto-declare missing instance wires + align code
  const topDoc = h.makeDoc(topFile);
  const instOffset = topDoc.getText().indexOf('u_tx');
  const instPos = topDoc.positionAt(instOffset);
  h.makeEditor(topDoc, instPos.line, instPos.character);
  const wireRes = await h.commands.get('fpgaWorkbench.declareInstanceWires')();
  assert.equal(wireRes.count, 2);
  assert.match(topDoc.getText(), /wire\s+\[7:0\]\s+auto_tx_bus;/);
  assert.match(topDoc.getText(), /wire\s+auto_tx_vld;/);

  await h.commands.get('fpgaWorkbench.alignCode')();
  assert.ok(h.infos.some(i => i.msg.includes('代码列对齐')));

  // 4. Paired block jump (begin <-> end) & single-level DocumentHighlightProvider
  const childDoc = h.makeDoc(childFile);
  const outerBeginPos = childDoc.positionAt(childDoc.getText().indexOf('begin'));
  const childEditor = h.makeEditor(childDoc, outerBeginPos.line, outerBeginPos.character);
  const jumped = await h.commands.get('fpgaWorkbench.jumpToMatchingBlock')();
  assert.ok(jumped);
  assert.equal(childEditor.selection.active.line, 9); // outer `end` on line 10 (0-based 9)

  assert.ok(h.documentHighlightProvider, 'DocumentHighlightProvider must be registered');
  const innerEndPos = childDoc.positionAt(childDoc.getText().indexOf('    end') + 4);
  const innerEndHighlights = h.documentHighlightProvider.provideDocumentHighlights(childDoc, innerEndPos);
  assert.equal(innerEndHighlights.length, 2, 'Clicking inner end highlights ONLY its matched inner begin + inner end');
  assert.deepEqual(
    innerEndHighlights.map(item => item.range.start.line),
    [7, 8]
  );
  const ifPos = childDoc.positionAt(childDoc.getText().indexOf('if (!rst_n)'));
  const ifHighlights = h.documentHighlightProvider.provideDocumentHighlights(childDoc, ifPos);
  assert.equal(ifHighlights.length, 1, 'Reserved keyword if returns 1-element array to block textual fallback');
  const clkHighlights = h.documentHighlightProvider.provideDocumentHighlights(
    childDoc,
    childDoc.positionAt(childDoc.getText().indexOf('clk,'))
  );
  assert.equal(clkHighlights.length, 2, 'Signal clk highlights port decl + posedge clk inside uart_tx');

  // 5. ColorColumns preset & ruler 1-click toggle
  h.nextQuickPick = items => items.find(i => Array.isArray(i.columns) && i.columns.includes(80));
  await h.commands.get('fpgaWorkbench.configureColorColumns')();
  assert.deepEqual(h.configValues.get('cursor.colorColumns'), [80, 120]);
  assert.equal(await h.commands.get('fpgaWorkbench.toggleCursorRuler')(), true);
  assert.equal(h.configValues.get('cursor.inlinePosition'), true);
  assert.equal(h.configValues.get('cursor.statusBar'), true);

  // 6. Slang diagnostic plain-Chinese hints, activeFile scope, LintView top group, and instantiation bit-widths
  h.makeEditor(topDoc, 0, 0);
  h.configValues.set('diagnostics.slang', 'all');
  h.diagnosticsData = [
    [
      pathToFileURL(topFile).href,
      [{ severity: 1, message: "use of undeclared identifier 'foo_sig'", range: { start: { line: 1, character: 0 }, end: { line: 1, character: 7 } } }],
    ],
    [
      pathToFileURL(childFile).href,
      [{ severity: 1, message: "use of undeclared identifier 'bg_noise'", range: { start: { line: 1, character: 0 }, end: { line: 1, character: 7 } } }],
    ],
  ];
  h.app.publishSlangDiagnostics();
  const slangCol = h.diagnosticCollections.get('fpga-workbench-slang');
  assert.equal(slangCol.entries.size, 1, 'activeFile scope publishes ONLY active topFile');
  assert.equal(slangCol.clearCount, 0, 'incremental publishSlangDiagnostics never calls clear()');
  assert.match(slangCol.entries.get(topFile)[0].message, /💡 白话提示：/);

  const lintRoots = h.activated.lintView.getChildren();
  assert.equal(lintRoots[0].label, `内置实时诊断 · ${path.basename(topFile)} (1)`);
  assert.equal(h.activated.lintView.getChildren(lintRoots[0]).length, 1);

  h.configValues.set('diagnostics.chineseHints', false);
  h.app.publishSlangDiagnostics();
  assert.doesNotMatch(slangCol.entries.get(topFile)[0].message, /💡 白话提示：/);
  assert.equal(slangCol.clearCount, 0);

  // Verify copyInstantiation includes aligned 1bit / 8bit [7:0] bit-width comments
  h.makeEditor(childDoc, 1, 0);
  const copiedInst = await h.commands.get('fpgaWorkbench.copyInstantiation')();
  assert.match(copiedInst, /1bit/);
  assert.match(copiedInst, /8bit\s+\[7:0\]/);

  // 7. Walkthrough command
  await h.commands.get('fpgaWorkbench.openWalkthrough')();
  assert.ok(h.executedCommands.some(c => c.name === 'workbench.action.openWalkthrough' && c.args[0] === 'fpga-go.fpga-workbench#fpgaBeginner'));

  // 8. Zero-PATH local EDA compiler discovery fallback in lint-process
  const fakeInstall = path.join(tmp, 'fake_eda');
  const vivadoBin = path.join(fakeInstall, 'Xilinx', 'Vivado', '2023.2', 'bin');
  const unwrappedDir = path.join(vivadoBin, 'unwrapped', 'win64.o');
  await fsp.mkdir(unwrappedDir, { recursive: true });
  await fsp.writeFile(path.join(vivadoBin, 'xvlog.bat'), '@echo off\n');
  await fsp.writeFile(path.join(unwrappedDir, 'xvlog.exe'), 'fake');
  if (process.platform === 'win32') {
    const foundTools = await discoverLintTools({
      env: { PATH: '' },
      scanInstalled: true,
      roots: [fakeInstall],
      preferredVivadoVersion: '2023.2',
    });
    assert.ok(foundTools.some(tool => tool.backend === 'xsim' && tool.executable.endsWith('xvlog.exe')));
    const resolvedXsim = await resolveLintExecutable('xsim', '', {
      env: { PATH: '' },
      scanInstalled: true,
      roots: [fakeInstall],
      preferredVivadoVersion: '2023.2',
    });
    assert.ok(resolvedXsim.executable.endsWith('xvlog.exe'));
  }
});
