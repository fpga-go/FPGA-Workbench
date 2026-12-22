'use strict';

const path = require('node:path');
const { readSource } = require('./encoding');
const { tokenize, matchingPairs, split, statementEnd } = require('./verilog-tokens');

const pathKey = value => process.platform === 'win32' ? value.toLowerCase() : value;
const isVhdlPath = filePath => /\.(?:vhd|vhdl)$/i.test(String(filePath || ''));

// --- Verilog / SystemVerilog sets ---
const VERILOG_DECLARATIONS = new Set((
  'input output inout ref wire tri tri0 tri1 wand wor triand trior trireg ' +
  'uwire supply0 supply1 reg logic bit byte shortint int longint integer time ' +
  'real realtime shortreal parameter localparam genvar'
).split(' '));
const VERILOG_DIRECTIONS = new Set(['input', 'output', 'inout', 'ref']);
const VERILOG_GATES = new Set((
  'and nand or nor xor xnor buf not bufif0 bufif1 notif0 notif1 nmos pmos ' +
  'rnmos rpmos cmos rcmos tran rtran tranif0 tranif1 rtranif0 rtranif1 pullup pulldown'
).split(' '));
const VERILOG_KEYWORDS = new Set((
  'module macromodule endmodule interface endinterface program endprogram ' +
  'package endpackage class endclass virtual automatic static signed unsigned ' +
  'const var rand randc struct union enum packed typedef type void function ' +
  'endfunction task endtask begin end generate endgenerate if else for foreach ' +
  'while repeat forever case casex casez endcase default assign always ' +
  'always_comb always_ff always_latch initial final return break continue fork ' +
  'join join_any join_none wait disable force release deassign specify ' +
  'endspecify import export modport clocking endclocking property endproperty ' +
  'sequence endsequence covergroup endgroup assert assume cover restrict bind ' +
  'alias defparam new local protected extern pure context do unique unique0 ' +
  'priority inside dist matches with let checker endchecker'
).split(' ').concat([...VERILOG_DECLARATIONS], [...VERILOG_GATES]));
const VERILOG_TYPE_WORDS = new Set([...VERILOG_KEYWORDS, 'string', 'event', 'chandle']);
const VERILOG_SKIP_OPEN = {
  function: 'endfunction',
  task: 'endtask',
  class: 'endclass',
  property: 'endproperty',
  sequence: 'endsequence',
  clocking: 'endclocking',
  covergroup: 'endgroup',
  specify: 'endspecify',
};

// --- VHDL sets ---
const VHDL_KEYWORDS = new Set((
  'abs access after alias all and architecture array assert assume assume_guarantee ' +
  'attribute begin block body buffer bus case component configuration constant context ' +
  'cover default disconnect downto else elsif end entity exit fairness file for force ' +
  'function generate generic group guarded if impure in inertial inout is label library ' +
  'linkage literal loop map mod nand new next nor not null of on open or others out ' +
  'package parameter port postponed procedure process property protected pure range ' +
  'record register reject release rem report restrict restrict_guarantee return rol ror ' +
  'select sequence severity shared signal sla sll sra srl strong subtype then to ' +
  'transport type unaffected units until use variable vmode vprop vunit wait when while ' +
  'with xnor xor'
).split(' '));
const VHDL_CORE_RESERVED = new Set((
  'abs access after alias all and architecture array assert attribute begin block body ' +
  'buffer bus case component configuration constant disconnect downto else elsif end ' +
  'entity exit file for function generate generic group guarded if impure in inertial ' +
  'inout is label library linkage literal loop map mod nand new next nor not null of on ' +
  'open or others out package port postponed procedure process pure range record register ' +
  'reject rem report return rol ror select severity shared signal sla sll sra srl subtype ' +
  'then to transport type unaffected units until use variable wait when while with xnor xor'
).split(' '));
const VHDL_DECL_START_WORDS = new Set([
  'signal', 'constant', 'type', 'subtype', 'alias', 'component', 'attribute',
  'use', 'library', 'function', 'procedure', 'impure', 'pure', 'shared',
  'variable', 'file', 'disconnect', 'group', 'for',
]);
const VHDL_CONCURRENT_CONTROL = new Set([
  'process', 'postponed', 'for', 'if', 'case', 'block', 'assert', 'with', 'null',
]);
const VHDL_MULTI_CHAR_OPS = new Set(['<=', '=>', ':=']);

function vhdlSymbolKey(tok) {
  if (!tok) return '';
  if (tok.escaped) return `\\${tok.value ?? tok.name}\\`;
  return tok.lower ?? String(tok.value ?? tok.name ?? '').toLowerCase();
}

function isVhdlIdent(tok) {
  if (!tok || tok.kind !== 'identifier') return false;
  if (tok.escaped) return true;
  return !VHDL_CORE_RESERVED.has(tok.lower);
}

