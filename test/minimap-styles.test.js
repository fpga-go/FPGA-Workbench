'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { before, after, test } = require('node:test');
const textmate = require('vscode-textmate');
const oniguruma = require('vscode-oniguruma');

const {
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
} = require('../src/minimap-headers');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function allStyleSubsets() {
  const subsets = [];
  for (let mask = 0; mask < (1 << MINIMAP_COMMENT_STYLES.length); mask++) {
    subsets.push(MINIMAP_COMMENT_STYLES.filter((_, idx) => (mask & (1 << idx)) !== 0));
  }
  return subsets;
}

function scanRawMatches(pattern, text) {
  const re = new RegExp(pattern, 'gdm');
  const results = [];
  let prevLastIndex = -1;
  let match;
  while ((match = re.exec(text)) !== null) {
    assert.ok(match[0].length > 0, `Zero-length match in pattern: ${pattern}`);
    assert.ok(re.lastIndex > prevLastIndex, `Non-advancing lastIndex at ${re.lastIndex}`);
    prevLastIndex = re.lastIndex;
    assert.ok(match.indices?.groups?.label, 'Expected indices.groups.label under gdm flags');
    const [labelStart, labelEnd] = match.indices.groups.label;
    assert.equal(text.slice(labelStart, labelEnd), match.groups.label);
    results.push({
      full: match[0],
      index: match.index,
      label: match.groups.label,
      separator: match.groups.separator || undefined,
      labelStart,
      labelEnd,
    });
  }
  return results;
}

let registry;
before(async () => {
  const wasm = fs.readFileSync(path.join(root, 'vendor/oniguruma/onig.wasm'));
  await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));
  registry = new textmate.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: patterns => new oniguruma.OnigScanner(patterns),
      createOnigString: value => new oniguruma.OnigString(value),
    }),
    loadGrammar: async scope => {
      const contribution = manifest.contributes.grammars.find(item => item.scopeName === scope);
      assert(contribution, `Unexpected external grammar ${scope}`);
      const file = path.join(root, contribution.path);
      return textmate.parseRawGrammar(fs.readFileSync(file, 'utf8'), file);
    },
  });
});
after(() => registry?.dispose());

async function tokenizeDocument(language, text) {
  const langIdx = MINIMAP_LANGUAGES.indexOf(language);
  assert.notEqual(langIdx, -1, `Unknown FPGA language ${language}`);
  const id = langIdx + 1;
  const grammar = await registry.loadGrammarWithConfiguration(`source.${language}`, id, {});
  assert.ok(grammar, `Failed to load grammar for ${language}`);

  const lines = [];
  let state = textmate.INITIAL;
  let offset = 0;
  const rawLines = text.split(/(\r?\n)/);
  for (let i = 0; i < rawLines.length; i += 2) {
    const lineText = rawLines[i];
    const eol = rawLines[i + 1] || '';
    const result = grammar.tokenizeLine2(lineText, state, 1000);
    assert.equal(result.stoppedEarly, false, `${language}: tokenizeLine2 stopped early`);
    state = result.ruleStack;
    lines.push({
      id,
      lineText,
      startOffset: offset,
      endOffset: offset + lineText.length,
      tokens: result.tokens,
    });
    offset += lineText.length + eol.length;
  }
  return lines;
}

function tokenMetadataAtOffset(tokenizedLines, docOffset) {
  let row = tokenizedLines[0];
  for (const candidate of tokenizedLines) {
    if (docOffset >= candidate.startOffset && docOffset <= candidate.endOffset) {
      row = candidate;
      break;
    }
  }
  const col = docOffset - row.startOffset;
  let value;
  for (let i = 0; i < row.tokens.length; i += 2) {
    if (row.tokens[i] > col) break;
    value = row.tokens[i + 1];
  }
  assert.notEqual(value, undefined, `Missing token metadata at offset ${docOffset}`);
  return {
    language: value & 0xff,
    type: (value >>> 8) & 3, // StandardTokenType: 0=Other, 1=Comment, 2=String, 3=RegEx
    row,
    col,
  };
}

// Simulates VS Code 1.96 findSectionHeaders: gdm regex match + StandardTokenType.Comment at label start.
async function findVSCodeSectionHeaders(language, pattern, text) {
  const tokenized = await tokenizeDocument(language, text);
  const rawMatches = scanRawMatches(pattern, text);
  const accepted = [];
  for (const m of rawMatches) {
    if (!m.label.trim()) continue;
    const meta = tokenMetadataAtOffset(tokenized, m.labelStart);
    if (meta.type === 1) {
      accepted.push({ label: m.label, separator: m.separator, line: tokenized.indexOf(meta.row) + 1 });
    }
  }
  return accepted;
}

