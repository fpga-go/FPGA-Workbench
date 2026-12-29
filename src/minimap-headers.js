'use strict';

const MINIMAP_LANGUAGES = Object.freeze([
  'verilog',
  'systemverilog',
  'vhdl',
  'xdc',
  'sdc',
  'pdc',
  'lpf',
  'tcl',
]);

const MINIMAP_COMMENT_STYLES = Object.freeze(['block', 'divider', 'line']);
const DEFAULT_MINIMAP_COMMENT_HEADERS = false;
const DEFAULT_MINIMAP_COMMENT_STYLES = Object.freeze(['block']);

const DEFAULT_MINIMAP_MARK_REGEX = '\\bMARK:\\s*(?<separator>-?)\\s*(?<label>.*)$';
const LEGACY_V030_MINIMAP_MARK_REGEX =
  '^[ \\t]*(?://+|--+|#+(?!!))[ \\t]*(?!#?(?:region|endregion)\\b)(?:MARK:[ \\t]*(?<separator>-?)[ \\t]*|[-=*]{2,}[ \\t]*|(?!synthesis\\s+translate_|synopsys\\b|(?:if|else|end|begin|case|casex|casez|for|while|always|always_ff|always_comb|assign|wire|reg|logic|input|output|inout|localparam|parameter|module|endmodule|function|endfunction|task|endtask|generate|endgenerate)\\b(?:[\\s(:]|$))(?!.*(?:<=|:=|==|!=|\\+=|-=)))(?<label>[^-#=*\\s;/\\r\\n][^;\\r\\n]{1,60}?)[ \\t]*[-=*]*[ \\t]*$';

const DEFAULT_MINIMAP_FONT_SIZE = 9;
const EXTENSION_MINIMAP_FONT_SIZE = 12;

const RTL_KEYWORDS =
  'if|else|end|begin|case|casex|casez|for|while|always|always_ff|always_comb|always_latch|' +
  'assign|wire|reg|logic|input|output|inout|localparam|parameter|module|endmodule|' +
  'function|endfunction|task|endtask|generate|endgenerate';

// Deterministic linear-time lookahead: single line has no inner '*/' and closes with '*/' at EOL.
const SINGLE_BLOCK_CLOSE = '(?=[^*\\r\\n]*(?:\\*(?!/)[^*\\r\\n]*)*\\*/[ \\t]*$)';

// 3-line closed star-box opener (Line 1 + Line 2 prefix + deterministic lookahead for Line 3 closer).
const THREE_LINE_BOX_OPEN =
  '/\\*[*=-]{2,}[ \\t]*\\r?\\n[ \\t]*\\*+(?!\\*|/)[ \\t*=-]*(?![ \\t*=-])' +
  '(?=[^*\\r\\n]*(?:\\*(?!/)[^*\\r\\n]*)*\\r?\\n[ \\t]*\\*?[*=-]{2,}\\*/[ \\t]*$)';

// Reject folding region markers so native showRegionSectionHeaders handles them without duplication.
const NO_REGION = '(?!#?(?:[rR][eE][gG][iI][oO][nN]|[eE][nN][dD][rR][eE][gG][iI][oO][nN])\\b)';

// Reject empty MARK:, synthesis pragmas, commented-out RTL keywords/operators/semicolons, and 1-char punctuation.
const NO_RTL_CODE =
  '(?!MARK:)' +
  `(?!(?:synthesis[ \\t]+translate_|synopsys\\b|(?:${RTL_KEYWORDS})\\b(?:[ \\t(:@]|$|\\r)))` +
  '(?![^\\r\\n]*(?:;|<=|:=|!=|\\+=|-=|[A-Za-z0-9_)]--(?![-=*>])|==(?![ \\t*=-]*(?:\\*+/)?[ \\t]*$)))' +
  '(?!.[ \\t*=-]*(?:\\*+/)?[ \\t]*$)';

// Deterministic comment openers for //, -- (preserving >=2 divider chars after --), and # (excluding #!).
const LINE_COMMENT_OPEN = '(?://+|---?(?![-=*])|--(?=[-=*]{2,})|#+(?!!))';
const RIGHT_DIVIDER_TAIL = '(?:[ \\t]+(?![ \\t])[-=*]{2,}|[^-=*\\s][=*]{2,}|[^-=*\\s]-{3,})(?![-=*])[ \\t]*$';
const RIGHT_DIVIDER_LOOKAHEAD = `(?=[^\\r\\n]*?${RIGHT_DIVIDER_TAIL})`;
const NO_RIGHT_DIVIDER_LOOKAHEAD = `(?![^\\r\\n]*?${RIGHT_DIVIDER_TAIL})`;
const LEFT_DIVIDER_CONSUME = '(?=[ \\t*=-]*[-=*]{2,})[ \\t*=-]+(?![ \\t*=-])';

