'use strict';

const GENERATE_WARNING = 'Generate blocks are source hierarchy; loop iterations and branch conditions are not elaborated.';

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

const DECL_START_WORDS = new Set([
  'signal', 'constant', 'type', 'subtype', 'alias', 'component', 'attribute',
  'use', 'library', 'function', 'procedure', 'impure', 'pure', 'shared',
  'variable', 'file', 'disconnect', 'group', 'for'
]);

const CONCURRENT_CONTROL_WORDS = new Set([
  'process', 'postponed', 'for', 'if', 'case', 'block', 'assert', 'with', 'null'
]);

const DIRECTION_MAP = {
  in: 'input',
  out: 'output',
  buffer: 'output',
  inout: 'inout',
  linkage: 'inout'
};

const MULTI_CHAR_OPS = [
  '?/=', '?<=', '?>=',
  '<=', '=>', ':=', '/=', '>=', '<>', '**', '??', '?=', '?<', '?>', '<<', '>>'
];

function symbolKey(tokenOrSymbol) {
  if (!tokenOrSymbol) return '';
  if (tokenOrSymbol.escaped) return `\\${tokenOrSymbol.value ?? tokenOrSymbol.name}\\`;
  const raw = tokenOrSymbol.lower ?? (tokenOrSymbol.value ?? tokenOrSymbol.name ?? '').toLowerCase();
  return raw;
}

function isIdentToken(token, allow2008Keywords = true) {
  if (!token || token.kind !== 'identifier') return false;
  if (token.escaped) return true;
  return allow2008Keywords ? !VHDL_CORE_RESERVED.has(token.lower) : !VHDL_KEYWORDS.has(token.lower);
}

function location(filePath, token, kind, extra = {}) {
  return {
    path: filePath,
    start: token.start,
    end: token.end,
    name: token.value,
    kind,
    ...(token.escaped ? { escaped: true } : {}),
    ...extra
  };
}

function tokenizeVhdl(text) {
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
    // String literal "..." with "" escaped quotes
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
      tokens.push({ value: text.slice(start, i), lower: '', start, end: i, kind: 'literal', conditionalContext: '', conditional: false });
      continue;
    }
    // Extended identifier \...\ (case-sensitive in VHDL)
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
      tokens.push({ value: inner, lower: inner, start, end: i, kind: 'identifier', escaped: true, conditionalContext: '', conditional: false });
      continue;
    }
    // Character literal '0', '1', 'Z', 'X', 'L', 'H', '-', etc. vs attribute tick sig'event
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
        tokens.push({ value: text.slice(start, i), lower: '', start, end: i, kind: 'literal', conditionalContext: '', conditional: false });
        continue;
      }
      i++;
      tokens.push({ value: "'", lower: "'", start, end: i, kind: 'punctuation', conditionalContext: '', conditional: false });
      continue;
    }
    // Identifier or unsized bit-string literal (B"...", X"...", O"...", D"...", UB"...", SX"...", etc.)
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
        tokens.push({ value: text.slice(start, i), lower: '', start, end: i, kind: 'literal', conditionalContext: '', conditional: false });
        continue;
      }
      tokens.push({ value: word, lower: word.toLowerCase(), start, end: i, kind: 'identifier', conditionalContext: '', conditional: false });
      continue;
    }
    // Numeric literal, based literal (16#FF#), or VHDL-2008 sized bit-string literal (16X"FF", 8UB"0000_1111")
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
        tokens.push({ value: text.slice(start, i), lower: '', start, end: i, kind: 'literal', conditionalContext: '', conditional: false });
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
      if (/[eE]/.test(text[i] || '') && /[0-9+-]/.test(text[i + 1] || '')) {
        const nextIdx = /[+-]/.test(text[i + 1]) ? i + 2 : i + 1;
        if (/[0-9]/.test(text[nextIdx] || '')) {
          i = nextIdx + 1;
          while (i < text.length && /[0-9_]/.test(text[i])) i++;
        }
      }
      tokens.push({ value: text.slice(start, i), lower: '', start, end: i, kind: 'literal', conditionalContext: '', conditional: false });
      continue;
    }
    let matchedOp;
    for (const op of MULTI_CHAR_OPS) {
      if (text.startsWith(op, i)) { matchedOp = op; break; }
    }
    if (matchedOp) {
      i += matchedOp.length;
      tokens.push({ value: matchedOp, lower: matchedOp, start, end: i, kind: 'punctuation', conditionalContext: '', conditional: false });
      continue;
    }
    i++;
    tokens.push({ value: ch, lower: ch, start, end: i, kind: 'punctuation', conditionalContext: '', conditional: false });
  }
  return { tokens, hasDirectives: false };
}

function matchingPairs(tokens) {
  const pairs = new Map();
  const stack = [];
  const expected = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < tokens.length; i++) {
    const value = tokens[i].value;
    if (['(', '[', '{'].includes(value)) stack.push(i);
    else if (expected[value] && stack.length && tokens[stack.at(-1)].value === expected[value]) {
      const start = stack.pop();
      pairs.set(start, i);
      pairs.set(i, start);
    }
  }
  return pairs;
}

