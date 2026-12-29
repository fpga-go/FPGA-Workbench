'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const {
  FPGA_ENCODING_LANGUAGES,
  parseVivadoVersion,
  recommendedEncodingForProject,
  inspectBufferEncoding,
  encodeText,
  EncodingGuard,
} = require('../src/encoding-guard');

function createMockVscode(options = {}) {
  const openListeners = [];
  const activeListeners = [];
  const willSaveListeners = [];
  const warnings = [];
  const infos = [];
  const executedCommands = [];
  const langUpdates = [];
  const fpgaConfig = { ...(options.fpgaConfig || {}) };

  let nextWarningChoice = options.warningChoice;
  let nextInfoChoice = options.infoChoice;
  let disposedSubs = 0;

  const vscode = {
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    workspace: {
      onDidOpenTextDocument(fn) {
        openListeners.push(fn);
        return { dispose() { disposedSubs++; } };
      },
      onWillSaveTextDocument(fn) {
        willSaveListeners.push(fn);
        return { dispose() { disposedSubs++; } };
      },
      getConfiguration(section, scope) {
        if (section === 'fpgaWorkbench') {
          return {
            get(key, fallback) {
              return Object.hasOwn(fpgaConfig, key) ? fpgaConfig[key] : fallback;
            },
          };
        }
        if (section === 'files') {
          return {
            async update(key, value, target, overrideInLanguage) {
              langUpdates.push({
                languageId: scope?.languageId,
                key,
                value,
                target,
                overrideInLanguage,
              });
            },
          };
        }
        return { get: (_k, fb) => fb, update: async () => {} };
      },
    },
    window: {
      activeTextEditor: options.activeTextEditor || undefined,
      onDidChangeActiveTextEditor(fn) {
        activeListeners.push(fn);
        return { dispose() { disposedSubs++; } };
      },
      async showWarningMessage(message, ...buttons) {
        warnings.push({ message, buttons });
        return typeof nextWarningChoice === 'function' ? nextWarningChoice(message, buttons) : nextWarningChoice;
      },
      async showInformationMessage(message, ...buttons) {
        infos.push({ message, buttons });
        return typeof nextInfoChoice === 'function' ? nextInfoChoice(message, buttons) : nextInfoChoice;
      },
    },
    commands: {
      async executeCommand(command, ...args) {
        executedCommands.push({ command, args });
      },
    },
  };

  return {
    vscode,
    warnings,
    infos,
    executedCommands,
    langUpdates,
    fpgaConfig,
    getDisposedSubs: () => disposedSubs,
    setWarningChoice(choice) { nextWarningChoice = choice; },
    setInfoChoice(choice) { nextInfoChoice = choice; },
    fireDidOpen(doc) { for (const fn of openListeners) fn(doc); },
    fireActiveEditor(editor) { for (const fn of activeListeners) fn(editor); },
    fireWillSave(event) { for (const fn of willSaveListeners) fn(event); },
  };
}

function makeDoc(fsPath, text, languageId = 'verilog', scheme = 'file') {
  return {
    languageId,
    uri: {
      scheme,
      fsPath,
      toString() { return `${scheme}:///${fsPath.replace(/\\/g, '/')}`; },
    },
    getText() { return text; },
  };
}

