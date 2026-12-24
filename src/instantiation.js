'use strict';

const { tokenize, matchingPairs, split, statementEnd } = require('./verilog-tokens');
const { parseVhdlFile } = require('./vhdl-indexer');

const directions = new Set(['input', 'output', 'inout', 'ref']);
const portTypes = new Set(('wire wand wor tri tri0 tri1 triand trior trireg uwire supply0 supply1 ' +
  'reg logic bit byte shortint int longint integer time real realtime shortreal var').split(' '));

function word(token) {
  return token && !token.escaped ? token.lower ?? token.value : '';
}

function named(token) {
  return { name: token.value ?? token.name, ...(token.escaped ? { escaped: true } : {}) };
}

function source(file, from, to) {
  if (from >= to) return '';
  return file.text.slice(file.tokens[from].start, file.tokens[to - 1].end);
}

// Only the opening token of a balanced group is visible at the current level.
function* topLevel(file, from, to) {
  for (let i = from; i < to; i++) {
    yield i;
    const close = file.pairs.get(i);
    if (close > i && close < to) i = close;
  }
}

function skipAttributes(file, from, to) {
  while (from < to && word(file.tokens[from]) === '(' && word(file.tokens[from + 1]) === '*' &&
    file.pairs.get(from) > from) from = file.pairs.get(from) + 1;
  return from;
}

function verilogDeclaration(file, from, to) {
  const { tokens } = file;
  from = skipAttributes(file, from, to);
  let nameIndex, equals = to;
  for (const i of topLevel(file, from, to)) {
    if (word(tokens[i]) === '=') { equals = i; break; }
    if (tokens[i].kind === 'identifier') nameIndex = i;
  }
  if (nameIndex === undefined) return;
  // A bracket inside an enum or struct definition belongs to the type itself.
  let packed = nameIndex;
  while (word(tokens[packed - 1]) === ']' && file.pairs.get(packed - 1) >= from) {
    packed = file.pairs.get(packed - 1);
  }
  return {
    ...named(tokens[nameIndex]),
    prefix: source(file, from, nameIndex),
    type: source(file, from, packed),
    packed: source(file, packed, nameIndex),
    unpacked: source(file, nameIndex + 1, equals),
    defaultValue: source(file, Math.min(equals + 1, to), to)
  };
}

function readParameters(file, from, to) {
  const parameters = [];
  let kind = 'parameter', type = '';
  for (let [start, end] of split(file.tokens, file.pairs, from, to)) {
    start = skipAttributes(file, start, end);
    const first = word(file.tokens[start]);
    const explicit = first === 'parameter' || first === 'localparam';
    if (explicit) { kind = first; start++; }
    const decl = verilogDeclaration(file, start, end);
    if (!decl) continue;
    if (!explicit && decl.prefix) kind = 'parameter';
    if (explicit || decl.prefix) type = decl.prefix;
    if (kind === 'parameter') {
      parameters.push({ ...named(decl), typeText: [type, decl.unpacked].filter(Boolean).join(' '),
        defaultValue: decl.defaultValue });
    }
  }
  return parameters;
}

function readPorts(file, from, to) {
  const ports = [];
  let direction = '', type = '', packed = '';
  for (let [start, end] of split(file.tokens, file.pairs, from, to)) {
    start = skipAttributes(file, start, end);
    const first = word(file.tokens[start]);
    const explicit = directions.has(first);
    if (explicit) { direction = first; start++; }
    if (first === 'const' && word(file.tokens[start + 1]) === 'ref') {
      direction = 'ref';
      start += 2;
    }
    if (first === '.') {
      const alias = file.tokens[start + 1];
      if (start + 1 < end && alias.kind === 'identifier') {
        ports.push({ ...named(alias), direction: '', typeText: '', rangeText: '' });
      }
      continue;
    }
    const decl = verilogDeclaration(file, start, end);
    if (!decl) continue;
    const interfacePort = !explicit && decl.prefix && (first === 'interface' ||
      word(file.tokens[start + 1]) === '.');
    if (interfacePort) direction = 'interface';
    else if (!explicit && decl.prefix && (!direction || direction === 'interface')) direction = 'inout';
    if (explicit || first === 'const' || decl.prefix) {
      type = decl.type;
      packed = decl.packed;
    }
    ports.push({ ...named(decl), direction, typeText: type,
      rangeText: [packed, decl.unpacked].filter(Boolean).join(' '),
      ...(decl.unpacked ? { unpackedRangeText: decl.unpacked } : {}) });
  }
  return ports;
}

