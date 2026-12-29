'use strict';

const FPGA_CURSOR_LANGUAGES = Object.freeze([
  'verilog',
  'systemverilog',
  'vhdl',
  'xdc',
  'sdc',
  'pdc',
  'lpf',
  'tcl'
]);

const EXTRA_FPGA_CURSOR_LANGUAGES = new Set(['qsf', 'cst']);

const CURSOR_STYLES = Object.freeze(['block', 'crosshair', 'line']);
const CURSOR_SHAPES = Object.freeze(['inherit', 'block', 'outline']);
const CURSOR_SCOPES = Object.freeze(['fpga', 'all']);
const CURSOR_CONFIG_KEYS = Object.freeze([
  'enabled',
  'cursorStyle',
  'horizontal',
  'vertical',
  'style',
  'scope',
  'inlinePosition',
  'statusBar',
  'color',
  'colorColumns',
  'colorColumnColor'
]);

const EXCLUDED_SCHEMES = new Set([
  'output',
  'debug',
  'vscode-terminal',
  'walkThrough',
  'walkThroughSnippet'
]);

const STYLE_LABELS = Object.freeze({
  block: '经典色块',
  crosshair: '十字准星',
  line: '纯细线'
});

const CURSOR_SHAPE_LABELS = Object.freeze({
  inherit: '保持原生竖线光标',
  block: '实心小方框',
  outline: '空心小方框'
});

const INLINE_POSITION_MARGIN = '0 0 0 2.5ch';
const MAX_COLOR_COLUMN = 1000;
const MAX_COLOR_COLUMN_COUNT = 32;

const DEFAULT_CURSOR_COLORS = Object.freeze({
  light: Object.freeze({
    line: 'rgba(0, 122, 204, 0.52)',
    crosshairBg: 'rgba(0, 122, 204, 0.07)',
    blockLineBg: 'rgba(0, 122, 204, 0.11)',
    blockColBg: 'rgba(0, 122, 204, 0.15)'
  }),
  dark: Object.freeze({
    line: 'rgba(56, 189, 248, 0.50)',
    crosshairBg: 'rgba(56, 189, 248, 0.08)',
    blockLineBg: 'rgba(56, 189, 248, 0.13)',
    blockColBg: 'rgba(56, 189, 248, 0.18)'
  })
});

const DEFAULT_COLOR_COLUMN_COLORS = Object.freeze({
  light: 'rgba(15, 23, 42, 0.09)',
  dark: 'rgba(15, 23, 42, 0.52)'
});

const COLOR_COLUMN_PRESETS = Object.freeze([
  Object.freeze({
    id: 'off',
    columns: Object.freeze([]),
    label: '$(circle-slash) 关闭固定列分块',
    hint: '清除所有固定列暗色参考带 ([])'
  }),
  Object.freeze({
    id: '80-120',
    columns: Object.freeze([80, 120]),
    label: '$(layout-panel-right) 80 / 120 列（单行超宽警戒列）',
    hint: '标记第 80 列与第 120 列宽度边界'
  }),
  Object.freeze({
    id: 'rtl',
    columns: Object.freeze([16, 32, 56, 80]),
    label: '$(symbol-ruler) 16 / 32 / 56 / 80 列（RTL 端口与注释对齐分块）',
    hint: '按方向/位宽、信号名、行尾注释三段对齐代码列'
  }),
  Object.freeze({
    id: 'even20',
    columns: Object.freeze([20, 40, 60, 80, 100]),
    label: '$(list-ordered) 20 / 40 / 60 / 80 / 100 列（等距 20 列分块）',
    hint: '仿 Vim 等距暗色纵向标尺带'
  })
]);

const PAST_END_TEXT_DECORATION = 'none; display: inline-block; vertical-align: top; pointer-events: none;';

function formatAlpha(value) {
  const clamped = Math.max(0, Math.min(1, value));
  return Number(clamped.toFixed(3)).toString();
}

function rgba(r, g, b, a) {
  return `rgba(${r}, ${g}, ${b}, ${formatAlpha(a)})`;
}

function parseHexColor(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(trimmed);
  if (!match) return null;
  const hex = match[1];
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const hasExplicitAlpha = match[2] !== undefined;
  const a = hasExplicitAlpha ? Number.parseInt(match[2], 16) / 255 : 1;
  return { r, g, b, a, hasExplicitAlpha };
}

function resolveCursorColors(customColor = '') {
  const parsed = parseHexColor(customColor);
  if (!parsed) return DEFAULT_CURSOR_COLORS;
  const { r, g, b, a, hasExplicitAlpha } = parsed;
  return Object.freeze({
    light: Object.freeze({
      line: rgba(r, g, b, hasExplicitAlpha ? a : 0.58),
      crosshairBg: rgba(r, g, b, 0.08 * a),
      blockLineBg: rgba(r, g, b, 0.13 * a),
      blockColBg: rgba(r, g, b, 0.17 * a)
    }),
    dark: Object.freeze({
      line: rgba(r, g, b, hasExplicitAlpha ? a : 0.62),
      crosshairBg: rgba(r, g, b, 0.10 * a),
      blockLineBg: rgba(r, g, b, 0.15 * a),
      blockColBg: rgba(r, g, b, 0.20 * a)
    })
  });
}

function resolveColorColumnColors(customColor = '') {
  const parsed = parseHexColor(customColor);
  if (!parsed) return DEFAULT_COLOR_COLUMN_COLORS;
  const { r, g, b, a, hasExplicitAlpha } = parsed;
  return Object.freeze({
    light: rgba(r, g, b, hasExplicitAlpha ? a : 0.16),
    dark: rgba(r, g, b, hasExplicitAlpha ? a : 0.42)
  });
}

function normalizeColorColumns(input, maxCol = MAX_COLOR_COLUMN, maxCount = MAX_COLOR_COLUMN_COUNT) {
  let rawList;
  if (Array.isArray(input)) {
    rawList = input;
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    rawList = trimmed ? trimmed.split(/[,，\s]+/) : [];
  } else {
    return [];
  }
  const seen = new Set();
  for (const item of rawList) {
    const num = typeof item === 'number' ? item : (typeof item === 'string' && /^\d+$/.test(item.trim()) ? Number(item.trim()) : NaN);
    if (Number.isInteger(num) && num >= 1 && num <= maxCol) {
      seen.add(num);
    }
  }
  return [...seen].sort((a, b) => a - b).slice(0, maxCount);
}

function validateColorColumnsInput(raw, maxCol = 500) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/[,，\s]+/).filter(Boolean);
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      return `请输入 1 到 ${maxCol} 之间的正整数列号，多个列号用逗号或空格分隔`;
    }
    const num = Number(part);
    if (!Number.isInteger(num) || num < 1 || num > maxCol) {
      return `列号 ${part} 超出范围，请输入 1 到 ${maxCol} 之间的正整数`;
    }
  }
  return null;
}

function isCombiningOrZeroWidth(cp) {
  if (cp < 0x20 || (cp >= 0x7F && cp < 0xA0)) return true;
  if (cp >= 0x0300 && cp <= 0x036F) return true;
  if (cp >= 0x0483 && cp <= 0x0489) return true;
  if (cp >= 0x0591 && cp <= 0x05BD) return true;
  if (cp === 0x05BF || cp === 0x05C1 || cp === 0x05C2 || cp === 0x05C4 || cp === 0x05C5 || cp === 0x05C7) return true;
  if ((cp >= 0x0610 && cp <= 0x061A) || (cp >= 0x064B && cp <= 0x065F) || cp === 0x0670) return true;
  if (cp >= 0x1AB0 && cp <= 0x1AFF) return true;
  if (cp >= 0x1DC0 && cp <= 0x1DFF) return true;
  if (cp >= 0x200B && cp <= 0x200F) return true;
  if (cp >= 0x202A && cp <= 0x202E) return true;
  if (cp >= 0x2060 && cp <= 0x2064) return true;
  if (cp >= 0x20D0 && cp <= 0x20FF) return true;
  if (cp === 0x3099 || cp === 0x309A) return true;
  if (cp >= 0xFE00 && cp <= 0xFE0F) return true;
  if (cp >= 0xFE20 && cp <= 0xFE2F) return true;
  if (cp === 0xFEFF) return true;
  if (cp >= 0xE0100 && cp <= 0xE01EF) return true;
  return false;
}