// --- Shared top selection ---
function selectTopFromModules(mods, options = {}) {
  if (!Array.isArray(mods) || !mods.length) return '';

  const calledExact = new Set();
  const allCalledLower = new Set();
  const calledLowerFromVhdl = new Set();
  for (const mod of mods) {
    const instList = Array.isArray(mod.instances) ? mod.instances : [];
    for (const inst of instList) {
      const items = inst && Array.isArray(inst.variants) && inst.variants.length
        ? [inst, ...inst.variants]
        : [inst];
      for (const item of items) {
        if (!item?.type) continue;
        calledExact.add(item.type);
        allCalledLower.add(item.type.toLowerCase());
        if (mod.vhdl) calledLowerFromVhdl.add(item.type.toLowerCase());
      }
    }
  }
  const isCalled = mod => mod.vhdl
    ? allCalledLower.has(mod.name.toLowerCase())
    : (calledExact.has(mod.name) || calledLowerFromVhdl.has(mod.name.toLowerCase()));

  const roots = mods.filter(m => !isCalled(m));

  if (options.kind === 'nonproject') {
    if (roots.length === 1) return roots[0].name;
    if (roots.length > 1) return '';
    if (options.entryFile) {
      const entryKey = pathKey(options.entryFile);
      const entryMod = mods.find(m => m.path && pathKey(m.path) === entryKey);
      if (entryMod) return entryMod.name;
    }
    return mods[0]?.name || '';
  }

  const candidates = roots.length ? roots : mods;
  if (options.lpf?.ports?.length) {
    let best = null;
    let bestScore = 0;
    for (const mod of candidates) {
      const portNames = Array.isArray(mod.ports)
        ? mod.ports
        : (Array.isArray(mod.symbols)
          ? mod.symbols.filter(s => s.scopeId === 0 && s.kind === 'port').map(s => s.name)
          : []);
      const declared = new Set(portNames);
      const declaredLower = mod.vhdl ? new Set([...declared].map(p => p.toLowerCase())) : null;
      const score = options.lpf.ports.filter(p => mod.vhdl ? declaredLower.has(p.toLowerCase()) : declared.has(p)).length;
      if (score > bestScore) { bestScore = score; best = mod; }
    }
    if (best && bestScore > 0) return best.name;
  }
  if (options.preferredName) {
    const preferredLower = options.preferredName.toLowerCase();
    const exact = candidates.find(m => m.name.toLowerCase() === preferredLower)
      || mods.find(m => m.name.toLowerCase() === preferredLower);
    if (exact) return exact.name;
  }
  return candidates[0].name;
}

// --- Verilog / SystemVerilog scanner ---
function extractVerilogDeclNames(tokens, pairs, start, end, outSet) {
  for (const [from, to] of split(tokens, pairs, start, end)) {
    let candidate = null;
    let sawMacro = false;
    for (let i = from; i < to; i++) {
      const token = tokens[i];
      if (token.value === '=') break;
      if (['(', '[', '{'].includes(token.value) && pairs.has(i)) { i = pairs.get(i); continue; }
      if (token.kind === 'macro') sawMacro = true;
      if (token.kind === 'identifier' && !VERILOG_TYPE_WORDS.has(token.value)) candidate = token;
    }
    if (candidate && !sawMacro) outSet.add(candidate.value);
  }
}

function isPrototypeOnlyDecl(tokens, idx) {
  const prev = tokens[idx - 1];
  const prev2 = tokens[idx - 2];
  if (prev?.value === 'extern' && !prev.escaped) return true;
  if (prev?.value === 'virtual' && !prev.escaped && prev2?.value === 'pure' && !prev2.escaped) return true;
  if (prev?.kind === 'literal' && prev2 && !prev2.escaped && (prev2.value === 'import' || prev2.value === 'export')) return true;
  if (prev?.value === 'context' && !prev.escaped && prev2 && !prev2.escaped && prev2.value === 'import') return true;
  return false;
}

function scanVerilogModule(filePath, tokens, pairs, nameIndex, headerEnd, moduleEnd) {
  const modName = tokens[nameIndex].value;
  const portSet = new Set();
  const instances = [];

  let i = nameIndex + 1;
  while (i < headerEnd && tokens[i]?.value === 'import' && !tokens[i].escaped) {
    i = statementEnd(tokens, pairs, i + 1, headerEnd) + 1;
  }
  if (tokens[i]?.value === '#' && tokens[i + 1]?.value === '(' && pairs.has(i + 1)) {
    i = pairs.get(i + 1) + 1;
  }
  if (tokens[i]?.value === '(' && pairs.has(i)) {
    const close = pairs.get(i);
    extractVerilogDeclNames(tokens, pairs, i + 1, close, portSet);
  }

  const skipStack = [];
  let blockDepth = 0;
  for (i = headerEnd + 1; i < moduleEnd; i++) {
    const token = tokens[i];
    if (token.escaped) continue;

    if (skipStack.length) {
      if (token.value === skipStack.at(-1)) {
        skipStack.pop();
        continue;
      }
      const nestedClose = VERILOG_SKIP_OPEN[token.value];
      if (nestedClose && !isPrototypeOnlyDecl(tokens, i)) {
        skipStack.push(nestedClose);
      }
      continue;
    }

    const closeKw = VERILOG_SKIP_OPEN[token.value];
    if (closeKw) {
      if (isPrototypeOnlyDecl(tokens, i)) {
        i = statementEnd(tokens, pairs, i + 1, moduleEnd);
      } else {
        skipStack.push(closeKw);
      }
      continue;
    }

    if (token.value === 'begin' || token.value === 'generate') {
      blockDepth++;
      continue;
    }
    if (token.value === 'end' || token.value === 'endgenerate') {
      if (blockDepth > 0) blockDepth--;
      continue;
    }

    if (token.value === 'typedef' || token.value === 'import' || token.value === 'export') {
      i = statementEnd(tokens, pairs, i + 1, moduleEnd);
      continue;
    }

    if (VERILOG_DECLARATIONS.has(token.value)) {
      const end = statementEnd(tokens, pairs, i + 1, moduleEnd);
      if (blockDepth === 0 && VERILOG_DIRECTIONS.has(token.value)) {
        extractVerilogDeclNames(tokens, pairs, i, end, portSet);
      }
      i = end;
      continue;
    }

    if (token.kind !== 'identifier' || VERILOG_KEYWORDS.has(token.value)) continue;
    if (['.', '::'].includes(tokens[i - 1]?.value)) continue;

    let j = i + 1;
    if (tokens[j]?.value === '#') {
      if (tokens[j + 1]?.value !== '(' || !pairs.has(j + 1)) continue;
      j = pairs.get(j + 1) + 1;
    }
    let valid = true;
    do {
      const instName = tokens[j];
      if (!instName || instName.kind !== 'identifier' || VERILOG_KEYWORDS.has(instName.value)) {
        valid = false;
        break;
      }
      j++;
      while (tokens[j]?.value === '[' && pairs.has(j)) j = pairs.get(j) + 1;
      if (tokens[j]?.value !== '(' || !pairs.has(j)) {
        valid = false;
        break;
      }
      const close = pairs.get(j);
      if (close >= moduleEnd) {
        valid = false;
        break;
      }
      j = close + 1;
      if (tokens[j]?.value !== ',') break;
      j++;
    } while (j < moduleEnd);

    if (valid && tokens[j]?.value === ';') {
      instances.push({ type: token.value });
      i = j;
    }
  }

  return { name: modName, path: filePath, vhdl: false, ports: [...portSet], instances };
}