const scopeEnds = new Map(Object.entries({
  begin: 'end', generate: 'endgenerate', function: 'endfunction', task: 'endtask', class: 'endclass',
  specify: 'endspecify', property: 'endproperty', sequence: 'endsequence', clocking: 'endclocking',
  covergroup: 'endgroup', fork: 'join', case: 'endcase', casez: 'endcase', casex: 'endcase'
}));

function readBody(file, from, to, parameters, ports, headerParameters) {
  const { tokens, pairs } = file;
  const byName = new Map(ports.map(p => [p.name, p]));
  const ends = [];
  for (let i = from; i < to; i++) {
    const token = word(tokens[i]);
    if (pairs.get(i) > i) { i = pairs.get(i); continue; }
    if (token === ends.at(-1) || (ends.at(-1) === 'join' && ['join_any', 'join_none'].includes(token))) {
      ends.pop();
      continue;
    }
    if (scopeEnds.has(token) && !['assert', 'assume', 'cover', 'restrict'].includes(word(tokens[i - 1]))) {
      ends.push(scopeEnds.get(token));
      continue;
    }
    if (ends.length) continue;
    if (['import', 'export', 'typedef', 'extern'].includes(token)) {
      i = statementEnd(tokens, pairs, i, to);
      continue;
    }
    let previousIndex = i - 1;
    while (word(tokens[previousIndex]) === ')' && word(tokens[pairs.get(previousIndex) + 1]) === '*') {
      previousIndex = pairs.get(previousIndex) - 1;
    }
    const previous = word(tokens[previousIndex]);
    if (previous === ')' || previous === 'else' || previous === ':') continue;
    if (token === 'parameter' && !headerParameters) {
      const end = statementEnd(tokens, pairs, i, to);
      parameters.push(...readParameters(file, i, end));
      i = end;
    } else if (directions.has(token) || portTypes.has(token)) {
      const end = statementEnd(tokens, pairs, i, to);
      for (const decl of readPorts(file, i, end)) {
        const port = byName.get(decl.name);
        if (!port) continue;
        if (directions.has(token)) {
          port.direction = decl.direction;
        }
        if (decl.typeText) port.typeText = decl.typeText;
        if (decl.rangeText) port.rangeText = decl.rangeText;
        if (decl.unpackedRangeText) port.unpackedRangeText = decl.unpackedRangeText;
      }
      i = end;
    }
  }
}

function verilogTemplates(text) {
  const { tokens } = tokenize(text);
  const pairs = matchingPairs(tokens);
  const file = { text, tokens, pairs };
  const templates = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!['module', 'macromodule'].includes(word(tokens[i])) || word(tokens[i - 1]) === 'extern') continue;
    let cursor = i + 1;
    if (['automatic', 'static'].includes(word(tokens[cursor]))) cursor++;
    const name = tokens[cursor++];
    if (name?.kind !== 'identifier') continue;
    while (word(tokens[cursor]) === 'import') cursor = statementEnd(tokens, pairs, cursor, tokens.length) + 1;
    const headerParameters = word(tokens[cursor]) === '#';
    let parameters = [], ports = [];
    if (headerParameters && pairs.get(cursor + 1) > cursor + 1) {
      const close = pairs.get(cursor + 1);
      parameters = readParameters(file, cursor + 2, close);
      cursor = close + 1;
    }
    if (word(tokens[cursor]) === '(' && pairs.get(cursor) > cursor) {
      const close = pairs.get(cursor);
      ports = readPorts(file, cursor + 1, close);
      cursor = close + 1;
    }
    if (word(tokens[cursor]) !== ';') continue;
    let end = cursor + 1;
    while (end < tokens.length && word(tokens[end]) !== 'endmodule') end++;
    readBody(file, cursor + 1, end, parameters, ports, headerParameters);
    if (word(tokens[end + 1]) === ':' && tokens[end + 2]?.kind === 'identifier') end += 2;
    templates.push({ ...named(name), start: name.start, end: name.end, bodyStart: tokens[i].start,
      bodyEnd: tokens[end]?.end ?? text.length, vhdl: false, parameters, ports });
    i = end;
  }
  return templates;
}

