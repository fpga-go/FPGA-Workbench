'use strict';

const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { test } = require('node:test');

const {
  CursorGuides,
  FPGA_CURSOR_LANGUAGES,
  CURSOR_STYLES,
  CURSOR_SHAPES,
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
  isCursorDocumentSupported
} = require('../src/cursor-guides');

class Emitter {
  listeners = new Set();
  event = listener => {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  };
  fire(value) {
    for (const listener of [...this.listeners]) listener(value);
  }
}

const comparePosition = (a, b) => a.line - b.line || a.character - b.character;

class Range {
  constructor(a, b, c, d) {
    this.start = typeof a === 'number' ? { line: a, character: b } : a;
    this.end = typeof a === 'number' ? { line: c, character: d } : b;
  }
  get isEmpty() {
    return comparePosition(this.start, this.end) === 0;
  }
}

class Selection extends Range {
  constructor(a, b, c, d) {
    const anchor = typeof a === 'number' ? { line: a, character: b } : a;
    const active = typeof a === 'number' ? { line: c, character: d } : b;
    const forward = comparePosition(anchor, active) <= 0;
    super(forward ? anchor : active, forward ? active : anchor);
    this.anchor = anchor;
    this.active = active;
  }
  get isReversed() {
    return comparePosition(this.anchor, this.active) > 0;
  }
}

class ThemeColor {
  constructor(id) {
    this.id = id;
  }
}

function createHarness(initialConfig = {}) {
  const config = new Map(Object.entries(initialConfig));
  const workspaceOverrides = new Set(initialConfig.__workspaceKeys || []);
  config.delete('__workspaceKeys');

  const events = Object.fromEntries(
    ['selection', 'ranges', 'active', 'visible', 'options', 'theme', 'change', 'open', 'close', 'configuration']
      .map(name => [name, new Emitter()])
  );

  const types = [];
  const editors = [];
  const statusItems = [];
  const messages = [];
  const executedCommands = [];
  const configWrites = [];
  const quickPickQueue = [];
  const quickPickCalls = [];
  const inputBoxQueue = [];
  const inputBoxCalls = [];
  let docCounter = 0;

  const theme = { kind: 2 };

  const vscode = {
    Range,
    Selection,
    ThemeColor,
    Position: class {
      constructor(line, character) {
        this.line = line;
        this.character = character;
      }
    },
    TextEditorCursorStyle: {
      Line: 1,
      Block: 2,
      Underline: 3,
      LineThin: 4,
      BlockOutline: 5,
      UnderlineThin: 6
    },
    DecorationRangeBehavior: { ClosedClosed: 1 },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    commands: {
      async executeCommand(name, ...args) {
        executedCommands.push({ name, args });
      }
    },
    window: {
      visibleTextEditors: [],
      activeTextEditor: undefined,
      activeColorTheme: theme,
      createTextEditorDecorationType(options) {
        const type = {
          options,
          disposeCount: 0,
          dispose() {
            this.disposeCount++;
            for (const ed of editors) ed.applied.delete(this);
          }
        };
        types.push(type);
        return type;
      },
      createStatusBarItem(alignment, priority) {
        const item = {
          alignment,
          priority,
          text: '',
          tooltip: '',
          name: '',
          command: undefined,
          visible: false,
          disposeCount: 0,
          show() { this.visible = true; },
          hide() { this.visible = false; },
          dispose() { this.disposeCount++; this.visible = false; }
        };
        statusItems.push(item);
        return item;
      },
      async showQuickPick(items, options) {
        quickPickCalls.push({ items, options });
        const responder = quickPickQueue.shift();
        if (typeof responder === 'function') return responder(items, options);
        return responder;
      },
      async showInputBox(options) {
        inputBoxCalls.push(options);
        const responder = inputBoxQueue.shift();
        if (typeof responder === 'function') return responder(options);
        return responder;
      },
      showInformationMessage(msg) {
        messages.push(msg);
      },
      onDidChangeTextEditorSelection: events.selection.event,
      onDidChangeTextEditorVisibleRanges: events.ranges.event,
      onDidChangeActiveTextEditor: events.active.event,
      onDidChangeVisibleTextEditors: events.visible.event,
      onDidChangeTextEditorOptions: events.options.event,
      onDidChangeActiveColorTheme: events.theme.event
    },
    workspace: {
      getConfiguration(section) {
        assert.equal(section, 'fpgaWorkbench', 'CursorGuides must only read fpgaWorkbench configuration');
        return {
          get(key, fallback) {
            return config.has(key) ? config.get(key) : fallback;
          },
          inspect(key) {
            return {
              key: `fpgaWorkbench.${key}`,
              globalValue: !workspaceOverrides.has(key) && config.has(key) ? config.get(key) : undefined,
              workspaceValue: workspaceOverrides.has(key) ? config.get(key) : undefined
            };
          },
          async update(key, value, target) {
            configWrites.push({ key, value, target });
            if (target === 2) workspaceOverrides.add(key);
            config.set(key, value);
            events.configuration.fire({
              affectsConfiguration: name =>
                name === 'fpgaWorkbench' ||
                name === 'fpgaWorkbench.cursor' ||
                name === `fpgaWorkbench.${key}`
            });
          }
        };
      },
      onDidChangeTextDocument: events.change.event,
      onDidOpenTextDocument: events.open.event,
      onDidCloseTextDocument: events.close.event,
      onDidChangeConfiguration: events.configuration.event
    }
  };

  function makeDocument(languageId = 'verilog', linesOrText = 'wire clk;', uri = `file:///rtl-${++docCounter}.v`) {
    let lines = Array.isArray(linesOrText) ? [...linesOrText] : String(linesOrText).split(/\r\n|\n|\r/);
    let lineAtCalls = 0;
    let getTextCalls = 0;
    const scheme = uri.split(':')[0];
    return {
      languageId,
      version: 1,
      isClosed: false,
      uri: { scheme, toString: () => uri },
      get lineCount() { return lines.length; },
      get lineAtCalls() { return lineAtCalls; },
      get getTextCalls() { return getTextCalls; },
      resetCounters() { lineAtCalls = 0; getTextCalls = 0; },
      lineAt(index) {
        lineAtCalls++;
        assert.ok(index >= 0 && index < lines.length, `lineAt(${index}) out of bounds [0, ${lines.length})`);
        return { lineNumber: index, text: lines[index] };
      },
      getText() {
        getTextCalls++;
        return lines.join('\n');
      },
      setLines(nextLines) {
        lines = Array.isArray(nextLines) ? [...nextLines] : String(nextLines).split(/\r\n|\n|\r/);
        this.version++;
      }
    };
  }

  function makeEditor(document, {
    visibleRanges = [new Range(0, 0, Math.max(0, document.lineCount - 1), 0)],
    selection = new Selection(0, 0, 0, 0),
    tabSize = 4,
    cursorStyle = 1
  } = {}) {
    const editor = {
      document,
      visibleRanges,
      selections: [selection],
      options: { tabSize, cursorStyle },
      applied: new Map(),
      get selection() { return this.selections[0]; },
      set selection(sel) { this.selections = [sel]; },
      setDecorations(type, rangesOrOptions) {
        assert.equal(type.disposeCount, 0, 'Disposed decoration type must never be reused');
        this.applied.set(type, rangesOrOptions);
      }
    };
    editors.push(editor);
    return editor;
  }

  return {
    vscode,
    events,
    types,
    editors,
    statusItems,
    messages,
    executedCommands,
    configWrites,
    quickPickQueue,
    quickPickCalls,
    inputBoxQueue,
    inputBoxCalls,
    config,
    workspaceOverrides,
    theme,
    makeDocument,
    makeEditor,
    setVisible(list, active = list[0]) {
      vscode.window.visibleTextEditors = list;
      vscode.window.activeTextEditor = active;
      events.visible.fire(list);
      events.active.fire(active);
    },
    setConfig(key, value) {
      config.set(key, value);
      events.configuration.fire({
        affectsConfiguration: name =>
          name === 'fpgaWorkbench' ||
          name === 'fpgaWorkbench.cursor' ||
          name === `fpgaWorkbench.${key}`
      });
    },
    moveCursor(editor, line, character, anchorLine = line, anchorChar = character) {
      editor.selections = [new Selection(anchorLine, anchorChar, line, character)];
      events.selection.fire({ textEditor: editor, selections: editor.selections });
    },
    scroll(editor, visibleRanges) {
      editor.visibleRanges = visibleRanges;
      events.ranges.fire({ textEditor: editor, visibleRanges });
    }
  };
}

