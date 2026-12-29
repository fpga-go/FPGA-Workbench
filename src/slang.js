'use strict';

const fs = require('node:fs/promises');
const { isUtf8 } = require('node:buffer');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { StdioLsp } = require('./lsp');
const { HdlIndex, connectionExpression } = require('./indexer');

const canonical = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const hdl = file => /\.(sv|v|svh|vh)$/i.test(file);
const uriKey = uri => { try { return canonical(fileURLToPath(uri)); } catch (_) { return uri; } };
const offsetAt = (text, position) => {
  let offset = 0;
  for (let line = 0; line < position.line; line++) {
    const end = text.indexOf('\n', offset);
    if (end < 0) return text.length;
    offset = end + 1;
  }
  return Math.min(text.length, offset + position.character);
};
const positionAt = (text, offset) => {
  const before = text.slice(0, offset);
  const newline = before.lastIndexOf('\n');
  return { line: (before.match(/\n/g) || []).length, character: offset - newline - 1 };
};
const samePosition = (a, b) => a.line === b.line && a.character === b.character;
const childPath = (parent, name) => parent ? `${parent}${name.startsWith('[') ? '' : '.'}${name}` : name;

/** Supplement an upstream empty answer using locations from an elaborated instance.
 * The lexical parser identifies only the clicked source token. It never chooses
 * the destination module by name; every destination comes from Slang's design.
 */
async function resolveElaboratedDefinition({ uri, text, position, execute, readText }) {
  const lexical = new HdlIndex();
  const filePath = uriKey(uri);
  lexical.update(filePath, text);
  const offset = offsetAt(text, position);
  const within = (start, end) => offset >= start && offset < end;
  const owner = lexical.modules().find(mod => offset >= mod.bodyStart && offset <= mod.bodyEnd);
  if (!owner) return [];
  const candidates = owner.instances.flatMap(instance => {
    if (within(instance.typeStart, instance.typeEnd) || within(instance.start, instance.end)) return [{ instance }];
    const connection = [...instance.ports, ...instance.parameters].find(item => within(item.start, item.end));
    return connection ? [{ instance, connection }] : [];
  });
  if (!candidates.length) return [];
  const parents = await execute('slang.getInstancesOfModule', [owner.name]);
  const results = [];
  const visited = new Set();
  const walk = async (scope, children, depth = 0) => {
    if (depth > 64 || visited.has(scope)) return;
    visited.add(scope);
    for (const item of children || []) {
      const itemPath = childPath(scope, item.instName);
      if (item.kind === 'Scope' || item.kind === 'ScopeArray' || item.kind === 'InstanceArray') {
        await walk(itemPath, item.children?.length ? item.children : await execute('slang.getScope', [itemPath]), depth + 1);
      }
      if (item.kind !== 'Instance' || !item.instLoc || !item.declLoc || uriKey(item.instLoc.uri) !== filePath) continue;
      for (const { instance, connection } of candidates) {
        // Inactive ifdef/generate branches and same-name instances in other scopes
        // cannot pass this exact source-position and elaborated-type comparison.
        if (item.declName !== instance.type || !samePosition(item.instLoc.range.start, positionAt(text, instance.start))) continue;
        let target = item.declLoc;
        let selection = target.range;
        if (connection) {
          const members = item.children?.length ? item.children : await execute('slang.getScope', [itemPath]);
          const match = members.find(member => member.instName === connection.name &&
            member.kind === (connection.kind === 'parameter' ? 'Param' : 'Port') && member.instLoc);
          if (!match) continue;
          target = match.instLoc; selection = target.range;
        } else {
          const targetText = await readText(target.uri);
          if (targetText !== undefined) {
            const targetIndex = new HdlIndex(); targetIndex.update(uriKey(target.uri), targetText);
            const module = targetIndex.modules().find(mod => mod.name === item.declName &&
              samePosition(positionAt(targetText, mod.bodyStart), target.range.start));
            if (module) selection = { start: positionAt(targetText, module.start), end: positionAt(targetText, module.end) };
          }
        }
        if (!target.uri || target.uri === 'file://') continue;
        const tokenStart = connection?.start ?? (within(instance.start, instance.end) ? instance.start : instance.typeStart);
        const tokenEnd = connection?.end ?? (within(instance.start, instance.end) ? instance.end : instance.typeEnd);
        results.push({ targetUri: target.uri, targetRange: target.range, targetSelectionRange: selection,
          originSelectionRange: { start: positionAt(text, tokenStart), end: positionAt(text, tokenEnd) } });
      }
    }
  };
  for (const parent of parents || []) {
    if (!parent.instPath) continue;
    await walk(parent.instPath, await execute('slang.getScope', [parent.instPath]));
  }
  return [...new Map(results.map(result => [JSON.stringify([uriKey(result.targetUri), result.targetSelectionRange]), result])).values()];
}

/** Reverse navigation uses the elaborated instance graph, not LSP references:
 * Slang's source references can also include inactive branches and local uses.
 * The structural index supplies token positions only after an actual instance
 * has been matched to this exact module declaration in Slang's design.
 */
