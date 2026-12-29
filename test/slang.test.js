'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { StdioLsp } = require('../src/lsp');
const { HdlIndex } = require('../src/indexer');
const { SlangBackend, decodeSource, isNativeUtf8Buffer, semanticFilelist, resolveElaboratedDefinition, resolveElaboratedParentConnections } = require('../src/slang');
const sameUri = (left, right) => {
  const key = uri => { const value = path.resolve(fileURLToPath(uri)); return process.platform === 'win32' ? value.toLowerCase() : value; };
  return key(left) === key(right);
};

function frame(message) {
  const body = Buffer.from(JSON.stringify(message));
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
}

test('LSP decodes fragmented UTF-8 messages and multiple frames without losing bytes', () => {
  const received = [];
  const client = new StdioLsp({ onNotification: (method, params) => received.push([method, params]) });
  client.closed = false;
  const input = Buffer.concat([frame({ jsonrpc: '2.0', method: 'note', params: '中文注释' }), frame({ method: 'second', params: 3 })]);
  for (const byte of input) client.consume(Buffer.from([byte]));
  assert.deepEqual(received, [['note', '中文注释'], ['second', 3]]);
});

test('LSP rejects unanswered requests on timeout and cancels the server request', async () => {
  const sent = [];
  const client = new StdioLsp();
  client.send = message => sent.push(message);
  await assert.rejects(client.request('test/wait', {}, { timeout: 15 }), /timed out/);
  assert.equal(client.pending.size, 0);
  assert.equal(sent[1].method, '$/cancelRequest');
});

test('LSP resolves out-of-order request IDs and rejects errors', async () => {
  const client = new StdioLsp();
  client.send = () => {};
  const first = client.request('one', {});
  const second = client.request('two', {});
  const rejected = assert.rejects(second, /invalid request/);
  client.dispatch({ id: 2, error: { code: -1, message: 'invalid request' } });
  client.dispatch({ id: 1, result: ['definition'] });
  assert.deepEqual(await first, ['definition']);
  await rejected;
});

test('legacy Chinese source is decoded in memory, UTF-8 is retained, and malformed explicit UTF-8 fails', () => {
  const gbk = Buffer.from([0xd6, 0xd0, 0xce, 0xc4]);
  assert.deepEqual(decodeSource(gbk), { text: '中文', encoding: 'gb18030' });
  assert.deepEqual(decodeSource(Buffer.from('中文')), { text: '中文', encoding: 'utf-8' });
  assert.throws(() => decodeSource(gbk, 'utf-8'));
  assert.equal(decodeSource(Buffer.from([0xff, 0xfe, 0x41, 0x00])).text, 'A');
});

test('semantic filelist retains spaced paths and definitions but does not compile headers as units', () => {
  const value = semanticFilelist({ top: 'top', includeDirs: ['C:\\RTL 项目\\include'], defines: ['WIDTH=8'],
    sourceFiles: ['C:\\RTL 项目\\top.v', 'C:\\RTL 项目\\defs.vh', 'C:\\RTL 项目\\child.sv'] });
  assert.match(value, /"C:\/RTL 项目\/top.v"/);
  assert.match(value, /"-DWIDTH=8"/);
  assert.match(value, /--top\n"top"/);
  assert.doesNotMatch(value, /defs.vh/);
  assert.throws(() => semanticFilelist({ sourceFiles: ['C:/bad\nfile.v'] }), /控制字符/);
});

test('elaborated definition supplement excludes inactive and same-name instances at other source locations', async () => {
  const uri = pathToFileURL(path.resolve('test-owner.v')).href;
  const targetUri = pathToFileURL(path.resolve('test-child.v')).href;
  const text = 'module top;\n`ifdef OFF\nchild hidden();\n`endif\nchild enabled();\nendmodule';
  const request = async (command, args) => {
    if (command === 'slang.getInstancesOfModule') return [{ instPath: 'top' }];
    if (command === 'slang.getScope' && args[0] === 'top') return [{ kind: 'Instance', instName: 'enabled', declName: 'child',
      instLoc: { uri, range: { start: { line: 4, character: 6 }, end: { line: 4, character: 15 } } },
      declLoc: { uri: targetUri, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 23 } } } }];
    return [];
  };
  const query = position => resolveElaboratedDefinition({ uri, text, position, execute: request, readText: async () => 'module child; endmodule' });
  assert.deepEqual(await query({ line: 2, character: 2 }), []);
  assert.equal((await query({ line: 4, character: 2 }))[0].targetUri, targetUri);
  assert.deepEqual(await query({ line: 4, character: 15 }), []);
});