test('charVisualWidth handles ASCII, CJK, punctuation, fullwidth, combining marks, and astral emoji', () => {
  assert.equal(FPGA_CURSOR_LANGUAGES.length, 8);
  assert.deepEqual(FPGA_CURSOR_LANGUAGES, [
    'verilog', 'systemverilog', 'vhdl', 'xdc', 'sdc', 'pdc', 'lpf', 'tcl'
  ]);
  assert.deepEqual(CURSOR_STYLES, ['block', 'crosshair', 'line']);
  assert.deepEqual(CURSOR_SHAPES, ['inherit', 'block', 'outline']);

  assert.equal(charVisualWidth('a'.codePointAt(0)), 1);
  assert.equal(charVisualWidth('0'.codePointAt(0)), 1);
  assert.equal(charVisualWidth('_'), 1);

  assert.equal(charVisualWidth(0x200B), 0);
  assert.equal(charVisualWidth(0x0301), 0);
  assert.equal(charVisualWidth(0xFE0F), 0);
  assert.equal(charVisualWidth(0x0A), 0);

  assert.equal(charVisualWidth('中'.codePointAt(0)), 2);
  assert.equal(charVisualWidth(0x3000), 2);
  assert.equal(charVisualWidth('、'.codePointAt(0)), 2);
  assert.equal(charVisualWidth('【'.codePointAt(0)), 2);
  assert.equal(charVisualWidth('（'.codePointAt(0)), 2);
  assert.equal(charVisualWidth('あ'.codePointAt(0)), 2);
  assert.equal(charVisualWidth('한'.codePointAt(0)), 2);
  assert.equal(charVisualWidth('🚀'.codePointAt(0)), 2);
  assert.equal(charVisualWidth('𠮷'.codePointAt(0)), 2);
});

test('visualColumnAt and columnTargetForLine align accurately across Tabs, CJK comments, surrogate pairs, and short/blank lines', () => {
  const portLine = '\tinput\twire [7:0] data_i, // 输入🚀端口';
  assert.equal(visualColumnAt(portLine, 0, 4), 0);
  assert.equal(visualColumnAt(portLine, 1, 4), 4);
  assert.equal(visualColumnAt(portLine, 6, 4), 9);
  assert.equal(visualColumnAt(portLine, 7, 4), 12);
  assert.equal(visualColumnAt('\twire', 1, 8), 8);

  const cjkLine = '// 状态🚀机A';
  assert.equal(visualColumnAt(cjkLine, 3, 4), 3);
  assert.equal(visualColumnAt(cjkLine, 4, 4), 5);
  assert.equal(visualColumnAt(cjkLine, 5, 4), 7);
  assert.equal(visualColumnAt(cjkLine, 7, 4), 9);
  assert.equal(visualColumnAt(cjkLine, 8, 4), 11);

  const hitEmoji = columnTargetForLine(cjkLine, 7, 4);
  assert.equal(hitEmoji.inLine, true);
  assert.equal(hitEmoji.index, 5);
  assert.equal(hitEmoji.nextIndex, 7, 'Must span full UTF-16 surrogate pair without splitting');

  const hitAfterEmoji = columnTargetForLine(cjkLine, 11, 4);
  assert.equal(hitAfterEmoji.inLine, true);
  assert.equal(hitAfterEmoji.index, 8);
  assert.equal(hitAfterEmoji.nextIndex, 9);

  const shortTarget = columnTargetForLine('end', 11, 4);
  assert.equal(shortTarget.pastEnd, true);
  assert.equal(shortTarget.lineLen, 3);
  assert.equal(shortTarget.endVisualCol, 3);
  assert.equal(shortTarget.gapCols, 8);

  const emptyAtZero = columnTargetForLine('', 0, 4);
  assert.equal(emptyAtZero.pastEnd, true);
  assert.equal(emptyAtZero.lineLen, 0);
  assert.equal(emptyAtZero.gapCols, 0);

  const emptyAtCol12 = columnTargetForLine('', 12, 4);
  assert.equal(emptyAtCol12.pastEnd, true);
  assert.equal(emptyAtCol12.lineLen, 0);
  assert.equal(emptyAtCol12.gapCols, 12);
});

