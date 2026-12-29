'use strict';

const BRACKET_OPEN_TO_TYPE = Object.freeze({
  '(': 'paren',
  '[': 'bracket',
  '{': 'brace'
});

const BRACKET_CLOSE_TO_TYPE = Object.freeze({
  ')': 'paren',
  ']': 'bracket',
  '}': 'brace'
});

const VERILOG_DIRECT_OPENERS = Object.freeze({
  module: 'module',
  macromodule: 'module',
  begin: 'begin',
  case: 'case',
  casez: 'case',
  casex: 'case',
  randcase: 'case',
  generate: 'generate',
  package: 'package',
  program: 'program',
  specify: 'specify',
  clocking: 'clocking',
  property: 'property',
  sequence: 'sequence',
  checker: 'checker',
  primitive: 'primitive',
  config: 'config',
  table: 'table',
  covergroup: 'covergroup'
});

const VERILOG_CLOSERS = Object.freeze({
  endmodule: 'module',
  end: 'begin',
  endcase: 'case',
  endgenerate: 'generate',
  endfunction: 'function',
  endtask: 'task',
  endinterface: 'interface',
  endpackage: 'package',
  endclass: 'class',
  join: 'fork',
  join_any: 'fork',
  join_none: 'fork',
  endprogram: 'program',
  endspecify: 'specify',
  endclocking: 'clocking',
  endproperty: 'property',
  endsequence: 'sequence',
  endchecker: 'checker',
  endprimitive: 'primitive',
  endconfig: 'config',
  endtable: 'table',
  endgroup: 'covergroup'
});

const VHDL_COMPOUND_END_TARGETS = Object.freeze({
  if: 'if',
  case: 'case',
  loop: 'loop',
  generate: 'generate',
  process: 'process',
  component: 'component',
  record: 'record',
  function: 'function',
  procedure: 'procedure',
  package: 'package',
  entity: 'entity',
  architecture: 'architecture',
  block: 'block',
  units: 'units',
  protected: 'protected'
});

const VHDL_BARE_END_ALLOWED = new Set([
  'entity',
  'architecture',
  'function',
  'procedure',
  'package',
  'block',
  'protected',
  'process'
]);

const VERILOG_RESERVED_WORDS = new Set((
  'accept_on alias always always_comb always_ff always_latch and assert assign assume automatic ' +
  'before begin bind bins binsof bit break buf bufif0 bufif1 byte case casex casez cell chandle ' +
  'checker class clocking cmos config const constraint context continue cover covergroup coverpoint ' +
  'cross deassign default defparam design disable dist do edge else end endcase endchecker endclass ' +
  'endclocking endconfig endfunction endgenerate endgroup endinterface endmodule endpackage ' +
  'endprimitive endprogram endproperty endspecify endsequence endtable endtask enum event eventually ' +
  'expect export extends extern final first_match for force foreach forever fork forkjoin function ' +
  'generate genvar global highz0 highz1 if iff ifnone ignore_bins illegal_bins implements implies ' +
  'import incdir include initial inout input inside instance int integer interconnect interface ' +
  'intersect join join_any join_none large let liblist library local localparam logic longint ' +
  'macromodule matches medium modport module nand negedge nettype new nexttime nmos nor ' +
  'noshowcancelled not notif0 notif1 null or output package packed parameter pmos posedge primitive ' +
  'priority program property protected pull0 pull1 pulldown pullup pulsestyle_ondetect ' +
  'pulsestyle_onevent pure rand randc randcase randsequence rcmos real realtime ref reg reject_on ' +
  'release repeat restrict return rnmos rpmos rtran rtranif0 rtranif1 s_always s_eventually ' +
  's_nexttime s_until s_until_with scalared sequence shortint shortreal showcancelled signed small ' +
  'soft solve specify specparam static string strong strong0 strong1 struct super supply0 supply1 ' +
  'sync_accept_on sync_reject_on table tagged task this throughout time timeprecision timeunit tran ' +
  'tranif0 tranif1 tri tri0 tri1 triand trior trireg type typedef union unique unique0 unsigned ' +
  'until until_with untyped use uwire var vectored virtual void wait wait_order wand weak weak0 ' +
  'weak1 while wildcard wire with within wor xnor xor'
).split(' '));

const VERILOG_DIRECTIVES = new Set([
  'define', 'undef', 'ifdef', 'ifndef', 'elsif', 'else', 'endif', 'include',
  'timescale', 'default_nettype', 'resetall', 'celldefine', 'endcelldefine',
  'line', 'pragma', 'begin_keywords', 'end_keywords', 'unconnected_drive', 'nounconnected_drive'
]);

const VERILOG_UNIT_TYPES = new Set([
  'module', 'interface', 'package', 'program', 'primitive', 'checker'
]);

const VHDL_UNIT_TYPES = new Set([
  'entity', 'architecture', 'package'
]);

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