function isEastAsianWide(cp) {
  if (cp >= 0x1100 && cp <= 0x115F) return true;
  if (cp === 0x231A || cp === 0x231B || cp === 0x2329 || cp === 0x232A) return true;
  if ((cp >= 0x23E9 && cp <= 0x23F3) || (cp >= 0x23F8 && cp <= 0x23FA)) return true;
  if (cp === 0x25FD || cp === 0x25FE) return true;
  if (
    cp === 0x2614 || cp === 0x2615 ||
    (cp >= 0x2648 && cp <= 0x2653) ||
    cp === 0x267F || cp === 0x2693 || cp === 0x26A1 ||
    cp === 0x26AA || cp === 0x26AB || cp === 0x26BD || cp === 0x26BE ||
    cp === 0x26C4 || cp === 0x26C5 || cp === 0x26CE || cp === 0x26D4 ||
    cp === 0x26EA || cp === 0x26F2 || cp === 0x26F3 || cp === 0x26F5 ||
    cp === 0x26FA || cp === 0x26FD
  ) return true;
  if (
    cp === 0x2705 || cp === 0x270A || cp === 0x270B || cp === 0x2728 ||
    cp === 0x274C || cp === 0x274E || (cp >= 0x2753 && cp <= 0x2755) ||
    cp === 0x2757 || (cp >= 0x2795 && cp <= 0x2797) || cp === 0x27B0 ||
    cp === 0x27BF || cp === 0x2B1B || cp === 0x2B1C || cp === 0x2B50 || cp === 0x2B55
  ) return true;
  if (cp >= 0x2E80 && cp <= 0x303F) return true;
  if (cp >= 0x3040 && cp <= 0x33FF) return true;
  if (cp >= 0x3400 && cp <= 0x4DBF) return true;
  if (cp >= 0x4E00 && cp <= 0xA4CF) return true;
  if (cp >= 0xA960 && cp <= 0xA97F) return true;
  if (cp >= 0xAC00 && cp <= 0xD7A3) return true;
  if (cp >= 0xF900 && cp <= 0xFAFF) return true;
  if (cp >= 0xFE10 && cp <= 0xFE19) return true;
  if (cp >= 0xFE30 && cp <= 0xFE6F) return true;
  if (cp >= 0xFF01 && cp <= 0xFF60) return true;
  if (cp >= 0xFFE0 && cp <= 0xFFE6) return true;
  if (
    cp === 0x1F004 || cp === 0x1F0CF || cp === 0x1F18E ||
    (cp >= 0x1F191 && cp <= 0x1F19A) ||
    (cp >= 0x1F200 && cp <= 0x1F251) ||
    (cp >= 0x1F300 && cp <= 0x1FBFF)
  ) return true;
  if (cp >= 0x20000 && cp <= 0x3FFFD) return true;
  return false;
}

function charVisualWidth(codePoint) {
  const cp = typeof codePoint === 'string' ? codePoint.codePointAt(0) : codePoint;
  if (!Number.isInteger(cp) || cp < 0) return 0;
  if (cp >= 0x20 && cp < 0x7F) return 1;
  if (isCombiningOrZeroWidth(cp)) return 0;
  if (isEastAsianWide(cp)) return 2;
  return 1;
}

function normalizeTabSize(tabSize) {
  const n = Number(tabSize);
  return Number.isInteger(n) && n > 0 ? n : 4;
}

function visualColumnAt(lineText, charIndex, tabSize = 4) {
  const text = String(lineText ?? '');
  const tab = normalizeTabSize(tabSize);
  const limit = Math.max(0, Math.min(text.length, Number.isFinite(charIndex) ? Math.floor(charIndex) : 0));
  let col = 0;
  let i = 0;
  while (i < limit) {
    const cp = text.codePointAt(i);
    if (cp === 0x0D || cp === 0x0A) break;
    const step = cp > 0xFFFF ? 2 : 1;
    if (cp === 0x09) {
      col += tab - (col % tab);
    } else {
      col += charVisualWidth(cp);
    }
    i += step;
  }
  return col;
}

function columnTargetForLine(lineText, targetVisualCol, tabSize = 4) {
  const text = String(lineText ?? '');
  const tab = normalizeTabSize(tabSize);
  const target = Math.max(0, Number.isFinite(targetVisualCol) ? Math.floor(targetVisualCol) : 0);
  let col = 0;
  let i = 0;
  const len = text.length;
  while (i < len) {
    const cp = text.codePointAt(i);
    if (cp === 0x0D || cp === 0x0A) break;
    const step = cp > 0xFFFF ? 2 : 1;
    const width = cp === 0x09 ? (tab - (col % tab)) : charVisualWidth(cp);
    const nextCol = col + width;
    if (width > 0 && target < nextCol) {
      let nextIndex = i + step;
      while (nextIndex < len) {
        const nextCp = text.codePointAt(nextIndex);
        if (nextCp === 0x0D || nextCp === 0x0A || nextCp === 0x09 || charVisualWidth(nextCp) > 0) break;
        nextIndex += nextCp > 0xFFFF ? 2 : 1;
      }
      return {
        kind: 'inLine',
        inLine: true,
        pastEnd: false,
        index: i,
        nextIndex,
        visualCol: col,
        nextVisualCol: nextCol,
        offsetCols: target - col,
        lineLen: len
      };
    }
    col = nextCol;
    i += step;
  }
  return {
    kind: 'pastEnd',
    inLine: false,
    pastEnd: true,
    lineLen: i,
    endVisualCol: col,
    gapCols: Math.max(0, target - col)
  };
}

/**
 * Plans sequential inline `after` blocks past the end of a short/empty line so
 * multiple columns (e.g. [16, 32, 56, 80] plus an optional moving cursor column)
 * align to their exact visual columns without cumulative horizontal drift.
 *
 * Each entry in `pastEndItems` has `{ targetCol, kind, isThinPx }`, where `targetCol`
 * is 0-based visual column >= `endVisualCol`. A `1ch` block advances the virtual
 * horizontal cursor by `+1` column (`targetCol + 1`), while a `1px` hairline uses
 * `margin-right: -1px` so it consumes `0ch` and leaves the virtual cursor at `targetCol`.
 */
function planSequentialPastEndItems(endVisualCol, pastEndItems) {
  if (!Array.isArray(pastEndItems) || !pastEndItems.length) return [];
  const sorted = [...pastEndItems].sort((a, b) => {
    if (a.targetCol !== b.targetCol) return a.targetCol - b.targetCol;
    // Prefer active moving cursor over fixed colorColumn when both land on the exact same column
    return (a.kind === 'cursor' ? 0 : 1) - (b.kind === 'cursor' ? 0 : 1);
  });

  const planned = [];
  let virtualCol = Math.max(0, endVisualCol);
  let lastTargetCol = -1;

  for (const item of sorted) {
    if (item.targetCol === lastTargetCol) continue;
    if (item.targetCol < virtualCol) continue;
    const deltaCols = item.targetCol - virtualCol;
    const isThinPx = Boolean(item.isThinPx);
    const margin = isThinPx
      ? (planned.length < sorted.length - 1 ? `0 -1px 0 ${deltaCols}ch` : `0 0 0 ${deltaCols}ch`)
      : `0 0 0 ${deltaCols}ch`;
    planned.push({
      ...item,
      deltaCols,
      margin,
      width: isThinPx ? '1px' : '1ch',
      contentText: isThinPx ? '\u200b' : (item.kind === 'colorColumn' ? '\u00a0' : '\u200b')
    });
    virtualCol = item.targetCol + (isThinPx ? 0 : 1);
    lastTargetCol = item.targetCol;
  }
  return planned;
}

