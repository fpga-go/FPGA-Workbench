'use strict';

const path = require('node:path');

const fileApi = file => /^(?:[a-z]:[\\/]|\\\\)/i.test(file) ? path.win32 : path;
const fileKey = file => {
  const api = fileApi(file), normalized = api.normalize(file);
  return api === path.win32 || process.platform === 'win32' ? normalized.toLowerCase() : normalized;
};
const coordinate = value => Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
const severityOf = value => value === 'error' || value === 'warning' ? value : 'info';

class LintView {
  constructor(vscode) {
    this.vscode = vscode;
    this.disposed = false;
    this.generation = 0;
    this.change = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.change.event;
    this.roots = [];
    this.compilerSnapshot = {enabled: false, status: '已关闭', tool: '自动选择', diagnostics: []};
    this.slangSnapshot = {mode: 'off', scope: 'activeFile', activeFile: '', diagnostics: []};
    this.slangSignature = JSON.stringify(this.slangSnapshot);
    this.view = vscode.window.createTreeView('fpgaWorkbench.lint', {treeDataProvider: this});
    this.update(this.compilerSnapshot);
  }

  item(label, id, kind, children = [], expanded = false) {
    const states = this.vscode.TreeItemCollapsibleState;
    const item = new this.vscode.TreeItem(label, children.length ? expanded ? states.Expanded : states.Collapsed : states.None);
    Object.assign(item, {id, kind, children, generation: this.generation});
    return item;
  }

  icon(severity) {
    const kind = severity === 'error' ? 'error' : severity === 'warning' ? 'warning' : 'info';
    const color = severity === 'error' ? 'problemsErrorIcon.foreground'
      : severity === 'warning' ? 'problemsWarningIcon.foreground' : 'problemsInfoIcon.foreground';
    return new this.vscode.ThemeIcon(kind, new this.vscode.ThemeColor(color));
  }

  buildSlangNode() {
    const {mode, scope, activeFile, diagnostics} = this.slangSnapshot;
    const modeLabel = mode === 'errors' ? '仅错误' : '全部诊断';
    const scopeTag = scope === 'openFiles' ? '已打开文件' : scope === 'project' ? '全工程' : '当前文件';
    const activeBase = activeFile ? fileApi(activeFile).basename(activeFile) : '';
    const switchCmd = {command: 'fpgaWorkbench.configureSlangDiagnostics', title: '切换内置 slang 实时诊断'};
    const switchTip = '点击切换内置实时诊断级别与显示范围（当前文件 / 已打开文件 / 全工程）。';

    if (!diagnostics.length) {
      const zeroText = scope === 'openFiles' ? '已打开文件无问题 ✓' : scope === 'project' ? '全工程无问题 ✓' : '当前文件无问题 ✓';
      const clean = this.item(`内置实时诊断：${zeroText}`, 'lint:slang', 'slang');
      clean.mode = mode;
      clean.scope = scope;
      clean.count = 0;
      clean.contextValue = 'fpgaWorkbench.lintSlang';
      clean.description = scope === 'activeFile' ? `${activeBase || '未打开 HDL'} · ${modeLabel}` : `${modeLabel} · ${scopeTag}`;
      clean.tooltip = switchTip;
      clean.iconPath = new this.vscode.ThemeIcon('pass', new this.vscode.ThemeColor('testing.iconPassed'));
      clean.command = switchCmd;
      return clean;
    }

    const activeIdentity = activeFile ? fileKey(activeFile) : '';
    const sorted = diagnostics.slice().sort((a, b) => {
      const aIdentity = a.file ? fileKey(a.file) : '';
      const bIdentity = b.file ? fileKey(b.file) : '';
      if (activeIdentity) {
        const aActive = aIdentity === activeIdentity ? 0 : 1;
        const bActive = bIdentity === activeIdentity ? 0 : 1;
        if (aActive !== bActive) return aActive - bActive;
      }
      if (aIdentity !== bIdentity) return aIdentity.localeCompare(bIdentity);
      return a.line - b.line || a.column - b.column;
    });

    const children = sorted.map((diagnostic, index) => {
      const {line, column, severity, message} = diagnostic;
      const leaf = this.item(message.replace(/[\r\n]+/g, ' '), `lint:slang:diag:${index}`, 'slang-diagnostic');
      leaf.severity = severity;
      leaf.file = diagnostic.file;
      if (diagnostic.file) {
        const locPrefix = scope === 'activeFile'
          ? `${line + 1}:${column + 1}`
          : `${fileApi(diagnostic.file).basename(diagnostic.file)} ${line + 1}:${column + 1}`;
        leaf.description = diagnostic.code ? `${locPrefix} · ${diagnostic.code}` : locPrefix;
        leaf.tooltip = `${message}\n\n${diagnostic.file}\n第 ${line + 1} 行，第 ${column + 1} 列`;
        const selection = new this.vscode.Range(line, column, line, column + 1);
        leaf.command = {
          command: 'vscode.open',
          title: '打开诊断位置',
          arguments: [this.vscode.Uri.file(diagnostic.file), {selection, preview: true}],
        };
      } else {
        leaf.description = '未定位';
        leaf.tooltip = `${message}\n\n未提供源文件位置。`;
      }
      leaf.iconPath = this.icon(severity);
      return leaf;
    });

    const targetLabel = scope === 'activeFile' ? (activeBase || '当前文件') : scopeTag;
    const hasError = sorted.some(item => item.severity === 'error');
    const group = this.item(`内置实时诊断 · ${targetLabel} (${sorted.length})`, 'lint:slang', 'slang', children, true);
    group.mode = mode;
    group.scope = scope;
    group.count = sorted.length;
    group.contextValue = 'fpgaWorkbench.lintSlang';
    group.description = `${modeLabel} · ${scopeTag}`;
    group.tooltip = switchTip;
    group.iconPath = this.icon(hasError ? 'error' : 'warning');
    group.command = switchCmd;
    return group;
  }