const VHDL_RESERVED_WORDS = new Set([
  ...VHDL_KEYWORDS,
  'std_logic', 'std_ulogic', 'std_logic_vector', 'std_ulogic_vector',
  'unsigned', 'signed', 'boolean', 'bit', 'bit_vector',
  'integer', 'natural', 'positive', 'real', 'time', 'string', 'character',
  'rising_edge', 'falling_edge'
]);

function extractRegionDirective(text, commentBodyStart, commentEnd) {
  const slice = text.slice(commentBodyStart, commentEnd);
  const match = /^[ \t]*(#(?:region|endregion))\b/i.exec(slice);
  if (!match) return null;
  const start = commentBodyStart + match.index + match[0].indexOf('#');
  const raw = match[1];
  const end = start + raw.length;
  const lower = raw.toLowerCase();
  return {
    kind: 'region',
    value: raw,
    lower,
    start,
    end
  };
}

function lexVerilogNavTokens(text) {
  const tokens = [];
  let i = 0;
  const len = text.length;
  while (i < len) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      const nl = text.indexOf('\n', i + 2);
      const end = nl < 0 ? len : nl;
      const region = extractRegionDirective(text, i + 2, end);
      if (region) tokens.push(region);
      i = end;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      i = close < 0 ? len : close + 2;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < len) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i++] === '"') break;
      }
      continue;
    }
    if (ch === '`') {
      const start = i;
      i++;
      while (i < len && /[A-Za-z0-9_$]/.test(text[i])) i++;
      const directive = text.slice(start + 1, i);
      if (directive === 'define' || directive === 'include') {
        // Skip macro definition body / include line so unclosed tokens inside macros don't skew module matching
        while (i < len) {
          const nl = text.indexOf('\n', i);
          if (nl < 0) { i = len; break; }
          const lineTail = text.slice(i, nl).replace(/\r$/, '');
          i = nl + 1;
          if (!lineTail.endsWith('\\')) break;
        }
        continue;
      }
      if (directive && !VERILOG_DIRECTIVES.has(directive)) {
        tokens.push({ kind: 'macro', value: `\`${directive}`, lower: directive, start, end: i });
      }
      continue;
    }
    // Escaped Verilog identifier \foo(bar<whitespace>
    if (ch === '\\') {
      const start = i;
      i++;
      while (i < len && !/\s/.test(text[i])) i++;
      tokens.push({ kind: 'identifier', value: text.slice(start + 1, i), lower: '', escaped: true, start, end: i });
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i++;
      while (i < len && /[A-Za-z0-9_$]/.test(text[i])) i++;
      const value = text.slice(start, i);
      tokens.push({ kind: 'identifier', value, lower: value, escaped: false, start, end: i });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "'" && /[sSbBoOdDhH01xXzZ]/.test(text[i + 1] || ''))) {
      i++;
      while (i < len && /[A-Za-z0-9_'?.]/.test(text[i])) i++;
      continue;
    }
    if (
      ch === '(' || ch === ')' ||
      ch === '[' || ch === ']' ||
      ch === '{' || ch === '}' ||
      ch === ';'
    ) {
      tokens.push({ kind: 'punct', value: ch, lower: ch, start: i, end: i + 1 });
    }
    i++;
  }
  return tokens;
}

function lexVhdlNavTokens(text) {
  const tokens = [];
  let i = 0;
  const len = text.length;
  while (i < len) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '-' && text[i + 1] === '-') {
      const nl = text.indexOf('\n', i + 2);
      const end = nl < 0 ? len : nl;
      const region = extractRegionDirective(text, i + 2, end);
      if (region) tokens.push(region);
      i = end;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      i = close < 0 ? len : close + 2;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < len) {
        if (text[i] === '"') {
          if (text[i + 1] === '"') { i += 2; continue; }
          i++;
          break;
        }
        if (text[i] === '\r' || text[i] === '\n') break;
        i++;
      }
      continue;
    }
    // Extended VHDL identifier \...\
    if (ch === '\\') {
      const start = i;
      i++;
      while (i < len && text[i] !== '\r' && text[i] !== '\n') {
        if (text[i] === '\\') {
          if (text[i + 1] === '\\') { i += 2; continue; }
          i++;
          break;
        }
        i++;
      }
      tokens.push({ kind: 'identifier', value: text.slice(start, i), lower: '', escaped: true, start, end: i });
      continue;
    }
    // Character literal '(' / ')' / '0' vs attribute tick sig'event
    if (ch === "'") {
      const prev = tokens.at(-1);
      const touchesPrev = Boolean(prev && /^[ \t\r\n]*$/.test(text.slice(prev.end, i)));
      const isAttrPrefix = touchesPrev && (
        prev.value === ')' ||
        prev.value === ']' ||
        (prev.kind === 'identifier' && (prev.escaped || !VHDL_KEYWORDS.has(prev.lower) || prev.lower === 'all'))
      );
      if (!isAttrPrefix && i + 2 < len && text[i + 2] === "'" && text[i + 1] !== '\r' && text[i + 1] !== '\n') {
        i += 3;
        continue;
      }
      i++;
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      const start = i;
      i++;
      while (i < len && /[A-Za-z0-9_]/.test(text[i])) i++;
      const word = text.slice(start, i);
      // Bit-string literal B"...", X"...", etc.
      if (text[i] === '"' && /^(?:[boxd]|[us][box])$/i.test(word)) {
        i++;
        while (i < len) {
          if (text[i] === '"') {
            if (text[i + 1] === '"') { i += 2; continue; }
            i++;
            break;
          }
          if (text[i] === '\r' || text[i] === '\n') break;
          i++;
        }
        continue;
      }
      tokens.push({ kind: 'identifier', value: word, lower: word.toLowerCase(), escaped: false, start, end: i });
      continue;
    }
    if (ch === ':' && text[i + 1] === '=') {
      i += 2;
      continue;
    }
    if (
      ch === '(' || ch === ')' ||
      ch === '[' || ch === ']' ||
      ch === '{' || ch === '}' ||
      ch === ';' || ch === '.' || ch === ':'
    ) {
      tokens.push({ kind: 'punct', value: ch, lower: ch, start: i, end: i + 1 });
    }
    i++;
  }
  return tokens;
}