// Single (?<label>...) group across the entire regex; forbids inner '*/' and trims trailing framing chars.
const LABEL_CAPTURE = '(?<label>[^-#=*\\s;/\\r\\n](?:(?:[^*\\r\\n]|\\*(?!/)){0,120}?[^- \\t*=/\\r\\n])?)';

function normalizeCommentStyles(styles) {
  if (styles === undefined || styles === null) {
    return [...DEFAULT_MINIMAP_COMMENT_STYLES];
  }
  if (typeof styles === 'string') {
    return MINIMAP_COMMENT_STYLES.includes(styles) ? [styles] : [];
  }
  if (!Array.isArray(styles)) {
    return [...DEFAULT_MINIMAP_COMMENT_STYLES];
  }
  const set = new Set(styles);
  return MINIMAP_COMMENT_STYLES.filter(style => set.has(style));
}

const REGEX_CACHE = new Map();

function buildMinimapMarkRegex(styles) {
  const active = normalizeCommentStyles(styles);
  if (active.length === 0) {
    return DEFAULT_MINIMAP_MARK_REGEX;
  }
  const cacheKey = active.join(',');
  const cached = REGEX_CACHE.get(cacheKey);
  if (cached) {
    return cached;
  }

  const hasBlock = active.includes('block');
  const hasDivider = active.includes('divider');
  const hasLine = active.includes('line');

  const markCommentPrefixes = [
    `/\\*+${SINGLE_BLOCK_CLOSE}[ \\t*=-]*(?![ \\t*=-])`,
    ...(hasBlock ? [THREE_LINE_BOX_OPEN] : []),
    `${LINE_COMMENT_OPEN}[ \\t]*(?:/\\*{2,}(?!\\*)${SINGLE_BLOCK_CLOSE}(?=[^\\r\\n]*\\*{2,}/[ \\t]*$)[ \\t*=-]*(?![ \\t*=-])|[-=*]*(?![-=*])[ \\t]*)`,
  ];
  const markBranch = `(?:${markCommentPrefixes.join('|')})MARK:[ \\t]*(?<separator>-?)[ \\t]*`;

  const nonMarkBranches = [];
  if (hasBlock) {
    const singleBlockBranch = `/\\*+${SINGLE_BLOCK_CLOSE}[ \\t*=-]*(?![ \\t*=-])`;
    const tclStarBlockBranch =
      '#+(?!!)[ \\t]*(?:' +
      `/\\*{2,}(?!\\*)${SINGLE_BLOCK_CLOSE}(?=[^\\r\\n]*\\*{2,}/[ \\t]*$)` +
      '|' +
      '\\*{2,}(?!\\*)(?=[^\\r\\n]*\\*{2,}[ \\t]*$)' +
      ')[ \\t*=-]*(?![ \\t*=-])';
    nonMarkBranches.push(`(?:${THREE_LINE_BOX_OPEN}|${singleBlockBranch}|${tclStarBlockBranch})`);
  }

  if (hasDivider && hasLine) {
    nonMarkBranches.push(`${LINE_COMMENT_OPEN}(?:${LEFT_DIVIDER_CONSUME}|[ \\t]*)`);
  } else if (hasDivider) {
    nonMarkBranches.push(`${LINE_COMMENT_OPEN}(?:${LEFT_DIVIDER_CONSUME}|[ \\t]*${RIGHT_DIVIDER_LOOKAHEAD})`);
  } else if (hasLine) {
    nonMarkBranches.push(`${LINE_COMMENT_OPEN}[ \\t]*${NO_RIGHT_DIVIDER_LOOKAHEAD}`);
  }

  const suffix = hasBlock
    ? '(?:[ \\t*=-]*\\r?\\n[ \\t]*\\*?[*=-]{2,}\\*/|[ \\t*=-]*\\*+/|[ \\t*=-]*)[ \\t]*$'
    : '(?:[ \\t*=-]*\\*+/|[ \\t*=-]*)[ \\t]*$';

  const pattern =
    `^[ \\t]*(?:${markBranch}|(?:${nonMarkBranches.join('|')})${NO_REGION}${NO_RTL_CODE})` +
    `${LABEL_CAPTURE}${suffix}`;

  REGEX_CACHE.set(cacheKey, pattern);
  return pattern;
}

