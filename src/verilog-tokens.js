'use strict';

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
    if (tokens[i].kind !== 'punctuation') continue;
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
    if (tokens[i].kind !== 'punctuation') continue;
    if (['(', '[', '{'].includes(tokens[i].value) && pairs.has(i)) { i = pairs.get(i); continue; }
    if (tokens[i].value === separator) { parts.push([from, i]); from = i + 1; }
  }
  parts.push([from, end]);
  return parts;
}

function statementEnd(tokens, pairs, start, limit) {
  for (let i = start; i < limit; i++) {
    if (tokens[i].kind !== 'punctuation') continue;
    if (['(', '[', '{'].includes(tokens[i].value) && pairs.has(i)) { i = pairs.get(i); continue; }
    if (tokens[i].value === ';') return i;
  }
  return limit;
}

module.exports = { tokenize, matchingPairs, split, statementEnd };