const vhdlModes = new Set(['in', 'out', 'inout', 'buffer', 'linkage']);

function vhdlInterface(file, from, to, generic) {
  const { tokens, pairs } = file;
  const result = [];
  for (let [start, end] of split(tokens, pairs, from, to, ';')) {
    if (['constant', 'signal', 'variable', 'file'].includes(word(tokens[start]))) start++;
    if (generic && word(tokens[start]) === 'type' && tokens[start + 1]?.kind === 'identifier') {
      result.push({ ...named(tokens[start + 1]), typeText: 'type', defaultValue: '' });
      continue;
    }
    const colon = [...topLevel(file, start, end)].find(i => word(tokens[i]) === ':');
    if (colon === undefined) continue;
    let typeStart = colon + 1, mode = 'in';
    if (vhdlModes.has(word(tokens[typeStart]))) mode = word(tokens[typeStart++]);
    let range = end, equals = end;
    for (const i of topLevel(file, typeStart, end)) {
      if (word(tokens[i]) === ':=') { equals = i; break; }
      if (range === end && ['(', 'range'].includes(word(tokens[i]))) range = i;
    }
    const fields = generic ? {
      typeText: source(file, typeStart, equals),
      defaultValue: source(file, Math.min(equals + 1, end), end)
    } : {
      direction: mode, typeText: source(file, typeStart, Math.min(range, equals)),
      rangeText: source(file, range, equals)
    };
    for (const [a, b] of split(tokens, pairs, start, colon)) {
      if (a + 1 === b && tokens[a].kind === 'identifier') result.push({ ...named(tokens[a]), ...fields });
    }
  }
  return result;
}

function vhdlTemplates(filePath, text) {
  const file = parseVhdlFile(filePath, text);
  const { tokens, pairs } = file;
  const indices = new Map(tokens.map((token, i) => [token.start, i]));
  const architectures = new Map();
  for (const arch of file.architectures) {
    if (!architectures.has(arch.entityLowerName)) architectures.set(arch.entityLowerName, []);
    architectures.get(arch.entityLowerName).push({ start: arch.bodyStart, end: arch.bodyEnd });
  }
  return file.modules.map(mod => {
    let i = indices.get(mod.start) + 2;
    const parameters = [], ports = [];
    while (['port', 'generic'].includes(word(tokens[i])) && pairs.get(i + 1) > i + 1) {
      const close = pairs.get(i + 1);
      const generic = word(tokens[i]) === 'generic';
      (generic ? parameters : ports).push(...vhdlInterface(file, i + 2, close, generic));
      i = close + 1;
      if (word(tokens[i]) === ';') i++;
    }
    const bodyRanges = [{ start: mod.bodyStart, end: mod.bodyEnd }, ...(architectures.get(mod.lowerName) || [])];
    return { ...named(tokens[indices.get(mod.start)]), start: mod.start, end: mod.end,
      bodyStart: Math.min(...bodyRanges.map(r => r.start)), bodyEnd: Math.max(...bodyRanges.map(r => r.end)),
      bodyRanges, vhdl: true, parameters, ports };
  });
}