const DEFAULT_FPGA_MINIMAP_REGEX = buildMinimapMarkRegex(DEFAULT_MINIMAP_COMMENT_STYLES);

const MANAGED_MINIMAP_REGEXES = (() => {
  const set = new Set([
    DEFAULT_MINIMAP_MARK_REGEX,
    LEGACY_V030_MINIMAP_MARK_REGEX,
  ]);
  for (let mask = 0; mask < (1 << MINIMAP_COMMENT_STYLES.length); mask++) {
    const subset = MINIMAP_COMMENT_STYLES.filter((_, idx) => (mask & (1 << idx)) !== 0);
    set.add(buildMinimapMarkRegex(subset));
  }
  return set;
})();

function isManagedMinimapRegex(value) {
  return value === undefined || (typeof value === 'string' && MANAGED_MINIMAP_REGEXES.has(value));
}

function clampHeaderFontSize(rawValue) {
  const num = Number(rawValue);
  return Number.isFinite(num)
    ? Math.min(24, Math.max(8, Math.round(num)))
    : EXTENSION_MINIMAP_FONT_SIZE;
}

const STYLE_QUICK_PICK_ITEMS = Object.freeze([
  Object.freeze({
    label: '块注释与星号框',
    value: 'block',
    style: 'block',
    description: 'block（推荐）· /* 标题 */ · /**** 标题 ****/ · 三行星号框 · # /**** 标题 ****/',
    detail:
      '示例：Verilog/VHDL /* 接收状态机 */、/**** 标题 ****/、三行 /**** ... * 标题 ... ****/；XDC/Tcl # /**** 时钟约束 ****/（自动排除多行文件头模板与被注释代码；勾选任一项自动开启总开关）',
  }),
  Object.freeze({
    label: '分隔线注释',
    value: 'divider',
    style: 'divider',
    description: 'divider · // === 标题 === · -- --- 标题 --- · # === 标题 ===',
    detail:
      '示例：Verilog // === 接收状态机 ===、// --- 发送控制 ---；VHDL -- === 状态机 ===；XDC/Tcl # --- 时钟约束 ---（单侧或两侧含至少 2 个 = / - / * 分隔符；勾选任一项自动开启总开关）',
  }),
  Object.freeze({
    label: '普通单行注释',
    value: 'line',
    style: 'line',
    description: 'line · // 标题 · -- 标题 · # 标题',
    detail:
      '示例：Verilog // 接收状态机；VHDL -- 状态机控制；XDC/Tcl # 主时钟约束（放大所有独立成行的普通注释，自动排除被注释代码；注释密集文件按需开启）',
  }),
]);

class MinimapHeaders {
  constructor(vscode, context = {}, options = {}) {
    this.vscode = vscode;
    this.context = context || {};
    this.onError = options.onError || (() => {});
    this._externalIsDisposed = options.isDisposed || null;
    this.disposed = false;
    this.syncing = Promise.resolve();
    this._subscriptions = [];
    if (options.listenConfiguration && this.vscode?.workspace?.onDidChangeConfiguration) {
      const sub = this.vscode.workspace.onDidChangeConfiguration(event => {
        if (this.affectsConfiguration(event)) {
          void this.sync().catch(err => this.onError(err));
        }
      });
      if (sub) this._subscriptions.push(sub);
    }
  }

  isDisposed() {
    return Boolean(this.disposed || this._externalIsDisposed?.());
  }

  config() {
    return this.vscode.workspace.getConfiguration('fpgaWorkbench');
  }

  affectsConfiguration(event) {
    return Boolean(
      event && (
        event.affectsConfiguration('fpgaWorkbench.minimap.commentHeaders') ||
        event.affectsConfiguration('fpgaWorkbench.minimap.commentStyles') ||
        event.affectsConfiguration('fpgaWorkbench.minimap.sectionHeaderFontSize')
      )
    );
  }