async function resolveElaboratedParentConnections({ uri, text, position, query, execute, readText, token, options = {} }) {
  const { declaration, module: owner } = query || {};
  if (!owner || !declaration || !['module', 'port', 'parameter'].includes(declaration.kind) || token?.isCancellationRequested) return [];
  const filePath = uriKey(uri);
  if (canonical(owner.path) !== filePath) return [];
  const active = await execute('slang.getInstancesOfModule', [owner.name]);
  if (token?.isCancellationRequested) return [];
  const paths = new Set((active || []).map(item => item.instPath).filter(Boolean));
  if (!paths.size) return [];
  const results = [];
  const visited = new Set();
  const sources = new Map([[filePath, { text, index: new HdlIndex() }]]);
  sources.get(filePath).index.update(filePath, text);
  const sourceAt = async targetUri => {
    const key = uriKey(targetUri);
    if (!sources.has(key)) {
      const source = await readText(targetUri);
      if (source === undefined) return undefined;
      const index = new HdlIndex(); index.update(key, source);
      sources.set(key, { text: source, index });
    }
    return sources.get(key);
  };
  const hasDescendant = scope => [...paths].some(candidate => candidate.startsWith(`${scope}.`) || candidate.startsWith(`${scope}[`));
  const walk = async (scope, items, depth = 0) => {
    if (depth > 64 || visited.has(scope) || token?.isCancellationRequested) return;
    visited.add(scope);
    for (const item of items || []) {
      if (token?.isCancellationRequested) return;
      const itemPath = childPath(scope, item.instName || '');
      if (paths.has(itemPath) && item.kind === 'Instance' && item.declName === owner.name && item.declLoc && item.instLoc &&
          uriKey(item.declLoc.uri) === filePath && samePosition(item.declLoc.range.start, positionAt(text, owner.bodyStart))) {
        let portMatches = true;
        if (declaration.kind === 'port' || declaration.kind === 'parameter') {
          const members = item.children?.length ? item.children : await execute('slang.getScope', [itemPath]);
          portMatches = (members || []).some(member => member.kind === (declaration.kind === 'parameter' ? 'Param' : 'Port') && member.instName === declaration.name && member.instLoc &&
            uriKey(member.instLoc.uri) === filePath && samePosition(member.instLoc.range.start, positionAt(text, declaration.start)));
        }
        if (portMatches) {
          const source = await sourceAt(item.instLoc.uri);
          // Root instances have the module's own source range rather than an
          // instantiation token, so they intentionally have no parent target.
          const instance = source?.index.modules().flatMap(mod => mod.instances).find(instance => instance.type === owner.name &&
            samePosition(positionAt(source.text, instance.start), item.instLoc.range.start));
          const ports = instance?.ports.filter(port => port.name === declaration.name) || [];
          // The elaborated graph confirms the instance, but exposes no source
          // location for its parent-side port connection. LSP definitions also
          // leave named connections unresolved. A conditional source port can
          // therefore be an inactive preprocessor branch; never choose it by
          // name or token order. Show the confirmed instance when the source has
          // no unique unconditional connection (also covers positional / .*).
          // An elaborated instance confirms its enclosing source branch. A port
          // in exactly that branch inherits this confirmation; nested or sibling
          // branches still need their own proof and must remain excluded.
          const uniquePort = declaration.kind === 'port' && ports.length === 1 &&
            (!ports[0].conditional || (instance.conditionalContext !== undefined &&
              ports[0].conditionalContext === instance.conditionalContext));
          let target = options.target === 'port' && declaration.kind === 'port' && !uniquePort ? undefined : uniquePort ? ports[0] : instance;
          if (declaration.kind === 'parameter') {
            const parameters = instance?.parameters.filter(parameter => parameter.name === declaration.name) || [];
            target = parameters.length === 1 && !parameters[0].conditional ? parameters[0] : undefined;
          }
          // Combined local/upstream peek requests the parent's actual source
          // expression. Empty or unsafe expressions add no signal preview;
          // an ambiguous connection retains only its confirmed instance name.
          if (uniquePort && options.target === 'expression') target = connectionExpression(source.text, { ...target, conditional: false });
          if (target) {
            const range = { start: positionAt(source.text, target.start), end: positionAt(source.text, target.end) };
            const offset = offsetAt(text, position);
            results.push({ targetUri: item.instLoc.uri, targetRange: range, targetSelectionRange: range,
              ...(offset >= declaration.start && offset <= declaration.end ? {
                originSelectionRange: { start: positionAt(text, declaration.start), end: positionAt(text, declaration.end) }
              } : {}) });
          }
        }
      }
      if (hasDescendant(itemPath) && ['Instance', 'Scope', 'ScopeArray', 'InstanceArray'].includes(item.kind)) {
        const children = item.children?.length ? item.children : await execute('slang.getScope', [itemPath]);
        await walk(itemPath, children, depth + 1);
      }
    }
  };
  await walk('', await execute('slang.getScope', ['']));
  if (token?.isCancellationRequested) return [];
  return [...new Map(results.map(result => [JSON.stringify([uriKey(result.targetUri), result.targetSelectionRange]), result])).values()];
}