function lexGenericNavTokens(text) {
  const tokens = [];
  let i = 0;
  const len = text.length;
  while (i < len) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    if ((ch === '/' && text[i + 1] === '/') || ch === '#') {
      const bodyStart = ch === '#' ? i + 1 : i + 2;
      const nl = text.indexOf('\n', bodyStart);
      const end = nl < 0 ? len : nl;
      const region = extractRegionDirective(text, bodyStart, end);
      if (region) tokens.push(region);
      i = end;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      i = close < 0 ? len : close + 2;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < len) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i++] === '"') break;
      }
      continue;
    }
    if (ch === '(' || ch === ')' || ch === '[' || ch === ']' || ch === '{' || ch === '}') {
      tokens.push({ kind: 'punct', value: ch, lower: ch, start: i, end: i + 1 });
    }
    i++;
  }
  return tokens;
}

function makePair(kind, pairType, openTok, closeTok) {
  return {
    kind,
    pairType,
    open: { text: openTok.value, start: openTok.start, end: openTok.end },
    close: { text: closeTok.value, start: closeTok.start, end: closeTok.end },
    blockStart: openTok.start,
    blockEnd: closeTok.end
  };
}

function popMatchingFromStack(stack, predicate) {
  for (let idx = stack.length - 1; idx >= 0; idx--) {
    if (predicate(stack[idx])) {
      const matched = stack[idx];
      stack.length = idx;
      return matched;
    }
  }
  return null;
}

function scanBracketAndRegionPairs(tokens) {
  const pairs = [];
  const bracketStack = [];
  const regionStack = [];

  for (const tok of tokens) {
    if (tok.kind === 'region') {
      if (tok.lower === '#region') {
        regionStack.push(tok);
      } else if (tok.lower === '#endregion' && regionStack.length) {
        const openTok = regionStack.pop();
        pairs.push(makePair('region', 'region', openTok, tok));
      }
      continue;
    }
    if (tok.kind !== 'punct') continue;
    const openType = BRACKET_OPEN_TO_TYPE[tok.value];
    if (openType) {
      bracketStack.push({ pairType: openType, tok });
      continue;
    }
    const closeType = BRACKET_CLOSE_TO_TYPE[tok.value];
    if (closeType) {
      const matched = popMatchingFromStack(bracketStack, entry => entry.pairType === closeType);
      if (matched) {
        pairs.push(makePair('bracket', closeType, matched.tok, tok));
      }
    }
  }
  return pairs;
}

function isVerilogPrototypeSubprogram(tokens, index, parenDepth) {
  if (parenDepth > 0) return true; // e.g. modport (import function ...)
  // Walk back to start of current statement (`;` or block delimiter)
  for (let k = index - 1; k >= 0; k--) {
    const prev = tokens[k];
    if (prev.kind === 'punct' && (prev.value === ';' || prev.value === ')' || prev.value === '}')) break;
    if (prev.kind === 'identifier' && !prev.escaped) {
      const w = prev.lower;
      if (
        w === 'extern' ||
        w === 'pure' ||
        w === 'import' ||
        w === 'export' ||
        w === 'typedef' ||
        w === 'context'
      ) {
        return true;
      }
      if (VERILOG_CLOSERS[w] || w === 'begin' || w === 'module' || w === 'class' || w === 'interface' || w === 'package') {
        break;
      }
    }
  }
  return false;
}