function createMockEnv(initialConfig = {}) {
  const configGlobal = new Map(Object.entries({
    ...initialConfig,
  }));
  const configWorkspace = new Map();
  const configUpdates = [];
  const langConfigGlobal = new Map();
  const langConfigWorkspace = new Map();
  const langConfigUpdates = [];
  const globalStateMap = new Map();
  const workspaceStateMap = new Map();
  const infoMessages = [];
  const errors = [];
  const configListeners = new Set();

  let quickPickHandler = async () => undefined;
  let lastQuickPickItems = null;
  let lastQuickPickOptions = null;

  const makeStore = map => ({
    get: k => map.get(k),
    update: async (k, v) => {
      if (v === undefined) map.delete(k);
      else map.set(k, v);
    },
    map,
  });

  const ConfigurationTarget = { Global: 1, Workspace: 2 };

  const vscode = {
    ConfigurationTarget,
    window: {
      showInformationMessage: msg => { infoMessages.push(msg); },
      showQuickPick: async (items, options) => {
        lastQuickPickItems = items;
        lastQuickPickOptions = options;
        return quickPickHandler(items, options);
      },
    },
    workspace: {
      onDidChangeConfiguration: listener => {
        configListeners.add(listener);
        return { dispose: () => configListeners.delete(listener) };
      },
      getConfiguration: (section, scope) => {
        if (section === 'editor.minimap' && scope?.languageId) {
          const langId = scope.languageId;
          const key = name => `${langId}:${name}`;
          return {
            get: (name, fallback) => {
              const k = key(name);
              if (langConfigWorkspace.has(k)) return langConfigWorkspace.get(k);
              if (langConfigGlobal.has(k)) return langConfigGlobal.get(k);
              return fallback;
            },
            inspect: name => {
              const k = key(name);
              return {
                globalLanguageValue: langConfigGlobal.get(k),
                workspaceLanguageValue: langConfigWorkspace.get(k),
              };
            },
            update: async (name, value, target, overrideInLanguage) => {
              langConfigUpdates.push({ languageId: langId, name, value, target, overrideInLanguage });
              const map = target === ConfigurationTarget.Workspace ? langConfigWorkspace : langConfigGlobal;
              const k = key(name);
              if (value === undefined) map.delete(k);
              else map.set(k, value);
            },
          };
        }

        return {
          get: (name, fallback) => {
            if (configWorkspace.has(name)) return configWorkspace.get(name);
            if (configGlobal.has(name)) return configGlobal.get(name);
            return fallback;
          },
          inspect: name => ({
            globalValue: configGlobal.get(name),
            workspaceValue: configWorkspace.get(name),
          }),
          update: async (name, value, target) => {
            configUpdates.push({ name, value, target });
            const map = target === ConfigurationTarget.Workspace ? configWorkspace : configGlobal;
            if (value === undefined) map.delete(name);
            else map.set(name, value);
          },
        };
      },
    },
  };

  const context = {
    globalState: makeStore(globalStateMap),
    workspaceState: makeStore(workspaceStateMap),
  };

  return {
    vscode,
    context,
    configGlobal,
    configWorkspace,
    configUpdates,
    langConfigGlobal,
    langConfigWorkspace,
    langConfigUpdates,
    globalStateMap,
    workspaceStateMap,
    infoMessages,
    errors,
    setQuickPick: fn => { quickPickHandler = fn; },
    getLastQuickPick: () => ({ items: lastQuickPickItems, options: lastQuickPickOptions }),
    fireConfigChange: changedKey => {
      const event = {
        affectsConfiguration: candidate =>
          changedKey === candidate || changedKey.startsWith(`${candidate}.`) || candidate.startsWith(`${changedKey}.`),
      };
      for (const listener of configListeners) listener(event);
    },
  };
}

test('exports, normalizeCommentStyles, and isManagedMinimapRegex satisfy contract across all 8 subsets', () => {
  assert.deepEqual(MINIMAP_LANGUAGES, ['verilog', 'systemverilog', 'vhdl', 'xdc', 'sdc', 'pdc', 'lpf', 'tcl']);
  assert.deepEqual(MINIMAP_COMMENT_STYLES, ['block', 'divider', 'line']);
  assert.equal(DEFAULT_MINIMAP_COMMENT_HEADERS, false);
  assert.deepEqual(DEFAULT_MINIMAP_COMMENT_STYLES, ['block']);
  assert.equal(DEFAULT_MINIMAP_FONT_SIZE, 9);
  assert.equal(EXTENSION_MINIMAP_FONT_SIZE, 12);
  assert.equal(DEFAULT_FPGA_MINIMAP_REGEX, buildMinimapMarkRegex(['block']));
  assert.equal(buildMinimapMarkRegex([]), DEFAULT_MINIMAP_MARK_REGEX);
  assert.equal(STYLE_QUICK_PICK_ITEMS.length, 3);
  for (const item of STYLE_QUICK_PICK_ITEMS) {
    assert.ok(item.label && item.description && item.detail, `QuickPick item ${item.value} must provide tutorial detail`);
    assert.match(item.detail, /Verilog|VHDL|XDC/);
  }

  assert.deepEqual(normalizeCommentStyles(undefined), ['block']);
  assert.deepEqual(normalizeCommentStyles(null), ['block']);
  assert.deepEqual(normalizeCommentStyles('divider'), ['divider']);
  assert.deepEqual(normalizeCommentStyles('unknown'), []);
  assert.deepEqual(normalizeCommentStyles([]), []);
  assert.deepEqual(normalizeCommentStyles(['line', 'block', 'line', 'invalid']), ['block', 'line']);
  assert.deepEqual(normalizeCommentStyles(['line', 'divider', 'block']), ['block', 'divider', 'line']);

  const subsets = allStyleSubsets();
  assert.equal(subsets.length, 8);
  const regexes = subsets.map(subset => buildMinimapMarkRegex(subset));
  assert.equal(new Set(regexes).size, 8, 'Each of the 8 style subsets must produce a distinct regex');

  assert.equal(isManagedMinimapRegex(undefined), true);
  assert.equal(isManagedMinimapRegex(DEFAULT_MINIMAP_MARK_REGEX), true);
  assert.equal(isManagedMinimapRegex(LEGACY_V030_MINIMAP_MARK_REGEX), true);
  for (const rx of regexes) {
    assert.equal(isManagedMinimapRegex(rx), true);
  }

  assert.equal(isManagedMinimapRegex('// CUSTOM:(?<label>.*)$'), false);
  assert.equal(isManagedMinimapRegex(''), false);
  assert.equal(isManagedMinimapRegex(null), false);
  assert.equal(isManagedMinimapRegex(42), false);
});