test('reverse semantic navigation rejects unrelated declarations, local signals, roots, and cancelled requests', async () => {
  const file = path.resolve('reverse.v');
  const uri = pathToFileURL(file).href;
  const text = 'module child(input wire clk); wire local_clk; endmodule';
  const index = new HdlIndex(); index.update(file, text);
  const owner = index.modules()[0];
  const declaration = owner.symbols.find(symbol => symbol.name === 'clk');
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: text.length } };
  const item = { kind: 'Instance', instName: 'child', declName: 'child', instLoc: { uri, range }, declLoc: { uri, range } };
  const execute = async command => command === 'slang.getInstancesOfModule' ? [{ instPath: 'child', instLoc: item.instLoc }] : [item];
  const request = query => resolveElaboratedParentConnections({ uri, text, position: { line: 0, character: declaration.start }, query,
    execute, readText: async () => text });
  assert.deepEqual(await request(undefined), []);
  assert.deepEqual(await request({ module: owner, declaration: { ...declaration, kind: 'signal' } }), []);
  assert.deepEqual(await request({ module: { ...owner, bodyStart: 1 }, declaration }), []);
  assert.deepEqual(await request({ module: owner, declaration: { ...owner, kind: 'module' } }), []);
  assert.deepEqual(await resolveElaboratedParentConnections({ uri, text, position: { line: 0, character: declaration.start },
    query: { module: owner, declaration }, token: { isCancellationRequested: true },
    execute: () => { throw new Error('Cancelled requests must not query the service'); } }), []);
});

const executable = path.join(__dirname, '..', 'vendor', 'slang', 'slang-server.exe');