function split(tokens, pairs, start, end, separator = ',') {
  const parts = [];
  let from = start;
  for (let i = start; i < end; i++) {
    if (['(', '[', '{'].includes(tokens[i].value) && pairs.has(i)) { i = pairs.get(i); continue; }
    if (tokens[i].value === separator) {
      parts.push([from, i]);
      from = i + 1;
    }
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

function newScope(unit, parent, token, kind, name) {
  const scope = {
    id: unit.scopes.length,
    parent,
    kind,
    name,
    lowerName: name ? name.toLowerCase() : undefined,
    start: token.start,
    end: unit.bodyEnd,
    symbols: [],
    instances: [],
    children: [],
    generated: kind === 'generate' || !!parent?.generated,
    _uses: [],
    _components: [],
    bindings: []
  };
  unit.scopes.push(scope);
  if (parent) parent.children.push(scope);
  return scope;
}

function addSymbol(unit, scope, token, kind, extras = {}) {
  const targetKey = symbolKey(token);
  const symbol = location(unit.path, token, kind, {
    scopeId: scope.id,
    conditional: false,
    ...extras
  });
  const existing = scope.symbols.filter(s => symbolKey(s) === targetKey);
  if (existing.length && !['function', 'procedure'].includes(kind)) {
    const old = existing[0];
    if (kind === 'port' && old.kind !== 'port') {
      old.kind = 'port';
      old.direction = extras.direction;
    }
    return old;
  }
  scope.symbols.push(symbol);
  unit.symbols.push(symbol);
  return symbol;
}

function assignScopeRange(unit, scope, from, to) {
  const limit = Math.min(to, unit.file.tokens.length);
  for (let idx = from; idx < limit; idx++) {
    if (!unit.tokenScopes.has(idx)) unit.tokenScopes.set(idx, scope);
  }
}

function parseUseStatement(tokens, pairs, useIdx, limit) {
  const semi = statementEnd(tokens, pairs, useIdx + 1, limit);
  const uses = [];
  for (const [from, to] of split(tokens, pairs, useIdx + 1, semi, ',')) {
    const parts = [];
    let ok = true;
    for (let k = from; k < to; k += 2) {
      const tok = tokens[k];
      if (!tok || (tok.kind !== 'identifier' && tok.kind !== 'literal')) { ok = false; break; }
      parts.push(tok);
      if (k + 1 < to && tokens[k + 1]?.value !== '.') { ok = false; break; }
    }
    if (!ok || parts.length < 2) continue;
    // use lib.pkg.item or use pkg.item
    const itemTok = parts.at(-1);
    const pkgTok = parts.at(-2);
    const libTok = parts.length >= 3 ? parts[0] : undefined;
    uses.push({
      lib: libTok ? libTok.lower : 'work',
      libToken: libTok,
      pkg: pkgTok.value,
      pkgLower: symbolKey(pkgTok),
      pkgToken: pkgTok,
      item: itemTok.value,
      itemLower: itemTok.escaped ? symbolKey(itemTok) : itemTok.lower,
      itemToken: itemTok,
      all: !itemTok.escaped && itemTok.lower === 'all',
      start: tokens[useIdx].start,
      end: tokens[Math.min(semi, tokens.length - 1)]?.end ?? itemTok.end
    });
  }
  return { uses, nextIndex: Math.min(semi + 1, limit) };
}

function extractTypeMark(tokens, pairs, start, end) {
  let i = start;
  if (tokens[i] && DIRECTION_MAP[tokens[i].lower]) i++;
  if (!isIdentToken(tokens[i])) return;
  let pkgKey;
  while (i + 2 < end && tokens[i + 1].value === '.' && isIdentToken(tokens[i + 2])) {
    pkgKey = symbolKey(tokens[i]);
    i += 2;
  }
  return { token: tokens[i], pkgKey };
}

function parseInterfaceList(unit, scope, openParen, closeParen, defaultKind) {
  const { tokens, pairs } = unit.file;
  assignScopeRange(unit, scope, openParen, closeParen + 1);
  for (const [from, to] of split(tokens, pairs, openParen + 1, closeParen, ';')) {
    if (from >= to) continue;
    let cursor = from;
    const lead = tokens[cursor]?.lower;
    if (!tokens[cursor]?.escaped) {
      if (lead === 'type') {
        if (isIdentToken(tokens[cursor + 1])) addSymbol(unit, scope, tokens[cursor + 1], 'parameter');
        continue;
      }
      if (['function', 'procedure', 'impure', 'pure', 'package'].includes(lead)) {
        continue;
      }
      if (['constant', 'signal', 'variable', 'file'].includes(lead)) cursor++;
    }
    let colonIdx = -1;
    for (let k = cursor; k < to; k++) {
      if (['(', '[', '{'].includes(tokens[k].value) && pairs.has(k)) { k = pairs.get(k); continue; }
      if (tokens[k].value === ':') { colonIdx = k; break; }
    }
    if (colonIdx < 0) continue;
    const idTokens = [];
    for (const [idFrom, idTo] of split(tokens, pairs, cursor, colonIdx, ',')) {
      if (idFrom < idTo && isIdentToken(tokens[idFrom])) idTokens.push(tokens[idFrom]);
    }
    if (!idTokens.length) continue;
    let extras = {};
    if (defaultKind === 'port') {
      const modeWord = !tokens[colonIdx + 1]?.escaped ? tokens[colonIdx + 1]?.lower : undefined;
      extras = { direction: DIRECTION_MAP[modeWord] || 'input' };
    }
    const typeTok = extractTypeMark(tokens, pairs, colonIdx + 1, to);
    for (const idTok of idTokens) {
      const sym = addSymbol(unit, scope, idTok, defaultKind, extras);
      if (typeTok && unit._symbolTypes) unit._symbolTypes.set(sym.start, typeTok);
    }
  }
}

function parseRecordFields(unit, scope, recordIdx, limit) {
  const { tokens, pairs } = unit.file;
  const fields = [];
  let i = recordIdx + 1;
  while (i < limit) {
    if (!tokens[i].escaped && tokens[i].lower === 'end' && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === 'record') {
      const semi = statementEnd(tokens, pairs, i + 2, limit);
      assignScopeRange(unit, scope, recordIdx, Math.min(semi + 1, limit));
      return { fields, nextIndex: Math.min(semi + 1, limit) };
    }
    const semi = statementEnd(tokens, pairs, i, limit);
    let colonIdx = -1;
    for (let k = i; k < semi; k++) {
      if (['(', '[', '{'].includes(tokens[k].value) && pairs.has(k)) { k = pairs.get(k); continue; }
      if (tokens[k].value === ':') { colonIdx = k; break; }
    }
    if (colonIdx > i) {
      const typeTok = extractTypeMark(tokens, pairs, colonIdx + 1, semi);
      for (const [fFrom, fTo] of split(tokens, pairs, i, colonIdx, ',')) {
        if (fFrom < fTo && isIdentToken(tokens[fFrom])) {
          const fSym = location(unit.path, tokens[fFrom], 'field', { scopeId: scope.id, conditional: false });
          fields.push(fSym);
          unit._localRefTargets.set(tokens[fFrom].start, fSym);
          if (typeTok && unit._symbolTypes) unit._symbolTypes.set(fSym.start, typeTok);
        }
      }
    }
    assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
    i = Math.min(semi + 1, limit);
  }
  return { fields, nextIndex: limit };
}

function parseComponentDecl(unit, scope, compIdx, limit) {
  const { tokens, pairs } = unit.file;
  let i = compIdx + 1;
  const nameTok = isIdentToken(tokens[i]) ? tokens[i++] : undefined;
  if (tokens[i] && !tokens[i].escaped && tokens[i].lower === 'is') i++;
  const compSym = nameTok ? addSymbol(unit, scope, nameTok, 'component') : undefined;
  const dummyUnit = {
    path: unit.path,
    file: unit.file,
    bodyEnd: unit.bodyEnd,
    scopes: [],
    symbols: [],
    tokenScopes: unit.tokenScopes,
    _symbolTypes: unit._symbolTypes
  };
  const compScope = newScope(dummyUnit, scope, tokens[compIdx], 'component', nameTok?.value);
  while (i < limit) {
    const tok = tokens[i];
    if (!tok.escaped && tok.lower === 'end' && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === 'component') {
      if (nameTok && isIdentToken(tokens[i + 2]) && symbolKey(tokens[i + 2]) === symbolKey(nameTok) && compSym) {
        unit._localRefTargets.set(tokens[i + 2].start, compSym);
      }
      const semi = statementEnd(tokens, pairs, i + 2, limit);
      assignScopeRange(unit, scope, compIdx, Math.min(semi + 1, limit));
      if (nameTok) {
        const compDesc = {
          name: nameTok.value,
          lowerName: symbolKey(nameTok),
          symbol: compSym,
          symbols: compScope.symbols
        };
        scope._components.push(compDesc);
        unit._components.push(compDesc);
      }
      return Math.min(semi + 1, limit);
    }
    if (!tok.escaped && (tok.lower === 'generic' || tok.lower === 'port') && tokens[i + 1]?.value === '(' && pairs.has(i + 1)) {
      const closeParen = pairs.get(i + 1);
      parseInterfaceList(dummyUnit, compScope, i + 1, closeParen, tok.lower === 'generic' ? 'parameter' : 'port');
      i = closeParen + 1;
      if (tokens[i]?.value === ';') i++;
      continue;
    }
    unit.tokenScopes.set(i, scope);
    i++;
  }
  if (nameTok) {
    const compDesc = { name: nameTok.value, lowerName: symbolKey(nameTok), symbol: compSym, symbols: compScope.symbols };
    scope._components.push(compDesc);
    unit._components.push(compDesc);
  }
  return limit;
}

function scanSequentialStatements(unit, scope, start, limit, isEndCondition) {
  const { tokens, pairs } = unit.file;
  let i = start;
  while (i < limit) {
    if (isEndCondition(i)) return i;
    const tok = tokens[i];
    // Optional statement label `lbl :`
    let kwIdx = i;
    if (isIdentToken(tok) && tokens[i + 1]?.value === ':') {
      unit.tokenScopes.set(i, scope);
      unit.tokenScopes.set(i + 1, scope);
      kwIdx = i + 2;
    }
    const kwTok = tokens[kwIdx];
    if (!kwTok) break;
    const kw = !kwTok.escaped ? kwTok.lower : '';

    // Sequential `for <ident> in <range> loop ... end loop [lbl];`
    if (kw === 'for' && isIdentToken(tokens[kwIdx + 1]) && !tokens[kwIdx + 2]?.escaped && tokens[kwIdx + 2]?.lower === 'in') {
      let loopKw = kwIdx + 3;
      while (loopKw < limit) {
        if (['(', '[', '{'].includes(tokens[loopKw].value) && pairs.has(loopKw)) { loopKw = pairs.get(loopKw) + 1; continue; }
        if (!tokens[loopKw].escaped && tokens[loopKw].lower === 'loop') break;
        if (tokens[loopKw].value === ';') break;
        loopKw++;
      }
      if (loopKw < limit && !tokens[loopKw].escaped && tokens[loopKw].lower === 'loop') {
        const loopScope = newScope(unit, scope, tokens[i], 'block', kwIdx > i ? tok.value : undefined);
        // Range expression uses outer scope; loop var lives in loopScope
        assignScopeRange(unit, scope, kwIdx + 3, loopKw + 1);
        addSymbol(unit, loopScope, tokens[kwIdx + 1], 'signal');
        unit.tokenScopes.set(kwIdx, loopScope);
        unit.tokenScopes.set(kwIdx + 1, loopScope);
        unit.tokenScopes.set(kwIdx + 2, loopScope);
        const endIdx = scanSequentialStatements(unit, loopScope, loopKw + 1, limit, idx =>
          !tokens[idx].escaped && tokens[idx].lower === 'end' && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === 'loop'
        );
        const semi = statementEnd(tokens, pairs, endIdx, limit);
        loopScope.end = tokens[Math.min(semi, tokens.length - 1)]?.end ?? unit.bodyEnd;
        assignScopeRange(unit, loopScope, endIdx, Math.min(semi + 1, limit));
        i = Math.min(semi + 1, limit);
        continue;
      }
    }

    // `while ... loop ... end loop;` or bare `loop ... end loop;`
    if (kw === 'while' || kw === 'loop') {
      let loopKw = kwIdx;
      if (kw === 'while') {
        while (loopKw < limit) {
          if (['(', '[', '{'].includes(tokens[loopKw].value) && pairs.has(loopKw)) { loopKw = pairs.get(loopKw) + 1; continue; }
          if (!tokens[loopKw].escaped && tokens[loopKw].lower === 'loop') break;
          if (tokens[loopKw].value === ';') break;
          loopKw++;
        }
      }
      if (loopKw < limit && !tokens[loopKw].escaped && tokens[loopKw].lower === 'loop') {
        assignScopeRange(unit, scope, i, loopKw + 1);
        const endIdx = scanSequentialStatements(unit, scope, loopKw + 1, limit, idx =>
          !tokens[idx].escaped && tokens[idx].lower === 'end' && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === 'loop'
        );
        const semi = statementEnd(tokens, pairs, endIdx, limit);
        assignScopeRange(unit, scope, endIdx, Math.min(semi + 1, limit));
        i = Math.min(semi + 1, limit);
        continue;
      }
    }

    // `if ... then ... end if;`
    if (kw === 'if') {
      assignScopeRange(unit, scope, i, kwIdx + 1);
      const endIdx = scanSequentialStatements(unit, scope, kwIdx + 1, limit, idx =>
        !tokens[idx].escaped && tokens[idx].lower === 'end' && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === 'if'
      );
      const semi = statementEnd(tokens, pairs, endIdx, limit);
      assignScopeRange(unit, scope, endIdx, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
      continue;
    }

    // `case [?] ... is ... end case [?];`
    if (kw === 'case') {
      assignScopeRange(unit, scope, i, kwIdx + 1);
      const endIdx = scanSequentialStatements(unit, scope, kwIdx + 1, limit, idx =>
        !tokens[idx].escaped && tokens[idx].lower === 'end' && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === 'case'
      );
      const semi = statementEnd(tokens, pairs, endIdx, limit);
      assignScopeRange(unit, scope, endIdx, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
      continue;
    }

    unit.tokenScopes.set(i, scope);
    if (kwIdx > i) i = kwIdx;
    else i++;
  }
  return limit;
}

function parseSubprogram(unit, scope, startIdx, limit) {
  const { tokens, pairs } = unit.file;
  let i = startIdx;
  if (!tokens[i].escaped && (tokens[i].lower === 'pure' || tokens[i].lower === 'impure')) {
    unit.tokenScopes.set(i, scope);
    i++;
  }
  const kind = tokens[i]?.lower === 'procedure' ? 'procedure' : 'function';
  unit.tokenScopes.set(i, scope);
  i++;
  const designator = tokens[i];
  let subSym;
  if (isIdentToken(designator)) {
    subSym = addSymbol(unit, scope, designator, kind);
    unit.tokenScopes.set(i, scope);
    i++;
  } else if (designator?.kind === 'literal') {
    // Operator overloading e.g. function "+"(...)
    unit.tokenScopes.set(i, scope);
    i++;
  }
  // VHDL-2008 optional generic (...) / generic map (...) on subprograms
  while (i < limit && !tokens[i].escaped && ['generic', 'parameter'].includes(tokens[i].lower)) {
    unit.tokenScopes.set(i, scope);
    i++;
    if (!tokens[i]?.escaped && tokens[i]?.lower === 'map') { unit.tokenScopes.set(i, scope); i++; }
    if (tokens[i]?.value === '(' && pairs.has(i)) {
      const close = pairs.get(i);
      assignScopeRange(unit, scope, i, close + 1);
      i = close + 1;
    }
  }
  const subScope = newScope(unit, scope, tokens[startIdx], kind, isIdentToken(designator) ? designator.value : undefined);
  if (tokens[i]?.value === '(' && pairs.has(i)) {
    const closeParen = pairs.get(i);
    // Subprogram formal parameters behave like local ports/variables inside subScope
    parseInterfaceList(unit, subScope, i, closeParen, 'signal');
    i = closeParen + 1;
  }
  // Scan until `is` or `;`
  let isIdx = -1;
  while (i < limit) {
    if (['(', '[', '{'].includes(tokens[i].value) && pairs.has(i)) {
      assignScopeRange(unit, subScope, i, pairs.get(i) + 1);
      i = pairs.get(i) + 1;
      continue;
    }
    if (tokens[i].value === ';') {
      unit.tokenScopes.set(i, scope);
      subScope.end = tokens[i].end;
      return i + 1;
    }
    if (!tokens[i].escaped && tokens[i].lower === 'is') {
      isIdx = i;
      break;
    }
    unit.tokenScopes.set(i, subScope);
    i++;
  }
  if (isIdx < 0) return limit;
  unit.tokenScopes.set(isIdx, subScope);
  // VHDL-2008 subprogram instantiation: `function f is new g ...;`
  if (!tokens[isIdx + 1]?.escaped && tokens[isIdx + 1]?.lower === 'new') {
    const semi = statementEnd(tokens, pairs, isIdx + 2, limit);
    assignScopeRange(unit, scope, isIdx, Math.min(semi + 1, limit));
    subScope.end = tokens[Math.min(semi, tokens.length - 1)]?.end ?? unit.bodyEnd;
    return Math.min(semi + 1, limit);
  }
  const afterDecls = parseDeclarativeRegion(unit, subScope, isIdx + 1, limit, idx =>
    !tokens[idx].escaped && (tokens[idx].lower === 'begin' || tokens[idx].lower === 'end')
  );
  let stmtStart = afterDecls;
  if (stmtStart < limit && !tokens[stmtStart].escaped && tokens[stmtStart].lower === 'begin') {
    unit.tokenScopes.set(stmtStart, subScope);
    stmtStart++;
  }
  const endIdx = scanSequentialStatements(unit, subScope, stmtStart, limit, idx => {
    if (tokens[idx].escaped || tokens[idx].lower !== 'end') return false;
    const next = !tokens[idx + 1]?.escaped ? tokens[idx + 1]?.lower : '';
    if (['if', 'case', 'loop', 'record', 'units', 'protected', 'component', 'process', 'block', 'generate'].includes(next)) return false;
    return true;
  });
  if (endIdx < limit) {
    let k = endIdx + 1;
    if (!tokens[k]?.escaped && (tokens[k]?.lower === 'function' || tokens[k]?.lower === 'procedure')) k++;
    if (subSym && isIdentToken(tokens[k]) && symbolKey(tokens[k]) === symbolKey(designator)) {
      unit._localRefTargets.set(tokens[k].start, subSym);
    }
    const semi = statementEnd(tokens, pairs, endIdx, limit);
    subScope.end = tokens[Math.min(semi, tokens.length - 1)]?.end ?? unit.bodyEnd;
    assignScopeRange(unit, subScope, endIdx, Math.min(semi + 1, limit));
    return Math.min(semi + 1, limit);
  }
  subScope.end = unit.bodyEnd;
  return limit;
}

// A configuration specification binds named instances (or all/others) of a
// component in this declarative region. Keep source spelling and bound target separate.
function parseComponentBinding(tokens, pairs, start, end) {
  let i = start + 1;
  const labels = [];
  while (i < end) {
    labels.push(symbolKey(tokens[i++]));
    if (tokens[i]?.value !== ',') break;
    i++;
  }
  if (tokens[i]?.value !== ':' || !isIdentToken(tokens[i + 1]) ||
      tokens[i + 2]?.lower !== 'use' || !['entity', 'configuration'].includes(tokens[i + 3]?.lower)) return;
  const component = symbolKey(tokens[i + 1]);
  const form = tokens[i + 3].lower;
  i += 4;
  if (!isIdentToken(tokens[i])) return;
  while (tokens[i + 1]?.value === '.' && isIdentToken(tokens[i + 2])) i += 2;
  const target = tokens[i++];
  const architecture = tokens[i]?.value === '(' && isIdentToken(tokens[i + 1]) ? symbolKey(tokens[i + 1]) : undefined;
  if (architecture && pairs.has(i)) i = pairs.get(i) + 1;
  const maps = {};
  while (i < end && ['port', 'generic'].includes(tokens[i].lower) &&
      tokens[i + 1]?.lower === 'map' && tokens[i + 2]?.value === '(' && pairs.has(i + 2)) {
    const close = pairs.get(i + 2);
    const names = new Map();
    for (const [from, to] of split(tokens, pairs, i + 3, close)) {
      if (to === from + 3 && tokens[from + 1].value === '=>' && isIdentToken(tokens[from]) && isIdentToken(tokens[from + 2])) {
        names.set(symbolKey(tokens[from + 2]), tokens[from]);
      }
    }
    maps[tokens[i].lower] = names;
    i = close + 1;
  }
  return { labels, component, form, target, architecture, maps };
}

function matchingBinding(bindings, component, label) {
  const matches = bindings.filter(b => b.component === component);
  return matches.find(b => b.labels.includes(label)) || matches.find(b => b.labels.includes('all') || b.labels.includes('others'));
}

function readConfiguration(tokens, pairs, start, end) {
  const scopes = [], bindings = [];
  let architecture;
  for (let i = start + 5; i < end; i++) {
    if (tokens[i].escaped) continue;
    if (tokens[i].lower === 'end' && tokens[i + 1]?.lower === 'for') {
      scopes.pop();
      i++;
    } else if (tokens[i].lower === 'for') {
      const semi = statementEnd(tokens, pairs, i, end);
      const binding = parseComponentBinding(tokens, pairs, i, semi);
      if (binding && scopes.length && !scopes.includes(null)) {
        bindings.push({ ...binding, scopePath: scopes.slice(1) });
      }
      // A nested component configuration refers to a different architecture.
      // A block with an index constraint selects elaborated iterations only.
      const block = !binding && isIdentToken(tokens[i + 1]) &&
        ![':', ',', '('].includes(tokens[i + 2]?.value) ? symbolKey(tokens[i + 1]) : null;
      if (!scopes.length) architecture = block;
      scopes.push(block);
      if (binding) i = semi;
    }
  }
  return { name: symbolKey(tokens[start + 1]), entity: tokens[start + 3], architecture, bindings };
}

function parseDeclarativeRegion(unit, scope, start, limit, isStop) {
  const { tokens, pairs } = unit.file;
  let i = start;
  while (i < limit) {
    if (isStop(i)) return i;
    const tok = tokens[i];
    const word = !tok.escaped ? tok.lower : '';

    if (word === 'for') {
      const semi = statementEnd(tokens, pairs, i, limit);
      const binding = parseComponentBinding(tokens, pairs, i, semi);
      if (binding) scope.bindings.push(binding);
      assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
      continue;
    }

    if (word === 'use') {
      const { uses, nextIndex } = parseUseStatement(tokens, pairs, i, limit);
      scope._uses.push(...uses);
      unit.file.uses.push(...uses);
      assignScopeRange(unit, scope, i, nextIndex);
      i = nextIndex;
      continue;
    }

    if (word === 'library') {
      const semi = statementEnd(tokens, pairs, i + 1, limit);
      assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
      continue;
    }

    if (word === 'component') {
      i = parseComponentDecl(unit, scope, i, limit);
      continue;
    }

    if (word === 'function' || word === 'procedure' ||
        ((word === 'pure' || word === 'impure') && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === 'function')) {
      i = parseSubprogram(unit, scope, i, limit);
      continue;
    }

    if (word === 'signal' || word === 'variable' || word === 'constant' ||
        (word === 'shared' && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === 'variable')) {
      const declStart = word === 'shared' ? i + 2 : i + 1;
      const symKind = word === 'constant' ? 'constant' : 'signal';
      const semi = statementEnd(tokens, pairs, declStart, limit);
      let colonIdx = -1;
      for (let k = declStart; k < semi; k++) {
        if (['(', '[', '{'].includes(tokens[k].value) && pairs.has(k)) { k = pairs.get(k); continue; }
        if (tokens[k].value === ':') { colonIdx = k; break; }
      }
      if (colonIdx > declStart) {
        const typeTok = extractTypeMark(tokens, pairs, colonIdx + 1, semi);
        for (const [idFrom, idTo] of split(tokens, pairs, declStart, colonIdx, ',')) {
          if (idFrom < idTo && isIdentToken(tokens[idFrom])) {
            const sym = addSymbol(unit, scope, tokens[idFrom], symKind);
            if (typeTok && unit._symbolTypes) unit._symbolTypes.set(sym.start, typeTok);
          }
        }
      }
      assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
      continue;
    }

    if (word === 'type') {
      const nameTok = tokens[i + 1];
      let typeSym;
      if (isIdentToken(nameTok)) typeSym = addSymbol(unit, scope, nameTok, 'type');
      // Incomplete type declaration: `type node_t;`
      if (tokens[i + 2]?.value === ';') {
        assignScopeRange(unit, scope, i, i + 3);
        i += 3;
        continue;
      }
      if (!tokens[i + 2]?.escaped && tokens[i + 2]?.lower === 'is') {
        const defTok = tokens[i + 3];
        // Enumeration type: `type state_t is (IDLE, RUN, DONE, '0');`
        if (defTok?.value === '(' && pairs.has(defTok ? i + 3 : -1)) {
          const closeParen = pairs.get(i + 3);
          for (const [eFrom, eTo] of split(tokens, pairs, i + 4, closeParen, ',')) {
            if (eFrom + 1 === eTo && isIdentToken(tokens[eFrom])) {
              addSymbol(unit, scope, tokens[eFrom], 'constant');
            }
          }
          const semi = statementEnd(tokens, pairs, closeParen + 1, limit);
          assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
          i = Math.min(semi + 1, limit);
          continue;
        }
        // Record type: `type rec_t is record ... end record [rec_t];`
        if (defTok && !defTok.escaped && defTok.lower === 'record') {
          assignScopeRange(unit, scope, i, i + 4);
          const { fields, nextIndex } = parseRecordFields(unit, scope, i + 3, limit);
          if (typeSym && unit._recordFields) unit._recordFields.set(typeSym.start, fields);
          i = nextIndex;
          continue;
        }
        // Protected type: `type prot_t is protected [body] ... end protected [body] [prot_t];`
        if (defTok && !defTok.escaped && defTok.lower === 'protected') {
          let k = i + 4;
          while (k < limit) {
            if (!tokens[k].escaped && tokens[k].lower === 'end' && !tokens[k + 1]?.escaped && tokens[k + 1]?.lower === 'protected') {
              const semi = statementEnd(tokens, pairs, k + 2, limit);
              assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
              k = Math.min(semi + 1, limit);
              break;
            }
            k++;
          }
          i = k;
          continue;
        }
      }
      // Physical type (`... units ... end units;`) or array/range type
      let cursor = i + 2;
      let ofIdx = -1;
      while (cursor < limit) {
        if (['(', '[', '{'].includes(tokens[cursor].value) && pairs.has(cursor)) { cursor = pairs.get(cursor) + 1; continue; }
        if (!tokens[cursor].escaped && tokens[cursor].lower === 'of' && ofIdx < 0) ofIdx = cursor;
        if (!tokens[cursor].escaped && tokens[cursor].lower === 'units') {
          while (cursor < limit && !(!tokens[cursor].escaped && tokens[cursor].lower === 'end' && !tokens[cursor + 1]?.escaped && tokens[cursor + 1]?.lower === 'units')) cursor++;
          const semi = statementEnd(tokens, pairs, cursor, limit);
          cursor = Math.min(semi + 1, limit);
          break;
        }
        if (tokens[cursor].value === ';') {
          if (typeSym && ofIdx > 0 && unit._symbolTypes) {
            const elemTok = extractTypeMark(tokens, pairs, ofIdx + 1, cursor);
            if (elemTok) unit._symbolTypes.set(typeSym.start, elemTok);
          }
          cursor++;
          break;
        }
        cursor++;
      }
      assignScopeRange(unit, scope, i, cursor);
      i = cursor;
      continue;
    }

    if (word === 'subtype') {
      const nameTok = tokens[i + 1];
      const semi = statementEnd(tokens, pairs, i + 1, limit);
      if (isIdentToken(nameTok)) {
        const sym = addSymbol(unit, scope, nameTok, 'subtype');
        if (!tokens[i + 2]?.escaped && tokens[i + 2]?.lower === 'is') {
          const baseTok = extractTypeMark(tokens, pairs, i + 3, semi);
          if (baseTok && unit._symbolTypes) unit._symbolTypes.set(sym.start, baseTok);
        }
      }
      assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
      continue;
    }

    if (word === 'alias') {
      const nameTok = tokens[i + 1];
      const semi = statementEnd(tokens, pairs, i + 1, limit);
      if (isIdentToken(nameTok)) addSymbol(unit, scope, nameTok, 'alias');
      assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
      continue;
    }

    if (word === 'attribute') {
      const nameTok = tokens[i + 1];
      const semi = statementEnd(tokens, pairs, i + 1, limit);
      if (isIdentToken(nameTok) && tokens[i + 2]?.value === ':') {
        addSymbol(unit, scope, nameTok, 'attribute');
      }
      assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
      continue;
    }

    if (word === 'file') {
      const semi = statementEnd(tokens, pairs, i + 1, limit);
      let colonIdx = -1;
      for (let k = i + 1; k < semi; k++) {
        if (['(', '[', '{'].includes(tokens[k].value) && pairs.has(k)) { k = pairs.get(k); continue; }
        if (tokens[k].value === ':') { colonIdx = k; break; }
      }
      if (colonIdx > i + 1) {
        for (const [idFrom, idTo] of split(tokens, pairs, i + 1, colonIdx, ',')) {
          if (idFrom < idTo && isIdentToken(tokens[idFrom])) addSymbol(unit, scope, tokens[idFrom], 'signal');
        }
      }
      assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
      continue;
    }

    // Any other declarative item (e.g. `disconnect`, VHDL-2008 `package p is new ...;`, etc.)
    const semi = statementEnd(tokens, pairs, i, limit);
    if (semi > i) {
      assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
    } else {
      unit.tokenScopes.set(i, scope);
      i++;
    }
  }
  return limit;
}

function isLocalConstantOrParam(scope, token) {
  const target = symbolKey(token);
  for (let s = scope; s; s = s.parent) {
    if (s.symbols.some(sym => ['parameter', 'constant'].includes(sym.kind) && symbolKey(sym) === target)) return true;
  }
  return false;
}

function extractFormalToken(tokens, pairs, scope, from, arrowIdx) {
  if (from >= arrowIdx) return undefined;
  const first = tokens[from];
  if (!isIdentToken(first)) return undefined;
  if (!first.escaped && first.lower === 'others' && from + 1 === arrowIdx) return undefined;
  if (from + 1 === arrowIdx) return first;

  // Check `ident1 ( inner )` when `pairs.get(from + 1) === arrowIdx - 1`
  // Distinguish sliced/indexed formal `data_o(7 downto 0)` / `data_o(0)` from
  // type-converted formal `int_fn(formal_p)` / `std_logic_vector(formal_p(3 downto 0))`!
  let fnIdx = from;
  // Support selected function/type `ieee.numeric_std.unsigned(formal_p)` or `pkg.conv(formal_p)`
  while (tokens[fnIdx + 1]?.value === '.' && isIdentToken(tokens[fnIdx + 2])) fnIdx += 2;
  if (tokens[fnIdx + 1]?.value === '(' && pairs.get(fnIdx + 1) === arrowIdx - 1) {
    const innerStart = fnIdx + 2;
    const innerEnd = arrowIdx - 1;
    if (innerStart < innerEnd) {
      let hasSliceOrOp = false;
      for (let k = innerStart; k < innerEnd; k++) {
        if (['(', '[', '{'].includes(tokens[k].value) && pairs.has(k)) { k = pairs.get(k); continue; }
        const t = tokens[k];
        if ((!t.escaped && (t.lower === 'to' || t.lower === 'downto')) ||
            t.value === ',' || t.value === "'" ||
            ['+', '-', '*', '/', '&'].includes(t.value)) {
          hasSliceOrOp = true;
          break;
        }
      }
      if (!hasSliceOrOp && isIdentToken(tokens[innerStart])) {
        const innerTok = tokens[innerStart];
        const soleOrSliced = innerStart + 1 === innerEnd ||
          (tokens[innerStart + 1]?.value === '(' && pairs.get(innerStart + 1) === innerEnd - 1) ||
          tokens[innerStart + 1]?.value === '.';
        if (soleOrSliced && (fnIdx > from || !isLocalConstantOrParam(scope, innerTok))) {
          return innerTok;
        }
      }
    }
  }
  return first;
}

function parseAssociationList(unit, scope, openParen, closeParen, kind) {
  const { tokens, pairs } = unit.file;
  assignScopeRange(unit, scope, openParen, closeParen + 1);
  const result = [];
  for (const [from, to] of split(tokens, pairs, openParen + 1, closeParen, ',')) {
    if (from >= to) continue;
    let arrowIdx = -1;
    for (let k = from; k < to; k++) {
      if (['(', '[', '{'].includes(tokens[k].value) && pairs.has(k)) { k = pairs.get(k); continue; }
      if (tokens[k].value === '=>') { arrowIdx = k; break; }
    }
    if (arrowIdx < 0) continue; // positional association
    const formalTok = extractFormalToken(tokens, pairs, scope, from, arrowIdx);
    if (!formalTok) continue;
    const hasActual = arrowIdx + 1 < to;
    result.push({
      ...location(unit.path, formalTok, kind),
      vhdl: true,
      ...(formalTok !== tokens[from] ? {
        formalCandidates: [tokens[from], formalTok]
      } : {}),
      conditional: !!scope.generated,
      conditionalContext: '',
      expressionStart: tokens[arrowIdx].end,
      expressionEnd: hasActual ? tokens[to - 1].end : tokens[arrowIdx].end,
      implicit: false,
      ...(hasActual ? { connectionStart: tokens[from].start, connectionEnd: tokens[to - 1].end } : {})
    });
  }
  return result;
}

function hasProcedureInScope(scope, token) {
  const target = symbolKey(token);
  for (let s = scope; s; s = s.parent) {
    if (s.symbols.some(sym => sym.kind === 'procedure' && symbolKey(sym) === target)) return true;
  }
  return false;
}

function tryParseInstantiation(unit, scope, labelIdx, limit) {
  const { tokens, pairs } = unit.file;
  const labelTok = tokens[labelIdx];
  let i = labelIdx + 2; // after `lbl :`
  if (i >= limit) return undefined;

  let form = 'implicit';
  if (!tokens[i].escaped && (tokens[i].lower === 'entity' || tokens[i].lower === 'component' || tokens[i].lower === 'configuration')) {
    form = tokens[i].lower;
    i++;
  }
  if (!isIdentToken(tokens[i])) return undefined;

  // Read [lib.]target (or pkg.comp)
  let targetTok = tokens[i];
  i++;
  while (tokens[i]?.value === '.' && isIdentToken(tokens[i + 1])) {
    targetTok = tokens[i + 1];
    i += 2;
  }

  // Optional architecture identifier on direct entity instantiation: `entity work.foo(rtl)`
  let architecture, architectureStart;
  if (form === 'entity' && tokens[i]?.value === '(' && pairs.has(i)) {
    architecture = symbolKey(tokens[i + 1]);
    architectureStart = tokens[i + 1].start;
    i = pairs.get(i) + 1;
  }

  // Distinguish implicit component instantiation from concurrent signal assignment (`lbl : sig <= ...`)
  // or concurrent procedure call (`lbl : my_proc(a, b);` or `lbl : my_proc;`)!
  if (form === 'implicit') {
    const nextTok = tokens[i];
    if (!nextTok) return undefined;
    const isGenericMap = !nextTok.escaped && nextTok.lower === 'generic' && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === 'map';
    const isPortMap = !nextTok.escaped && nextTok.lower === 'port' && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === 'map';
    if (!isGenericMap && !isPortMap) {
      if (nextTok.value !== ';' || hasProcedureInScope(scope, targetTok)) return undefined;
    }
  }

  let parameters = [];
  let ports = [];
  let parameterized = false;
  let lastEndTok = targetTok;

  while (i < limit) {
    const kw = !tokens[i].escaped ? tokens[i].lower : '';
    if ((kw === 'generic' || kw === 'port') && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === 'map' &&
        tokens[i + 2]?.value === '(' && pairs.has(i + 2)) {
      const closeParen = pairs.get(i + 2);
      assignScopeRange(unit, scope, labelIdx, i + 2);
      if (kw === 'generic') {
        parameterized = true;
        parameters = parseAssociationList(unit, scope, i + 2, closeParen, 'parameter');
      } else {
        ports = parseAssociationList(unit, scope, i + 2, closeParen, 'port');
      }
      lastEndTok = tokens[closeParen];
      i = closeParen + 1;
      continue;
    }
    break;
  }

  const semi = tokens[i]?.value === ';' ? i : statementEnd(tokens, pairs, i, limit);
  const endTok = tokens[Math.min(semi, tokens.length - 1)] || lastEndTok;
  assignScopeRange(unit, scope, labelIdx, Math.min(semi + 1, limit));

  const binding = form === 'implicit' || form === 'component'
    ? matchingBinding(scope.bindings, symbolKey(targetTok), symbolKey(labelTok)) : undefined;
  const boundTarget = binding?.target || targetTok;
  for (const [connections, names] of [[ports, binding?.maps.port], [parameters, binding?.maps.generic]]) {
    if (!names) continue;
    for (const conn of connections) {
      const outer = conn.formalCandidates?.[0];
      if (outer && names.has(symbolKey(outer))) {
        Object.assign(conn, location(unit.path, outer, conn.kind));
        delete conn.formalCandidates;
      }
      const mapped = names.get(symbolKey(conn));
      if (mapped) conn.boundName = mapped.value;
    }
  }

  const hierarchyScopes = [];
  for (let current = scope; current; current = current.parent) {
    if (current.name && ['generate', 'block'].includes(current.kind)) {
      hierarchyScopes.unshift({ name: current.name, key: current.lowerName, start: current.start, kind: current.kind });
    }
  }
  const inst = {
    hierarchyScopes,
    ...location(unit.path, labelTok, 'instance'),
    vhdl: true,
    form,
    type: boundTarget.value,
    typeLower: symbolKey(boundTarget),
    typeEscaped: !!boundTarget.escaped,
    componentKey: symbolKey(targetTok),
    componentName: targetTok.value,
    configurationName: (binding?.form || form) === 'configuration' ? boundTarget.value : undefined,
    configuration: (binding?.form || form) === 'configuration' ? symbolKey(boundTarget) : undefined,
    architecture: binding?.architecture || architecture,
    architectureStart,
    parentArchitecture: unit.archKey,
    typeStart: targetTok.start,
    typeEnd: targetTok.end,
    conditionalContext: '',
    parameterized,
    scopeId: scope.id,
    conditional: !!scope.generated,
    ports,
    parameters,
    bodyStart: labelTok.start,
    bodyEnd: endTok.end
  };
  unit.instances.push(inst);
  scope.instances.push(inst);
  return Math.min(semi + 1, limit);
}

function parseGenerateBody(unit, genScope, bodyStart, limit, isBranchOrEnd) {
  const { tokens } = unit.file;
  let i = bodyStart;
  const first = tokens[i];
  if (first && !first.escaped && (first.lower === 'begin' || DECL_START_WORDS.has(first.lower))) {
    i = parseDeclarativeRegion(unit, genScope, i, limit, idx =>
      (!tokens[idx].escaped && tokens[idx].lower === 'begin') || isBranchOrEnd(idx)
    );
    if (i < limit && !tokens[i].escaped && tokens[i].lower === 'begin') {
      unit.tokenScopes.set(i, genScope);
      i++;
    }
  }
  return parseConcurrentStatements(unit, genScope, i, limit, isBranchOrEnd);
}

function parseConcurrentStatements(unit, scope, start, limit, isStop) {
  const { tokens, pairs } = unit.file;
  let i = start;
  while (i < limit) {
    if (isStop(i)) return i;
    const tok = tokens[i];
    const hasLabel = isIdentToken(tok) && tokens[i + 1]?.value === ':';
    const labelTok = hasLabel ? tok : undefined;
    let kwIdx = hasLabel ? i + 2 : i;
    if (kwIdx >= limit) { unit.tokenScopes.set(i, scope); break; }

    let postponed = false;
    if (!tokens[kwIdx].escaped && tokens[kwIdx].lower === 'postponed') {
      postponed = true;
      kwIdx++;
    }
    const kwTok = tokens[kwIdx];
    const kw = kwTok && !kwTok.escaped ? kwTok.lower : '';

    // 1. `[lbl :] [postponed] process [(...)] [is] <decls> begin <stmts> end [postponed] process [lbl];`
    if (kw === 'process') {
      const procScope = newScope(unit, scope, tok, 'process', labelTok?.value);
      assignScopeRange(unit, scope, i, kwIdx + 1);
      let cursor = kwIdx + 1;
      if (tokens[cursor]?.value === '(' && pairs.has(cursor)) {
        const closeParen = pairs.get(cursor);
        assignScopeRange(unit, scope, cursor, closeParen + 1);
        cursor = closeParen + 1;
      }
      if (tokens[cursor] && !tokens[cursor].escaped && tokens[cursor].lower === 'is') {
        unit.tokenScopes.set(cursor, procScope);
        cursor++;
      }
      cursor = parseDeclarativeRegion(unit, procScope, cursor, limit, idx =>
        !tokens[idx].escaped && (tokens[idx].lower === 'begin' || tokens[idx].lower === 'end')
      );
      if (cursor < limit && !tokens[cursor].escaped && tokens[cursor].lower === 'begin') {
        unit.tokenScopes.set(cursor, procScope);
        cursor++;
      }
      const endIdx = scanSequentialStatements(unit, procScope, cursor, limit, idx => {
        if (tokens[idx].escaped || tokens[idx].lower !== 'end') return false;
        const n1 = !tokens[idx + 1]?.escaped ? tokens[idx + 1]?.lower : '';
        const n2 = !tokens[idx + 2]?.escaped ? tokens[idx + 2]?.lower : '';
        return n1 === 'process' || (n1 === 'postponed' && n2 === 'process');
      });
      const semi = statementEnd(tokens, pairs, endIdx, limit);
      procScope.end = tokens[Math.min(semi, tokens.length - 1)]?.end ?? unit.bodyEnd;
      assignScopeRange(unit, procScope, endIdx, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
      continue;
    }

    // 2. `lbl : for <gen_var> in <range> generate ... end generate [lbl];`
    if (!postponed && kw === 'for') {
      let genKw = kwIdx + 1;
      while (genKw < limit) {
        if (['(', '[', '{'].includes(tokens[genKw].value) && pairs.has(genKw)) { genKw = pairs.get(genKw) + 1; continue; }
        if (!tokens[genKw].escaped && tokens[genKw].lower === 'generate') break;
        if (tokens[genKw].value === ';') break;
        genKw++;
      }
      if (genKw < limit && !tokens[genKw].escaped && tokens[genKw].lower === 'generate') {
        const genScope = newScope(unit, scope, tok, 'generate', labelTok?.value);
        assignScopeRange(unit, scope, i, genKw + 1);
        if (isIdentToken(tokens[kwIdx + 1]) && !tokens[kwIdx + 2]?.escaped && tokens[kwIdx + 2]?.lower === 'in') {
          addSymbol(unit, genScope, tokens[kwIdx + 1], 'parameter');
          unit.tokenScopes.set(kwIdx + 1, genScope);
        }
        const isEndGen = idx => !tokens[idx].escaped && tokens[idx].lower === 'end' &&
          !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === 'generate';
        const endIdx = parseGenerateBody(unit, genScope, genKw + 1, limit, isEndGen);
        const semi = statementEnd(tokens, pairs, endIdx, limit);
        genScope.end = tokens[Math.min(semi, tokens.length - 1)]?.end ?? unit.bodyEnd;
        assignScopeRange(unit, genScope, endIdx, Math.min(semi + 1, limit));
        i = Math.min(semi + 1, limit);
        continue;
      }
    }

    // 3. `lbl : if [<alt_lbl> :] <cond> generate ... [elsif ... generate ...] [else ... generate ...] end generate [lbl];`
    if (!postponed && kw === 'if') {
      let genKw = kwIdx + 1;
      while (genKw < limit) {
        if (['(', '[', '{'].includes(tokens[genKw].value) && pairs.has(genKw)) { genKw = pairs.get(genKw) + 1; continue; }
        if (!tokens[genKw].escaped && tokens[genKw].lower === 'generate') break;
        if (tokens[genKw].value === ';') break;
        genKw++;
      }
      if (genKw < limit && !tokens[genKw].escaped && tokens[genKw].lower === 'generate') {
        const outerGen = newScope(unit, scope, tok, 'generate', labelTok?.value);
        assignScopeRange(unit, scope, i, genKw + 1);
        let cursor = genKw + 1;
        const isEndGen = idx => !tokens[idx].escaped && tokens[idx].lower === 'end' &&
          !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === 'generate';
        const isBranch = idx => !tokens[idx].escaped && (tokens[idx].lower === 'elsif' || tokens[idx].lower === 'else');
        while (cursor < limit && !isEndGen(cursor)) {
          const branchScope = newScope(unit, outerGen, tokens[cursor] || tok, 'generate', undefined);
          cursor = parseGenerateBody(unit, branchScope, cursor, limit, idx => isEndGen(idx) || isBranch(idx));
          branchScope.end = tokens[Math.max(0, cursor - 1)]?.end ?? unit.bodyEnd;
          if (cursor < limit && isBranch(cursor)) {
            let nextGen = cursor + 1;
            while (nextGen < limit && !(!tokens[nextGen].escaped && tokens[nextGen].lower === 'generate') && !isEndGen(nextGen)) {
              if (['(', '[', '{'].includes(tokens[nextGen].value) && pairs.has(nextGen)) { nextGen = pairs.get(nextGen) + 1; continue; }
              nextGen++;
            }
            assignScopeRange(unit, outerGen, cursor, Math.min(nextGen + 1, limit));
            cursor = nextGen < limit && !isEndGen(nextGen) ? nextGen + 1 : nextGen;
          }
        }
        const semi = statementEnd(tokens, pairs, cursor, limit);
        outerGen.end = tokens[Math.min(semi, tokens.length - 1)]?.end ?? unit.bodyEnd;
        assignScopeRange(unit, outerGen, cursor, Math.min(semi + 1, limit));
        i = Math.min(semi + 1, limit);
        continue;
      }
    }

    // 4. VHDL-2008 `lbl : case <expr> generate when <choices> => ... end generate [lbl];`
    if (!postponed && kw === 'case') {
      let genKw = kwIdx + 1;
      while (genKw < limit) {
        if (['(', '[', '{'].includes(tokens[genKw].value) && pairs.has(genKw)) { genKw = pairs.get(genKw) + 1; continue; }
        if (!tokens[genKw].escaped && tokens[genKw].lower === 'generate') break;
        if (tokens[genKw].value === ';') break;
        genKw++;
      }
      if (genKw < limit && !tokens[genKw].escaped && tokens[genKw].lower === 'generate') {
        const outerGen = newScope(unit, scope, tok, 'generate', labelTok?.value);
        assignScopeRange(unit, scope, i, genKw + 1);
        let cursor = genKw + 1;
        const isEndGen = idx => !tokens[idx].escaped && tokens[idx].lower === 'end' &&
          !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === 'generate';
        const isWhen = idx => !tokens[idx].escaped && tokens[idx].lower === 'when';
        while (cursor < limit && !isEndGen(cursor)) {
          if (isWhen(cursor)) {
            let arrow = cursor + 1;
            while (arrow < limit && tokens[arrow].value !== '=>' && !isEndGen(arrow)) {
              if (['(', '[', '{'].includes(tokens[arrow].value) && pairs.has(arrow)) { arrow = pairs.get(arrow) + 1; continue; }
              arrow++;
            }
            assignScopeRange(unit, outerGen, cursor, Math.min(arrow + 1, limit));
            cursor = Math.min(arrow + 1, limit);
          }
          const branchScope = newScope(unit, outerGen, tokens[cursor] || tok, 'generate', undefined);
          cursor = parseGenerateBody(unit, branchScope, cursor, limit, idx => isEndGen(idx) || isWhen(idx));
          branchScope.end = tokens[Math.max(0, cursor - 1)]?.end ?? unit.bodyEnd;
        }
        const semi = statementEnd(tokens, pairs, cursor, limit);
        outerGen.end = tokens[Math.min(semi, tokens.length - 1)]?.end ?? unit.bodyEnd;
        assignScopeRange(unit, outerGen, cursor, Math.min(semi + 1, limit));
        i = Math.min(semi + 1, limit);
        continue;
      }
    }

    // 5. `lbl : block [(guard)] [is] <decls> begin <concurrent_stmts> end block [lbl];`
    if (!postponed && kw === 'block') {
      const blkScope = newScope(unit, scope, tok, 'block', labelTok?.value);
      assignScopeRange(unit, scope, i, kwIdx + 1);
      let cursor = kwIdx + 1;
      if (tokens[cursor]?.value === '(' && pairs.has(cursor)) {
        const closeParen = pairs.get(cursor);
        assignScopeRange(unit, scope, cursor, closeParen + 1);
        cursor = closeParen + 1;
      }
      if (tokens[cursor] && !tokens[cursor].escaped && tokens[cursor].lower === 'is') {
        unit.tokenScopes.set(cursor, blkScope);
        cursor++;
      }
      // Block headers can also have `generic (...)`, `generic map (...)`, `port (...)`, `port map (...)`
      while (cursor < limit && !tokens[cursor].escaped && (tokens[cursor].lower === 'generic' || tokens[cursor].lower === 'port')) {
        const gOrP = tokens[cursor].lower;
        if (!tokens[cursor + 1]?.escaped && tokens[cursor + 1]?.lower === 'map' && tokens[cursor + 2]?.value === '(' && pairs.has(cursor + 2)) {
          const close = pairs.get(cursor + 2);
          assignScopeRange(unit, blkScope, cursor, close + 1);
          cursor = close + 1;
          if (tokens[cursor]?.value === ';') { unit.tokenScopes.set(cursor, blkScope); cursor++; }
          continue;
        }
        if (tokens[cursor + 1]?.value === '(' && pairs.has(cursor + 1)) {
          const close = pairs.get(cursor + 1);
          parseInterfaceList(unit, blkScope, cursor + 1, close, gOrP === 'generic' ? 'parameter' : 'port');
          cursor = close + 1;
          if (tokens[cursor]?.value === ';') { unit.tokenScopes.set(cursor, blkScope); cursor++; }
          continue;
        }
        break;
      }
      cursor = parseDeclarativeRegion(unit, blkScope, cursor, limit, idx =>
        !tokens[idx].escaped && (tokens[idx].lower === 'begin' || tokens[idx].lower === 'end')
      );
      if (cursor < limit && !tokens[cursor].escaped && tokens[cursor].lower === 'begin') {
        unit.tokenScopes.set(cursor, blkScope);
        cursor++;
      }
      const endIdx = parseConcurrentStatements(unit, blkScope, cursor, limit, idx =>
        !tokens[idx].escaped && tokens[idx].lower === 'end' && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === 'block'
      );
      const semi = statementEnd(tokens, pairs, endIdx, limit);
      blkScope.end = tokens[Math.min(semi, tokens.length - 1)]?.end ?? unit.bodyEnd;
      assignScopeRange(unit, blkScope, endIdx, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
      continue;
    }

    // 6. All 3 instantiation forms (requires `hasLabel` and not `postponed` or concurrent control keyword)
    if (hasLabel && !postponed && !CONCURRENT_CONTROL_WORDS.has(kw)) {
      const nextAfterInst = tryParseInstantiation(unit, scope, i, limit);
      if (nextAfterInst !== undefined) {
        i = nextAfterInst;
        continue;
      }
    }

    // 7. Concurrent signal assignment / assertion / procedure call
    const semi = statementEnd(tokens, pairs, i, limit);
    if (semi > i) {
      assignScopeRange(unit, scope, i, Math.min(semi + 1, limit));
      i = Math.min(semi + 1, limit);
    } else {
      unit.tokenScopes.set(i, scope);
      i++;
    }
  }
  return limit;
}

function isUnitEnd(tokens, idx) {
  if (tokens[idx]?.escaped || tokens[idx]?.lower !== 'end') return false;
  const next = !tokens[idx + 1]?.escaped ? tokens[idx + 1]?.lower : '';
  if (['if', 'case', 'loop', 'record', 'units', 'protected', 'component', 'process', 'block', 'generate', 'for'].includes(next)) {
    return false;
  }
  if (next === 'postponed' && !tokens[idx + 2]?.escaped && tokens[idx + 2]?.lower === 'process') return false;
  return true;
}

function createBaseUnit(file, startToken, nameToken, kind) {
  return {
    ...location(file.path, nameToken, kind),
    vhdl: true,
    lowerName: symbolKey(nameToken),
    bodyStart: startToken.start,
    bodyEnd: file.text.length,
    instances: [],
    symbols: [],
    warnings: [],
    conditional: false,
    file,
    scopes: [],
    tokenScopes: new Map(),
    excluded: new Set(),
    portAliases: [],
    _uses: [],
    _components: [],
    _symbolTypes: new Map(),
    _recordFields: new Map(),
    _entityRefTokens: new Set(),
    _localRefTargets: new Map()
  };
}

function finalizeUnitEnd(unit, scope, endIdx, expectedKeyword, expectedNameTok, onEndNameMatch) {
  const { tokens, pairs, text } = unit.file;
  const limit = tokens.length;
  if (endIdx >= limit) {
    unit.bodyEnd = text.length;
    scope.end = text.length;
    return limit;
  }
  let k = endIdx + 1;
  if (expectedKeyword && !tokens[k]?.escaped && tokens[k]?.lower === expectedKeyword) k++;
  if (expectedKeyword === 'package' && !tokens[k]?.escaped && tokens[k]?.lower === 'body') k++;
  if (expectedNameTok && isIdentToken(tokens[k]) && symbolKey(tokens[k]) === symbolKey(expectedNameTok)) {
    onEndNameMatch?.(tokens[k]);
  }
  const semi = statementEnd(tokens, pairs, endIdx, limit);
  const lastTokIdx = semi < limit ? semi : limit - 1;
  const endOffset = tokens[lastTokIdx]?.end ?? text.length;
  unit.bodyEnd = Math.max(unit.bodyEnd === text.length ? 0 : unit.bodyEnd, endOffset);
  scope.end = endOffset;
  assignScopeRange(unit, scope, endIdx, Math.min(semi + 1, limit));
  return Math.min(semi + 1, limit);
}

function parseEntity(file, entityIdx, pendingUses) {
  const { tokens, pairs } = file;
  const limit = tokens.length;
  const nameTok = tokens[entityIdx + 1];
  const mod = createBaseUnit(file, tokens[entityIdx], nameTok, 'module');
  mod._uses.push(...pendingUses);
  const root = newScope(mod, null, tokens[entityIdx], 'module', mod.name);
  root._uses.push(...pendingUses);

  let i = entityIdx + 2;
  if (tokens[i] && !tokens[i].escaped && tokens[i].lower === 'is') i++;
  assignScopeRange(mod, root, entityIdx, i);

  // Parse optional `generic (...)` and `port (...)` headers
  while (i < limit && !tokens[i].escaped && (tokens[i].lower === 'generic' || tokens[i].lower === 'port')) {
    const gOrP = tokens[i].lower;
    if (tokens[i + 1]?.value === '(' && pairs.has(i + 1)) {
      mod.tokenScopes.set(i, root);
      const closeParen = pairs.get(i + 1);
      parseInterfaceList(mod, root, i + 1, closeParen, gOrP === 'generic' ? 'parameter' : 'port');
      i = closeParen + 1;
      if (tokens[i]?.value === ';') { mod.tokenScopes.set(i, root); i++; }
      continue;
    }
    break;
  }

  // Optional entity declarative part before `begin` or `end`
  i = parseDeclarativeRegion(mod, root, i, limit, idx =>
    isUnitEnd(tokens, idx) || (!tokens[idx].escaped && tokens[idx].lower === 'begin')
  );

  // Optional passive entity statement part after `begin`
  if (i < limit && !tokens[i].escaped && tokens[i].lower === 'begin') {
    mod.tokenScopes.set(i, root);
    i = parseConcurrentStatements(mod, root, i + 1, limit, idx => isUnitEnd(tokens, idx));
  }

  mod.bodyEnd = 0;
  const nextIndex = finalizeUnitEnd(mod, root, i, 'entity', nameTok, endNameTok => {
    mod._entityRefTokens.add(endNameTok.start);
  });
  return { mod, nextIndex };
}

function parseArchitectureInto(targetUnit, parentScope, archIdx, archUses) {
  const { tokens, text } = targetUnit.file;
  const limit = tokens.length;
  targetUnit.bodyEnd = text.length;
  const archNameTok = tokens[archIdx + 1];
  const entityNameTok = tokens[archIdx + 3];
  const archSym = addSymbol(targetUnit, parentScope, archNameTok, 'architecture');
  targetUnit.archSymbol = archSym;
  targetUnit._entityRefTokens.add(entityNameTok.start);

  const archScope = newScope(targetUnit, parentScope, tokens[archIdx], 'architecture', archNameTok.value);
  archScope._uses.push(...archUses);

  let i = archIdx + 4;
  if (tokens[i] && !tokens[i].escaped && tokens[i].lower === 'is') i++;
  assignScopeRange(targetUnit, archScope, archIdx, i);

  i = parseDeclarativeRegion(targetUnit, archScope, i, limit, idx =>
    isUnitEnd(tokens, idx) || (!tokens[idx].escaped && tokens[idx].lower === 'begin')
  );

  if (i < limit && !tokens[i].escaped && tokens[i].lower === 'begin') {
    targetUnit.tokenScopes.set(i, archScope);
    i = parseConcurrentStatements(targetUnit, archScope, i + 1, limit, idx => isUnitEnd(tokens, idx));
  }

  targetUnit.bodyEnd = 0;
  const nextIndex = finalizeUnitEnd(targetUnit, archScope, i, 'architecture', archNameTok, endArchTok => {
    targetUnit._localRefTargets.set(endArchTok.start, archSym);
  });
  if (targetUnit.scopes.some(s => s.generated) && !targetUnit.warnings.includes(GENERATE_WARNING)) {
    targetUnit.warnings.push(GENERATE_WARNING);
  }
  return nextIndex;
}

function parsePackageUnit(file, pkgIdx, pendingUses, sameFilePackages) {
  const { tokens, pairs } = file;
  const limit = tokens.length;
  const isBody = !tokens[pkgIdx + 1]?.escaped && tokens[pkgIdx + 1]?.lower === 'body';
  const nameIdx = isBody ? pkgIdx + 2 : pkgIdx + 1;
  const nameTok = tokens[nameIdx];
  if (!isIdentToken(nameTok)) {
    const semi = statementEnd(tokens, pairs, pkgIdx + 1, limit);
    return { pkg: undefined, nextIndex: Math.min(semi + 1, limit) };
  }

  // VHDL-2008 generic package instantiation: `package my_pkg is new gen_pkg generic map (...);`
  let isKwIdx = nameIdx + 1;
  if (!isBody && tokens[isKwIdx] && !tokens[isKwIdx].escaped && tokens[isKwIdx].lower === 'is' &&
      tokens[isKwIdx + 1] && !tokens[isKwIdx + 1].escaped && tokens[isKwIdx + 1].lower === 'new') {
    const semi = statementEnd(tokens, pairs, isKwIdx + 2, limit);
    const pkgAlias = createBaseUnit(file, tokens[pkgIdx], nameTok, 'package');
    pkgAlias.isBody = false;
    pkgAlias.bodyEnd = tokens[Math.min(semi, limit - 1)]?.end ?? file.text.length;
    const root = newScope(pkgAlias, null, tokens[pkgIdx], 'package', pkgAlias.name);
    assignScopeRange(pkgAlias, root, pkgIdx, Math.min(semi + 1, limit));
    return { pkg: pkgAlias, nextIndex: Math.min(semi + 1, limit) };
  }

  const pkg = createBaseUnit(file, tokens[pkgIdx], nameTok, 'package');
  pkg.isBody = isBody;
  pkg._uses.push(...pendingUses);

  const headerPkg = isBody ? sameFilePackages.get(pkg.lowerName) : undefined;
  const root = newScope(pkg, headerPkg ? headerPkg.scopes[0] : null, tokens[pkgIdx], isBody ? 'package_body' : 'package', pkg.name);
  root._uses.push(...pendingUses);

  let i = nameIdx + 1;
  if (tokens[i] && !tokens[i].escaped && tokens[i].lower === 'is') i++;
  assignScopeRange(pkg, root, pkgIdx, i);

  // VHDL-2008 package header may have `generic (...);` and `generic map (...);`
  while (i < limit && !tokens[i].escaped && tokens[i].lower === 'generic') {
    if (!tokens[i + 1]?.escaped && tokens[i + 1]?.lower === 'map' && tokens[i + 2]?.value === '(' && pairs.has(i + 2)) {
      const closeParen = pairs.get(i + 2);
      assignScopeRange(pkg, root, i, closeParen + 1);
      i = closeParen + 1;
      if (tokens[i]?.value === ';') { pkg.tokenScopes.set(i, root); i++; }
      continue;
    }
    if (tokens[i + 1]?.value === '(' && pairs.has(i + 1)) {
      const closeParen = pairs.get(i + 1);
      parseInterfaceList(pkg, root, i + 1, closeParen, 'parameter');
      i = closeParen + 1;
      if (tokens[i]?.value === ';') { pkg.tokenScopes.set(i, root); i++; }
      continue;
    }
    break;
  }

  i = parseDeclarativeRegion(pkg, root, i, limit, idx => isUnitEnd(tokens, idx));
  pkg.bodyEnd = 0;
  const nextIndex = finalizeUnitEnd(pkg, root, i, 'package', nameTok, endNameTok => {
    pkg._entityRefTokens.add(endNameTok.start);
  });
  return { pkg, nextIndex };
}

function skipConfigurationOrContext(tokens, pairs, startIdx) {
  const limit = tokens.length;
  const kw = tokens[startIdx].lower;
  // Context reference `context work.my_ctx;` ends at `;` without `is`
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
      const next = !tokens[i + 1]?.escaped ? tokens[i + 1]?.lower : '';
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

function parseVhdlFile(filePath, text) {
  const { tokens, hasDirectives } = tokenizeVhdl(text);
  const pairs = matchingPairs(tokens);
  const file = {
    path: filePath,
    text,
    tokens,
    hasDirectives,
    pairs,
    vhdl: true,
    modules: [],
    architectures: [],
    configurations: [],
    packages: [],
    uses: []
  };

  const sameFilePackages = new Map();
  let pendingUses = [];
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i];
    const word = !tok.escaped ? tok.lower : '';

    if (word === 'library') {
      i = Math.min(statementEnd(tokens, pairs, i + 1, tokens.length) + 1, tokens.length);
      continue;
    }

    if (word === 'use') {
      const { uses, nextIndex } = parseUseStatement(tokens, pairs, i, tokens.length);
      pendingUses.push(...uses);
      file.uses.push(...uses);
      i = nextIndex;
      continue;
    }

    if (word === 'entity' && isIdentToken(tokens[i + 1])) {
      const { mod, nextIndex } = parseEntity(file, i, pendingUses);
      pendingUses = [];
      file.modules.push(mod);
      i = nextIndex;
      continue;
    }

    if (word === 'architecture' && isIdentToken(tokens[i + 1]) &&
        !tokens[i + 2]?.escaped && tokens[i + 2]?.lower === 'of' && isIdentToken(tokens[i + 3])) {
      const archUses = pendingUses;
      pendingUses = [];
      const entityKey = symbolKey(tokens[i + 3]);
      const archUnit = createBaseUnit(file, tok, tokens[i + 3], 'module');
      archUnit.isStandaloneArch = true;
      archUnit.archName = tokens[i + 1].value;
      archUnit.archKey = symbolKey(tokens[i + 1]);
      archUnit.entityName = tokens[i + 3].value;
      archUnit.entityLowerName = entityKey;
      archUnit._uses.push(...archUses);
      const root = newScope(archUnit, null, tok, 'module', archUnit.entityName);
      archUnit.bodyEnd = 0;
      i = parseArchitectureInto(archUnit, root, i, archUses);
      file.architectures.push(archUnit);
      continue;
    }

    if (word === 'package') {
      const pkgUses = pendingUses;
      pendingUses = [];
      const { pkg, nextIndex } = parsePackageUnit(file, i, pkgUses, sameFilePackages);
      if (pkg) {
        file.packages.push(pkg);
        if (!pkg.isBody) sameFilePackages.set(pkg.lowerName, pkg);
      }
      i = nextIndex;
      continue;
    }

    if (word === 'configuration' && isIdentToken(tokens[i + 1]) && tokens[i + 2]?.lower === 'of' &&
        isIdentToken(tokens[i + 3]) && tokens[i + 4]?.lower === 'is') {
      const end = skipConfigurationOrContext(tokens, pairs, i);
      file.configurations.push(readConfiguration(tokens, pairs, i, end));
      pendingUses = [];
      i = end;
      continue;
    }
    if (word === 'context') {
      pendingUses = [];
      i = skipConfigurationOrContext(tokens, pairs, i);
      continue;
    }

    i++;
  }

  // Snapshot original entity-local instances/symbols so `_rebuild()` can cleanly re-link split architectures idempotently!
  for (const mod of file.modules) {
    mod._ownInstances = [...mod.instances];
    mod._ownSymbols = [...mod.symbols];
    mod._ownWarnings = [...mod.warnings];
  }

  file.units = [...file.modules, ...file.architectures, ...file.packages].sort((a, b) => a.bodyStart - b.bodyStart);
  return file;
}

function vhdlConnectionExpression(text, port) {
  if (typeof text !== 'string' || !port || port.conditional || port.implicit) return undefined;
  const start = port.expressionStart;
  const end = port.expressionEnd;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > text.length) {
    return undefined;
  }
  const { tokens } = tokenizeVhdl(text.slice(start, end));
  if (!tokens.length) return undefined;
  if (tokens.length === 1 && !tokens[0].escaped && tokens[0].lower === 'open') return undefined;
  return {
    ...port,
    start: start + tokens[0].start,
    end: start + tokens.at(-1).end
  };
}

module.exports = {
  tokenizeVhdl,
  parseVhdlFile,
  vhdlConnectionExpression,
  symbolKey,
  matchingBinding
};
