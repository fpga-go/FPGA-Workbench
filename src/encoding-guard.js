'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const FPGA_ENCODING_LANGUAGES = Object.freeze([
  'verilog',
  'systemverilog',
  'vhdl',
  'xdc',
  'sdc',
  'pdc',
  'lpf',
  'tcl',
  'qsf',
  'cst',
]);

const FPGA_ENCODING_LANGUAGE_SET = new Set(FPGA_ENCODING_LANGUAGES);
const FPGA_ENCODING_EXT_RE = /\.(?:v|sv|vh|svh|vhd|vhdl|xdc|sdc|pdc|lpf|tcl|qsf|cst)$/i;
const VIVADO_VERSION_RE = /(?<!\d)(20\d{2})\.(\d+)(?:\.\d+)?(?!\d)/;

const UTF8_FATAL_DECODER = new TextDecoder('utf-8', { fatal: true });
const GB18030_DECODER = new TextDecoder('gb18030');

const ACTION_ENABLE_AUTO_GUESS = '开启中文编码自动识别';
const ACTION_SHOW_ADVICE = '查看编码建议';
const ACTION_CHANGE_ENCODING = '更改当前文件编码';

const DISK_ENCODING_LABELS = Object.freeze({
  ascii: '纯英文/ASCII（兼容 UTF-8 与 GB2312）',
  'utf-8': 'UTF-8（无 BOM）',
  'utf-8-bom': 'UTF-8（含 BOM）',
  gb18030: 'GB2312 / GBK / GB18030 中文编码',
  'utf-16le': 'UTF-16 LE',
  'utf-16be': 'UTF-16 BE',
});

let cachedGbkEncodeMap = null;

function parseVivadoVersion(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  const match = VIVADO_VERSION_RE.exec(raw);
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  if (!Number.isInteger(year) || !Number.isInteger(minor)) return null;
  return { year, minor };
}

function recommendedEncodingForProject(project) {
  const type = project?.projectType;
  const isVivadoCandidate = !type || type === 'vivado';
  const parsed = isVivadoCandidate ? parseVivadoVersion(project?.vivadoVersion) : null;
  if (parsed) {
    if (parsed.year < 2024 || (parsed.year === 2024 && parsed.minor < 2)) {
      return {
        encoding: 'gb2312',
        label: 'GB2312',
        isLegacyVivado: true,
        reason: 'Vivado 2024.2 以前版本内置编辑器默认使用 GB2312 中文编码',
      };
    }
    return {
      encoding: 'utf-8',
      label: 'UTF-8',
      isLegacyVivado: false,
      reason: 'Vivado 2024.2 及以后版本默认使用 UTF-8 编码',
    };
  }
  return {
    encoding: 'utf-8',
    label: 'UTF-8',
    isLegacyVivado: false,
    reason: '通用 UTF-8（无 BOM）编码',
  };
}

function inspectBufferEncoding(buffer) {
  if (!buffer) return 'ascii';
  const bytes = buffer instanceof Uint8Array ? buffer : Buffer.from(buffer);
  if (bytes.length === 0) return 'ascii';
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return 'utf-8-bom';
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return 'utf-16le';
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return 'utf-16be';
  }
  let hasHighByte = false;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] >= 0x80) {
      hasHighByte = true;
      break;
    }
  }
  if (!hasHighByte) return 'ascii';
  try {
    UTF8_FATAL_DECODER.decode(bytes);
    return 'utf-8';
  } catch {
    return 'gb18030';
  }
}