test('bundled slang reverse navigation uses actual parents across instances, generate scopes, arrays, and non-ANSI ports',
  { skip: process.platform !== 'win32', timeout: 30000 }, async t => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-slang-reverse-'));
    const cache = path.join(base, 'cache');
    const sources = path.join(base, 'sources');
    await fs.mkdir(path.join(cache, '.slang'), { recursive: true });
    await fs.mkdir(sources);
    const topPath = path.join(sources, 'top.sv');
    const childPath = path.join(sources, 'child.sv');
    let top = [
      'module top;',
      '  wire clk, other_clk, sys_clk, clock_in; wire [7:0] bus; wire [3:0] data_in;',
      '  child first(.clk(clk));',
      '  child second(.clk(other_clk));',
      '  decoy misleading(.clk(clk));',
      '  if (1) begin: enabled',
      '    child same_name(.clk(clk));',
      '  end',
      '  if (0) begin: disabled',
      '    child same_name(.clk(clk));',
      '  end',
      '`ifdef OFF',
      '  child inactive(.clk(clk));',
      '`endif',
      '  child #(.ENABLED(0)) muted(.clk(clk));',
      '  old_style old_one(.clk);',
      '  child arrayed [1:0] (.clk(clk));',
      '  branch_port_child conditional_ports(',
      '`ifdef OFF',
      '    .clk(other_clk)',
      '`else',
      '    .clk(clk)',
      '`endif',
      '  );',
      '  expression_child explicit_expression(.clock_in( /* parent */ sys_clk /* end */ ), .data_in(bus[3:0]), .empty_in());',
      '  expression_child concat_expression(.clock_in(sys_clk), .data_in({bus[1:0], bus[3:2]}), .empty_in());',
      '  expression_child implicit_expression(.clock_in, .data_in, .empty_in());',
      '`define PARENT_CLOCK sys_clk',
      '  expression_child macro_expression(.clock_in(`PARENT_CLOCK), .data_in(bus[3:0]), .empty_in());',
      '  expression_child ifdef_expression(.clock_in(',
      '`ifdef OFF',
      '    other_clk',
      '`else',
      '    sys_clk',
      '`endif',
      '  ), .data_in(bus[3:0]), .empty_in());',
      'endmodule',
      'module decoy(input wire clk); endmodule',
      ''
    ].join('\n');
    let child = [
      '`ifdef OFF',
      'module child(input wire clk);',
      'endmodule',
      '`endif',
      'module child #(parameter ENABLED=1)(input wire clk);',
      '  wire local_use=clk;',
      '  if (ENABLED) begin: internal',
      '    wire clk;',
      '  end',
      'endmodule',
      'module old_style(clk);',
      '  input wire clk;',
      '  wire local_use=clk;',
      'endmodule',
      'module branch_port_child(input wire clk); endmodule',
      'module expression_child(input wire clock_in, input wire [3:0] data_in, input wire empty_in); endmodule',
      ''
    ].join('\n');
    top = top.replace('endmodule', [
      '`define ACTIVE_PARENT', '`ifdef ACTIVE_PARENT',
      'guarded_child guarded(.clk(sys_clk));',
      'guarded_child nested(', '`ifdef OFF', '.clk(other_clk)', '`endif', ');',
      '`endif', 'endmodule'
    ].join('\n'));
    child += '\nmodule guarded_child(input logic clk); wire used=clk; endmodule\n';
    await fs.writeFile(topPath, top); await fs.writeFile(childPath, child);
    const build = path.join(cache, 'project.f');
    await fs.writeFile(build, semanticFilelist({ top: 'top', sourceFiles: [topPath, childPath] }));
    await fs.writeFile(path.join(cache, '.slang', 'server.json'), JSON.stringify({ build, index: [{ dirs: [] }] }));
    const client = new StdioLsp({ onRequest: () => null });
    t.after(async () => {
      await client.stop();
      assert.equal(path.dirname(base), os.tmpdir());
      assert.match(path.basename(base), /^fpga-slang-reverse-/);
      await fs.rm(base, { recursive: true, force: true });
    });
    const env = { ...process.env }; delete env.HOME;
    client.start(executable, [], { cwd: cache, env });
    await client.request('initialize', { processId: process.pid, rootUri: pathToFileURL(cache).href,
      capabilities: { textDocument: { definition: { linkSupport: true } } } });
    client.notify('initialized', {});
    const topUri = pathToFileURL(topPath).href;
    const childUri = pathToFileURL(childPath).href;
    for (const [uri, text] of [[topUri, top], [childUri, child]]) client.notify('textDocument/didOpen', {
      textDocument: { uri, text, version: 1, languageId: 'systemverilog' } });
    client.notify('textDocument/didSave', { textDocument: { uri: topUri }, text: top });
    const index = new HdlIndex(); index.update(childPath, child); index.update(topPath, top);
    const positionAt = (text, offset) => {
      const prefix = text.slice(0, offset);
      return { line: (prefix.match(/\n/g) || []).length, character: offset - prefix.lastIndexOf('\n') - 1 };
    };
    const reverse = async (moduleName, kind, name, selectedOwner, selectedOffset, options = {}) => {
      const owner = selectedOwner || index.modules().find(mod => mod.name === moduleName && !mod.conditional);
      const declaration = kind === 'module' ? { ...owner, kind } : owner.symbols.find(symbol => symbol.kind === kind && symbol.name === name);
      const offset = selectedOffset ?? declaration.start;
      const query = index.parentConnections(owner.path, offset);
      assert.ok(query, `Missing declaration query for ${moduleName}.${name || ''}`);
      return resolveElaboratedParentConnections({ uri: pathToFileURL(owner.path).href,
        text: owner.path === childPath ? child : top, position: positionAt(owner.path === childPath ? child : top, offset), query, options,
        execute: (command, args) => client.request('workspace/executeCommand', { command, arguments: args }),
        readText: async uri => sameUri(uri, childUri) ? child : top });
    };
    const guardedPorts = await reverse('guarded_child', 'port', 'clk', undefined, undefined, {target:'port'});
    assert.equal(guardedPorts.length, 1, 'active enclosing branch is safe; inactive nested port is not');
    const guardedLine = top.split('\n')[guardedPorts[0].targetSelectionRange.start.line];
    assert(guardedLine.includes('guarded(.clk(sys_clk))'));
    const guardedExpression = await reverse('guarded_child', 'port', 'clk', undefined, undefined, {target:'expression'});
    assert(guardedExpression.some(item => {const r=item.targetSelectionRange; return top.split('\n')[r.start.line].slice(r.start.character,r.end.character)==='sys_clk';}));
    const parents = await reverse('child', 'module');
    assert.deepEqual(parents.map(item => item.targetSelectionRange.start.line).sort((a, b) => a - b), [2, 3, 6, 14, 16]);
    assert.deepEqual(parents.map(item => top.split('\n')[item.targetSelectionRange.start.line]
      .slice(item.targetSelectionRange.start.character, item.targetSelectionRange.end.character)).sort(),
    ['arrayed', 'first', 'muted', 'same_name', 'second']);
    const ports = await reverse('child', 'port', 'clk');
    assert.deepEqual(ports.map(item => item.targetSelectionRange.start.line).sort((a, b) => a - b), [2, 3, 6, 14, 16]);
    for (const item of ports) {
      assert.ok(sameUri(item.targetUri, topUri));
      assert.equal(top.split('\n')[item.targetSelectionRange.start.line].slice(item.targetSelectionRange.start.character, item.targetSelectionRange.end.character), 'clk');
    }
    const oldPort = await reverse('old_style', 'port', 'clk');
    assert.deepEqual(oldPort.map(item => item.targetSelectionRange.start.line), [15]);
    const oldHeader = await reverse('old_style', 'port', 'clk', undefined, child.indexOf('old_style(clk)') + 'old_style('.length);
    assert.deepEqual(oldHeader.map(item => item.targetSelectionRange.start.line), [15]);
    // Both preprocessor branches contain .clk and the inactive one comes first.
    // Slang confirms conditional_ports is active, but has no parent connection
    // token location, so the source port must degrade to that instance name.
    const conditionalPorts = await reverse('branch_port_child', 'port', 'clk');
    assert.equal(conditionalPorts.length, 1);
    const conditionalTarget = conditionalPorts[0].targetSelectionRange;
    assert.equal(conditionalTarget.start.line, 17);
    assert.equal(top.split('\n')[conditionalTarget.start.line].slice(conditionalTarget.start.character, conditionalTarget.end.character), 'conditional_ports');
    assert.deepEqual(await reverse('branch_port_child', 'port', 'clk', undefined, undefined, { target: 'expression' }), conditionalPorts);
    assert.deepEqual(await reverse('branch_port_child', 'port', 'clk', undefined, undefined, { target: 'port' }), []);
    assert.deepEqual(await reverse('child', 'port', 'clk', undefined, undefined, { target: 'port' }), ports);
    assert.deepEqual(await reverse('child', 'module', undefined, undefined, undefined, { target: 'expression' }), parents);
    const expression = name => reverse('expression_child', 'port', name, undefined, undefined, { target: 'expression' });
    const selectedText = item => {
      const range = item.targetSelectionRange;
      return top.split('\n')[range.start.line].slice(range.start.character, range.end.character);
    };
    const clockExpressions = await expression('clock_in');
    assert.deepEqual(clockExpressions.map(selectedText), ['sys_clk', 'sys_clk', 'clock_in']);
    assert.ok(clockExpressions.every(item => sameUri(item.targetUri, topUri)));
    const dataExpressions = await expression('data_in');
    assert.deepEqual(dataExpressions.map(selectedText), ['bus[3:0]', '{bus[1:0], bus[3:2]}', 'data_in', 'bus[3:0]', 'bus[3:0]']);
    assert.deepEqual(await expression('empty_in'), []);
    const connectionNames = await reverse('expression_child', 'port', 'clock_in');
    assert.deepEqual(connectionNames.map(selectedText), ['clock_in', 'clock_in', 'clock_in', 'clock_in', 'clock_in']);
    const inactiveOwner = index.modules().find(mod => mod.name === 'child' && mod.conditional);
    assert.deepEqual(await reverse('child', 'module', undefined, inactiveOwner), []);
    assert.deepEqual(await reverse('child', 'port', 'clk', inactiveOwner), []);
    assert.equal(index.parentConnections(childPath, child.indexOf('local_use=clk') + 'local_use='.length), undefined);
    assert.deepEqual(await reverse('top', 'module'), []);
    assert.equal((await fs.readFile(topPath, 'utf8')), top);
    assert.equal((await fs.readFile(childPath, 'utf8')), child);
  });