function scanVerilogPairs(text) {
  const tokens = lexVerilogNavTokens(text);
  const pairs = scanBracketAndRegionPairs(tokens);
  const kwStack = [];
  let parenDepth = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.kind === 'punct') {
      if (tok.value === '(') parenDepth++;
      else if (tok.value === ')' && parenDepth > 0) parenDepth--;
      continue;
    }
    if (tok.kind !== 'identifier' || tok.escaped) continue;
    const word = tok.lower;
    const prevWord = i > 0 && tokens[i - 1].kind === 'identifier' && !tokens[i - 1].escaped
      ? tokens[i - 1].lower
      : '';
    const nextWord = i + 1 < tokens.length && tokens[i + 1].kind === 'identifier' && !tokens[i + 1].escaped
      ? tokens[i + 1].lower
      : '';

    if (VERILOG_DIRECT_OPENERS[word]) {
      kwStack.push({ pairType: VERILOG_DIRECT_OPENERS[word], tok });
      continue;
    }

    if (word === 'fork') {
      // `disable fork;` and `wait fork;` are statements, not `fork ... join*` blocks
      if (prevWord === 'disable' || prevWord === 'wait') continue;
      kwStack.push({ pairType: 'fork', tok });
      continue;
    }

    if (word === 'interface') {
      // `virtual interface my_if vif;` is a handle variable; `interface class C;` closes with `endclass`
      if (prevWord === 'virtual' || prevWord === 'typedef' || nextWord === 'class' || parenDepth > 0) continue;
      kwStack.push({ pairType: 'interface', tok });
      continue;
    }

    if (word === 'class') {
      // `typedef class C;` or `typedef interface class C;` is a forward typedef
      if (prevWord === 'typedef' || (prevWord === 'interface' && i >= 2 && tokens[i - 2].lower === 'typedef')) continue;
      kwStack.push({ pairType: 'class', tok });
      continue;
    }

    if (word === 'function' || word === 'task') {
      if (isVerilogPrototypeSubprogram(tokens, i, parenDepth)) continue;
      kwStack.push({ pairType: word, tok });
      continue;
    }

    const closeTarget = VERILOG_CLOSERS[word];
    if (closeTarget) {
      const matched = popMatchingFromStack(kwStack, entry => entry.pairType === closeTarget);
      if (matched) {
        pairs.push(makePair('keyword', closeTarget, matched.tok, tok));
      }
    }
  }

  return pairs;
}

function scanVhdlHeaderKeyword(tokens, fromIndex, targetWords) {
  let depth = 0;
  for (let k = fromIndex; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.kind === 'punct') {
      if (t.value === '(') depth++;
      else if (t.value === ')' && depth > 0) depth--;
      else if (t.value === ';' && depth === 0) return { hit: ';', index: k };
      continue;
    }
    if (depth === 0 && t.kind === 'identifier' && !t.escaped && targetWords.has(t.lower)) {
      return { hit: t.lower, index: k };
    }
  }
  return null;
}

const VHDL_IF_TARGETS = new Set(['then', 'generate']);
const VHDL_CASE_TARGETS = new Set(['is', 'generate']);
const VHDL_SUBPROG_TARGETS = new Set(['is']);