function getGbkEncodeMap() {
  if (cachedGbkEncodeMap) return cachedGbkEncodeMap;
  const totalPairs = 126 * 190; // lead 0x81..0xFE (126) * trail 0x40..0xFE excl 0x7F (190) = 23,940
  const table = Buffer.allocUnsafe(totalPairs * 3);
  const pairs = new Array(totalPairs);
  let index = 0;

  const pushPair = (lead, trail) => {
    const offset = index * 3;
    table[offset] = lead;
    table[offset + 1] = trail;
    table[offset + 2] = 0x00;
    pairs[index] = [lead, trail];
    index++;
  };

  // Populate standard GB2312 range (0xA1..0xF7, 0xA1..0xFE) first so shared codepoints get canonical GB2312 bytes.
  for (let lead = 0xa1; lead <= 0xf7; lead++) {
    for (let trail = 0xa1; trail <= 0xfe; trail++) {
      pushPair(lead, trail);
    }
  }
  for (let lead = 0x81; lead <= 0xfe; lead++) {
    for (let trail = 0x40; trail <= 0xfe; trail++) {
      if (trail === 0x7f) continue;
      if (lead >= 0xa1 && lead <= 0xf7 && trail >= 0xa1 && trail <= 0xfe) continue;
      pushPair(lead, trail);
    }
  }

  const decoded = GB18030_DECODER.decode(table);
  const parts = decoded.split('\0');
  const map = new Map();
  for (let i = 0; i < pairs.length; i++) {
    const ch = parts[i];
    if (ch && ch.length === 1 && ch !== '\uFFFD' && ch.charCodeAt(0) >= 0x80 && !map.has(ch)) {
      map.set(ch, pairs[i]);
    }
  }
  cachedGbkEncodeMap = map;
  return map;
}

function formatBadChar(ch) {
  if (ch === '\uFFFD') return 'U+FFFD(乱码替代符)';
  const hex = ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
  return `"${ch}"(U+${hex})`;
}

function encodeText(text, targetEncoding = 'utf-8') {
  const str = String(text ?? '');
  const normalized = String(targetEncoding || 'utf-8').trim().toLowerCase().replace(/[_\s]+/g, '-');

  if (normalized === 'utf-8' || normalized === 'utf8') {
    return Buffer.from(str, 'utf8');
  }
  if (normalized === 'utf-8-bom' || normalized === 'utf8-bom') {
    return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(str, 'utf8')]);
  }
  if (normalized === 'ascii') {
    const bad = [];
    const seen = new Set();
    for (const ch of str) {
      if (ch.codePointAt(0) >= 0x80 && !seen.has(ch)) {
        seen.add(ch);
        bad.push(ch);
      }
    }
    if (bad.length > 0) {
      throw new Error(`编码 ${targetEncoding} 无法表示非 ASCII 字符：${bad.slice(0, 8).map(formatBadChar).join('、')}`);
    }
    return Buffer.from(str, 'ascii');
  }
  if (
    normalized === 'gb2312' ||
    normalized === 'gbk' ||
    normalized === 'gb18030' ||
    normalized === 'cp936' ||
    normalized === 'euc-cn'
  ) {
    const map = getGbkEncodeMap();
    const bytes = [];
    const bad = [];
    const seen = new Set();
    for (const ch of str) {
      const cp = ch.codePointAt(0);
      if (cp < 0x80) {
        bytes.push(cp);
        continue;
      }
      const pair = map.get(ch);
      if (pair) {
        bytes.push(pair[0], pair[1]);
        continue;
      }
      if (!seen.has(ch)) {
        seen.add(ch);
        bad.push(ch);
      }
    }
    if (bad.length > 0) {
      throw new Error(
        `编码 ${targetEncoding} 无法表示字符：${bad.slice(0, 8).map(formatBadChar).join('、')}`
      );
    }
    return Buffer.from(bytes);
  }
  throw new Error(`不支持的目标编码：${targetEncoding}`);
}