test('bundled slang resolves external project modules, local nets, named ports, and hierarchy from private cache root',
  { skip: process.platform !== 'win32', timeout: 30000 }, async t => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-slang-test-'));
    const cache = path.join(base, 'cache');
    const sources = path.join(base, '工程 sources');
    await fs.mkdir(path.join(cache, '.slang'), { recursive: true });
    await fs.mkdir(sources, { recursive: true });
    const topPath = path.join(sources, 'top.v');
    const childPath = path.join(sources, 'child.sv');
    const top = 'module top;\n  wire clk;\n  child u_child(.clk(clk));\nendmodule\n';
    const child = '// 中文\nmodule child(input wire clk);\nendmodule\n';
    await fs.writeFile(topPath, top);
    // The initial on-disk comments are GBK. didOpen must supply decoded Unicode.
    await fs.writeFile(childPath, Buffer.concat([Buffer.from('// '), Buffer.from([0xd6, 0xd0, 0xce, 0xc4]), Buffer.from('\nmodule child(input wire clk);\nendmodule\n')]));
    const build = path.join(cache, 'project.f');
    await fs.writeFile(build, semanticFilelist({ top: 'top', sourceFiles: [topPath, childPath] }));
    await fs.writeFile(path.join(cache, '.slang', 'server.json'), JSON.stringify({ build, index: [{ dirs: [] }] }));
    const client = new StdioLsp({ onRequest: () => null });
    t.after(async () => {
      await client.stop();
      assert.equal(path.dirname(base), os.tmpdir());
      assert.match(path.basename(base), /^fpga-slang-test-/);
      await fs.rm(base, { recursive: true, force: true });
    });
    const env = { ...process.env }; delete env.HOME;
    client.start(executable, [], { cwd: cache, env });
    const rootUri = pathToFileURL(cache).href;
    const initialize = await client.request('initialize', { processId: process.pid, rootUri,
      workspaceFolders: [{ uri: rootUri, name: 'private cache' }],
      capabilities: { textDocument: { definition: { linkSupport: true } } } });
    assert.match(initialize.serverInfo.version, /^0\.3\.0/);
    client.notify('initialized', {});
    const topUri = pathToFileURL(topPath).href;
    const childUri = pathToFileURL(childPath).href;
    for (const [uri, text] of [[topUri, top], [childUri, child]]) client.notify('textDocument/didOpen', {
      textDocument: { uri, text, version: 1, languageId: 'systemverilog' } });
    client.notify('textDocument/didSave', { textDocument: { uri: topUri }, text: top });
    const definition = async (line, character) => {
      const result = await client.request('textDocument/definition', { textDocument: { uri: topUri }, position: { line, character } });
      if (result && (!Array.isArray(result) || result.length)) return Array.isArray(result) ? result : [result];
      return resolveElaboratedDefinition({ uri: topUri, text: top, position: { line, character },
        execute: (command, args) => client.request('workspace/executeCommand', { command, arguments: args }),
        readText: async uri => sameUri(uri, childUri) ? child : top });
    };
    const moduleDefinition = await definition(2, 3);
    assert.ok(moduleDefinition.some(item => sameUri(item.targetUri || item.uri, childUri)), JSON.stringify(moduleDefinition));
    const netDefinition = await definition(2, 23);
    assert.ok(netDefinition.some(item => (item.targetSelectionRange || item.range).start.line === 1), JSON.stringify(netDefinition));
    const portDefinition = await definition(2, 18);
    assert.ok(portDefinition.some(item => sameUri(item.targetUri || item.uri, childUri)), JSON.stringify(portDefinition));
    const roots = await client.request('workspace/executeCommand', { command: 'slang.getScope', arguments: [''] });
    assert.ok(roots.some(item => item.instName === 'top'), JSON.stringify(roots));
    const children = await client.request('workspace/executeCommand', { command: 'slang.getScope', arguments: ['top'] });
    assert.ok(children.some(item => item.instName === 'u_child' && item.declName === 'child'), JSON.stringify(children));
    // Source content and encoding remain untouched.
    const disk = await fs.readFile(childPath);
    assert.ok(disk.includes(Buffer.from([0xd6, 0xd0, 0xce, 0xc4])));
  });