function scanVerilogFile(filePath, text) {
  const { tokens } = tokenize(text);
  const pairs = matchingPairs(tokens);
  const mods = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.escaped || (tok.value !== 'module' && tok.value !== 'macromodule')) continue;
    if (tokens[i - 1]?.value === 'extern' && !tokens[i - 1].escaped) continue;
    let nameIdx = i + 1;
    if (!tokens[nameIdx]?.escaped && (tokens[nameIdx]?.value === 'automatic' || tokens[nameIdx]?.value === 'static')) {
      nameIdx++;
    }
    if (tokens[nameIdx]?.kind !== 'identifier') continue;
    const headerEnd = statementEnd(tokens, pairs, nameIdx + 1, tokens.length);
    let end = headerEnd + 1;
    while (end < tokens.length && (tokens[end].value !== 'endmodule' || tokens[end].escaped)) end++;
    mods.push(scanVerilogModule(filePath, tokens, pairs, nameIdx, headerEnd, end));
    i = end;
  }
  return mods;
}

// --- VHDL lightweight tokenizer & scanner ---
function tokenizeVhdlLight(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (text.startsWith('--', i)) {
      const end = text.indexOf('\n', i + 2);
      i = end < 0 ? text.length : end;
      continue;
    }
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    const start = i;
    if (ch === '"') {
      i++;
      while (i < text.length) {
        if (text[i] === '"') {
          if (text[i + 1] === '"') { i += 2; continue; }
          i++;
          break;
        }
        if (text[i] === '\r' || text[i] === '\n') break;
        i++;
      }
      tokens.push({ value: text.slice(start, i), lower: '', start, end: i, kind: 'literal' });
      continue;
    }
    if (ch === '\\') {
      i++;
      let inner = '';
      while (i < text.length && text[i] !== '\r' && text[i] !== '\n') {
        if (text[i] === '\\') {
          if (text[i + 1] === '\\') { inner += '\\'; i += 2; continue; }
          i++;
          break;
        }
        inner += text[i++];
      }
      tokens.push({ value: inner, lower: inner, start, end: i, kind: 'identifier', escaped: true });
      continue;
    }
    if (ch === "'") {
      const prev = tokens.at(-1);
      const isAttrPrefix = prev && (
        prev.value === ')' ||
        prev.value === ']' ||
        (prev.kind === 'identifier' && (
          prev.escaped ||
          !VHDL_KEYWORDS.has(prev.lower) ||
          prev.lower === 'all' ||
          tokens.at(-2)?.value === "'"
        ))
      );
      if (!isAttrPrefix && i + 2 < text.length && text[i + 2] === "'" && text[i + 1] !== '\r' && text[i + 1] !== '\n') {
        i += 3;
        tokens.push({ value: text.slice(start, i), lower: '', start, end: i, kind: 'literal' });
        continue;
      }
      i++;
      tokens.push({ value: "'", lower: "'", start, end: i, kind: 'punctuation' });
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      i++;
      while (i < text.length && /[A-Za-z0-9_]/.test(text[i])) i++;
      const word = text.slice(start, i);
      if (text[i] === '"' && /^(?:[boxd]|[us][box])$/i.test(word)) {
        i++;
        while (i < text.length) {
          if (text[i] === '"') {
            if (text[i + 1] === '"') { i += 2; continue; }
            i++;
            break;
          }
          if (text[i] === '\r' || text[i] === '\n') break;
          i++;
        }
        tokens.push({ value: text.slice(start, i), lower: '', start, end: i, kind: 'literal' });
        continue;
      }
      tokens.push({ value: word, lower: word.toLowerCase(), start, end: i, kind: 'identifier' });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      i++;
      while (i < text.length && /[0-9_]/.test(text[i])) i++;
      const bitBaseMatch = text.slice(i, i + 4).match(/^(?:[us][box]|[boxd])"/i);
      if (bitBaseMatch) {
        i += bitBaseMatch[0].length;
        while (i < text.length) {
          if (text[i] === '"') {
            if (text[i + 1] === '"') { i += 2; continue; }
            i++;
            break;
          }
          if (text[i] === '\r' || text[i] === '\n') break;
          i++;
        }
        tokens.push({ value: text.slice(start, i), lower: '', start, end: i, kind: 'literal' });
        continue;
      }
      if (text[i] === '#') {
        i++;
        while (i < text.length && /[0-9A-Za-z_.]/.test(text[i])) i++;
        if (text[i] === '#') i++;
      } else if (text[i] === '.' && /[0-9]/.test(text[i + 1] || '')) {
        i++;
        while (i < text.length && /[0-9_]/.test(text[i])) i++;
      }
      tokens.push({ value: text.slice(start, i), lower: '', start, end: i, kind: 'literal' });
      continue;
    }
    const two = text.slice(i, i + 2);
    if (VHDL_MULTI_CHAR_OPS.has(two)) {
      i += 2;
      tokens.push({ value: two, lower: two, start, end: i, kind: 'punctuation' });
      continue;
    }
    i++;
    tokens.push({ value: ch, lower: ch, start, end: i, kind: 'punctuation' });
  }
  return tokens;
}

