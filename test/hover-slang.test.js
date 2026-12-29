'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const Module = require('node:module');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { HdlIndex } = require('../src/indexer');
const { buildSymbolHover, buildConstraintHover } = require('../src/hover');
const { SlangBackend, extractHoverMarkdown } = require('../src/slang');

function positionAt(text, offset) {
  const before = text.slice(0, offset);
  const newline = before.lastIndexOf('\n');
  return {
    line: (before.match(/\n/g) || []).length,
    character: offset - newline - 1
  };
}

function offsetAt(text, position) {
  let offset = 0;
  for (let line = 0; line < position.line; line++) {
    const end = text.indexOf('\n', offset);
    if (end < 0) return text.length;
    offset = end + 1;
  }
  return Math.min(text.length, offset + position.character);
}

function makeFakeVscode() {
  class Position {
    constructor(line, character) {
      this.line = line;
      this.character = character;
    }
  }
  class Range {
    constructor(startLine, startChar, endLine, endChar) {
      this.start = typeof startLine === 'object' ? startLine : new Position(startLine, startChar);
      this.end = typeof startLine === 'object' ? startChar : new Position(endLine, endChar);
    }
  }
  class Location {
    constructor(uri, range) {
      this.uri = uri;
      this.range = range;
    }
  }
  const Uri = {
    file: fsPath => {
      const url = pathToFileURL(fsPath).href;
      return { scheme: 'file', fsPath: path.resolve(fsPath), toString: () => url };
    },
    parse: value => {
      const fsPath = value.startsWith('file:') ? fileURLToPath(value) : value;
      return { scheme: 'file', fsPath: path.resolve(fsPath), toString: () => value };
    }
  };
  return {
    Position,
    Range,
    Location,
    Uri,
    workspace: {
      textDocuments: [],
      getConfiguration: () => ({ get: (_key, fallback) => fallback }),
      openTextDocument: async () => ({}),
      onDidOpenTextDocument: () => ({ dispose() {} }),
      onDidChangeTextDocument: () => ({ dispose() {} }),
      onDidSaveTextDocument: () => ({ dispose() {} }),
      onDidCloseTextDocument: () => ({ dispose() {} })
    },
    window: {
      showTextDocument: async () => ({})
    }
  };
}

function makeMockDocument(filePath, text) {
  const uri = {
    scheme: 'file',
    fsPath: path.resolve(filePath),
    toString: () => pathToFileURL(filePath).href
  };
  return {
    uri,
    getText: () => text,
    positionAt: offset => positionAt(text, offset),
    offsetAt: position => offsetAt(text, position)
  };
}

function loadSlangWithMockVscode(mockVscode) {
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'vscode') return mockVscode;
    return originalLoad.call(this, request, parent, isMain);
  };
  const slangPath = require.resolve('../src/slang');
  const prevSlang = require.cache[slangPath];
  delete require.cache[slangPath];
  const mod = require('../src/slang');
  const restore = () => {
    Module._load = originalLoad;
    if (prevSlang) require.cache[slangPath] = prevSlang;
    else delete require.cache[slangPath];
  };
  return { mod, restore };
}

test('extractHoverMarkdown handles MarkupContent, string, MarkedString, and arrays', () => {
  assert.equal(extractHoverMarkdown(null), '');
  assert.equal(extractHoverMarkdown('   '), '');
  assert.equal(extractHoverMarkdown('plain hover'), 'plain hover');
  assert.equal(extractHoverMarkdown({ kind: 'markdown', value: '**sig** `logic [7:0]`' }), '**sig** `logic [7:0]`');
  assert.equal(extractHoverMarkdown({ kind: 'plaintext', value: 'Width: 16' }), 'Width: 16');
  assert.equal(
    extractHoverMarkdown({ language: 'systemverilog', value: 'logic [15:0] data_bus' }),
    '```systemverilog\nlogic [15:0] data_bus\n```'
  );
  assert.equal(
    extractHoverMarkdown([{ language: 'verilog', value: 'wire clk' }, '', 'Width: 1']),
    '```verilog\nwire clk\n```\n\nWidth: 1'
  );
});