test('parameter summaries require an elaborated Param member and a unique unconditional override', async () => {
  const file=path.resolve('parameter-owner.v'),parent=path.resolve('parameter-parent.v');
  const uri=pathToFileURL(file).href,parentUri=pathToFileURL(parent).href;
  const text='module child #(parameter W=8)(); endmodule';
  const index=new HdlIndex(); index.update(file,text);const owner=index.modules()[0],declaration=owner.symbols.find(symbol=>symbol.name==='W');
  let parentText='module top; child #(.W(11)) u(); endmodule';
  const pos=character=>({line:0,character});
  const member={kind:'Param',instName:'W',instLoc:{uri,range:{start:pos(declaration.start),end:pos(declaration.end)}}};
  const request=()=>resolveElaboratedParentConnections({uri,text,position:pos(declaration.start),query:{module:owner,declaration},readText:async()=>parentText,
    execute:async(command)=>command==='slang.getInstancesOfModule' ? [{instPath:'top.u'}] : [{kind:'Scope',instName:'top',children:[{
      kind:'Instance',instName:'u',declName:'child',declLoc:{uri,range:{start:pos(0),end:pos(text.length)}},
      instLoc:{uri:parentUri,range:{start:pos(parentText.indexOf('u();')),end:pos(parentText.indexOf('u();')+1)}},children:[member]
    }]}]});
  const results=await request();assert.equal(results.length,1);
  assert.equal(parentText.slice(results[0].targetSelectionRange.start.character,results[0].targetSelectionRange.end.character),'W');
  member.kind='Port';assert.deepEqual(await request(),[]);member.kind='Param';
  parentText='module top; child #(.W(11), .W(12)) u(); endmodule';assert.deepEqual(await request(),[]);
});

test('isNativeUtf8Buffer distinguishes ASCII/UTF-8 from GB18030 and UTF-16 BOM buffers', () => {
  assert.equal(isNativeUtf8Buffer(Buffer.from('module clean_ascii; endmodule\n', 'utf8')), true);
  assert.equal(isNativeUtf8Buffer(Buffer.from('// UTF-8 中文注释\nmodule utf8_mod; endmodule\n', 'utf8')), true);
  assert.equal(isNativeUtf8Buffer(Buffer.from('\uFEFF// UTF-8 BOM 中文\n', 'utf8')), true);
  // Explicit gb18030 setting treats high-byte files as needing GB18030 decode
  assert.equal(isNativeUtf8Buffer(Buffer.from('// 中文\n', 'utf8'), 'gb18030'), false);
  // GBK bytes for "中文"
  assert.equal(isNativeUtf8Buffer(Buffer.from([0x2f, 0x2f, 0x20, 0xd6, 0xd0, 0xce, 0xc4, 0x0a])), false);
  // UTF-16LE and UTF-16BE BOMs
  assert.equal(isNativeUtf8Buffer(Buffer.from([0xff, 0xfe, 0x6d, 0x00])), false);
  assert.equal(isNativeUtf8Buffer(Buffer.from([0xfe, 0xff, 0x00, 0x6d])), false);
});