function isVhdlUnitEnd(tokens, idx) {
  const tok = tokens[idx];
  if (!tok || tok.escaped || tok.lower !== 'end') return false;
  const next = tokens[idx + 1] && !tokens[idx + 1].escaped ? tokens[idx + 1].lower : '';
  if (['if', 'case', 'loop', 'record', 'units', 'protected', 'component', 'process', 'block', 'generate', 'for'].includes(next)) {
    return false;
  }
  if (next === 'postponed' && tokens[idx + 2] && !tokens[idx + 2].escaped && tokens[idx + 2].lower === 'process') {
    return false;
  }
  return true;
}

function parseVhdlPortNames(tokens, pairs, openParen, closeParen, portSet) {
  for (const [from, to] of split(tokens, pairs, openParen + 1, closeParen, ';')) {
    if (from >= to) continue;
    let cursor = from;
    const lead = !tokens[cursor]?.escaped ? tokens[cursor]?.lower : '';
    if (['function', 'procedure', 'impure', 'pure', 'package', 'type'].includes(lead)) continue;
    if (['constant', 'signal', 'variable', 'file'].includes(lead)) cursor++;
    let colonIdx = -1;
    for (let k = cursor; k < to; k++) {
      if (['(', '[', '{'].includes(tokens[k].value) && pairs.has(k)) { k = pairs.get(k); continue; }
      if (tokens[k].value === ':') { colonIdx = k; break; }
    }
    if (colonIdx < 0) continue;
    for (const [idFrom, idTo] of split(tokens, pairs, cursor, colonIdx, ',')) {
      if (idFrom < idTo && isVhdlIdent(tokens[idFrom])) portSet.add(tokens[idFrom].value);
    }
  }
}

function parseVhdlComponentBinding(tokens, pairs, start, end) {
  let i = start + 1;
  const labels = [];
  while (i < end) {
    if (!tokens[i]) return null;
    labels.push(vhdlSymbolKey(tokens[i++]));
    if (tokens[i]?.value !== ',') break;
    i++;
  }
  if (tokens[i]?.value !== ':' || !isVhdlIdent(tokens[i + 1]) ||
      tokens[i + 2]?.escaped || tokens[i + 2]?.lower !== 'use' ||
      tokens[i + 3]?.escaped || !['entity', 'configuration'].includes(tokens[i + 3]?.lower)) {
    return null;
  }
  const component = vhdlSymbolKey(tokens[i + 1]);
  const form = tokens[i + 3].lower;
  i += 4;
  if (!isVhdlIdent(tokens[i])) return null;
  while (tokens[i + 1]?.value === '.' && isVhdlIdent(tokens[i + 2])) i += 2;
  const target = tokens[i];
  const arch = tokens[i + 1]?.value === '(' && isVhdlIdent(tokens[i + 2]) ? vhdlSymbolKey(tokens[i + 2]) : undefined;
  return { labels, component, form, target, architecture: arch };
}

function matchingVhdlBinding(bindings, component, label) {
  const matches = bindings.filter(b => b.component === component);
  return matches.find(b => b.labels.includes(label))
    || matches.find(b => b.labels.includes('all') || b.labels.includes('others'));
}

function skipVhdlComponentDecl(tokens, pairs, compIdx, limit) {
  let i = compIdx + 1;
  while (i < limit) {
    if (!tokens[i].escaped && tokens[i].lower === 'end' &&
        tokens[i + 1] && !tokens[i + 1].escaped && tokens[i + 1].lower === 'component') {
      return Math.min(statementEnd(tokens, pairs, i + 2, limit) + 1, limit);
    }
    i++;
  }
  return limit;
}

function skipVhdlSubprogram(tokens, pairs, startIdx, limit, procedures) {
  let i = startIdx;
  if (!tokens[i].escaped && (tokens[i].lower === 'pure' || tokens[i].lower === 'impure')) i++;
  const isProc = !tokens[i]?.escaped && tokens[i]?.lower === 'procedure';
  i++;
  if (isProc && isVhdlIdent(tokens[i]) && procedures) {
    procedures.add(vhdlSymbolKey(tokens[i]));
  }
  if (tokens[i]?.kind === 'identifier' || tokens[i]?.kind === 'literal') i++;
  while (i < limit) {
    if (['(', '[', '{'].includes(tokens[i].value) && pairs.has(i)) { i = pairs.get(i) + 1; continue; }
    if (tokens[i].value === ';') return i + 1;
    if (!tokens[i].escaped && tokens[i].lower === 'is') { i++; break; }
    i++;
  }
  // Subprogram body: skip nested if/case/loop/record/protected/subprogram ends
  let blockDepth = 0;
  while (i < limit) {
    const tok = tokens[i];
    if (!tok.escaped) {
      if (tok.lower === 'if' || tok.lower === 'case' || tok.lower === 'loop' || tok.lower === 'record' || tok.lower === 'protected') {
        blockDepth++;
      } else if (tok.lower === 'end') {
        const next = tokens[i + 1] && !tokens[i + 1].escaped ? tokens[i + 1].lower : '';
        if (['if', 'case', 'loop', 'record', 'protected'].includes(next)) {
          if (blockDepth > 0) blockDepth--;
          i = Math.min(statementEnd(tokens, pairs, i, limit) + 1, limit);
          continue;
        }
        if (next === 'function' || next === 'procedure' || blockDepth === 0) {
          return Math.min(statementEnd(tokens, pairs, i, limit) + 1, limit);
        }
      }
    }
    i++;
  }
  return limit;
}