class EncodingGuard {
  constructor(vscode, getProject, options = {}) {
    this.vscode = vscode;
    this.getProject = typeof getProject === 'function' ? getProject : () => undefined;
    this.readFile = options.readFile || (filePath => fs.readFile(filePath));
    this.onError = options.onError || (() => {});
    this.warnedUris = new Set();
    this.disposed = false;
    this.subscriptions = [];

    if (vscode?.workspace?.onDidOpenTextDocument) {
      const sub = vscode.workspace.onDidOpenTextDocument(doc => {
        void this.inspectDocument(doc, { onSave: false }).catch(err => this.onError(err));
      });
      if (sub) this.subscriptions.push(sub);
    }
    if (vscode?.window?.onDidChangeActiveTextEditor) {
      const sub = vscode.window.onDidChangeActiveTextEditor(editor => {
        if (editor?.document) {
          void this.inspectDocument(editor.document, { onSave: false }).catch(err => this.onError(err));
        }
      });
      if (sub) this.subscriptions.push(sub);
    }
    if (vscode?.workspace?.onWillSaveTextDocument) {
      const sub = vscode.workspace.onWillSaveTextDocument(event => {
        const doc = event?.document || event;
        if (doc) {
          void this.inspectDocument(doc, { onSave: true }).catch(err => this.onError(err));
        }
      });
      if (sub) this.subscriptions.push(sub);
    }
  }

  config() {
    return this.vscode?.workspace?.getConfiguration?.('fpgaWorkbench');
  }

  isGuardEnabled() {
    const cfg = this.config();
    return typeof cfg?.get === 'function' ? cfg.get('encoding.guard', true) !== false : true;
  }

  isFpgaDocument(document) {
    if (!document?.uri || document.uri.scheme !== 'file' || typeof document.uri.fsPath !== 'string' || !document.uri.fsPath) {
      return false;
    }
    const lang = String(document.languageId || '').toLowerCase();
    return FPGA_ENCODING_LANGUAGE_SET.has(lang) || FPGA_ENCODING_EXT_RE.test(document.uri.fsPath);
  }

  uriKey(document) {
    if (typeof document?.uri?.toString === 'function') {
      const str = document.uri.toString();
      if (str && str !== '[object Object]') return str;
    }
    const fsPath = String(document?.uri?.fsPath || '');
    return process.platform === 'win32' ? fsPath.toLowerCase() : fsPath;
  }

  async inspectDocument(document, { onSave = false } = {}) {
    if (this.disposed || !this.isGuardEnabled() || !this.isFpgaDocument(document)) {
      return false;
    }
    const text = typeof document.getText === 'function' ? document.getText() : '';
    if (!text.includes('\uFFFD')) {
      return false;
    }
    const key = this.uriKey(document);
    if (!onSave && this.warnedUris.has(key)) {
      return false;
    }

    let buf;
    try {
      buf = await this.readFile(document.uri.fsPath);
    } catch {
      return false;
    }
    if (this.disposed) return false;
    if (!onSave && this.warnedUris.has(key)) {
      return false;
    }

    const diskEncoding = inspectBufferEncoding(buf);
    if (diskEncoding !== 'gb18030') {
      return false;
    }

    this.warnedUris.add(key);
    const fileName = path.basename(document.uri.fsPath);
    const rec = recommendedEncodingForProject(this.getProject?.());
    const message = onSave
      ? `检测到“${fileName}”磁盘编码为 GB2312/GBK，当前包含“\uFFFD”乱码替代符，直接保存会损坏中文注释！当前工程推荐编码：${rec.label}（${rec.reason}）。`
      : `检测到“${fileName}”磁盘编码为 GB2312/GBK，当前按 UTF-8 打开出现了“\uFFFD”中文乱码。当前工程推荐编码：${rec.label}（${rec.reason}）。`;

    const warnFn = this.vscode?.window?.showWarningMessage || this.vscode?.window?.showInformationMessage;
    if (typeof warnFn !== 'function') return true;

    const choice = await warnFn.call(
      this.vscode.window,
      message,
      ACTION_ENABLE_AUTO_GUESS,
      ACTION_SHOW_ADVICE
    );
    if (this.disposed) return true;

    if (choice === ACTION_ENABLE_AUTO_GUESS) {
      await this.enableAutoGuessEncoding();
      await this.vscode?.commands?.executeCommand?.('workbench.action.editor.changeEncoding');
    } else if (choice === ACTION_SHOW_ADVICE) {
      await this.showEncodingAdvice();
    }
    return true;
  }

