'use strict';

const path = require('node:path');
const { parseVhdlFile, vhdlConnectionExpression, matchingBinding, symbolKey: vhdlSymbolKey } = require('./vhdl-indexer');

function isVhdlPath(filePath) {
  return /\.(?:vhd|vhdl)$/i.test(filePath);
}

function fileKey(filePath) {
  // URI.fsPath and XPR paths can differ in slash direction and drive casing.
  // Preserve the source spelling in locations, but use one absolute map key.
  const windowsPath = process.platform === 'win32' || /^[A-Za-z]:[\\/]/.test(filePath) || /^\\\\/.test(filePath);
  return windowsPath ? path.win32.resolve(filePath).toLowerCase() : path.resolve(filePath);
}

// A deliberately bounded structural index. This is not an elaborator: conditional
// source and generate blocks remain possible source branches, never elaborated nets.
const DECLARATIONS = new Set(('input output inout ref wire tri tri0 tri1 wand wor triand trior trireg uwire supply0 supply1 reg logic bit byte shortint int longint integer time real realtime shortreal parameter localparam genvar').split(' '));
const DIRECTIONS = new Set(['input', 'output', 'inout', 'ref']);
const KEYWORDS = new Set(('module endmodule interface endinterface program endprogram package endpackage class endclass virtual automatic static signed unsigned const var rand randc struct union enum packed typedef type void function endfunction task endtask begin end generate endgenerate if else for foreach while repeat forever case casex casez endcase default assign always always_comb always_ff always_latch initial final return break continue fork join join_any join_none wait disable force release deassign specify endspecify import export modport clocking endclocking property endproperty sequence endsequence assert assume cover restrict bind alias defparam new local protected extern pure context do unique unique0 priority inside dist matches with let checker endchecker').split(' ').concat([...DECLARATIONS]));
const TYPE_WORDS = new Set([...KEYWORDS, 'string', 'event', 'chandle']);

function location(path, token, kind, extra = {}) {
  return { path, start: token.start, end: token.end, name: token.value, kind, ...extra };
}
function key(loc) { return `${loc.path}\u0000${loc.start}\u0000${loc.end}`; }
function unique(locations) { return [...new Map(locations.map(loc => [key(loc), loc])).values()]; }

function tokenize(text) {
  const tokens = [];
  let i = 0;
  let conditionalDepth = 0;
  const conditionalBranches = [];
  let branchSerial = 0;
  let hasDirectives = false;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (text.startsWith('//', i)) {
      const end = text.indexOf('\n', i + 2); i = end < 0 ? text.length : end; continue;
    }
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 2; continue;
    }
    const start = i;
    if (ch === '"') {
      i++;
      while (i < text.length) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i++] === '"') break;
      }
      tokens.push({ value: '', start, end: i, kind: 'literal', conditionalContext: conditionalBranches.join('/'), conditional: conditionalDepth > 0 });
      continue;
    }
    if (ch === '`') {
      i++;
      while (/[A-Za-z0-9_$]/.test(text[i] || '') && i < text.length) i++;
      const word = text.slice(start + 1, i);
      const directives = new Set(['define', 'undef', 'ifdef', 'ifndef', 'elsif', 'else', 'endif', 'include', 'timescale', 'default_nettype', 'resetall', 'celldefine', 'endcelldefine', 'line', 'pragma', 'begin_keywords', 'end_keywords', 'unconnected_drive', 'nounconnected_drive']);
      if (directives.has(word)) {
        hasDirectives = true;
        if (word === 'ifdef' || word === 'ifndef') { conditionalDepth++; conditionalBranches.push(++branchSerial); }
        if ((word === 'else' || word === 'elsif') && conditionalBranches.length) conditionalBranches[conditionalBranches.length - 1] = ++branchSerial;
        if (word === 'endif') { conditionalDepth = Math.max(0, conditionalDepth - 1); conditionalBranches.pop(); }
        let end;
        do {
          end = text.indexOf('\n', i);
          if (end < 0) { i = text.length; break; }
          const continued = text.slice(i, end).replace(/\r$/, '').endsWith('\\');
          i = end + 1;
          if (!continued) break;
        } while (i < text.length);
        continue;
      }
      tokens.push({ value: text.slice(start, i), start, end: i, kind: 'macro', conditionalContext: conditionalBranches.join('/'), conditional: conditionalDepth > 0 });
      continue;
    }
    let kind = 'punctuation';
    let escaped = false;
    let value;
    if (ch === '\\') {
      i++;
      while (i < text.length && !/\s/.test(text[i])) i++;
      value = text.slice(start + 1, i); kind = 'identifier'; escaped = true;
    } else if (/[A-Za-z_$]/.test(ch)) {
      i++;
      while (i < text.length && /[A-Za-z0-9_$]/.test(text[i])) i++;
      value = text.slice(start, i); kind = 'identifier';
    } else if (/[0-9]/.test(ch) || (ch === "'" && /[sSbBoOdDhH01xXzZ]/.test(text[i + 1] || ''))) {
      i++;
      while (i < text.length && /[A-Za-z0-9_'?.]/.test(text[i])) i++;
      value = text.slice(start, i); kind = 'literal';
    } else if (text.startsWith('::', i)) {
      i += 2; value = '::';
    } else { i++; value = ch; }
    tokens.push({ value, start, end: i, kind, conditionalContext: conditionalBranches.join('/'), conditional: conditionalDepth > 0, ...(escaped ? { escaped: true } : {}) });
  }
  return { tokens, hasDirectives };
}

function matchingPairs(tokens) {
  const pairs = new Map();
  const stack = [];
  const expected = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < tokens.length; i++) {
    const value = tokens[i].value;
    if (['(', '[', '{'].includes(value)) stack.push(i);
    else if (expected[value] && stack.length && tokens[stack.at(-1)].value === expected[value]) {
      const start = stack.pop(); pairs.set(start, i); pairs.set(i, start);
    }
  }
  return pairs;
}

function split(tokens, pairs, start, end, separator = ',') {
  const parts = [];
  let from = start;
  for (let i = start; i < end; i++) {
    if (['(', '[', '{'].includes(tokens[i].value) && pairs.has(i)) { i = pairs.get(i); continue; }
    if (tokens[i].value === separator) { parts.push([from, i]); from = i + 1; }
  }
  parts.push([from, end]);
  return parts;
}

function statementEnd(tokens, pairs, start, limit) {
  for (let i = start; i < limit; i++) {
    if (['(', '[', '{'].includes(tokens[i].value) && pairs.has(i)) { i = pairs.get(i); continue; }
    if (tokens[i].value === ';') return i;
  }
  return limit;
}

function addSymbol(mod, scope, token, kind, extras = {}) {
  const symbol = location(mod.path, token, kind, { scopeId: scope.id, conditional: !!token.conditional, ...extras });
  const existing = scope.symbols.filter(s => s.name === symbol.name);
  const replace = existing.find(s => s.provisional);
  if (replace && !symbol.provisional) {
    scope.symbols.splice(scope.symbols.indexOf(replace), 1);
    mod.symbols.splice(mod.symbols.indexOf(replace), 1);
  } else if (existing.length && (!symbol.conditional || existing.some(s => s.start === symbol.start))) {
    // A non-ANSI port may be declared as both output and reg. Keep its port declaration.
    const old = existing[0];
    if (kind === 'port' && old.kind !== 'port') { old.kind = 'port'; old.direction = extras.direction; }
    return old;
  }
  scope.symbols.push(symbol); mod.symbols.push(symbol);
  return symbol;
}

function declarations(mod, scope, start, end, defaultKind, provisional = false) {
  const { tokens, pairs } = mod.file;
  let kind = defaultKind;
  let direction;
  for (const [from, to] of split(tokens, pairs, start, end)) {
    let candidate;
    let sawMacro = false;
    for (let i = from; i < to; i++) {
      const token = tokens[i];
      if (token.value === '=') break;
      if (['(', '[', '{'].includes(token.value) && pairs.has(i)) { i = pairs.get(i); continue; }
      if (DIRECTIONS.has(token.value)) { kind = 'port'; direction = token.value; continue; }
      if (['parameter', 'localparam'].includes(token.value)) { kind = 'parameter'; continue; }
      if (token.kind === 'macro') sawMacro = true;
      if (token.kind === 'identifier' && !TYPE_WORDS.has(token.value)) candidate = token;
    }
    if (candidate && !sawMacro) addSymbol(mod, scope, candidate, kind || 'signal', { ...(direction ? { direction } : {}), ...(provisional ? { provisional: true } : {}) });
  }
}