function skipVhdlProcess(tokens, pairs, kwIdx, limit) {
  let i = kwIdx + 1;
  while (i < limit) {
    if (['(', '[', '{'].includes(tokens[i].value) && pairs.has(i)) { i = pairs.get(i) + 1; continue; }
    if (!tokens[i].escaped && tokens[i].lower === 'end') {
      const n1 = tokens[i + 1] && !tokens[i + 1].escaped ? tokens[i + 1].lower : '';
      const n2 = tokens[i + 2] && !tokens[i + 2].escaped ? tokens[i + 2].lower : '';
      if (n1 === 'process' || (n1 === 'postponed' && n2 === 'process')) {
        return Math.min(statementEnd(tokens, pairs, i, limit) + 1, limit);
      }
    }
    i++;
  }
  return limit;
}

function parseVhdlDeclarativeRegion(tokens, pairs, start, limit, isStop, bindingsOut, procedures) {
  let i = start;
  while (i < limit) {
    if (isStop(i)) return i;
    const tok = tokens[i];
    const word = !tok.escaped ? tok.lower : '';

    if (word === 'for') {
      const semi = statementEnd(tokens, pairs, i, limit);
      const binding = parseVhdlComponentBinding(tokens, pairs, i, semi);
      if (binding) bindingsOut.push(binding);
      i = Math.min(semi + 1, limit);
      continue;
    }
    if (word === 'component') {
      i = skipVhdlComponentDecl(tokens, pairs, i, limit);
      continue;
    }
    if (word === 'function' || word === 'procedure' || word === 'pure' || word === 'impure') {
      i = skipVhdlSubprogram(tokens, pairs, i, limit, procedures);
      continue;
    }
    if (word === 'type' || word === 'subtype') {
      const semi = statementEnd(tokens, pairs, i + 1, limit);
      let hasRecordOrProtected = false;
      for (let k = i + 1; k < semi; k++) {
        if (!tokens[k].escaped && (tokens[k].lower === 'record' || tokens[k].lower === 'protected')) {
          hasRecordOrProtected = tokens[k].lower;
          break;
        }
      }
      if (hasRecordOrProtected) {
        let j = i + 1;
        while (j < limit) {
          if (!tokens[j].escaped && tokens[j].lower === 'end' &&
              tokens[j + 1] && !tokens[j + 1].escaped && tokens[j + 1].lower === hasRecordOrProtected) {
            i = Math.min(statementEnd(tokens, pairs, j + 2, limit) + 1, limit);
            break;
          }
          j++;
        }
        if (j >= limit) return limit;
        continue;
      }
      i = Math.min(semi + 1, limit);
      continue;
    }

    const semi = statementEnd(tokens, pairs, i, limit);
    i = semi > i ? Math.min(semi + 1, limit) : i + 1;
  }
  return limit;
}

function tryParseVhdlInstantiation(tokens, pairs, labelIdx, limit, scopeBindings, hierarchyScopes, procedures, outInstances) {
  const labelTok = tokens[labelIdx];
  let i = labelIdx + 2;
  if (i >= limit) return undefined;

  let form = 'implicit';
  if (!tokens[i].escaped && (tokens[i].lower === 'entity' || tokens[i].lower === 'component' || tokens[i].lower === 'configuration')) {
    form = tokens[i].lower;
    i++;
  }
  if (!isVhdlIdent(tokens[i])) return undefined;

  let targetTok = tokens[i++];
  while (tokens[i]?.value === '.' && isVhdlIdent(tokens[i + 1])) {
    targetTok = tokens[i + 1];
    i += 2;
  }

  let architecture;
  if (form === 'entity' && tokens[i]?.value === '(' && pairs.has(i)) {
    architecture = vhdlSymbolKey(tokens[i + 1]);
    i = pairs.get(i) + 1;
  }

  if (form === 'implicit') {
    const nextTok = tokens[i];
    if (!nextTok) return undefined;
    const isGenericMap = !nextTok.escaped && nextTok.lower === 'generic' && tokens[i + 1] && !tokens[i + 1].escaped && tokens[i + 1].lower === 'map';
    const isPortMap = !nextTok.escaped && nextTok.lower === 'port' && tokens[i + 1] && !tokens[i + 1].escaped && tokens[i + 1].lower === 'map';
    if (!isGenericMap && !isPortMap) {
      if (nextTok.value !== ';' || procedures?.has(vhdlSymbolKey(targetTok))) return undefined;
    }
  }

  const semi = statementEnd(tokens, pairs, i, limit);
  const binding = (form === 'implicit' || form === 'component')
    ? matchingVhdlBinding(scopeBindings, vhdlSymbolKey(targetTok), vhdlSymbolKey(labelTok))
    : null;
  const boundTarget = binding?.target || targetTok;

  outInstances.push({
    form,
    effectiveForm: binding?.form || form,
    labelKey: vhdlSymbolKey(labelTok),
    componentKey: vhdlSymbolKey(targetTok),
    type: boundTarget.value,
    targetLower: vhdlSymbolKey(boundTarget),
    architecture: binding?.architecture || architecture,
    hierarchyScopes: [...hierarchyScopes],
  });
  return Math.min(semi + 1, limit);
}

function parseVhdlGenerateBody(tokens, pairs, bodyStart, limit, isBranchOrEnd, parentBindings, hierarchyScopes, procedures, outInstances) {
  let i = bodyStart;
  const localBindings = [];
  const first = tokens[i];
  if (first && !first.escaped && (first.lower === 'begin' || VHDL_DECL_START_WORDS.has(first.lower))) {
    i = parseVhdlDeclarativeRegion(
      tokens, pairs, i, limit,
      idx => (!tokens[idx].escaped && tokens[idx].lower === 'begin') || isBranchOrEnd(idx),
      localBindings,
      procedures
    );
    if (i < limit && !tokens[i].escaped && tokens[i].lower === 'begin') i++;
  }
  const combinedBindings = localBindings.length ? [...localBindings, ...parentBindings] : parentBindings;
  return parseVhdlConcurrent(tokens, pairs, i, limit, isBranchOrEnd, combinedBindings, hierarchyScopes, procedures, outInstances);
}