test('formatRulerText, formatInlinePositionText, and resolveCursorColors cover all display modes', () => {
  assert.equal(formatRulerText({ line: 1, column: 1, lineCount: 1, enabled: true }), '$(target) 行 1, 列 1 · 全');
  assert.equal(
    formatRulerText({
      line: 5,
      column: 10,
      lineCount: 20,
      enabled: true,
      visibleRanges: [new Range(0, 0, 19, 0)]
    }),
    '$(target) 行 5, 列 10 · 全'
  );

  const partialViewport = [new Range(10, 0, 40, 0)];
  assert.equal(
    formatRulerText({ line: 1, column: 4, lineCount: 200, enabled: true, visibleRanges: [new Range(0, 0, 30, 0)] }),
    '$(target) 行 1, 列 4 · 顶'
  );
  assert.equal(
    formatRulerText({ line: 128, column: 24, lineCount: 284, enabled: true, visibleRanges: partialViewport }),
    '$(target) 行 128, 列 24 · 45%'
  );
  assert.equal(
    formatRulerText({ line: 200, column: 2, lineCount: 200, enabled: true, visibleRanges: [new Range(170, 0, 199, 0)] }),
    '$(target) 行 200, 列 2 · 底'
  );

  assert.equal(
    formatRulerText({ line: 128, column: 24, lineCount: 284, enabled: false }),
    '$(circle-slash) 行 128, 列 24'
  );

  assert.equal(formatInlinePositionText({ line: 128, column: 24 }), '行 128, 列 24');
  assert.equal(
    formatInlinePositionText({ line: 128, column: 24, selectedChars: 12 }),
    '行 128, 列 24 · 选 12字符'
  );
  assert.equal(
    formatInlinePositionText({ line: 128, column: 24, selectedLines: 4 }),
    '行 128, 列 24 · 选 4行'
  );

  assert.equal(parseHexColor(''), null);
  assert.equal(parseHexColor('#123'), null);
  assert.equal(resolveCursorColors('invalid'), DEFAULT_CURSOR_COLORS);

  const custom6 = resolveCursorColors('#ff8800');
  assert.match(custom6.dark.line, /^rgba\(255, 136, 0, 0\.62\)$/);
  assert.match(custom6.dark.blockLineBg, /^rgba\(255, 136, 0, 0\.15\)$/);
  assert.match(custom6.light.blockLineBg, /^rgba\(255, 136, 0, 0\.13\)$/);

  const custom8 = resolveCursorColors('#00bcd480');
  assert.ok(custom8.dark.line.startsWith('rgba(0, 188, 212, 0.502)'));
});