  sync() {
    this.syncing = (this.syncing || Promise.resolve()).catch(() => {}).then(async () => {
      const { vscode } = this;
      if (this.isDisposed() || !vscode?.ConfigurationTarget) return;

      const cfg = this.config();
      const enabled = cfg.get('minimap.commentHeaders', DEFAULT_MINIMAP_COMMENT_HEADERS) === true;
      const styles = normalizeCommentStyles(cfg.get('minimap.commentStyles', DEFAULT_MINIMAP_COMMENT_STYLES));
      const fontSize = clampHeaderFontSize(cfg.get('minimap.sectionHeaderFontSize', EXTENSION_MINIMAP_FONT_SIZE));

      const chInspect = cfg.inspect?.('minimap.commentHeaders');
      const stInspect = cfg.inspect?.('minimap.commentStyles');
      const szInspect = cfg.inspect?.('minimap.sectionHeaderFontSize');
      const useWorkspace =
        chInspect?.workspaceValue !== undefined ||
        stInspect?.workspaceValue !== undefined ||
        szInspect?.workspaceValue !== undefined;

      const clearScope = async (target, store) => {
        if (!store?.get('minimapManaged')) return;
        const prevSize = store.get('minimapManagedFontSize');
        const prop = target === vscode.ConfigurationTarget.Workspace ? 'workspaceLanguageValue' : 'globalLanguageValue';
        for (const languageId of MINIMAP_LANGUAGES) {
          if (this.isDisposed()) return;
          const langCfg = vscode.workspace.getConfiguration('editor.minimap', { languageId });
          if (typeof langCfg?.inspect !== 'function' || typeof langCfg?.update !== 'function') return;
          const rxVal = langCfg.inspect('markSectionHeaderRegex')?.[prop];
          if (rxVal !== undefined && isManagedMinimapRegex(rxVal)) {
            await langCfg.update('markSectionHeaderRegex', undefined, target, true);
          }
          const szVal = langCfg.inspect('sectionHeaderFontSize')?.[prop];
          if (
            szVal === DEFAULT_MINIMAP_FONT_SIZE ||
            szVal === EXTENSION_MINIMAP_FONT_SIZE ||
            (prevSize !== undefined && szVal === prevSize)
          ) {
            await langCfg.update('sectionHeaderFontSize', undefined, target, true);
          }
        }
        await store.update('minimapManaged', undefined);
        await store.update('minimapManagedFontSize', undefined);
      };

      const globalManaged = Boolean(this.context.globalState?.get('minimapManaged'));
      const workspaceManaged = Boolean(this.context.workspaceState?.get('minimapManaged'));

      if (!enabled && !(useWorkspace && globalManaged)) {
        if (!globalManaged && !workspaceManaged) return;
        await clearScope(vscode.ConfigurationTarget.Workspace, this.context.workspaceState);
        await clearScope(vscode.ConfigurationTarget.Global, this.context.globalState);
        return;
      }

      if (!useWorkspace && workspaceManaged) {
        await clearScope(vscode.ConfigurationTarget.Workspace, this.context.workspaceState);
      }

      const target = useWorkspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
      const store = useWorkspace
        ? this.context.workspaceState
        : (this.context.globalState || this.context.workspaceState);
      const prop = useWorkspace ? 'workspaceLanguageValue' : 'globalLanguageValue';
      const prevSize = store?.get('minimapManagedFontSize');

      const desiredRegex = !enabled
        ? DEFAULT_MINIMAP_MARK_REGEX
        : (styles.length ? buildMinimapMarkRegex(styles) : DEFAULT_MINIMAP_MARK_REGEX);
      const desiredSize = !enabled
        ? DEFAULT_MINIMAP_FONT_SIZE
        : fontSize;

      const probe = vscode.workspace.getConfiguration('editor.minimap', { languageId: MINIMAP_LANGUAGES[0] });
      if (typeof probe?.inspect !== 'function' || typeof probe?.update !== 'function') return;

      for (const languageId of MINIMAP_LANGUAGES) {
        if (this.isDisposed()) return;
        const langCfg = vscode.workspace.getConfiguration('editor.minimap', { languageId });
        const rxVal = langCfg.inspect('markSectionHeaderRegex')?.[prop];
        if (rxVal !== desiredRegex && isManagedMinimapRegex(rxVal)) {
          await langCfg.update('markSectionHeaderRegex', desiredRegex, target, true);
        }
        const szVal = langCfg.inspect('sectionHeaderFontSize')?.[prop];
        if (
          szVal !== desiredSize && (
            szVal === undefined ||
            szVal === DEFAULT_MINIMAP_FONT_SIZE ||
            szVal === EXTENSION_MINIMAP_FONT_SIZE ||
            (prevSize !== undefined && szVal === prevSize)
          )
        ) {
          await langCfg.update('sectionHeaderFontSize', desiredSize, target, true);
        }
      }

      await store?.update('minimapManaged', true);
      await store?.update('minimapManagedFontSize', desiredSize);
    });
    return this.syncing;
  }