function parseVhdlConcurrent(tokens, pairs, start, limit, isStop, scopeBindings, hierarchyScopes, procedures, outInstances) {
  let i = start;
  while (i < limit) {
    if (isStop(i)) return i;
    const tok = tokens[i];
    const hasLabel = isVhdlIdent(tok) && tokens[i + 1]?.value === ':';
    const labelTok = hasLabel ? tok : null;
    let kwIdx = hasLabel ? i + 2 : i;
    if (kwIdx >= limit) break;

    let postponed = false;
    if (!tokens[kwIdx].escaped && tokens[kwIdx].lower === 'postponed') {
      postponed = true;
      kwIdx++;
    }
    const kwTok = tokens[kwIdx];
    const kw = kwTok && !kwTok.escaped ? kwTok.lower : '';

    if (kw === 'process') {
      i = skipVhdlProcess(tokens, pairs, kwIdx, limit);
      continue;
    }

    if (!postponed && (kw === 'for' || kw === 'if' || kw === 'case')) {
      let genKw = kwIdx + 1;
      while (genKw < limit) {
        if (['(', '[', '{'].includes(tokens[genKw].value) && pairs.has(genKw)) { genKw = pairs.get(genKw) + 1; continue; }
        if (!tokens[genKw].escaped && tokens[genKw].lower === 'generate') break;
        if (tokens[genKw].value === ';') break;
        genKw++;
      }
      if (genKw < limit && !tokens[genKw].escaped && tokens[genKw].lower === 'generate') {
        const nextScopes = labelTok ? [...hierarchyScopes, vhdlSymbolKey(labelTok)] : hierarchyScopes;
        const isEndGen = idx => !tokens[idx].escaped && tokens[idx].lower === 'end' &&
          tokens[idx + 1] && !tokens[idx + 1].escaped && tokens[idx + 1].lower === 'generate';
        const isBranchOrEnd = kw === 'for'
          ? isEndGen
          : (idx => isEndGen(idx) || (!tokens[idx].escaped && (tokens[idx].lower === 'elsif' || tokens[idx].lower === 'else' || tokens[idx].lower === 'when')));
        let cursor = genKw + 1;
        while (cursor < limit) {
          cursor = parseVhdlGenerateBody(tokens, pairs, cursor, limit, isBranchOrEnd, scopeBindings, nextScopes, procedures, outInstances);
          if (cursor >= limit || isEndGen(cursor)) break;
          // Advance past elsif ... generate / else generate / when ... =>
          const branchKw = !tokens[cursor].escaped ? tokens[cursor].lower : '';
          cursor++;
          if (branchKw === 'when') {
            while (cursor < limit && tokens[cursor].value !== '=>') {
              if (['(', '[', '{'].includes(tokens[cursor].value) && pairs.has(cursor)) { cursor = pairs.get(cursor) + 1; continue; }
              cursor++;
            }
            if (cursor < limit && tokens[cursor].value === '=>') cursor++;
          } else {
            while (cursor < limit && (tokens[cursor].escaped || tokens[cursor].lower !== 'generate')) {
              if (['(', '[', '{'].includes(tokens[cursor].value) && pairs.has(cursor)) { cursor = pairs.get(cursor) + 1; continue; }
              cursor++;
            }
            if (cursor < limit) cursor++;
          }
        }
        i = Math.min(statementEnd(tokens, pairs, cursor, limit) + 1, limit);
        continue;
      }
    }

    if (!postponed && kw === 'block') {
      let cursor = kwIdx + 1;
      if (tokens[cursor]?.value === '(' && pairs.has(cursor)) cursor = pairs.get(cursor) + 1;
      if (tokens[cursor] && !tokens[cursor].escaped && tokens[cursor].lower === 'is') cursor++;
      while (cursor < limit && !tokens[cursor].escaped && (tokens[cursor].lower === 'generic' || tokens[cursor].lower === 'port')) {
        if (!tokens[cursor + 1]?.escaped && tokens[cursor + 1]?.lower === 'map' && tokens[cursor + 2]?.value === '(' && pairs.has(cursor + 2)) {
          cursor = pairs.get(cursor + 2) + 1;
          if (tokens[cursor]?.value === ';') cursor++;
          continue;
        }
        if (tokens[cursor + 1]?.value === '(' && pairs.has(cursor + 1)) {
          cursor = pairs.get(cursor + 1) + 1;
          if (tokens[cursor]?.value === ';') cursor++;
          continue;
        }
        break;
      }
      const nextScopes = labelTok ? [...hierarchyScopes, vhdlSymbolKey(labelTok)] : hierarchyScopes;
      const localBindings = [];
      cursor = parseVhdlDeclarativeRegion(
        tokens, pairs, cursor, limit,
        idx => !tokens[idx].escaped && (tokens[idx].lower === 'begin' || tokens[idx].lower === 'end'),
        localBindings,
        procedures
      );
      if (cursor < limit && !tokens[cursor].escaped && tokens[cursor].lower === 'begin') cursor++;
      const combinedBindings = localBindings.length ? [...localBindings, ...scopeBindings] : scopeBindings;
      const endIdx = parseVhdlConcurrent(
        tokens, pairs, cursor, limit,
        idx => !tokens[idx].escaped && tokens[idx].lower === 'end' && tokens[idx + 1] && !tokens[idx + 1].escaped && tokens[idx + 1].lower === 'block',
        combinedBindings, nextScopes, procedures, outInstances
      );
      i = Math.min(statementEnd(tokens, pairs, endIdx, limit) + 1, limit);
      continue;
    }

    if (hasLabel && !postponed && !VHDL_CONCURRENT_CONTROL.has(kw)) {
      const nextAfter = tryParseVhdlInstantiation(tokens, pairs, i, limit, scopeBindings, hierarchyScopes, procedures, outInstances);
      if (nextAfter !== undefined) {
        i = nextAfter;
        continue;
      }
    }

    const semi = statementEnd(tokens, pairs, i, limit);
    i = semi > i ? Math.min(semi + 1, limit) : i + 1;
  }
  return limit;
}