test('CursorGuides defaults to borderless block bands + native inherit cursorStyle with inlinePosition and statusBar OFF by default', () => {
  const h = createHarness();
  const doc = h.makeDocument('systemverilog', [
    'module fifo_ctrl (',
    '\tinput  logic       clk_i,      // 系统时钟',
    '',
    '  output logic [7:0] data_o',
    ');',
    'endmodule'
  ]);
  const editor = h.makeEditor(doc, {
    selection: new Selection(1, 37, 1, 37), // on '时' in '\tinput  logic       clk_i,      // 系统时钟'
    tabSize: 4,
    cursorStyle: h.vscode.TextEditorCursorStyle.Line
  });
  h.setVisible([editor]);

  const guides = new CursorGuides(h.vscode);
  const snap = guides.snapshot();

  // Verify ALL out-of-the-box 0.4.1 defaults: style='block', cursorStyle='inherit' (leaves native Line cursor untouched!), inlinePosition=false, statusBar=false
  assert.deepEqual(snap.config, {
    enabled: true,
    cursorStyle: 'inherit',
    horizontal: true,
    vertical: true,
    style: 'block',
    scope: 'fpga',
    inlinePosition: false,
    statusBar: false,
    color: '',
    colorColumns: [],
    colorColumnColor: ''
  });
  assert.equal(editor.options.cursorStyle, h.vscode.TextEditorCursorStyle.Line, 'Default inherit cursorStyle must keep native Line caret untouched');
  assert.equal(h.configWrites.length, 0, 'Must never write settings.json on startup');
  assert.equal(snap.statusBar.visible, false, 'Status bar ruler must be hidden by default');
  assert.equal(h.statusItems[0].visible, false);
  assert.equal(snap.editors[0].counts.inlinePosition, 0, 'Inline position badge must be off by default');

  const expectedCol = visualColumnAt(doc.lineAt(1).text, 37, 4);
  assert.equal(expectedCol, 42);
  assert.equal(snap.editors[0].visualColumn, 42);

  // 4 borderless decoration types in default 'block' mode
  assert.equal(h.types.length, 4);
  const [horizontalType, verticalInLineType, verticalPastEndType, inlineType] = h.types;

  assert.equal(horizontalType.options.borderWidth, undefined, 'Default block horizontal band must be borderless');
  assert.equal(horizontalType.options.backgroundColor, DEFAULT_CURSOR_COLORS.dark.blockLineBg);
  assert.equal(verticalInLineType.options.borderWidth, undefined, 'Default block vertical band must be borderless');
  assert.equal(verticalInLineType.options.backgroundColor, DEFAULT_CURSOR_COLORS.dark.blockColBg);
  assert.equal(inlineType.options.after.margin, INLINE_POSITION_MARGIN);
  assert.equal(INLINE_POSITION_MARGIN, '0 0 0 2.5ch');
  assert.equal(editor.applied.get(inlineType).length, 0);

  assert.equal(editor.applied.get(horizontalType).length, 1);
  assert.equal(editor.applied.get(horizontalType)[0].start.line, 1);

  const inLineRanges = editor.applied.get(verticalInLineType);
  assert.equal(inLineRanges.length, 1);
  assert.deepEqual(inLineRanges[0], new Range(1, 37, 1, 38));

  const pastEndOpts = editor.applied.get(verticalPastEndType);
  assert.equal(pastEndOpts.length, 5);
  const emptyLineOpt = pastEndOpts.find(opt => opt.range.start.line === 2);
  assert.equal(emptyLineOpt.renderOptions.after.margin, '0 0 0 42ch');
  assert.equal(emptyLineOpt.renderOptions.after.width, '1ch');

  // Enable cursor.inlinePosition -> renders 2.5ch-gapped EOL badge without colliding with pastEnd
  h.setConfig('cursor.inlinePosition', true);
  const inlineOpts = editor.applied.get(inlineType);
  assert.equal(inlineOpts.length, 1);
  assert.equal(inlineOpts[0].renderOptions.after.contentText, '行 2, 列 43');
  assert.equal(inlineOpts[0].renderOptions.after.margin, '0 0 0 2.5ch');

  // Move cursor to empty line 2 col 0 -> active line skips pastEnd vertical attachment
  h.moveCursor(editor, 2, 0);
  const pastEndOnEmptyActive = editor.applied.get(verticalPastEndType);
  assert.equal(
    pastEndOnEmptyActive.some(opt => opt.range.start.line === 2),
    false,
    'Active line must skip pastEnd vertical after attachment so inline position badge never collides'
  );
  assert.equal(editor.applied.get(inlineType)[0].renderOptions.after.contentText, '行 3, 列 1');

  // Single-line CJK selection -> '系统时钟' = 4字符
  h.moveCursor(editor, 1, 39, 1, 35);
  assert.equal(editor.applied.get(inlineType)[0].renderOptions.after.contentText, '行 2, 列 47 · 选 4字符');

  // Multi-line selection -> 4行
  h.moveCursor(editor, 4, 2, 1, 1);
  assert.equal(editor.applied.get(inlineType)[0].renderOptions.after.contentText, '行 5, 列 3 · 选 4行');

  guides.dispose();
  assert.equal(editor.options.cursorStyle, h.vscode.TextEditorCursorStyle.Line, 'dispose() must restore original cursorStyle');
});

test('CursorGuides leaves cursorStyle untouched under default inherit, applies opt-in Block/BlockOutline, and restores cleanly', () => {
  const h = createHarness();
  const svDoc = h.makeDocument('verilog', ['wire clk;']);
  const mdDoc = h.makeDocument('markdown', ['# readme']);

  const svEd = h.makeEditor(svDoc, { cursorStyle: h.vscode.TextEditorCursorStyle.Underline });
  const mdEd = h.makeEditor(mdDoc, { cursorStyle: h.vscode.TextEditorCursorStyle.LineThin });
  h.setVisible([svEd, mdEd], svEd);

  const guides = new CursorGuides(h.vscode);
  // Out of the box ('inherit'), BOTH editors keep their native cursorStyle untouched!
  assert.equal(svEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.Underline);
  assert.equal(mdEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.LineThin);

  // Opt in to 'block' -> svEd gets Block (2), unsupported mdEd keeps LineThin (4)
  h.setConfig('cursor.cursorStyle', 'block');
  assert.equal(svEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.Block);
  assert.equal(mdEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.LineThin);

  // Switch cursorStyle -> 'outline' (BlockOutline = 5), keeping original Underline (3) remembered
  h.setConfig('cursor.cursorStyle', 'outline');
  assert.equal(svEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.BlockOutline);

  // Switch scope -> 'all' -> mdEd also gets BlockOutline (5)
  h.setConfig('cursor.scope', 'all');
  assert.equal(mdEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.BlockOutline);

  // Switch scope back to 'fpga' -> mdEd restores back to LineThin (4)!
  h.setConfig('cursor.scope', 'fpga');
  assert.equal(mdEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.LineThin);
  assert.equal(svEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.BlockOutline);

  // Switch cursorStyle back to 'inherit' -> svEd restores back to Underline (3)!
  h.setConfig('cursor.cursorStyle', 'inherit');
  assert.equal(svEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.Underline);

  // Opt in to 'block' again, then disable cursor.enabled -> restores Underline (3)!
  h.setConfig('cursor.cursorStyle', 'block');
  assert.equal(svEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.Block);
  h.setConfig('cursor.enabled', false);
  assert.equal(svEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.Underline);

  // Re-enable, then hide svEd from visibleTextEditors -> restores Underline (3)!
  h.setConfig('cursor.enabled', true);
  assert.equal(svEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.Block);
  h.setVisible([mdEd], mdEd);
  assert.equal(svEd.options.cursorStyle, h.vscode.TextEditorCursorStyle.Underline);

  guides.dispose();
});