test('all 8 subset regexes enforce single named groups, reject empty strings, and resist 5000-char ReDoS inputs', () => {
  const longText = 'a'.repeat(5000);
  const longStars = '*'.repeat(5000);
  const longExpr = 'sig_a + '.repeat(700) + 'sig_b;';
  const pathologicalInputs = [
    '',
    '   \t  ',
    '\n\n\n',
    '\r\n\r\n\r\n',
    `/* ${longText} */`,
    `/* ${longText}`,
    `/* ${longStars}`,
    `/* ${longStars} */`,
    `// ${longText}`,
    `// === ${longText} ===`,
    `-- ${longText}`,
    `# ${longStars}`,
    `# /**** ${longStars} ****/`,
    `# /**** ${longText}`,
    `assign out = ${longExpr}`,
  ];

  const start = performance.now();
  for (const subset of allStyleSubsets()) {
    const pattern = buildMinimapMarkRegex(subset);
    assert.equal((pattern.match(/\(\?<label>/g) || []).length, 1, `Single label group required for [${subset}]`);
    assert.equal((pattern.match(/\(\?<separator>/g) || []).length, 1, `Single separator group required for [${subset}]`);

    const re = new RegExp(pattern, 'gdm');
    if (subset.includes('block')) {
      assert.ok(pattern.includes('\\n') && re.source.includes('\\n'), 'Block regex must expose \\n for VS Code multiline scanner');
    }
    assert.equal(re.exec(''), null, `Empty string must not match [${subset}]`);

    for (const input of pathologicalInputs) {
      scanRawMatches(pattern, input);
    }
  }
  const elapsedMs = performance.now() - start;
  assert.ok(elapsedMs < 500, `5000-char adversarial sweep took too long: ${elapsedMs.toFixed(1)}ms`);
});

test('all 8 style subsets match and reject exact block, divider, line, and MARK cases (LF and CRLF)', () => {
  const blockCases = [
    ['/* 接收状态机 */', '接收状态机'],
    ['  \t/* 1. 时钟与复位 */', '1. 时钟与复位'],
    ['/**** 报文解析 ****/', '报文解析'],
    ['/** === 发送控制 === **/', '发送控制'],
    ['/*紧凑块标题*/', '紧凑块标题'],
    ['/****紧凑星号块****/', '紧凑星号块'],
    ['/* I/O 与 AXI-Lite 接口 */', 'I/O 与 AXI-Lite 接口'],
    ['/* 模块 A --- 模块 B */', '模块 A --- 模块 B'],
    ['# /**** 时钟约束 ****/', '时钟约束'],
    ['## /** === 管脚分配 === **/', '管脚分配'],
    ['/****\n * 三行星号框标题\n ****/', '三行星号框标题'],
    ['/****\r\n * CRLF 三行星号框\r\n ****/', 'CRLF 三行星号框'],
    ['/*============================\r\n * === 带分隔三行框 === *\r\n *============================*/', '带分隔三行框'],
    ['  /********************\n   ** 缩进双星三行框 **\n   ********************/', '缩进双星三行框'],
  ];

  // '# **** 标题 ****' has >=2 '*' on both sides: valid in 'block' AND valid as '*' divider in 'divider'.
  const tclStarNoSlash = ['# **** 顶层时序约束 ****', '顶层时序约束'];

  const dividerCases = [
    ['// === 接收状态机 ===', '接收状态机'],
    ['// --- 发送控制 ---', '发送控制'],
    ['// === 左分隔线分区', '左分隔线分区'],
    ['// 右分隔线分区 ===', '右分隔线分区'],
    ['-- === 状态机 ===', '状态机'],
    ['-- --- 计数器控制 ---', '计数器控制'],
    ['--==== 紧凑等号分隔 ====', '紧凑等号分隔'],
    ['---- 四横线分隔标题 ----', '四横线分隔标题'],
    ['# --- 时钟约束 ---', '时钟约束'],
    ['# === 物理位置约束 ===', '物理位置约束'],
  ];

  const lineCases = [
    ['// 接收状态机', '接收状态机'],
    ['  // 1. 时钟与复位', '1. 时钟与复位'],
    ['// AXI-Lite 寄存器接口', 'AXI-Lite 寄存器接口'],
    ['-- 状态机控制', '状态机控制'],
    ['--- 三横线普通注释', '三横线普通注释'],
    ['# 主时钟约束', '主时钟约束'],
  ];

  const markLineCases = [
    ['// MARK: 接收控制：状态与复位😀', '接收控制：状态与复位😀', undefined],
    ['// MARK: - 发送控制', '发送控制', '-'],
    ['// MARK:无空格标题', '无空格标题', undefined],
    ['-- MARK: 状态机分区', '状态机分区', undefined],
    ['-- MARK: - 复位分区', '复位分区', '-'],
    ['# MARK: 时钟分区', '时钟分区', undefined],
    ['# MARK: - 管脚分区', '管脚分区', '-'],
  ];

  const markBlockCases = [
    ['/* MARK: 块内标记 */', '块内标记', undefined],
    ['/**** MARK: - 星号块标记 ****/', '星号块标记', '-'],
    ['# /**** MARK: 约束块标记 ****/', '约束块标记', undefined],
  ];

  const fileHeader15Lines = [
    '/******************************************************************************',
    ' * Copyright (c) 2026 FPGA Team. All rights reserved.',
    ' *',
    ' * File Name   : eth_mac_rx.sv',
    ' * Module Name : eth_mac_rx',
    ' * Author      : Engineer',
    ' * Created On  : 2026-12-28',
    ' * Version     : v1.2',
    ' * Target      : xc7k325tffg900-2',
    ' * Clock       : 156.25 MHz',
    ' * Reset       : Active-low synchronous reset',
    ' * Description : 10G Ethernet MAC receive frame parser and CRC verifier',
    ' *               supporting jumbo frames and pause control.',
    ' * History     : 2026-12-28 Initial revision',
    ' ******************************************************************************/',
  ].join('\n');

  const fourLineBanner = [
    '/********************************',
    ' * 第一行说明',
    ' * 第二行说明',
    ' ********************************/',
  ].join('\n');

  const alwaysRejected = [
    fileHeader15Lines,
    fileHeader15Lines.replace(/\n/g, '\r\n'),
    fourLineBanner,
    fourLineBanner.replace(/\n/g, '\r\n'),
    '/* 未闭合块注释',
    '/* 端口说明 */ input wire clk',
    'input wire clk /* 行尾块注释 */',
    '/* 注释A */ /* 注释B */',
    '/***/',
    '/******/',
    '/* */',
    '/* ==== */',
    '/* ---- */',
    '/* **** */',
    '/****\n * ====\n ****/',
    '/****\n * \n ****/',
    '/****\n * foo */ wire leak; /*\n ****/',
    '# /******/',
    '# ********',
    '# * 单星号不满足两侧双星 *',
    '# /** 右侧仅单星 */',
    '# /* 左侧仅单星 **/',
    '// ---',
    '// ====',
    '-- ****',
    '------',
    '# ####',
    '//',
    '--',
    '#',
    '// }',
    '# }',
    '/* ) */',
    '#!/usr/bin/env tclsh',
    '// #region 分区',
    '// region 分区',
    '// #endregion',
    '/* #region 分区 */',
    '/* #endregion */',
    '-- #REGION 分区',
    '-- #ENDREGION',
    '# #region 分区',
    '##region 分区',
    '// === #region 分区 ===',
    '// synthesis translate_off',
    '// synopsys translate_on',
    '/* synthesis translate_off */',
    '/* synopsys full_case parallel_case */',
    '// pkt_rx_dat <= {pkt_tx_dat[23:0],rx_dat};',
    '/* pkt_rx_dat <= {pkt_tx_dat[23:0],rx_dat} */',
    '/****\n * pkt_rx_dat <= rx_dat\n ****/',
    '// if (rx_vld) begin',
    '/* if (rx_vld) begin */',
    '// else begin',
    '/* begin */',
    '/* end */',
    '// always_ff @(posedge clk)',
    '/* always@(posedge clk) */',
    '// assign a = b;',
    '/* assign a = b */',
    '/* wire [7:0] payload */',
    '/* reg valid_q */',
    '/* logic rst_ni */',
    '/* input clk_i */',
    '/* output ready_o */',
    '/* inout sda_io */',
    '/* parameter WIDTH = 32 */',
    '/* localparam DEPTH = 64 */',
    '/* module top */',
    '/* endmodule */',
    '/* function automatic int calc */',
    '/* task run_phase */',
    '/* generate */',
    '/* endgenerate */',
    "-- sig <= '0';",
    '-- cnt := cnt + 1',
    '/* state == IDLE */',
    '/* state === IDLE */',
    '/* state != IDLE */',
    '/* ptr += 1 */',
    '/* ptr -= 1 */',
    '// cnt--',
  ];

  const nonMarkLikeLines = [
    ['// mark: 小写不匹配', 'mark: 小写不匹配'],
    ['// XMARK: 前缀不匹配', 'XMARK: 前缀不匹配'],
  ];

  const emptyMarkRejected = [
    '// MARK:',
    '// MARK: -',
    '/* MARK: */',
  ];

  for (const subset of allStyleSubsets()) {
    const pattern = buildMinimapMarkRegex(subset);
    const hasBlock = subset.includes('block');
    const hasDivider = subset.includes('divider');
    const hasLine = subset.includes('line');
    const tag = `[${subset.join(',')}]`;

    for (const [sample, expectedLabel] of blockCases) {
      const matches = scanRawMatches(pattern, sample);
      if (hasBlock) {
        assert.equal(matches.length, 1, `${tag} should match block: ${sample}`);
        assert.equal(matches[0].label, expectedLabel, `${tag} label for: ${sample}`);
        assert.equal(matches[0].separator, undefined);
      } else {
        assert.equal(matches.length, 0, `${tag} must reject block: ${sample}`);
      }
    }

    {
      const [sample, expectedLabel] = tclStarNoSlash;
      const matches = scanRawMatches(pattern, sample);
      if (hasBlock || hasDivider) {
        assert.equal(matches.length, 1, `${tag} should match # ****: ${sample}`);
        assert.equal(matches[0].label, expectedLabel);
      } else {
        assert.equal(matches.length, 0, `${tag} must reject # ****: ${sample}`);
      }
    }

    for (const [sample, expectedLabel] of dividerCases) {
      const matches = scanRawMatches(pattern, sample);
      if (hasDivider) {
        assert.equal(matches.length, 1, `${tag} should match divider: ${sample}`);
        assert.equal(matches[0].label, expectedLabel, `${tag} label for: ${sample}`);
        assert.equal(matches[0].separator, undefined);
      } else {
        assert.equal(matches.length, 0, `${tag} must reject divider: ${sample}`);
      }
    }

    for (const [sample, expectedLabel] of lineCases) {
      const matches = scanRawMatches(pattern, sample);
      if (hasLine) {
        assert.equal(matches.length, 1, `${tag} should match line: ${sample}`);
        assert.equal(matches[0].label, expectedLabel, `${tag} label for: ${sample}`);
        assert.equal(matches[0].separator, undefined);
      } else {
        assert.equal(matches.length, 0, `${tag} must reject line: ${sample}`);
      }
    }

    for (const [sample, expectedLabel, expectedSep] of markLineCases) {
      const matches = scanRawMatches(pattern, sample);
      assert.equal(matches.length, 1, `${tag} must always match MARK: ${sample}`);
      assert.equal(matches[0].label, expectedLabel, `${tag} MARK label for: ${sample}`);
      assert.equal(matches[0].separator, expectedSep, `${tag} MARK separator for: ${sample}`);
    }

    if (subset.length > 0) {
      for (const [sample, expectedLabel, expectedSep] of markBlockCases) {
        const matches = scanRawMatches(pattern, sample);
        assert.equal(matches.length, 1, `${tag} must match block MARK without */: ${sample}`);
        assert.equal(matches[0].label, expectedLabel);
        assert.equal(matches[0].separator, expectedSep);
      }
    }

    for (const rejected of alwaysRejected) {
      const matches = scanRawMatches(pattern, rejected);
      assert.equal(matches.length, 0, `${tag} must reject:\n${rejected}\nGot: ${JSON.stringify(matches)}`);
    }

    for (const [sample, plainLineLabel] of nonMarkLikeLines) {
      const matches = scanRawMatches(pattern, sample);
      if (hasLine) {
        assert.equal(matches.length, 1, `${tag} should treat non-MARK line as ordinary line comment: ${sample}`);
        assert.equal(matches[0].label, plainLineLabel);
      } else {
        assert.equal(matches.length, 0, `${tag} must not match lowercase/prefixed mark as MARK: ${sample}`);
      }
    }

    for (const emptyMark of emptyMarkRejected) {
      const matches = scanRawMatches(pattern, emptyMark);
      if (subset.length > 0) {
        assert.equal(matches.length, 0, `${tag} must reject empty MARK: ${emptyMark}`);
      } else {
        assert.ok(matches.every(m => !m.label.replace(/\*+\/\s*$/, '').trim()), `[] empty MARK must have no label: ${emptyMark}`);
      }
    }
  }
});

test('TextMate StandardTokenType.Comment verification across all 8 FPGA grammars (LF & CRLF)', async () => {
  const allStylesPattern = buildMinimapMarkRegex(['block', 'divider', 'line']);

  const hdlDoc = [
    '/******************************************************************************',
    ' * Copyright (c) 2026 Company',
    ' * Author: Engineer',
    ' ******************************************************************************/',
    'module pkt_engine (input wire clk, input wire rst_n);',
    '  /* 1. 时钟与复位同步 */',
    '  /********************',
    '   * 2. 接收状态机',
    '   ********************/',
    '  // === 3. 报文校验 ===',
    '  // 4. 输出寄存',
    '  // MARK: - 5. 调试探针',
    '  /* MARK: 6. 块标记探针 */',
    '  // #region 折叠区域不重复进入 mark',
    '  // pkt_rx <= pkt_in;',
    '  initial $display("MARK: 字符串内伪标题");',
    'endmodule',
  ].join('\n');

  for (const lang of ['verilog', 'systemverilog']) {
    for (const eol of ['\n', '\r\n']) {
      const doc = eol === '\n' ? hdlDoc : hdlDoc.replace(/\n/g, '\r\n');
      const defaultHeaders = await findVSCodeSectionHeaders(lang, DEFAULT_FPGA_MINIMAP_REGEX, doc);
      assert.deepEqual(
        defaultHeaders.map(h => [h.label, h.separator]),
        [
          ['1. 时钟与复位同步', undefined],
          ['2. 接收状态机', undefined],
          ['5. 调试探针', '-'],
          ['6. 块标记探针', undefined],
        ],
        `${lang} (${JSON.stringify(eol)}) default block headers`
      );

      const fullHeaders = await findVSCodeSectionHeaders(lang, allStylesPattern, doc);
      assert.deepEqual(
        fullHeaders.map(h => [h.label, h.separator]),
        [
          ['1. 时钟与复位同步', undefined],
          ['2. 接收状态机', undefined],
          ['3. 报文校验', undefined],
          ['4. 输出寄存', undefined],
          ['5. 调试探针', '-'],
          ['6. 块标记探针', undefined],
        ],
        `${lang} (${JSON.stringify(eol)}) full headers`
      );
    }
  }

  const vhdlDoc = [
    '/*==================================',
    ' * 文件说明第一行',
    ' * 文件说明第二行',
    ' *==================================*/',
    'library ieee;',
    '/* 1. 实体声明 */',
    '/********************',
    ' * 2. 状态机架构',
    ' ********************/',
    '-- === 3. 计数逻辑 ===',
    '-- 4. 输出映射',
    '-- MARK: - 5. 断言检查',
    '-- sig <= \'0\';',
    'assert false report "MARK: 字符串内伪标题" severity note;',
  ].join('\r\n');

  const vhdlDefault = await findVSCodeSectionHeaders('vhdl', DEFAULT_FPGA_MINIMAP_REGEX, vhdlDoc);
  assert.deepEqual(vhdlDefault.map(h => h.label), ['1. 实体声明', '2. 状态机架构', '5. 断言检查']);
  const vhdlFull = await findVSCodeSectionHeaders('vhdl', allStylesPattern, vhdlDoc);
  assert.deepEqual(vhdlFull.map(h => h.label), ['1. 实体声明', '2. 状态机架构', '3. 计数逻辑', '4. 输出映射', '5. 断言检查']);

  const lpfDoc = [
    '/* 1. 全局配置 */',
    '/****',
    ' * 2. 时钟偏好',
    ' ****/',
    '# /**** 3. 星号框管脚 ****/',
    '// === 4. 双斜杠分隔 ===',
    '# --- 5. 井号分隔 ---',
    '# 6. 普通井号标题',
    '// MARK: 7. 标记标题',
    'BLOCK RESETPATHS;',
  ].join('\n');

  const lpfDefault = await findVSCodeSectionHeaders('lpf', DEFAULT_FPGA_MINIMAP_REGEX, lpfDoc);
  assert.deepEqual(lpfDefault.map(h => h.label), ['1. 全局配置', '2. 时钟偏好', '3. 星号框管脚', '7. 标记标题']);
  const lpfFull = await findVSCodeSectionHeaders('lpf', allStylesPattern, lpfDoc);
  assert.deepEqual(
    lpfFull.map(h => h.label),
    ['1. 全局配置', '2. 时钟偏好', '3. 星号框管脚', '4. 双斜杠分隔', '5. 井号分隔', '6. 普通井号标题', '7. 标记标题']
  );

  const tclFamilyDoc = [
    '#!/usr/bin/env tclsh',
    '# /**** 1. 主时钟约束 ****/',
    '# **** 2. 跨时钟域约束 ****',
    '# === 3. 输入输出延迟 ===',
    '# 4. 物理管脚约束',
    '# MARK: - 5. 调试约束',
    '/* 非 Tcl 注释不应通过 Comment token 校验 */',
    'puts "MARK: 字符串内伪标题"',
    'create_clock -period 10.000 [get_ports clk]',
  ].join('\n');

  for (const lang of ['tcl', 'xdc', 'sdc', 'pdc']) {
    const defHeaders = await findVSCodeSectionHeaders(lang, DEFAULT_FPGA_MINIMAP_REGEX, tclFamilyDoc);
    assert.deepEqual(defHeaders.map(h => h.label), ['1. 主时钟约束', '2. 跨时钟域约束', '5. 调试约束'], `${lang} default`);
    const allHeaders = await findVSCodeSectionHeaders(lang, allStylesPattern, tclFamilyDoc);
    assert.deepEqual(
      allHeaders.map(h => h.label),
      ['1. 主时钟约束', '2. 跨时钟域约束', '3. 输入输出延迟', '4. 物理管脚约束', '5. 调试约束'],
      `${lang} all styles`
    );
  }
});

test('MinimapHeaders controller: default false zero writes, toggle ON/OFF, configure tutorial QuickPick, font clamping, scopes, and custom regex preservation', async () => {
  const env = createMockEnv();
  const controller = new MinimapHeaders(env.vscode, env.context, { listenConfiguration: true });

  // 1. Default startup (commentHeaders: false, commentStyles: ['block'], fontSize: 12) performs zero language-config writes.
  await controller.sync();
  assert.equal(env.langConfigUpdates.length, 0);
  assert.equal(env.globalStateMap.get('minimapManaged'), undefined);

  // Changing fontSize while disabled still performs zero language-config writes.
  env.configGlobal.set('minimap.sectionHeaderFontSize', 16);
  env.fireConfigChange('fpgaWorkbench.minimap.sectionHeaderFontSize');
  await controller.syncing;
  assert.equal(env.langConfigUpdates.length, 0);
  env.configGlobal.delete('minimap.sectionHeaderFontSize');

  // 2. Toggle ON writes DEFAULT_FPGA_MINIMAP_REGEX (['block']) + size 12 across all 8 languages with overrideInLanguage: true.
  const toggledOn = await controller.toggle();
  assert.equal(toggledOn, true);
  assert.equal(env.configGlobal.get('minimap.commentHeaders'), true);
  assert.equal(env.infoMessages.at(-1), '缩略图注释放大已开启。');
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigGlobal.get(`${lang}:markSectionHeaderRegex`), DEFAULT_FPGA_MINIMAP_REGEX, lang);
    assert.equal(env.langConfigGlobal.get(`${lang}:sectionHeaderFontSize`), 12, lang);
  }
  assert.ok(env.langConfigUpdates.every(u => u.overrideInLanguage === true && u.target === env.vscode.ConfigurationTarget.Global));
  assert.equal(env.globalStateMap.get('minimapManaged'), true);

  // 3. Toggle OFF clears all 8 language overrides back to undefined and clears minimapManaged.
  env.langConfigUpdates.length = 0;
  const toggledOff = await controller.toggle();
  assert.equal(toggledOff, false);
  assert.equal(env.configGlobal.get('minimap.commentHeaders'), false);
  assert.equal(env.infoMessages.at(-1), '缩略图注释放大已关闭。');
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigGlobal.has(`${lang}:markSectionHeaderRegex`), false, lang);
    assert.equal(env.langConfigGlobal.has(`${lang}:sectionHeaderFontSize`), false, lang);
  }
  assert.equal(env.globalStateMap.get('minimapManaged'), undefined);

  // 4. configure() QuickPick when disabled: pre-picks 0 items, exposes tutorial details, cancelling makes zero writes.
  env.setQuickPick(async () => undefined);
  const cancelled = await controller.configure();
  assert.equal(cancelled, undefined);
  const firstPick = env.getLastQuickPick();
  assert.equal(firstPick.options.canPickMany, true);
  assert.match(firstPick.options.title, /自动开启/);
  assert.deepEqual(
    firstPick.items.map(i => [i.value, i.picked, Boolean(i.detail)]),
    [['block', false, true], ['divider', false, true], ['line', false, true]]
  );
  assert.equal(env.configUpdates.length, 2); // only the 2 toggle updates so far

  // 5. configure() selecting ['line', 'block'] normalizes to ['block', 'line'], enables commentHeaders, writes regex + 12.
  env.setQuickPick(async items => items.filter(i => i.value === 'line' || i.value === 'block').reverse());
  const configured = await controller.configure();
  assert.deepEqual(configured, { enabled: true, styles: ['block', 'line'] });
  assert.deepEqual(env.configGlobal.get('minimap.commentStyles'), ['block', 'line']);
  assert.equal(env.configGlobal.get('minimap.commentHeaders'), true);
  const expectedBlockLineRegex = buildMinimapMarkRegex(['block', 'line']);
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigGlobal.get(`${lang}:markSectionHeaderRegex`), expectedBlockLineRegex, lang);
    assert.equal(env.langConfigGlobal.get(`${lang}:sectionHeaderFontSize`), 12, lang);
  }

  // Opening configure() while enabled pre-picks active styles ['block', 'line'].
  env.setQuickPick(async () => undefined);
  await controller.configure();
  assert.deepEqual(
    env.getLastQuickPick().items.map(i => [i.value, i.picked]),
    [['block', true], ['divider', false], ['line', true]]
  );

  // 6. configure() unchecking all ([]) disables commentHeaders and clears all 8 language overrides back to undefined.
  env.setQuickPick(async () => []);
  const cleared = await controller.configure();
  assert.deepEqual(cleared, { enabled: false, styles: [] });
  assert.equal(env.configGlobal.get('minimap.commentHeaders'), false);
  assert.deepEqual(env.configGlobal.get('minimap.commentStyles'), []);
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigGlobal.has(`${lang}:markSectionHeaderRegex`), false, lang);
    assert.equal(env.langConfigGlobal.has(`${lang}:sectionHeaderFontSize`), false, lang);
  }
  assert.equal(env.globalStateMap.get('minimapManaged'), undefined);

  // Re-select ['block'] via configure() so subsequent enabled tests run cleanly.
  env.setQuickPick(async items => items.filter(i => i.value === 'block'));
  const restoredBlock = await controller.configure();
  assert.deepEqual(restoredBlock, { enabled: true, styles: ['block'] });
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigGlobal.get(`${lang}:markSectionHeaderRegex`), DEFAULT_FPGA_MINIMAP_REGEX, lang);
    assert.equal(env.langConfigGlobal.get(`${lang}:sectionHeaderFontSize`), 12, lang);
  }

  // 7. Font size clamping (30 -> 24, 4 -> 8, 12 -> 12) while enabled via configuration change listener.
  env.configGlobal.set('minimap.sectionHeaderFontSize', 30);
  env.fireConfigChange('fpgaWorkbench.minimap.sectionHeaderFontSize');
  await controller.syncing;
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigGlobal.get(`${lang}:sectionHeaderFontSize`), 24, lang);
    assert.equal(env.langConfigGlobal.get(`${lang}:markSectionHeaderRegex`), DEFAULT_FPGA_MINIMAP_REGEX, lang);
  }
  env.configGlobal.set('minimap.sectionHeaderFontSize', 4);
  env.fireConfigChange('fpgaWorkbench.minimap.sectionHeaderFontSize');
  await controller.syncing;
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigGlobal.get(`${lang}:sectionHeaderFontSize`), 8, lang);
  }
  env.configGlobal.set('minimap.sectionHeaderFontSize', 12);
  env.fireConfigChange('fpgaWorkbench.minimap.sectionHeaderFontSize');
  await controller.syncing;
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigGlobal.get(`${lang}:sectionHeaderFontSize`), 12, lang);
  }

  // 8. Workspace scope routing (including Workspace explicit false overriding Global true) and clean removal.
  env.configWorkspace.set('minimap.commentStyles', ['divider']);
  env.fireConfigChange('fpgaWorkbench.minimap.commentStyles');
  await controller.syncing;
  const dividerRegex = buildMinimapMarkRegex(['divider']);
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigWorkspace.get(`${lang}:markSectionHeaderRegex`), dividerRegex, lang);
    assert.equal(env.langConfigWorkspace.get(`${lang}:sectionHeaderFontSize`), 12, lang);
  }
  assert.equal(env.workspaceStateMap.get('minimapManaged'), true);

  // Workspace explicitly disables while Global remains enabled (globalManaged === true): Workspace writes stock regex + 9.
  env.configWorkspace.set('minimap.commentHeaders', false);
  env.fireConfigChange('fpgaWorkbench.minimap.commentHeaders');
  await controller.syncing;
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigWorkspace.get(`${lang}:markSectionHeaderRegex`), DEFAULT_MINIMAP_MARK_REGEX, lang);
    assert.equal(env.langConfigWorkspace.get(`${lang}:sectionHeaderFontSize`), 9, lang);
    assert.equal(env.langConfigGlobal.get(`${lang}:markSectionHeaderRegex`), DEFAULT_FPGA_MINIMAP_REGEX, lang);
  }

  // Clearing Workspace settings removes Workspace language overrides and falls back to Global enabled state.
  env.configWorkspace.delete('minimap.commentHeaders');
  env.configWorkspace.delete('minimap.commentStyles');
  await controller.sync();
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigWorkspace.has(`${lang}:markSectionHeaderRegex`), false, lang);
    assert.equal(env.langConfigWorkspace.has(`${lang}:sectionHeaderFontSize`), false, lang);
    assert.equal(env.langConfigGlobal.get(`${lang}:markSectionHeaderRegex`), DEFAULT_FPGA_MINIMAP_REGEX, lang);
  }
  assert.equal(env.workspaceStateMap.get('minimapManaged'), undefined);

  // Turn Global OFF before testing custom user regex preservation.
  await controller.toggle();
  assert.equal(env.configGlobal.get('minimap.commentHeaders'), false);

  // 9. Preserves custom user regex on [verilog] while migrating/cleaning LEGACY_V030_MINIMAP_MARK_REGEX on [vhdl].
  const userCustomRegex = '// USER_HEADER:(?<label>.*)$';
  env.langConfigGlobal.set('verilog:markSectionHeaderRegex', userCustomRegex);
  env.langConfigGlobal.set('vhdl:markSectionHeaderRegex', LEGACY_V030_MINIMAP_MARK_REGEX);
  await controller.toggle(); // ON (['block'])
  assert.equal(env.langConfigGlobal.get('verilog:markSectionHeaderRegex'), userCustomRegex);
  assert.equal(env.langConfigGlobal.get('vhdl:markSectionHeaderRegex'), DEFAULT_FPGA_MINIMAP_REGEX);
  await controller.toggle(); // OFF
  assert.equal(env.langConfigGlobal.get('verilog:markSectionHeaderRegex'), userCustomRegex);
  assert.equal(env.langConfigGlobal.has('vhdl:markSectionHeaderRegex'), false);

  // 10. Cold-startup cleanup when minimapManaged was left true from a prior session while config is default (false).
  const coldEnv = createMockEnv();
  coldEnv.globalStateMap.set('minimapManaged', true);
  coldEnv.globalStateMap.set('minimapManagedFontSize', 16);
  for (const lang of MINIMAP_LANGUAGES) {
    coldEnv.langConfigGlobal.set(`${lang}:markSectionHeaderRegex`, LEGACY_V030_MINIMAP_MARK_REGEX);
    coldEnv.langConfigGlobal.set(`${lang}:sectionHeaderFontSize`, 16);
  }
  const coldController = new MinimapHeaders(coldEnv.vscode, coldEnv.context);
  await coldController.sync();
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(coldEnv.langConfigGlobal.has(`${lang}:markSectionHeaderRegex`), false, lang);
    assert.equal(coldEnv.langConfigGlobal.has(`${lang}:sectionHeaderFontSize`), false, lang);
  }
  assert.equal(coldEnv.globalStateMap.get('minimapManaged'), undefined);
  coldController.dispose();

  // 11. Manual commentHeaders: true with empty commentStyles: [] writes DEFAULT_MINIMAP_MARK_REGEX + 12.
  env.langConfigGlobal.delete('verilog:markSectionHeaderRegex');
  env.configGlobal.set('minimap.commentHeaders', true);
  env.configGlobal.set('minimap.commentStyles', []);
  await controller.sync();
  for (const lang of MINIMAP_LANGUAGES) {
    assert.equal(env.langConfigGlobal.get(`${lang}:markSectionHeaderRegex`), DEFAULT_MINIMAP_MARK_REGEX, lang);
    assert.equal(env.langConfigGlobal.get(`${lang}:sectionHeaderFontSize`), 12, lang);
  }

  // 12. dispose() detaches listener and prevents further writes.
  controller.dispose();
  env.langConfigUpdates.length = 0;
  env.configGlobal.set('minimap.commentHeaders', false);
  env.fireConfigChange('fpgaWorkbench.minimap.commentHeaders');
  await controller.sync();
  assert.equal(env.langConfigUpdates.length, 0);
});