/**
 * Pure helper computing both in-line character ranges and sequential past-end `1ch`
 * delta blocks for 1-based `colorColumns` (e.g. `[16, 32, 56, 80]`) on a single line.
 */
function computeColorColumnTargetsForLine(lineText, colorColumns, tabSize = 4) {
  const cols = normalizeColorColumns(colorColumns);
  if (!cols.length) return { inLine: [], pastEnd: [], lineLen: String(lineText ?? '').length, endVisualCol: 0 };
  const inLine = [];
  const rawPastEnd = [];
  let endVisualCol = 0;
  let lineLen = 0;

  for (const col1 of cols) {
    const targetVisualCol = col1 - 1;
    const target = columnTargetForLine(lineText, targetVisualCol, tabSize);
    if (target.inLine) {
      inLine.push({
        column: col1,
        targetCol: targetVisualCol,
        index: target.index,
        nextIndex: target.nextIndex
      });
    } else {
      endVisualCol = target.endVisualCol;
      lineLen = target.lineLen;
      rawPastEnd.push({
        column: col1,
        targetCol: targetVisualCol,
        kind: 'colorColumn',
        isThinPx: false
      });
    }
  }

  const pastEnd = planSequentialPastEndItems(endVisualCol, rawPastEnd);
  return { inLine, pastEnd, lineLen, endVisualCol };
}

function collectViewportLines(visibleRanges, lineCount, padding = 15) {
  if (!Number.isInteger(lineCount) || lineCount <= 0) return [];
  const maxLine = lineCount - 1;
  const pad = Number.isInteger(padding) && padding >= 0 ? padding : 15;
  const ranges = Array.isArray(visibleRanges) && visibleRanges.length
    ? visibleRanges
    : [{ start: { line: 0 }, end: { line: Math.min(maxLine, 50) } }];
  const intervals = ranges
    .map(range => [
      Math.max(0, Math.min(maxLine, (range.start?.line ?? 0) - pad)),
      Math.max(0, Math.min(maxLine, (range.end?.line ?? 0) + pad))
    ])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const [start, end] of intervals) {
    const prev = merged[merged.length - 1];
    if (prev && start <= prev[1] + 1) {
      if (end > prev[1]) prev[1] = end;
    } else {
      merged.push([start, end]);
    }
  }
  const lines = [];
  for (const [start, end] of merged) {
    for (let line = start; line <= end; line++) lines.push(line);
  }
  return lines;
}

function doesEntireFileFitViewport(visibleRanges, lineCount) {
  if (lineCount <= 1) return true;
  if (!Array.isArray(visibleRanges) || !visibleRanges.length) return false;
  let minLine = Infinity;
  let maxLine = -Infinity;
  for (const range of visibleRanges) {
    const s = range?.start?.line;
    const e = range?.end?.line;
    if (typeof s === 'number' && s < minLine) minLine = s;
    if (typeof e === 'number' && e > maxLine) maxLine = e;
  }
  return minLine <= 0 && maxLine >= lineCount - 1;
}

function formatRulerText({
  line = 1,
  column = 1,
  lineCount = 1,
  enabled = true,
  allVisible,
  visibleRanges
} = {}) {
  const safeTotal = Math.max(1, Math.floor(Number(lineCount) || 1));
  const safeLine = Math.max(1, Math.min(safeTotal, Math.floor(Number(line) || 1)));
  const safeCol = Math.max(1, Math.floor(Number(column) || 1));
  if (!enabled) {
    return `$(circle-slash) 行 ${safeLine}, 列 ${safeCol}`;
  }
  const fitsAll = typeof allVisible === 'boolean'
    ? (safeTotal <= 1 || allVisible)
    : doesEntireFileFitViewport(visibleRanges, safeTotal);
  let positionLabel;
  if (fitsAll) {
    positionLabel = '全';
  } else if (safeLine <= 1) {
    positionLabel = '顶';
  } else if (safeLine >= safeTotal) {
    positionLabel = '底';
  } else {
    positionLabel = `${Math.round((safeLine / safeTotal) * 100)}%`;
  }
  return `$(target) 行 ${safeLine}, 列 ${safeCol} · ${positionLabel}`;
}

function formatInlinePositionText({
  line = 1,
  column = 1,
  selectedLines = 0,
  selectedChars = 0
} = {}) {
  const safeLine = Math.max(1, Math.floor(Number(line) || 1));
  const safeCol = Math.max(1, Math.floor(Number(column) || 1));
  let suffix = '';
  if (selectedLines > 0) {
    suffix = ` · 选 ${Math.floor(selectedLines)}行`;
  } else if (selectedChars > 0) {
    suffix = ` · 选 ${Math.floor(selectedChars)}字符`;
  }
  return `行 ${safeLine}, 列 ${safeCol}${suffix}`;
}

function formatRulerTooltip({
  line = 1,
  lineCount = 1,
  visualColumn = 1,
  charColumn = 1,
  selectedLines = 0,
  selectedChars = 0,
  settings = {}
} = {}) {
  const lines = [
    `行 ${line} / ${lineCount}，视觉列 ${visualColumn}（字符列 ${charColumn}）`
  ];
  if (selectedLines > 0) {
    lines.push(`已选：${selectedLines} 行`);
  } else if (selectedChars > 0) {
    lines.push(`已选：${selectedChars} 字符`);
  }
  if (settings.enabled === false) {
    lines.push('十字光标：已关闭');
  } else {
    const shapeLabel = CURSOR_SHAPE_LABELS[settings.cursorStyle] || CURSOR_SHAPE_LABELS.inherit;
    const styleLabel = STYLE_LABELS[settings.style] || STYLE_LABELS.block;
    const axes = [
      settings.horizontal !== false ? '横向' : null,
      settings.vertical !== false ? '纵向' : null
    ].filter(Boolean);
    const axesText = axes.length ? axes.join(' + ') : '仅提示';
    const scopeText = settings.scope === 'all' ? '全部文件' : 'FPGA 语言';
    lines.push(`十字光标：已开启（${shapeLabel} · ${styleLabel} · ${axesText} · ${scopeText}）`);
  }
  if (Array.isArray(settings.colorColumns) && settings.colorColumns.length > 0) {
    lines.push(`固定列分块：第 ${settings.colorColumns.join(', ')} 列`);
  }
  lines.push('点击配置 gVim 十字光标与行列提示');
  return lines.join('\n');
}

function isCursorDocumentSupported(document, scope = 'fpga') {
  if (!document || document.isClosed) return false;
  const scheme = document.uri?.scheme;
  if (scheme && EXCLUDED_SCHEMES.has(scheme)) return false;
  if (scope === 'all') return true;
  const lang = document.languageId;
  return FPGA_CURSOR_LANGUAGES.includes(lang) || EXTRA_FPGA_CURSOR_LANGUAGES.has(lang);
}

function createRange(vscode, startLine, startChar, endLine, endChar) {
  const Range = vscode?.Range;
  if (typeof Range === 'function') {
    const candidate = new Range(startLine, startChar, endLine, endChar);
    if (candidate && typeof candidate.start === 'object' && typeof candidate.end === 'object') {
      return candidate;
    }
    if (typeof vscode.Position === 'function') {
      return new Range(new vscode.Position(startLine, startChar), new vscode.Position(endLine, endChar));
    }
    return candidate;
  }
  return {
    start: { line: startLine, character: startChar },
    end: { line: endLine, character: endChar }
  };
}