test('SlangBackend deduplicates identical publishDiagnostics payloads and coalesces 300-URI bursts into one notification', async () => {
  let notifyCount = 0;
  const backend = new SlangBackend({ diagDebounceMs: 30 });
  backend.onDiagnostics = () => { notifyCount++; };

  const sampleDiag = [{
    range: { start: { line: 2, character: 4 }, end: { line: 2, character: 12 } },
    severity: 1,
    message: "use of undeclared identifier 'missing_bus'",
  }];

  // Simulate a 300-file compile burst
  for (let i = 0; i < 300; i++) {
    backend.handlePublishDiagnostics({
      uri: `file:///synth/mod_${i}.sv`,
      diagnostics: i === 0 ? sampleDiag : [],
    });
  }
  assert.equal(notifyCount, 0, 'Burst must be debounced before timer fires');
  await new Promise(resolve => setTimeout(resolve, 65));
  assert.equal(notifyCount, 1, 'Entire 300-file burst must coalesce into a single onDiagnostics callback');
  assert.equal(backend.diagnostics.size, 300);

  // Re-emitting identical diagnostics across all 300 URIs must trigger ZERO callbacks
  for (let i = 0; i < 300; i++) {
    backend.handlePublishDiagnostics({
      uri: `file:///synth/mod_${i}.sv`,
      diagnostics: i === 0 ? sampleDiag : [],
    });
  }
  await new Promise(resolve => setTimeout(resolve, 65));
  assert.equal(notifyCount, 1, 'Identical diagnostic payloads must be suppressed');

  // Changing 1 URI's diagnostics triggers exactly 1 new callback (or immediate via flushDiagnosticsNotify)
  backend.handlePublishDiagnostics({
    uri: 'file:///synth/mod_0.sv',
    diagnostics: [],
  });
  backend.flushDiagnosticsNotify();
  assert.equal(notifyCount, 2);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(notifyCount, 2);
  await backend.stop();
});

function createMockVscodeHarness(initialDocs = [], configValues = {}) {
  const openListeners = [];
  const changeListeners = [];
  const saveListeners = [];
  const closeListeners = [];
  class Position {
    constructor(line, character) { this.line = line; this.character = character; }
  }
  class Range {
    constructor(sl, sc, el, ec) {
      this.start = typeof sl === 'object' ? sl : new Position(sl, sc);
      this.end = typeof sl === 'object' ? sc : new Position(el, ec);
    }
  }
  class Location {
    constructor(uri, range) { this.uri = uri; this.range = range; }
  }
  const Uri = {
    file: fsPath => {
      const resolved = path.resolve(fsPath);
      const href = pathToFileURL(resolved).href;
      return { scheme: 'file', fsPath: resolved, toString: () => href };
    },
    parse: raw => {
      const fsPath = raw.startsWith('file:') ? fileURLToPath(raw) : raw;
      return { scheme: 'file', fsPath: path.resolve(fsPath), toString: () => raw };
    },
  };
  const textDocuments = [...initialDocs];
  return {
    vscode: {
      Position,
      Range,
      Location,
      Uri,
      workspace: {
        textDocuments,
        getConfiguration: () => ({
          get: (k, fallback) => (Object.hasOwn(configValues, k) ? configValues[k] : fallback),
        }),
        openTextDocument: async uri => ({ uri, getText: () => '' }),
        onDidOpenTextDocument: fn => { openListeners.push(fn); return { dispose() {} }; },
        onDidChangeTextDocument: fn => { changeListeners.push(fn); return { dispose() {} }; },
        onDidSaveTextDocument: fn => { saveListeners.push(fn); return { dispose() {} }; },
        onDidCloseTextDocument: fn => { closeListeners.push(fn); return { dispose() {} }; },
      },
      window: {
        showTextDocument: async () => ({}),
      },
    },
    makeDoc(filePath, initialText, isDirty = false) {
      let currentText = initialText;
      return {
        uri: Uri.file(filePath),
        isDirty,
        getText: () => currentText,
        setText(next) { currentText = next; this.isDirty = true; },
      };
    },
    fireOpen(doc) {
      if (!textDocuments.includes(doc)) textDocuments.push(doc);
      for (const fn of openListeners) fn(doc);
    },
    fireChange(doc) {
      for (const fn of changeListeners) fn({ document: doc });
    },
    fireClose(doc) {
      const idx = textDocuments.indexOf(doc);
      if (idx >= 0) textDocuments.splice(idx, 1);
      for (const fn of closeListeners) fn(doc);
    },
  };
}