test('FPGA_ENCODING_LANGUAGES lists all 10 HDL and constraint languages', () => {
  assert.deepEqual(FPGA_ENCODING_LANGUAGES, [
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
  assert.equal(Object.isFrozen(FPGA_ENCODING_LANGUAGES), true);
});

test('parseVivadoVersion parses year and minor across Vivado banner formats', () => {
  assert.deepEqual(parseVivadoVersion('2018.3'), { year: 2018, minor: 3 });
  assert.deepEqual(parseVivadoVersion('Vivado v2023.2 (64-bit)'), { year: 2023, minor: 2 });
  assert.deepEqual(parseVivadoVersion('2024.1'), { year: 2024, minor: 1 });
  assert.deepEqual(parseVivadoVersion('2024.2'), { year: 2024, minor: 2 });
  assert.deepEqual(parseVivadoVersion('2026.1'), { year: 2026, minor: 1 });
  assert.deepEqual(parseVivadoVersion('v2022.2.1_AR75000'), { year: 2022, minor: 2 });

  assert.equal(parseVivadoVersion(''), null);
  assert.equal(parseVivadoVersion(null), null);
  assert.equal(parseVivadoVersion(undefined), null);
  assert.equal(parseVivadoVersion('Quartus Prime 23.1'), null);
  assert.equal(parseVivadoVersion('12024.2'), null);
});

test('recommendedEncodingForProject enforces the Vivado 2024.2 GB2312 vs UTF-8 boundary', () => {
  const legacy1 = recommendedEncodingForProject({ projectType: 'vivado', vivadoVersion: '2018.3' });
  assert.deepEqual(legacy1, {
    encoding: 'gb2312',
    label: 'GB2312',
    isLegacyVivado: true,
    reason: 'Vivado 2024.2 以前版本内置编辑器默认使用 GB2312 中文编码',
  });

  const legacy2 = recommendedEncodingForProject({ vivadoVersion: 'Vivado v2024.1 (64-bit)' });
  assert.equal(legacy2.encoding, 'gb2312');
  assert.equal(legacy2.isLegacyVivado, true);

  const modern1 = recommendedEncodingForProject({ projectType: 'vivado', vivadoVersion: '2024.2' });
  assert.deepEqual(modern1, {
    encoding: 'utf-8',
    label: 'UTF-8',
    isLegacyVivado: false,
    reason: 'Vivado 2024.2 及以后版本默认使用 UTF-8 编码',
  });

  const modern2 = recommendedEncodingForProject({ vivadoVersion: '2026.1' });
  assert.equal(modern2.encoding, 'utf-8');
  assert.equal(modern2.isLegacyVivado, false);

  // Non-Vivado projects (including Libero with 2022.2 version string) fall back to generic UTF-8
  const libero = recommendedEncodingForProject({ projectType: 'libero', vivadoVersion: '2022.2' });
  assert.deepEqual(libero, {
    encoding: 'utf-8',
    label: 'UTF-8',
    isLegacyVivado: false,
    reason: '通用 UTF-8（无 BOM）编码',
  });

  assert.deepEqual(recommendedEncodingForProject({ projectType: 'quartus' }), {
    encoding: 'utf-8',
    label: 'UTF-8',
    isLegacyVivado: false,
    reason: '通用 UTF-8（无 BOM）编码',
  });
  assert.deepEqual(recommendedEncodingForProject(undefined), {
    encoding: 'utf-8',
    label: 'UTF-8',
    isLegacyVivado: false,
    reason: '通用 UTF-8（无 BOM）编码',
  });
});

test('inspectBufferEncoding distinguishes ascii, BOMs, utf-8, and gb18030', () => {
  assert.equal(inspectBufferEncoding(Buffer.alloc(0)), 'ascii');
  assert.equal(inspectBufferEncoding(Buffer.from('module top(input clk);\nendmodule\n', 'ascii')), 'ascii');
  assert.equal(
    inspectBufferEncoding(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('module top;', 'utf8')])),
    'utf-8-bom'
  );
  assert.equal(inspectBufferEncoding(Buffer.from([0xff, 0xfe, 0x6d, 0x00])), 'utf-16le');
  assert.equal(inspectBufferEncoding(Buffer.from([0xfe, 0xff, 0x00, 0x6d])), 'utf-16be');
  assert.equal(inspectBufferEncoding(Buffer.from('// 时钟分频模块\nmodule div(); endmodule\n', 'utf8')), 'utf-8');

  const gbkBuf = encodeText('// 异步复位与同步释放模块（Vivado 2023.2）\nmodule rst_sync;\nendmodule\n', 'gb2312');
  assert.equal(inspectBufferEncoding(gbkBuf), 'gb18030');
});