class CursorGuides {
  constructor(vscode, options = {}) {
    this.vscode = vscode || require('vscode');
    this.options = options;
    this.disposed = false;
    this.decoratedEditors = new Set();
    this.styledEditors = new Set();
    this.originalCursorStyles = new WeakMap();
    this.editorSnapshots = new Map();
    this.fallbackLines = new WeakMap();
    this.horizontalType = undefined;
    this.verticalInLineType = undefined;
    this.verticalPastEndType = undefined;
    this.colorColumnInLineType = undefined;
    this.extraPastEndTypes = [];
    this.inlinePositionType = undefined;
    this.decorationKey = '';
    this.statusBarVisible = false;

    const alignment = this.vscode.StatusBarAlignment?.Right ?? 2;
    this.statusBarItem = this.vscode.window?.createStatusBarItem?.(alignment, 100.5);
    if (this.statusBarItem) {
      this.statusBarItem.name = 'FPGA gVim 光标标尺';
      this.statusBarItem.command = 'fpgaWorkbench.configureCursorGuides';
    }

    this.settings = this.readSettings();

    const win = this.vscode.window || {};
    const ws = this.vscode.workspace || {};
    this.subscriptions = [
      win.onDidChangeTextEditorSelection?.(event => this.onSelectionChange(event?.textEditor)),
      win.onDidChangeTextEditorVisibleRanges?.(event => this.onVisibleRangesChange(event?.textEditor)),
      win.onDidChangeActiveTextEditor?.(() => this.refreshVisible()),
      win.onDidChangeVisibleTextEditors?.(() => this.refreshVisible()),
      win.onDidChangeTextEditorOptions?.(event => this.refreshEditor(event?.textEditor)),
      win.onDidChangeActiveColorTheme?.(() => this.onThemeChange()),
      ws.onDidChangeTextDocument?.(event => this.onDocumentChange(event?.document)),
      ws.onDidOpenTextDocument?.(() => this.refreshVisible()),
      ws.onDidCloseTextDocument?.(() => this.refreshVisible()),
      ws.onDidChangeConfiguration?.(event => {
        if (!event || typeof event.affectsConfiguration !== 'function') return;
        if (
          event.affectsConfiguration('fpgaWorkbench.cursor') ||
          CURSOR_CONFIG_KEYS.some(key => event.affectsConfiguration(`fpgaWorkbench.cursor.${key}`))
        ) {
          this.reloadConfiguration();
        }
      })
    ].filter(Boolean);

    this.refreshVisible();
  }

  readSettings() {
    const cfg = this.vscode.workspace?.getConfiguration?.('fpgaWorkbench');
    const get = (key, fallback) => (cfg && typeof cfg.get === 'function' ? cfg.get(key, fallback) : fallback);
    const rawCursorStyle = get('cursor.cursorStyle', 'inherit');
    const rawStyle = get('cursor.style', 'block');
    const rawScope = get('cursor.scope', 'fpga');
    const rawColor = get('cursor.color', '');
    const rawColorColumns = get('cursor.colorColumns', []);
    const rawColorColumnColor = get('cursor.colorColumnColor', '');
    return {
      enabled: Boolean(get('cursor.enabled', true)),
      cursorStyle: CURSOR_SHAPES.includes(rawCursorStyle) ? rawCursorStyle : 'inherit',
      horizontal: Boolean(get('cursor.horizontal', true)),
      vertical: Boolean(get('cursor.vertical', true)),
      style: CURSOR_STYLES.includes(rawStyle) ? rawStyle : 'block',
      scope: CURSOR_SCOPES.includes(rawScope) ? rawScope : 'fpga',
      inlinePosition: Boolean(get('cursor.inlinePosition', false)),
      statusBar: Boolean(get('cursor.statusBar', false)),
      color: typeof rawColor === 'string' ? rawColor.trim() : '',
      colorColumns: normalizeColorColumns(rawColorColumns),
      colorColumnColor: typeof rawColorColumnColor === 'string' ? rawColorColumnColor.trim() : ''
    };
  }

  resolveCursorStyleEnum(cursorStyle) {
    const styles = this.vscode.TextEditorCursorStyle;
    if (cursorStyle === 'block') return styles?.Block ?? 2;
    if (cursorStyle === 'outline') return styles?.BlockOutline ?? 5;
    return undefined;
  }

  applyEditorCursorStyle(editor) {
    if (!editor || !editor.options || typeof editor.options !== 'object') return;
    const desired = this.resolveCursorStyleEnum(this.settings.cursorStyle);
    if (!desired) {
      this.restoreEditorCursorStyle(editor);
      return;
    }
    if (!this.originalCursorStyles.has(editor)) {
      const fallback = this.vscode.TextEditorCursorStyle?.Line ?? 1;
      const current = editor.options.cursorStyle !== undefined ? editor.options.cursorStyle : fallback;
      this.originalCursorStyles.set(editor, current);
      this.styledEditors.add(editor);
    }
    if (editor.options.cursorStyle !== desired) {
      try {
        editor.options.cursorStyle = desired;
      } catch {
        // Ignore read-only or disposed editor options.
      }
    }
  }

  restoreEditorCursorStyle(editor) {
    if (!editor) return;
    if (this.originalCursorStyles.has(editor)) {
      const original = this.originalCursorStyles.get(editor);
      this.originalCursorStyles.delete(editor);
      this.styledEditors.delete(editor);
      if (editor.options && typeof editor.options === 'object' && editor.options.cursorStyle !== original) {
        try {
          editor.options.cursorStyle = original;
        } catch {
          // Editor may already be disposed.
        }
      }
    } else {
      this.styledEditors.delete(editor);
    }
  }

  restoreAllCursorStyles() {
    for (const editor of [...this.styledEditors]) {
      this.restoreEditorCursorStyle(editor);
    }
  }

  isLightTheme() {
    const kind = this.vscode.window?.activeColorTheme?.kind;
    const kinds = this.vscode.ColorThemeKind;
    return kind === (kinds?.Light ?? 1) || kind === (kinds?.HighContrastLight ?? 4);
  }

  getAllDecorationTypes() {
    return [
      this.horizontalType,
      this.verticalInLineType,
      this.verticalPastEndType,
      this.colorColumnInLineType,
      ...this.extraPastEndTypes,
      this.inlinePositionType
    ].filter(Boolean);
  }

  getPastEndSlotTypes() {
    return [this.verticalPastEndType, ...this.extraPastEndTypes].filter(Boolean);
  }