function skipVhdlConfigOrContext(tokens, pairs, startIdx) {
  const limit = tokens.length;
  const kw = tokens[startIdx].lower;
  if (kw === 'context') {
    const semi = statementEnd(tokens, pairs, startIdx + 1, limit);
    let hasIs = false;
    for (let k = startIdx + 1; k < semi; k++) {
      if (!tokens[k].escaped && tokens[k].lower === 'is') { hasIs = true; break; }
    }
    if (!hasIs) return Math.min(semi + 1, limit);
  }
  let i = startIdx + 1;
  let forDepth = 0;
  while (i < limit) {
    if (!tokens[i].escaped && tokens[i].lower === 'for') { forDepth++; i++; continue; }
    if (!tokens[i].escaped && tokens[i].lower === 'end') {
      const next = tokens[i + 1] && !tokens[i + 1].escaped ? tokens[i + 1].lower : '';
      if (next === 'for' && forDepth > 0) {
        forDepth--;
        i = Math.min(statementEnd(tokens, pairs, i, limit) + 1, limit);
        continue;
      }
      if (forDepth === 0 && (next === kw || next !== 'for')) {
        return Math.min(statementEnd(tokens, pairs, i, limit) + 1, limit);
      }
    }
    i++;
  }
  return limit;
}

function readVhdlConfiguration(tokens, pairs, start, end) {
  const scopes = [];
  const bindings = [];
  let architecture;
  for (let i = start + 5; i < end; i++) {
    if (tokens[i].escaped) continue;
    if (tokens[i].lower === 'end' && tokens[i + 1]?.lower === 'for') {
      scopes.pop();
      i++;
    } else if (tokens[i].lower === 'for') {
      const semi = statementEnd(tokens, pairs, i, end);
      const binding = parseVhdlComponentBinding(tokens, pairs, i, semi);
      if (binding && scopes.length && !scopes.includes(null)) {
        bindings.push({ ...binding, scopePath: scopes.slice(1) });
      }
      const block = !binding && isVhdlIdent(tokens[i + 1]) &&
        ![':', ',', '('].includes(tokens[i + 2]?.value) ? vhdlSymbolKey(tokens[i + 1]) : null;
      if (!scopes.length) architecture = block;
      scopes.push(block);
      if (binding) i = semi;
    }
  }
  return {
    name: vhdlSymbolKey(tokens[start + 1]),
    entityName: tokens[start + 3].value,
    entityKey: vhdlSymbolKey(tokens[start + 3]),
    architecture,
    bindings,
  };
}

function scanVhdlFile(filePath, text) {
  const tokens = tokenizeVhdlLight(text);
  const pairs = matchingPairs(tokens);
  const limit = tokens.length;
  const entities = [];
  const architectures = [];
  const configurations = [];

  let i = 0;
  while (i < limit) {
    const tok = tokens[i];
    const word = !tok.escaped ? tok.lower : '';

    if (word === 'library' || word === 'use') {
      i = Math.min(statementEnd(tokens, pairs, i + 1, limit) + 1, limit);
      continue;
    }

    if (word === 'entity' && isVhdlIdent(tokens[i + 1])) {
      const nameTok = tokens[i + 1];
      const portSet = new Set();
      const procedures = new Set();
      const rawInstances = [];
      const bindings = [];
      let cursor = i + 2;
      if (tokens[cursor] && !tokens[cursor].escaped && tokens[cursor].lower === 'is') cursor++;
      while (cursor < limit && !tokens[cursor].escaped && (tokens[cursor].lower === 'generic' || tokens[cursor].lower === 'port')) {
        const gOrP = tokens[cursor].lower;
        if (tokens[cursor + 1]?.value === '(' && pairs.has(cursor + 1)) {
          const close = pairs.get(cursor + 1);
          if (gOrP === 'port') parseVhdlPortNames(tokens, pairs, cursor + 1, close, portSet);
          cursor = close + 1;
          if (tokens[cursor]?.value === ';') cursor++;
          continue;
        }
        break;
      }
      cursor = parseVhdlDeclarativeRegion(
        tokens, pairs, cursor, limit,
        idx => isVhdlUnitEnd(tokens, idx) || (!tokens[idx].escaped && tokens[idx].lower === 'begin'),
        bindings, procedures
      );
      if (cursor < limit && !tokens[cursor].escaped && tokens[cursor].lower === 'begin') {
        cursor = parseVhdlConcurrent(tokens, pairs, cursor + 1, limit, idx => isVhdlUnitEnd(tokens, idx), bindings, [], procedures, rawInstances);
      }
      entities.push({
        name: nameTok.value,
        path: filePath,
        vhdl: true,
        ports: [...portSet],
        instances: rawInstances.map(inst => ({ type: inst.type })),
        _entityKey: vhdlSymbolKey(nameTok),
      });
      i = Math.min(statementEnd(tokens, pairs, cursor, limit) + 1, limit);
      continue;
    }

    if (word === 'architecture' && isVhdlIdent(tokens[i + 1]) &&
        tokens[i + 2] && !tokens[i + 2].escaped && tokens[i + 2].lower === 'of' && isVhdlIdent(tokens[i + 3])) {
      const archTok = tokens[i + 1];
      const entityTok = tokens[i + 3];
      const bindings = [];
      const procedures = new Set();
      const rawInstances = [];
      let cursor = i + 4;
      if (tokens[cursor] && !tokens[cursor].escaped && tokens[cursor].lower === 'is') cursor++;
      cursor = parseVhdlDeclarativeRegion(
        tokens, pairs, cursor, limit,
        idx => isVhdlUnitEnd(tokens, idx) || (!tokens[idx].escaped && tokens[idx].lower === 'begin'),
        bindings, procedures
      );
      if (cursor < limit && !tokens[cursor].escaped && tokens[cursor].lower === 'begin') {
        cursor = parseVhdlConcurrent(tokens, pairs, cursor + 1, limit, idx => isVhdlUnitEnd(tokens, idx), bindings, [], procedures, rawInstances);
      }
      architectures.push({
        archKey: vhdlSymbolKey(archTok),
        entityName: entityTok.value,
        entityKey: vhdlSymbolKey(entityTok),
        filePath,
        rawInstances,
      });
      i = Math.min(statementEnd(tokens, pairs, cursor, limit) + 1, limit);
      continue;
    }

    if (word === 'package') {
      let cursor = i + 1;
      const bindings = [];
      cursor = parseVhdlDeclarativeRegion(tokens, pairs, cursor, limit, idx => isVhdlUnitEnd(tokens, idx), bindings, null);
      i = Math.min(statementEnd(tokens, pairs, cursor, limit) + 1, limit);
      continue;
    }

    if (word === 'configuration' && isVhdlIdent(tokens[i + 1]) &&
        tokens[i + 2] && !tokens[i + 2].escaped && tokens[i + 2].lower === 'of' &&
        isVhdlIdent(tokens[i + 3]) && tokens[i + 4] && !tokens[i + 4].escaped && tokens[i + 4].lower === 'is') {
      const end = skipVhdlConfigOrContext(tokens, pairs, i);
      configurations.push(readVhdlConfiguration(tokens, pairs, i, end));
      i = end;
      continue;
    }

    if (word === 'context') {
      i = skipVhdlConfigOrContext(tokens, pairs, i);
      continue;
    }

    i++;
  }

  return { entities, architectures, configurations };
}