function hasHighBytes(bytes) {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] >= 0x80) return true;
  }
  return false;
}

function isNativeUtf8Buffer(bytes, encoding = 'auto') {
  if (!bytes || !bytes.length) return true;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return false;
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return false;
  if (!hasHighBytes(bytes)) return true;
  if (encoding === 'gb18030') return false;
  if (typeof isUtf8 === 'function') return Boolean(isUtf8(bytes));
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function decodeSource(bytes, encoding = 'auto') {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'utf-16le' };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'utf-16be' };
  if (encoding === 'gb18030') return { text: new TextDecoder('gb18030', { fatal: true }).decode(bytes), encoding: 'gb18030' };
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' }; }
  catch (error) {
    if (encoding === 'utf-8') throw error;
    return { text: new TextDecoder('gb18030', { fatal: true }).decode(bytes), encoding: 'gb18030' };
  }
}

function quoteArgument(value) {
  const text = String(value);
  if (/[\0\r\n]/.test(text)) throw new Error('Filelist 参数包含控制字符。');
  // Slang expands environment variables in command files, even though no shell is used.
  if (text.includes('$')) throw new Error(`Filelist 暂不支持包含 $ 的路径或参数：${text}`);
  return `"${text.replace(/\\/g, '/').replace(/"/g, '\\"')}"`;
}

function semanticFilelist(project) {
  const lines = ['// Generated by FPGA Workbench. Absolute paths; no project files are changed.'];
  if (project.top) lines.push('--top', quoteArgument(project.top));
  for (const directory of project.includeDirs || []) lines.push('-I', quoteArgument(directory));
  for (const define of project.defines || []) lines.push(quoteArgument(`-D${define}`));
  for (const file of project.sourceFiles || []) if (/\.(sv|v)$/i.test(file)) lines.push(quoteArgument(file));
  return `${lines.join('\n')}\n`;
}

class SlangBackend {
  constructor(options = {}) {
    this.running = false;
    this.status = 'idle';
    this.diagnostics = new Map();
    this.diagnosticSignatures = new Map();
    this.onDiagnostics = undefined;
    this.documents = new Map();
    this.externalDocuments = new Map();
    this.pendingDocs = new Map();
    this.syncTimer = undefined;
    this.diagTimer = undefined;
    this.liveDiagTimer = undefined;
    this.syncDelayMs = options.syncDelayMs ?? 250;
    this.diagDebounceMs = options.diagDebounceMs ?? 160;
    this.liveFlushDelayMs = options.liveFlushDelayMs ?? 350;
    this.liveDiagnosticsEnabled = Boolean(options.liveDiagnosticsEnabled);
    this.subscriptions = [];
    this.queue = Promise.resolve();
    this.enqueue = promise => {
      this.queue = this.queue.then(() => promise()).catch(error => this.log(error.message));
    };
    this.scopeCache = new Map();
  }

  log(message) { this.output?.appendLine(`[slang] ${message}`); }

  setLiveDiagnostics(enabled) {
    this.liveDiagnosticsEnabled = Boolean(enabled);
    if (!this.liveDiagnosticsEnabled) {
      clearTimeout(this.liveDiagTimer);
      this.liveDiagTimer = undefined;
    }
  }

  handlePublishDiagnostics(params) {
    const uri = params?.uri;
    if (!uri) return;
    const list = Array.isArray(params.diagnostics) ? params.diagnostics : [];
    const signature = JSON.stringify(list);
    if (this.diagnostics.has(uri) && this.diagnosticSignatures.get(uri) === signature) {
      return;
    }
    this.diagnostics.set(uri, list);
    this.diagnosticSignatures.set(uri, signature);
    this.scheduleDiagnosticsNotify();
  }

  scheduleDiagnosticsNotify() {
    clearTimeout(this.diagTimer);
    this.diagTimer = setTimeout(() => {
      this.diagTimer = undefined;
      this.onDiagnostics?.();
    }, this.diagDebounceMs);
  }

  flushDiagnosticsNotify() {
    if (!this.diagTimer) return;
    clearTimeout(this.diagTimer);
    this.diagTimer = undefined;
    this.onDiagnostics?.();
  }

  scheduleLiveDesignFlush(delayMs = this.liveFlushDelayMs) {
    if (!this.running) return;
    clearTimeout(this.liveDiagTimer);
    this.liveDiagTimer = setTimeout(() => {
      this.liveDiagTimer = undefined;
      if (!this.running) return;
      this.enqueue(() => this.flushDesign());
    }, delayMs);
  }

  retriggerExternalDiagnostics() {
    if (!this.running || !this.externalDocuments.size) return;
    for (const [uri, doc] of this.externalDocuments) {
      const tracked = this.documents.get(uri);
      if (!tracked) continue;
      const text = typeof doc?.getText === 'function' ? doc.getText() : tracked.text;
      const version = tracked.version + 1;
      this.documents.set(uri, { text, version });
      this.client?.notify('textDocument/didChange', {
        textDocument: { uri, version },
        contentChanges: [{ text }],
      });
    }
  }