  ensureDecorations() {
    if (this.disposed) return false;
    const createDecoration = this.vscode.window?.createTextEditorDecorationType;
    if (typeof createDecoration !== 'function') return false;

    const { style, color, colorColumns, colorColumnColor } = this.settings;
    const colCount = colorColumns.length;
    const nextKey = `${style}|${color}|${colCount}|${colorColumnColor}`;
    if (this.horizontalType && this.decorationKey === nextKey) return true;

    this.clearAllDecorationsOnly();
    this.disposeDecorations();

    const colors = resolveCursorColors(color);
    const colorColColors = resolveColorColumnColors(colorColumnColor);
    const rangeBehavior = this.vscode.DecorationRangeBehavior?.ClosedClosed ?? 1;
    const ghostColor = typeof this.vscode.ThemeColor === 'function'
      ? new this.vscode.ThemeColor('editorCodeLens.foreground')
      : 'rgba(128, 128, 128, 0.75)';

    if (style === 'block') {
      this.horizontalType = createDecoration.call(this.vscode.window, {
        isWholeLine: true,
        backgroundColor: colors.dark.blockLineBg,
        light: { backgroundColor: colors.light.blockLineBg },
        dark: { backgroundColor: colors.dark.blockLineBg },
        rangeBehavior
      });
      this.verticalInLineType = createDecoration.call(this.vscode.window, {
        backgroundColor: colors.dark.blockColBg,
        light: { backgroundColor: colors.light.blockColBg },
        dark: { backgroundColor: colors.dark.blockColBg },
        rangeBehavior
      });
    } else if (style === 'line') {
      this.horizontalType = createDecoration.call(this.vscode.window, {
        isWholeLine: true,
        borderWidth: '0 0 1px 0',
        borderStyle: 'solid',
        borderColor: colors.dark.line,
        light: { borderColor: colors.light.line },
        dark: { borderColor: colors.dark.line },
        rangeBehavior
      });
      this.verticalInLineType = createDecoration.call(this.vscode.window, {
        borderWidth: '0 0 0 1px',
        borderStyle: 'solid',
        borderColor: colors.dark.line,
        light: { borderColor: colors.light.line },
        dark: { borderColor: colors.dark.line },
        rangeBehavior
      });
    } else {
      this.horizontalType = createDecoration.call(this.vscode.window, {
        isWholeLine: true,
        backgroundColor: colors.dark.crosshairBg,
        borderWidth: '0 0 1px 0',
        borderStyle: 'solid',
        borderColor: colors.dark.line,
        light: {
          backgroundColor: colors.light.crosshairBg,
          borderColor: colors.light.line
        },
        dark: {
          backgroundColor: colors.dark.crosshairBg,
          borderColor: colors.dark.line
        },
        rangeBehavior
      });
      this.verticalInLineType = createDecoration.call(this.vscode.window, {
        borderWidth: '0 0 0 1px',
        borderStyle: 'solid',
        borderColor: colors.dark.line,
        light: { borderColor: colors.light.line },
        dark: { borderColor: colors.dark.line },
        rangeBehavior
      });
    }

    // Slot 0 for past-end column rendering (always created; when colorColumns is [], exact 4 decoration types exist!)
    this.verticalPastEndType = createDecoration.call(this.vscode.window, {
      rangeBehavior,
      after: {
        contentText: '\u200b',
        textDecoration: PAST_END_TEXT_DECORATION
      }
    });

    this.extraPastEndTypes = [];
    if (colCount > 0) {
      this.colorColumnInLineType = createDecoration.call(this.vscode.window, {
        backgroundColor: colorColColors.dark,
        light: { backgroundColor: colorColColors.light },
        dark: { backgroundColor: colorColColors.dark },
        rangeBehavior
      });
      // Up to colCount + 1 simultaneous past-end blocks on a short line (colCount fixed columns + 1 moving cursor column).
      // verticalPastEndType acts as slot 0; create colCount extra slots BEFORE inlinePositionType so the EOL badge always renders last!
      for (let slot = 0; slot < colCount; slot++) {
        this.extraPastEndTypes.push(
          createDecoration.call(this.vscode.window, {
            rangeBehavior,
            after: {
              contentText: '\u00a0',
              textDecoration: PAST_END_TEXT_DECORATION
            }
          })
        );
      }
    }

    this.inlinePositionType = createDecoration.call(this.vscode.window, {
      isWholeLine: true,
      rangeBehavior,
      after: {
        color: ghostColor,
        margin: INLINE_POSITION_MARGIN,
        fontStyle: 'normal'
      }
    });

    this.decorationKey = nextKey;
    this.colors = colors;
    this.colorColColors = colorColColors;
    this.ghostColor = ghostColor;
    return true;
  }

  disposeDecorations() {
    for (const type of this.getAllDecorationTypes()) {
      type.dispose();
    }
    this.horizontalType = undefined;
    this.verticalInLineType = undefined;
    this.verticalPastEndType = undefined;
    this.colorColumnInLineType = undefined;
    this.extraPastEndTypes = [];
    this.inlinePositionType = undefined;
    this.decorationKey = '';
  }

  clearDecorationsOnly(editor) {
    if (!editor || !this.decoratedEditors.has(editor)) return;
    this.decoratedEditors.delete(editor);
    if (typeof editor.setDecorations !== 'function') return;
    for (const type of this.getAllDecorationTypes()) {
      try {
        editor.setDecorations(type, []);
      } catch {
        // Editor may already be disposed.
      }
    }
  }

  clearAllDecorationsOnly() {
    for (const editor of [...this.decoratedEditors]) {
      this.clearDecorationsOnly(editor);
    }
  }

  clearEditor(editor) {
    this.clearDecorationsOnly(editor);
    this.restoreEditorCursorStyle(editor);
  }

  clearAllEditors() {
    this.clearAllDecorationsOnly();
    this.restoreAllCursorStyles();
  }

  getFallbackLines(document) {
    const version = document.version;
    let cached = this.fallbackLines.get(document);
    if (!cached || (version !== undefined ? cached.version !== version : cached.raw !== document.getText())) {
      const raw = typeof document.getText === 'function' ? document.getText() : '';
      cached = { version, raw, lines: raw.split(/\r\n|\n|\r/) };
      this.fallbackLines.set(document, cached);
    }
    return cached.lines;
  }

  getLineCount(document) {
    if (typeof document.lineCount === 'number' && document.lineCount >= 0) {
      return Math.max(1, document.lineCount);
    }
    return Math.max(1, this.getFallbackLines(document).length);
  }

  getLineText(document, line) {
    if (typeof document.lineAt === 'function') {
      return document.lineAt(line)?.text ?? '';
    }
    return this.getFallbackLines(document)[line] ?? '';
  }

  getSelectionFor(editor) {
    return editor?.selection || editor?.selections?.[0];
  }

  getSelectionSummary(document, selection, activeLine, activeLineText) {
    if (!selection) return { selectedLines: 0, selectedChars: 0 };
    const start = selection.start;
    const end = selection.end;
    if (!start || !end) return { selectedLines: 0, selectedChars: 0 };
    if (start.line === end.line && start.character === end.character) {
      return { selectedLines: 0, selectedChars: 0 };
    }
    if (start.line === end.line) {
      const text = start.line === activeLine ? activeLineText : this.getLineText(document, start.line);
      const from = Math.max(0, Math.min(text.length, Math.min(start.character, end.character)));
      const to = Math.max(0, Math.min(text.length, Math.max(start.character, end.character)));
      const chars = Array.from(text.slice(from, to)).length;
      return { selectedLines: 0, selectedChars: chars };
    }
    const minLine = Math.min(start.line, end.line);
    const maxLine = Math.max(start.line, end.line);
    const trailingChar = end.line >= start.line ? end.character : start.character;
    const span = trailingChar === 0 ? (maxLine - minLine) : (maxLine - minLine + 1);
    return { selectedLines: Math.max(1, span), selectedChars: 0 };
  }

  getVisibleEditors() {
    const raw = this.vscode.window?.visibleTextEditors;
    if (Array.isArray(raw) && raw.length) return raw;
    return this.vscode.window?.activeTextEditor ? [this.vscode.window.activeTextEditor] : [];
  }