function scanVhdlPairs(text) {
  const tokens = lexVhdlNavTokens(text);
  const pairs = scanBracketAndRegionPairs(tokens);
  const kwStack = [];
  let parenDepth = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.kind === 'punct') {
      if (tok.value === '(') parenDepth++;
      else if (tok.value === ')' && parenDepth > 0) parenDepth--;
      continue;
    }
    if (tok.kind !== 'identifier' || tok.escaped) continue;
    const word = tok.lower;

    if (word === 'end') {
      let nextIdx = i + 1;
      let nextWord = tokens[nextIdx]?.kind === 'identifier' && !tokens[nextIdx].escaped ? tokens[nextIdx].lower : '';
      // `end postponed process`
      if (nextWord === 'postponed' && tokens[nextIdx + 1]?.lower === 'process') {
        const procTok = tokens[nextIdx + 1];
        const closeTok = { value: text.slice(tok.start, procTok.end), start: tok.start, end: procTok.end };
        const matched = popMatchingFromStack(kwStack, entry => entry.pairType === 'process');
        if (matched) pairs.push(makePair('keyword', 'process', matched.tok, closeTok));
        i = nextIdx + 1;
        continue;
      }
      // `end package body` / `end protected body`
      if ((nextWord === 'package' || nextWord === 'protected') && tokens[nextIdx + 1]?.lower === 'body') {
        const targetType = nextWord;
        const bodyTok = tokens[nextIdx + 1];
        const closeTok = { value: text.slice(tok.start, bodyTok.end), start: tok.start, end: bodyTok.end };
        const matched = popMatchingFromStack(kwStack, entry => entry.pairType === targetType);
        if (matched) pairs.push(makePair('keyword', targetType, matched.tok, closeTok));
        i = nextIdx + 1;
        continue;
      }
      if (VHDL_COMPOUND_END_TARGETS[nextWord]) {
        const targetType = VHDL_COMPOUND_END_TARGETS[nextWord];
        const secondTok = tokens[nextIdx];
        const closeTok = { value: text.slice(tok.start, secondTok.end), start: tok.start, end: secondTok.end };
        const matched = popMatchingFromStack(kwStack, entry => entry.pairType === targetType);
        if (matched) pairs.push(makePair('keyword', targetType, matched.tok, closeTok));
        i = nextIdx;
        continue;
      }
      // Bare `end;` or `end <identifier>;`
      const matched = popMatchingFromStack(kwStack, entry => VHDL_BARE_END_ALLOWED.has(entry.pairType));
      if (matched) {
        pairs.push(makePair('keyword', matched.pairType, matched.tok, tok));
      }
      continue;
    }

    if (parenDepth > 0) continue;

    if (word === 'entity') {
      // Distinguish `entity foo is` declaration from `u1: entity work.foo` instantiation
      if (tokens[i + 1]?.kind === 'identifier' && tokens[i + 2]?.lower === 'is') {
        kwStack.push({ pairType: 'entity', tok });
      }
      continue;
    }

    if (word === 'architecture') {
      kwStack.push({ pairType: 'architecture', tok });
      continue;
    }

    if (word === 'package') {
      // `package body foo is` or `package foo is` (exclude `package p is new ...;` instantiation)
      let cursor = i + 1;
      if (tokens[cursor]?.lower === 'body') {
        const bodyTok = tokens[cursor];
        if (tokens[cursor + 1]?.kind === 'identifier' && tokens[cursor + 2]?.lower === 'is') {
          const openTok = { value: text.slice(tok.start, bodyTok.end), start: tok.start, end: bodyTok.end };
          kwStack.push({ pairType: 'package', tok: openTok });
          i = cursor;
        }
        continue;
      }
      if (tokens[cursor]?.kind === 'identifier' && tokens[cursor + 1]?.lower === 'is' && tokens[cursor + 2]?.lower !== 'new') {
        kwStack.push({ pairType: 'package', tok });
      }
      continue;
    }

    if (word === 'component') {
      // `component foo [is]` inside declarative region vs `for all : c use ...`
      if (tokens[i + 1]?.kind === 'identifier') {
        kwStack.push({ pairType: 'component', tok });
      }
      continue;
    }

    if (word === 'process' || word === 'loop' || word === 'generate' || word === 'record' || word === 'units') {
      // Guard `wait for ...;`, `next ...;`, `exit ...;` (none of those use `process`/`loop`/`generate`/`record`)
      kwStack.push({ pairType: word, tok });
      continue;
    }

    if (word === 'block') {
      // Guard `attribute ... of lbl : block is ...` vs `lbl : block [(guard)] [is]`
      const prev = tokens[i - 1];
      if (prev?.value === ':') {
        // Check if current statement began with `attribute`
        let isAttr = false;
        for (let k = i - 2; k >= 0; k--) {
          if (tokens[k].value === ';') break;
          if (tokens[k].lower === 'attribute') { isAttr = true; break; }
        }
        if (!isAttr) kwStack.push({ pairType: 'block', tok });
      }
      continue;
    }

    if (word === 'protected') {
      // `type t is protected [body] ... end protected [body];` (exclude `shared variable v : prot_t;`)
      if (tokens[i - 1]?.lower === 'is') {
        if (tokens[i + 1]?.lower === 'body') {
          const bodyTok = tokens[i + 1];
          const openTok = { value: text.slice(tok.start, bodyTok.end), start: tok.start, end: bodyTok.end };
          kwStack.push({ pairType: 'protected', tok: openTok });
          i++;
        } else {
          kwStack.push({ pairType: 'protected', tok });
        }
      }
      continue;
    }

    if (word === 'if') {
      const header = scanVhdlHeaderKeyword(tokens, i + 1, VHDL_IF_TARGETS);
      if (header?.hit === 'then') {
        kwStack.push({ pairType: 'if', tok });
      }
      // If `header?.hit === 'generate'`, the `generate` token itself will push `'generate'`!
      continue;
    }

    if (word === 'case') {
      const header = scanVhdlHeaderKeyword(tokens, i + 1, VHDL_CASE_TARGETS);
      if (header?.hit === 'is') {
        kwStack.push({ pairType: 'case', tok });
      }
      continue;
    }

    if (word === 'function' || word === 'procedure') {
      const header = scanVhdlHeaderKeyword(tokens, i + 1, VHDL_SUBPROG_TARGETS);
      if (header?.hit === 'is' && tokens[header.index + 1]?.lower !== 'new') {
        kwStack.push({ pairType: word, tok });
      }
      continue;
    }
  }

  return pairs;
}

function normalizeLanguage(languageId) {
  const lang = String(languageId || '').toLowerCase();
  if (lang === 'vhdl' || lang === 'vhd') return 'vhdl';
  if (lang === 'verilog' || lang === 'systemverilog' || lang === 'v' || lang === 'sv') return 'verilog';
  return 'generic';
}

function scanPairedBlocks(text, languageId = 'verilog') {
  const source = String(text ?? '');
  if (!source) return [];
  const mode = normalizeLanguage(languageId);
  let pairs;
  if (mode === 'vhdl') {
    pairs = scanVhdlPairs(source);
  } else if (mode === 'verilog') {
    pairs = scanVerilogPairs(source);
  } else {
    pairs = scanBracketAndRegionPairs(lexGenericNavTokens(source));
  }
  return pairs.sort((a, b) => a.blockStart - b.blockStart || a.blockEnd - b.blockEnd);
}