function newScope(mod, parent, token, kind, name) {
  const scope = { id: mod.scopes.length, parent, kind, name, start: token.start, end: mod.bodyEnd, symbols: [], instances: [], children: [], generated: kind === 'generate' || !!parent?.generated };
  mod.scopes.push(scope);
  if (parent) parent.children.push(scope);
  return scope;
}

function parseModule(file, moduleStart, nameIndex, headerEnd, moduleEnd) {
  const { tokens, pairs } = file;
  const nameToken = tokens[nameIndex];
  const mod = {
    ...location(file.path, nameToken, 'module'), bodyStart: tokens[moduleStart].start,
    bodyEnd: tokens[moduleEnd]?.end ?? file.text.length, instances: [], symbols: [], warnings: [],
    conditional: !!nameToken.conditional, file, scopes: [], tokenScopes: new Map(), excluded: new Set(), portAliases: []
  };
  const root = newScope(mod, null, tokens[moduleStart], 'module', mod.name);
  let i = nameIndex + 1;
  if (tokens[i]?.value === '#' && tokens[i + 1]?.value === '(' && pairs.has(i + 1)) {
    const end = pairs.get(i + 1); declarations(mod, root, i + 2, end, 'parameter'); i = end + 1;
  }
  if (tokens[i]?.value === '(' && pairs.has(i)) {
    const end = pairs.get(i);
    const ansi = tokens.slice(i + 1, end).some(t => DIRECTIONS.has(t.value));
    declarations(mod, root, i + 1, end, 'port', !ansi);
    if (!ansi) mod.portAliases = root.symbols.filter(symbol => symbol.kind === 'port').map(symbol => ({ ...symbol }));
  }
  for (let n = moduleStart; n <= headerEnd; n++) mod.tokenScopes.set(n, root);
  const stack = [root];
  const closes = { end: 'block', endgenerate: 'generate', endfunction: 'function', endtask: 'task', endclass: 'class', endproperty: 'property', endsequence: 'sequence', endclocking: 'clocking', endspecify: 'specify' };
  for (i = headerEnd + 1; i < moduleEnd; i++) {
    const token = tokens[i];
    let current = stack.at(-1);
    if (closes[token.value]) {
      let match = stack.length - 1;
      while (match > 0 && stack[match].kind !== closes[token.value]) match--;
      if (match > 0) {
        while (stack.length > match) stack.pop().end = token.end;
        current = stack.at(-1);
      }
      mod.tokenScopes.set(i, current); continue;
    }
    if (['function', 'task', 'class', 'property', 'sequence', 'clocking', 'specify'].includes(token.value)) {
      const end = statementEnd(tokens, pairs, i + 1, moduleEnd);
      let name;
      let paren = -1;
      for (let n = i + 1; n < end; n++) {
        if (tokens[n].value === '(') { paren = n; break; }
        if (tokens[n].kind === 'identifier' && !TYPE_WORDS.has(tokens[n].value)) name = tokens[n];
      }
      const nested = newScope(mod, current, token, token.value, name?.value);
      if (name && ['function', 'task'].includes(token.value)) addSymbol(mod, current, name, token.value);
      if (paren >= 0 && pairs.has(paren)) declarations(mod, nested, paren + 1, pairs.get(paren), 'port');
      stack.push(nested);
      for (let n = i; n <= end; n++) { mod.tokenScopes.set(n, nested); mod.excluded.add(n); }
      i = end; continue;
    }
    if (token.value === 'begin' || token.value === 'generate') {
      const label = tokens[i + 1]?.value === ':' ? tokens[i + 2]?.value : undefined;
      current = newScope(mod, current, token, token.value === 'begin' ? 'block' : 'generate', label);
      stack.push(current);
      if (label) { mod.excluded.add(i + 1); mod.excluded.add(i + 2); }
    }
    mod.tokenScopes.set(i, current);
  }
  // Do not manufacture symbols inside unsupported class/assertion sublanguages.
  const unsupported = scope => {
    for (let current = scope; current; current = current.parent) {
      if (['class', 'property', 'sequence', 'clocking', 'specify'].includes(current.kind)) return true;
    }
    return false;
  };
  for (i = headerEnd + 1; i < moduleEnd; i++) {
    if (mod.excluded.has(i)) continue;
    const scope = mod.tokenScopes.get(i) || root;
    if (unsupported(scope)) continue;
    if (tokens[i].value === 'typedef') {
      i = statementEnd(tokens, pairs, i + 1, moduleEnd); continue;
    }
    if (DECLARATIONS.has(tokens[i].value)) {
      const end = statementEnd(tokens, pairs, i + 1, moduleEnd);
      declarations(mod, scope, i, end, 'signal'); i = end; continue;
    }
    if (tokens[i].kind !== 'identifier' || KEYWORDS.has(tokens[i].value) || ['.', '::'].includes(tokens[i - 1]?.value)) continue;
    if (['function', 'task'].some(kind => {
      for (let s = scope; s; s = s.parent) if (s.kind === kind) return true;
      return false;
    })) continue;
    const parsed = parseInstances(mod, scope, i, moduleEnd);
    if (parsed) i = parsed - 1;
  }
  if (tokens.slice(moduleStart, moduleEnd).some(t => t.conditional)) mod.warnings.push('Preprocessor branches are indexed as possible source; conditions are not evaluated.');
  if (tokens.slice(moduleStart, moduleEnd).some(t => t.kind === 'macro')) mod.warnings.push('Macro expansion is unavailable in the structural index.');
  if (mod.scopes.some(s => s.generated)) mod.warnings.push('Generate blocks are source hierarchy; loop iterations and branch conditions are not elaborated.');
  return mod;
}

function namedConnections(mod, start, end, kind) {
  const { tokens, pairs } = mod.file;
  const result = [];
  for (const [from, to] of split(tokens, pairs, start, end)) {
    if (tokens[from]?.value !== '.' || tokens[from + 1]?.kind !== 'identifier') continue;
    const name = tokens[from + 1];
    const complete = tokens[from + 2]?.value === '(' && pairs.get(from + 2) === to - 1;
    result.push({ ...location(mod.path, name, kind), conditional: !!name.conditional, conditionalContext: name.conditionalContext, expressionStart: tokens[from + 2]?.end ?? name.end, expressionEnd: tokens[to - 1]?.start ?? name.end, implicit: tokens[from + 2]?.value !== '(',
      ...(complete ? { connectionStart: tokens[from].start, connectionEnd: tokens[to - 1].end } : {}) });
  }
  return result;
}

/** Return one complete parent-side expression, without expanding source text.
 * Empty connections and unresolved macro / preprocessor expressions have no
 * safe expression target. An implicit .port uses the port token itself.
 */
function connectionExpression(text, port) {
  if (port?.vhdl) return vhdlConnectionExpression(text, port);
  if (typeof text !== 'string' || !port || port.conditional) return undefined;
  if (port.implicit) {
    if (!Number.isInteger(port.start) || !Number.isInteger(port.end) || port.start < 0 || port.end <= port.start || port.end > text.length) return undefined;
    // A macro or directive after the name can change the connection syntax;
    // only whitespace/comments followed by the actual delimiter are implicit.
    let cursor = port.end;
    while (cursor < text.length) {
      if (/\s/.test(text[cursor])) { cursor++; continue; }
      if (text.startsWith('//', cursor)) {
        const end = text.indexOf('\n', cursor + 2);
        if (end < 0) return undefined;
        cursor = end + 1; continue;
      }
      if (text.startsWith('/*', cursor)) {
        const end = text.indexOf('*/', cursor + 2);
        if (end < 0) return undefined;
        cursor = end + 2; continue;
      }
      return [',', ')'].includes(text[cursor]) ? { ...port } : undefined;
    }
    return undefined;
  }
  const start = port.expressionStart, end = port.expressionEnd;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > text.length) return undefined;
  if (text[start - 1] !== '(' || text[end] !== ')') return undefined;
  const { tokens, hasDirectives } = tokenize(text.slice(start, end));
  if (!tokens.length || hasDirectives || tokens.some(token => token.kind === 'macro' || token.conditional)) return undefined;
  return { ...port, start: start + tokens[0].start, end: start + tokens.at(-1).end };
}