test('buildSymbolHover formats Verilog/SV module, instance, port, parameter, localparam, and signal', () => {
  const modPath = path.resolve('hover_sub.sv');
  const topPath = path.resolve('hover_top.sv');
  const subText = [
    'module data_pipe #(',
    '  parameter int W = 8',
    ') (',
    '  input  logic         clk,',
    '  input  logic [W-1:0] data_in,',
    '  output logic [W-1:0] data_out',
    ');',
    '  localparam int STAGE = 2;',
    '  logic [W-1:0] pipe_reg;',
    'endmodule'
  ].join('\n');
  const topText = [
    'module top_wrap (',
    '  input  logic       sys_clk,',
    '  input  logic [7:0] bus_in,',
    '  output logic [7:0] bus_out',
    ');',
    '  data_pipe #(.W(8)) u_pipe (',
    '    .clk(sys_clk),',
    '    .data_in(bus_in),',
    '    .data_out(bus_out)',
    '  );',
    'endmodule'
  ].join('\n');

  const index = new HdlIndex();
  index.update(modPath, subText);
  index.update(topPath, topText);
  const texts = new Map([
    [modPath.toLowerCase(), subText],
    [topPath.toLowerCase(), topText]
  ]);
  const formatLocation = loc => `${path.basename(loc.path)}:${loc.line ?? 1}`;

  const paramHover = buildSymbolHover({
    index, texts, filePath: modPath, offset: subText.indexOf('W = 8'), formatLocation
  });
  assert.ok(paramHover);
  assert.match(paramHover.markdown, /\*\*?\(parameter\)/);
  assert.match(paramHover.markdown, /```systemverilog\nparameter int W = 8\n```/);

  const portHover = buildSymbolHover({
    index, texts, filePath: modPath, offset: subText.indexOf('data_in,'), formatLocation
  });
  assert.ok(portHover);
  assert.match(portHover.markdown, /input port/);
  assert.match(portHover.markdown, /data_pipe\.data_in/);
  assert.match(portHover.markdown, /```systemverilog\ninput logic \[W-1:0\] data_in\n```/);
  assert.match(portHover.markdown, /hover_sub\.sv:5/);

  const localParamHover = buildSymbolHover({
    index, texts, filePath: modPath, offset: subText.indexOf('STAGE = 2'), formatLocation
  });
  assert.ok(localParamHover);
  assert.match(localParamHover.markdown, /localparam/);
  assert.match(localParamHover.markdown, /localparam int STAGE = 2;/);

  const signalHover = buildSymbolHover({
    index, texts, filePath: modPath, offset: subText.indexOf('pipe_reg;'), formatLocation
  });
  assert.ok(signalHover);
  assert.match(signalHover.markdown, /signal/);
  assert.match(signalHover.markdown, /logic \[W-1:0\] pipe_reg;/);

  const modHover = buildSymbolHover({
    index, texts, filePath: topPath, offset: topText.indexOf('top_wrap'), formatLocation, isTopModule: true
  });
  assert.ok(modHover);
  assert.match(modHover.markdown, /module \(top\)/);
  assert.match(modHover.markdown, /input logic \[7:0\] bus_in/);

  const instHover = buildSymbolHover({
    index, texts, filePath: topPath, offset: topText.indexOf('u_pipe'), formatLocation
  });
  assert.ok(instHover);
  assert.match(instHover.markdown, /instance/);
  assert.match(instHover.markdown, /u_pipe : data_pipe/);
  assert.match(instHover.markdown, /parameter int W = 8/);

  // Ensure plain untyped signals never invent a width.
  const barePath = path.resolve('hover_bare.v');
  const bareText = 'module bare_mod(input clk, output flag); wire temp; endmodule';
  index.update(barePath, bareText);
  texts.set(barePath.toLowerCase(), bareText);
  const bareHover = buildSymbolHover({
    index, texts, filePath: barePath, offset: bareText.indexOf('temp;')
  });
  assert.ok(bareHover);
  assert.match(bareHover.markdown, /```verilog\n/);
  assert.doesNotMatch(bareHover.markdown, /\[0:0\]|Width:/);
});

test('buildSymbolHover formats VHDL entity, generic, port, signal, variable, constant, and split-file entity port', () => {
  const entPath = path.resolve('split_unit_ent.vhd');
  const archPath = path.resolve('split_unit_arch.vhd');
  const entText = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'entity split_unit is',
    '  generic (',
    '    DATA_W : integer := 16',
    '  );',
    '  port (',
    '    clk_i  : in  std_logic;',
    '    din_i  : in  std_logic_vector(DATA_W - 1 downto 0);',
    '    dout_o : out std_logic_vector(DATA_W - 1 downto 0)',
    '  );',
    'end entity split_unit;'
  ].join('\n');
  const archText = [
    'architecture rtl of split_unit is',
    '  constant ZERO_VAL : std_logic_vector(DATA_W - 1 downto 0) := (others => \'0\');',
    '  signal reg_q      : std_logic_vector(DATA_W - 1 downto 0);',
    'begin',
    '  process(clk_i)',
    '    variable step_v : integer := 0;',
    '  begin',
    '    if rising_edge(clk_i) then',
    '      step_v := step_v + 1;',
    '      reg_q <= din_i;',
    '    end if;',
    '  end process;',
    '  dout_o <= reg_q;',
    'end architecture rtl;'
  ].join('\n');

  const index = new HdlIndex();
  index.update(entPath, entText);
  index.update(archPath, archText);
  const texts = new Map([
    [entPath.toLowerCase(), entText],
    [archPath.toLowerCase(), archText]
  ]);
  const formatLocation = loc => `${path.basename(loc.path)}:${loc.line ?? 1}`;

  const entHover = buildSymbolHover({
    index, texts, filePath: entPath, offset: entText.indexOf('split_unit is'), formatLocation
  });
  assert.ok(entHover);
  assert.match(entHover.markdown, /entity/);
  assert.match(entHover.markdown, /```vhdl\n/);
  assert.match(entHover.markdown, /DATA_W : integer := 16/);
  assert.match(entHover.markdown, /din_i : in std_logic_vector\(DATA_W - 1 downto 0\)/);

  const genericHover = buildSymbolHover({
    index, texts, filePath: entPath, offset: entText.indexOf('DATA_W :'), formatLocation
  });
  assert.ok(genericHover);
  assert.match(genericHover.markdown, /generic/);
  assert.match(genericHover.markdown, /DATA_W : integer := 16/);

  const splitPortHover = buildSymbolHover({
    index, texts, filePath: archPath, offset: archText.indexOf('din_i;'), formatLocation
  });
  assert.ok(splitPortHover);
  assert.match(splitPortHover.markdown, /in port/);
  assert.match(splitPortHover.markdown, /split_unit\.din_i/);
  assert.match(splitPortHover.markdown, /```vhdl\ndin_i : in std_logic_vector\(DATA_W - 1 downto 0\)\n```/);
  assert.match(splitPortHover.markdown, /split_unit_ent\.vhd:9/);

  const constHover = buildSymbolHover({
    index, texts, filePath: archPath, offset: archText.indexOf('ZERO_VAL :'), formatLocation
  });
  assert.ok(constHover);
  assert.match(constHover.markdown, /constant/);
  assert.match(constHover.markdown, /constant ZERO_VAL/);

  const sigHover = buildSymbolHover({
    index, texts, filePath: archPath, offset: archText.indexOf('reg_q <= din_i;'), formatLocation
  });
  assert.ok(sigHover);
  assert.match(sigHover.markdown, /signal/);
  assert.match(sigHover.markdown, /signal reg_q/);

  const varHover = buildSymbolHover({
    index, texts, filePath: archPath, offset: archText.indexOf('step_v := step_v'), formatLocation
  });
  assert.ok(varHover);
  assert.match(varHover.markdown, /variable/);
  assert.match(varHover.markdown, /variable step_v : integer := 0;/);
});