test('encodeText round-trips GB2312/GBK CJK and punctuation in pure Node and rejects unrepresentable chars', () => {
  const sample = [
    '// ====================================================================',
    '// 模块名称：串口收发控制器（UART）——支持奇偶校验、波特率分频！',
    '// 标点覆盖：，。；：？！“”‘’（）【】《》、…',
    '// 繁体与扩展汉字：鎔、烜、喆、淼',
    'module uart_top #(parameter int BAUD = 115200) (input wire clk, input wire rst_n);',
    'endmodule',
    '',
  ].join('\r\n');

  for (const target of ['gb2312', 'gbk', 'gb18030']) {
    const encoded = encodeText(sample, target);
    assert.equal(Buffer.isBuffer(encoded), true);
    assert.equal(inspectBufferEncoding(encoded), 'gb18030');
    assert.equal(new TextDecoder('gb18030').decode(encoded), sample);
  }

  const asciiOnly = 'module m(input a, output b); assign b = a; endmodule';
  assert.equal(inspectBufferEncoding(encodeText(asciiOnly, 'gb2312')), 'ascii');
  assert.deepEqual(encodeText(sample, 'utf-8'), Buffer.from(sample, 'utf8'));

  assert.throws(
    () => encodeText('// 包含表情 🚀 的注释', 'gb2312'),
    err => /无法表示字符/.test(err.message) && err.message.includes('🚀')
  );
  assert.throws(
    () => encodeText('// 已损坏的替代符 \uFFFD', 'gbk'),
    err => /无法表示字符/.test(err.message) && /U\+FFFD/.test(err.message)
  );
  assert.throws(
    () => encodeText('module top; endmodule', 'shift-jis'),
    /不支持的目标编码/
  );
});

test('EncodingGuard warns once on open/switch, warns again on willSave, never modifies disk, and wires actions', async t => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-enc-guard-'));
  t.after(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const gbkFile = path.join(tmpDir, 'legacy_top.v');
  const originalBytes = encodeText('// 旧版 Vivado 中文注释\nmodule legacy_top;\nendmodule\n', 'gb2312');
  await fs.writeFile(gbkFile, originalBytes);

  let currentProject = { projectType: 'vivado', name: 'demo_23', vivadoVersion: '2023.2' };
  const h = createMockVscode();
  const guard = new EncodingGuard(h.vscode, () => currentProject);
  t.after(() => guard.dispose());

  const corruptedDoc = makeDoc(gbkFile, '// \uFFFD\uFFFD\uFFFD Vivado \uFFFD\uFFFD\uFFFD\nmodule legacy_top;\nendmodule\n', 'verilog');

  // First inspection warns with GB2312 recommendation
  const warned1 = await guard.inspectDocument(corruptedDoc);
  assert.equal(warned1, true);
  assert.equal(h.warnings.length, 1);
  assert.match(h.warnings[0].message, /GB2312/);
  assert.match(h.warnings[0].message, /2024\.2 以前/);
  assert.deepEqual(h.warnings[0].buttons, ['开启中文编码自动识别', '查看编码建议']);

  // Second open / editor switch for same URI is deduplicated
  const warned2 = await guard.inspectDocument(corruptedDoc);
  assert.equal(warned2, false);
  assert.equal(h.warnings.length, 1);

  // onWillSaveTextDocument ALWAYS warns if \uFFFD is still present so user does not corrupt comments
  h.setWarningChoice('开启中文编码自动识别');
  const warnedOnSave = await guard.inspectDocument(corruptedDoc, { onSave: true });
  assert.equal(warnedOnSave, true);
  assert.equal(h.warnings.length, 2);
  assert.match(h.warnings[1].message, /直接保存会损坏中文注释/);

  // Action button enabled files.autoGuessEncoding across all 10 FPGA languages and opened encoding picker
  assert.equal(h.langUpdates.length, FPGA_ENCODING_LANGUAGES.length);
  assert.deepEqual(
    h.langUpdates.map(u => u.languageId),
    [...FPGA_ENCODING_LANGUAGES]
  );
  for (const update of h.langUpdates) {
    assert.equal(update.key, 'autoGuessEncoding');
    assert.equal(update.value, true);
    assert.equal(update.target, h.vscode.ConfigurationTarget.Global);
    assert.equal(update.overrideInLanguage, true);
  }
  assert.equal(
    h.executedCommands.some(c => c.command === 'workbench.action.editor.changeEncoding'),
    true
  );

  // Verify disk bytes were NEVER silently rewritten
  const afterBytes = await fs.readFile(gbkFile);
  assert.deepEqual(afterBytes, originalBytes);
});