function parseInstances(mod, scope, start, limit) {
  const { tokens, pairs } = mod.file;
  const type = tokens[start];
  let i = start + 1;
  let parameters = [];
  if (tokens[i]?.value === '#') {
    if (tokens[i + 1]?.value !== '(' || !pairs.has(i + 1)) return undefined;
    const end = pairs.get(i + 1);
    parameters = namedConnections(mod, i + 2, end, 'parameter'); i = end + 1;
  }
  let enclosingBlock = scope;
  while (enclosingBlock && enclosingBlock.kind !== 'block') enclosingBlock = enclosingBlock.parent;
  const instances = [];
  do {
    const name = tokens[i];
    if (!name || name.kind !== 'identifier' || KEYWORDS.has(name.value)) return undefined;
    i++;
    while (tokens[i]?.value === '[' && pairs.has(i)) i = pairs.get(i) + 1;
    if (tokens[i]?.value !== '(' || !pairs.has(i)) return undefined;
    const end = pairs.get(i);
    if (end >= limit) return undefined;
    instances.push({ ...location(mod.path, name, 'instance'), type: type.value, typeStart: type.start, typeEnd: type.end,
      conditionalContext: type.conditionalContext,
      parameterized: tokens[start + 1]?.value === '#',
      enclosingBlockStart: enclosingBlock?.start,
      scopeId: scope.id, conditional: !!type.conditional || scope.generated, ports: namedConnections(mod, i + 1, end, 'port'), parameters,
      bodyStart: type.start, bodyEnd: tokens[end].end });
    i = end + 1;
    if (tokens[i]?.value !== ',') break;
    i++;
  } while (i < limit);
  if (tokens[i]?.value !== ';') return undefined;
  mod.instances.push(...instances); scope.instances.push(...instances);
  return i + 1;
}

function parseFile(path, text) {
  const { tokens, hasDirectives } = tokenize(text);
  const file = { path, text, tokens, hasDirectives, pairs: matchingPairs(tokens), modules: [] };
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].value !== 'module' || tokens[i].escaped) continue;
    let name = i + 1;
    if (['automatic', 'static'].includes(tokens[name]?.value)) name++;
    if (tokens[name]?.kind !== 'identifier') continue;
    const headerEnd = statementEnd(tokens, file.pairs, name + 1, tokens.length);
    let end = headerEnd + 1;
    while (end < tokens.length && (tokens[end].value !== 'endmodule' || tokens[end].escaped)) end++;
    file.modules.push(parseModule(file, i, name, headerEnd, end));
    i = end;
  }
  return file;
}

function symbolsIn(scope, name) {
  for (let current = scope; current; current = current.parent) {
    const matches = current.symbols.filter(s => s.name === name);
    if (matches.length) return matches;
  }
  return [];
}
function instanceIn(scope, name) {
  for (let current = scope; current; current = current.parent) {
    const matches = current.instances.filter(s => s.name === name);
    if (matches.length) return matches;
  }
  return [];
}
function tokenAt(tokens, offset) {
  let low = 0; let high = tokens.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1; const token = tokens[mid];
    if (offset < token.start) high = mid - 1;
    else if (offset >= token.end) low = mid + 1;
    else return mid;
  }
  // VS Code also requests definitions with the caret immediately after a word.
  if (high >= 0 && tokens[high].end === offset && tokens[high].kind === 'identifier') return high;
  return -1;
}

// Find a source item's extent only to reject unelaborated generate branches in
// reverse navigation. No condition is evaluated and normal definition lookup is
// unaffected, including when the optional generate/endgenerate wrapper is absent.
function sourceItemEnd(tokens, pairs, start, limit) {
  const word = tokens[start]?.value;
  if (word === 'if' || word === 'for') {
    if (tokens[start + 1]?.value !== '(' || !pairs.has(start + 1)) return limit;
    let end = sourceItemEnd(tokens, pairs, pairs.get(start + 1) + 1, limit);
    if (word === 'if' && tokens[end]?.value === 'else') end = sourceItemEnd(tokens, pairs, end + 1, limit);
    return end;
  }
  if (word === 'begin' || ['case', 'casex', 'casez'].includes(word)) {
    const opening = word === 'begin' ? new Set(['begin']) : new Set(['case', 'casex', 'casez']);
    const closing = word === 'begin' ? 'end' : 'endcase';
    let depth = 1;
    for (let i = start + 1; i < limit; i++) {
      if (opening.has(tokens[i].value)) depth++;
      if (tokens[i].value === closing) depth--;
      if (depth === 0) {
        return tokens[i + 1]?.value === ':' ? Math.min(i + 3, limit) : i + 1;
      }
    }
    return limit;
  }
  return Math.min(statementEnd(tokens, pairs, start, limit) + 1, limit);
}

function conditionalSourceRanges(mod) {
  if (mod.vhdl) return mod.scopes.filter(s => s.kind === 'generate').map(s => [s.start, s.end]);
  const { tokens, pairs } = mod.file;
  const ranges = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].start < mod.bodyStart || tokens[i].end > mod.bodyEnd) continue;
    if (!['if', 'for', 'case', 'casex', 'casez'].includes(tokens[i].value)) continue;
    const end = sourceItemEnd(tokens, pairs, i, tokens.length);
    ranges.push([tokens[i].start, tokens[Math.max(i, end - 1)]?.end ?? mod.bodyEnd]);
  }
  return ranges;
}

function localConditionalRanges(mod) {
  if (mod.vhdl) return mod.scopes.filter(s => s.kind === 'generate').map(s => [s.start, s.end]);
  const { tokens, pairs } = mod.file;
  const procedural = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].start < mod.bodyStart || tokens[i].end > mod.bodyEnd) continue;
    if (!['always', 'always_comb', 'always_ff', 'always_latch', 'initial', 'final'].includes(tokens[i].value)) continue;
    let start = i + 1;
    while (['@', '#'].includes(tokens[start]?.value)) {
      start++;
      if (tokens[start]?.value === '(' && pairs.has(start)) start = pairs.get(start) + 1;
      else start++;
    }
    while (tokens[start]?.value === 'forever' || ['repeat', 'while', 'foreach'].includes(tokens[start]?.value)) {
      if (tokens[start].value === 'forever') start++;
      else if (tokens[start + 1]?.value === '(' && pairs.has(start + 1)) start = pairs.get(start + 1) + 1;
      else break;
    }
    const end = sourceItemEnd(tokens, pairs, start, tokens.length);
    procedural.push([tokens[i].start, tokens[Math.max(i, end - 1)]?.end ?? mod.bodyEnd]);
  }
  // An if/for/case inside a procedural statement is a runtime use, not an
  // unelaborated generate branch. Preserve those ordinary signal references.
  return conditionalSourceRanges(mod).filter(([start]) => {
    for (let scope = mod.tokenScopes.get(tokenAt(tokens, start)); scope; scope = scope.parent) {
      if (scope.kind === 'function' || scope.kind === 'task') return false;
    }
    return !procedural.some(([from, to]) => start >= from && start < to);
  });
}

function vhdlSymbolsIn(scope, token) {
  const target = vhdlSymbolKey(token);
  for (let current = scope; current; current = current.parent) {
    const matches = current.symbols.filter(s => vhdlSymbolKey(s) === target);
    if (matches.length) return matches;
  }
  return [];
}

function vhdlInstanceIn(scope, token) {
  const target = vhdlSymbolKey(token);
  for (let current = scope; current; current = current.parent) {
    const matches = current.instances.filter(s => vhdlSymbolKey(s) === target);
    if (matches.length) return matches;
  }
  return [];
}

function unitContains(unit, from, to = from) {
  return from >= unit.bodyStart && to <= unit.bodyEnd;
}

function unitOverlaps(unit, from, to) {
  return unit.bodyStart < to && unit.bodyEnd > from;
}

function parseAnyFile(filePath, text) {
  return isVhdlPath(filePath) ? parseVhdlFile(filePath, text) : parseFile(filePath, text);
}