function buildMatchResult(pair, role) {
  const isOpen = role === 'open';
  return {
    kind: pair.kind,
    role,
    pairType: pair.pairType,
    source: isOpen ? { ...pair.open } : { ...pair.close },
    target: isOpen ? { ...pair.close } : { ...pair.open },
    open: { ...pair.open },
    close: { ...pair.close },
    blockStart: pair.blockStart,
    blockEnd: pair.blockEnd
  };
}

function lineBoundsAt(text, offset) {
  const clamped = Math.max(0, Math.min(text.length, offset));
  let lineStart = text.lastIndexOf('\n', clamped - 1);
  lineStart = lineStart < 0 ? 0 : lineStart + 1;
  let lineEnd = text.indexOf('\n', clamped);
  if (lineEnd < 0) lineEnd = text.length;
  else if (lineEnd > lineStart && text[lineEnd - 1] === '\r') lineEnd--;
  return { lineStart, lineEnd };
}

function findMatchingBlock(text, offset, languageId = 'verilog', options = {}) {
  const source = String(text ?? '');
  if (!source) return null;
  const pos = Math.max(0, Math.min(source.length, Number.isFinite(offset) ? Math.floor(offset) : 0));
  const pairs = scanPairedBlocks(source, languageId);
  if (!pairs.length) return null;

  // Pass 1: Direct containment [token.start, token.end) (exact char under gVim Block cursor!)
  let bestHit = null;
  for (const pair of pairs) {
    if (pos >= pair.open.start && pos < pair.open.end) {
      bestHit = buildMatchResult(pair, 'open');
      break;
    }
    if (pos >= pair.close.start && pos < pair.close.end) {
      bestHit = buildMatchResult(pair, 'close');
      break;
    }
  }
  if (bestHit) return bestHit;

  // Pass 2: Cursor immediately at token end (`pos === token.end`, e.g. line cursor right after `begin|` or `)|`)
  for (const pair of pairs) {
    if (pos === pair.open.end) return buildMatchResult(pair, 'open');
    if (pos === pair.close.end) return buildMatchResult(pair, 'close');
  }

  // Pass 3 (optional interactive mode): gVim `%` scan on current line
  if (options.scanLine) {
    const { lineStart, lineEnd } = lineBoundsAt(source, pos);
    const onLine = [];
    for (const pair of pairs) {
      if (pair.open.start >= lineStart && pair.open.start <= lineEnd) {
        onLine.push({ pair, role: 'open', at: pair.open.start });
      }
      if (pair.close.start >= lineStart && pair.close.start <= lineEnd) {
        onLine.push({ pair, role: 'close', at: pair.close.start });
      }
    }
    if (onLine.length) {
      onLine.sort((a, b) => a.at - b.at);
      // Prefer first paired token forward from cursor on the line; else nearest on the line
      const forward = onLine.find(entry => entry.at >= pos);
      const chosen = forward || onLine[onLine.length - 1];
      return buildMatchResult(chosen.pair, chosen.role);
    }
  }

  return null;
}

function findEnclosingBlock(text, offset, languageId = 'verilog') {
  const source = String(text ?? '');
  if (!source) return null;
  const pos = Math.max(0, Math.min(source.length, Number.isFinite(offset) ? Math.floor(offset) : 0));
  const pairs = scanPairedBlocks(source, languageId);
  let best = null;
  for (const pair of pairs) {
    if (pos >= pair.blockStart && pos <= pair.blockEnd) {
      const span = pair.blockEnd - pair.blockStart;
      if (!best || span < best.blockEnd - best.blockStart) {
        best = pair;
      }
    }
  }
  return best ? buildMatchResult(best, 'open') : null;
}

function offsetToPosition(text, offset) {
  const source = String(text ?? '');
  const limit = Math.max(0, Math.min(source.length, Math.floor(offset || 0)));
  let line = 0;
  let lastLineStart = 0;
  for (let i = 0; i < limit; i++) {
    if (source.charCodeAt(i) === 10) {
      line++;
      lastLineStart = i + 1;
    }
  }
  return { line, character: limit - lastLineStart };
}

function positionToOffset(text, position) {
  const source = String(text ?? '');
  const targetLine = Math.max(0, Math.floor(position?.line ?? 0));
  const targetChar = Math.max(0, Math.floor(position?.character ?? 0));
  let line = 0;
  let idx = 0;
  while (line < targetLine && idx < source.length) {
    const nl = source.indexOf('\n', idx);
    if (nl < 0) return source.length;
    idx = nl + 1;
    line++;
  }
  const nl = source.indexOf('\n', idx);
  const lineEnd = nl < 0 ? source.length : (nl > idx && source[nl - 1] === '\r' ? nl - 1 : nl);
  return Math.min(lineEnd, idx + targetChar);
}

function makeEditorPosition(vscode, doc, text, offset) {
  if (typeof doc.positionAt === 'function') {
    return doc.positionAt(offset);
  }
  const raw = offsetToPosition(text, offset);
  return typeof vscode?.Position === 'function' ? new vscode.Position(raw.line, raw.character) : raw;
}