function extractModuleTemplates(filePath, text) {
  if (/\.vhdl?$/i.test(filePath)) return vhdlTemplates(filePath, text);
  return /\.(?:s?vh?)$/i.test(filePath) ? verilogTemplates(text) : [];
}

// A name legal in the source language may be a reserved word in the target.
const vhdlReserved = new Set(('abs access after alias all and architecture array assert assume assume_guarantee ' +
  'attribute begin block body buffer bus case component configuration constant context cover default disconnect ' +
  'downto else elsif end entity exit fairness file for force function generate generic group guarded if impure ' +
  'in inertial inout is label library linkage literal loop map mod nand new next nor not null of on open or ' +
  'others out package parameter port postponed procedure process property protected pure range record register ' +
  'reject release rem report restrict restrict_guarantee return rol ror select sequence severity shared signal ' +
  'sla sll sra srl strong subtype then to transport type unaffected units until use variable view vmode vprop ' +
  'vunit wait when while with xnor xor').split(' '));
const verilogReserved = new Set(('accept_on alias always always_comb always_ff always_latch and assert assign ' +
  'assume automatic before begin bind bins binsof bit break buf bufif0 bufif1 byte case casex casez cell ' +
  'chandle checker class clocking cmos config const constraint context continue cover covergroup coverpoint ' +
  'cross deassign default defparam design disable dist do edge else end endcase endchecker endclass endclocking ' +
  'endconfig endfunction endgenerate endgroup endinterface endmodule endpackage endprimitive endprogram ' +
  'endproperty endspecify endsequence endtable endtask enum event eventually expect export extends extern final ' +
  'first_match for force foreach forever fork forkjoin function generate genvar global highz0 highz1 if iff ' +
  'ifnone ignore_bins illegal_bins implements implies import incdir include initial inout input inside int ' +
  'integer interconnect interface intersect join join_any join_none large let liblist library local localparam ' +
  'logic longint macromodule matches medium modport module nand negedge nettype new nexttime nmos nor ' +
  'noshowcancelled not notif0 notif1 null or output package packed parameter pmos posedge primitive priority ' +
  'program property protected pull0 pull1 pulldown pullup pulsestyle_ondetect pulsestyle_onevent pure ' +
  'rand randc randcase randsequence rcmos real realtime ref reg reject_on release repeat restrict return rnmos ' +
  'rpmos rtran rtranif0 rtranif1 s_always s_eventually s_nexttime s_until s_until_with scalared sequence ' +
  'shortint shortreal showcancelled signed small soft solve specify specparam static string strong strong0 ' +
  'strong1 struct super supply0 supply1 sync_accept_on sync_reject_on table tagged task this throughout time ' +
  'timeprecision timeunit tran tranif0 tranif1 tri tri0 tri1 triand trior trireg type typedef union unique ' +
  'unique0 unsigned until until_with untyped use uwire var vectored virtual void wait wait_order wand weak ' +
  'weak0 weak1 while wildcard wire with within wor xnor xor').split(' '));

function identifier(name, escaped, vhdl) {
  if (vhdl) {
    if (!escaped && /^[a-z](?:_?[a-z0-9])*$/i.test(name) && !vhdlReserved.has(name.toLowerCase())) return name;
    return '\\' + name.replace(/\\/g, '\\\\') + '\\';
  }
  if (!escaped && /^[a-z_][a-z0-9_$]*$/i.test(name) && !verilogReserved.has(name)) return name;
  return '\\' + name;
}