test('EncodingGuard respects encoding.guard=false, ignores UTF-8 files, and reports showEncodingAdvice', async t => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-enc-advice-'));
  t.after(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const utf8File = path.join(tmpDir, 'modern_top.sv');
  await fs.writeFile(utf8File, Buffer.from('// Vivado 2024.2 UTF-8 注释\nmodule modern_top; endmodule\n', 'utf8'));

  const gbkFile = path.join(tmpDir, 'pin.cst');
  await fs.writeFile(gbkFile, encodeText('// 高云管脚约束\nIO_LOC "led" 10;\n', 'gb2312'));

  const h = createMockVscode({ fpgaConfig: { 'encoding.guard': false } });
  let project = { projectType: 'vivado', name: 'modern_prj', vivadoVersion: '2024.2' };
  const guard = new EncodingGuard(h.vscode, () => project);

  // Disabled guard does not warn
  const badCstDoc = makeDoc(gbkFile, '// \uFFFD\uFFFD\nIO_LOC "led" 10;\n', 'cst');
  assert.equal(await guard.inspectDocument(badCstDoc), false);
  assert.equal(h.warnings.length, 0);

  // Re-enable guard: UTF-8 file on disk does not trigger GBK mojibake warning even if buffer has \uFFFD literal
  h.fpgaConfig['encoding.guard'] = true;
  const literalFffdUtf8 = makeDoc(utf8File, '// literal \uFFFD in utf8\n', 'systemverilog');
  assert.equal(await guard.inspectDocument(literalFffdUtf8), false);
  assert.equal(h.warnings.length, 0);

  // showEncodingAdvice inspects active editor disk bytes and reports Vivado 2024.2 rule
  h.vscode.window.activeTextEditor = { document: badCstDoc };
  h.setInfoChoice('更改当前文件编码');
  const advice = await guard.showEncodingAdvice();
  assert.equal(advice.diskEncoding, 'gb18030');
  assert.equal(advice.recommendation.encoding, 'utf-8');
  assert.equal(h.infos.length, 1);
  assert.match(h.infos[0].message, /GB2312 \/ GBK \/ GB18030/);
  assert.match(h.infos[0].message, /Vivado 2024\.2/);
  assert.equal(
    h.executedCommands.some(c => c.command === 'workbench.action.editor.changeEncoding'),
    true
  );

  // Dispose cleans up all subscriptions and stops further checks
  guard.dispose();
  guard.dispose();
  assert.equal(h.getDisposedSubs(), 3);
  assert.equal(await guard.inspectDocument(badCstDoc, { onSave: true }), false);
});

test('EncodingGuard event listeners handle open, active editor switch, willSave, extension fallback, and advice button', async t => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-enc-events-'));
  t.after(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const qsfFile = path.join(tmpDir, 'top.qsf');
  await fs.writeFile(qsfFile, encodeText('# 引脚约束\nset_location_assignment PIN_A1 -to clk\n', 'gb2312'));

  const h = createMockVscode({
    warningChoice: '查看编码建议',
    infoChoice: '开启中文编码自动识别',
  });
  const guard = new EncodingGuard(h.vscode, () => undefined);
  t.after(() => guard.dispose());

  // Extension fallback (.qsf with plaintext languageId) still triggers guard; untitled scheme is ignored
  const untitledDoc = makeDoc(qsfFile, '# \uFFFD\uFFFD\n', 'qsf', 'untitled');
  assert.equal(await guard.inspectDocument(untitledDoc), false);

  const qsfDoc = makeDoc(qsfFile, '# \uFFFD\uFFFD\nset_location_assignment PIN_A1 -to clk\n', 'plaintext', 'file');
  h.vscode.window.activeTextEditor = { document: qsfDoc };

  // Fire both open and active editor listeners concurrently; deduplication ensures only 1 warning
  h.fireDidOpen(qsfDoc);
  h.fireActiveEditor({ document: qsfDoc });
  await new Promise(resolve => setTimeout(resolve, 40));

  assert.equal(h.warnings.length, 1);
  // Warning clicked '查看编码建议', which opened showEncodingAdvice, which clicked '开启中文编码自动识别'
  assert.equal(h.infos.length >= 2, true);
  assert.equal(h.langUpdates.length, FPGA_ENCODING_LANGUAGES.length);

  // Firing onWillSaveTextDocument warns again even after initial open warning
  h.setWarningChoice(undefined);
  h.fireWillSave({ document: qsfDoc });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(h.warnings.length, 2);
});