function makeEditorRange(vscode, startPos, endPos) {
  const Range = vscode?.Range;
  if (typeof Range === 'function') {
    const r = new Range(startPos.line, startPos.character, endPos.line, endPos.character);
    if (r && typeof r.start === 'object' && typeof r.end === 'object') return r;
    return new Range(startPos, endPos);
  }
  return { start: startPos, end: endPos };
}

function makeEditorSelection(vscode, anchorPos, activePos) {
  const Selection = vscode?.Selection;
  if (typeof Selection === 'function') {
    const s = new Selection(anchorPos.line, anchorPos.character, activePos.line, activePos.character);
    if (s && typeof s.active === 'object' && typeof s.anchor === 'object') return s;
    return new Selection(anchorPos, activePos);
  }
  const forward = anchorPos.line < activePos.line || (anchorPos.line === activePos.line && anchorPos.character <= activePos.character);
  return {
    anchor: anchorPos,
    active: activePos,
    start: forward ? anchorPos : activePos,
    end: forward ? activePos : anchorPos
  };
}

function jumpToMatchingBlock(vscodeArg) {
  const vscode = vscodeArg || require('vscode');
  const editor = vscode.window?.activeTextEditor;
  if (!editor || !editor.document) return undefined;

  const doc = editor.document;
  const text = typeof doc.getText === 'function' ? doc.getText() : '';
  const selection = editor.selection || editor.selections?.[0];
  const active = selection?.active || { line: 0, character: 0 };
  const offset = typeof doc.offsetAt === 'function' ? doc.offsetAt(active) : positionToOffset(text, active);
  const lang = doc.languageId || 'verilog';

  const match = findMatchingBlock(text, offset, lang) || findMatchingBlock(text, offset, lang, { scanLine: true });
  if (!match) {
    vscode.window?.showInformationMessage?.('当前位置未找到可配对的代码块或括号。');
    return null;
  }

  const targetPos = makeEditorPosition(vscode, doc, text, match.target.start);
  const nextSel = makeEditorSelection(vscode, targetPos, targetPos);
  editor.selection = nextSel;
  if (Array.isArray(editor.selections)) editor.selections = [nextSel];
  const revealType = vscode.TextEditorRevealType?.InCenterIfOutsideViewport ?? 2;
  editor.revealRange?.(makeEditorRange(vscode, targetPos, targetPos), revealType);
  return match;
}

function selectMatchingBlock(vscodeArg) {
  const vscode = vscodeArg || require('vscode');
  const editor = vscode.window?.activeTextEditor;
  if (!editor || !editor.document) return undefined;

  const doc = editor.document;
  const text = typeof doc.getText === 'function' ? doc.getText() : '';
  const selection = editor.selection || editor.selections?.[0];
  const active = selection?.active || { line: 0, character: 0 };
  const offset = typeof doc.offsetAt === 'function' ? doc.offsetAt(active) : positionToOffset(text, active);
  const lang = doc.languageId || 'verilog';

  const match =
    findMatchingBlock(text, offset, lang) ||
    findMatchingBlock(text, offset, lang, { scanLine: true }) ||
    findEnclosingBlock(text, offset, lang);

  if (!match) {
    vscode.window?.showInformationMessage?.('当前位置未找到可配对的代码块或括号。');
    return null;
  }

  const startPos = makeEditorPosition(vscode, doc, text, match.blockStart);
  const endPos = makeEditorPosition(vscode, doc, text, match.blockEnd);
  const nextSel = makeEditorSelection(vscode, startPos, endPos);
  editor.selection = nextSel;
  if (Array.isArray(editor.selections)) editor.selections = [nextSel];
  const revealType = vscode.TextEditorRevealType?.InCenterIfOutsideViewport ?? 2;
  editor.revealRange?.(makeEditorRange(vscode, startPos, endPos), revealType);
  return match;
}

function findTokenAtOffset(tokens, pos) {
  for (const tok of tokens) {
    if (tok.kind !== 'identifier' && tok.kind !== 'macro' && tok.kind !== 'region') continue;
    if (pos >= tok.start && pos < tok.end) return tok;
  }
  for (const tok of tokens) {
    if (tok.kind !== 'identifier' && tok.kind !== 'macro' && tok.kind !== 'region') continue;
    if (pos === tok.end) return tok;
  }
  return null;
}

function findWordSpanAtOffset(text, pos, isVhdl) {
  const isWordChar = ch => (isVhdl ? /[A-Za-z0-9_]/.test(ch) : /[A-Za-z0-9_$]/.test(ch));
  let pivot = -1;
  if (pos < text.length && isWordChar(text[pos])) {
    pivot = pos;
  } else if (pos > 0 && isWordChar(text[pos - 1])) {
    pivot = pos - 1;
  }
  if (pivot < 0) return null;
  let start = pivot;
  while (start > 0 && isWordChar(text[start - 1])) start--;
  let end = pivot + 1;
  while (end < text.length && isWordChar(text[end])) end++;
  return { start, end };
}

