'use strict';
const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const {loadProject, filelist} = require('./xpr');
const {buildProjectTree} = require('./project-tree');
const {HdlIndex, extractModuleTemplates, formatInstantiation} = require('./indexer');
const {SlangBackend} = require('./slang');
const {readSource} = require('./encoding');
const {HdlHighlighter} = require('./highlighting');
const {HdlLinter} = require('./linting');
const {LintView} = require('./lint-view');
const {CandidatePages} = require('./candidates');
const {MinimapHeaders} = require('./minimap-headers');
const {CursorGuides} = require('./cursor-guides');
const {EncodingGuard, recommendedEncodingForProject, encodeText} = require('./encoding-guard');
const {ControlCenterView, projectToolLabel} = require('./control-center');
const {HdlCompletionProvider, ConstraintCompletionProvider, AutoCloseBlocks, extractTopPorts, HDL_COMPLETION_TRIGGER_CHARS, CONSTRAINT_COMPLETION_TRIGGER_CHARS} = require('./completion');
const {EditingTools} = require('./editing-tools');
const {jumpToMatchingBlock, selectMatchingBlock, provideHdlDocumentHighlights} = require('./block-nav');
const {appendChineseDiagnosticHint} = require('./lint-explain');
const {shouldSuppressIpDiagnostic} = require('./ip-filter');
const key = p => process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);
const isSlangHdl = p => /\.(?:v|sv|vh|svh)$/i.test(p || '');
const isSlangUnitHdl = p => /\.(?:v|sv)$/i.test(p || '');
const slash = p => p.replace(/\\/g, '/');
const withinDir = (targetPath, baseDir) => {
  if (!targetPath || !baseDir) return false;
  const rel = path.relative(path.resolve(baseDir), path.resolve(targetPath));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};
const workspaceRoots = () => (vscode.workspace.workspaceFolders || []).map(f => f?.uri?.fsPath).filter(Boolean).map(p => path.resolve(p));
const findWorkspaceBoundary = targetPath => {
  const matches = workspaceRoots().filter(root => withinDir(targetPath, root));
  if (!matches.length) return undefined;
  matches.sort((a, b) => b.length - a.length);
  return matches[0];
};
const isVhdl = p => /\.vhdl?$/i.test(p || '');
const isVhdlMod = m => Boolean(m && (m.vhdl || isVhdl(m.path)));
const sameModName = (a, b, vhdl) => vhdl ? String(a || '').toLowerCase() === String(b || '').toLowerCase() : a === b;
const selector = [{scheme:'file',pattern:'**/*.{v,sv,vh,svh,vhd,vhdl}'}];
const constraintSelector = [{scheme:'file',pattern:'**/*.{xdc,sdc,fdc,ndc,lpf,prf,pdc,qsf,cst}'}];
const HDL_WATCH_EXTS = ['v','sv','vh','svh','vhd','vhdl'];
const NON_PROJECT_WATCH_EXTS = ['v','sv','vh','svh','vhd','vhdl','xdc','sdc','lpf','pdc','fdc','ndc','prf','qsf','cst'];
function watchGlob(extSet, hasExtensionless, recursive) {
  if (hasExtensionless) return recursive ? '**/*' : '*';
  const exts = [...new Set([...extSet].map(ext => String(ext || '').replace(/^\./, '').toLowerCase()).filter(Boolean))].sort();
  if (!exts.length) return recursive ? '**/*' : '*';
  const prefix = recursive ? '**/' : '';
  return exts.length === 1 ? `${prefix}*.${exts[0]}` : `${prefix}*.{${exts.join(',')}}`;
}
let active;

function templatePath(document) {
  const file = document?.uri.fsPath;
  if (/\.(v|sv|vh|svh|vhd|vhdl)$/i.test(file || '')) return file;
  if (document?.uri.scheme === 'untitled') {
    const extension = {verilog:'v', systemverilog:'sv', vhdl:'vhd'}[document.languageId];
    if (extension) return `${file}.${extension}`;
  }
}

function openFileDocument(filePath) {
  const fileKey = key(filePath);
  const matches = doc => doc?.uri.scheme === 'file' && key(doc.uri.fsPath) === fileKey;
  const activeDoc = vscode.window.activeTextEditor?.document;
  return matches(activeDoc) ? activeDoc : vscode.workspace.textDocuments.find(matches);
}

function uriToFsPath(parsedUri) {
  if (parsedUri?.fsPath) return parsedUri.fsPath;
  if (!parsedUri?.path) return undefined;
  let decoded;
  try { decoded = decodeURIComponent(parsedUri.path); } catch { decoded = parsedUri.path; }
  if (process.platform === 'win32') decoded = decoded.replace(/^\/([A-Za-z]:)/, '$1');
  return decoded;
}