test('buildSymbolHover merges slangHover with truncated parentLinks (>5) and constraintInfo', () => {
  const customRange = { start: { line: 3, character: 2 }, end: { line: 3, character: 9 } };
  const parentLinks = Array.from({ length: 7 }, (_, i) => ({
    path: path.resolve(`parent_${i}.sv`),
    line: 10 + i,
    text: `  u_leaf_${i}(\n    .data_in(bus_${i})  )`
  }));
  const constraintInfo = { port: 'data_in', pins: [{ pin: 'A1', indexText: '' }] };
  const result = buildSymbolHover({
    slangHover: { markdown: '```systemverilog\nlogic [15:0] data_in\n```\nWidth: 16', range: customRange },
    parentLinks,
    constraintInfo,
    formatLocation: loc => `${path.basename(loc.path)}:${loc.line}`,
    formatConstraintMarkdown: info => `**管脚与时序约束**\n- Pin ${info.pins[0].pin}`
  });
  assert.ok(result);
  assert.deepEqual(result.range, customRange);
  assert.match(result.markdown, /Width: 16/);
  assert.match(result.markdown, /\*\*上层连接\*\*/);
  assert.match(result.markdown, /parent_0\.sv:10 `u_leaf_0\( \.data_in\(bus_0\) \)`/);
  assert.match(result.markdown, /parent_4\.sv:14/);
  assert.doesNotMatch(result.markdown, /parent_5\.sv:15/);
  assert.match(result.markdown, /… 共 7 处/);
  assert.match(result.markdown, /\*\*管脚与时序约束\*\*/);
  assert.match(result.markdown, /Pin A1/);

  // Verify lazy require('./constraints').formatConstraintMarkdown when callback is omitted.
  const lazyResult = buildSymbolHover({
    slangHover: { markdown: '```systemverilog\ninput logic clk_i\n```' },
    constraintInfo: {
      port: 'clk_i',
      pins: [{ pin: 'E3', indexText: '', path: path.resolve('board.xdc'), start: 0, end: 5 }],
      iostds: ['LVCMOS33'],
      clocks: [{ period: 10, freqMHz: '100 MHz', clockName: 'sys_clk', path: path.resolve('board.xdc'), start: 0, end: 5 }],
      delays: [],
      attrs: [],
      entries: []
    }
  });
  assert.ok(lazyResult);
  assert.match(lazyResult.markdown, /\*\*管脚与时序约束\*\*/);
  assert.match(lazyResult.markdown, /E3/);
  assert.match(lazyResult.markdown, /100 MHz/);
});