function findEnclosingUnitBounds(pairs, token, unitTypes, totalLength) {
  let best = null;
  for (const pair of pairs) {
    if (!unitTypes.has(pair.pairType)) continue;
    if (token.start >= pair.blockStart && token.end <= pair.blockEnd) {
      const span = pair.blockEnd - pair.blockStart;
      if (!best || span < best.blockEnd - best.blockStart) {
        best = pair;
      }
    }
  }
  return best ? { start: best.blockStart, end: best.blockEnd } : { start: 0, end: totalLength };
}

/**
 * Computes semantic document highlight spans `[ { start, end, category } ]` for
 * Verilog / SystemVerilog / VHDL so VS Code's fallback TextualDocumentHighlightProvider
 * never highlights all `end` / `begin` / `if` keywords across unrelated nesting levels.
 */
function computeHdlDocumentHighlights(text, offset, languageId = 'verilog') {
  const source = String(text ?? '');
  if (!source) return [];
  const mode = normalizeLanguage(languageId);
  if (mode !== 'verilog' && mode !== 'vhdl') return [];

  const pos = Math.max(0, Math.min(source.length, Number.isFinite(offset) ? Math.floor(offset) : 0));

  // Case A: Cursor is on a paired structural block keyword (or #region / #endregion)
  const matched = findMatchingBlock(source, pos, languageId);
  if (matched && (matched.kind === 'keyword' || matched.kind === 'region')) {
    return [
      { start: matched.open.start, end: matched.open.end, category: 'pair-open' },
      { start: matched.close.start, end: matched.close.end, category: 'pair-close' }
    ];
  }

  const isVhdl = mode === 'vhdl';
  const tokens = isVhdl ? lexVhdlNavTokens(source) : lexVerilogNavTokens(source);
  const tok = findTokenAtOffset(tokens, pos);

  if (!tok) {
    // Cursor is not on a code token: if it touches a word inside a comment or string literal
    // (e.g. `// check end condition`), return that single word span so VS Code does NOT fall
    // through to TextualDocumentHighlightProvider and highlight every `end` in the file!
    const commentOrStringWord = findWordSpanAtOffset(source, pos, isVhdl);
    if (commentOrStringWord) {
      return [{ start: commentOrStringWord.start, end: commentOrStringWord.end, category: 'non-code-word' }];
    }
    return [];
  }

  // Case B: Any other reserved HDL keyword (or an unmatched block keyword while typing)
  const reservedSet = isVhdl ? VHDL_RESERVED_WORDS : VERILOG_RESERVED_WORDS;
  if (tok.kind === 'identifier' && !tok.escaped && reservedSet.has(tok.lower)) {
    return [{ start: tok.start, end: tok.end, category: 'keyword' }];
  }

  // Case C: Code identifier or Verilog macro usage within enclosing design unit
  if (tok.kind === 'macro') {
    return tokens
      .filter(t => t.kind === 'macro' && t.value === tok.value)
      .map(t => ({ start: t.start, end: t.end, category: 'identifier' }));
  }

  const pairs = scanPairedBlocks(source, languageId);
  const unitTypes = isVhdl ? VHDL_UNIT_TYPES : VERILOG_UNIT_TYPES;
  const bounds = findEnclosingUnitBounds(pairs, tok, unitTypes, source.length);

  const results = [];
  for (const candidate of tokens) {
    if (candidate.kind !== 'identifier') continue;
    if (candidate.start < bounds.start || candidate.end > bounds.end) continue;
    let same = false;
    if (isVhdl) {
      same = tok.escaped
        ? (candidate.escaped && candidate.value === tok.value)
        : (!candidate.escaped && candidate.lower === tok.lower);
    } else {
      same = candidate.value === tok.value;
    }
    if (same) {
      results.push({ start: candidate.start, end: candidate.end, category: 'identifier' });
    }
  }

  return results.length
    ? results
    : [{ start: tok.start, end: tok.end, category: 'identifier' }];
}

function provideHdlDocumentHighlights(vscodeArg, document, position, token) {
  if (token?.isCancellationRequested) return [];
  if (!document || !position) return undefined;
  const vscode = vscodeArg || require('vscode');
  const text = typeof document.getText === 'function' ? document.getText() : '';
  if (!text) return undefined;
  const offset = typeof document.offsetAt === 'function'
    ? document.offsetAt(position)
    : positionToOffset(text, position);
  const spans = computeHdlDocumentHighlights(text, offset, document.languageId || 'verilog');
  if (!spans.length) return undefined;

  const kind = vscode?.DocumentHighlightKind?.Text ?? 0;
  const HighlightCtor = vscode?.DocumentHighlight;
  return spans.map(span => {
    const startPos = makeEditorPosition(vscode, document, text, span.start);
    const endPos = makeEditorPosition(vscode, document, text, span.end);
    const range = makeEditorRange(vscode, startPos, endPos);
    return typeof HighlightCtor === 'function' ? new HighlightCtor(range, kind) : { range, kind };
  });
}

module.exports = {
  findMatchingBlock,
  findEnclosingBlock,
  scanPairedBlocks,
  computeHdlDocumentHighlights,
  provideHdlDocumentHighlights,
  jumpToMatchingBlock,
  selectMatchingBlock,
  offsetToPosition,
  positionToOffset
};