test('CursorGuides stays O(viewport) on 50,000-line RTL files without reading full document text', () => {
  const h = createHarness();
  const lines = Array.from({ length: 50000 }, (_, idx) =>
    idx % 7 === 0 ? '' : `\twire [31:0] sig_${idx} = data_in_${idx}; // 通道 ${idx}`
  );
  const doc = h.makeDocument('verilog', lines);
  const editor = h.makeEditor(doc, {
    visibleRanges: [new Range(25000, 0, 25040, 0)],
    selection: new Selection(25020, 12, 25020, 12)
  });
  h.setVisible([editor]);

  const guides = new CursorGuides(h.vscode);
  doc.resetCounters();

  const iterations = 20;
  const t0 = performance.now();
  for (let step = 0; step < iterations; step++) {
    h.moveCursor(editor, 25010 + step, (step % 15) + 1);
  }
  const elapsedMs = performance.now() - t0;
  const avgMs = elapsedMs / iterations;

  assert.equal(doc.getTextCalls, 0, 'Must never call document.getText() on large files');
  assert.ok(doc.lineAtCalls <= iterations * 75, `Expected O(viewport) lineAt calls, got ${doc.lineAtCalls}`);
  assert.ok(avgMs < 5, `Expected fast O(viewport) cursor update, got ${avgMs.toFixed(3)}ms/move`);

  const deduped = collectViewportLines([new Range(10, 0, 20, 0), new Range(25, 0, 35, 0)], 50000, 15);
  assert.equal(deduped.length, 51);
  assert.equal(new Set(deduped).size, 51);

  guides.dispose();
});