  paintEditor(editor) {
    if (this.disposed || !editor || !editor.document) return;
    const document = editor.document;
    const supported = isCursorDocumentSupported(document, this.settings.scope);
    const uri = document.uri?.toString?.() ?? '';
    const hasColorColumns = this.settings.colorColumns.length > 0;
    const cursorEnabled = this.settings.enabled;

    const emptyCounts = () => ({
      horizontal: 0,
      verticalInLine: 0,
      verticalPastEnd: 0,
      colorColumnInLine: 0,
      colorColumnPastEnd: 0,
      inlinePosition: 0
    });

    if (!supported) {
      this.clearEditor(editor);
      this.editorSnapshots.set(editor, {
        uri,
        languageId: document.languageId ?? '',
        supported,
        editorCursorStyle: editor.options?.cursorStyle,
        activeLine: -1,
        activeCharacter: -1,
        visualColumn: -1,
        counts: emptyCounts()
      });
      return;
    }

    if (cursorEnabled) {
      this.applyEditorCursorStyle(editor);
    } else {
      this.restoreEditorCursorStyle(editor);
    }

    if (!cursorEnabled && !hasColorColumns) {
      this.clearDecorationsOnly(editor);
      this.editorSnapshots.set(editor, {
        uri,
        languageId: document.languageId ?? '',
        supported,
        editorCursorStyle: editor.options?.cursorStyle,
        activeLine: -1,
        activeCharacter: -1,
        visualColumn: -1,
        counts: emptyCounts()
      });
      return;
    }

    const selection = this.getSelectionFor(editor);
    if (cursorEnabled && !selection?.active && !hasColorColumns) {
      this.clearDecorationsOnly(editor);
      this.editorSnapshots.set(editor, {
        uri,
        languageId: document.languageId ?? '',
        supported,
        editorCursorStyle: editor.options?.cursorStyle,
        activeLine: -1,
        activeCharacter: -1,
        visualColumn: -1,
        counts: emptyCounts()
      });
      return;
    }

    const lineCount = this.getLineCount(document);
    const hasActive = Boolean(cursorEnabled && selection?.active);
    const activeLine = hasActive ? Math.max(0, Math.min(lineCount - 1, selection.active.line)) : -1;
    const activeLineText = hasActive ? this.getLineText(document, activeLine) : '';
    const activeChar = hasActive ? Math.max(0, Math.min(activeLineText.length, selection.active.character)) : -1;
    const tabSize = normalizeTabSize(editor.options?.tabSize);
    const targetVisualCol = hasActive ? visualColumnAt(activeLineText, activeChar, tabSize) : -1;

    if (!this.ensureDecorations()) {
      this.editorSnapshots.set(editor, {
        uri,
        languageId: document.languageId ?? '',
        supported,
        editorCursorStyle: editor.options?.cursorStyle,
        activeLine,
        activeCharacter: activeChar,
        visualColumn: targetVisualCol,
        counts: emptyCounts()
      });
      return;
    }

    const horizontalRanges = hasActive && this.settings.horizontal
      ? [createRange(this.vscode, activeLine, 0, activeLine, activeLineText.length)]
      : [];

    const verticalInLineRanges = [];
    const colorColumnInLineRanges = [];
    const slotTypes = this.getPastEndSlotTypes();
    const pastEndSlotBuckets = slotTypes.map(() => []);
    let verticalPastEndCount = 0;
    let colorColumnPastEndCount = 0;

    const wantVertical = hasActive && this.settings.vertical;
    const inlineActive = hasActive && this.settings.inlinePosition;

    if (wantVertical || hasColorColumns) {
      const viewportLines = collectViewportLines(editor.visibleRanges, lineCount, 15);
      const isLight = this.isLightTheme();
      const isBlock = this.settings.style === 'block';
      const lightCursorPastBg = isBlock ? this.colors.light.blockColBg : this.colors.light.line;
      const darkCursorPastBg = isBlock ? this.colors.dark.blockColBg : this.colors.dark.line;
      const activeCursorPastBg = isLight ? lightCursorPastBg : darkCursorPastBg;

      const lightColorColBg = this.colorColColors.light;
      const darkColorColBg = this.colorColColors.dark;
      const activeColorColBg = isLight ? lightColorColBg : darkColorColBg;

      for (const line of viewportLines) {
        const lineText = line === activeLine ? activeLineText : this.getLineText(document, line);
        const rawPastEndItems = [];
        let endVisualCol = 0;
        let lineLen = lineText.length;

        if (wantVertical) {
          const target = columnTargetForLine(lineText, targetVisualCol, tabSize);
          if (target.inLine) {
            verticalInLineRanges.push(createRange(this.vscode, line, target.index, line, target.nextIndex));
          } else if (line !== activeLine) {
            endVisualCol = target.endVisualCol;
            lineLen = target.lineLen;
            rawPastEndItems.push({
              targetCol: targetVisualCol,
              kind: 'cursor',
              isThinPx: !isBlock
            });
          }
        }

        if (hasColorColumns) {
          for (const col1 of this.settings.colorColumns) {
            const col0 = col1 - 1;
            const colTarget = columnTargetForLine(lineText, col0, tabSize);
            if (colTarget.inLine) {
              // Avoid double-tinting the exact same cell when moving block cursor column already highlights col0
              if (!(wantVertical && isBlock && col0 === targetVisualCol)) {
                colorColumnInLineRanges.push(
                  createRange(this.vscode, line, colTarget.index, line, colTarget.nextIndex)
                );
              }
            } else if (!(line === activeLine && inlineActive)) {
              endVisualCol = colTarget.endVisualCol;
              lineLen = colTarget.lineLen;
              rawPastEndItems.push({
                targetCol: col0,
                column: col1,
                kind: 'colorColumn',
                isThinPx: false
              });
            }
          }
        }

        if (rawPastEndItems.length > 0) {
          const planned = planSequentialPastEndItems(endVisualCol, rawPastEndItems);
          const pastRange = createRange(this.vscode, line, lineLen, line, lineLen);
          for (let slot = 0; slot < planned.length && slot < pastEndSlotBuckets.length; slot++) {
            const item = planned[slot];
            const isColorCol = item.kind === 'colorColumn';
            if (isColorCol) colorColumnPastEndCount++;
            else verticalPastEndCount++;
            pastEndSlotBuckets[slot].push({
              range: pastRange,
              renderOptions: {
                after: {
                  contentText: item.contentText,
                  margin: item.margin,
                  width: item.width,
                  backgroundColor: isColorCol ? activeColorColBg : activeCursorPastBg,
                  textDecoration: PAST_END_TEXT_DECORATION
                },
                light: { after: { backgroundColor: isColorCol ? lightColorColBg : lightCursorPastBg } },
                dark: { after: { backgroundColor: isColorCol ? darkColorColBg : darkCursorPastBg } }
              }
            });
          }
        }
      }
    }

    const inlinePositionOptions = [];
    if (inlineActive) {
      const { selectedLines, selectedChars } = this.getSelectionSummary(
        document,
        selection,
        activeLine,
        activeLineText
      );
      const contentText = formatInlinePositionText({
        line: activeLine + 1,
        column: targetVisualCol + 1,
        selectedLines,
        selectedChars
      });
      inlinePositionOptions.push({
        range: createRange(this.vscode, activeLine, activeLineText.length, activeLine, activeLineText.length),
        renderOptions: {
          after: {
            contentText,
            color: this.ghostColor,
            margin: INLINE_POSITION_MARGIN
          }
        }
      });
    }

    if (typeof editor.setDecorations === 'function') {
      editor.setDecorations(this.horizontalType, horizontalRanges);
      editor.setDecorations(this.verticalInLineType, verticalInLineRanges);
      if (this.colorColumnInLineType) {
        editor.setDecorations(this.colorColumnInLineType, colorColumnInLineRanges);
      }
      for (let slot = 0; slot < slotTypes.length; slot++) {
        editor.setDecorations(slotTypes[slot], pastEndSlotBuckets[slot]);
      }
      editor.setDecorations(this.inlinePositionType, inlinePositionOptions);
      this.decoratedEditors.add(editor);
    }

    this.editorSnapshots.set(editor, {
      uri,
      languageId: document.languageId ?? '',
      supported,
      editorCursorStyle: editor.options?.cursorStyle,
      activeLine,
      activeCharacter: activeChar,
      visualColumn: targetVisualCol,
      counts: {
        horizontal: horizontalRanges.length,
        verticalInLine: verticalInLineRanges.length,
        verticalPastEnd: verticalPastEndCount,
        colorColumnInLine: colorColumnInLineRanges.length,
        colorColumnPastEnd: colorColumnPastEndCount,
        inlinePosition: inlinePositionOptions.length
      }
    });
  }