class Workbench {
  constructor(context) {
    this.context = context;
    this.index = new HdlIndex();
    this.constraints = HdlIndex.ConstraintIndex ? new HdlIndex.ConstraintIndex() : undefined;
    this.constraintFiles = new Set();
    this.codeLensChange = new vscode.EventEmitter();
    this.slangDiagnostics = vscode.languages.createDiagnosticCollection?.('fpga-workbench-slang');
    this.publishedSlangByUri = new Map();
    this.lastActiveHdlPath = undefined;
    this.backend = new SlangBackend();
    this.standaloneBackend = undefined;
    this.standaloneTargetKey = '';
    this.syncActiveHdlEditor(vscode.window.activeTextEditor);
    this.texts = new Map();
    this.lineStartsCache = new Map();
    this.dirtyDocs = new Map();
    this.members = new Set();
    this.symbolRegistration = undefined;
    this.watchers = [];
    this.revision = 0;
    this.sourceRevision = 0;
    this.disposed = false;
    this.project = undefined;
    this.nonProjectScope = undefined;
    this.hierCacheMode = '';
    this.hierRoots = undefined;
    this.selectedHierNode = undefined;
    this.lastRevealedId = undefined;
    this.candidates = new CandidatePages(vscode, this);
    context.subscriptions.push(this.candidates);
    this.fileset = context.workspaceState.get('fileset');
    this.top = context.workspaceState.get('top');
    this.output = vscode.window.createOutputChannel('FPGA Workbench');
    this.minimapHeaders = new MinimapHeaders(vscode, context, {
      isDisposed: () => this.disposed,
      onError: err => this.output.appendLine(`缩略图标题设置同步失败：${err.message}`),
    });
    this.change = new vscode.EventEmitter();
    this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 15);
    this.status.command = 'fpgaWorkbench.openControlCenter';
    this.status.text = '$(circuit-board) FPGA: 选择工程';
    this.status.show();
    this.fileView = vscode.window.createTreeView('fpgaWorkbench.files', {treeDataProvider:{
      onDidChangeTreeData:this.change.event, getTreeItem:n=>n, getChildren:n=>this.fileChildren(n)
    }});
    this.hierView = vscode.window.createTreeView('fpgaWorkbench.hierarchy', {showCollapseAll:true, treeDataProvider:{
      onDidChangeTreeData:this.change.event, getTreeItem:n=>n, getChildren:n=>this.hierChildren(n), getParent:n=>n?.parent
    }});
    const selectionSub = vscode.window.onDidChangeTextEditorSelection?.(e => {
      if(!vscode.window.activeTextEditor || e.textEditor === vscode.window.activeTextEditor) this.scheduleHierarchySync(e.textEditor);
    });
    const hierVisSub = this.hierView.onDidChangeVisibility?.(e => {
      if(e.visible) this.scheduleHierarchySync(vscode.window.activeTextEditor);
    });
    context.subscriptions.push(this.output,this.change,this.codeLensChange,this.status,this.fileView,this.hierView,
      ...[this.slangDiagnostics,selectionSub,hierVisSub,
        vscode.workspace.onDidSaveTextDocument?.(d=>{if(d?.uri?.scheme==='file' && this.constraintFiles.has(key(d.uri.fsPath))) this.updateConstraintDocument(d);})].filter(Boolean),
      vscode.workspace.onDidChangeTextDocument(e=>this.changedDocument(e.document)),
      vscode.workspace.onDidOpenTextDocument(d=>{this.changedDocument(d);this.syncLiveSlangTarget(d);this.publishSlangDiagnostics();}),
      vscode.workspace.onDidCloseTextDocument(d=>this.closedDocument(d)),
      vscode.workspace.onDidChangeConfiguration(e=> {
        if(['backend','slangPath','sourceEncoding','includeSimulation','extraIncludeDirs','extraDefines','watchFiles','nonProject.maxDepth','nonProject.maxFiles','nonProject.excludeDirs']
          .some(name=>e.affectsConfiguration(`fpgaWorkbench.${name}`))) this.scheduleRefresh();
        if(e.affectsConfiguration('fpgaWorkbench.diagnostics.slang') || e.affectsConfiguration('fpgaWorkbench.diagnostics.slangScope') || e.affectsConfiguration('fpgaWorkbench.diagnostics.chineseHints')) {
          this.syncLiveSlangTarget();
          this.publishSlangDiagnostics();
        }
        if(e.affectsConfiguration('fpgaWorkbench.constraints.portCodeLens')) this.codeLensChange.fire();
        if(this.minimapHeaders.affectsConfiguration(e)) {
          void this.syncMinimapCommentHeaders().catch(err=>this.output.appendLine(`缩略图标题设置同步失败：${err.message}`));
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(()=>this.fireTreeChange()),
      vscode.window.onDidChangeActiveTextEditor(editor=>{
        const currentEditor = editor || vscode.window.activeTextEditor;
        this.syncActiveHdlEditor(currentEditor);
        this.syncLiveSlangTarget(currentEditor?.document);
        this.publishSlangDiagnostics();
        void this.updateEditorContext();
        this.scheduleHierarchySync(currentEditor);
      }),
      vscode.languages.registerDefinitionProvider(selector,{provideDefinition:async(d,p,t)=> {
        const items=await this.definitions(d,p,t);
        if(t?.isCancellationRequested)return [];
        const page=this.candidatePage(items);
        return page ? [page] : this.previewLocations(items);
      }}),
      vscode.languages.registerDefinitionProvider(constraintSelector,{provideDefinition:(d,p,t)=>this.constraintDefinitions(d,p,t)}),
      vscode.languages.registerReferenceProvider(selector,{provideReferences:async(d,p,c,t)=>this.previewLocations(await this.references(d,p,c.includeDeclaration,t))}),
      ...[
        vscode.languages.registerHoverProvider?.(selector,{provideHover:(d,p,t)=>this.provideHdlHover(d,p,t)}),
        vscode.languages.registerHoverProvider?.(constraintSelector,{provideHover:(d,p,t)=>this.provideConstraintHover(d,p,t)}),
        vscode.languages.registerCodeLensProvider?.(selector,{onDidChangeCodeLenses:this.codeLensChange.event,provideCodeLenses:(d,t)=>this.providePortCodeLenses(d,t)}),
        vscode.languages.registerDocumentHighlightProvider?.([...selector,{language:'verilog'},{language:'systemverilog'},{language:'vhdl'}],{provideDocumentHighlights:(d,p,t)=>provideHdlDocumentHighlights(vscode,d,p,t)})
      ].filter(Boolean),
      {dispose:()=>this.dispose()});
  }
  config() { return vscode.workspace.getConfiguration('fpgaWorkbench'); }
  hasVhdlProject() { return Boolean(this.project?.sourceFiles?.some(isVhdl)); }
  clearTimers() {
    clearTimeout(this.refreshTimer); this.refreshTimer = undefined;
    clearTimeout(this.treeTimer); this.treeTimer = undefined;
    clearTimeout(this.parseTimer); this.parseTimer = undefined;
    clearTimeout(this.selectionTimer); this.selectionTimer = undefined;
  }
  fireTreeChange() {
    this.hierRoots = undefined;
    this.lastRevealedId = undefined;
    this.change.fire();
    this.controlCenter?.refresh();
    if(this.project && this.hierView?.visible !== false) this.scheduleHierarchySync(vscode.window.activeTextEditor);
  }
  candidateText(uri) { return uri.scheme === 'file' && this.members.has(key(uri.fsPath)) ? (this.dirtyDocs.get(key(uri.fsPath))?.getText() ?? this.texts.get(key(uri.fsPath))) : undefined; }
  candidatePage(items) { return this.config().get('navigation.candidateList','native') === 'summary' ? this.candidates.location(items) : undefined; }
  node(label, options={}) {
    const item = new vscode.TreeItem(label,options.children ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
    Object.assign(item,options);
    if(options.icon) item.iconPath = new vscode.ThemeIcon(options.icon);
    return item;
  }
  async selectProject(uri, options = {}) {
    if (!uri) {
      const revision = this.revision;
      const picked = await vscode.window.showOpenDialog({
        title:'选择 FPGA 工程文件',
        filters:{
          'FPGA 工程 (.xpr, .qpf, .qsf, .gprj, .lpf, .ldf, .prjx, .f)':['xpr','qpf','qsf','gprj','cst','lpf','ldf','prjx','f'],
          'Vivado (Xilinx/AMD) 工程 (.xpr)':['xpr'],
          'Quartus (Intel/Altera) 工程 (.qpf, .qsf)':['qpf','qsf'],
          'Gowin (高云) 工程 (.gprj, .cst)':['gprj','cst'],
          'Diamond (Lattice) 工程 (.lpf, .ldf)':['lpf','ldf'],
          'Libero (Microchip) 工程 (.prjx)':['prjx'],
          'HDL 源码（非工程模式）':['v','sv','vh','svh','vhd','vhdl'],
          'All Files (按 Filelist 解析)':['*']
        },
        canSelectMany:false
      });
      if(!picked?.length || !this.isCurrent(revision)) return;
      uri = picked[0];
    }
    const xpr = typeof uri === 'string'
      ? uri
      : uri?.fsPath && (!uri.scheme || uri.scheme === 'file')
        ? uri.fsPath
        : uri?.resourceUri?.fsPath && (!uri.resourceUri.scheme || uri.resourceUri.scheme === 'file')
          ? uri.resourceUri.fsPath
          : undefined;
    if (!xpr) return;
    this.fileset = undefined; this.top = undefined; this.nonProjectScope = options.scopeRoot;
    const loading = this.load(xpr), revision = this.revision;
    if(!await loading || !this.isCurrent(revision)) return;
    const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(xpr)) || vscode.workspace.workspaceFolders?.[0];
    const scopeRoot = this.project?.projectType === 'nonproject' ? this.project.root : undefined;
    // Issue state writes together so a later close cannot be followed by an old write.
    await Promise.all([
      this.context.workspaceState.update('project', {
        absolutePath:xpr,
        workspaceUri:folder?.uri.toString(),
        relativePath:folder ? path.relative(folder.uri.fsPath,xpr) : undefined,
        ...(scopeRoot ? {
          scopeRoot,
          scopeRelativePath: folder ? path.relative(folder.uri.fsPath, scopeRoot) : undefined,
        } : {}),
      }),
      this.context.workspaceState.update('fileset',undefined),
      this.context.workspaceState.update('top',undefined),
      vscode.commands.executeCommand('workbench.view.extension.fpgaWorkbench')
    ]);
  }
  async openNonProject(uri) {
    const direct = typeof uri === 'string'
      ? uri
      : uri?.scheme === 'file' && uri.fsPath
        ? uri.fsPath
        : uri?.resourceUri?.fsPath && (!uri.resourceUri.scheme || uri.resourceUri.scheme === 'file')
          ? uri.resourceUri.fsPath
          : undefined;
    const roots = workspaceRoots();
    if (direct) {
      if (roots.length && !findWorkspaceBoundary(direct)) {
        (vscode.window.showWarningMessage || vscode.window.showInformationMessage)(`非工程模式范围不能超出当前打开的本目录（${roots.join('、')}）。`);
        return;
      }
      return this.selectProject(direct);
    }
    const revision = this.revision;
    const items = [];
    const activeDoc = vscode.window.activeTextEditor?.document;
    const activeHdl = activeDoc?.uri?.scheme === 'file' && /\.(v|sv|vh|svh|vhd|vhdl)$/i.test(activeDoc.uri.fsPath);
    const activeBoundary = activeHdl ? findWorkspaceBoundary(activeDoc.uri.fsPath) : undefined;
    if (activeHdl && (!roots.length || activeBoundary)) {
      items.push({
        label: '$(file-code) 使用当前文件所在目录',
        description: path.dirname(activeDoc.uri.fsPath),
        action: 'activeFile',
        target: activeDoc.uri.fsPath
      });
    }
    for (const folder of (vscode.workspace.workspaceFolders || []).slice(0, 5)) {
      if (!folder?.uri?.fsPath) continue;
      items.push({
        label: '$(root-folder) 使用当前工作区目录',
        description: folder.uri.fsPath,
        action: 'dir',
        target: folder.uri.fsPath
      });
    }
    items.push(
      { label: '$(folder-opened) 选择源码目录...', description: roots.length ? '在当前打开目录内选择子目录' : '递归归类目录下的 HDL 与约束文件', action: 'pickDir' },
      { label: '$(file-code) 选择 HDL 源文件...', description: roots.length ? '在本目录内选中 HDL 文件（默认扫描其所在目录）' : '选中 .v/.sv/.vh/.svh/.vhd/.vhdl 并索引所在目录', action: 'pickFile' }
    );
    const picked = await vscode.window.showQuickPick(items, { title: '非工程模式：选择源码目录或 HDL 文件' });
    if (!picked || !this.isCurrent(revision)) return;
    let target = picked.target;
    const defaultFolderUri = activeBoundary ? vscode.Uri.file(activeBoundary) : vscode.workspace.workspaceFolders?.[0]?.uri;
    if (picked.action === 'pickDir') {
      const chosen = await vscode.window.showOpenDialog({
        title: '选择源码目录（非工程模式）',
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        ...(defaultFolderUri ? { defaultUri: defaultFolderUri } : {})
      });
      if (!chosen?.length || !this.isCurrent(revision)) return;
      target = chosen[0].fsPath;
      if (roots.length && !findWorkspaceBoundary(target)) {
        (vscode.window.showWarningMessage || vscode.window.showInformationMessage)(`所选目录超出当前打开的本目录范围（${roots.join('、')}）。`);
        return;
      }
    } else if (picked.action === 'pickFile') {
      const defaultFileUri = activeHdl && (!roots.length || activeBoundary)
        ? vscode.Uri.file(path.dirname(activeDoc.uri.fsPath))
        : defaultFolderUri;
      const chosen = await vscode.window.showOpenDialog({
        title: '选择 HDL 源文件（非工程模式）',
        canSelectFiles: true,
        canSelectFolders: false,
        canSelectMany: false,
        filters: { 'HDL 源码 (.v, .sv, .vh, .svh, .vhd, .vhdl)': ['v', 'sv', 'vh', 'svh', 'vhd', 'vhdl'] },
        ...(defaultFileUri ? { defaultUri: defaultFileUri } : {})
      });
      if (!chosen?.length || !this.isCurrent(revision)) return;
      target = chosen[0].fsPath;
      if (roots.length && !findWorkspaceBoundary(target)) {
        (vscode.window.showWarningMessage || vscode.window.showInformationMessage)(`所选文件超出当前打开的本目录范围（${roots.join('、')}）。`);
        return;
      }
    }
    if (!target) return;
    await this.selectProject(target);
    if (picked.action === 'pickFile' && !this.disposed && this.project && (key(this.project.path) === key(target) || (this.project.entryFile && key(this.project.entryFile) === key(target)))) {
      const currentDoc = vscode.window.activeTextEditor?.document;
      if (!(currentDoc?.uri?.scheme === 'file' && key(currentDoc.uri.fsPath) === key(target))) {
        await vscode.window.showTextDocument(vscode.Uri.file(target), { preview: false });
      }
    }
  }
  async setNonProjectScope() {
    if (this.project?.projectType !== 'nonproject') {
      vscode.window.showInformationMessage('请先以非工程模式打开目录或 HDL 文件后再设置扫描范围。');
      return;
    }
    const revision = this.revision;
    const cfg = this.config();
    const boundary = this.project.boundaryRoot || findWorkspaceBoundary(this.project.root) || this.project.root;
    const anchorDir = this.project.entryFile ? path.dirname(this.project.entryFile) : this.project.root;
    const dirs = [];
    const seen = new Set();
    const pushDir = dir => {
      if (!dir || !withinDir(dir, boundary)) return;
      const k = key(dir);
      if (seen.has(k)) return;
      seen.add(k);
      dirs.push(path.resolve(dir));
    };
    let cur = path.resolve(anchorDir);
    for (let level = 0; level < 32 && withinDir(cur, boundary); level++) {
      pushDir(cur);
      if (key(cur) === key(boundary)) break;
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    pushDir(this.project.root);
    pushDir(boundary);

    const items = dirs.map(dir => {
      const isCurrent = key(dir) === key(this.project.root);
      const isBoundary = key(dir) === key(boundary);
      const isEntryDir = Boolean(this.project.entryFile && key(dir) === key(path.dirname(this.project.entryFile)));
      const relFromBoundary = slash(path.relative(boundary, dir));
      const labelName = relFromBoundary ? relFromBoundary : (path.basename(boundary) || boundary);
      const tags = [
        isCurrent ? '当前范围' : '',
        isBoundary ? '打开的本目录（最大范围）' : '',
        isEntryDir ? '当前文件目录' : '',
      ].filter(Boolean);
      return {
        label: `$(folder) ${labelName}`,
        description: tags.join(' · ') || '上级子目录',
        detail: dir,
        action: 'scope',
        target: dir,
      };
    });
    const excludeCount = (cfg.get('nonProject.excludeDirs', []) || []).length;
    items.push(
      {
        label: '$(folder-opened) 选择本目录内的其他子目录...',
        description: `最大范围：${path.basename(boundary) || boundary}`,
        action: 'pickSubdir',
      },
      {
        label: '$(settings-gear) 配置扫描深度、文件上限与排除目录...',
        description: `深度 ${cfg.get('nonProject.maxDepth', 10)} · 文件上限 ${cfg.get('nonProject.maxFiles', 5000)} · 排除 ${excludeCount} 项`,
        action: 'openSettings',
      }
    );

    const picked = await vscode.window.showQuickPick(items, {
      title: `非工程模式扫描范围（最大范围：${path.basename(boundary) || boundary}）`,
      matchOnDescription: true,
      matchOnDetail: true,
    });
    if (!picked || !this.isCurrent(revision)) return;
    if (picked.action === 'openSettings') {
      await vscode.commands.executeCommand('workbench.action.openSettings', 'fpgaWorkbench.nonProject');
      return;
    }
    let nextScope = picked.target;
    if (picked.action === 'pickSubdir') {
      const chosen = await vscode.window.showOpenDialog({
        title: `选择扫描范围（不超过 ${path.basename(boundary) || boundary}）`,
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        defaultUri: vscode.Uri.file(boundary),
      });
      if (!chosen?.length || !this.isCurrent(revision)) return;
      nextScope = chosen[0].fsPath;
      if (!withinDir(nextScope, boundary)) {
        (vscode.window.showWarningMessage || vscode.window.showInformationMessage)(`所选目录超出当前打开的本目录范围（${boundary}）。`);
        return;
      }
    }
    if (!nextScope || !withinDir(nextScope, boundary)) return;
    const keepEntry = Boolean(this.project.entryFile && withinDir(this.project.entryFile, nextScope));
    const nextTarget = keepEntry ? this.project.entryFile : path.resolve(nextScope);
    this.nonProjectScope = path.resolve(nextScope);
    const loading = this.load(nextTarget), loadRevision = this.revision;
    if (!await loading || !this.isCurrent(loadRevision)) return;
    const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(nextTarget)) || vscode.workspace.workspaceFolders?.[0];
    const scopeRoot = this.project?.projectType === 'nonproject' ? this.project.root : undefined;
    await this.context.workspaceState.update('project', {
      absolutePath: nextTarget,
      workspaceUri: folder?.uri.toString(),
      relativePath: folder ? path.relative(folder.uri.fsPath, nextTarget) : undefined,
      ...(scopeRoot ? {
        scopeRoot,
        scopeRelativePath: folder ? path.relative(folder.uri.fsPath, scopeRoot) : undefined,
      } : {}),
    });
    return this.project;
  }
  async discoverAndSuggestProjects(revision = this.revision) {
    if (!this.isCurrent(revision) || this.project || this.loadTarget || typeof fs.readdir !== 'function' || !this.controlCenter) return [];
    const found = await this.controlCenter.discoverProjects(vscode.workspace.workspaceFolders, { readdir: fs.readdir });
    if (!this.isCurrent(revision) || this.project || this.loadTarget || !found.length) return found;
    this.status.text = `$(sparkle) FPGA: 发现 ${found[0].name}`;
    this.status.tooltip = `发现 ${found[0].toolLabel} 工程：${found[0].path}\n点击打开中文快捷控制台一键加载`;
    if (this.config().get('onboarding.autoDiscoverProjects', true) !== false && !this.context.workspaceState?.get('onboarding.dismissedDiscovery')) {
      const actionLoad = `一键加载 ${found[0].name} (${found[0].toolLabel})`;
      const actionGuide = '打开新手图文向导';
      const actionDismiss = '不再提示';
      const choice = await Promise.resolve(
        vscode.window.showInformationMessage?.(`在当前工作区发现 FPGA 工程：${found[0].name}（${found[0].toolLabel}）。`, actionLoad, actionGuide, actionDismiss)
      );
      if (!this.isCurrent(revision) || this.project || this.loadTarget) return found;
      if (choice === actionLoad) await this.selectProject(found[0].path);
      else if (choice === actionGuide) await this.openWalkthrough();
      else if (choice === actionDismiss) await this.context.workspaceState?.update?.('onboarding.dismissedDiscovery', true);
    }
    return found;
  }
  async restore() {
    const revision = this.revision;
    const saved = this.context.workspaceState.get('project');
    if(!saved) {
      await this.discoverAndSuggestProjects(revision);
      return;
    }
    const folder = vscode.workspace.workspaceFolders?.find(f=>f.uri.toString() === saved.workspaceUri) || vscode.workspace.workspaceFolders?.[0];
    const candidates = folder && saved.relativePath ? [path.resolve(folder.uri.fsPath,saved.relativePath),saved.absolutePath] : [saved.absolutePath];
    for(const p of candidates) {
      if(!p) continue;
      try {await fs.access(p);} catch {continue;}
      if(!this.isCurrent(revision)) return;
      let restoredScope;
      if (saved.scopeRoot || saved.scopeRelativePath !== undefined) {
        const scopeCandidates = folder && saved.scopeRelativePath !== undefined
          ? [path.resolve(folder.uri.fsPath, saved.scopeRelativePath), saved.scopeRoot]
          : [saved.scopeRoot];
        for (const sc of scopeCandidates) {
          if (!sc) continue;
          try { await fs.access(sc); restoredScope = sc; break; } catch {}
        }
      }
      this.nonProjectScope = restoredScope;
      await this.load(p); return;
    }
    if(!this.isCurrent(revision)) return;
    this.nonProjectScope = undefined;
    this.status.text = '$(warning) FPGA: 工程路径已失效';
    this.output.appendLine('保存的工程或源码路径不存在，请重新选择。');
  }
  async load(xpr) {
    if(this.disposed) return false;
    const previousTarget = this.loadTarget || this.project?.path;
    if(!previousTarget || key(previousTarget) !== key(xpr)) this.linting?.reset();
    const revision = ++this.revision;
    const current = () => this.isCurrent(revision);
    const fileset = this.fileset, top = this.top, cfg = this.config();
    this.clearTimers();
    this.clearWatchers();
    this.clearProjectView();
    this.loadTarget = xpr;
    this.status.text = '$(sync~spin) FPGA: 建立索引';
    void vscode.commands.executeCommand('setContext','fpgaWorkbench.hasProject',true);
    // Serialize backend ownership; revision guards discard stale work after every await.
    const operation = async () => {
      if(!current()) return false;
      return vscode.window.withProgress({location:{viewId:'fpgaWorkbench.files'},title:'读取 FPGA 工程'},async()=> {
        await Promise.all([this.backend.stop(), this.stopStandaloneBackend()]);
        if(!current()) return false;
        const project = await loadProject(xpr,{
          fileset,
          includeSimulation:cfg.get('includeSimulation'),
          includeDirs:cfg.get('extraIncludeDirs'),
          defines:cfg.get('extraDefines'),
          boundaryRoots:workspaceRoots(),
          scopeRoot:this.nonProjectScope,
          maxDepth:cfg.get('nonProject.maxDepth'),
          maxFiles:cfg.get('nonProject.maxFiles'),
          excludeDirs:cfg.get('nonProject.excludeDirs'),
          deferTopInference:true
        });
        if(!current()) return false;
        const encoding = cfg.get('sourceEncoding','auto');
        const openByKey = new Map();
        for(const doc of vscode.workspace.textDocuments) {
          if(doc.uri.scheme === 'file') openByKey.set(key(doc.uri.fsPath),doc);
        }
        const texts = new Map(), batchEntries = [];
        for(let i = 0; i < project.sourceFiles.length; i += 16) {
          const chunk = project.sourceFiles.slice(i, i + 16);
          const results = await Promise.all(chunk.map(async file => {
            try {
              const opened = openByKey.get(key(file));
              const text = opened ? opened.getText() : await readSource(file,encoding);
              return {file,text};
            } catch(err) { return {file,err}; }
          }));
          if(!current()) return false;
          for(const item of results) {
            if(item.err) project.warnings.push(`${item.file}: ${item.err.message}`);
            else { batchEntries.push([item.file,item.text]); texts.set(key(item.file),item.text); }
          }
        }
        if(!current()) return false;
        const newMembers = new Set(project.sourceFiles.map(key));
        for(const doc of vscode.workspace.textDocuments) {
          if(doc.uri.scheme==='file' && newMembers.has(key(doc.uri.fsPath))) {
            const text = doc.getText();
            batchEntries.push([doc.uri.fsPath,text]); texts.set(key(doc.uri.fsPath),text);
          }
        }
        const index = new HdlIndex();
        index.updateBatch(batchEntries);
        const constraintPaths = [];
        const seenConstraints = new Set();
        const addConstraint = file => {
          if(!file || !HdlIndex.isConstraintFile?.(file)) return;
          const k = key(file);
          if(seenConstraints.has(k) || constraintPaths.length >= 200) return;
          seenConstraints.add(k);
          constraintPaths.push(file);
        };
        for(const f of project.files || []) {
          if(f.exists !== false && f.enabled !== false) addConstraint(f.path);
        }
        addConstraint(project.lpfPath);
        addConstraint(project.pdcPath);
        addConstraint(project.qsfPath);
        addConstraint(project.cstPath);
        const newConstraintFiles = new Set(constraintPaths.map(key));
        const constraintEntries = [];
        for(let i = 0; i < constraintPaths.length; i += 16) {
          const chunk = constraintPaths.slice(i, i + 16);
          const results = await Promise.all(chunk.map(async file => {
            try {
              const opened = openByKey.get(key(file));
              const text = opened ? opened.getText() : await readSource(file,encoding);
              return {file,text};
            } catch(err) { return {file,err}; }
          }));
          if(!current()) return false;
          for(const item of results) {
            if(item.err) project.warnings.push(`${item.file}: ${item.err.message}`);
            else { constraintEntries.push([item.file,item.text]); texts.set(key(item.file),item.text); }
          }
        }
        if(!current()) return false;
        const constraints = HdlIndex.ConstraintIndex ? new HdlIndex.ConstraintIndex() : undefined;
        if(constraints && constraintEntries.length) constraints.updateBatch(constraintEntries);
        if(!project.top && project.topInference && typeof index.inferTop === 'function') {
          const inferred = index.inferTop(project.topInference);
          if(inferred) {
            project.top = inferred;
            const primary = project.filesets?.find(s => /^(designsrcs|design)$/i.test(s.type) && !s.top);
            if(primary) primary.top = inferred;
          }
        }
        this.project = project; this.index = index; this.constraints = constraints; this.constraintFiles = newConstraintFiles; this.texts = texts;
        this.nonProjectScope = project.projectType === 'nonproject' ? project.root : undefined;
        this.dirtyDocs.clear();
        this.members = newMembers;
        this.linting?.projectChanged(false);
        this.registerDocumentSymbols();
        await Promise.all([
          vscode.commands.executeCommand('setContext','fpgaWorkbench.loaded',true),
          vscode.commands.executeCommand('setContext','fpgaWorkbench.nonProject',project.projectType === 'nonproject')
        ]);
        await this.updateEditorContext();
        if(!current()) return false;
        this.fireTreeChange();
        this.codeLensChange.fire();
        for(const warning of project.warnings) this.output.appendLine(warning);
        const effectiveTop = top || project.top;
        const mods = index.modules();
        const vhdlOnlyTop = effectiveTop && mods.some(m=>isVhdlMod(m) && sameModName(m.name,effectiveTop,true))
          && !mods.some(m=>!isVhdlMod(m) && m.name===effectiveTop);
        try {await this.backend.start({context:this.context,project:{...project,top:vhdlOnlyTop ? undefined : effectiveTop},output:this.output,texts,liveDiagnostics:cfg.get('diagnostics.slang','off')!=='off',onChange:()=>{if(current())this.refreshStatus();},onDiagnostics:()=>{if(current())this.publishSlangDiagnostics();}});}
        catch(err) {if(current())this.output.appendLine(`语义服务未就绪，使用结构索引：${err.message}`);}
        if(!current()) {await this.backend.stop();return false;}
        this.syncLiveSlangTarget();
        this.publishSlangDiagnostics();
        if(cfg.get('watchFiles')) this.installWatchers();
        this.refreshStatus();
        this.output.appendLine(`${project.name}: ${project.sourceFiles.length} 个源文件，${index.modules().length} 个模块，${project.warnings.length} 条提示。`);
        return true;
      });
    };
    try {return await this.enqueue(operation) && current();}
    catch(err) {if(!current())return false;this.linting?.projectChanged(false);this.disposeDocumentSymbols();this.status.text='$(warning) FPGA: 读取失败';throw err;}
  }
  isCurrent(revision) {return !this.disposed && revision === this.revision;}
  enqueue(operation) {
    this.loading = (this.loading || Promise.resolve()).catch(()=>{}).then(operation);
    return this.loading;
  }
  disposeDocumentSymbols() {
    this.symbolRegistration?.dispose();
    this.symbolRegistration = undefined;
  }
  registerDocumentSymbols() {
    this.disposeDocumentSymbols();
    if(this.disposed || !this.project) return;
    const revision=this.revision;
    // A new provider identity invalidates VS Code's cached Outline and Sticky
    // Scroll models when project membership changes without a text edit.
    this.symbolRegistration=vscode.languages.registerDocumentSymbolProvider(selector,{
      provideDocumentSymbols:(d,t)=>this.isCurrent(revision) ? this.symbols(d,t) : []
    });
  }
  clearProjectView() {
    this.clearTimers();
    this.linting?.projectChanged(true);
    this.disposeDocumentSymbols();
    this.project = undefined;this.loadTarget = undefined;
    ++this.sourceRevision;
    this.index = new HdlIndex();this.constraints?.clear();this.constraintFiles.clear();this.texts.clear();this.lineStartsCache.clear();this.dirtyDocs.clear();this.members.clear();
    this.hierRoots = undefined;this.selectedHierNode = undefined;this.lastRevealedId = undefined;
    this.status.text = '$(circuit-board) FPGA: 选择工程';this.status.tooltip = undefined;
    this.fileView.description = undefined;this.hierView.description = undefined;
    void vscode.commands.executeCommand('setContext','fpgaWorkbench.loaded',false);
    void vscode.commands.executeCommand('setContext','fpgaWorkbench.nonProject',false);
    void this.updateEditorContext();
    this.change.fire();
    this.controlCenter?.refresh();
    this.codeLensChange.fire();
  }
  async closeProject() {
    ++this.revision;
    this.clearTimers();this.clearWatchers();
    this.fileset = undefined;this.top = undefined;this.nonProjectScope = undefined;
    this.clearProjectView();
    this.linting?.reset();
    this.linting?.projectChanged(false);
    await Promise.all([
      vscode.commands.executeCommand('setContext','fpgaWorkbench.hasProject',false),
      vscode.commands.executeCommand('setContext','fpgaWorkbench.nonProject',false),
      ...['project','fileset','top'].map(name=>this.context.workspaceState.update(name,undefined)),
      this.enqueue(()=>this.backend.stop())
    ]);
    this.syncLiveSlangTarget();
    this.publishSlangDiagnostics();
  }
  refreshStatus() {
    if(!this.project) return;
    const semantic = this.backend.running;
    const counts=this.backend.diagnosticsCounts || {errors:0,warnings:0};
    const backendLabel = semantic ? 'slang' : (this.backend.status === '结构索引 (VHDL)' ? '结构索引 (VHDL)' : '结构索引');
    if (this.project.projectType === 'nonproject') {
      this.status.text = `$(circuit-board) ${this.project.name}（非工程）· ${backendLabel}`;
      const entryLine = this.project.entryFile ? `\n入口文件：${this.project.entryFile}` : '';
      const boundaryLine = this.project.boundaryRoot ? `\n最大范围：${this.project.boundaryRoot}` : '';
      this.status.tooltip = `非工程模式：${this.project.root}${entryLine}${boundaryLine}\n${this.project.sourceFiles.length} 个源文件；${this.project.warnings.length} 条提示\n点击查看路径和索引状态`;
    } else {
      this.status.text = `$(circuit-board) ${this.project.name} · ${backendLabel}`;
      this.status.tooltip = `${this.project.path}\n${this.project.sourceFiles.length} 个源文件；${this.project.warnings.length} 条提示\n点击查看路径和索引状态`;
    }
    this.hierView.description = semantic ? (counts.errors ? '语义层级 · 存在解析诊断' : '语义层级') : '结构层级（未展开条件）';
    this.fileView.description = `${this.project.sourceFiles.length} 个源文件`;
    this.fireTreeChange();
  }
  async refresh() {
    if(this.loadTarget || this.project) {
      await this.load(this.loadTarget || this.project.path);
      return;
    }
    let found;
    if(typeof fs.readdir === 'function' && this.controlCenter) {
      found = await this.controlCenter.discoverProjects(vscode.workspace.workspaceFolders,{readdir:fs.readdir});
      if(!this.disposed && !this.project && !this.loadTarget && found.length) {
        this.status.text = `$(sparkle) FPGA: 发现 ${found[0].name}`;
        this.status.tooltip = `发现 ${found[0].toolLabel} 工程：${found[0].path}\n点击打开中文快捷控制台一键加载`;
      }
    }
    const activeDoc = vscode.window.activeTextEditor?.document;
    const hasStandalone = (activeDoc?.uri?.scheme === 'file' && isSlangHdl(activeDoc.uri.fsPath)) || Boolean(this.lastActiveHdlPath);
    if(hasStandalone && this.config().get('diagnostics.slang','off') !== 'off') {
      await this.stopStandaloneBackend();
      this.syncLiveSlangTarget();
      this.publishSlangDiagnostics();
    }
    this.controlCenter?.refresh();
    if(!found?.length && !hasStandalone) await this.selectProject();
  }
  scheduleRefresh() {
    const target=this.loadTarget || this.project?.path;
    const revision=this.revision;
    if(!target)return;
    clearTimeout(this.refreshTimer);
    this.refreshTimer=setTimeout(()=>{this.refreshTimer=undefined;if(this.isCurrent(revision) && target === this.loadTarget) this.load(target).catch(e=>this.report(e));},600);
  }
  report(e) {this.output.appendLine(e.stack || String(e));vscode.window.showErrorMessage(`FPGA Workbench: ${e.message || e}`);}
  clearWatchers() {for(const w of this.watchers) w.dispose();this.watchers=[];}
  installWatchers() {
    const isNonProject = this.project.projectType === 'nonproject';
    const configPaths = isNonProject ? [] : [
      this.project.path,
      this.project.ldfPath,
      this.project.lpfPath,
      this.project.prjxPath,
      this.project.pdcPath,
      this.project.qpfPath,
      this.project.qsfPath,
      this.project.gprjPath,
      this.project.cstPath,
      ...(this.project.ipReferences || []).map(ip=>ip.path).filter(Boolean)
    ].filter(Boolean);
    const configKeys = new Set(configPaths.map(key));
    const paths = new Set(this.project.files.filter(f=>f.path).map(f=>f.path));
    for(const p of configPaths) paths.add(p);
    const watchedKeys = new Set([...paths].map(key));
    const dirs = new Set([...paths].map(p=>path.dirname(p)));
    for(const dir of this.project.includeDirs) dirs.add(dir);
    const root = this.project.root;
    const insideRoot = [], outsideRoot = [];
    for(const dir of dirs) {
      const rel = root ? path.relative(root,dir) : '..';
      if(root && !rel.startsWith('..') && !path.isAbsolute(rel)) insideRoot.push(rel);
      else outsideRoot.push(dir);
    }
    const insideExts = new Set(HDL_WATCH_EXTS);
    let insideExtensionless = false;
    const outsideExts = new Map();
    const outsideExtensionless = new Set();
    if(!isNonProject) {
      for(const p of paths) {
        const ext = path.extname(p).slice(1).toLowerCase();
        if(root && withinDir(p,root)) {
          if(!ext) insideExtensionless = true;
          else insideExts.add(ext);
        } else {
          const dirKey = key(path.dirname(p));
          if(!ext) outsideExtensionless.add(dirKey);
          else {
            let set = outsideExts.get(dirKey);
            if(!set) { set = new Set(HDL_WATCH_EXTS); outsideExts.set(dirKey,set); }
            set.add(ext);
          }
        }
      }
    }
    const patterns = [];
    if(isNonProject) {
      if(root) patterns.push(new vscode.RelativePattern(root,watchGlob(NON_PROJECT_WATCH_EXTS,false,true)));
    } else if(insideRoot.length) {
      const recursive = insideRoot.some(rel=>rel !== '' && rel !== '.');
      patterns.push(new vscode.RelativePattern(root,watchGlob(insideExts,insideExtensionless,recursive)));
    }
    for(const dir of outsideRoot) {
      const dirKey = key(dir);
      patterns.push(new vscode.RelativePattern(dir,watchGlob(outsideExts.get(dirKey) || HDL_WATCH_EXTS,outsideExtensionless.has(dirKey),false)));
    }
    const skipDir = /^(?:\..*|node_modules|__pycache__|xsim\.dir|.*_tcr\.dir|.*\.runs|.*\.cache|.*\.hw|.*\.ip_user_files|syntmp|synwork|synlog)$/i;
    const excludeRules = (this.config().get('nonProject.excludeDirs', []) || [])
      .map(item => String(item || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''))
      .filter(rule => rule && rule !== '.' && rule !== '..')
      .map(rule => ({ isPath: rule.includes('/'), value: process.platform === 'win32' ? rule.toLowerCase() : rule }));
    const isCustomExcluded = dirsInRoot => {
      if (!excludeRules.length || !dirsInRoot?.length) return false;
      const relDir = dirsInRoot.join('/');
      const relKey = process.platform === 'win32' ? relDir.toLowerCase() : relDir;
      return excludeRules.some(rule => rule.isPath
        ? (relKey === rule.value || relKey.startsWith(`${rule.value}/`))
        : dirsInRoot.some(part => (process.platform === 'win32' ? part.toLowerCase() : part) === rule.value));
    };
    const nonProjectExts = /\.(v|sv|vh|svh|vhd|vhdl|xdc|sdc|lpf|pdc|fdc|ndc|prf|qsf|cst)$/i;
    const rootSegments = fsPath => {
      if(!isNonProject || !root) return undefined;
      const rel = path.relative(root,fsPath);
      if(!rel || rel.startsWith('..') || path.isAbsolute(rel)) return undefined;
      return rel.split(/[\\/]/).slice(0,-1);
    };
    const revision = this.revision;
    for(const pattern of patterns) {
      const w = vscode.workspace.createFileSystemWatcher(pattern);
      const change = (uri,type) => {
        const fileKey = key(uri.fsPath);
        const dirsInRoot = rootSegments(uri.fsPath);
        if(dirsInRoot?.some(part=>skipDir.test(part)) || isCustomExcluded(dirsInRoot)) return;
        const nonProjectStructuralChange = isNonProject && (type === 1 || type === 3) && nonProjectExts.test(uri.fsPath) && Boolean(dirsInRoot);
        if(!watchedKeys.has(fileKey) && !/\.(vh|svh)$/i.test(uri.fsPath) && !nonProjectStructuralChange) return;
        if(type === 2 && this.constraintFiles.has(fileKey)) {
          const opened = vscode.workspace.textDocuments.find(d=>d.uri.scheme === 'file' && key(d.uri.fsPath) === fileKey);
          if(opened) this.updateConstraintDocument(opened);
          else {
            void readSource(uri.fsPath,this.config().get('sourceEncoding','auto')).then(text => {
              if(!this.isCurrent(revision) || !this.constraintFiles.has(fileKey)) return;
              this.setText(fileKey,text);
              this.constraints?.update(uri.fsPath,text);
              this.codeLensChange.fire();
            }).catch(()=>{if(this.isCurrent(revision) && this.constraintFiles.has(fileKey)){this.constraints?.remove(uri.fsPath);this.deleteText(fileKey);this.codeLensChange.fire();}});
          }
          return;
        }
        ++this.sourceRevision;
        this.backend.changed(uri,type);
        if(type !== 2 || configKeys.has(fileKey) || !/\.(v|sv|vh|svh|vhd|vhdl)$/i.test(uri.fsPath)) {
          this.scheduleRefresh();
          return;
        }
        if(!this.members.has(fileKey)) return;
        const opened = vscode.workspace.textDocuments.find(d=>d.uri.scheme === 'file' && key(d.uri.fsPath) === fileKey);
        if(opened) {
          this.flushDirtyDocuments(opened);
          this.scheduleTreeRefresh();
        } else {
          void readSource(uri.fsPath,this.config().get('sourceEncoding','auto')).then(text => {
            if(!this.isCurrent(revision) || !this.members.has(fileKey)) return;
            this.index.update(uri.fsPath,text);
            this.setText(fileKey,text);
            this.scheduleTreeRefresh();
          }).catch(()=>{if(this.isCurrent(revision))this.scheduleRefresh();});
        }
      };
      this.watchers.push(w,w.onDidChange(u=>change(u,2)),w.onDidCreate(u=>change(u,1)),w.onDidDelete(u=>change(u,3)));
    }
  }
  updateConstraintDocument(doc, onlyIfChanged = false) {
    if(!doc || doc.uri?.scheme !== 'file') return;
    const docKey = key(doc.uri.fsPath);
    if(!this.constraintFiles.has(docKey)) return;
    const text = doc.getText();
    if(onlyIfChanged && this.texts.get(docKey) === text) return;
    this.setText(docKey,text);
    this.constraints?.update(doc.uri.fsPath,text);
    this.codeLensChange.fire();
  }
  changedDocument(doc) {
    if(doc.uri.scheme !== 'file') return;
    const docKey = key(doc.uri.fsPath);
    if(this.constraintFiles.has(docKey) && !this.members.has(docKey)) {
      this.updateConstraintDocument(doc);
      return;
    }
    if(!this.members.has(docKey)) return;
    const text = doc.getText();
    if(this.texts.get(docKey) !== text || this.dirtyDocs.has(docKey)) ++this.sourceRevision;
    this.dirtyDocs.set(docKey,doc);
    clearTimeout(this.parseTimer);
    this.parseTimer = setTimeout(()=>{this.parseTimer=undefined;this.flushDirtyDocuments(undefined,true);},250);
  }
  flushDirtyDocuments(extraDoc, notifyTree = false) {
    clearTimeout(this.parseTimer);
    this.parseTimer = undefined;
    if(extraDoc?.uri?.scheme === 'file' && this.members.has(key(extraDoc.uri.fsPath))) {
      const extraKey = key(extraDoc.uri.fsPath);
      const text = extraDoc.getText();
      if(!this.dirtyDocs.has(extraKey) && this.texts.get(extraKey) !== text) {
        ++this.sourceRevision;
        this.dirtyDocs.set(extraKey,extraDoc);
      }
    }
    if(!this.dirtyDocs.size) return;
    const entries = [];
    for(const [docKey,doc] of this.dirtyDocs) {
      if(!this.members.has(docKey)) continue;
      const text = doc.getText();
      entries.push([doc.uri.fsPath,text]);
      this.setText(docKey,text);
    }
    this.dirtyDocs.clear();
    if(entries.length === 1) this.index.update(entries[0][0],entries[0][1]);
    else if(entries.length > 1) this.index.updateBatch(entries);
    if(notifyTree) this.fireTreeChange();
    else this.scheduleTreeRefresh();
  }
  scheduleTreeRefresh() {
    clearTimeout(this.treeTimer);
    this.treeTimer = setTimeout(()=>{this.treeTimer=undefined;this.fireTreeChange();},250);
  }
  async closedDocument(doc) {
    if(doc.uri.scheme !== 'file') return;
    const docKey = key(doc.uri.fsPath);
    if(this.lastActiveHdlPath && docKey === key(this.lastActiveHdlPath)) {
      this.lastActiveHdlPath = undefined;
      this.syncActiveHdlEditor();
    }
    this.publishSlangDiagnostics();
    if(this.constraintFiles.has(docKey) && !this.members.has(docKey)) {
      const revision=this.revision;
      try {const text=await readSource(doc.uri.fsPath,this.config().get('sourceEncoding','auto'));if(!this.isCurrent(revision) || !this.constraintFiles.has(docKey))return;this.setText(docKey,text);this.constraints?.update(doc.uri.fsPath,text);this.codeLensChange.fire();}
      catch {if(!this.isCurrent(revision) || !this.constraintFiles.has(docKey))return;this.constraints?.remove(doc.uri.fsPath);this.deleteText(docKey);this.codeLensChange.fire();}
      return;
    }
    if(!this.members.has(docKey)) return;
    this.dirtyDocs.delete(docKey);
    const revision=this.revision;
    try {const text=await readSource(doc.uri.fsPath,this.config().get('sourceEncoding','auto'));if(!this.isCurrent(revision))return;if(this.texts.get(docKey)!==text)++this.sourceRevision;this.index.update(doc.uri.fsPath,text);this.setText(docKey,text);this.fireTreeChange();}
    catch {if(!this.isCurrent(revision))return;++this.sourceRevision;this.index.remove(doc.uri.fsPath);this.deleteText(docKey);this.fireTreeChange();}
  }
  fileChildren(node) {
    if(!this.project) return [];
    if(node?.items) return node.items;
    if(node) return [];
    const folder = vscode.workspace.workspaceFolders?.[0];
    const isNonProject = this.project.projectType === 'nonproject';
    const relative = folder ? slash(path.relative(folder.uri.fsPath,isNonProject ? this.project.root : this.project.path)) : (isNonProject ? this.project.root : this.project.path);
    const root = isNonProject
      ? this.node(this.project.name,{children:true,contextValue:'fpgaWorkbench.project',
          description:relative ? `非工程 · ${relative}` : '非工程模式',
          tooltip:`非工程模式：${this.project.root}${this.project.entryFile ? `\n入口文件：${this.project.entryFile}` : ''}${this.project.boundaryRoot ? `\n最大范围：${this.project.boundaryRoot}` : ''}\n工作区 → 目录：${relative || '.'}`,
          icon:'folder-library',items:[]})
      : this.node(this.project.name,{children:true,contextValue:'fpgaWorkbench.project',description:relative,tooltip:`XPR: ${this.project.path}\n工作区 → XPR: ${relative}`,icon:'circuit-board',items:[]});
    const render = entry => {
      if(entry.kind !== 'file') return this.node(entry.label,{children:true,
        description:entry.kind === 'fileset' ? `${entry.type} · ${entry.count}` : undefined,
        icon:entry.kind === 'fileset' ? 'library' : 'folder',items:entry.children.map(render)});
      const f=entry.file;
      const origins=(entry.origins || [f]).map(source=>`${source.fileset}（${source.enabled?'启用':'禁用'}）`);
      const item=this.node(entry.label,{description:!f.exists?'缺失':!f.enabled?'已禁用':f.generated?'IP 声明':undefined,
        tooltip:`${f.path || f.rawPath}\n文件集: ${[...new Set(origins)].join('、')}`,
        icon:!f.exists?'warning':!f.enabled?'circle-slash':'file-code'});
      if(f.path) item.resourceUri=vscode.Uri.file(f.path);
      if(f.exists && f.path) item.command={command:'vscode.open',title:'打开文件',arguments:[vscode.Uri.file(f.path)]};
      return item;
    };
    root.items=buildProjectTree(this.project).map(render);
    return [root];
  }
  async hierChildren(node) {
    if(!this.project) return [];
    this.flushDirtyDocuments();
    const cacheMode = `${this.revision}:${this.sourceRevision}:${this.backend.running}`;
    if(this.hierCacheMode !== cacheMode) { this.hierCacheMode = cacheMode; this.hierRoots = undefined; }
    if(!node && this.hierRoots) return this.hierRoots;
    if(node && node._childrenMode === cacheMode && node._children) return node._children;
    const revision=this.revision;
    const mods = this.index.modules();
    const hasVhdl = this.hasVhdlProject();
    const isCalled = mod => mods.some(caller => caller.instances.some(inst =>
      [inst, ...(inst.variants || [])].some(i=>sameModName(mod.name,i.type,isVhdlMod(mod) || isVhdlMod(caller)))
    ));
    const top = this.top || this.project.top;
    const vhdlRootOnly = hasVhdl && !node && (top
      ? (mods.some(m=>isVhdlMod(m) && sameModName(m.name,top,true)) && !mods.some(m=>!isVhdlMod(m) && m.name===top))
      : (mods.some(m=>isVhdlMod(m) && !isCalled(m)) && !mods.some(m=>!isVhdlMod(m) && !isCalled(m))));
    if(this.backend.running && !node?.module && !vhdlRootOnly) {
      try {
        const raw = await this.backend.hierarchy(node?.hierPath || '');
        if(!this.isCurrent(revision))return [];
        const scopeItems = (raw || []).filter(x=>['Instance','Scope','ScopeArray','GenerateBlock','GenerateBlockArray','InstanceArray'].includes(x.kind));
        const selfVhdl = hasVhdl && node?.declName && !scopeItems.length && !mods.some(m=>!isVhdlMod(m) && m.name===node.declName)
          ? mods.find(m=>isVhdlMod(m) && sameModName(m.name,node.declName,true))
          : undefined;
        if(selfVhdl) {
          node.module = selfVhdl;
          node.ancestors ||= [`${selfVhdl.path}:${selfVhdl.start}`];
          node.lineage ||= node.hierPath || `${selfVhdl.path}:${selfVhdl.start}`;
        } else if(raw?.length || node) {
          const seen = new Set();
          const moduleCandidates = node?.declName ? mods.filter(m=>!isVhdlMod(m) && m.name===node.declName) : [];
          const declarationFile = node?.declLoc?.uri ? key(vscode.Uri.parse(node.declLoc.uri).fsPath) : undefined;
          const declarationText = declarationFile ? this.texts.get(declarationFile) : undefined;
          const declarationStart = declarationText !== undefined ? this.offset(declarationText,node.declLoc.range.start) : undefined;
          const parentVMod = node?.sourceModule || (declarationStart !== undefined
            ? moduleCandidates.find(m=>key(m.path)===declarationFile && m.bodyStart===declarationStart)
            : moduleCandidates.length===1 ? moduleCandidates[0] : undefined);
          const scopeLoc = node?.instLoc;
          const scopeText = parentVMod && scopeLoc?.uri && key(vscode.Uri.parse(scopeLoc.uri).fsPath) === key(parentVMod.path)
            ? this.texts.get(key(parentVMod.path)) : undefined;
          const blockStart = scopeText !== undefined && node.kind === 'Scope' ? this.offset(scopeText,scopeLoc.range.start) : undefined;
          const items = scopeItems.map((x,idx)=>{
            const seg = x.instName || x.declName || x.kind;
            const hierPath = node?.hierPath ? `${node.hierPath}${seg.startsWith('[') ? '' : '.'}${seg}` : seg;
            let id = `slang:${hierPath}`;
            if(seen.has(id)) id = `${id}#${idx}`;
            seen.add(id);
            if(hasVhdl && x.kind === 'Instance' && !mods.some(m=>!isVhdlMod(m) && m.name===x.declName)) {
              const vhdlMod = mods.find(m=>isVhdlMod(m) && sameModName(m.name,x.declName,true));
              if(vhdlMod) {
                const matchedInst = parentVMod?.instances.find(i=>i.enclosingBlockStart===blockStart && i.name===x.instName && sameModName(i.type,x.declName,true));
                return this.node(seg,{id,parent:node,_cacheMode:cacheMode,kind:x.kind,module:vhdlMod,ancestors:[`${vhdlMod.path}:${vhdlMod.start}`],lineage:hierPath,children:vhdlMod.instances.length > 0,description:x.declName || vhdlMod.name,icon:'symbol-module',hierPath,instName:x.instName,instType:x.declName,declName:vhdlMod.name,instLoc:x.instLoc,declLoc:x.declLoc,...(matchedInst ? {instStart:matchedInst.start,parentModulePath:parentVMod.path} : {}),command:{command:'fpgaWorkbench.openLocation',title:'打开模块',arguments:[vhdlMod,id]}});
              }
            }
            const hasVhdlChild = hasVhdl && x.kind === 'Instance' && mods.find(m=>!isVhdlMod(m) && m.name===x.declName)?.instances.some(inst=>
              !mods.some(m=>!isVhdlMod(m) && m.name===inst.type) && mods.some(m=>isVhdlMod(m) && sameModName(m.name,inst.type,true))
            );
            return this.node(seg,{id,parent:node,_cacheMode:cacheMode,kind:x.kind,sourceModule:x.kind==='Instance' ? undefined : parentVMod,children:x.hasChildren !== false || Boolean(hasVhdlChild) || x.kind==='Scope',description:x.declName || x.kind,icon:x.kind==='Instance'?'symbol-module':'symbol-namespace',hierPath,instName:x.instName,declName:x.declName,instLoc:x.instLoc,declLoc:x.declLoc,command:{command:'fpgaWorkbench.openHierarchy',title:'打开模块',arguments:[hierPath,id]}});
          });
          if(hasVhdl && node?.hierPath && parentVMod && (node.kind === 'Instance' || blockStart !== undefined)) {
            for(const inst of this.index.instancesInVerilogBlock(parentVMod.path,parentVMod.start,blockStart)) {
              if(items.some(it=>it.instName===inst.name) || mods.some(m=>!isVhdlMod(m) && m.name===inst.type)) continue;
              const vhdlMod = mods.find(m=>isVhdlMod(m) && sameModName(m.name,inst.type,true));
              if(!vhdlMod) continue;
              const hierPath = `${node.hierPath}.${inst.name}`;
              let id = `slang:${hierPath}`;
              if(seen.has(id)) id = `${id}#vhdl${inst.start}`;
              seen.add(id);
              items.push(this.node(inst.name,{id,parent:node,_cacheMode:cacheMode,kind:'Instance',module:vhdlMod,ancestors:[`${vhdlMod.path}:${vhdlMod.start}`],lineage:hierPath,children:vhdlMod.instances.length > 0,description:vhdlMod.name,icon:'symbol-module',hierPath,instName:inst.name,instType:inst.type,instStart:inst.start,parentModulePath:parentVMod.path,declName:vhdlMod.name,command:{command:'fpgaWorkbench.openLocation',title:'打开模块',arguments:[vhdlMod,id]}}));
            }
          }
          // Supplement only the immediate, confirmed source block. Never promote
          // instances from an unelaborated conditional branch into this scope.
          if(node?.hierPath && parentVMod && (node.kind === 'Instance' || blockStart !== undefined)) {
            for(const inst of this.index.instancesInVerilogBlock(parentVMod.path,parentVMod.start,blockStart)) {
              if(items.some(it=>it.instName===inst.name)) continue;
              const hierPath = `${node.hierPath}.${inst.name}`;
              const id = `slang:${hierPath}`;
              const loc = {path:parentVMod.path,start:inst.start,end:inst.end};
              const line = this.position(this.texts.get(key(parentVMod.path)) || '',inst.start).line + 1;
              items.push(this.node(inst.name,{id,parent:node,_cacheMode:cacheMode,kind:'UnresolvedInstance',
                hierPath,instName:inst.name,instType:inst.type,declName:inst.type,instStart:inst.start,parentModulePath:parentVMod.path,
                description:`${inst.type} · 未解析`,icon:'warning',
                tooltip:`模块：${inst.type}\n实例：${inst.name}\n位置：${parentVMod.path}:${line}\n语义解析未返回此实例。模块定义可能缺失或解析失败。\n点击定位实例化源码。`,
                command:{command:'fpgaWorkbench.openLocation',title:'打开实例',arguments:[loc,id]}}));
            }
          }
          if(node) { node._childrenMode = cacheMode; node._children = items; }
          else this.hierRoots = items;
          return items;
        }
      } catch(e) {if(!this.isCurrent(revision))return [];this.output.appendLine(`层级暂不可用: ${e.message}`);}
    }
    if(!node) {
      const roots=mods.filter(m=>sameModName(m.name,top,isVhdlMod(m)));
      const items = (roots.length?roots:mods.filter(m=>!isCalled(m))).map(m=>this.moduleNode(m,[],m.name,undefined,`${m.path}:${m.start}`,cacheMode));
      this.hierRoots = items;
      return items;
    }
    if(!node.module) return [];
    const instances = node.scopedInstances || node.module.instances.filter(inst =>
      !node.architecture || !inst.parentArchitecture || inst.parentArchitecture === node.architecture);
    const groups = new Map();
    const depth = node.scopeDepth || 0;
    const items = instances.flatMap(source=> {
      const variant = node.configuration && source.variants?.find(v => v.parentConfiguration === node.configuration);
      const inst = variant ? { ...source, ...variant } : source;
      const instParentPath = inst.path || node.module.path;
      const scope = inst.hierarchyScopes?.[depth];
      if(scope) {
        const lineage = `${node.lineage}->scope:${instParentPath}:${scope.start}`;
        const group = groups.get(lineage);
        if(group) { group.scopedInstances.push(inst); return []; }
        const id = `builtin:${lineage}`;
        const child = this.node(scope.name,{id,parent:node,lineage,_cacheMode:cacheMode,children:true,
          module:node.module,ancestors:node.ancestors,scopeDepth:depth+1,scopedInstances:[inst],description:scope.kind,
          icon:'symbol-namespace',command:{command:'fpgaWorkbench.openLocation',title:'打开作用域',
            arguments:[{path:instParentPath,start:scope.start,end:scope.start+scope.name.length},id]}});
        groups.set(lineage,child);
        return [child];
      }
      const targets=mods.filter(m=>sameModName(m.name,inst.type,isVhdlMod(m) || isVhdlMod(node.module)));
      if(!targets.length) {
        const lineage = `${node.lineage}->inst:${instParentPath}:${inst.start}:${inst.name}`;
        const id = `builtin:${lineage}`;
        return [this.node(inst.name,{id,parent:node,lineage,_cacheMode:cacheMode,instName:inst.name,instType:inst.type,instStart:inst.start,parentModulePath:instParentPath,description:`${inst.type} · 外部/IP 未解析`,icon:'question',command:{command:'fpgaWorkbench.openLocation',title:'打开实例',arguments:[{path:instParentPath,start:inst.start,end:inst.end},id]}})];
      }
      return targets.map(m=>this.moduleNode(m,node.ancestors,`${inst.name} : ${m.name}`,node,`${node.lineage}->inst:${instParentPath}:${inst.start}->${m.path}:${m.start}`,cacheMode,{instName:inst.name,instType:inst.type,instStart:inst.start,parentModulePath:instParentPath,architecture:inst.architecture,configuration:inst.configuration}));
    });
    node._childrenMode = cacheMode; node._children = items;
    return items;
  }
  moduleNode(m,ancestors,label,parent,lineage,cacheMode,extra={}) {
    const id=`${m.path}:${m.start}`;const cyclic=ancestors.includes(id);
    const nodeId=`builtin:${lineage}`;
    return this.node(label,{...extra,id:nodeId,parent,lineage,_cacheMode:cacheMode,module:m,ancestors:[...ancestors,id],children:!cyclic && m.instances.some(inst=>!extra.architecture || !inst.parentArchitecture || extra.architecture===inst.parentArchitecture),description:cyclic?'递归引用':path.basename(m.path),icon:'symbol-module',command:{command:'fpgaWorkbench.openLocation',title:'打开模块',arguments:[m,nodeId]}});
  }
  scheduleHierarchySync(editor=vscode.window.activeTextEditor) {
    clearTimeout(this.selectionTimer);
    this.selectionTimer = undefined;
    if(this.disposed || !this.project || !editor || this.hierView?.visible === false || !this.hierView?.reveal) return;
    const doc = editor.document;
    if(!doc || doc.uri.scheme !== 'file' || !this.members.has(key(doc.uri.fsPath))) return;
    const revision = this.revision;
    this.selectionTimer = setTimeout(()=>{this.selectionTimer=undefined;if(this.isCurrent(revision))void this.syncHierarchySelection(editor);},80);
  }
  async walkHierPath(hierPath, revision) {
    if(!hierPath) return undefined;
    let nodes = await this.hierChildren(undefined);
    let current, guard = 0;
    while(nodes?.length && guard++ < 32) {
      if(!this.isCurrent(revision)) return undefined;
      const next = nodes.find(n=>n.hierPath && (hierPath === n.hierPath || hierPath.startsWith(`${n.hierPath}.`) || hierPath.startsWith(`${n.hierPath}[`)));
      if(!next) return undefined;
      current = next;
      if(next.hierPath === hierPath) return current;
      nodes = await this.hierChildren(next);
    }
    return current?.hierPath === hierPath ? current : undefined;
  }
  async findHierarchyNode(target, revision, editorText) {
    const roots = await this.hierChildren(undefined);
    if(!roots?.length || !this.isCurrent(revision)) return undefined;
    const sourcePath = target.instancePath || target.parentPath;
    const sameInstance = n => Boolean(n?.parentModulePath && sourcePath && key(n.parentModulePath) === key(sourcePath) && n.instStart === target.start);
    const matchesArch = n => !target.architecture || !n.architecture || n.architecture === target.architecture;
    if(isVhdl(sourcePath || target.path)) {
      // Slang may know other instances of the same Verilog leaf. Only the VHDL
      // source file and position identify this occurrence in a split architecture.
      const match = n => target.kind === 'instance' ? sameInstance(n)
        : n?.module && !n.scopedInstances && key(n.module.path) === key(target.path) &&
          n.module.start === target.start && matchesArch(n);
      if(this.selectedHierNode?._cacheMode === this.hierCacheMode && match(this.selectedHierNode)) return this.selectedHierNode;
      const queue = [...roots], visited = new Set();
      for(let i=0;i<queue.length;i++) {
        const node = queue[i];
        if(match(node)) return node;
        if(node.collapsibleState === vscode.TreeItemCollapsibleState.None) continue;
        const id = node.module && !node.scopedInstances
          ? JSON.stringify([node.module.path,node.module.start,node.architecture,node.configuration]) : node.id;
        if(visited.has(id)) continue;
        visited.add(id);
        queue.push(...await this.hierChildren(node));
        if(!this.isCurrent(revision)) return;
      }
      return;
    }
    const stripIdx = s => (s || '').replace(/\[.*$/,'');
    const mods = this.index.modules();
    const vhdlTarget = isVhdl(target.path || target.parentPath || '')
      || mods.some(m=>isVhdlMod(m) && (sameModName(m.name,target.moduleName,true) || (target.parentModule && sameModName(m.name,target.parentModule,true))));
    if(roots[0].hierPath !== undefined) {
      if(target.kind === 'instance') {
        if(this.selectedHierNode?._cacheMode === this.hierCacheMode && sameInstance(this.selectedHierNode)) {
          return this.selectedHierNode;
        }
        const paths = (await this.backend.instancePaths?.(target.moduleName)) || [];
        if(!this.isCurrent(revision)) return undefined;
        let candidates = paths.filter(p=>sameModName(stripIdx(p.split('.').at(-1)),target.instName,vhdlTarget));
        if(candidates.length > 1) {
          const parentPaths = (await this.backend.instancePaths?.(target.parentModule)) || [];
          const scoped = candidates.filter(p=>parentPaths.some(pp=>p.startsWith(`${pp}.`) || p.startsWith(`${pp}[`)));
          if(scoped.length) candidates = scoped;
        }
        const expectedLine = editorText !== undefined ? this.position(editorText,target.start).line : -1;
        let fallbackNode;
        for(const p of candidates) {
          const node = await this.walkHierPath(p,revision);
          if(!node) continue;
          fallbackNode ||= node;
          if(node.instLoc?.range?.start?.line === expectedLine) return node;
        }
        if(fallbackNode) return fallbackNode;
        const parentPaths = (await this.backend.instancePaths?.(target.parentModule)) || [];
        for(const pp of parentPaths) {
          const parentNode = await this.walkHierPath(pp,revision);
          if(!parentNode) continue;
          const children = await this.hierChildren(parentNode);
          const found = children.find(sameInstance)
            || children.find(c=>c.instStart === undefined && sameModName(stripIdx(c.instName),target.instName,vhdlTarget || isVhdlMod(c.module)));
          if(found) return found;
        }
        const queue = [...roots];
        let visited = 0;
        while(queue.length && visited++ < 300) {
          const node = queue.shift();
          if(node.module && target.parentPath && key(node.module.path) === key(target.parentPath) && (target.parentStart === undefined || node.module.start === target.parentStart)) {
            const children = await this.hierChildren(node);
            if(!this.isCurrent(revision)) return undefined;
            const found = children.find(sameInstance)
              || children.find(c=>c.instStart === undefined && sameModName(stripIdx(c.instName),target.instName,vhdlTarget || isVhdlMod(node.module) || isVhdlMod(c.module)));
            if(found) return found;
          }
          const parentDecl = node.parent?.declName || node.parent?.module?.name;
          const vhdlCmp = vhdlTarget || isVhdlMod(node.module) || isVhdlMod(node.parent?.module);
          if(sameInstance(node)) return node;
          if(node.instStart === undefined && sameModName(stripIdx(node.instName),target.instName,vhdlCmp) && (!parentDecl || sameModName(parentDecl,target.parentModule,vhdlCmp))) return node;
          if(node.collapsibleState !== vscode.TreeItemCollapsibleState.None) queue.push(...(await this.hierChildren(node)));
          if(!this.isCurrent(revision)) return undefined;
        }
        return undefined;
      }
      if(this.selectedHierNode?._cacheMode === this.hierCacheMode && matchesArch(this.selectedHierNode)) {
        if(this.selectedHierNode.module && target.path && key(this.selectedHierNode.module.path) === key(target.path) && this.selectedHierNode.module.start === target.start) return this.selectedHierNode;
        if(sameModName(this.selectedHierNode.declName || this.selectedHierNode.module?.name,target.moduleName,vhdlTarget || isVhdlMod(this.selectedHierNode.module))) return this.selectedHierNode;
      }
      const rootMatch = roots.find(r=>sameModName(r.declName,target.moduleName,vhdlTarget) || sameModName(r.instName,target.moduleName,vhdlTarget));
      if(rootMatch) return rootMatch;
      const paths = (await this.backend.instancePaths?.(target.moduleName)) || [];
      if(paths.length) {
        const walked = await this.walkHierPath(paths[0],revision);
        if(walked) return walked;
      }
      const queue = [...roots];
      let visited = 0, nameFallback;
      while(queue.length && visited++ < 300) {
        const node = queue.shift();
        if(matchesArch(node) && node.module && target.path && key(node.module.path) === key(target.path) && node.module.start === target.start) return node;
        if(sameModName(node.declName || node.module?.name,target.moduleName,vhdlTarget || isVhdlMod(node.module))) {
          if(!node.module || !target.path) return node;
          nameFallback ||= node;
        }
        if(node.collapsibleState !== vscode.TreeItemCollapsibleState.None) queue.push(...(await this.hierChildren(node)));
        if(!this.isCurrent(revision)) return undefined;
      }
      return nameFallback;
    }
    if(target.kind === 'instance') {
      if(this.selectedHierNode?._cacheMode === this.hierCacheMode && sameInstance(this.selectedHierNode)) {
        return this.selectedHierNode;
      }
      const queue = [...roots];
      let visited = 0, nameFallback;
      while(queue.length && visited++ < 300) {
        const node = queue.shift();
        const exactParent = node.module && key(node.module.path) === key(target.parentPath) && node.module.start === target.parentStart;
        const vhdlParent = !exactParent && node.module && isVhdlMod(node.module) && target.parentModule && sameModName(node.module.name,target.parentModule,true);
        if(exactParent || vhdlParent) {
          const children = await this.hierChildren(node);
          const vhdlCmp = vhdlTarget || isVhdlMod(node.module);
          const found = children.find(sameInstance) || children.find(c=>c.instStart === undefined && sameModName(c.instName,target.instName,vhdlCmp));
          if(found) {
            if(exactParent) return found;
            nameFallback ||= found;
          }
        }
        if(node.collapsibleState !== vscode.TreeItemCollapsibleState.None) queue.push(...(await this.hierChildren(node)));
      }
      return nameFallback;
    }
    if(this.selectedHierNode?._cacheMode === this.hierCacheMode && this.selectedHierNode.module && matchesArch(this.selectedHierNode)) {
      if(key(this.selectedHierNode.module.path) === key(target.path) && this.selectedHierNode.module.start === target.start) return this.selectedHierNode;
      if(isVhdlMod(this.selectedHierNode.module) && sameModName(this.selectedHierNode.module.name,target.moduleName,true)) return this.selectedHierNode;
    }
    const queue = [...roots];
    let visited = 0, nameFallback;
    while(queue.length && visited++ < 300) {
      const node = queue.shift();
      if(matchesArch(node) && node.module && key(node.module.path) === key(target.path) && node.module.start === target.start) return node;
      if(!nameFallback && node.module && sameModName(node.module.name,target.moduleName,vhdlTarget || isVhdlMod(node.module))) nameFallback = node;
      if(node.collapsibleState !== vscode.TreeItemCollapsibleState.None) queue.push(...(await this.hierChildren(node)));
    }
    return nameFallback;
  }
  async syncHierarchySelection(editor=vscode.window.activeTextEditor) {
    if(this.disposed || !this.project || !editor || this.hierView?.visible === false || !this.hierView?.reveal) return undefined;
    const doc = editor.document;
    if(!doc || doc.uri.scheme !== 'file' || !this.members.has(key(doc.uri.fsPath))) return undefined;
    const revision = this.revision;
    this.flushDirtyDocuments(doc);
    const text = this.texts.get(key(doc.uri.fsPath)) ?? doc.getText();
    const sel = editor.selection;
    const activePos = sel?.active || sel?.start || new vscode.Position(0,0);
    const anchorPos = sel?.anchor || sel?.end || activePos;
    const target = this.index.hierarchyTarget(doc.uri.fsPath,this.offset(text,activePos),this.offset(text,anchorPos));
    if(!target) return undefined;
    const matched = await this.findHierarchyNode(target,revision,text);
    if(!matched || !this.isCurrent(revision) || this.hierView?.visible === false) return undefined;
    this.selectedHierNode = matched;
    const alreadySelected = Array.isArray(this.hierView.selection)
      ? (this.hierView.selection.length === 1 && this.hierView.selection[0]?.id === matched.id)
      : this.lastRevealedId === matched.id;
    if(!alreadySelected) {
      this.lastRevealedId = matched.id;
      try { await this.hierView.reveal(matched,{select:true,focus:false,expand:!matched.parent ? 1 : false}); }
      catch { /* Superseded tree item during rapid navigation. */ }
    }
    return matched;
  }
  setText(fileKey, text) {
    const prev = this.texts.get(fileKey);
    if (prev !== undefined && prev !== text) this.lineStartsCache.delete(prev);
    this.texts.set(fileKey, text);
  }
  deleteText(fileKey) {
    const prev = this.texts.get(fileKey);
    if (prev !== undefined) this.lineStartsCache.delete(prev);
    this.texts.delete(fileKey);
  }
  lineStarts(text) {
    let starts = this.lineStartsCache.get(text);
    if (starts) {
      this.lineStartsCache.delete(text);
      this.lineStartsCache.set(text, starts);
      return starts;
    }
    starts = [0];
    for (let idx = text.indexOf('\n'); idx >= 0; idx = text.indexOf('\n', idx + 1)) starts.push(idx + 1);
    const cap = Math.max(256, this.texts.size + 64);
    while (this.lineStartsCache.size >= cap) this.lineStartsCache.delete(this.lineStartsCache.keys().next().value);
    this.lineStartsCache.set(text, starts);
    return starts;
  }
  position(text,offset) {
    const starts = this.lineStarts(text);
    const clamped = Math.max(0, Math.min(text.length, offset));
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi + 1) / 2);
      if (starts[mid] <= clamped) lo = mid;
      else hi = mid - 1;
    }
    return new vscode.Position(lo, clamped - starts[lo]);
  }
  offset(text,position) {
    if (position.line <= 0) return Math.min(text.length, Math.max(0, position.character));
    const starts = this.lineStarts(text);
    if (position.line >= starts.length) return text.length;
    return Math.min(text.length, starts[position.line] + position.character);
  }
  updateEditorContext() {
    const doc=vscode.window.activeTextEditor?.document;
    return vscode.commands.executeCommand('setContext','fpgaWorkbench.editorInProject',!!doc && doc.uri.scheme==='file' && this.members.has(key(doc.uri.fsPath)));
  }
  location(loc) {
    const text=this.texts.get(key(loc.path)) || '';
    return new vscode.Location(vscode.Uri.file(loc.path),new vscode.Range(this.position(text,loc.start),this.position(text,loc.end)));
  }
  uniqueLocations(items) {
    return [...new Map(items.map(item=> {
      const uri=item.targetUri || item.uri,range=item.targetSelectionRange || item.range || item.targetRange;
      return [JSON.stringify([key(uri.fsPath),range.start.line,range.start.character,range.end.line,range.end.character]),item];
    })).values()];
  }
  previewLocations(items) {
    if(this.disposed)return [];
    // Native Peek derives both its row text and highlight from the same range.
    // Expand only confirmed candidates at the presentation boundary; semantic
    // queries, module boundaries and signal identities keep their token ranges.
    return this.uniqueLocations((items || []).map(item=> {
      const uri=item.targetUri || item.uri,range=item.targetSelectionRange || item.range || item.targetRange;
      if(uri?.scheme!=='file' || !range || !this.members.has(key(uri.fsPath)))return item;
      const text=this.texts.get(key(uri.fsPath));if(text===undefined)return item;
      const connection=this.index.instancePreview(uri.fsPath,this.offset(text,range.start),this.offset(text,range.end))
        || this.index.connectionPreview(uri.fsPath,this.offset(text,range.start),this.offset(text,range.end));
      if(!connection)return item;
      const expanded=new vscode.Range(this.position(text,connection.start),this.position(text,connection.end));
      return item.targetUri ? {...item,targetRange:expanded,targetSelectionRange:expanded} : new vscode.Location(uri,expanded);
    }));
  }
  async definitions(doc,pos,token,options={}) {
    if(options.localOnly)return this.definitionTargets(doc,pos,token,options);
    if(doc.uri.scheme!=='file' || !this.members.has(key(doc.uri.fsPath)) || token?.isCancellationRequested)return [];
    const revision=this.revision,text=doc.getText();
    this.flushDirtyDocuments(doc);
    const sources=this.sourceRevision;
    const semantic=this.backend.running && !isVhdl(doc.uri.fsPath);
    const hasVhdl=this.hasVhdlProject();
    const current=()=>this.isCurrent(revision) && this.sourceRevision===sources && !token?.isCancellationRequested && doc.getText()===text;
    const locals=await this.definitionTargets(doc,pos,token);
    if(!current())return [];
    const query=this.index.localSignal(doc.uri.fsPath,doc.offsetAt(pos));
    if(!query) {
      if(this.config().get('navigation.candidateList','native')==='summary' && locals?.length===1) {
        const parsed=this.index.definitions(doc.uri.fsPath,doc.offsetAt(pos));
        const item=locals[0],uri=item.targetUri || item.uri,range=item.targetSelectionRange || item.range || item.targetRange;
        const source=uri && this.candidateText(uri);
        if(parsed.length===1 && parsed[0].kind==='parameter' && source!==undefined && range &&
          key(uri.fsPath)===key(parsed[0].path) && this.offset(source,range.start)===parsed[0].start) {
          const refs=await this.references(doc,pos,true,token);
          if(semantic && !isVhdl(uri.fsPath) && current()) {
            const owner=this.index.modules().find(mod=>key(mod.path)===key(parsed[0].path) && parsed[0].start>=mod.bodyStart && parsed[0].end<=mod.bodyEnd);
            if(owner) {
              try {
                const declarationDoc={uri,getText:()=>source};
                const parents=await this.backend.parentConnections(declarationDoc,this.position(source,parsed[0].start),{declaration:parsed[0],module:owner},token);
                refs.push(...(parents || []));
              } catch(e) {if(current())this.output.appendLine(`参数连接：${e.message}`);}
            }
          }
          return current() ? this.uniqueLocations([...locals,...refs]) : [];
        }
      }
      return this.previewLocations(locals);
    }
    const matching=items=>this.uniqueLocations((items || []).filter(item=> {
      const uri=item.targetUri || item.uri,range=item.targetSelectionRange || item.range || item.targetRange;
      if(uri?.scheme!=='file' || !range || key(uri.fsPath)!==key(query.declaration.path))return false;
      const itemText=key(uri.fsPath)===key(doc.uri.fsPath) ? text : (this.texts.get(key(uri.fsPath)) ?? text);
      return this.offset(itemText,range.start)===query.declaration.start && this.offset(itemText,range.end)===query.declaration.end;
    }));
    const signalLocals=matching(locals);
    if(signalLocals.length!==1)return locals;
    const parents=this.index.parentConnections(query.declaration.path,query.declaration.start,{target:'port',includeVhdlGenerate:true});
    const results=[...signalLocals];
    if(semantic && hasVhdl && parents) {
      results.push(...parents.connections.filter(item=>isVhdl(item.path)).map(item=>this.location(item)));
    }
    if(semantic) {
      try {
        // Declaration lookup is intentionally local even for inactive source.
        // Extra signal uses must still be confirmed by the semantic service.
        const atDeclaration=this.index.parentConnections(doc.uri.fsPath,doc.offsetAt(pos));
        if(atDeclaration?.declaration.kind==='port') {
          const confirmed=await this.backend.definitions(doc,pos,token);
          if(!current())return [];
          if(matching(confirmed).length!==1)return this.uniqueLocations(results);
        }
        const references=await this.backend.references(doc,pos,false,token);
        if(!current())return [];
        for(const item of references || []) {
          const uri=item.targetUri || item.uri,range=item.targetSelectionRange || item.range || item.targetRange;
          if(uri?.scheme!=='file' || !range || key(uri.fsPath)!==key(query.module.path))continue;
          const start=this.offset(text,range.start),end=this.offset(text,range.end);
          if(start>=query.module.bodyStart && end<=query.module.bodyEnd)results.push(item);
        }
        if(parents?.declaration.kind==='port') {
          const connections=await this.backend.parentConnections(doc,this.position(text,query.declaration.start),parents,token,{target:'port'});
          if(!current())return [];
          results.push(...(connections || []));
        }
      } catch(e) {if(current())this.output.appendLine(`信号导航：${e.message}`);}
    } else if(query.certain || isVhdl(doc.uri.fsPath)) {
      results.push(...query.references.map(item=>this.location(item)));
      if(parents?.declaration.kind==='port')results.push(...parents.connections.map(item=>this.location(item)));
    }
    return current() ? this.uniqueLocations(results) : [];
  }
  async definitionTargets(doc,pos,token,options={}) {
    if(!this.members.has(key(doc.uri.fsPath)) || token?.isCancellationRequested) return [];
    const revision=this.revision;
    const text=doc.getText();
    this.flushDirtyDocuments(doc);
    const sources=this.sourceRevision;
    const current=()=>this.isCurrent(revision) && this.sourceRevision===sources && !token?.isCancellationRequested && doc.getText()===text;
    const parents=this.index.parentConnections(doc.uri.fsPath,doc.offsetAt(pos),{includeVhdlGenerate:true});
    // A port declaration is also a useful local preview target. Do not replace
    // it with its callers; parent-side connections belong to the peek list.
    if(parents && (parents.declaration.kind==='port' || options.localOnly))return [this.location(parents.declaration)];
    if(this.backend.running && !isVhdl(doc.uri.fsPath)) {
      const hasVhdl=this.hasVhdlProject();
      try {
        if(parents) {
          const results=await this.backend.parentConnections(doc,pos,parents,token);
          if(!current())return [];
          const vhdlParents=hasVhdl ? (parents.connections || []).filter(c=>isVhdl(c.path)).map(l=>this.location(l)) : [];
          const merged=this.uniqueLocations([...(results || []),...vhdlParents]);
          if(merged.length)return merged;
        }
        const results=await this.backend.definitions(doc,pos,token);
        if(!current())return [];
        if(results?.length)return results;
        if(hasVhdl) {
          const vhdlDefs=this.index.definitions(doc.uri.fsPath,doc.offsetAt(pos)).filter(l=>isVhdl(l.path)).map(l=>this.location(l));
          if(vhdlDefs.length)return vhdlDefs;
        }
        return [];
      }
      catch(e) {if(this.isCurrent(revision))this.output.appendLine(`定义查询：${e.message}`);return [];}
    }
    if(parents?.connections.length)return parents.connections.map(l=>this.location(l));
    return this.index.definitions(doc.uri.fsPath,doc.offsetAt(pos)).map(l=>this.location(l));
  }
  async peekDefinitions(doc,pos,token) {
    if(doc.uri.scheme!=='file' || !this.members.has(key(doc.uri.fsPath)) || token?.isCancellationRequested)return [];
    const revision=this.revision,text=doc.getText();
    this.flushDirtyDocuments(doc);
    const sources=this.sourceRevision;
    const hasVhdl=this.hasVhdlProject();
    const current=()=>this.isCurrent(revision) && this.sourceRevision===sources && !token?.isCancellationRequested && doc.getText()===text;
    const locals=await this.definitionTargets(doc,pos,token,{localOnly:true});
    if(!current())return [];
    const results=[...locals],seen=new Set();
    for(const local of locals) {
      const uri=local.targetUri || local.uri,range=local.targetSelectionRange || local.range || local.targetRange;
      if(uri?.scheme!=='file' || !range || !this.members.has(key(uri.fsPath)))continue;
      const source=this.texts.get(key(uri.fsPath));if(source===undefined)continue;
      const query=this.index.parentConnections(uri.fsPath,this.offset(source,range.start));
      if(!query || query.declaration.kind!=='port')continue;
      const identity=`${key(uri.fsPath)}:${query.declaration.start}`;
      if(seen.has(identity))continue;seen.add(identity);
      if(this.backend.running && !isVhdl(uri.fsPath)) {
        try {
          const opened=vscode.workspace.textDocuments.find(item=>item.uri.scheme==='file' && key(item.uri.fsPath)===key(uri.fsPath));
          const document=opened || {uri,getText:()=>source};
          const parents=await this.backend.parentConnections(document,this.position(source,query.declaration.start),query,token,{target:'expression'});
          if(!current())return [];
          if(this.texts.get(key(uri.fsPath))!==source)return [];
          results.push(...(parents || []));
          if(hasVhdl) {
            const vhdlParents=this.index.parentConnections(uri.fsPath,query.declaration.start,{target:'expression',includeVhdlGenerate:true});
            results.push(...(vhdlParents?.connections || []).filter(item=>isVhdl(item.path)).map(item=>this.location(item)));
          }
        } catch(e) {if(current())this.output.appendLine(`连接速览：${e.message}`);}
      } else {
        const parents=this.index.parentConnections(uri.fsPath,query.declaration.start,{target:'expression',includeVhdlGenerate:true});
        results.push(...(parents?.connections || []).map(item=>this.location(item)));
      }
    }
    if(!current())return [];
    return this.uniqueLocations(results);
  }
  async references(doc,pos,includeDeclaration,token) {
    if(!this.members.has(key(doc.uri.fsPath))) return [];
    const revision=this.revision;
    this.flushDirtyDocuments(doc);
    if(this.backend.running && !isVhdl(doc.uri.fsPath)) {
      try {
        const results=await this.backend.references(doc,pos,includeDeclaration,token);
        if(!this.isCurrent(revision)) return [];
        const items=results || [];
        if(this.hasVhdlProject()) {
          const offset=doc.offsetAt(pos);
          const vhdlTarget=this.index.definitions(doc.uri.fsPath,offset).some(l=>isVhdl(l.path));
          const vhdlRefs=this.index.references(doc.uri.fsPath,offset,includeDeclaration)
            .filter(l=>vhdlTarget || isVhdl(l.path)).map(l=>this.location(l));
          return vhdlRefs.length ? this.uniqueLocations([...items,...vhdlRefs]) : items;
        }
        return items;
      }
      catch(e) {if(this.isCurrent(revision))this.output.appendLine(`引用查询：${e.message}`);return [];}
    }
    return this.index.references(doc.uri.fsPath,doc.offsetAt(pos),includeDeclaration).map(l=>this.location(l));
  }
  topModules() {
    const mods = this.index.modules({declarationsOnly:true});
    const configured = this.top || this.project?.top;
    if(configured) {
      const matched = mods.filter(m => sameModName(m.name, configured, isVhdlMod(m)));
      if(matched.length) return matched;
    }
    const allMods = this.index.modules();
    const isCalled = mod => allMods.some(caller => caller.instances.some(inst =>
      [inst, ...(inst.variants || [])].some(i => sameModName(mod.name, i.type, isVhdlMod(mod) || isVhdlMod(caller)))
    ));
    return mods.filter(m => !isCalled(m));
  }
  resolveTopPort(portName) {
    if(!portName) return [];
    const lower = String(portName).toLowerCase();
    const matches = [];
    for(const mod of this.topModules()) {
      const ports = (mod.symbols || []).filter(s => s.scopeId === 0 && s.kind === 'port');
      if(isVhdlMod(mod)) {
        for(const symbol of ports) {
          if(String(symbol.name || '').toLowerCase() === lower) matches.push({module:mod,symbol});
        }
      } else {
        const exact = ports.filter(s => s.name === portName);
        const selected = exact.length ? exact : ports.filter(s => String(s.name || '').toLowerCase() === lower);
        for(const symbol of selected) matches.push({module:mod,symbol});
      }
    }
    return matches;
  }
  formatCommandLink(loc, label) {
    if(!loc?.path) return label;
    const target = {path:loc.path,start:loc.start ?? 0,end:loc.end ?? loc.start ?? 0};
    return `[${label}](command:fpgaWorkbench.openLocation?${encodeURIComponent(JSON.stringify([target]))})`;
  }
  formatLocationLink(loc) {
    if(!loc?.path) return '';
    const text = this.texts.get(key(loc.path));
    const line = text !== undefined && loc.start !== undefined ? this.position(text,loc.start).line + 1 : undefined;
    const base = path.basename(loc.path);
    return this.formatCommandLink(loc, line !== undefined ? `${base}:${line}` : base);
  }
  toHover(res, sourceText) {
    if(!res?.markdown || typeof vscode.Hover !== 'function') return null;
    const md = typeof vscode.MarkdownString === 'function' ? new vscode.MarkdownString(res.markdown) : {value:res.markdown};
    if(md && typeof md === 'object') md.isTrusted = true;
    let range;
    if(res.range && typeof vscode.Range === 'function') {
      if(res.range.start && typeof res.range.start.line === 'number' && res.range.end && typeof res.range.end.line === 'number') {
        range = new vscode.Range(res.range.start,res.range.end);
      } else if(typeof res.range.start === 'number' && typeof res.range.end === 'number' && sourceText !== undefined) {
        range = new vscode.Range(this.position(sourceText,res.range.start),this.position(sourceText,res.range.end));
      }
    }
    return range ? new vscode.Hover(md,range) : new vscode.Hover(md);
  }
  constraintDefinitions(doc, pos, token) {
    if(!this.project || !this.constraints || doc?.uri?.scheme !== 'file' || token?.isCancellationRequested) return [];
    const docKey = key(doc.uri.fsPath);
    if(!this.constraintFiles.has(docKey)) return [];
    this.updateConstraintDocument(doc,true);
    const text = this.texts.get(docKey) ?? doc.getText();
    const offset = doc.offsetAt ? doc.offsetAt(pos) : this.offset(text,pos);
    const ref = this.constraints.portReferenceAt(doc.uri.fsPath,offset);
    if(!ref) return [];
    return this.resolveTopPort(ref.baseName).map(m => this.location(m.symbol));
  }
  async provideHdlHover(doc, pos, token) {
    if(!this.project || this.config().get('hover.enabled',false) !== true || !HdlIndex.buildSymbolHover || doc?.uri?.scheme !== 'file' || token?.isCancellationRequested) return null;
    const docKey = key(doc.uri.fsPath);
    if(!this.members.has(docKey)) return null;
    const revision = this.revision, text = doc.getText();
    this.flushDirtyDocuments(doc);
    const sources = this.sourceRevision;
    const current = () => this.isCurrent(revision) && this.sourceRevision === sources && !token?.isCancellationRequested && doc.getText() === text;
    const offset = doc.offsetAt ? doc.offsetAt(pos) : this.offset(text,pos);
    let slangHover;
    if(this.backend.running && !isVhdl(doc.uri.fsPath)) {
      try { slangHover = await this.backend.hover?.(doc,pos,token); } catch {}
      if(!current()) return null;
    }
    const parentQuery = this.index.parentConnections(doc.uri.fsPath,offset,{target:'expression',includeVhdlGenerate:true});
    let portDecl = parentQuery?.declaration?.kind === 'port' ? parentQuery.declaration : undefined;
    let portMod = portDecl ? parentQuery.module : undefined;
    if(!portDecl) {
      const local = this.index.localSignal(doc.uri.fsPath,offset);
      if(local?.declaration?.kind === 'port') {
        portDecl = local.declaration;
        portMod = local.module;
      }
    }
    let parentLinks;
    if(portDecl) {
      const peeked = await this.peekDefinitions(doc,pos,token);
      if(!current()) return null;
      const links = [];
      for(const item of peeked || []) {
        const uri = item.targetUri || item.uri, range = item.targetSelectionRange || item.range || item.targetRange;
        if(uri?.scheme !== 'file' || !range) continue;
        const itemKey = key(uri.fsPath);
        const source = this.texts.get(itemKey);
        if(source === undefined) continue;
        const start = this.offset(source,range.start), end = this.offset(source,range.end);
        if(itemKey === key(portDecl.path) && start === portDecl.start) continue;
        let snippet = source.slice(start,end);
        const nl = snippet.indexOf('\n');
        if(nl >= 0) snippet = `${snippet.slice(0,nl).trim()}…`;
        else snippet = snippet.trim();
        links.push({path:uri.fsPath,start,end,text:snippet});
      }
      if(links.length) parentLinks = links;
    }
    const topMods = this.topModules();
    const isTopModule = Boolean(portMod && topMods.some(m => key(m.path) === key(portMod.path) && m.start === portMod.start));
    const constraintInfo = (isTopModule && portDecl && this.constraints)
      ? this.constraints.constraintsForPort(portDecl.name,{caseInsensitive:isVhdlMod(portMod) || isVhdl(doc.uri.fsPath)})
      : null;
    const res = HdlIndex.buildSymbolHover({
      index:this.index,
      texts:this.texts,
      filePath:doc.uri.fsPath,
      offset,
      slangHover,
      parentLinks,
      constraintInfo,
      isTopModule,
      formatLocation:loc=>this.formatLocationLink(loc),
      formatConstraintMarkdown:HdlIndex.formatConstraintMarkdown
    });
    return this.toHover(res,text);
  }
  provideConstraintHover(doc, pos, token) {
    if(!this.project || this.config().get('hover.enabled',false) !== true || !this.constraints || !HdlIndex.buildConstraintHover || doc?.uri?.scheme !== 'file' || token?.isCancellationRequested) return null;
    const docKey = key(doc.uri.fsPath);
    if(!this.constraintFiles.has(docKey)) return null;
    this.updateConstraintDocument(doc,true);
    const text = this.texts.get(docKey) ?? doc.getText();
    const offset = doc.offsetAt ? doc.offsetAt(pos) : this.offset(text,pos);
    const portRef = this.constraints.portReferenceAt(doc.uri.fsPath,offset);
    if(!portRef) return null;
    const matches = this.resolveTopPort(portRef.baseName);
    const first = matches[0];
    const constraintInfo = this.constraints.constraintsForPort(portRef.baseName,{caseInsensitive:isVhdlMod(first?.module)});
    let rtlDeclText;
    if(first?.symbol) {
      const rtlText = this.texts.get(key(first.symbol.path));
      if(rtlText !== undefined) {
        const line = this.position(rtlText,first.symbol.start).line;
        rtlDeclText = rtlText.split(/\r?\n/)[line]?.trim();
      }
    }
    const res = HdlIndex.buildConstraintHover({
      portRef,
      rtlPort:first?.symbol,
      rtlDeclText,
      constraintInfo,
      formatLocation:loc=>this.formatLocationLink(loc),
      formatConstraintMarkdown:HdlIndex.formatConstraintMarkdown
    });
    return this.toHover(res,text);
  }
  providePortCodeLenses(doc, token) {
    if(!this.project || this.config().get('constraints.portCodeLens',false) !== true || !this.constraints || !HdlIndex.formatConstraintSummary || typeof vscode.CodeLens !== 'function' || doc?.uri?.scheme !== 'file' || token?.isCancellationRequested) return [];
    const docKey = key(doc.uri.fsPath);
    if(!this.members.has(docKey)) return [];
    this.flushDirtyDocuments(doc);
    const text = this.texts.get(docKey) ?? doc.getText();
    const lenses = [];
    for(const mod of this.topModules()) {
      if(key(mod.path) !== docKey) continue;
      const ci = isVhdlMod(mod);
      for(const sym of mod.symbols || []) {
        if(sym.scopeId !== 0 || sym.kind !== 'port') continue;
        const info = this.constraints.constraintsForPort(sym.name,{caseInsensitive:ci});
        const title = HdlIndex.formatConstraintSummary(info);
        if(!title) continue;
        const firstTarget = info?.pins?.[0] || info?.clocks?.[0] || info?.delays?.[0] || info?.entries?.[0];
        if(!firstTarget?.path) continue;
        const range = new vscode.Range(this.position(text,sym.start),this.position(text,sym.end));
        lenses.push(new vscode.CodeLens(range,{
          title,
          command:'fpgaWorkbench.openLocation',
          arguments:[{path:firstTarget.path,start:firstTarget.start ?? 0,end:firstTarget.end ?? firstTarget.start ?? 0}]
        }));
      }
    }
    return lenses;
  }
  syncActiveHdlEditor(editor = vscode.window.activeTextEditor) {
    const fsPath = editor?.document?.uri?.scheme === 'file' ? editor.document.uri.fsPath : undefined;
    if(fsPath && isSlangHdl(fsPath)) this.lastActiveHdlPath = path.resolve(fsPath);
  }
  async stopStandaloneBackend() {
    this.standaloneTargetKey = '';
    const sb = this.standaloneBackend;
    this.standaloneBackend = undefined;
    if(sb) await sb.stop();
  }
  syncLiveSlangTarget(docOverride) {
    if(this.disposed) return;
    this.syncActiveHdlEditor();
    const mode = this.config().get('diagnostics.slang','off');
    const live = mode !== 'off';
    this.backend.setLiveDiagnostics?.(live);
    this.standaloneBackend?.setLiveDiagnostics?.(live);
    if(!live) {
      if(this.standaloneBackend) void this.stopStandaloneBackend();
      return;
    }
    const activeDoc = vscode.window.activeTextEditor?.document;
    const candidateDoc = docOverride?.uri?.scheme === 'file' && isSlangHdl(docOverride.uri.fsPath)
      ? docOverride
      : (activeDoc?.uri?.scheme === 'file' && isSlangHdl(activeDoc.uri.fsPath) ? activeDoc : undefined);
    if(this.project || this.loadTarget) {
      if(this.standaloneBackend) void this.stopStandaloneBackend();
      if(candidateDoc && this.backend.running) this.backend.syncExternalDocument?.(candidateDoc);
      return;
    }
    if(!candidateDoc) return;
    const fsPath = path.resolve(candidateDoc.uri.fsPath);
    if(this.standaloneBackend?.running) {
      this.standaloneBackend.syncExternalDocument?.(candidateDoc);
      return;
    }
    if(!isSlangUnitHdl(fsPath)) return;
    const targetKey = key(fsPath);
    if(this.standaloneTargetKey === targetKey) return;
    this.standaloneTargetKey = targetKey;
    const sb = new SlangBackend();
    this.standaloneBackend = sb;
    const dirPath = path.dirname(fsPath);
    void sb.start({
      context:this.context,
      project:{
        name:path.basename(fsPath),
        path:fsPath,
        root:dirPath,
        projectType:'standalone',
        sourceFiles:[fsPath],
        includeDirs:[dirPath],
        defines:this.config().get('extraDefines',[]) || [],
      },
      output:this.output,
      liveDiagnostics:true,
      onChange:()=>{},
      onDiagnostics:()=>{if(!this.disposed && this.standaloneBackend === sb) this.publishSlangDiagnostics();},
    }).then(started => {
      if(this.disposed || this.standaloneBackend !== sb || this.project || this.loadTarget || this.config().get('diagnostics.slang','off') === 'off') {
        void sb.stop();
        if(this.standaloneBackend === sb) {
          this.standaloneBackend = undefined;
          this.standaloneTargetKey = '';
        }
        return;
      }
      if(!started) {
        this.standaloneTargetKey = '';
        return;
      }
      const latestDoc = vscode.window.activeTextEditor?.document;
      if(latestDoc?.uri?.scheme === 'file' && isSlangHdl(latestDoc.uri.fsPath)) sb.syncExternalDocument?.(latestDoc);
      this.publishSlangDiagnostics();
    }).catch(() => {
      if(this.standaloneBackend === sb) {
        this.standaloneBackend = undefined;
        this.standaloneTargetKey = '';
      }
    });
  }
  deleteSlangUri(uri) {
    if(!this.slangDiagnostics || !uri) return;
    if(typeof this.slangDiagnostics.delete === 'function') this.slangDiagnostics.delete(uri);
    else this.slangDiagnostics.set(uri,[]);
  }
  openHdlEditorKeys() {
    const keys = new Set();
    const addFsPath = fsPath => { if(fsPath && isSlangHdl(fsPath)) keys.add(key(fsPath)); };
    for(const doc of vscode.workspace.textDocuments || []) if(doc?.uri?.scheme === 'file') addFsPath(doc.uri.fsPath);
    for(const ed of vscode.window.visibleTextEditors || []) if(ed?.document?.uri?.scheme === 'file') addFsPath(ed.document.uri.fsPath);
    const activeDoc = vscode.window.activeTextEditor?.document;
    if(activeDoc?.uri?.scheme === 'file') addFsPath(activeDoc.uri.fsPath);
    return keys;
  }
  projectIpContext() {
    const ipNames = new Set(this.project?.ipNames || []);
    const generatedFiles = new Set();
    for(const ref of this.project?.ipReferences || []) {
      if(ref?.path) ipNames.add(path.basename(ref.path,path.extname(ref.path)));
      for(const art of ref?.artifactPaths || []) if(art) generatedFiles.add(art);
    }
    for(const f of this.project?.files || []) {
      if(!f?.path) continue;
      if(f.generated) generatedFiles.add(f.path);
      if(/^\.(?:xci|xcix|xco|ip|qip|sip|qsys|ipx|sbx|lpc|cxf|cxz|ccz|ipc|mod)$/i.test(path.extname(f.path))) {
        ipNames.add(path.basename(f.path,path.extname(f.path)));
      }
    }
    return {ipNames,generatedFiles};
  }
  publishSlangDiagnostics() {
    this.syncActiveHdlEditor();
    const cfg = this.config();
    const rawMode = cfg.get('diagnostics.slang','off');
    const mode = rawMode === 'errors' || rawMode === 'all' ? rawMode : 'off';
    const rawScope = cfg.get('diagnostics.slangScope','activeFile');
    const scope = ['activeFile','openFiles','project'].includes(rawScope) ? rawScope : 'activeFile';
    const chineseHints = cfg.get('diagnostics.chineseHints',true) !== false;
    const activeDoc = vscode.window.activeTextEditor?.document;
    const activeHdlFile = (activeDoc?.uri?.scheme === 'file' && isSlangHdl(activeDoc.uri.fsPath))
      ? path.resolve(activeDoc.uri.fsPath)
      : (this.lastActiveHdlPath || '');

    if(mode === 'off') {
      if(this.slangDiagnostics && this.publishedSlangByUri.size > 0) this.slangDiagnostics.clear();
      this.publishedSlangByUri.clear();
      this.lintView?.updateSlang?.({mode:'off',scope,activeFile:activeHdlFile,diagnostics:[]});
      return;
    }

    const activeBackend = this.project
      ? this.backend
      : (this.standaloneBackend?.running ? this.standaloneBackend : undefined);
    const entries = activeBackend?.getDiagnostics?.() || [];
    const allowedKeys = new Set();
    if(scope === 'activeFile') {
      if(this.lastActiveHdlPath) allowedKeys.add(key(this.lastActiveHdlPath));
      for(const ed of vscode.window.visibleTextEditors || []) {
        const p = ed?.document?.uri?.scheme === 'file' ? ed.document.uri.fsPath : undefined;
        if(p && isSlangHdl(p)) allowedKeys.add(key(p));
      }
    } else if(scope === 'openFiles') {
      for(const k of this.openHdlEditorKeys()) allowedKeys.add(k);
    } else {
      for(const k of this.members) allowedKeys.add(k);
      for(const k of this.openHdlEditorKeys()) allowedKeys.add(k);
    }

    const {ipNames,generatedFiles} = this.projectIpContext();
    const severityMap = {
      1:vscode.DiagnosticSeverity?.Error ?? 0,
      2:vscode.DiagnosticSeverity?.Warning ?? 1,
      3:vscode.DiagnosticSeverity?.Information ?? 2,
      4:vscode.DiagnosticSeverity?.Hint ?? 3
    };
    const tagMap = {
      1:vscode.DiagnosticTag?.Unnecessary,
      2:vscode.DiagnosticTag?.Deprecated
    };

    const nextByKey = new Map();
    const lintDiagnostics = [];
    const canConstructDiag = typeof vscode.Diagnostic === 'function';

    for(const [rawUri, items] of entries) {
      if(!rawUri || !items?.length) continue;
      let parsedUri;
      try { parsedUri = vscode.Uri.parse(rawUri); } catch { continue; }
      if(parsedUri?.scheme !== 'file') continue;
      const fsPath = uriToFsPath(parsedUri);
      if(!fsPath) continue;
      const fileKey = key(fsPath);
      if(!allowedKeys.has(fileKey)) continue;
      const filtered = mode === 'errors' ? items.filter(d => d?.severity === 1) : items;
      if(!filtered.length) continue;
      const sigParts = [];
      const converted = [];
      for(const item of filtered) {
        if(!item?.range?.start || !item?.range?.end) continue;
        const rawMsg = item.message || '';
        if(shouldSuppressIpDiagnostic({filePath:fsPath,message:rawMsg,ipNames,generatedFiles,activeFilePath:activeHdlFile})) continue;
        const sev = severityMap[item.severity] ?? severityMap[2];
        const msg = appendChineseDiagnosticHint(rawMsg,{enabled:chineseHints});
        const tags = Array.isArray(item.tags) && item.tags.length
          ? item.tags.map(t => tagMap[t]).filter(t => t !== undefined)
          : [];
        sigParts.push([
          item.range.start.line,item.range.start.character,
          item.range.end.line,item.range.end.character,
          sev,item.code ?? '',msg,tags
        ]);
        lintDiagnostics.push({
          file:path.resolve(fsPath),
          line:item.range.start.line,
          column:item.range.start.character,
          severity:item.severity === 1 ? 'error' : item.severity === 2 ? 'warning' : 'info',
          code:item.code !== undefined ? String(item.code) : '',
          message:msg
        });
        if(canConstructDiag) {
          const range = new vscode.Range(
            new vscode.Position(item.range.start.line,item.range.start.character),
            new vscode.Position(item.range.end.line,item.range.end.character)
          );
          const diag = new vscode.Diagnostic(range,msg,sev);
          diag.source = 'FPGA Workbench (slang)';
          if(item.code !== undefined) diag.code = item.code;
          if(tags.length) diag.tags = tags;
          converted.push(diag);
        }
      }
      if(sigParts.length > 0 && canConstructDiag && this.slangDiagnostics) {
        const sig = JSON.stringify(sigParts);
        const prev = this.publishedSlangByUri.get(fileKey);
        const uri = prev?.uri || vscode.Uri.file(fsPath);
        if(!prev || prev.sig !== sig) this.slangDiagnostics.set(uri,converted);
        nextByKey.set(fileKey, {uri, sig});
      }
    }

    if(this.slangDiagnostics) {
      for(const [oldKey, prev] of [...this.publishedSlangByUri.entries()]) {
        if(!nextByKey.has(oldKey)) {
          this.deleteSlangUri(prev.uri);
          this.publishedSlangByUri.delete(oldKey);
        }
      }
      for(const [fileKey, entry] of nextByKey) this.publishedSlangByUri.set(fileKey, entry);
    }

    const activeKey = activeHdlFile ? key(activeHdlFile) : '';
    lintDiagnostics.sort((a, b) => {
      const aActive = activeKey && key(a.file) === activeKey ? 0 : 1;
      const bActive = activeKey && key(b.file) === activeKey ? 0 : 1;
      if(aActive !== bActive) return aActive - bActive;
      const cmp = key(a.file).localeCompare(key(b.file));
      return cmp !== 0 ? cmp : (a.line - b.line || a.column - b.column);
    });
    this.lintView?.updateSlang?.({mode,scope,activeFile:activeHdlFile,diagnostics:lintDiagnostics});
  }
  async configureSlangDiagnostics() {
    const cfg = this.config();
    const currentMode = cfg.get('diagnostics.slang','off');
    const currentScope = cfg.get('diagnostics.slangScope','activeFile');
    const items = [
      {label:'关闭',value:'off',mode:'off',scope:currentScope,description:'不输出内置 slang 实时诊断'},
      {label:'仅错误（当前文件，推荐）',value:'errors',mode:'errors',scope:'activeFile',description:'仅显示当前活动 HDL 文件的错误'},
      {label:'全部诊断（当前文件）',value:'all',mode:'all',scope:'activeFile',description:'显示当前活动 HDL 文件的错误与警告'},
      {label:'仅错误（已打开文件）',value:'errors:openFiles',mode:'errors',scope:'openFiles',description:'显示所有已打开 HDL 标签页的错误'},
      {label:'全部诊断（已打开文件）',value:'all:openFiles',mode:'all',scope:'openFiles',description:'显示所有已打开 HDL 标签页的错误与警告'},
      {label:'仅错误（全工程）',value:'errors:project',mode:'errors',scope:'project',description:'显示当前工程全部源文件的错误'},
      {label:'全部诊断（全工程）',value:'all:project',mode:'all',scope:'project',description:'显示当前工程全部源文件的错误与警告'}
    ];
    for(const item of items) {
      const isCurrent = item.mode === 'off'
        ? currentMode === 'off'
        : (item.mode === currentMode && item.scope === currentScope);
      if(isCurrent) item.description = `当前 · ${item.description}`;
    }
    const picked = await vscode.window.showQuickPick(items,{title:'内置 slang 实时诊断',placeHolder:'一步选择诊断级别与文件范围'});
    if(!picked || this.disposed) return;
    const modeInspect = cfg.inspect?.('diagnostics.slang');
    const modeTarget = modeInspect?.workspaceValue !== undefined
      ? vscode.ConfigurationTarget?.Workspace
      : vscode.ConfigurationTarget?.Global;
    await cfg.update('diagnostics.slang',picked.mode,modeTarget);
    if(picked.mode !== 'off' && picked.scope) {
      const scopeInspect = cfg.inspect?.('diagnostics.slangScope');
      const scopeTarget = (scopeInspect?.workspaceValue !== undefined || modeInspect?.workspaceValue !== undefined)
        ? vscode.ConfigurationTarget?.Workspace
        : vscode.ConfigurationTarget?.Global;
      await cfg.update('diagnostics.slangScope',picked.scope,scopeTarget);
    }
    this.syncLiveSlangTarget();
    this.publishSlangDiagnostics();
    this.controlCenter?.refresh();
    return picked.mode;
  }
  get minimapSyncing() {
    return this.minimapHeaders?.syncing;
  }
  syncMinimapCommentHeaders() {
    return this.minimapHeaders.sync();
  }
  toggleMinimapCommentHeaders() {
    return this.minimapHeaders.toggle();
  }
  configureMinimapCommentHeaders() {
    return this.minimapHeaders.configure();
  }
  async toggleHover() {
    if(this.disposed) return undefined;
    const cfg = this.config();
    const next = cfg.get('hover.enabled',false) !== true;
    const scope = cfg.inspect?.('hover.enabled');
    const target = scope?.workspaceValue !== undefined
      ? vscode.ConfigurationTarget?.Workspace
      : vscode.ConfigurationTarget?.Global;
    await cfg.update('hover.enabled',next,target);
    this.controlCenter?.refresh();
    vscode.window.showInformationMessage?.(`信号与约束悬停提示已${next ? '开启' : '关闭'}。`);
    return next;
  }
  async togglePortCodeLens() {
    if(this.disposed) return undefined;
    const cfg = this.config();
    const next = cfg.get('constraints.portCodeLens',false) !== true;
    const scope = cfg.inspect?.('constraints.portCodeLens');
    const target = scope?.workspaceValue !== undefined
      ? vscode.ConfigurationTarget?.Workspace
      : vscode.ConfigurationTarget?.Global;
    await cfg.update('constraints.portCodeLens',next,target);
    this.codeLensChange.fire();
    this.controlCenter?.refresh();
    vscode.window.showInformationMessage?.(`顶层端口管脚与时钟摘要已${next ? '开启' : '关闭'}。`);
    return next;
  }
  async openWalkthrough() {
    await vscode.commands.executeCommand('workbench.action.openWalkthrough','fpga-go.fpga-workbench#fpgaBeginner',false);
  }
  symbols(doc,token) {
    if(this.disposed || doc.uri.scheme!=='file' || !this.members.has(key(doc.uri.fsPath)) || token?.isCancellationRequested) return [];
    this.flushDirtyDocuments(doc);
    const text=this.texts.get(key(doc.uri.fsPath));
    // Native Sticky Scroll needs the whole module body, while symbol selection
    // should still reveal only its name. No editor setting is changed here.
    return this.index.documentUnits(doc.uri.fsPath).map(m=>new vscode.DocumentSymbol(m.name,m.detail || '',vscode.SymbolKind.Module,
      new vscode.Range(this.position(text,m.bodyStart),this.position(text,m.bodyEnd)),
      new vscode.Range(this.position(text,m.start),this.position(text,m.end))));
  }
  async navigate(peek) {
    const editor=vscode.window.activeTextEditor;if(!editor) return;
    if(peek && (editor.document.uri.scheme!=='file' || !this.members.has(key(editor.document.uri.fsPath))))return vscode.commands.executeCommand('editor.action.peekDefinition');
    const revision=this.revision,text=editor.document.getText(),position=editor.selection.active;
    const cancellation=new vscode.CancellationTokenSource();
    let locations;
    try {locations=await (peek ? this.peekDefinitions(editor.document,position,cancellation.token) : this.definitions(editor.document,position,cancellation.token));}
    finally {cancellation.dispose();}
    if(!this.isCurrent(revision) || vscode.window.activeTextEditor!==editor || editor.document.getText()!==text || editor.selection.active.line!==position.line || editor.selection.active.character!==position.character)return;
    const signal=this.index.localSignal(editor.document.uri.fsPath,editor.document.offsetAt(position));
    const showPeek=peek || !!signal;
    const page=this.candidatePage(locations);
    if(page)return vscode.window.showTextDocument(page.uri,{selection:page.range,preview:true});
    const targets=(showPeek ? this.previewLocations(locations) : locations || []).map(l=>l.targetUri ? new vscode.Location(l.targetUri,l.targetSelectionRange || l.targetRange):l);
    if(!targets.length) {vscode.window.showInformationMessage(this.project?.projectType === 'nonproject' ? '当前目录中没有找到定义。请检查源码文件、宏定义和 include 路径。' : '当前工程中没有找到定义。请检查文件集、宏定义和 include 路径。');return;}
    await vscode.commands.executeCommand('editor.action.goToLocations',editor.document.uri,position,targets,showPeek?'peek':'goto','未找到定义',showPeek);
  }
  async findReferences() {
    const editor=vscode.window.activeTextEditor;if(!editor)return;
    const refs=await this.references(editor.document,editor.selection.active,true,new vscode.CancellationTokenSource().token);
    const page=this.candidatePage(refs);
    if(page)return vscode.window.showTextDocument(page.uri,{selection:page.range,preview:true});
    await vscode.commands.executeCommand('editor.action.showReferences',editor.document.uri,editor.selection.active,this.previewLocations(refs));
  }
  async openLocation(loc, hierId) {
    if(hierId) this.lastRevealedId = hierId;
    const target=this.location(loc);
    await vscode.window.showTextDocument(target.uri,{selection:target.range,preview:true});
  }
  async openHierarchy(hierPath, hierId) {
    if(hierId) this.lastRevealedId = hierId;
    await this.backend.showHierarchy(hierPath);
  }
  async copyInstantiation(resource) {
    const editor = vscode.window.activeTextEditor;
    const uri = resource?.resourceUri ?? resource;
    const doc = uri?.scheme === 'file' ? openFileDocument(uri.fsPath) : editor?.document;
    const filePath = uri?.scheme === 'file' ? uri.fsPath : templatePath(doc);
    if (!filePath && !doc) {
      vscode.window.showInformationMessage('请先打开包含模块或实体的 HDL 源文件。');
      return;
    }
    const text = doc?.getText() ?? await readSource(filePath, this.config().get('sourceEncoding', 'auto'));
    const templates = filePath ? extractModuleTemplates(filePath, text) : [];
    if (!templates.length) {
      vscode.window.showInformationMessage('当前文件中未找到可实例化的 module 或 entity。');
      return;
    }
    let chosen;
    if (doc && doc === editor?.document && editor.selection?.active) {
      const cursor = doc.offsetAt(editor.selection.active);
      const ranges = t => t.bodyRanges ?? [{start:t.bodyStart, end:t.bodyEnd}];
      chosen = templates.find(t => ranges(t).some(r => r.start <= cursor && cursor < r.end))
        ?? templates.find(t => ranges(t).some(r => cursor === r.end));
    }
    if (!chosen) {
      chosen = templates.length === 1 ? templates[0] : (await vscode.window.showQuickPick(
        templates.map(template => ({label:template.name, template})), {title:'选择要生成实例化模板的模块'}
      ))?.template;
    }
    if (!chosen) return;
    const code = formatInstantiation(chosen, {
      targetLanguage:isVhdl(filePath) ? 'vhdl' : 'verilog',
      includeComments:this.config().get('instantiation.portComments', true), snippet:false
    });
    if (vscode.env?.clipboard?.writeText) {
      await vscode.env.clipboard.writeText(code);
      vscode.window.showInformationMessage(`已复制 ${chosen.name} 实例化模板到剪贴板。`);
    }
    return code;
  }
  async insertInstantiation() {
    const editor = vscode.window.activeTextEditor;
    const targetPath = templatePath(editor?.document);
    if (!targetPath) {
      vscode.window.showInformationMessage('请先在编辑器中打开目标 HDL 文件。');
      return;
    }
    const revision = this.revision;
    const choices = new Map();
    const add = (mod, document) => {
      const file = document && document.uri.scheme !== 'file' ? document.uri.toString() : key(mod.path);
      const name = isVhdlMod(mod) && !mod.escaped ? mod.name.toLowerCase() : mod.name;
      const id = JSON.stringify([file, name, Boolean(isVhdlMod(mod) && mod.escaped)]);
      if (!choices.has(id)) choices.set(id, {
        label:mod.name, description:path.basename(mod.path), detail:document?.uri.fsPath ?? mod.path, mod, document
      });
    };
    if (this.project) {
      this.flushDirtyDocuments();
      for (const mod of this.index.modules({declarationsOnly:true})) add(mod);
    }
    for (const document of vscode.workspace.textDocuments) {
      const file = templatePath(document);
      if (!file || (document.uri.scheme === 'file' && this.members.has(key(file)))) continue;
      for (const template of extractModuleTemplates(file, document.getText())) {
        add({path:file, name:template.name, escaped:template.escaped}, document);
      }
    }
    if (!choices.size) {
      vscode.window.showInformationMessage('未找到可实例化的模块，请先加载工程或打开模块源文件。');
      return;
    }
    const picked = await vscode.window.showQuickPick([...choices.values()], {title:'选择要插入的模块或实体', matchOnDescription:true, matchOnDetail:true});
    if (!picked || !this.isCurrent(revision) || vscode.window.activeTextEditor !== editor) return;
    const {mod, document} = picked;
    if (document?.isClosed && document.uri.scheme !== 'file') return;
    const source = document && !document.isClosed ? document : openFileDocument(mod.path);
    const text = source?.getText() ?? this.candidateText(vscode.Uri.file(mod.path))
      ?? await readSource(mod.path, this.config().get('sourceEncoding', 'auto'));
    const template = extractModuleTemplates(mod.path, text).find(t =>
      (!t.vhdl || Boolean(t.escaped) === Boolean(mod.escaped)) && sameModName(t.name, mod.name, t.vhdl && !t.escaped));
    if (!template) {
      vscode.window.showInformationMessage(`源文件中已找不到 ${mod.name} 的声明。`);
      return;
    }
    const tabSize = Number(editor.options?.tabSize);
    const indentUnit = editor.options?.insertSpaces === false ? '\t' : ' '.repeat(Number.isInteger(tabSize) && tabSize > 0 ? tabSize : 4);
    const snippet = typeof vscode.SnippetString === 'function' && typeof editor.insertSnippet === 'function';
    const code = formatInstantiation(template, {
      targetLanguage:isVhdl(targetPath) ? 'vhdl' : 'verilog',
      includeComments:this.config().get('instantiation.portComments', true), indentUnit, snippet
    });
    if (!this.isCurrent(revision) || vscode.window.activeTextEditor !== editor || editor.document.isClosed) return;
    if (snippet) {
      if (await editor.insertSnippet(new vscode.SnippetString(code)) === false) return;
    } else if (editor.selection && typeof editor.edit === 'function') {
      const applied = await editor.edit(builder => {
        for (const selection of editor.selections ?? [editor.selection]) {
          const start = selection.start ?? selection.active;
          const prefix = editor.document.lineAt?.(start.line).text.slice(0, start.character) ?? '';
          const indent = /^[ \t]*/.exec(prefix)[0];
          const replacement = code.replace(/\n/g, '\n' + indent);
          if (selection.isEmpty === false) builder.replace(selection, replacement);
          else builder.insert(start, replacement);
        }
      });
      if (applied === false) return;
    }
    return code;
  }
  async chooseFileset() {
    if(!this.project) return this.selectProject();
    if(this.project.projectType === 'nonproject') {
      vscode.window.showInformationMessage('非工程模式按目录自动归类源文件，无需切换文件集。');
      return;
    }
    const revision=this.revision;
    const picked=await vscode.window.showQuickPick(this.project.filesets.filter(s=>/design/i.test(s.type)).map(s=>({label:s.name,description:s.type})),{title:'选择设计文件集'});
    if(!picked || !this.isCurrent(revision))return;this.fileset=picked.label;this.top=undefined;
    await Promise.all([this.context.workspaceState.update('fileset',this.fileset),this.context.workspaceState.update('top',undefined)]);
    if(this.isCurrent(revision))await this.refresh();
  }
  async chooseTop() {
    this.flushDirtyDocuments();
    const revision=this.revision;
    const picked=await vscode.window.showQuickPick([{label:'使用工程默认顶层',value:undefined},...this.index.modules().map(m=>({label:m.name,description:path.basename(m.path),value:m.name}))],{title:'选择顶层模块'});
    if(!picked || !this.isCurrent(revision))return;this.top=picked.value;await this.context.workspaceState.update('top',this.top);if(this.isCurrent(revision))await this.refresh();
  }
  async exportFilelist() {
    if(!this.project) return this.selectProject();
    const revision=this.revision;
    const uri=await vscode.window.showSaveDialog({title:'导出工程源文件清单',defaultUri:vscode.Uri.file(path.join(this.project.root,`${this.project.name}-sources.f`)),filters:{Filelist:['f']}});
    if(!uri || !this.isCurrent(revision))return;
    const ipInputs=(this.project.ipReferences || []).flatMap(ip=>[ip.path,...(ip.artifactPaths || [])]).filter(Boolean);
    const extraInputs=[this.project.ldfPath,this.project.lpfPath,this.project.prjxPath,this.project.pdcPath,this.project.qpfPath,this.project.qsfPath,this.project.gprjPath,this.project.cstPath].filter(Boolean);
    const protectedKeys=new Set([this.project.path,...extraInputs,...this.project.files.map(f=>f.path).filter(Boolean),...ipInputs].map(key));
    if(protectedKeys.has(key(uri.fsPath)))throw new Error('导出路径指向工程输入文件，请选择其他文件名。');
    await vscode.workspace.fs.writeFile(uri,Buffer.from(filelist(this.project,path.dirname(uri.fsPath),{outputPath:uri.fsPath,top:this.top || this.project.top}),'utf8'));
    await vscode.window.showTextDocument(uri);
  }
  async openFilelistSkill() {
    const uri=vscode.Uri.file(path.join(this.context.extensionPath,'skills','fpga-workbench-filelist','SKILL.md'));
    this.output.appendLine(`Filelist Skill: ${uri.fsPath}`);
    await vscode.window.showTextDocument(uri,{preview:false});
    return uri;
  }
  async info() {
    if(!this.project) return this.selectProject();
    const p=this.project;
    if(p.projectType === 'nonproject') {
      const entryLine = p.entryFile ? `\n入口文件：${p.entryFile}` : '';
      const boundaryLine = p.boundaryRoot ? `\n最大范围：${p.boundaryRoot}` : '';
      const npCfg = p.nonProjectConfig || {};
      const excludeText = npCfg.excludeDirs?.length ? npCfg.excludeDirs.join(', ') : '无';
      const scopeLine = `\n扫描参数：maxDepth=${npCfg.maxDepth ?? 10}, maxFiles=${npCfg.maxFiles ?? 5000}, excludeDirs=${excludeText}`;
      this.output.appendLine(`\n模式：非工程模式（${p.nonProjectMode === 'file' ? '源文件入口' : '目录扫描'}）\n扫描范围：${p.root}${entryLine}${boundaryLine}${scopeLine}\n顶层：${this.top || p.top || '自动'}\n后端：${this.backend.status || (this.backend.running?'slang':'结构索引')}\n源文件：${p.sourceFiles.length}\ninclude：${p.includeDirs.join('; ')}\n宏定义：${p.defines.join('; ')}`);
      for(const f of vscode.workspace.workspaceFolders || [])this.output.appendLine(`工作区 ${f.name} → 目录：${slash(path.relative(f.uri.fsPath,p.root)) || '.'}`);
    } else {
      const toolLabel = projectToolLabel(p);
      const rec = recommendedEncodingForProject(p);
      this.output.appendLine(`\n工程：${p.name}\n工程文件：${p.path}\n根目录：${p.root}\n器件：${p.part || '未知'}\n${toolLabel}：${p.vivadoVersion || '未知'}\n推荐编码：${rec.label}（${rec.reason}）\n顶层：${this.top || p.top || '自动'}\n后端：${this.backend.status || (this.backend.running?'slang':'结构索引')}\n源文件：${p.sourceFiles.length}\ninclude：${p.includeDirs.join('; ')}\n宏定义：${p.defines.join('; ')}`);
      if(p.projectType==='lattice' && p.lpf)this.output.appendLine(`LPF 约束：${p.lpfPath || p.path}（LOCATE ${p.lpf.locates.length}，IOBUF ${p.lpf.iobufs.length}，FREQUENCY ${p.lpf.frequencies.length}）`);
      if(p.projectType==='libero' && p.pdc)this.output.appendLine(`PDC 约束：${p.pdcPath}（IO ${p.pdc.ios.length}，Bank ${p.pdc.iobanks.length}）`);
      if(p.projectType==='quartus' && p.qsfPath)this.output.appendLine(`QSF 约束：${p.qsfPath}`);
      if(p.projectType==='gowin' && p.cstPath)this.output.appendLine(`CST 约束：${p.cstPath}`);
      for(const f of vscode.workspace.workspaceFolders || [])this.output.appendLine(`工作区 ${f.name} → XPR：${slash(path.relative(f.uri.fsPath,p.path))}`);
    }
    for(const w of p.warnings)this.output.appendLine(`提示：${w}`);
    const counts=this.backend.diagnosticsCounts;
    if(counts)this.output.appendLine(`语义服务诊断：${counts.errors} 个错误、${counts.warnings} 个警告（不是 Vivado 编译结果）。`);
    this.output.show(true);
  }
  dispose() {
    if(this.disposed)return this.loading;
    this.disposed=true;++this.revision;
    this.candidates.dispose();
    this.codeLensChange.dispose();
    if(this.slangDiagnostics && this.publishedSlangByUri.size > 0) this.slangDiagnostics.clear();
    this.publishedSlangByUri.clear();
    this.slangDiagnostics?.dispose();
    this.minimapHeaders?.dispose();
    this.cursorGuides?.dispose();
    this.encodingGuard?.dispose();
    this.controlCenter?.dispose();
    this.autoCloseBlocks?.dispose();
    this.highlighting?.dispose();
    const lintingStopped = this.linting?.dispose();
    this.lintView?.dispose();
    this.clearTimers();this.clearWatchers();
    this.dirtyDocs.clear();
    this.lineStartsCache.clear();
    this.disposeDocumentSymbols();
    return this.enqueue(async()=>{await Promise.all([this.backend.stop(),this.stopStandaloneBackend(),lintingStopped]);});
  }
}