function actual(parameter, formal, sameLanguage, sourceVhdl) {
  const value = parameter.defaultValue;
  if (!value) return formal;
  if (sameLanguage) return value;
  // Arithmetic, bit literals, type names, aggregates and escapes differ between HDLs.
  // A same-named actual leaves those associations editable in the enclosing scope.
  if (/^[+-]?\d(?:_?\d)*(?:\.\d(?:_?\d)*)?$/.test(value)) return value;
  // In VHDL a quoted value may be a bit vector; in Verilog "01" is two ASCII characters.
  const stringType = sourceVhdl ? /(?:^|\.)string(?:\s*\(|$)/i.test(parameter.typeText) :
    !parameter.typeText || parameter.typeText === 'string';
  if (stringType && /^"[^"\\\r\n]*"$/.test(value)) return value;
  return formal;
}

function alignmentWidth(rows, field) {
  // Leave long expressions at their natural length instead of padding every peer.
  let width = 0;
  for (const row of rows) {
    const text = row[field] || '';
    if (text.length <= 80 && !/[\r\n]/.test(text)) width = Math.max(width, text.length);
  }
  return width;
}

function commentText(text) {
  return (text || '').split(/\r\n?|\n/).map(line => line.trim()).join(' ');
}

function formatInstantiation(template, options = {}) {
  const vhdl = options.targetLanguage === 'vhdl';
  const snippet = options.snippet === true;
  const indent = snippet ? '' : options.indent ?? '';
  const unit = options.indentUnit ?? '    ';
  const comments = options.includeComments ?? true;
  const escape = snippet ? s => s.replace(/[\\$}]/g, '\\$&') : s => s;
  const id = item => identifier(item.name, item.escaped, vhdl);
  const moduleName = id(template);
  const instanceName = identifier(options.instanceName ?? 'u_' + template.name, false, vhdl);
  const instance = snippet ? '$' + '{1:' + escape(instanceName) + '}' : instanceName;
  const parameters = template.parameters.map(p => ({
    name: id(p), value: actual(p, id(p), vhdl === !!template.vhdl, template.vhdl)
  }));
  const ports = template.ports.map(p => ({
    name: id(p), value: id(p), direction: commentText(p.direction),
    typeText: commentText(p.typeText), rangeText: commentText(p.rangeText)
  }));
  const directionWidth = alignmentWidth(ports, 'direction'), typeWidth = alignmentWidth(ports, 'typeText');
  const lines = [];

  function appendAssociations(rows, portMap) {
    const formalWidth = alignmentWidth(rows, 'name'), actualWidth = alignmentWidth(rows, 'value');
    for (const [i, row] of rows.entries()) {
      const comma = i < rows.length - 1 ? ',' : '';
      let comment = '';
      if (portMap && comments) {
        const type = row.typeText || '', range = row.rangeText || '';
        const detail = template.vhdl && range.startsWith('(') ? type + range :
          [range ? type.padEnd(typeWidth) : type, range].filter(Boolean).join(' ');
        const direction = row.direction || '';
        comment = (detail ? direction.padEnd(directionWidth) + ' ' + detail : direction).trim();
      }
      const formal = row.name.padEnd(formalWidth);
      const association = row.value + comma;
      const text = vhdl
        ? unit + unit + formal + ' => ' + (comment ? association.padEnd(actualWidth + 1) : association)
        : unit + '.' + formal + ' ( ' + row.value.padEnd(actualWidth) + ' )' + comma;
      lines.push(escape(text + (comment ? (vhdl || comma ? ' ' : '  ') + (vhdl ? '-- ' : '// ') + comment : '')));
    }
  }

  if (vhdl) {
    const target = template.vhdl ? 'entity work.' : 'component ';
    lines.push(instance + ' : ' + target + escape(moduleName));
    for (const [keyword, rows] of [['generic', parameters], ['port', ports]]) {
      if (!rows.length) continue;
      lines.push(unit + keyword + ' map (');
      appendAssociations(rows, keyword === 'port');
      lines.push(unit + ')');
    }
    lines[lines.length - 1] += ';';
  } else {
    let prefix = escape(moduleName) + ' ';
    if (parameters.length) {
      lines.push(prefix + '#(');
      appendAssociations(parameters, false);
      prefix = ') ';
    }
    lines.push(prefix + instance + (ports.length ? ' (' : ' ();'));
    if (ports.length) {
      appendAssociations(ports, true);
      lines.push(');');
    }
  }
  return lines.map(line => indent + line).join('\n');
}

module.exports = { extractModuleTemplates, formatInstantiation };