  async enableAutoGuessEncoding() {
    if (this.disposed) return false;
    const target = this.vscode?.ConfigurationTarget?.Global ?? 1;
    for (const languageId of FPGA_ENCODING_LANGUAGES) {
      if (this.disposed) return false;
      const langCfg = this.vscode?.workspace?.getConfiguration?.('files', { languageId });
      if (typeof langCfg?.update === 'function') {
        await langCfg.update('autoGuessEncoding', true, target, true);
      }
    }
    this.vscode?.window?.showInformationMessage?.(
      '已为 FPGA 源码与约束语言开启中文编码自动识别（files.autoGuessEncoding）。可在编码菜单中选择“通过编码重新打开 -> Simplified Chinese (GB18030 / GB2312)”。'
    );
    return true;
  }

  async showEncodingAdvice() {
    if (this.disposed) return undefined;
    const project = this.getProject?.();
    const rec = recommendedEncodingForProject(project);
    const type = project?.projectType;
    const vivadoParsed = (!type || type === 'vivado') ? parseVivadoVersion(project?.vivadoVersion) : null;

    const parts = [];
    const activeDoc = this.vscode?.window?.activeTextEditor?.document;
    let diskEncoding = null;
    if (activeDoc?.uri?.scheme === 'file' && activeDoc.uri.fsPath) {
      const fileName = path.basename(activeDoc.uri.fsPath);
      try {
        const buf = await this.readFile(activeDoc.uri.fsPath);
        diskEncoding = inspectBufferEncoding(buf);
        const label = DISK_ENCODING_LABELS[diskEncoding] || diskEncoding;
        const hasMojibake = typeof activeDoc.getText === 'function' && activeDoc.getText().includes('\uFFFD');
        parts.push(
          `当前文件“${fileName}”磁盘编码：${label}${hasMojibake ? '（当前编辑器存在“\uFFFD”乱码，请通过 GB18030/GB2312 重新打开后再保存）' : ''}。`
        );
      } catch {
        parts.push(`当前文件“${fileName}”尚未写入磁盘。`);
      }
    }

    if (vivadoParsed) {
      parts.push(
        `当前工程：${project?.name || 'Vivado 工程'}（Vivado ${vivadoParsed.year}.${vivadoParsed.minor}），推荐编码：${rec.label}（${rec.reason}）。`
      );
    } else if (project?.name) {
      parts.push(`当前工程：${project.name}，推荐编码：${rec.label}（${rec.reason}）。`);
    } else {
      parts.push(`当前未加载 Vivado 工程，默认推荐编码：${rec.label}（${rec.reason}）。`);
    }
    parts.push('Vivado 版本分界规则：Vivado < 2024.2 默认使用 GB2312，Vivado >= 2024.2 默认使用 UTF-8。');

    const summary = parts.join(' ');
    const choice = await this.vscode?.window?.showInformationMessage?.(
      summary,
      ACTION_ENABLE_AUTO_GUESS,
      ACTION_CHANGE_ENCODING
    );
    if (this.disposed) return { diskEncoding, recommendation: rec, choice: undefined };

    if (choice === ACTION_ENABLE_AUTO_GUESS) {
      await this.enableAutoGuessEncoding();
    } else if (choice === ACTION_CHANGE_ENCODING) {
      await this.vscode?.commands?.executeCommand?.('workbench.action.editor.changeEncoding');
    }
    return { diskEncoding, recommendation: rec, choice };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const sub of this.subscriptions.splice(0)) {
      sub?.dispose?.();
    }
    this.warnedUris.clear();
  }
}

module.exports = {
  FPGA_ENCODING_LANGUAGES,
  parseVivadoVersion,
  recommendedEncodingForProject,
  inspectBufferEncoding,
  encodeText,
  EncodingGuard,
};