  updateSlang(slangSnapshot = {}) {
    if (this.disposed) return;
    const mode = slangSnapshot.mode === 'errors' || slangSnapshot.mode === 'all' ? slangSnapshot.mode : 'off';
    const scope = ['activeFile', 'openFiles', 'project'].includes(slangSnapshot.scope) ? slangSnapshot.scope : 'activeFile';
    const activeFile = typeof slangSnapshot.activeFile === 'string' ? slangSnapshot.activeFile : '';
    const diagnostics = mode === 'off' ? [] : (slangSnapshot.diagnostics || []).map(item => ({
      file: typeof item?.file === 'string' && item.file ? item.file : '',
      line: coordinate(item?.line),
      column: coordinate(item?.column),
      severity: severityOf(item?.severity),
      code: item?.code !== undefined && item?.code !== '' ? String(item.code) : '',
      message: String(item?.message || '未提供诊断文本。'),
    }));
    const next = {mode, scope, activeFile, diagnostics};
    const sig = JSON.stringify(next);
    if (sig === this.slangSignature) return;
    this.slangSignature = sig;
    this.slangSnapshot = next;
    this.render();
  }

  update(snapshot = {}) {
    if (this.disposed) return;
    this.compilerSnapshot = {
      ...snapshot,
      diagnostics: (snapshot.diagnostics || []).map(item => ({
        ...item,
        message: String(item?.message || '未提供诊断文本。'),
        severity: severityOf(item?.severity),
      })),
    };
    this.render();
  }