test('CursorGuides supports block/crosshair/line styles, custom color, scope fpga vs all, and multi-pane editors', () => {
  const h = createHarness({ 'cursor.color': '#00bcd4' });
  const svDoc = h.makeDocument('systemverilog', ['logic a;', '']);
  const vhdlDoc = h.makeDocument('vhdl', ['signal b : std_logic;', '']);
  const mdDoc = h.makeDocument('markdown', ['# Docs', '']);
  const outDoc = h.makeDocument('plaintext', ['build log'], 'output:fpga-log');

  const svEd = h.makeEditor(svDoc, { selection: new Selection(0, 6, 0, 6) });
  const vhdlEd = h.makeEditor(vhdlDoc, { selection: new Selection(0, 7, 0, 7) });
  const mdEd = h.makeEditor(mdDoc, { selection: new Selection(0, 2, 0, 2) });
  const outEd = h.makeEditor(outDoc, { selection: new Selection(0, 2, 0, 2) });

  h.setVisible([svEd, vhdlEd, mdEd, outEd], svEd);
  const guides = new CursorGuides(h.vscode);

  // Default 'block' style: horizontalType has backgroundColor and NO borderWidth; pastEnd width is '1ch'
  const [blockHoriz, blockInLine, blockPastEnd] = h.types;
  assert.equal(blockHoriz.options.borderWidth, undefined);
  assert.match(blockHoriz.options.backgroundColor, /^rgba\(0, 188, 212,/);
  assert.match(blockInLine.options.backgroundColor, /^rgba\(0, 188, 212,/);
  assert.equal(svEd.applied.get(blockPastEnd)[0].renderOptions.after.width, '1ch');

  // Multi-pane: svEd and vhdlEd are decorated; mdEd and outEd are NOT under scope='fpga'
  assert.equal(svEd.applied.get(blockHoriz).length, 1);
  assert.equal(vhdlEd.applied.get(blockHoriz).length, 1);
  assert.equal(mdEd.applied.size, 0);
  assert.equal(outEd.applied.size, 0);

  // Switch to 'crosshair' style -> subtle background + 1px bottom/left border
  h.setConfig('cursor.style', 'crosshair');
  assert.equal(blockHoriz.disposeCount, 1);
  const [crossHoriz, crossInLine, crossPastEnd] = h.types.slice(-4);
  assert.match(crossHoriz.options.backgroundColor, /^rgba\(0, 188, 212,/);
  assert.equal(crossHoriz.options.borderWidth, '0 0 1px 0');
  assert.equal(crossInLine.options.borderWidth, '0 0 0 1px');
  assert.equal(svEd.applied.get(crossPastEnd)[0].renderOptions.after.width, '1px');

  // Switch to 'line' style -> pure 1px borders with NO backgroundColor
  h.setConfig('cursor.style', 'line');
  const [lineHoriz, lineInLine, linePastEnd] = h.types.slice(-4);
  assert.equal(lineHoriz.options.backgroundColor, undefined);
  assert.equal(lineHoriz.options.borderWidth, '0 0 1px 0');
  assert.equal(lineInLine.options.backgroundColor, undefined);
  assert.equal(lineInLine.options.borderWidth, '0 0 0 1px');
  assert.equal(svEd.applied.get(linePastEnd)[0].renderOptions.after.width, '1px');

  // Switch scope to 'all' -> mdEd becomes decorated, while output-scheme outEd and closed docs stay excluded!
  h.setConfig('cursor.scope', 'all');
  assert.equal(mdEd.applied.get(lineHoriz).length, 1);
  assert.equal(outEd.applied.size, 0);

  mdDoc.isClosed = true;
  h.events.close.fire(mdDoc);
  assert.equal(mdEd.applied.get(lineHoriz)?.length ?? 0, 0);

  guides.dispose();
});

test('CursorGuides status bar gVim ruler is off by default and tracks 顶/底/全/%, disabled state, tooltip, and visibility when enabled', () => {
  const h = createHarness();
  const lines = Array.from({ length: 100 }, (_, i) => `  wire sig_${i};`);
  const doc = h.makeDocument('xdc', lines, 'file:///timing.xdc');
  const editor = h.makeEditor(doc, {
    visibleRanges: [new Range(0, 0, 25, 0)],
    selection: new Selection(0, 2, 0, 2)
  });
  h.setVisible([editor]);

  const guides = new CursorGuides(h.vscode);
  const bar = h.statusItems[0];
  assert.equal(bar.command, 'fpgaWorkbench.configureCursorGuides');
  assert.equal(bar.priority, 100.5);
  assert.equal(bar.visible, false, 'Status bar ruler must default to off');

  // Enable cursor.statusBar -> shows live gVim ruler
  h.setConfig('cursor.statusBar', true);
  assert.equal(bar.visible, true);
  assert.equal(bar.text, '$(target) 行 1, 列 3 · 顶');
  assert.match(bar.tooltip, /行 1 \/ 100，视觉列 3（字符列 3）/);
  assert.match(bar.tooltip, /保持原生竖线光标 · 经典色块/);
  assert.match(bar.tooltip, /点击配置 gVim 十字光标与行列提示/);

  h.scroll(editor, [new Range(30, 0, 60, 0)]);
  h.moveCursor(editor, 49, 7);
  assert.equal(bar.text, '$(target) 行 50, 列 8 · 50%');

  h.scroll(editor, [new Range(75, 0, 99, 0)]);
  h.moveCursor(editor, 99, 4);
  assert.equal(bar.text, '$(target) 行 100, 列 5 · 底');

  h.scroll(editor, [new Range(0, 0, 99, 0)]);
  h.moveCursor(editor, 0, 0);
  assert.equal(bar.text, '$(target) 行 1, 列 1 · 全');

  h.setConfig('cursor.enabled', false);
  assert.equal(bar.visible, true);
  assert.equal(bar.text, '$(circle-slash) 行 1, 列 1');
  assert.match(bar.tooltip, /十字光标：已关闭/);

  h.setConfig('cursor.statusBar', false);
  assert.equal(bar.visible, false);

  h.setConfig('cursor.statusBar', true);
  assert.equal(bar.visible, true);
  const jsonEd = h.makeEditor(h.makeDocument('json', '{}', 'file:///a.json'));
  h.setVisible([editor, jsonEd], jsonEd);
  assert.equal(bar.visible, false);

  guides.dispose();
});

test('CursorGuides toggle() and configure() QuickPick update cursorStyle, style, scope, targets, and commands cleanly', async () => {
  const h = createHarness({ __workspaceKeys: ['cursor.enabled'], 'cursor.enabled': true });
  const doc = h.makeDocument('tcl', ['set_property PACKAGE_PIN A1 [get_ports clk]'], 'file:///build.tcl');
  const editor = h.makeEditor(doc);
  h.setVisible([editor]);

  const guides = new CursorGuides(h.vscode);

  const next1 = await guides.toggle();
  assert.equal(next1, false);
  assert.equal(h.configWrites.at(-1).target, h.vscode.ConfigurationTarget.Workspace);
  assert.equal(h.messages.at(-1), 'gVim 十字光标已关闭。');

  const next2 = await guides.toggle();
  assert.equal(next2, true);
  assert.equal(h.messages.at(-1), 'gVim 十字光标已开启。');

  // configure() -> pick cursorStyle -> verify 'inherit' is listed first, switch to 'outline' and then 'block'
  h.quickPickQueue.push(
    items => items.find(i => i.id === 'cursorStyle'),
    shapeItems => {
      assert.equal(shapeItems[0].value, 'inherit', 'inherit native cursor shape must be listed first as default');
      return shapeItems.find(i => i.value === 'outline');
    }
  );
  const resShape = await guides.configure();
  assert.deepEqual(resShape, { action: 'cursorStyle', value: 'outline' });
  assert.equal(editor.options.cursorStyle, h.vscode.TextEditorCursorStyle.BlockOutline);

  h.quickPickQueue.push(
    items => items.find(i => i.id === 'cursorStyle'),
    shapeItems => shapeItems.find(i => i.value === 'inherit')
  );
  const resInherit = await guides.configure();
  assert.deepEqual(resInherit, { action: 'cursorStyle', value: 'inherit' });
  assert.equal(editor.options.cursorStyle, h.vscode.TextEditorCursorStyle.Line);

  h.quickPickQueue.push(
    items => items.find(i => i.id === 'cursorStyle'),
    shapeItems => shapeItems.find(i => i.value === 'block')
  );
  await guides.configure();
  assert.equal(editor.options.cursorStyle, h.vscode.TextEditorCursorStyle.Block);

  // configure() -> toggle horizontal
  h.quickPickQueue.push(items => items.find(i => i.id === 'horizontal'));
  const resHoriz = await guides.configure();
  assert.deepEqual(resHoriz, { action: 'horizontal', value: false });
  assert.equal(h.configWrites.at(-1).target, h.vscode.ConfigurationTarget.Global);
  assert.equal(guides.snapshot().editors[0].counts.horizontal, 0);

  // configure() -> pick style -> verify 'block' is listed first, switch to 'line'
  h.quickPickQueue.push(
    items => items.find(i => i.id === 'style'),
    styleItems => {
      assert.equal(styleItems[0].value, 'block', 'block highlight style must be listed first as default');
      return styleItems.find(i => i.value === 'line');
    }
  );
  const resStyle = await guides.configure();
  assert.deepEqual(resStyle, { action: 'style', value: 'line' });
  assert.equal(guides.snapshot().config.style, 'line');

  // configure() -> switch scope -> 'all'
  h.quickPickQueue.push(items => items.find(i => i.id === 'scope'));
  const resScope = await guides.configure();
  assert.deepEqual(resScope, { action: 'scope', value: 'all' });
  assert.equal(guides.snapshot().config.scope, 'all');

  // configure() -> gotoLine
  h.quickPickQueue.push(items => items.find(i => i.id === 'gotoLine'));
  const resGoto = await guides.configure();
  assert.deepEqual(resGoto, { action: 'gotoLine' });
  assert.equal(h.executedCommands.at(-1).name, 'workbench.action.gotoLine');

  const typesBeforeDispose = [...h.types];
  guides.dispose();
  assert.equal(guides.snapshot().disposed, true);
  assert.equal(h.statusItems[0].disposeCount, 1);
  assert.equal(editor.options.cursorStyle, h.vscode.TextEditorCursorStyle.Line);
  for (const t of typesBeforeDispose) {
    assert.equal(t.disposeCount, 1);
  }
  guides.dispose();
  h.moveCursor(editor, 0, 5);
  assert.equal(h.statusItems[0].disposeCount, 1);
});

test('CursorGuides handles all 8 FPGA languages, excluded schemes, dynamic tabSize/theme/text changes, and minimal vscode mocks', async () => {
  for (const lang of ['verilog', 'systemverilog', 'vhdl', 'xdc', 'sdc', 'pdc', 'lpf', 'tcl']) {
    assert.equal(
      isCursorDocumentSupported({ languageId: lang, isClosed: false, uri: { scheme: 'file' } }, 'fpga'),
      true,
      `${lang} should be supported in fpga scope`
    );
  }
  for (const scheme of ['output', 'debug', 'vscode-terminal', 'walkThrough']) {
    assert.equal(
      isCursorDocumentSupported({ languageId: 'verilog', isClosed: false, uri: { scheme } }, 'all'),
      false,
      `${scheme} scheme must be excluded even in all scope`
    );
  }

  const h = createHarness({ 'cursor.statusBar': true });
  delete h.vscode.ThemeColor;
  const doc = h.makeDocument('lpf', ['\tLOCATE COMP "clk" SITE "A1";', ''], 'file:///pins.lpf');
  const editor = h.makeEditor(doc, { selection: new Selection(0, 1, 0, 1), tabSize: 4 });
  h.setVisible([editor]);

  const guides = new CursorGuides(h.vscode);
  assert.equal(guides.snapshot().editors[0].visualColumn, 4);
  assert.equal(h.statusItems[0].text, '$(target) 行 1, 列 5 · 全');

  editor.options.tabSize = 8;
  h.events.options.fire({ textEditor: editor, options: editor.options });
  assert.equal(guides.snapshot().editors[0].visualColumn, 8);
  assert.equal(h.statusItems[0].text, '$(target) 行 1, 列 9 · 全');

  // Switch theme to Light -> pastEnd block uses light.blockColBg
  h.theme.kind = h.vscode.ColorThemeKind.Light;
  h.events.theme.fire(h.theme);
  const pastEndType = h.types[2];
  assert.equal(
    editor.applied.get(pastEndType)[0].renderOptions.after.backgroundColor,
    DEFAULT_CURSOR_COLORS.light.blockColBg
  );

  doc.setLines(['  \tLOCATE COMP "clk" SITE "A1";', '']);
  h.events.change.fire({ document: doc });
  assert.equal(guides.snapshot().editors[0].visualColumn, 1);

  for (const [id, expected] of [['vertical', false], ['inlinePosition', true], ['statusBar', false], ['enabled', false]]) {
    h.quickPickQueue.push(items => items.find(i => i.id === id));
    const res = await guides.configure();
    assert.equal(res.action, id);
    assert.equal(res.value, expected);
  }
  h.quickPickQueue.push(undefined);
  assert.equal(await guides.configure(), undefined);
  guides.dispose();

  const minimalVscode = {
    Position: class { constructor(l, c) { this.line = l; this.character = c; } },
    Range: class { constructor(s, e) { this.start = s; this.end = e; } },
    window: {
      activeTextEditor: {
        document: {
          languageId: 'verilog',
          isClosed: false,
          uri: { scheme: 'file', toString: () => 'file:///min.v' },
          getText: () => 'module m;\nendmodule'
        },
        selection: { start: { line: 0, character: 2 }, end: { line: 0, character: 2 }, active: { line: 0, character: 2 } },
        visibleRanges: [{ start: { line: 0, character: 0 }, end: { line: 1, character: 9 } }],
        setDecorations() {}
      },
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }),
      createTextEditorDecorationType: opts => ({ opts, dispose() {} })
    },
    workspace: {
      getConfiguration: () => ({ get: (_k, fb) => fb })
    }
  };
  const minGuides = new CursorGuides(minimalVscode);
  assert.equal(minGuides.snapshot().editors[0].counts.horizontal, 1);
  assert.equal(minGuides.snapshot().editors[0].counts.inlinePosition, 0);
  assert.equal(minGuides.snapshot().statusBar.visible, false);
  minGuides.dispose();
});

test('colorColumns aligns [16, 32, 56, 80] across empty/short/CJK/Tab lines using sequential deltaCols without drift', async () => {
  // 1. Pure delta math verification for [16, 32, 56, 80] (0-based targets [15, 31, 55, 79])
  assert.deepEqual(normalizeColorColumns([80, '16', 32, 16, 0, -4, '56', 9999]), [16, 32, 56, 80]);
  assert.deepEqual(normalizeColorColumns('16, 32  56，80'), [16, 32, 56, 80]);
  assert.equal(validateColorColumnsInput('16, 32, 56, 80', 500), null);
  assert.equal(validateColorColumnsInput('  ', 500), null);
  assert.match(validateColorColumnsInput('16, abc', 500), /正整数/);
  assert.match(validateColorColumnsInput('600', 500), /超出范围/);

  // On empty line "" (endVisualCol = 0):
  // col 16 (target 15): margin 15ch -> occupies [15..16)
  // col 32 (target 31): delta = 31 - 16 = 15ch -> occupies [31..32)
  // col 56 (target 55): delta = 55 - 32 = 23ch -> occupies [55..56)
  // col 80 (target 79): delta = 79 - 56 = 23ch -> occupies [79..80)
  const emptyPlan = computeColorColumnTargetsForLine('', [16, 32, 56, 80], 4);
  assert.equal(emptyPlan.inLine.length, 0);
  assert.deepEqual(
    emptyPlan.pastEnd.map(p => ({ column: p.column, deltaCols: p.deltaCols, margin: p.margin, width: p.width, contentText: p.contentText })),
    [
      { column: 16, deltaCols: 15, margin: '0 0 0 15ch', width: '1ch', contentText: '\u00a0' },
      { column: 32, deltaCols: 15, margin: '0 0 0 15ch', width: '1ch', contentText: '\u00a0' },
      { column: 56, deltaCols: 23, margin: '0 0 0 23ch', width: '1ch', contentText: '\u00a0' },
      { column: 80, deltaCols: 23, margin: '0 0 0 23ch', width: '1ch', contentText: '\u00a0' }
    ]
  );

  // Partial line of 26 cols ("  input wire [7:0] data_i,"): col 16 is inLine (index 15..16), cols 32/56/80 are pastEnd (5ch, 23ch, 23ch)
  const partialPlan = computeColorColumnTargetsForLine('  input wire [7:0] data_i,', [16, 32, 56, 80], 4);
  assert.deepEqual(partialPlan.inLine, [{ column: 16, targetCol: 15, index: 15, nextIndex: 16 }]);
  assert.deepEqual(partialPlan.pastEnd.map(p => p.deltaCols), [5, 23, 23]);

  // Interleaving moving cursor (at 0-based col 20) between fixed columns 16 (15) and 32 (31) on empty line:
  // 15 -> 15ch (occupies 15..16), 20 -> 4ch (occupies 20..21), 31 -> 10ch (occupies 31..32)!
  const interleaved = planSequentialPastEndItems(0, [
    { targetCol: 15, kind: 'colorColumn', isThinPx: false },
    { targetCol: 31, kind: 'colorColumn', isThinPx: false },
    { targetCol: 20, kind: 'cursor', isThinPx: false }
  ]);
  assert.deepEqual(interleaved.map(p => [p.kind, p.targetCol, p.deltaCols]), [
    ['colorColumn', 15, 15],
    ['cursor', 20, 4],
    ['colorColumn', 31, 10]
  ]);

  // 2. Controller integration: colorColumns works with moving cursor, independently when cursor.enabled=false, and on .qsf/.cst
  assert.equal(isCursorDocumentSupported({ languageId: 'qsf', isClosed: false, uri: { scheme: 'file' } }, 'fpga'), true);
  assert.equal(isCursorDocumentSupported({ languageId: 'cst', isClosed: false, uri: { scheme: 'file' } }, 'fpga'), true);
  assert.equal(resolveColorColumnColors('').dark, DEFAULT_COLOR_COLUMN_COLORS.dark);
  assert.match(resolveColorColumnColors('#334455').dark, /^rgba\(51, 68, 85,/);

  const h = createHarness({ 'cursor.colorColumns': [16, 32, 56, 80] });
  const doc = h.makeDocument('verilog', [
    '  input wire [7:0] data_i, // 数据输入信号说明',
    '',
    'endmodule'
  ]);
  const editor = h.makeEditor(doc, { selection: new Selection(0, 2, 0, 2) });
  h.setVisible([editor]);

  const guides = new CursorGuides(h.vscode);
  const snap1 = guides.snapshot();
  assert.deepEqual(snap1.config.colorColumns, [16, 32, 56, 80]);
  assert.ok(snap1.editors[0].counts.colorColumnInLine >= 2);
  assert.ok(snap1.editors[0].counts.colorColumnPastEnd >= 8);

  // Turning cursor.enabled = false disables moving crosshair & restores cursorStyle, while keeping fixed colorColumns active!
  h.setConfig('cursor.enabled', false);
  const snapDisabled = guides.snapshot();
  assert.equal(snapDisabled.editors[0].counts.horizontal, 0);
  assert.equal(snapDisabled.editors[0].counts.verticalInLine, 0);
  assert.ok(snapDisabled.editors[0].counts.colorColumnInLine >= 2);
  assert.ok(snapDisabled.editors[0].counts.colorColumnPastEnd >= 8);

  // 3. toggleRuler() flips both inlinePosition and statusBar on/off in one click
  assert.equal(await guides.toggleRuler(), true);
  assert.equal(guides.snapshot().config.inlinePosition, true);
  assert.equal(guides.snapshot().config.statusBar, true);
  assert.equal(h.messages.at(-1), '实时行号与列号提示已开启。');

  assert.equal(await guides.toggleRuler(), false);
  assert.equal(guides.snapshot().config.inlinePosition, false);
  assert.equal(guides.snapshot().config.statusBar, false);
  assert.equal(h.messages.at(-1), '实时行号与列号提示已关闭。');

  // 4. configureColorColumns() preset & custom inputBox flows
  h.quickPickQueue.push(items => items.find(i => i.id === '80-120'));
  assert.deepEqual(await guides.configureColorColumns(), [80, 120]);
  assert.deepEqual(guides.snapshot().config.colorColumns, [80, 120]);

  h.quickPickQueue.push(items => items.find(i => i.id === 'custom'));
  h.inputBoxQueue.push(opts => {
    assert.equal(opts.validateInput('24, 48, 72'), null);
    assert.ok(opts.validateInput('999'));
    return '48, 24, 72';
  });
  assert.deepEqual(await guides.configureColorColumns(), [24, 48, 72]);
  assert.deepEqual(guides.snapshot().config.colorColumns, [24, 48, 72]);

  h.quickPickQueue.push(items => items.find(i => i.id === 'off'));
  assert.deepEqual(await guides.configureColorColumns(), []);
  assert.deepEqual(guides.snapshot().config.colorColumns, []);

  guides.dispose();
});