  syncMinimapCommentHeaders() {
    return this.sync();
  }

  async toggle() {
    if (this.isDisposed()) return undefined;
    const cfg = this.config();
    const next = cfg.get('minimap.commentHeaders', DEFAULT_MINIMAP_COMMENT_HEADERS) !== true;
    const scope = cfg.inspect?.('minimap.commentHeaders');
    const target = scope?.workspaceValue !== undefined
      ? this.vscode.ConfigurationTarget?.Workspace
      : this.vscode.ConfigurationTarget?.Global;
    await cfg.update('minimap.commentHeaders', next, target);
    await this.sync();
    this.vscode.window?.showInformationMessage?.(`缩略图注释放大已${next ? '开启' : '关闭'}。`);
    return next;
  }

  toggleMinimapCommentHeaders() {
    return this.toggle();
  }

  async configure() {
    if (this.isDisposed()) return undefined;
    const cfg = this.config();
    const currentlyEnabled = cfg.get('minimap.commentHeaders', DEFAULT_MINIMAP_COMMENT_HEADERS) === true;
    const currentStyles = normalizeCommentStyles(cfg.get('minimap.commentStyles', DEFAULT_MINIMAP_COMMENT_STYLES));
    const activeSet = new Set(currentlyEnabled ? currentStyles : []);

    const items = STYLE_QUICK_PICK_ITEMS.map(item => ({
      ...item,
      picked: activeSet.has(item.value),
    }));

    const picked = await this.vscode.window.showQuickPick(items, {
      canPickMany: true,
      title: '配置缩略图注释风格与开关（勾选任一项自动开启总开关，全部取消自动关闭）',
      placeHolder: '可多选组合 block / divider / line 后按回车确认（// MARK: 标题 与 // #region 始终支持）',
    });
    if (!Array.isArray(picked) || this.isDisposed()) return undefined;

    const styles = normalizeCommentStyles(
      picked.map(item => (typeof item === 'string' ? item : (item?.value ?? item?.style)))
    );
    const enabled = styles.length > 0;

    const chScope = cfg.inspect?.('minimap.commentHeaders');
    const stScope = cfg.inspect?.('minimap.commentStyles');
    const useWorkspace = chScope?.workspaceValue !== undefined || stScope?.workspaceValue !== undefined;
    const target = useWorkspace
      ? this.vscode.ConfigurationTarget?.Workspace
      : this.vscode.ConfigurationTarget?.Global;

    await cfg.update('minimap.commentStyles', styles, target);
    await cfg.update('minimap.commentHeaders', enabled, target);
    await this.sync();
    this.vscode.window?.showInformationMessage?.(
      enabled ? `缩略图注释放大已开启（${styles.join(', ')}）。` : '缩略图注释放大已关闭。'
    );
    return { enabled, styles };
  }

  configureMinimapCommentHeaders() {
    return this.configure();
  }

  dispose() {
    this.disposed = true;
    while (this._subscriptions.length) {
      this._subscriptions.pop()?.dispose?.();
    }
  }
}

module.exports = {
  MINIMAP_LANGUAGES,
  MINIMAP_COMMENT_STYLES,
  DEFAULT_MINIMAP_COMMENT_HEADERS,
  DEFAULT_MINIMAP_COMMENT_STYLES,
  DEFAULT_MINIMAP_MARK_REGEX,
  LEGACY_V030_MINIMAP_MARK_REGEX,
  DEFAULT_MINIMAP_FONT_SIZE,
  EXTENSION_MINIMAP_FONT_SIZE,
  STYLE_QUICK_PICK_ITEMS,
  normalizeCommentStyles,
  buildMinimapMarkRegex,
  DEFAULT_FPGA_MINIMAP_REGEX,
  isManagedMinimapRegex,
  MinimapHeaders,
};