  render() {
    if (this.disposed) return;
    ++this.generation;
    const snapshot = this.compilerSnapshot || {};
    const enabled = snapshot.enabled === true;
    const status = this.item('状态', 'lint:status', 'status');
    status.description = snapshot.status || (enabled ? '就绪' : '已关闭');
    status.tooltip = '点击切换语法检查开关。';
    status.iconPath = snapshot.unavailable ? this.icon('warning') : new this.vscode.ThemeIcon(enabled ? 'checklist' : 'circle-slash');
    status.command = {command: 'fpgaWorkbench.configureLint', title: '语法检查开关与工具'};
    const tool = this.item('工具', 'lint:tool', 'tool');
    tool.description = snapshot.tool || '自动选择';
    tool.tooltip = snapshot.toolPath ? `${tool.description}\n${snapshot.toolPath}` : '点击选择语法检查工具。';
    tool.iconPath = new this.vscode.ThemeIcon('tools');
    tool.command = {command: 'fpgaWorkbench.selectLintTool', title: '选择语法检查工具'};
    const diagnostics = (snapshot.diagnostics || []).map(item => ({...item, severity: severityOf(item.severity)}));
    const groups = ['error', 'warning', 'info'].filter(severity => severity !== 'info' || diagnostics.some(item => item.severity === 'info')).map(severity => {
      const items = diagnostics.filter(item => item.severity === severity);
      const files = new Map();
      for (const diagnostic of items) {
        const file = typeof diagnostic.file === 'string' && diagnostic.file ? diagnostic.file : '';
        const identity = file ? fileKey(file) : 'unlocated';
        if (!files.has(identity)) files.set(identity, {file, diagnostics: []});
        files.get(identity).diagnostics.push(diagnostic);
      }
      const children = [...files.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([identity, file]) => {
        const fileId = `lint:${severity}:file:${identity}`;
        const leaves = file.diagnostics.slice().sort((a, b) => coordinate(a.line) - coordinate(b.line) || coordinate(a.column) - coordinate(b.column)).map((diagnostic, index) => {
          const line = coordinate(diagnostic.line), column = coordinate(diagnostic.column);
          const message = String(diagnostic.message || '未提供诊断文本。');
          const leaf = this.item(message.replace(/[\r\n]+/g, ' '), `${fileId}:${index}`, 'diagnostic');
          leaf.severity = severity;
          leaf.description = file.file ? `${line + 1}:${column + 1}${diagnostic.code ? ` · ${diagnostic.code}` : ''}` : '未定位';
          leaf.tooltip = file.file ? `${message}\n\n${file.file}\n第 ${line + 1} 行，第 ${column + 1} 列` : `${message}\n\n未提供源文件位置。`;
          leaf.iconPath = this.icon(severity);
          if (file.file) {
            const selection = new this.vscode.Range(line, column, line, column + 1);
            leaf.command = {command: 'vscode.open', title: '打开诊断位置',
              arguments: [this.vscode.Uri.file(file.file), {selection, preview: true}]};
          }
          return leaf;
        });
        const node = this.item(file.file ? fileApi(file.file).basename(file.file) : '未定位', fileId, 'file', leaves, true);
        node.severity = severity;
        node.file = file.file;
        node.description = String(leaves.length);
        node.tooltip = file.file || '未提供源文件位置。';
        if (file.file) node.resourceUri = this.vscode.Uri.file(file.file);
        node.iconPath = new this.vscode.ThemeIcon('file-code');
        return node;
      });
      const label = severity === 'error' ? '错误' : severity === 'warning' ? '警告' : '信息';
      const group = this.item(`${label} (${items.length})`, `lint:${severity}`, 'severity', children, severity === 'error');
      group.severity = severity;
      group.count = items.length;
      group.iconPath = this.icon(severity);
      return group;
    });
    const slangRoots = this.slangSnapshot.mode !== 'off' ? [this.buildSlangNode()] : [];
    this.roots = [...slangRoots, status, tool, ...groups];
    this.change.fire(undefined);
  }

  getTreeItem(element) { return element; }
  getChildren(element) {
    if (this.disposed) return [];
    return element ? element.generation === this.generation ? element.children || [] : [] : this.roots;
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.roots = [];
    this.view.dispose();
    this.change.dispose();
  }
}

module.exports = {LintView};