class HdlIndex {
  constructor() {
    this._files = new Map();
    this._modules = [];
    this._byName = new Map();
    this._byLowerName = new Map();
    this._packagesByLower = new Map();
  }
  _publicModule({
    file, scopes, tokenScopes, excluded, portAliases,
    lowerName, entityLowerName, entityName, archName, archSymbol, archKey, isStandaloneArch, isBody,
    _conditionalRanges, _instanceTokens, _uses, _components, _symbolTypes, _recordFields, _entityRefTokens, _localRefTargets,
    _ownInstances, _ownSymbols, _ownWarnings, _linkedArchs, _linkedEntity, _linkedHeader, _combinedBodyEnd,
    ...mod
  }) {
    // Keep the combined module view for callers. Offset lookup uses individual
    // design units so a package or unrelated entity between architectures stays independent.
    return { ...mod, bodyEnd: _combinedBodyEnd ?? mod.bodyEnd };
  }
  update(filePath, text) {
    const parsed = parseAnyFile(filePath, text);
    this._files.set(fileKey(filePath), parsed);
    this._rebuild();
    return parsed.modules.map(mod => this._publicModule(mod));
  }
  updateBatch(entries) {
    for (const [filePath, text] of entries) this._files.set(fileKey(filePath), parseAnyFile(filePath, text));
    this._rebuild();
  }
  remove(filePath) { this._files.delete(fileKey(filePath)); this._rebuild(); }
  clear() { this._files.clear(); this._rebuild(); }
  _rebuild() {
    this._packagesByLower = new Map();
    const vhdlEntitiesByKey = new Map();
    const configurations = new Map();

    for (const file of this._files.values()) {
      if (!file.vhdl) continue;
      for (const cfg of file.configurations) configurations.set(cfg.name, cfg);
      for (const mod of file.modules) {
        mod.instances = [...mod._ownInstances];
        mod.symbols = [...mod._ownSymbols];
        mod.warnings = [...mod._ownWarnings];
        mod._linkedArchs = [];
        if (!vhdlEntitiesByKey.has(mod.lowerName)) vhdlEntitiesByKey.set(mod.lowerName, []);
        vhdlEntitiesByKey.get(mod.lowerName).push(mod);
      }
      for (const arch of file.architectures) {
        arch._linkedEntity = undefined;
        arch.scopes[0].parent = null;
      }
      for (const pkg of file.packages) {
        if (!pkg.isBody) {
          if (!this._packagesByLower.has(pkg.lowerName)) this._packagesByLower.set(pkg.lowerName, []);
          this._packagesByLower.get(pkg.lowerName).push(pkg);
        }
      }
    }

    // Link split-file package bodies to their package headers
    for (const file of this._files.values()) {
      if (!file.vhdl) continue;
      for (const pkg of file.packages) {
        if (!pkg.isBody) continue;
        const sameFileHdr = file.packages.find(p => !p.isBody && p.lowerName === pkg.lowerName);
        const hdr = sameFileHdr || (this._packagesByLower.get(pkg.lowerName) || [])[0];
        pkg._linkedHeader = hdr;
        pkg.scopes[0].parent = hdr ? hdr.scopes[0] : null;
      }
    }

    // Link split-file architectures to their entities (or expose orphan architectures as fallback modules)
    const orphanArchs = [];
    for (const file of this._files.values()) {
      if (!file.vhdl) continue;
      for (const unit of [...file.modules, ...file.architectures]) {
        for (const inst of unit._ownInstances || unit.instances) {
          if (!inst.configuration) continue;
          const cfg = configurations.get(inst.configuration);
          inst.type = cfg?.entity.value ?? inst.configurationName;
          inst.architecture = cfg?.architecture;
        }
      }
      for (const arch of file.architectures) {
        const owners = vhdlEntitiesByKey.get(arch.entityLowerName) || [];
        const owner = owners.find(candidate => candidate.file === file) || (owners.length === 1 ? owners[0] : undefined);
        if (owner) {
          arch._linkedEntity = owner;
          arch.scopes[0].parent = owner.scopes[0];
          owner._linkedArchs.push(arch);
          owner.instances.push(...arch.instances);
          owner.symbols.push(...arch.symbols);
          for (const warning of arch.warnings) {
            if (!owner.warnings.includes(warning)) owner.warnings.push(warning);
          }
        } else {
          orphanArchs.push(arch);
        }
      }
    }

    for (const file of this._files.values()) {
      if (!file.vhdl) continue;
      let owner;
      for (const unit of file.units) {
        if (unit._linkedEntity && owner === unit._linkedEntity) owner._combinedBodyEnd = unit.bodyEnd;
        else {
          owner = unit.kind === 'module' && !unit.isStandaloneArch ? unit : undefined;
          if (owner) owner._combinedBodyEnd = owner.bodyEnd;
        }
      }
    }
    this._modules = [...[...this._files.values()].flatMap(file => file.modules), ...orphanArchs];
    this._byName = new Map();
    this._byLowerName = new Map();
    for (const mod of this._modules) {
      if (!this._byName.has(mod.name)) this._byName.set(mod.name, []);
      this._byName.get(mod.name).push(mod);
      const lower = mod.name.toLowerCase();
      if (!this._byLowerName.has(lower)) this._byLowerName.set(lower, []);
      this._byLowerName.get(lower).push(mod);
    }
    // Only after linking the project can we distinguish p(index) from convert(p)
    // when the index comes from an entity generic or an imported package.
    for (const file of this._files.values()) {
      if (!file.vhdl) continue;
      for (const unit of file.units) {
        const configs = unit.isStandaloneArch ? [...configurations.values()].filter(cfg =>
          cfg.architecture === unit.archKey && vhdlSymbolKey(cfg.entity) === unit.entityLowerName && cfg.bindings.length) : [];
        unit._instanceTokens = new Map();
        for (const inst of unit._ownInstances || unit.instances) {
          for (const start of [inst.start, inst.typeStart, inst.architectureStart]) {
            if (start !== undefined) unit._instanceTokens.set(start, { inst });
          }
          for (const conn of [...inst.ports, ...inst.parameters]) {
            if (conn.formalCandidates) {
              const [outer, inner] = conn.formalCandidates;
              const members = this._matchingModules(inst.type, true).flatMap(m => m.scopes[0].symbols);
              const componentMembers = this._vhdlFindComponents(unit, unit.scopes[inst.scopeId], inst.componentName, inst.typeEscaped)
                .flatMap(component => component.symbols);
              const outerIsFormal = [...members, ...componentMembers].some(s =>
                s.kind === conn.kind && vhdlSymbolKey(s) === vhdlSymbolKey(outer));
              Object.assign(conn, location(unit.path, outerIsFormal ? outer : inner, conn.kind));
            }
            unit._instanceTokens.set(conn.start, { inst, conn });
          }
          inst.variants = [];
          if (!['component', 'implicit'].includes(inst.form)) continue;
          for (const cfg of configs) {
            const scoped = cfg.bindings.filter(b => b.scopePath.length === inst.hierarchyScopes.length &&
              b.scopePath.every((name, i) => name === inst.hierarchyScopes[i].key));
            const binding = matchingBinding(scoped, inst.componentKey, vhdlSymbolKey(inst));
            if (!binding) continue;
            const childCfg = binding.form === 'configuration' ? configurations.get(vhdlSymbolKey(binding.target)) : undefined;
            const rename = (ports, names) => ports.map(p => ({...p, boundName: names?.get(vhdlSymbolKey(p))?.value}));
            inst.variants.push({ type: childCfg?.entity.value ?? binding.target.value,
              architecture: childCfg?.architecture || binding.architecture, configuration: childCfg?.name,
              parentConfiguration: cfg.name, ports: rename(inst.ports, binding.maps.port),
              parameters: rename(inst.parameters, binding.maps.generic) });
          }
        }
      }
    }
  }
  modules() {
    return this._modules.map(mod => this._publicModule(mod));
  }
  // Slang omits unresolved mixed-language instances. Supplement only the
  // immediate source block it reported, excluding any unconfirmed inner branch.
  instancesInVerilogBlock(filePath, moduleStart, blockStart) {
    const mod = this._files.get(fileKey(filePath))?.modules.find(m => m.start === moduleStart);
    if (!mod || mod.vhdl) return [];
    mod._conditionalRanges ??= conditionalSourceRanges(mod);
    return mod.instances.filter(inst => inst.enclosingBlockStart === blockStart && !inst.conditionalContext &&
      !mod._conditionalRanges.some(([start, end]) => start > (blockStart ?? -1) && start <= inst.bodyStart && inst.bodyEnd <= end));
  }
  documentUnits(filePath) {
    const file = this._files.get(fileKey(filePath));
    if (!file) return [];
    if (!file.vhdl) return file.modules;
    return file.units.map(unit => unit.isStandaloneArch ? {
      ...unit.archSymbol, bodyStart: unit.bodyStart, bodyEnd: unit.bodyEnd, detail: 'architecture of ' + unit.entityName
    } : unit);
  }
  _matchingModules(name, fromVhdl = false) {
    if (!name) return [];
    if (fromVhdl) return this._byLowerName.get(name.toLowerCase()) || [];
    const exact = this._byName.get(name) || [];
    const vhdlMatches = (this._byLowerName.get(name.toLowerCase()) || []).filter(mod => mod.vhdl && mod.name !== name);
    return vhdlMatches.length ? [...exact, ...vhdlMatches] : exact;
  }
  hierarchyTarget(filePath, offset, endOffset = offset) {
    const file = this._files.get(fileKey(filePath));
    if (!file) return undefined;
    const units = file.vhdl ? [...file.modules, ...file.architectures] : file.modules;
    if (!units.length) return undefined;
    const from = Math.min(offset, endOffset);
    const to = Math.max(offset, endOffset);
    const unit = units.find(item => unitContains(item, from, from))
      || units.find(item => unitOverlaps(item, from, to))
      || (units.length === 1 && !file.packages?.length ? units[0] : undefined);
    if (!unit) return undefined;
    const owner = unit._linkedEntity || unit;
    const localInstances = file.vhdl ? (unit._ownInstances || unit.instances) : unit.instances;
    const inst = from === to
      ? localInstances.find(item => from >= item.bodyStart && from <= item.bodyEnd)
      : (localInstances.find(item => Math.min(item.start, item.typeStart) < to && Math.max(item.end, item.typeEnd) > from)
        || localInstances.find(item => item.bodyStart < to && item.bodyEnd > from));
    if (inst) {
      return {
        kind: 'instance',
        instancePath: inst.path,
        parentModule: owner.name,
        parentPath: owner.path,
        parentStart: owner.start,
        parentBodyStart: owner.bodyStart,
        instName: inst.name,
        moduleName: inst.type,
        start: inst.start,
        end: inst.end,
        typeStart: inst.typeStart,
        typeEnd: inst.typeEnd,
      };
    }
    return {
      kind: 'module',
      moduleName: owner.name,
      path: owner.path,
      start: owner.start,
      end: owner.end,
      bodyStart: owner.bodyStart,
      ...(unit.archKey ? {architecture: unit.archKey} : {}),
    };
  }
  _moduleLocations(name, fromVhdl = false) {
    return this._matchingModules(name, fromVhdl).map(mod =>
      location(mod.path, { start: mod.start, end: mod.end, value: mod.name }, 'module'));
  }
  _connectionDefinitions(instance, connection, parentUnit = undefined, scope = undefined) {
    const fromVhdl = !!(parentUnit?.vhdl || instance.vhdl);
    const targets = this._matchingModules(instance.type, fromVhdl);
    if (targets.length) {
      return targets.flatMap(mod => {
        const ci = !!(fromVhdl || mod.vhdl);
        return mod.scopes[0].symbols.filter(symbol =>
          symbol.kind === connection.kind &&
          (ci ? symbol.name.toLowerCase() === (connection.boundName || connection.name).toLowerCase() : symbol.name === connection.name));
      });
    }
    if (fromVhdl && parentUnit) {
      const comps = this._vhdlFindComponents(parentUnit, scope || parentUnit.scopes[0], instance.type, !!instance.typeEscaped);
      return comps.flatMap(comp => comp.symbols.filter(symbol =>
        symbol.kind === connection.kind && symbol.name.toLowerCase() === (connection.boundName || connection.name).toLowerCase()));
    }
    return [];
  }
  // A presentation span for an already-confirmed target, never a source of
  // semantic references. Keep the original word ranges intact for navigation.
  instancePreview(filePath, start, end) {
    const file = this._files.get(fileKey(filePath));
    if (!file) return undefined;
    const units = file.vhdl ? [...file.modules, ...file.architectures] : file.modules;
    const matches = units.flatMap(u => file.vhdl ? (u._ownInstances || u.instances) : u.instances)
      .filter(instance => instance.start === start && instance.end === end);
    if (matches.length !== 1) return undefined;
    const instance = matches[0];
    const spanStart = Math.min(instance.typeStart, instance.start);
    const spanEnd = Math.max(instance.typeEnd, instance.end);
    if (!/[\r\n]/.test(file.text.slice(spanStart, spanEnd))) return undefined;
    // Use parsed token/pair boundaries, not a backwards line or regexp search.
    // Keep the instance end so comma-separated instances remain distinct.
    return { path: file.path, start: spanStart, end: spanEnd };
  }
  candidateSummaries(filePath, start, end) {
    const file = this._files.get(fileKey(filePath));
    if (!file || !Number.isInteger(start) || !Number.isInteger(end) || end <= start) return [];
    const vhdlSpacedOps = new Set(['=>', '<=', ':=', '/=', '>=', '<>', '??']);
    // Use original token spelling. Collapse only gaps outside strings and escaped
    // identifiers; removing all whitespace could change an HDL expression.
    const compact = (from, to) => {
      const tokens = file.tokens.filter(token => token.start >= from && token.end <= to);
      let result = '', previous;
      for (const token of tokens) {
        if (previous && token.start > previous.end && (previous.escaped ||
            (file.vhdl && (vhdlSpacedOps.has(previous.value) || vhdlSpacedOps.has(token.value))) ||
            (previous.kind !== 'punctuation' && token.kind !== 'punctuation') ||
            (previous.kind === 'punctuation' && token.kind === 'punctuation' &&
              !/[()[\]{},.]/.test(previous.value + token.value)))) result += ' ';
        result += file.text.slice(token.start, token.end).replace(/\r?\n/g, ' ');
        previous = token;
      }
      return result;
    };
    const result = [];
    const units = file.vhdl ? [...file.modules, ...file.architectures] : file.modules;
    for (const unit of units) {
      const ownerName = (unit._linkedEntity || unit).name;
      const localInstances = file.vhdl ? (unit._ownInstances || unit.instances) : unit.instances;
      for (const instance of localInstances) {
        const type = compact(instance.typeStart, instance.typeEnd);
        const name = compact(instance.start, instance.end);
        const add = (label, target, kind) => result.push({label, path:file.path,
          start:target.start, end:target.end, kind, parentModule:ownerName, instance:instance.name});
        if ((start === instance.start && end === instance.end) ||
            (start === instance.typeStart && (end === instance.typeEnd || end === instance.end)) ||
            (instance.vhdl && start === instance.start && end === instance.typeEnd)) {
          add(instance.vhdl
            ? `${type}${instance.parameterized ? ' generic map ()' : ''} ${name}`
            : `${type}${instance.parameterized ? ' #()' : ''} ${name} (`, instance, 'instance');
          continue;
        }
        for (const connection of [...instance.parameters, ...instance.ports]) {
          const exact = start === connection.start && end === connection.end;
          const expression = start >= connection.expressionStart && end <= connection.expressionEnd;
          const whole = start === connection.connectionStart && end === connection.connectionEnd;
          if (!exact && !expression && !whole) continue;
          const part = connection.implicit ? '.' + compact(connection.start, connection.end)
            : compact(connection.connectionStart, connection.connectionEnd);
          if (!part) continue;
          const label = connection.kind === 'parameter'
            ? (connection.vhdl ? `${type} generic map (${part}) ${name}` : `${type} #(${part}) ${name}`)
            : `${type} ${name} (${part})`;
          add(label, connection, connection.kind);
        }
      }
    }
    if (!result.length) {
      for (const unit of units) {
        const ownerName = (unit._linkedEntity || unit).name;
        const localSymbols = file.vhdl ? (unit._ownSymbols || unit.symbols) : unit.symbols;
        for (const symbol of localSymbols) {
          if (symbol.start === start && symbol.end === end && ['port','parameter','constant','signal'].includes(symbol.kind)) {
            result.push({label:`${ownerName} · ${symbol.direction || symbol.kind} ${compact(start,end)}`,
              path:file.path,start,end,kind:symbol.kind,parentModule:ownerName});
          }
        }
      }
    }
    return result;
  }
  connectionPreview(filePath, start, end) {
    const file = this._files.get(fileKey(filePath));
    if (!file || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > file.text.length) return undefined;
    let result;
    const units = file.vhdl ? [...file.modules, ...file.architectures] : file.modules;
    for (const unit of units) {
      const localInstances = file.vhdl ? (unit._ownInstances || unit.instances) : unit.instances;
      for (const instance of localInstances) for (const port of instance.ports) {
        if (port.implicit || !Number.isInteger(port.connectionStart) || !Number.isInteger(port.connectionEnd)) continue;
        const expression = start >= port.expressionStart && end <= port.expressionEnd;
        const formal = start === port.start && end === port.end;
        if ((!expression && !formal) || /[\r\n]/.test(file.text.slice(port.connectionStart, port.connectionEnd))) continue;
        if (result) return undefined;
        result = { path: file.path, start: port.connectionStart, end: port.connectionEnd };
      }
    }
    return result;
  }
  localSignal(filePath, offset) {
    const file = this._files.get(fileKey(filePath));
    if (!file) return undefined;
    let tokenIndex = tokenAt(file.tokens, offset);
    if (tokenIndex > 0 && file.tokens[tokenIndex].start === offset && file.tokens[tokenIndex].kind === 'punctuation' && file.tokens[tokenIndex - 1].end === offset && file.tokens[tokenIndex - 1].kind === 'identifier') tokenIndex--;
    if (tokenIndex < 0 || file.tokens[tokenIndex].kind !== 'identifier') return undefined;
    if (file.vhdl) return this._vhdlLocalSignal(file, tokenIndex);
    const token = file.tokens[tokenIndex];
    const mod = file.modules.find(item => token.start >= item.bodyStart && token.end <= item.bodyEnd);
    if (!mod) return undefined;
    const explicitPorts = new Set(mod.instances.flatMap(instance => instance.ports.filter(port => !port.implicit).map(port => port.start)));
    if (explicitPorts.has(token.start)) return undefined;
    const localTargets = start => unique(this.definitions(file.path, start).filter(target =>
      ['port', 'signal'].includes(target.kind) && fileKey(target.path) === fileKey(file.path) && target.start >= mod.bodyStart && target.end <= mod.bodyEnd));
    const targets = localTargets(token.start);
    if (targets.length !== 1) return undefined;
    const declaration = targets[0], declarationKey = key(declaration);
    const conditions = localConditionalRanges(mod);
    const uncertain = (candidate, index) => candidate.conditional || mod.tokenScopes.get(index)?.generated || conditions.some(([start, end]) => candidate.start >= start && candidate.end <= end);
    const hasMacro = file.tokens.some(candidate => candidate.start >= mod.bodyStart && candidate.end <= mod.bodyEnd && candidate.kind === 'macro');
    const references = [];
    for (let index = 0; index < file.tokens.length; index++) {
      const candidate = file.tokens[index];
      if (candidate.kind !== 'identifier' || candidate.value !== declaration.name || candidate.start < mod.bodyStart || candidate.end > mod.bodyEnd || candidate.start === declaration.start || explicitPorts.has(candidate.start) || uncertain(candidate, index)) continue;
      const resolved = localTargets(candidate.start);
      if (resolved.length === 1 && key(resolved[0]) === declarationKey) references.push(location(file.path, candidate, 'reference'));
    }
    return { declaration,
      module: { name: mod.name, path: mod.path, start: mod.start, end: mod.end, bodyStart: mod.bodyStart, bodyEnd: mod.bodyEnd },
      references: unique(references), certain: !mod.conditional && !declaration.conditional && !hasMacro && !uncertain(token, tokenIndex) };
  }
  _vhdlLocalSignal(file, tokenIndex) {
    const token = file.tokens[tokenIndex];
    if (file.tokens[tokenIndex - 1]?.value === "'" || file.tokens[tokenIndex - 1]?.value === '.') return undefined;
    const units = [...file.modules, ...file.architectures];
    const unit = units.find(item => unitContains(item, token.start, token.end));
    if (!unit || unit.tokenScopes.get(tokenIndex)?.kind === 'component') return undefined;
    const owner = unit._linkedEntity || unit;
    const memberUnits = owner._linkedArchs?.length ? [owner, ...owner._linkedArchs] : [owner];
    const explicitByFile = new Map();
    for (const u of memberUnits) {
      const fKey = fileKey(u.path);
      if (!explicitByFile.has(fKey)) explicitByFile.set(fKey, new Set());
      const set = explicitByFile.get(fKey);
      for (const inst of (u._ownInstances || u.instances)) {
        for (const conn of [...inst.ports, ...inst.parameters]) {
          if (!conn.implicit) set.add(conn.start);
        }
      }
    }
    if (explicitByFile.get(fileKey(file.path))?.has(token.start)) return undefined;
    const localTargets = (candFilePath, start) => unique(this.definitions(candFilePath, start).filter(target =>
      ['port', 'signal'].includes(target.kind) &&
      memberUnits.some(u => fileKey(u.path) === fileKey(target.path) && unitContains(u, target.start, target.end))));
    const targets = localTargets(file.path, token.start);
    if (targets.length !== 1) return undefined;
    const declaration = targets[0];
    const declarationKey = key(declaration);
    const declSymKey = vhdlSymbolKey(declaration);
    const uncertainIn = (u, idx) => !!u.tokenScopes.get(idx)?.generated;
    const references = [];
    for (const u of memberUnits) {
      const uFile = u.file;
      const uKey = fileKey(uFile.path);
      const explicitSet = explicitByFile.get(uKey);
      for (let index = 0; index < uFile.tokens.length; index++) {
        const candidate = uFile.tokens[index];
        if (candidate.kind !== 'identifier' || vhdlSymbolKey(candidate) !== declSymKey) continue;
        if (!unitContains(u, candidate.start, candidate.end)) continue;
        if (uFile.tokens[index - 1]?.value === "'" || uFile.tokens[index - 1]?.value === '.') continue;
        if (uKey === fileKey(declaration.path) && candidate.start === declaration.start) continue;
        if (explicitSet?.has(candidate.start)) continue;
        const resolved = localTargets(uFile.path, candidate.start);
        if (resolved.length === 1 && key(resolved[0]) === declarationKey) {
          references.push(location(uFile.path, candidate, 'reference'));
        }
      }
    }
    const rangeUnit = memberUnits.find(u => fileKey(u.path) === fileKey(declaration.path) && unitContains(u, declaration.start, declaration.end));
    return {
      declaration,
      module: {
        name: owner.name,
        path: rangeUnit.path,
        start: rangeUnit.start,
        end: rangeUnit.end,
        bodyStart: rangeUnit.bodyStart,
        bodyEnd: rangeUnit.bodyEnd
      },
      references: unique(references),
      certain: !owner.conditional && !declaration.conditional && !uncertainIn(unit, tokenIndex)
    };
  }
  parentConnections(filePath, offset, options = {}) {
    const file = this._files.get(fileKey(filePath));
    if (!file) return undefined;
    let tokenIndex = tokenAt(file.tokens, offset);
    if (tokenIndex > 0 && file.tokens[tokenIndex].start === offset && file.tokens[tokenIndex].kind === 'punctuation' && file.tokens[tokenIndex - 1].end === offset && file.tokens[tokenIndex - 1].kind === 'identifier') tokenIndex--;
    if (tokenIndex < 0 || file.tokens[tokenIndex].kind !== 'identifier') return undefined;
    const token = file.tokens[tokenIndex];
    const mod = file.modules.find(item => unitContains(item, token.start, token.end));
    if (!mod) return undefined;
    let declaration;
    if (token.start === mod.start) declaration = location(mod.path, token, 'module', { conditional: mod.conditional });
    else {
      const ports = mod.scopes[0].symbols.filter(symbol => symbol.kind === 'port' && symbol.direction && !symbol.provisional);
      declaration = ports.find(symbol => symbol.start === token.start);
      if (!declaration) {
        const alias = mod.portAliases.find(symbol => symbol.start === token.start);
        const matches = alias ? ports.filter(symbol => symbol.name === alias.name) : [];
        if (matches.length === 1) declaration = matches[0];
      }
    }
    if (!declaration) return undefined;
    const module = { name: mod.name, path: mod.path, start: mod.start, end: mod.end, bodyStart: mod.bodyStart, bodyEnd: mod.bodyEnd };
    const connections = [];
    // Source indexing cannot select a library definition or evaluate preprocessing.
    // The semantic backend can still use this exact declaration and owner to query
    // its actual elaborated instances when these conservative candidates are empty.
    if (this._matchingModules(mod.name, !!mod.vhdl).length !== 1 || mod.conditional || declaration.conditional) return { declaration, module, connections };
    for (const parent of this._modules) {
      if (parent.conditional) continue;
      let conditionalRanges = [];
      if (!parent.vhdl) {
        const parentTokens = parent.file.tokens.filter(item => item.start >= parent.bodyStart && item.end <= parent.bodyEnd);
        if (parentTokens.some(item => item.kind === 'macro')) continue;
        conditionalRanges = conditionalSourceRanges(parent);
      }
      const ci = !!(parent.vhdl || mod.vhdl);
      const instances = parent.instances.flatMap(inst => [inst, ...(inst.variants || []).map(v => ({ ...inst, ...v }))]);
      for (const instance of instances) {
        const sourceGenerate = instance.vhdl && options.includeVhdlGenerate;
        if ((ci ? instance.type.toLowerCase() !== mod.name.toLowerCase() : instance.type !== mod.name) || (instance.conditional && !sourceGenerate)) continue;
        if (!parent.vhdl && conditionalRanges.some(([start, end]) => instance.start >= start && instance.bodyEnd <= end)) continue;
        const instPath = instance.path || parent.path;
        const instFile = this._files.get(fileKey(instPath)) || parent.file;
        const extras = { parentModule: parent.name, instance: instance.name, type: instance.type };
        if (declaration.kind === 'module') {
          connections.push(location(instPath, { start: instance.start, end: instance.end, value: instance.name }, 'instance', extras));
        } else {
          const ports = instance.ports.filter(port =>
            (ci ? (port.boundName || port.name).toLowerCase() === declaration.name.toLowerCase() : port.name === declaration.name) && (!port.conditional || sourceGenerate));
          if (options.target === 'expression') {
            if (instance.vhdl || ports.length === 1) {
              for (const port of ports) {
                const expression = connectionExpression(instFile.text, { ...port, ...extras, conditional: port.conditional && !sourceGenerate });
                if (expression) connections.push(expression);
              }
            }
          } else if(options.target==='port') {
            if (instance.vhdl || ports.length === 1) connections.push(...ports.map(port => ({ ...port, ...extras })));
          } else connections.push(...ports.map(port => ({ ...port, ...extras })));
        }
      }
    }
    return { declaration, module, connections: unique(connections) };
  }
  definitions(filePath, offset) {
    const file = this._files.get(fileKey(filePath));
    if (!file) return [];
    const tokenIndex = tokenAt(file.tokens, offset);
    if (tokenIndex < 0 || file.tokens[tokenIndex].kind !== 'identifier') return [];
    if (file.vhdl) return this._vhdlDefinitions(file, tokenIndex);
    const token = file.tokens[tokenIndex];
    const mod = file.modules.find(item => token.start >= item.bodyStart && token.end <= item.bodyEnd);
    if (!mod) return [];
    if (token.start === mod.start) return this._moduleLocations(mod.name).filter(loc => fileKey(loc.path) === fileKey(filePath) && loc.start === token.start);
    const scope = mod.tokenScopes.get(tokenIndex) || mod.scopes[0];
    for (const instance of mod.instances) {
      if (token.start === instance.typeStart || token.start === instance.start) return this._moduleLocations(instance.type);
      const connection = [...instance.ports, ...instance.parameters].find(p => p.start === token.start);
      if (connection) {
        const targets = this._connectionDefinitions(instance, connection, mod, scope);
        if (connection.implicit && connection.kind === 'port') targets.push(...symbolsIn(scope, connection.name));
        return unique(targets);
      }
    }
    if (file.tokens[tokenIndex - 1]?.value === '::' || file.tokens[tokenIndex + 1]?.value === '::') return [];
    const chain = [token.value];
    let cursor = tokenIndex;
    while (file.tokens[cursor - 1]?.value === '.') {
      let previous = cursor - 2;
      while (file.tokens[previous]?.value === ']' && file.pairs.has(previous)) previous = file.pairs.get(previous) - 1;
      if (file.tokens[previous]?.kind !== 'identifier') return [];
      chain.unshift(file.tokens[previous].value); cursor = previous;
    }
    if (chain.length > 1) return unique(this._hierarchical(mod, scope, chain));
    const symbols = symbolsIn(scope, token.value);
    if (symbols.length) return unique(symbols);
    const instances = instanceIn(scope, token.value);
    return unique(instances.flatMap(instance => this._moduleLocations(instance.type)));
  }
  _vhdlUsesFor(unit, scope) {
    const uses = [];
    for (let s = scope; s; s = s.parent) {
      if (s._uses?.length) uses.push(...s._uses);
    }
    if (unit?._uses?.length) uses.push(...unit._uses);
    if (unit?._linkedEntity?._uses?.length) uses.push(...unit._linkedEntity._uses);
    if (unit?._linkedHeader?._uses?.length) uses.push(...unit._linkedHeader._uses);
    return uses;
  }
  _vhdlFindComponents(unit, scope, name, escaped = false) {
    const targetKey = escaped ? `\\${name}\\` : name.toLowerCase();
    for (let s = scope; s; s = s.parent) {
      const local = (s._components || []).filter(c => c.lowerName === targetKey);
      if (local.length) return local;
    }
    const uses = this._vhdlUsesFor(unit, scope);
    const results = [];
    for (const u of uses) {
      if (!u.all && u.itemLower !== targetKey) continue;
      for (const pkg of this._packagesByLower.get(u.pkgLower) || []) {
        results.push(...(pkg._components || []).filter(c => c.lowerName === targetKey));
      }
    }
    return results;
  }
  _vhdlPackageLocations(pkgLower) {
    return (this._packagesByLower.get(pkgLower) || []).map(pkg =>
      location(pkg.path, { start: pkg.start, end: pkg.end, value: pkg.name, ...(pkg.escaped ? { escaped: true } : {}) }, 'package'));
  }
  _vhdlResolveUnqualified(unit, scope, token, kinds = undefined) {
    const targetKey = vhdlSymbolKey(token);
    const matchesKind = sym => !kinds || kinds.includes(sym.kind);
    const local = vhdlSymbolsIn(scope, token).filter(matchesKind);
    if (local.length) return local;
    const uses = this._vhdlUsesFor(unit, scope);
    const explicit = [];
    for (const u of uses) {
      if (u.all || u.itemLower !== targetKey) continue;
      for (const pkg of this._packagesByLower.get(u.pkgLower) || []) {
        explicit.push(...pkg.scopes[0].symbols.filter(sym => vhdlSymbolKey(sym) === targetKey && matchesKind(sym)));
      }
    }
    if (explicit.length) return explicit;
    const wildcard = [];
    for (const u of uses) {
      if (!u.all) continue;
      for (const pkg of this._packagesByLower.get(u.pkgLower) || []) {
        wildcard.push(...pkg.scopes[0].symbols.filter(sym => vhdlSymbolKey(sym) === targetKey && matchesKind(sym)));
      }
    }
    return wildcard;
  }
  _vhdlRecordFields(symbol) {
    const seen = new Set();
    while (symbol && !seen.has(symbol)) {
      seen.add(symbol);
      const owner = this._files.get(fileKey(symbol.path))?.units?.find(u => unitContains(u, symbol.start, symbol.end));
      const fields = owner?._recordFields.get(symbol.start);
      if (fields) return fields;
      const mark = owner?._symbolTypes.get(symbol.start);
      if (!mark) return;
      const types = mark.pkgKey
        ? (this._packagesByLower.get(mark.pkgKey) || []).flatMap(pkg => pkg.scopes[0].symbols.filter(s =>
            ['type', 'subtype'].includes(s.kind) && vhdlSymbolKey(s) === vhdlSymbolKey(mark.token)))
        : this._vhdlResolveUnqualified(owner, owner.scopes[symbol.scopeId], mark.token, ['type', 'subtype']);
      const matches = unique(types);
      symbol = matches.length === 1 ? matches[0] : undefined;
    }
  }
  _vhdlDefinitions(file, tokenIndex) {
    const token = file.tokens[tokenIndex];
    // Context `use lib.pkg.item;` clauses (both top-level and inside declarative regions)
    for (const u of file.uses || []) {
      if (u.pkgToken && token.start === u.pkgToken.start) {
        return unique(this._vhdlPackageLocations(u.pkgLower));
      }
      if (u.itemToken && token.start === u.itemToken.start) {
        if (u.all) return [];
        const targets = [];
        for (const pkg of this._packagesByLower.get(u.pkgLower) || []) {
          targets.push(...pkg.scopes[0].symbols.filter(sym => vhdlSymbolKey(sym) === u.itemLower));
        }
        return unique(targets);
      }
    }

    const unit = file.units.find(item => unitContains(item, token.start, token.end));
    if (!unit) return [];

    // Direct self/closing/header reference tokens
    if (unit.kind === 'package') {
      if (token.start === unit.start || unit._entityRefTokens?.has(token.start)) {
        const locs = this._vhdlPackageLocations(unit.lowerName);
        return locs.length ? unique(locs) : [location(unit.path, { start: unit.start, end: unit.end, value: unit.name }, 'package')];
      }
    } else if (!unit.isStandaloneArch && token.start === unit.start) {
      return this._moduleLocations(unit.name, true).filter(loc => fileKey(loc.path) === fileKey(file.path) && loc.start === token.start);
    } else if (unit._entityRefTokens?.has(token.start)) {
      const entName = unit.entityName || unit.name;
      return unique(this._moduleLocations(entName, true));
    }

    if (unit._localRefTargets?.has(token.start)) {
      return [unit._localRefTargets.get(token.start)];
    }

    const scope = unit.tokenScopes.get(tokenIndex) || unit.scopes[0];

    // VHDL attribute suffix `sig'event` -> only resolve user-declared attributes, never ordinary signals
    if (file.tokens[tokenIndex - 1]?.value === "'") {
      return unique(this._vhdlResolveUnqualified(unit, scope, token, ['attribute']));
    }

    // Instantiation labels, entity/component targets, and formal port/generic maps
    const hit = unit._instanceTokens.get(token.start);
    if (hit) {
      const { inst, conn } = hit;
      if (conn) {
        const variants = (inst.variants || []).flatMap(variant => {
          const connections = conn.kind === 'parameter' ? variant.parameters : variant.ports;
          const formal = connections.find(p => p.start === conn.start);
          return this._connectionDefinitions({ ...inst, ...variant }, formal, unit, scope);
        });
        if (variants.length && !this._matchingModules(inst.type, true).length) return unique(variants);
        return unique([...variants, ...this._connectionDefinitions(inst, conn, unit, scope)]);
      }
      if (token.start === inst.architectureStart) {
        return this._matchingModules(inst.type, true)
          .flatMap(mod => mod._linkedArchs || []).filter(a => a.archKey === inst.architecture).map(a => a.archSymbol);
      }
      const modTargets = [inst, ...(inst.variants || [])].flatMap(i => this._moduleLocations(i.type, true));
      if (modTargets.length) return unique(modTargets);
      const comps = this._vhdlFindComponents(unit, scope, inst.componentName, inst.typeEscaped);
      return unique(comps.map(c => c.symbol).filter(Boolean));
    }

    // Selected / dotted name chains: `pkg.item`, `work.pkg.item`, `rec.field`, `arr(i).field`, `u_inst.sig`
    const chainTokens = [token];
    let cursor = tokenIndex;
    while (file.tokens[cursor - 1]?.value === '.') {
      let previous = cursor - 2;
      while ((file.tokens[previous]?.value === ')' || file.tokens[previous]?.value === ']') && file.pairs.has(previous)) {
        previous = file.pairs.get(previous) - 1;
      }
      if (file.tokens[previous]?.kind !== 'identifier') return [];
      chainTokens.unshift(file.tokens[previous]);
      cursor = previous;
    }

    if (chainTokens.length === 1 && file.tokens[tokenIndex + 1]?.value === '.') {
      // Clicked package prefix in `pkg.item` (or `work.pkg.item` handled below when chainTokens.length === 2)
      const local = vhdlSymbolsIn(scope, token);
      if (local.length) return local;
      const pkgLocs = this._vhdlPackageLocations(vhdlSymbolKey(token));
      if (pkgLocs.length) return unique(pkgLocs);
    }

    if (chainTokens.length > 1) {
      const baseSyms = this._vhdlResolveUnqualified(unit, scope, chainTokens[0]);
      if (baseSyms.length) {
        let fields = baseSyms;
        for (const field of chainTokens.slice(1)) {
          fields = fields.flatMap(s => (this._vhdlRecordFields(s) || []).filter(f => vhdlSymbolKey(f) === vhdlSymbolKey(field)));
        }
        return unique(fields);
      }
      // 1. Check `work.pkg` (when user clicks `pkg` in `work.pkg.item` or `entity work.sub`)
      if (chainTokens.length === 2 && file.tokens[tokenIndex + 1]?.value === '.') {
        const pkgLocs = this._vhdlPackageLocations(vhdlSymbolKey(token));
        if (pkgLocs.length) return unique(pkgLocs);
      }
      // 2. Check `pkg.item` or `lib.pkg.item`
      const pkgCandidate = chainTokens.length === 2 ? chainTokens[0] : (chainTokens.length === 3 ? chainTokens[1] : undefined);
      if (pkgCandidate) {
        const pkgs = this._packagesByLower.get(vhdlSymbolKey(pkgCandidate)) || [];
        if (pkgs.length) {
          const itemTok = chainTokens.at(-1);
          if (!itemTok.escaped && itemTok.lower === 'all') return [];
          const itemKey = vhdlSymbolKey(itemTok);
          const pkgItems = pkgs.flatMap(pkg => pkg.scopes[0].symbols.filter(sym => vhdlSymbolKey(sym) === itemKey));
          if (pkgItems.length) return unique(pkgItems);
          const pkgComps = pkgs.flatMap(pkg => (pkg._components || []).filter(c => c.lowerName === itemKey).map(c => c.symbol).filter(Boolean));
          if (pkgComps.length) return unique(pkgComps);
        }
      }
      // 4. Hierarchical instance path `u_inst.sig`
      const ownerMod = unit._linkedEntity || unit;
      return unique(this._hierarchical(ownerMod, scope, chainTokens.map(t => t.value), true));
    }

    const self = scope.symbols.find(s => s.path === file.path && s.start === token.start);
    if (self) return [self];
    const symbols = this._vhdlResolveUnqualified(unit, scope, token);
    if (symbols.length) return unique(symbols);
    const instances = vhdlInstanceIn(scope, token);
    if (instances.length) {
      return unique(instances.flatMap(inst => {
        const mods = this._moduleLocations(inst.type, true);
        if (mods.length) return mods;
        return this._vhdlFindComponents(unit, scope, inst.type, !!inst.typeEscaped).map(c => c.symbol).filter(Boolean);
      }));
    }
    return [];
  }
  _hierarchical(mod, scope, chain, fromVhdl = false) {
    const sameName = (a, b, ci) => ci ? String(a || '').toLowerCase() === String(b || '').toLowerCase() : a === b;
    let contexts = [{ mod, scope }];
    for (let i = 0; i < chain.length; i++) {
      const name = chain[i];
      const final = i === chain.length - 1;
      const next = []; const locations = [];
      for (const context of contexts) {
        const ci = !!(fromVhdl || context.mod.vhdl);
        if (i === 0 && sameName(name, context.mod.name, ci)) { next.push({ mod: context.mod, scope: context.mod.scopes[0] }); continue; }
        const archScopes = context.scope === context.mod.scopes[0] && context.mod.vhdl
          ? [
              ...context.scope.children.filter(c => c.kind === 'architecture'),
              ...(context.mod._linkedArchs || []).flatMap(a => a.scopes[0].children.filter(c => c.kind === 'architecture'))
            ]
          : [];
        const searchScopes = [context.scope, ...archScopes];
        const instances = i === 0
          ? (ci ? vhdlInstanceIn(context.scope, { value: name, lower: name.toLowerCase() }) : instanceIn(context.scope, name))
          : searchScopes.flatMap(s => s.instances.filter(instance => sameName(instance.name, name, ci)));
        for (const instance of instances) {
          if (final) locations.push(...this._moduleLocations(instance.type, ci));
          else for (const child of this._matchingModules(instance.type, ci)) next.push({ mod: child, scope: child.scopes[0] });
        }
        let scopes = searchScopes.flatMap(s => s.children.filter(child => child.kind !== 'architecture' && sameName(child.name, name, ci)));
        // An explicit generate region has no HDL path component.
        scopes = scopes.concat(searchScopes.flatMap(s => s.children.filter(child => child.kind === 'generate')).flatMap(child => child.children.filter(nested => sameName(nested.name, name, ci))));
        if (i === 0) {
          for (let parent = context.scope.parent; parent && !scopes.length; parent = parent.parent) {
            scopes = parent.children.filter(child => child.kind !== 'architecture' && sameName(child.name, name, ci));
          }
        }
        for (const child of scopes) next.push({ mod: context.mod, scope: child });
        if (final) locations.push(...searchScopes.flatMap(s => s.symbols.filter(symbol => sameName(symbol.name, name, ci))));
      }
      if (final) return locations;
      contexts = next;
      if (!contexts.length) return [];
    }
    return [];
  }
  references(filePath, offset, includeDeclaration = false) {
    const targets = this.definitions(filePath, offset);
    if (!targets.length) return [];
    const targetKeys = new Set(targets.map(key));
    const results = [];
    for (const file of this._files.values()) {
      for (const token of file.tokens) {
        if (token.kind !== 'identifier') continue;
        const loc = location(file.path, token, 'reference');
        if (!includeDeclaration && targetKeys.has(key(loc))) continue;
        if (this.definitions(file.path, token.start).some(target => targetKeys.has(key(target)))) results.push(loc);
      }
    }
    return unique(results);
  }
}

module.exports = { HdlIndex, connectionExpression };