function scanTopModules(entries) {
  const mods = [];
  const vhdlEntitiesByKey = new Map();
  const vhdlArchitectures = [];
  const vhdlConfigurations = new Map();

  for (const [filePath, text] of entries) {
    if (isVhdlPath(filePath)) {
      const { entities, architectures, configurations } = scanVhdlFile(filePath, text);
      for (const cfg of configurations) vhdlConfigurations.set(cfg.name, cfg);
      for (const ent of entities) {
        mods.push(ent);
        if (!vhdlEntitiesByKey.has(ent._entityKey)) vhdlEntitiesByKey.set(ent._entityKey, []);
        vhdlEntitiesByKey.get(ent._entityKey).push(ent);
      }
      vhdlArchitectures.push(...architectures);
    } else {
      mods.push(...scanVerilogFile(filePath, text));
    }
  }

  const configList = [...vhdlConfigurations.values()];
  const orphanArchs = [];
  for (const arch of vhdlArchitectures) {
    const configs = configList.filter(cfg =>
      cfg.architecture === arch.archKey && cfg.entityKey === arch.entityKey && cfg.bindings.length
    );
    const resolvedInstances = [];
    for (const inst of arch.rawInstances) {
      let primaryType = inst.type;
      if (inst.effectiveForm === 'configuration') {
        const cfg = vhdlConfigurations.get(inst.targetLower);
        if (cfg) primaryType = cfg.entityName;
      }
      resolvedInstances.push({ type: primaryType });
      if (inst.form === 'component' || inst.form === 'implicit') {
        for (const cfg of configs) {
          const scoped = cfg.bindings.filter(b =>
            b.scopePath.length === inst.hierarchyScopes.length &&
            b.scopePath.every((name, idx) => name === inst.hierarchyScopes[idx])
          );
          const binding = matchingVhdlBinding(scoped, inst.componentKey, inst.labelKey);
          if (!binding) continue;
          const childCfg = binding.form === 'configuration'
            ? vhdlConfigurations.get(vhdlSymbolKey(binding.target))
            : null;
          resolvedInstances.push({ type: childCfg?.entityName ?? binding.target.value });
        }
      }
    }
    const owners = vhdlEntitiesByKey.get(arch.entityKey) || [];
    const owner = owners.find(candidate => pathKey(candidate.path) === pathKey(arch.filePath))
      || (owners.length === 1 ? owners[0] : undefined);
    if (owner) {
      owner.instances.push(...resolvedInstances);
    } else {
      orphanArchs.push({
        name: arch.entityName,
        path: arch.filePath,
        vhdl: true,
        ports: [],
        instances: resolvedInstances,
      });
    }
  }

  return [...mods, ...orphanArchs].map(({ name, path: modPath, vhdl, ports, instances }) => ({
    name,
    path: modPath,
    vhdl,
    ports,
    instances,
  }));
}

async function readSourceEntries(sourceFiles) {
  const entries = [];
  for (let i = 0; i < sourceFiles.length; i += 16) {
    const chunk = sourceFiles.slice(i, i + 16);
    const results = await Promise.all(chunk.map(async file => {
      try { return [file, await readSource(file, 'auto')]; }
      catch (_) { return null; }
    }));
    for (const item of results) if (item) entries.push(item);
  }
  return entries;
}

async function inferTopFromSources(sourceFiles, lpf, preferredName) {
  if (!sourceFiles.length) return '';
  const entries = await readSourceEntries(sourceFiles);
  if (!entries.length) return '';
  const mods = scanTopModules(entries);
  return selectTopFromModules(mods, { kind: 'sources', lpf, preferredName });
}

async function inferNonProjectTop(sourceFiles, entryFile) {
  if (!sourceFiles.length) return '';
  const entries = await readSourceEntries(sourceFiles);
  if (!entries.length) return '';
  const mods = scanTopModules(entries);
  return selectTopFromModules(mods, { kind: 'nonproject', entryFile });
}

module.exports = {
  selectTopFromModules,
  scanTopModules,
  inferTopFromSources,
  inferNonProjectTop,
};