  updateStatusBar() {
    if (this.disposed || !this.statusBarItem) return;
    const activeEditor = this.vscode.window?.activeTextEditor;
    const document = activeEditor?.document;
    if (!this.settings.statusBar || !activeEditor || !isCursorDocumentSupported(document, this.settings.scope)) {
      this.statusBarItem.hide?.();
      this.statusBarVisible = false;
      return;
    }

    const selection = this.getSelectionFor(activeEditor);
    const lineCount = this.getLineCount(document);
    const activeLine = Math.max(0, Math.min(lineCount - 1, selection?.active?.line ?? 0));
    const activeLineText = this.getLineText(document, activeLine);
    const activeChar = Math.max(0, Math.min(activeLineText.length, selection?.active?.character ?? 0));
    const tabSize = normalizeTabSize(activeEditor.options?.tabSize);
    const visualCol1 = visualColumnAt(activeLineText, activeChar, tabSize) + 1;
    const line1 = activeLine + 1;
    const charCol1 = activeChar + 1;
    const { selectedLines, selectedChars } = this.getSelectionSummary(
      document,
      selection,
      activeLine,
      activeLineText
    );

    this.statusBarItem.text = formatRulerText({
      line: line1,
      column: visualCol1,
      lineCount,
      enabled: this.settings.enabled,
      visibleRanges: activeEditor.visibleRanges
    });
    this.statusBarItem.tooltip = formatRulerTooltip({
      line: line1,
      lineCount,
      visualColumn: visualCol1,
      charColumn: charCol1,
      selectedLines,
      selectedChars,
      settings: this.settings
    });
    this.statusBarItem.show?.();
    this.statusBarVisible = true;
  }

  refreshVisible() {
    if (this.disposed) return;
    const editors = this.getVisibleEditors();
    const currentSet = new Set(editors);
    for (const editor of new Set([...this.decoratedEditors, ...this.styledEditors])) {
      if (!currentSet.has(editor)) {
        this.clearEditor(editor);
      }
    }
    this.editorSnapshots = new Map();
    for (const editor of editors) {
      this.paintEditor(editor);
    }
    this.updateStatusBar();
  }

  refreshEditor(editor) {
    if (this.disposed || !editor) return;
    const visible = this.getVisibleEditors();
    if (visible.includes(editor)) {
      this.paintEditor(editor);
    }
    if (this.vscode.window?.activeTextEditor === editor) {
      this.updateStatusBar();
    }
  }

  onSelectionChange(editor) {
    this.refreshEditor(editor);
  }

  onVisibleRangesChange(editor) {
    this.refreshEditor(editor);
  }

  onThemeChange() {
    if (this.disposed) return;
    this.refreshVisible();
  }

  onDocumentChange(document) {
    if (this.disposed || !document) return;
    for (const editor of this.getVisibleEditors()) {
      if (editor.document === document) {
        this.paintEditor(editor);
      }
    }
    if (this.vscode.window?.activeTextEditor?.document === document) {
      this.updateStatusBar();
    }
  }

  reloadConfiguration() {
    if (this.disposed) return;
    this.settings = this.readSettings();
    if (!this.settings.enabled) {
      this.restoreAllCursorStyles();
      if (!this.settings.colorColumns.length) {
        this.clearAllDecorationsOnly();
      }
    } else if (this.settings.cursorStyle === 'inherit') {
      this.restoreAllCursorStyles();
    }
    this.refreshVisible();
  }

  async _updateConfig(cfg, key, value) {
    const inspected = typeof cfg.inspect === 'function' ? cfg.inspect(key) : undefined;
    const targets = this.vscode.ConfigurationTarget;
    const target = inspected?.workspaceValue !== undefined
      ? (targets?.Workspace ?? 2)
      : (targets?.Global ?? 1);
    await cfg.update(key, value, target);
  }

  async toggle() {
    if (this.disposed) return undefined;
    const cfg = this.vscode.workspace.getConfiguration('fpgaWorkbench');
    const current = Boolean(cfg.get('cursor.enabled', true));
    const next = !current;
    await this._updateConfig(cfg, 'cursor.enabled', next);
    this.reloadConfiguration();
    this.vscode.window?.showInformationMessage?.(
      next ? 'gVim 十字光标已开启。' : 'gVim 十字光标已关闭。'
    );
    return next;
  }

  async toggleRuler() {
    if (this.disposed) return undefined;
    const cfg = this.vscode.workspace.getConfiguration('fpgaWorkbench');
    const anyEnabled = Boolean(
      cfg.get('cursor.inlinePosition', false) || cfg.get('cursor.statusBar', false)
    );
    const next = !anyEnabled;
    await this._updateConfig(cfg, 'cursor.inlinePosition', next);
    await this._updateConfig(cfg, 'cursor.statusBar', next);
    this.reloadConfiguration();
    this.vscode.window?.showInformationMessage?.(
      next ? '实时行号与列号提示已开启。' : '实时行号与列号提示已关闭。'
    );
    return next;
  }

  async configureColorColumns() {
    if (this.disposed) return undefined;
    const cfg = this.vscode.workspace.getConfiguration('fpgaWorkbench');
    const current = this.readSettings().colorColumns;
    const currentKey = current.join(',');

    const items = COLOR_COLUMN_PRESETS.map(preset => {
      const presetKey = preset.columns.join(',');
      const isCurrent = presetKey === currentKey;
      const bracketText = preset.columns.length ? `[${preset.columns.join(', ')}]` : '[]';
      return {
        id: preset.id,
        columns: [...preset.columns],
        label: preset.label,
        description: isCurrent ? `当前设置 · ${bracketText}` : bracketText,
        detail: preset.hint
      };
    });

    items.push({
      id: 'custom',
      label: '$(edit) 自定义固定列号...',
      description: current.length && !COLOR_COLUMN_PRESETS.some(p => p.columns.join(',') === currentKey)
        ? `当前设置 · [${current.join(', ')}]`
        : '输入 1..500 列号',
      detail: '输入逗号或空格分隔的列号（例如：16, 32, 56, 80），留空则关闭'
    });

    const picked = await this.vscode.window.showQuickPick(items, {
      title: '配置仿 Vim 固定列暗色分块 (colorcolumn)',
      placeHolder: '选择常用 RTL 列对齐参考线预设，或输入自定义列号'
    });
    if (!picked || this.disposed) return undefined;

    let nextColumns;
    if (picked.id === 'custom') {
      if (typeof this.vscode.window.showInputBox !== 'function') return undefined;
      const raw = await this.vscode.window.showInputBox({
        title: '自定义仿 Vim 固定列分块 (colorcolumn)',
        prompt: '请输入以逗号或空格分隔的正整数列号（1..500），留空表示关闭',
        placeHolder: '例如：16, 32, 56, 80',
        value: current.join(', '),
        validateInput: text => validateColorColumnsInput(text, 500)
      });
      if (raw === undefined || this.disposed) return undefined;
      const err = validateColorColumnsInput(raw, 500);
      if (err) return undefined;
      nextColumns = normalizeColorColumns(raw, 500);
    } else {
      nextColumns = [...picked.columns];
    }

    await this._updateConfig(cfg, 'cursor.colorColumns', nextColumns);
    this.reloadConfiguration();
    this.vscode.window?.showInformationMessage?.(
      nextColumns.length
        ? `固定列暗色分块已设为第 ${nextColumns.join(', ')} 列。`
        : '固定列暗色分块已关闭。'
    );
    return nextColumns;
  }