  async start({ context, project, output, onChange, onDiagnostics, texts, nonUtf8Files, liveDiagnostics, vscode: injectedVscode }) {
    await this.stop();
    this.status = 'starting';
    const vscode = this.vscode = injectedVscode || require('vscode');
    this.output = output;
    this.project = project;
    this.onChange = onChange;
    this.onDiagnostics = onDiagnostics;
    this.sourceSet = new Set((project.sourceFiles || []).map(canonical));
    const settings = vscode.workspace.getConfiguration('fpgaWorkbench');
    if (liveDiagnostics !== undefined) {
      this.liveDiagnosticsEnabled = Boolean(liveDiagnostics);
    } else {
      this.liveDiagnosticsEnabled = settings.get('diagnostics.slang', 'off') !== 'off';
    }
    if (settings.get('backend', 'auto') === 'builtin') { this.status = 'disabled'; return false; }
    if (!(project.sourceFiles || []).some(file => /\.(sv|v)$/i.test(file))) {
      this.status = project.sourceFiles?.some(file => /\.vhdl?$/i.test(file)) ? '结构索引 (VHDL)' : '结构索引';
      return false;
    }
    this.encoding = settings.get('sourceEncoding', 'auto');
    const configured = settings.get('slangPath', '');
    const executable = configured || path.join(context.extensionPath, 'vendor', 'slang', process.platform === 'win32' ? 'slang-server.exe' : 'slang-server');
    try {
      if (configured && !path.isAbsolute(configured)) throw new Error('slangPath 必须是绝对路径。');
      await fs.access(executable);
      const anchorPath = project.path || project.root || project.sourceFiles?.[0] || 'standalone';
      const cacheKey = project.projectType === 'nonproject' && project.root
        ? `${canonical(anchorPath)}|${canonical(project.root)}`
        : canonical(anchorPath);
      const hash = crypto.createHash('sha1').update(cacheKey).digest('hex');
      const root = this.cacheRoot = path.join(context.globalStorageUri.fsPath, hash);
      await fs.mkdir(path.join(root, '.slang', 'local'), { recursive: true });
      const build = path.join(root, 'project.f');
      await fs.writeFile(build, semanticFilelist(project), 'utf8');
      // An explicit empty index avoids scanning unrelated backup trees. Build sources
      // supply full design semantics; opened or non-UTF-8 documents are synchronized below.
      const config = { build, index: [{ dirs: [] }], flags: '', indexingThreads: 2 };
      await fs.writeFile(path.join(root, '.slang', 'server.json'), JSON.stringify(config, null, 2), 'utf8');
      await fs.writeFile(path.join(root, '.slang', 'local', 'server.json'), JSON.stringify({ build, flags: '' }), 'utf8');
      const client = this.client = new StdioLsp({
        onNotification: (method, params) => {
          if (method === 'window/showMessage') this.log(params.message);
          if (method === 'slang/activeInstanceChanged') this.onChange?.();
          if (method === 'textDocument/publishDiagnostics') {
            this.handlePublishDiagnostics(params);
          }
        },
        onRequest: async (method, params) => {
          if (method === 'window/showDocument') {
            const uri = vscode.Uri.parse(params.uri);
            if (uri.scheme !== 'file') return { success: false };
            const document = await vscode.workspace.openTextDocument(uri);
            await vscode.window.showTextDocument(document, { preserveFocus: params.takeFocus === false,
              ...(params.selection ? { selection: this.range(params.selection) } : {}) });
            return { success: true };
          }
          if (method === 'workspace/configuration') return (params.items || []).map(() => null);
          return null; // watcher registration / progress requests need acknowledgements.
        },
        onStderr: text => { if (/error|fatal/i.test(text)) this.log(text.trim().slice(0, 1500)); },
        onExit: error => { if (this.running) { this.running = false; this.status = `failed: ${error.message}`; this.log(error.message); this.onChange?.(); } },
      });
      // Remove only the child process's HOME so global Slang config cannot append
      // unrelated indexes. Parent environment and user configuration are untouched.
      const childEnvironment = { ...process.env };
      delete childEnvironment.HOME;
      client.start(executable, [], { cwd: root, env: childEnvironment });
      const rootUri = pathToFileURL(root).href;
      const initialized = await client.request('initialize', { processId: process.pid, rootUri,
        workspaceFolders: [{ uri: rootUri, name: project.name || 'FPGA project' }],
        capabilities: { workspace: { configuration: true }, window: { showDocument: { support: true } },
          textDocument: { definition: { linkSupport: true }, hover: { contentFormat: ['markdown', 'plaintext'] }, synchronization: { didSave: true } },
          general: { positionEncodings: ['utf-16'] } },
        clientInfo: { name: 'FPGA Workbench', version: '0.1.0' } }, { timeout: 60000 });
      this.commands = new Set(initialized.capabilities?.executeCommandProvider?.commands || []);
      client.notify('initialized', {});
      this.running = true;

      const openByKey = new Map();
      for (const doc of vscode.workspace.textDocuments || []) {
        if (doc?.uri?.scheme === 'file') openByKey.set(canonical(doc.uri.fsPath), doc);
      }

      // Only send didOpen at startup for:
      // (a) files currently open in VS Code editors, and
      // (b) closed files whose on-disk encoding is non-UTF-8 (e.g. GB18030 / UTF-16).
      // Pure ASCII/UTF-8 closed files are compiled directly from project.f in C++.
      const hasExplicitNonUtf8Set = nonUtf8Files instanceof Set || Array.isArray(nonUtf8Files);
      const nonUtf8KeySet = hasExplicitNonUtf8Set
        ? new Set([...nonUtf8Files].filter(Boolean).map(canonical))
        : null;

      const hdlSourceFiles = (project.sourceFiles || []).filter(hdl);
      if (hasExplicitNonUtf8Set) {
        for (const file of hdlSourceFiles) {
          const fileKey = canonical(file);
          const open = openByKey.get(fileKey);
          if (open) {
            this.syncDocument(open, { markDesignDirty: true });
          } else if (nonUtf8KeySet.has(fileKey)) {
            if (texts?.has(fileKey)) {
              this.syncText(vscode.Uri.file(file).toString(), texts.get(fileKey), { markDesignDirty: true });
            } else {
              const decoded = decodeSource(await fs.readFile(file), this.encoding);
              this.syncText(vscode.Uri.file(file).toString(), decoded.text, { markDesignDirty: true });
              if (decoded.encoding !== 'utf-8') this.log(`已按 ${decoded.encoding} 解码：${file}`);
            }
          }
        }
      } else {
        const closedCandidates = [];
        for (const file of hdlSourceFiles) {
          const fileKey = canonical(file);
          if (!openByKey.has(fileKey)) closedCandidates.push({ file, fileKey });
        }
        const nonUtf8Decoded = new Map();
        for (let i = 0; i < closedCandidates.length; i += 32) {
          const chunk = closedCandidates.slice(i, i + 32);
          const inspected = await Promise.all(chunk.map(async ({ file, fileKey }) => {
            const bytes = await fs.readFile(file);
            if (isNativeUtf8Buffer(bytes, this.encoding)) return null;
            const decoded = decodeSource(bytes, this.encoding);
            return {
              file,
              fileKey,
              text: texts?.has(fileKey) ? texts.get(fileKey) : decoded.text,
              encoding: decoded.encoding,
            };
          }));
          for (const item of inspected) {
            if (item) nonUtf8Decoded.set(item.fileKey, item);
          }
        }
        for (const file of hdlSourceFiles) {
          const fileKey = canonical(file);
          const open = openByKey.get(fileKey);
          if (open) {
            this.syncDocument(open, { markDesignDirty: true });
          } else if (nonUtf8Decoded.has(fileKey)) {
            const item = nonUtf8Decoded.get(fileKey);
            this.syncText(vscode.Uri.file(file).toString(), item.text, { markDesignDirty: true });
            if (item.encoding !== 'utf-8') this.log(`已按 ${item.encoding} 解码：${file}`);
          }
        }
      }

      if (this.documents.size > 0) {
        const last = [...this.documents.entries()].at(-1);
        if (last) {
          client.notify('textDocument/didSave', { textDocument: { uri: last[0] }, text: last[1].text });
          this.designDirty = undefined;
        }
      }
      // A request after startup notifications ensures parsing has completed before UI reads hierarchy.
      if (this.commands.has('slang.getScope')) await this.execute('slang.getScope', [''], 60000);

      // Sync any open external HDL documents when live diagnostics are active.
      if (this.liveDiagnosticsEnabled) {
        for (const doc of openByKey.values()) {
          if (!this.belongs(doc) && hdl(doc.uri.fsPath)) {
            this.syncExternalDocument(doc);
          }
        }
      }

      const event = this.enqueue;
      this.subscriptions.push(vscode.workspace.onDidOpenTextDocument(document => {
        if (this.belongs(document)) {
          event(() => this.syncDocument(document, { markDesignDirty: Boolean(document.isDirty) }));
        } else if (this.liveDiagnosticsEnabled && document?.uri?.scheme === 'file' && hdl(document.uri.fsPath)) {
          event(() => this.syncExternalDocument(document));
        }
      }));
      this.subscriptions.push(vscode.workspace.onDidChangeTextDocument(change => {
        const doc = change?.document;
        if (!doc?.uri) return;
        if (this.belongs(doc) || this.externalDocuments.has(doc.uri.toString()) ||
            (this.liveDiagnosticsEnabled && doc.uri.scheme === 'file' && hdl(doc.uri.fsPath))) {
          this.scheduleSync(doc, event);
        }
      }));
      this.subscriptions.push(vscode.workspace.onDidSaveTextDocument(document => {
        if (this.belongs(document)) {
          event(() => {
            this.flushPendingDocs();
            this.syncDocument(document, { markDesignDirty: false });
            const uri = document.uri.toString();
            if (this.designDirty === uri) this.designDirty = undefined;
            this.client.notify('textDocument/didSave', { textDocument: { uri }, text: document.getText() });
            this.retriggerExternalDiagnostics();
            this.onChange?.();
          });
        } else if (document?.uri && this.externalDocuments.has(document.uri.toString())) {
          event(() => {
            this.flushPendingDocs();
            this.syncExternalDocument(document);
          });
        }
      }));
      this.subscriptions.push(vscode.workspace.onDidCloseTextDocument(document => {
        if (this.belongs(document)) {
          event(async () => {
            const uri = document.uri.toString();
            this.pendingDocs.delete(uri);
            const previous = this.documents.get(uri);
            const bytes = await fs.readFile(document.uri.fsPath);
            const decoded = decodeSource(bytes, this.encoding);
            if (previous && previous.text !== decoded.text) {
              // Dirty unsaved edits were discarded on close; restore on-disk text.
              this.syncText(uri, decoded.text, { markDesignDirty: false });
              if (this.designDirty === uri) this.designDirty = undefined;
              this.client.notify('textDocument/didSave', { textDocument: { uri }, text: decoded.text });
              this.retriggerExternalDiagnostics();
              this.onChange?.();
            } else if (previous && isNativeUtf8Buffer(bytes, this.encoding)) {
              this.client.notify('textDocument/didClose', { textDocument: { uri } });
              this.documents.delete(uri);
            }
          });
        } else if (document?.uri && this.externalDocuments.has(document.uri.toString())) {
          event(async () => {
            const uri = document.uri.toString();
            this.pendingDocs.delete(uri);
            this.externalDocuments.delete(uri);
            if (this.documents.has(uri)) {
              this.client?.notify('textDocument/didClose', { textDocument: { uri } });
              this.documents.delete(uri);
            }
            const hadDiag = this.diagnostics.delete(uri);
            this.diagnosticSignatures.delete(uri);
            if (hadDiag) this.scheduleDiagnosticsNotify();
          });
        }
      }));
      this.log(`已启动 ${initialized.serverInfo?.name || 'slang-server'} ${initialized.serverInfo?.version?.trim() || ''}`);
      this.status = 'running';
      this.version = initialized.serverInfo?.version?.trim() || '';
      return true;
    } catch (error) {
      this.log(`语义服务启动失败：${error.message}`);
      await this.stop();
      this.status = `failed: ${error.message}`;
      return false;
    }
  }