test('buildConstraintHover returns fenced RTL port snippet, link, constraints, and portRef range', () => {
  const res = buildConstraintHover({
    portRef: { name: 'led[0]', baseName: 'led', indexText: '[0]', start: 22, end: 28 },
    rtlPort: { name: 'led', path: path.resolve('board_top.sv'), line: 4 },
    rtlDeclText: 'output logic [3:0] led',
    constraintInfo: { port: 'led' },
    formatLocation: loc => `[${path.basename(loc.path)}:${loc.line}](command:open)`,
    formatConstraintMarkdown: () => '**管脚与时序约束**\n- [0] Pin B2 · LVCMOS33'
  });
  assert.ok(res);
  assert.deepEqual(res.range, { start: 22, end: 28 });
  assert.match(res.markdown, /\*\*顶层端口\*\* `led`（引用 `led\[0\]`）/);
  assert.match(res.markdown, /```systemverilog\noutput logic \[3:0\] led\n```/);
  assert.match(res.markdown, /\[board_top\.sv:4\]\(command:open\)/);
  assert.match(res.markdown, /Pin B2/);

  const vhdlRes = buildConstraintHover({
    portRef: { name: 'sys_clk', baseName: 'sys_clk', indexText: '', start: 5, end: 12 },
    rtlPort: { name: 'sys_clk', path: path.resolve('board_top.vhd'), line: 8 },
    rtlDeclText: 'sys_clk : in std_logic'
  });
  assert.match(vhdlRes.markdown, /```vhdl\nsys_clk : in std_logic\n```/);
});

test('HdlIndex attaches hover and constraint static helpers for VM sandboxes', () => {
  assert.equal(typeof HdlIndex.buildSymbolHover, 'function');
  assert.equal(typeof HdlIndex.buildConstraintHover, 'function');
  assert.equal(typeof HdlIndex.ConstraintIndex, 'function');
  assert.equal(typeof HdlIndex.isConstraintFile, 'function');
  assert.equal(typeof HdlIndex.formatConstraintSummary, 'function');
  assert.equal(typeof HdlIndex.formatConstraintMarkdown, 'function');
  const sandbox = vm.createContext({ HdlIndex });
  assert.equal(vm.runInContext('typeof HdlIndex.buildSymbolHover', sandbox), 'function');
  assert.equal(vm.runInContext('typeof HdlIndex.buildConstraintHover', sandbox), 'function');
});