  async configure() {
    if (this.disposed) return undefined;
    const cfg = this.vscode.workspace.getConfiguration('fpgaWorkbench');
    const state = this.readSettings();
    const items = [
      {
        id: 'enabled',
        label: state.enabled ? '$(circle-slash) 关闭 gVim 十字光标' : '$(target) 开启 gVim 十字光标',
        description: state.enabled ? '当前：已开启' : '当前：已关闭'
      },
      {
        id: 'cursorStyle',
        label: '$(symbol-misc) 选择输入光标形状 (cursorStyle)',
        description: `当前：${CURSOR_SHAPE_LABELS[state.cursorStyle]} (${state.cursorStyle})`
      },
      {
        id: 'horizontal',
        label: `${state.horizontal ? '$(check)' : '$(circle-large-outline)'} 横向光标带 (cursorline)`,
        description: state.horizontal ? '当前：已开启 · 点击关闭' : '当前：已关闭 · 点击开启'
      },
      {
        id: 'vertical',
        label: `${state.vertical ? '$(check)' : '$(circle-large-outline)'} 纵向列对齐带 (cursorcolumn)`,
        description: state.vertical ? '当前：已开启 · 点击关闭' : '当前：已关闭 · 点击开启'
      },
      {
        id: 'style',
        label: '$(symbol-color) 选择横行竖列高亮样式',
        description: `当前：${STYLE_LABELS[state.style]} (${state.style})`
      },
      {
        id: 'colorColumns',
        label: '$(symbol-ruler) 配置仿 Vim 固定列暗色分块 (colorcolumn)',
        description: state.colorColumns.length
          ? `当前：[${state.colorColumns.join(', ')}]`
          : '当前：已关闭 ([])'
      },
      {
        id: 'scope',
        label: '$(globe) 切换生效语言范围',
        description: state.scope === 'fpga'
          ? '当前：仅 FPGA 语言 (fpga) · 点击切换为全部文件 (all)'
          : '当前：全部文件 (all) · 点击切换为仅 FPGA 语言 (fpga)'
      },
      {
        id: 'inlinePosition',
        label: `${state.inlinePosition ? '$(check)' : '$(circle-large-outline)'} 行尾实时行列提示`,
        description: state.inlinePosition ? '当前：已开启 · 点击关闭' : '当前：已关闭 · 点击开启'
      },
      {
        id: 'statusBar',
        label: `${state.statusBar ? '$(check)' : '$(circle-large-outline)'} 状态栏标尺 (gVim ruler)`,
        description: state.statusBar ? '当前：已开启 · 点击关闭' : '当前：已关闭 · 点击开启'
      },
      {
        id: 'gotoLine',
        label: '$(go-to-file) 跳转到指定行...',
        description: '快速定位目标行号'
      }
    ];

    const picked = await this.vscode.window.showQuickPick(items, {
      title: 'gVim 十字光标与行列提示',
      placeHolder: '选择要切换的开关、光标小方框、固定列分块或操作'
    });
    if (!picked || this.disposed) return undefined;

    if (picked.id === 'gotoLine') {
      await this.vscode.commands?.executeCommand?.('workbench.action.gotoLine');
      return { action: 'gotoLine' };
    }

    if (picked.id === 'colorColumns') {
      const cols = await this.configureColorColumns();
      if (cols === undefined) return undefined;
      return { action: 'colorColumns', value: cols };
    }

    if (picked.id === 'cursorStyle') {
      const shapeItems = [
        {
          label: '保持原生竖线光标 (inherit)',
          value: 'inherit',
          description: (state.cursorStyle === 'inherit' ? '当前形状 · ' : '') + '保持编辑器原生竖线输入光标，符合直接打字与退格习惯（默认推荐）'
        },
        {
          label: '实心小方框 (block)',
          value: 'block',
          description: (state.cursorStyle === 'block' ? '当前形状 · ' : '') + 'gVim 经典实心块状光标，自动反色显示框内字符'
        },
        {
          label: '空心小方框 (outline)',
          value: 'outline',
          description: (state.cursorStyle === 'outline' ? '当前形状 · ' : '') + '空心小方框线框光标，四周边框围住当前字符'
        }
      ];
      const shapePicked = await this.vscode.window.showQuickPick(shapeItems, {
        title: '选择输入光标形状',
        placeHolder: '选择 inherit / block / outline 光标形状'
      });
      if (!shapePicked || this.disposed) return undefined;
      await this._updateConfig(cfg, 'cursor.cursorStyle', shapePicked.value);
      this.reloadConfiguration();
      return { action: 'cursorStyle', value: shapePicked.value };
    }

    if (picked.id === 'style') {
      const styleItems = [
        {
          label: '经典色块 (block)',
          value: 'block',
          description: (state.style === 'block' ? '当前样式 · ' : '') + 'gVim 无边框整行与 1ch 纵向列半透明色带（默认）'
        },
        {
          label: '十字准星 (crosshair)',
          value: 'crosshair',
          description: (state.style === 'crosshair' ? '当前样式 · ' : '') + '当前行柔和底色 + 1px 底边线 + 1px 纵向对齐细线'
        },
        {
          label: '纯细线 (line)',
          value: 'line',
          description: (state.style === 'line' ? '当前样式 · ' : '') + '仅显示 1px 横向底边线与 1px 纵向列细线，无背景填充'
        }
      ];
      const stylePicked = await this.vscode.window.showQuickPick(styleItems, {
        title: '选择 gVim 横行竖列样式',
        placeHolder: '选择 block / crosshair / line 视觉风格'
      });
      if (!stylePicked || this.disposed) return undefined;
      await this._updateConfig(cfg, 'cursor.style', stylePicked.value);
      this.reloadConfiguration();
      return { action: 'style', value: stylePicked.value };
    }

    if (picked.id === 'scope') {
      const nextScope = state.scope === 'fpga' ? 'all' : 'fpga';
      await this._updateConfig(cfg, 'cursor.scope', nextScope);
      this.reloadConfiguration();
      return { action: 'scope', value: nextScope };
    }

    const booleanMap = {
      enabled: ['cursor.enabled', !state.enabled],
      horizontal: ['cursor.horizontal', !state.horizontal],
      vertical: ['cursor.vertical', !state.vertical],
      inlinePosition: ['cursor.inlinePosition', !state.inlinePosition],
      statusBar: ['cursor.statusBar', !state.statusBar]
    };
    const entry = booleanMap[picked.id];
    if (!entry) return undefined;
    const [configKey, nextVal] = entry;
    await this._updateConfig(cfg, configKey, nextVal);
    this.reloadConfiguration();
    return { action: picked.id, value: nextVal };
  }

  snapshot() {
    return {
      disposed: this.disposed,
      config: {
        ...this.settings,
        colorColumns: [...this.settings.colorColumns]
      },
      statusBar: {
        visible: this.statusBarVisible,
        text: this.statusBarItem?.text ?? '',
        tooltip: this.statusBarItem?.tooltip ?? ''
      },
      editors: [...this.editorSnapshots.values()]
    };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const subscription of this.subscriptions) {
      subscription.dispose?.();
    }
    this.subscriptions = [];
    this.clearAllEditors();
    this.disposeDecorations();
    this.statusBarItem?.dispose?.();
    this.statusBarVisible = false;
    this.editorSnapshots.clear();
  }
}

module.exports = {
  CursorGuides,
  FPGA_CURSOR_LANGUAGES,
  CURSOR_STYLES,
  CURSOR_SHAPES,
  CURSOR_SCOPES,
  COLOR_COLUMN_PRESETS,
  INLINE_POSITION_MARGIN,
  DEFAULT_CURSOR_COLORS,
  DEFAULT_COLOR_COLUMN_COLORS,
  parseHexColor,
  resolveCursorColors,
  resolveColorColumnColors,
  normalizeColorColumns,
  validateColorColumnsInput,
  charVisualWidth,
  visualColumnAt,
  columnTargetForLine,
  planSequentialPastEndItems,
  computeColorColumnTargetsForLine,
  collectViewportLines,
  formatRulerText,
  formatInlinePositionText,
  formatRulerTooltip,
  isCursorDocumentSupported
};