  belongs(document) {
    return Boolean(document?.uri?.scheme === 'file' && hdl(document.uri.fsPath) && this.sourceSet?.has(canonical(document.uri.fsPath)));
  }

  syncText(uri, text, options = {}) {
    if (!this.running) return false;
    const previous = this.documents.get(uri);
    if (previous?.text === text) return false;
    const version = (previous?.version || 0) + 1;
    if (previous) this.client.notify('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] });
    else this.client.notify('textDocument/didOpen', { textDocument: { uri, version, languageId: /\.svh?$/i.test(uri) ? 'systemverilog' : 'verilog', text } });
    this.documents.set(uri, { text, version });
    const markDesignDirty = options.markDesignDirty ?? true;
    if (markDesignDirty) {
      this.scopeCache.clear();
      this.designDirty = uri;
    }
    return true;
  }

  syncDocument(document, options = {}) {
    if (!this.belongs(document)) return false;
    const uri = document.uri.toString();
    this.pendingDocs.delete(uri);
    const alreadyOpen = this.documents.has(uri);
    const markDesignDirty = options.markDesignDirty ?? (alreadyOpen || Boolean(document.isDirty));
    return this.syncText(uri, document.getText(), { markDesignDirty });
  }

  syncExternalDocument(document) {
    if (!this.running || !document?.uri || document.uri.scheme !== 'file' || !hdl(document.uri.fsPath)) return false;
    const uri = document.uri.toString();
    this.pendingDocs.delete(uri);
    if (this.belongs(document)) {
      const changed = this.syncDocument(document);
      if (changed && this.designDirty) this.scheduleLiveDesignFlush();
      return true;
    }
    this.externalDocuments.set(uri, document);
    this.syncText(uri, document.getText(), { markDesignDirty: false });
    if (this.designDirty) this.scheduleLiveDesignFlush();
    return true;
  }

  scheduleSync(document, event = this.enqueue) {
    if (!document?.uri) return;
    const uri = document.uri.toString();
    if (!this.belongs(document) && document.uri.scheme === 'file' && hdl(document.uri.fsPath)) {
      this.externalDocuments.set(uri, document);
    }
    this.pendingDocs.set(uri, document);
    clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncTimer = undefined;
      event(() => {
        this.flushPendingDocs();
        if (this.liveDiagnosticsEnabled && this.designDirty) {
          this.scheduleLiveDesignFlush();
        }
      });
    }, this.syncDelayMs);
  }

  flushPendingDocs() {
    clearTimeout(this.syncTimer);
    this.syncTimer = undefined;
    if (!this.pendingDocs.size) return;
    const docs = [...this.pendingDocs.values()];
    this.pendingDocs.clear();
    for (const doc of docs) {
      const uri = doc.uri.toString();
      if (this.belongs(doc)) {
        this.syncText(uri, doc.getText(), { markDesignDirty: true });
      } else if (this.externalDocuments.has(uri)) {
        this.externalDocuments.set(uri, doc);
        this.syncText(uri, doc.getText(), { markDesignDirty: false });
      }
    }
  }

  range(range) { return new this.vscode.Range(range.start.line, range.start.character, range.end.line, range.end.character); }
  locations(result) {
    if (!result) return null;
    return (Array.isArray(result) ? result : [result]).map(item => item.targetUri
      ? { targetUri: this.vscode.Uri.parse(item.targetUri), targetRange: this.range(item.targetRange),
        targetSelectionRange: this.range(item.targetSelectionRange),
        ...(item.originSelectionRange ? { originSelectionRange: this.range(item.originSelectionRange) } : {}) }
      : new this.vscode.Location(this.vscode.Uri.parse(item.uri), this.range(item.range)));
  }

  async definitions(document, position, token) {
    if (!this.running || !this.belongs(document)) return null;
    try {
      await this.queue;
      this.flushPendingDocs();
      this.syncDocument(document);
      const text = document.getText();
      const result = await this.client.request('textDocument/definition', {
        textDocument: { uri: document.uri.toString() }, position: { line: position.line, character: position.character } }, { token });
      if (result && (!Array.isArray(result) || result.length)) return this.locations(result);
      if (token?.isCancellationRequested || !this.commands.has('slang.getInstancesOfModule')) return [];
      await this.flushDesign();
      const supplemental = await resolveElaboratedDefinition({ uri: document.uri.toString(), text, position,
        execute: (command, args) => this.cachedExecute(command, args),
        readText: async uri => {
          for (const [knownUri, data] of this.documents) if (uriKey(knownUri) === uriKey(uri)) return data.text;
          return decodeSource(await fs.readFile(fileURLToPath(uri)), this.encoding).text;
        } });
      return document.getText() === text ? this.locations(supplemental) : [];
    } catch (error) { if (!token?.isCancellationRequested) this.log(error.message); return null; }
  }

  async references(document, position, includeDeclaration, token) {
    if (!this.running || !this.belongs(document)) return null;
    try {
      await this.queue;
      this.flushPendingDocs();
      this.syncDocument(document);
      return this.locations(await this.client.request('textDocument/references', {
        textDocument: { uri: document.uri.toString() }, position: { line: position.line, character: position.character },
        context: { includeDeclaration: Boolean(includeDeclaration) } }, { token }));
    } catch (error) { if (!token?.isCancellationRequested) this.log(error.message); return null; }
  }

  async parentConnections(document, position, query, token, options = {}) {
    if (!this.running || !this.belongs(document)) return null;
    try {
      await this.queue;
      if (token?.isCancellationRequested || !this.commands.has('slang.getInstancesOfModule') || !this.commands.has('slang.getScope')) return [];
      this.flushPendingDocs();
      this.syncDocument(document);
      const text = document.getText();
      await this.flushDesign();
      const result = await resolveElaboratedParentConnections({ uri: document.uri.toString(), text, position, query, token, options,
        execute: (command, args) => this.cachedExecute(command, args),
        readText: async uri => {
          for (const [knownUri, data] of this.documents) if (uriKey(knownUri) === uriKey(uri)) return data.text;
          return decodeSource(await fs.readFile(fileURLToPath(uri)), this.encoding).text;
        } });
      return !token?.isCancellationRequested && document.getText() === text ? this.locations(result) : [];
    } catch (error) { if (!token?.isCancellationRequested) this.log(error.message); return null; }
  }

  execute(command, args, timeout = 10000) {
    return this.client.request('workspace/executeCommand', { command, arguments: args }, { timeout });
  }
  cachedExecute(command, args) {
    const key = JSON.stringify([command, args]);
    if (!this.scopeCache.has(key)) this.scopeCache.set(key, this.execute(command, args).catch(error => { this.scopeCache.delete(key); throw error; }));
    return this.scopeCache.get(key);
  }
  async flushDesign() {
    clearTimeout(this.liveDiagTimer);
    this.liveDiagTimer = undefined;
    this.flushPendingDocs();
    if (!this.designDirty) return;
    const uri = this.designDirty;
    this.designDirty = undefined;
    const document = this.documents.get(uri);
    // Slang refreshes its full in-memory compilation on this notification. No
    // source file is written; includeText retains unsaved editor contents.
    if (document) {
      this.client.notify('textDocument/didSave', { textDocument: { uri }, text: document.text });
      this.retriggerExternalDiagnostics();
    }
  }
  async hover(document, position, token) {
    if (!this.running || !this.belongs(document)) return null;
    try {
      await this.queue;
      if (token?.isCancellationRequested) return null;
      this.flushPendingDocs();
      this.syncDocument(document);
      const result = await this.client.request('textDocument/hover', {
        textDocument: { uri: document.uri.toString() },
        position: { line: position.line, character: position.character }
      }, { token, timeout: 3000 });
      const markdown = extractHoverMarkdown(result?.contents);
      if (!markdown) return null;
      return { markdown, range: result.range ? this.range(result.range) : undefined };
    } catch (_) {
      return null;
    }
  }

  getDiagnostics() {
    return [...this.diagnostics.entries()].map(([uri, items]) => [uri, (items || []).slice()]);
  }

  get diagnosticsCounts() {
    const counts = { errors: 0, warnings: 0 };
    for (const list of this.diagnostics.values()) for (const diagnostic of list) {
      if (diagnostic.severity === 1) counts.errors++;
      else if (diagnostic.severity === 2) counts.warnings++;
    }
    return counts;
  }
  async hierarchy(scope = '') {
    if (!this.running || !this.commands.has('slang.getScope')) return [];
    try { await this.queue; await this.flushDesign(); return await this.cachedExecute('slang.getScope', [scope]) || []; }
    catch (error) { this.log(error.message); return []; }
  }
  async instancePaths(moduleName) {
    if (!this.running || !moduleName || !this.commands?.has('slang.getInstancesOfModule')) return [];
    try {
      await this.queue;
      await this.flushDesign();
      const items = await this.cachedExecute('slang.getInstancesOfModule', [moduleName]);
      return (items || []).map(item => item.instPath).filter(Boolean);
    } catch (error) { this.log(error.message); return []; }
  }
  async showHierarchy(hierPath) {
    if (!this.running || !this.commands.has('slang.showHierLocation')) return;
    try { await this.execute('slang.showHierLocation', [{ hierPath, takeFocus: true }]); }
    catch (error) { this.log(error.message); }
  }
  async changed(uri, type = 2) {
    if (!this.running || !hdl(uri.fsPath)) return;
    const client = this.client;
    try {
      const open = this.vscode.workspace.textDocuments.find(document => document.uri.toString() === uri.toString());
      if (!open && type !== 3 && hdl(uri.fsPath)) {
        const bytes = await fs.readFile(uri.fsPath);
        if (!this.running || this.client !== client) return;
        const uriStr = uri.toString();
        const wasTracked = this.documents.has(uriStr);
        const nativeUtf8 = isNativeUtf8Buffer(bytes, this.encoding);
        const decoded = decodeSource(bytes, this.encoding);
        this.syncText(uriStr, decoded.text, { markDesignDirty: false });
        if (this.designDirty === uriStr) this.designDirty = undefined;
        this.client.notify('textDocument/didSave', { textDocument: { uri: uriStr }, text: decoded.text });
        if (!wasTracked && nativeUtf8) {
          this.client.notify('textDocument/didClose', { textDocument: { uri: uriStr } });
          this.documents.delete(uriStr);
        }
        this.retriggerExternalDiagnostics();
      }
      if (type === 3) {
        const uriStr = uri.toString();
        this.pendingDocs.delete(uriStr);
        this.externalDocuments.delete(uriStr);
        if (this.documents.has(uriStr)) {
          this.client.notify('textDocument/didClose', { textDocument: { uri: uriStr } });
          this.documents.delete(uriStr);
        }
        const hadDiag = this.diagnostics.delete(uriStr);
        this.diagnosticSignatures.delete(uriStr);
        if (hadDiag) this.scheduleDiagnosticsNotify();
      }
      this.client.notify('workspace/didChangeWatchedFiles', { changes: [{ uri: uri.toString(), type }] });
      this.scopeCache.clear();
      this.onChange?.();
    } catch (error) { this.log(error.message); }
  }

  async stop() {
    this.running = false;
    this.status = 'stopped';
    clearTimeout(this.syncTimer);
    this.syncTimer = undefined;
    clearTimeout(this.diagTimer);
    this.diagTimer = undefined;
    clearTimeout(this.liveDiagTimer);
    this.liveDiagTimer = undefined;
    this.pendingDocs.clear();
    for (const subscription of this.subscriptions) subscription.dispose();
    this.subscriptions = [];
    await this.queue.catch(() => {});
    this.queue = Promise.resolve();
    const client = this.client;
    this.client = undefined;
    if (client) await client.stop();
    this.documents.clear();
    this.externalDocuments.clear();
    this.diagnostics.clear();
    this.diagnosticSignatures.clear();
    this.onDiagnostics?.();
    this.scopeCache.clear();
    this.designDirty = undefined;
  }
}

function extractHoverMarkdown(contents) {
  if (!contents) return '';
  if (typeof contents === 'string') return contents.trim();
  if (Array.isArray(contents)) {
    return contents.map(extractHoverMarkdown).filter(Boolean).join('\n\n');
  }
  if (typeof contents === 'object') {
    if (typeof contents.language === 'string' && typeof contents.value === 'string') {
      const value = contents.value.trim();
      return value ? `\`\`\`${contents.language}\n${value}\n\`\`\`` : '';
    }
    if (typeof contents.value === 'string') {
      return contents.value.trim();
    }
  }
  return '';
}

module.exports = { SlangBackend, decodeSource, isNativeUtf8Buffer, semanticFilelist, resolveElaboratedDefinition, resolveElaboratedParentConnections, extractHoverMarkdown };