function activate(context) {
  const app = new Workbench(context);active=app;
  const highlighting = new HdlHighlighter(vscode, context.extensionPath, {
    onError: error => app.output.appendLine(`语法配色未就绪：${error.message}`)
  });
  app.highlighting = highlighting;
  context.subscriptions.push(highlighting);
  context.subscriptions.push(vscode.commands.registerCommand('fpgaWorkbench.selectColorScheme', async () => {
    try {
      const mode = await highlighting.selectScheme();
      if (mode) app.output.appendLine(`语法配色：${mode}`);
    } catch (error) { app.report(error); }
  }));
  const lintView = new LintView(vscode);
  app.lintView = lintView;
  let controlCenter;
  const linting = new HdlLinter(vscode, () => app.project, {
    state: context.workspaceState,
    onDidChange: snapshot => {
      lintView.update(snapshot);
      controlCenter?.setLintSnapshot(snapshot);
    },
  });
  app.linting = linting;
  const cursorGuides = new CursorGuides(vscode);
  app.cursorGuides = cursorGuides;
  const encodingGuard = new EncodingGuard(vscode, () => app.project, {
    onError: err => app.output.appendLine(`编码检查失败：${err.message}`),
  });
  app.encodingGuard = encodingGuard;
  controlCenter = new ControlCenterView(vscode, {
    getProject: () => app.project,
    getTop: () => app.top || app.project?.top,
    getLintSnapshot: () => linting.getSnapshot?.(),
  });
  app.controlCenter = controlCenter;
  const hdlCompletion = new HdlCompletionProvider(vscode, () => ({
    index: app.index,
    project: app.project,
    dirtyDocs: app.dirtyDocs,
    texts: app.texts,
  }));
  const constraintCompletion = new ConstraintCompletionProvider(vscode, () => {
    app.flushDirtyDocuments();
    return extractTopPorts({
      topModules: app.topModules(),
      texts: app.texts,
      dirtyDocs: app.dirtyDocs,
    });
  });
  const autoCloseBlocks = new AutoCloseBlocks(vscode);
  app.autoCloseBlocks = autoCloseBlocks;
  const editingTools = new EditingTools(vscode, {
    getContext: () => ({ index: app.index, project: app.project, dirtyDocs: app.dirtyDocs, texts: app.texts }),
    getProject: () => app.project,
    getIndex: () => app.index,
    getRecommendedEncoding: () => recommendedEncodingForProject(app.project),
    encodeText,
    readSource: file => readSource(file, app.config().get('sourceEncoding', 'auto')),
  });
  app.editingTools = editingTools;
  const hdlCompSub = vscode.languages.registerCompletionItemProvider?.(selector, hdlCompletion, ...HDL_COMPLETION_TRIGGER_CHARS);
  const cstCompSub = vscode.languages.registerCompletionItemProvider?.(constraintSelector, constraintCompletion, ...CONSTRAINT_COMPLETION_TRIGGER_CHARS);
  context.subscriptions.push(
    linting,
    lintView,
    cursorGuides,
    encodingGuard,
    controlCenter,
    autoCloseBlocks,
    ...[hdlCompSub, cstCompSub].filter(Boolean)
  );
  const commands={selectProject:u=>app.selectProject(u),openNonProject:u=>app.openNonProject(u),setNonProjectScope:()=>app.setNonProjectScope(),switchProject:u=>app.selectProject(typeof u === 'string' || (u?.scheme === 'file' && typeof u.fsPath === 'string') ? u : undefined),closeProject:()=>app.closeProject(),refresh:()=>app.refresh(),selectFileset:()=>app.chooseFileset(),selectTop:()=>app.chooseTop(),exportFilelist:()=>app.exportFilelist(),openFilelistSkill:()=>app.openFilelistSkill(),projectInfo:()=>app.info(),peekDefinition:()=>app.navigate(true),gotoDefinition:()=>app.navigate(false),parentConnections:()=>app.findReferences(),openLocation:(l,id)=>app.openLocation(l,id),openHierarchy:(p,id)=>app.openHierarchy(p,id)};
  commands.copyInstantiation = resource => app.copyInstantiation(resource);
  commands.insertInstantiation = () => app.insertInstantiation();
  commands.configureSlangDiagnostics = () => app.configureSlangDiagnostics();
  commands.toggleMinimapCommentHeaders = () => app.toggleMinimapCommentHeaders();
  commands.configureMinimapCommentHeaders = () => app.configureMinimapCommentHeaders();
  commands.toggleCursorGuides = () => cursorGuides.toggle();
  commands.configureCursorGuides = () => cursorGuides.configure();
  commands.configureColorColumns = () => cursorGuides.configureColorColumns();
  commands.toggleCursorRuler = () => cursorGuides.toggleRuler();
  commands.toggleHover = () => app.toggleHover();
  commands.togglePortCodeLens = () => app.togglePortCodeLens();
  commands.openControlCenter = () => controlCenter.openQuickMenu();
  commands.openWalkthrough = () => app.openWalkthrough();
  commands.encodingAdvice = () => encodingGuard.showEncodingAdvice();
  commands.enableAutoGuessEncoding = () => encodingGuard.enableAutoGuessEncoding();
  commands.createModule = resource => editingTools.createModule(resource);
  commands.generateTestbench = resource => editingTools.generateTestbench(resource);
  commands.alignCode = () => editingTools.alignCode();
  commands.declareInstanceWires = () => editingTools.declareInstanceWires();
  commands.jumpToMatchingBlock = () => jumpToMatchingBlock(vscode);
  commands.selectMatchingBlock = () => selectMatchingBlock(vscode);
  for(const [name,handler] of Object.entries(commands)) context.subscriptions.push(vscode.commands.registerCommand(`fpgaWorkbench.${name}`,async(...args)=>{try{return await handler(...args);}catch(e){app.report(e);}}));
  context.subscriptions.push(vscode.commands.registerCommand('fpgaWorkbench.runLint',()=>linting.run()),
    vscode.commands.registerCommand('fpgaWorkbench.showLintOutput',()=>linting.showOutput()),
    vscode.commands.registerCommand('fpgaWorkbench.enableLint',()=>linting.setEnabled(true)),
    vscode.commands.registerCommand('fpgaWorkbench.disableLint',()=>linting.setEnabled(false)),
    vscode.commands.registerCommand('fpgaWorkbench.configureLint',()=>linting.configure()),
    vscode.commands.registerCommand('fpgaWorkbench.selectLintTool',()=>linting.selectTool()),
    vscode.commands.registerCommand('fpgaWorkbench.selectManualLintTool',()=>linting.selectManualTool()));
  void app.syncMinimapCommentHeaders().catch(e=>app.output.appendLine(`缩略图标题设置同步失败：${e.message}`));
  app.syncLiveSlangTarget();
  app.publishSlangDiagnostics();
  app.restoring = app.restore().catch(e=>app.report(e));
  return {workbench:app,highlighting,linting,lintView,cursorGuides,controlCenter,encodingGuard,editingTools,hdlCompletion,constraintCompletion,autoCloseBlocks};
}
async function deactivate() {if(active)await active.dispose();}
module.exports={activate,deactivate};