test('SlangBackend hover resolves elaborated width and getDiagnostics/onDiagnostics report errors and warnings',
  { skip: process.platform !== 'win32', timeout: 30000 }, async t => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-slang-hover-'));
    const storage = path.join(base, 'storage');
    const sources = path.join(base, 'sources');
    await fs.mkdir(storage, { recursive: true });
    await fs.mkdir(sources, { recursive: true });

    const topPath = path.join(sources, 'top_design.sv');
    const childPath = path.join(sources, 'param_leaf.sv');
    const topText = [
      'module top_design(',
      '  input  logic        clk_i,',
      '  input  logic [15:0] din_i,',
      '  output logic [15:0] dout_o',
      ');',
      '  param_leaf #(.W(16)) u_leaf(',
      '    .clk_i(clk_i),',
      '    .unused_i(1\'b0),',
      '    .din_i(din_i),',
      '    .dout_o(dout_o)',
      '  );',
      '  assign dout_o = missing_sig;',
      'endmodule',
      ''
    ].join('\n');
    const childText = [
      'module param_leaf #(',
      '  parameter int W = 8',
      ') (',
      '  input  logic         clk_i,',
      '  input  logic         unused_i,',
      '  input  logic [W-1:0] din_i,',
      '  output logic [W-1:0] dout_o',
      ');',
      '  always_ff @(posedge clk_i) begin',
      '    dout_o <= din_i;',
      '  end',
      'endmodule',
      ''
    ].join('\n');

    await fs.writeFile(topPath, topText, 'utf8');
    await fs.writeFile(childPath, childText, 'utf8');

    const mockVscode = makeFakeVscode();
    const { mod: slangMod, restore } = loadSlangWithMockVscode(mockVscode);
    const backend = new slangMod.SlangBackend();
    let diagEvents = 0;
    let resolveDiag;
    const diagReady = new Promise(resolve => { resolveDiag = resolve; });

    t.after(async () => {
      await backend.stop();
      restore();
      await fs.rm(base, { recursive: true, force: true });
    });

    const project = {
      name: 'hover-test',
      path: path.join(sources, 'hover-test.xpr'),
      top: 'top_design',
      sourceFiles: [topPath, childPath],
      includeDirs: [],
      defines: []
    };
    const context = {
      extensionPath: path.resolve(__dirname, '..'),
      globalStorageUri: { fsPath: storage }
    };

    const started = await backend.start({
      context,
      project,
      output: { appendLine() {} },
      onChange: () => {},
      onDiagnostics: () => {
        diagEvents++;
        const entries = backend.getDiagnostics();
        const flat = entries.flatMap(([, list]) => list);
        if (flat.some(d => d.severity === 1) && flat.some(d => d.severity === 2)) {
          resolveDiag();
        }
      },
      texts: new Map([
        [topPath.toLowerCase(), topText],
        [childPath.toLowerCase(), childText]
      ])
    });
    assert.equal(started, true, `SlangBackend failed to start: ${backend.status}`);
    assert.equal(backend.documents.size, 0, 'Closed UTF-8 source files must be compiled from project.f without startup didOpen flooding');

    // Wait briefly for publishDiagnostics notification if not already delivered.
    let diagTimer;
    await Promise.race([
      diagReady,
      new Promise(resolve => { diagTimer = setTimeout(resolve, 5000); })
    ]);
    clearTimeout(diagTimer);

    const childDoc = makeMockDocument(childPath, childText);
    const dinOffset = childText.indexOf('din_i,');
    const hoverRes = await backend.hover(childDoc, positionAt(childText, dinOffset));
    assert.ok(hoverRes, 'Expected non-null hover response from slang-server');
    assert.match(hoverRes.markdown, /logic\s*\[\s*15\s*:\s*0\s*\]|Width:\s*16/i, `Unexpected hover: ${hoverRes.markdown}`);

    const entries = backend.getDiagnostics();
    assert.ok(diagEvents > 0, 'Expected onDiagnostics callback to fire');
    assert.ok(Array.isArray(entries) && entries.length > 0, 'Expected diagnostics entries');
    const allDiags = entries.flatMap(([, list]) => list);
    assert.ok(allDiags.some(d => d.severity === 1), `Expected error diagnostic (severity=1), got: ${JSON.stringify(allDiags)}`);
    assert.ok(allDiags.some(d => d.severity === 2), `Expected warning diagnostic (severity=2), got: ${JSON.stringify(allDiags)}`);

    await backend.stop();
    assert.deepEqual(backend.getDiagnostics(), []);
  });