test('SlangBackend skips startup didOpen on closed UTF-8 files, decodes closed GBK files, and live-diagnoses external & edited open .v/.sv files',
  { skip: process.platform !== 'win32', timeout: 30000 }, async t => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-slang-perf-'));
    const storage = path.join(base, 'storage');
    const sources = path.join(base, 'sources');
    await fs.mkdir(storage, { recursive: true });
    await fs.mkdir(sources, { recursive: true });

    const topPath = path.join(sources, 'synth_top.sv');
    const utf8CleanPath = path.join(sources, 'synth_alu.v');
    const utf8ErrPath = path.join(sources, 'synth_fifo.v');
    const gbkLeafPath = path.join(sources, 'synth_gbk_leaf.v');
    const openCtrlPath = path.join(sources, 'synth_open_ctrl.v');
    const externalPath = path.join(sources, 'external_scratch.v');

    await fs.writeFile(topPath, [
      '// UTF-8 顶层模块',
      'module synth_top(input logic clk_i, output logic [7:0] sum_o);',
      '  logic leaf_ok, ctrl_ok, fifo_ok;',
      '  synth_alu u_alu(.clk_i(clk_i), .sum_o(sum_o));',
      '  synth_gbk_leaf u_gbk(.clk_i(clk_i), .ok_o(leaf_ok));',
      '  synth_open_ctrl u_ctrl(.clk_i(clk_i), .ok_o(ctrl_ok));',
      '  synth_fifo u_fifo(.clk_i(clk_i), .ok_o(fifo_ok));',
      'endmodule',
      '',
    ].join('\n'), 'utf8');

    await fs.writeFile(utf8CleanPath, [
      'module synth_alu(input wire clk_i, output reg [7:0] sum_o);',
      '  always @(posedge clk_i) sum_o <= sum_o + 8\'d1;',
      'endmodule',
      '',
    ].join('\n'), 'utf8');

    await fs.writeFile(utf8ErrPath, [
      'module synth_fifo(input wire clk_i, output wire ok_o);',
      '  assign ok_o = undeclared_closed_utf8_sig;',
      'endmodule',
      '',
    ].join('\n'), 'utf8');

    // Write GBK-encoded Chinese comment bytes (0xD6 0xD0 0xCE 0xC4 = "中文")
    await fs.writeFile(gbkLeafPath, Buffer.concat([
      Buffer.from('// '),
      Buffer.from([0xd6, 0xd0, 0xce, 0xc4]),
      Buffer.from('\nmodule synth_gbk_leaf(input wire clk_i, output wire ok_o);\n  assign ok_o = clk_i;\nendmodule\n'),
    ]));

    const openCtrlInitial = [
      'module synth_open_ctrl(input wire clk_i, output wire ok_o);',
      '  assign ok_o = clk_i;',
      'endmodule',
      '',
    ].join('\n');
    await fs.writeFile(openCtrlPath, openCtrlInitial, 'utf8');

    const externalInitial = [
      'module external_scratch(input wire a_i, output wire y_o);',
      '  assign y_o = undeclared_external_sig;',
      'endmodule',
      '',
    ].join('\n');
    await fs.writeFile(externalPath, externalInitial, 'utf8');

    const harness = createMockVscodeHarness([], { 'diagnostics.slang': 'all' });
    const openCtrlDoc = harness.makeDoc(openCtrlPath, openCtrlInitial, false);
    harness.vscode.workspace.textDocuments.push(openCtrlDoc);

    const backend = new SlangBackend({ syncDelayMs: 40, diagDebounceMs: 40, liveFlushDelayMs: 60 });
    t.after(async () => {
      await backend.stop();
      await fs.rm(base, { recursive: true, force: true });
    });

    const waitForDiagMatch = (predicate, timeoutMs = 5000) => new Promise((resolve, reject) => {
      if (predicate(backend.getDiagnostics())) { resolve(); return; }
      const deadline = setTimeout(() => reject(new Error(`Timed out waiting for diagnostics: ${JSON.stringify(backend.getDiagnostics())}`)), timeoutMs);
      const prev = backend.onDiagnostics;
      backend.onDiagnostics = () => {
        prev?.();
        if (predicate(backend.getDiagnostics())) {
          clearTimeout(deadline);
          backend.onDiagnostics = prev;
          resolve();
        }
      };
    });

    const started = await backend.start({
      vscode: harness.vscode,
      context: { extensionPath: path.resolve(__dirname, '..'), globalStorageUri: { fsPath: storage } },
      project: {
        name: 'synth-perf-proj',
        path: path.join(sources, 'synth_perf.xpr'),
        top: 'synth_top',
        sourceFiles: [topPath, utf8CleanPath, utf8ErrPath, gbkLeafPath, openCtrlPath],
        includeDirs: [],
        defines: [],
      },
      output: { appendLine() {} },
      onChange: () => {},
      onDiagnostics: () => {},
    });
    assert.equal(started, true, `Backend failed to start: ${backend.status}`);

    // 1. ONLY the 1 open tab + 1 closed GBK file received didOpen; all 3 closed UTF-8 files were skipped!
    assert.equal(backend.documents.size, 2, `Expected exactly 2 didOpen docs, got ${[...backend.documents.keys()].join(', ')}`);
    const openedKeys = [...backend.documents.keys()].map(u => path.basename(fileURLToPath(u)).toLowerCase()).sort();
    assert.deepEqual(openedKeys, ['synth_gbk_leaf.v', 'synth_open_ctrl.v']);

    // 2. Closed UTF-8 error file still gets compiled from project.f and emits diagnostics!
    await waitForDiagMatch(entries => entries.some(([uri, list]) =>
      sameUri(uri, pathToFileURL(utf8ErrPath).href) &&
      list.some(d => /undeclared_closed_utf8_sig/i.test(d.message))
    ));

    // 3. Hierarchy includes both closed UTF-8 and closed GBK child instances
    const children = await backend.hierarchy('synth_top');
    const instNames = children.map(c => c.instName);
    assert.ok(instNames.includes('u_alu'));
    assert.ok(instNames.includes('u_gbk'));

    // 4. External open .v file outside project.sourceFiles gets live diagnostics via syncExternalDocument!
    const extDoc = harness.makeDoc(externalPath, externalInitial, false);
    assert.equal(backend.syncExternalDocument(extDoc), true);
    await waitForDiagMatch(entries => entries.some(([uri, list]) =>
      sameUri(uri, pathToFileURL(externalPath).href) &&
      list.some(d => /undeclared_external_sig/i.test(d.message))
    ));

    // 5. Live typing edit in open member file updates diagnostics without saving or hover!
    backend.setLiveDiagnostics(true);
    openCtrlDoc.setText([
      'module synth_open_ctrl(input wire clk_i, output wire ok_o);',
      '  assign ok_o = live_typed_missing_wire;',
      'endmodule',
      '',
    ].join('\n'));
    harness.fireChange(openCtrlDoc);
    await waitForDiagMatch(entries => entries.some(([uri, list]) =>
      sameUri(uri, pathToFileURL(openCtrlPath).href) &&
      list.some(d => /live_typed_missing_wire/i.test(d.message))
    ));

    // External open file ALSO retains its diagnostics after member live flushDesign()!
    assert.ok(backend.getDiagnostics().some(([uri, list]) =>
      sameUri(uri, pathToFileURL(externalPath).href) &&
      list.some(d => /undeclared_external_sig/i.test(d.message))
    ));

    // 6. Live typing fix in external open file clears the external error!
    extDoc.setText('module external_scratch(input wire a_i, output wire y_o); assign y_o = a_i; endmodule\n');
    harness.fireChange(extDoc);
    await waitForDiagMatch(entries => entries.some(([uri, list]) =>
      sameUri(uri, pathToFileURL(externalPath).href) && list.length === 0
    ));

    // 7. Closing external file removes its diagnostics entry cleanly
    harness.fireClose(extDoc);
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(
      backend.getDiagnostics().some(([uri]) => sameUri(uri, pathToFileURL(externalPath).href)),
      false
    );
  });

test('SlangBackend sends zero startup didOpen/didSave when nonUtf8Files is empty and no HDL tabs are open',
  { skip: process.platform !== 'win32', timeout: 30000 }, async t => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'fpga-slang-zero-open-'));
    const storage = path.join(base, 'storage');
    const sources = path.join(base, 'sources');
    await fs.mkdir(storage, { recursive: true });
    await fs.mkdir(sources, { recursive: true });

    const singlePath = path.join(sources, 'standalone_unit.sv');
    await fs.writeFile(singlePath, [
      'module standalone_unit(input logic clk_i, output logic err_o);',
      '  assign err_o = missing_standalone_net;',
      'endmodule',
      '',
    ].join('\n'), 'utf8');

    const harness = createMockVscodeHarness([], { 'diagnostics.slang': 'errors' });
    const backend = new SlangBackend({ diagDebounceMs: 30 });
    t.after(async () => {
      await backend.stop();
      await fs.rm(base, { recursive: true, force: true });
    });

    let diagResolved = false;
    let resolveDiag;
    const ready = new Promise(resolve => { resolveDiag = resolve; });

    const started = await backend.start({
      vscode: harness.vscode,
      context: { extensionPath: path.resolve(__dirname, '..'), globalStorageUri: { fsPath: storage } },
      project: {
        name: 'standalone_unit',
        path: singlePath,
        root: sources,
        sourceFiles: [singlePath],
      },
      nonUtf8Files: new Set(),
      output: { appendLine() {} },
      onChange: () => {},
      onDiagnostics: () => {
        if (!diagResolved && backend.getDiagnostics().some(([, list]) => list.length > 0)) {
          diagResolved = true;
          resolveDiag();
        }
      },
    });
    assert.equal(started, true);
    assert.equal(backend.documents.size, 0, 'Expected zero open LSP buffers when all files are closed UTF-8');
    assert.equal(backend.designDirty, undefined);

    let fallbackTimer;
    await Promise.race([
      ready,
      new Promise(resolve => { fallbackTimer = setTimeout(resolve, 4000); }),
    ]);
    clearTimeout(fallbackTimer);
    assert.ok(
      backend.getDiagnostics().some(([uri, list]) =>
        sameUri(uri, pathToFileURL(singlePath).href) &&
        list.some(d => /missing_standalone_net/i.test(d.message))
      ),
      'Expected diagnostics from project.f even with zero startup didOpen/didSave'
    );
  });

