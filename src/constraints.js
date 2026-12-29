'use strict';

const path = require('node:path');
const { parseQsfConstraints, parseCstConstraints } = require('./eda-toolchains');

const CONSTRAINT_EXT_RE = /\.(?:xdc|sdc|fdc|ndc|lpf|prf|pdc|qsf|cst)$/i;

function isConstraintFile(filePath) {
  return CONSTRAINT_EXT_RE.test(String(filePath || ''));
}

function fileKey(filePath) {
  const s = String(filePath || '');
  const windowsPath = process.platform === 'win32' || /^[A-Za-z]:[\\/]/.test(s) || /^\\\\/.test(s);
  return windowsPath ? path.win32.resolve(s).toLowerCase() : path.resolve(s);
}

function constraintKind(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (ext === '.xdc') return 'xdc';
  if (ext === '.sdc' || ext === '.fdc' || ext === '.ndc') return 'sdc';
  if (ext === '.lpf' || ext === '.prf') return 'lpf';
  if (ext === '.pdc') return 'pdc';
  if (ext === '.qsf') return 'qsf';
  if (ext === '.cst') return 'cst';
  return 'xdc';
}

function splitPortName(rawName) {
  const name = String(rawName || '');
  const bracketIdx = name.indexOf('[');
  if (bracketIdx > 0 && name.endsWith(']')) {
    return {
      name,
      baseName: name.slice(0, bracketIdx),
      indexText: name.slice(bracketIdx),
    };
  }
  return { name, baseName: name, indexText: '' };
}

function isLineBreak(ch) {
  return ch === 10 || ch === 13; // \n or \r
}

function isHorizontalSpace(ch) {
  return ch === 32 || ch === 9 || ch === 12 || ch === 11; // space, \t, \f, \v
}

function isSpace(ch) {
  return isHorizontalSpace(ch) || isLineBreak(ch);
}

function skipLineBreak(text, pos, end) {
  if (pos < end && text.charCodeAt(pos) === 13) {
    pos++;
    if (pos < end && text.charCodeAt(pos) === 10) pos++;
    return pos;
  }
  if (pos < end && text.charCodeAt(pos) === 10) return pos + 1;
  return pos;
}

function isLineContinuation(text, pos, end) {
  return pos + 1 < end && text.charCodeAt(pos) === 92 && isLineBreak(text.charCodeAt(pos + 1));
}

function skipLineContinuation(text, pos, end) {
  let p = skipLineBreak(text, pos + 1, end);
  while (p < end && isHorizontalSpace(text.charCodeAt(p))) p++;
  return p;
}

function formatNumber(n) {
  if (!Number.isFinite(n)) return '';
  const rounded = Number(n.toFixed(3));
  return rounded === 0 ? '0' : String(rounded);
}

function formatFreqMHz(mhz) {
  if (!Number.isFinite(mhz) || mhz <= 0) return '';
  return `${formatNumber(mhz)} MHz`;
}

function parsePeriodString(rawPeriod) {
  const s = String(rawPeriod || '').trim();
  if (!s) return { period: '', freqMHz: '' };
  const m = s.match(/^([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*(ps|ns|us|ms|s)?$/i);
  if (!m) return { period: '', freqMHz: '' };
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return { period: '', freqMHz: '' };
  const unit = (m[2] || 'ns').toLowerCase();
  const toNs = { ps: 1e-3, ns: 1, us: 1e3, ms: 1e6, s: 1e9 };
  const periodNs = val * (toNs[unit] || 1);
  const period = m[2] ? `${m[1]} ${unit}` : `${m[1]} ns`;
  const freqMHz = formatFreqMHz(1000 / periodNs);
  return { period, freqMHz };
}

function parseFrequencyValue(numStr, unitStr) {
  const val = Number(String(numStr || '').trim());
  if (!Number.isFinite(val) || val <= 0) return '';
  const unit = String(unitStr || 'MHz').trim().toLowerCase();
  let mhz;
  if (unit === 'ghz') mhz = val * 1000;
  else if (unit === 'mhz') mhz = val;
  else if (unit === 'khz') mhz = val / 1000;
  else if (unit === 'hz') mhz = val / 1e6;
  else return '';
  return formatFreqMHz(mhz);
}

function makePortRef(name, start, end, statementStart, statementEnd, filePath, kind) {
  const parts = splitPortName(name);
  return {
    name: parts.name,
    baseName: parts.baseName,
    indexText: parts.indexText,
    start,
    end,
    statementStart,
    statementEnd,
    path: filePath,
    kind,
  };
}

function makeEntry({
  type = 'ref',
  port = '',
  pin = '',
  iostd = '',
  bank = '',
  period = '',
  freqMHz = '',
  clockName = '',
  delay = '',
  delayKind = '',
  attrs = {},
  filePath = '',
  start = 0,
  end = 0,
  statementStart = 0,
  statementEnd = 0,
  raw = '',
}) {
  const parts = splitPortName(port);
  return {
    type,
    port: parts.name,
    baseName: parts.baseName,
    indexText: parts.indexText,
    pin,
    iostd,
    bank,
    period,
    freqMHz,
    clockName,
    delay,
    delayKind,
    attrs: attrs && Object.keys(attrs).length ? { ...attrs } : {},
    path: filePath,
    start,
    end,
    statementStart,
    statementEnd,
    raw,
  };
}

// ============================================================================
// Offset-preserving Tcl Lexer (shared by XDC/SDC/FDC/NDC and PDC)
// ============================================================================

function scanTclQuoted(text, start, end) {
  let i = start + 1; // skip opening "
  while (i < end) {
    const ch = text.charCodeAt(i);
    if (ch === 92) { // backslash
      i += i + 1 < end ? 2 : 1;
      continue;
    }
    if (ch === 34) { // closing "
      return {
        kind: 'quoted',
        start,
        end: i + 1,
        contentStart: start + 1,
        contentEnd: i,
        closed: true,
        value: unescapeTclQuoted(text.slice(start + 1, i)),
        raw: text.slice(start, i + 1),
      };
    }
    i++;
  }
  return {
    kind: 'quoted',
    start,
    end,
    contentStart: start + 1,
    contentEnd: end,
    closed: false,
    value: unescapeTclQuoted(text.slice(start + 1, end)),
    raw: text.slice(start, end),
  };
}

function unescapeTclQuoted(s) {
  if (s.indexOf('\\') === -1) return s;
  return s.replace(/\\(\r\n|\r|\n)|\\(.)/g, (_, nl, ch) => (nl ? ' ' : ch));
}

function scanTclBraced(text, start, end) {
  let i = start + 1;
  let depth = 1;
  while (i < end) {
    const ch = text.charCodeAt(i);
    if (ch === 92) {
      i += i + 1 < end ? 2 : 1;
      continue;
    }
    if (ch === 123) { // {
      depth++;
    } else if (ch === 125) { // }
      depth--;
      if (depth === 0) {
        return {
          kind: 'braced',
          start,
          end: i + 1,
          contentStart: start + 1,
          contentEnd: i,
          closed: true,
          value: text.slice(start + 1, i),
          raw: text.slice(start, i + 1),
        };
      }
    }
    i++;
  }
  return {
    kind: 'braced',
    start,
    end,
    contentStart: start + 1,
    contentEnd: end,
    closed: false,
    value: text.slice(start + 1, end),
    raw: text.slice(start, end),
  };
}

function scanTclBracket(text, start, end) {
  let i = start + 1;
  let depth = 1;
  while (i < end) {
    const ch = text.charCodeAt(i);
    if (ch === 92) {
      i += i + 1 < end ? 2 : 1;
      continue;
    }
    if (ch === 34) {
      const q = scanTclQuoted(text, i, end);
      i = q.end;
      continue;
    }
    if (ch === 123) {
      const b = scanTclBraced(text, i, end);
      i = b.end;
      continue;
    }
    if (ch === 91) { // [
      depth++;
      i++;
      continue;
    }
    if (ch === 93) { // ]
      depth--;
      if (depth === 0) {
        return {
          kind: 'bracket',
          start,
          end: i + 1,
          contentStart: start + 1,
          contentEnd: i,
          closed: true,
          value: text.slice(start + 1, i),
          raw: text.slice(start, i + 1),
        };
      }
      i++;
      continue;
    }
    i++;
  }
  return {
    kind: 'bracket',
    start,
    end,
    contentStart: start + 1,
    contentEnd: end,
    closed: false,
    value: text.slice(start + 1, end),
    raw: text.slice(start, end),
  };
}

function scanTclWord(text, start, end) {
  const first = text.charCodeAt(start);
  if (first === 34) return scanTclQuoted(text, start, end);
  if (first === 123) return scanTclBraced(text, start, end);
  if (first === 91) return scanTclBracket(text, start, end);

  let i = start;
  while (i < end) {
    const ch = text.charCodeAt(i);
    if (isLineContinuation(text, i, end)) break;
    if (ch === 92) {
      i += i + 1 < end ? 2 : 1;
      continue;
    }
    if (isSpace(ch) || ch === 59) break; // whitespace or ;
    if (ch === 91) { // balanced [...] inside bareword, e.g. led[0] or data[*]
      const br = scanTclBracket(text, i, end);
      i = br.end;
      continue;
    }
    i++;
  }
  const raw = text.slice(start, i);
  return {
    kind: 'bare',
    start,
    end: i,
    contentStart: start,
    contentEnd: i,
    closed: true,
    value: raw,
    raw,
  };
}

function parseTclCommands(text, rangeStart = 0, rangeEnd = text.length) {
  const commands = [];
  let i = rangeStart;

  while (i < rangeEnd) {
    // Skip leading whitespace, blank lines, and empty semicolons
    while (i < rangeEnd) {
      const ch = text.charCodeAt(i);
      if (isLineContinuation(text, i, rangeEnd)) {
        i = skipLineContinuation(text, i, rangeEnd);
        continue;
      }
      if (isSpace(ch) || ch === 59) {
        i++;
        continue;
      }
      break;
    }
    if (i >= rangeEnd) break;

    // Comment at command start
    if (text.charCodeAt(i) === 35) { // #
      while (i < rangeEnd) {
        if (isLineContinuation(text, i, rangeEnd)) {
          i = skipLineContinuation(text, i, rangeEnd);
          continue;
        }
        if (isLineBreak(text.charCodeAt(i))) {
          i = skipLineBreak(text, i, rangeEnd);
          break;
        }
        i++;
      }
      continue;
    }

    const statementStart = i;
    const words = [];

    while (i < rangeEnd) {
      // Skip horizontal spaces and line continuations between words
      while (i < rangeEnd) {
        const ch = text.charCodeAt(i);
        if (isLineContinuation(text, i, rangeEnd)) {
          i = skipLineContinuation(text, i, rangeEnd);
          continue;
        }
        if (isHorizontalSpace(ch)) {
          i++;
          continue;
        }
        break;
      }
      if (i >= rangeEnd) break;
      const ch = text.charCodeAt(i);
      if (isLineBreak(ch) || ch === 59) break;

      const word = scanTclWord(text, i, rangeEnd);
      if (word.end <= i) {
        // Safety guard: always advance
        i++;
        continue;
      }
      words.push(word);
      i = word.end;
    }

    const statementEnd = words.length ? words[words.length - 1].end : i;

    if (i < rangeEnd) {
      const ch = text.charCodeAt(i);
      if (ch === 59) i++;
      else if (isLineBreak(ch)) i = skipLineBreak(text, i, rangeEnd);
    }

    if (words.length) {
      commands.push({ words, start: statementStart, end: statementEnd });
    }
  }

  return commands;
}

/**
 * Scan whitespace-separated tokens inside a braced/quoted slice,
 * preserving exact UTF-16 offsets in the original `text`.
 */
function scanListItems(text, rangeStart, rangeEnd) {
  const items = [];
  let i = rangeStart;
  while (i < rangeEnd) {
    while (i < rangeEnd) {
      if (isLineContinuation(text, i, rangeEnd)) {
        i = skipLineContinuation(text, i, rangeEnd);
        continue;
      }
      if (isSpace(text.charCodeAt(i))) {
        i++;
        continue;
      }
      break;
    }
    if (i >= rangeEnd) break;
    const ch = text.charCodeAt(i);
    let tok;
    if (ch === 34) tok = scanTclQuoted(text, i, rangeEnd);
    else if (ch === 123) tok = scanTclBraced(text, i, rangeEnd);
    else if (ch === 91) tok = scanTclBracket(text, i, rangeEnd);
    else {
      let j = i;
      while (j < rangeEnd) {
        const c = text.charCodeAt(j);
        if (isLineContinuation(text, j, rangeEnd)) break;
        if (c === 92) {
          j += j + 1 < rangeEnd ? 2 : 1;
          continue;
        }
        if (isSpace(c)) break;
        if (c === 91) {
          const br = scanTclBracket(text, j, rangeEnd);
          j = br.end;
          continue;
        }
        j++;
      }
      tok = {
        kind: 'bare',
        start: i,
        end: j,
        contentStart: i,
        contentEnd: j,
        closed: true,
        value: text.slice(i, j),
        raw: text.slice(i, j),
      };
    }
    if (tok.end <= i) { i++; continue; }
    items.push(tok);
    i = tok.end;
  }
  return items;
}

function trimSpan(text, start, end) {
  let s = start;
  let e = end;
  while (s < e && isSpace(text.charCodeAt(s))) s++;
  while (e > s && isSpace(text.charCodeAt(e - 1))) e--;
  return [s, e];
}

function extractTokensFromContainer(text, word) {
  if (!word) return [];
  if (word.kind === 'braced' || word.kind === 'quoted') {
    const out = [];
    const items = scanListItems(text, word.contentStart, word.contentEnd);
    for (const item of items) {
      if (item.kind === 'braced' || item.kind === 'quoted') {
        out.push(...extractTokensFromContainer(text, item));
      } else if (item.kind === 'bracket') {
        out.push(...extractPortsFromBracket(text, item));
      } else if (item.value) {
        out.push({ name: item.value, start: item.start, end: item.end });
      }
    }
    return out;
  }
  if (word.kind === 'bracket') {
    return extractPortsFromBracket(text, word);
  }
  if (word.value) {
    return [{ name: word.value, start: word.start, end: word.end }];
  }
  return [];
}

const GET_PORTS_BOOL_FLAGS = new Set([
  '-quiet', '-nocase', '-regexp', '-hierarchical', '-exact', '-leaf',
]);
const GET_PORTS_VALUE_FLAGS = new Set([
  '-filter', '-of_objects', '-of', '-hierarchical_filter', '-hsc',
]);

function extractPortsFromBracket(text, word) {
  if (!word || word.kind !== 'bracket') return [];
  const innerCmds = parseTclCommands(text, word.contentStart, word.contentEnd);
  const ports = [];
  for (const cmd of innerCmds) {
    const head = (cmd.words[0]?.value || '').toLowerCase();
    if (head === 'get_ports' || head === 'all_inputs' || head === 'all_outputs') {
      if (head !== 'get_ports') continue;
      for (let i = 1; i < cmd.words.length; i++) {
        const w = cmd.words[i];
        const lower = w.value.toLowerCase();
        if (w.kind === 'bare' && GET_PORTS_BOOL_FLAGS.has(lower)) continue;
        if (w.kind === 'bare' && GET_PORTS_VALUE_FLAGS.has(lower)) { i++; continue; }
        if (w.kind === 'bare' && lower === '--') continue;
        if (w.kind === 'bare' && lower.startsWith('-') && lower.length > 1) continue;
        ports.push(...extractTokensFromContainer(text, w));
      }
    } else if (head === 'list' || head === 'concat') {
      for (let i = 1; i < cmd.words.length; i++) {
        ports.push(...extractTokensFromContainer(text, cmd.words[i]));
      }
    } else {
      // Nested brackets inside arbitrary command (e.g. [lsort [get_ports ...]])
      for (let i = 1; i < cmd.words.length; i++) {
        if (cmd.words[i].kind === 'bracket') {
          ports.push(...extractPortsFromBracket(text, cmd.words[i]));
        }
      }
    }
  }
  return ports;
}

function collectPortTokensInWord(text, word) {
  if (!word) return [];
  if (word.kind === 'bracket') return extractPortsFromBracket(text, word);
  if (word.kind === 'braced' || word.kind === 'quoted') {
    const items = scanListItems(text, word.contentStart, word.contentEnd);
    const out = [];
    for (const item of items) {
      if (item.kind === 'bracket') out.push(...extractPortsFromBracket(text, item));
      else if (item.kind === 'braced' || item.kind === 'quoted') out.push(...collectPortTokensInWord(text, item));
    }
    return out;
  }
  // Bareword containing embedded bracket, e.g. prefix[get_ports foo]
  if (word.raw.includes('[')) {
    const out = [];
    let p = word.start;
    while (p < word.end) {
      const idx = text.indexOf('[', p);
      if (idx === -1 || idx >= word.end) break;
      const br = scanTclBracket(text, idx, word.end);
      out.push(...extractPortsFromBracket(text, br));
      p = br.end;
    }
    return out;
  }
  return [];
}

function extractClockNameFromWord(text, word) {
  if (!word) return '';
  if (word.kind === 'bracket') {
    const innerCmds = parseTclCommands(text, word.contentStart, word.contentEnd);
    for (const cmd of innerCmds) {
      const head = (cmd.words[0]?.value || '').toLowerCase();
      if (head === 'get_clocks') {
        for (let i = 1; i < cmd.words.length; i++) {
          const w = cmd.words[i];
          const lower = w.value.toLowerCase();
          if (w.kind === 'bare' && GET_PORTS_BOOL_FLAGS.has(lower)) continue;
          if (w.kind === 'bare' && GET_PORTS_VALUE_FLAGS.has(lower)) { i++; continue; }
          if (w.kind === 'bare' && lower.startsWith('-') && lower.length > 1) continue;
          return w.value.trim();
        }
      }
    }
    return word.value.trim();
  }
  return word.value.trim();
}

function stripOuterDelims(word) {
  if (!word) return '';
  return word.value.trim();
}

function findDictPairs(text, dictWord) {
  if (!dictWord) return [];
  const items = (dictWord.kind === 'braced' || dictWord.kind === 'quoted')
    ? scanListItems(text, dictWord.contentStart, dictWord.contentEnd)
    : [];
  const pairs = [];
  for (let i = 0; i + 1 < items.length; i += 2) {
    const k = items[i].value.trim();
    const v = items[i + 1].value.trim();
    if (k && v) pairs.push([k, v]);
  }
  return pairs;
}

// ============================================================================
// XDC / SDC / FDC / NDC Parser
// ============================================================================

const CREATE_CLOCK_BOOL_FLAGS = new Set(['-add', '-quiet']);
const CREATE_CLOCK_VAL_FLAGS = new Set(['-name', '-period', '-waveform', '-comment']);

const GEN_CLOCK_BOOL_FLAGS = new Set(['-add', '-invert', '-combinational', '-quiet']);
const GEN_CLOCK_VAL_FLAGS = new Set([
  '-name', '-source', '-edges', '-divide_by', '-multiply_by',
  '-duty_cycle', '-edge_shift', '-phase', '-master_clock', '-comment',
]);

const IO_DELAY_BOOL_FLAGS = new Set([
  '-max', '-min', '-rise', '-fall', '-add_delay', '-clock_fall',
  '-network_latency_included', '-source_latency_included', '-quiet',
]);
const IO_DELAY_VAL_FLAGS = new Set(['-clock', '-reference_pin', '-comment']);

const EXCEPTION_DELAY_BOOL_FLAGS = new Set([
  '-datapath_only', '-rise', '-fall', '-quiet', '-reset_path', '-setup', '-hold',
  '-start', '-end',
]);
const EXCEPTION_DELAY_VAL_FLAGS = new Set(['-from', '-to', '-through', '-rise_from', '-fall_from', '-rise_to', '-fall_to', '-rise_through', '-fall_through', '-comment']);

function parseXdcOrSdc(filePath, text, kind) {
  const portRefs = [];
  const entries = [];
  const banks = new Map();
  const commands = parseTclCommands(text, 0, text.length);

  for (const cmd of commands) {
    const raw = text.slice(cmd.start, cmd.end);
    const head = (cmd.words[0]?.value || '').toLowerCase();

    if (head === 'set_property') {
      let idx = 1;
      while (idx < cmd.words.length && cmd.words[idx].kind === 'bare' && cmd.words[idx].value.toLowerCase() === '-quiet') {
        idx++;
      }
      if (idx >= cmd.words.length) continue;

      const props = [];
      let objIdx = -1;
      if (cmd.words[idx].kind === 'bare' && cmd.words[idx].value.toLowerCase() === '-dict') {
        if (idx + 2 >= cmd.words.length) continue;
        props.push(...findDictPairs(text, cmd.words[idx + 1]));
        objIdx = idx + 2;
      } else {
        if (idx + 2 >= cmd.words.length) continue;
        const propName = stripOuterDelims(cmd.words[idx]);
        const propVal = stripOuterDelims(cmd.words[idx + 1]);
        if (propName && propVal) props.push([propName, propVal]);
        objIdx = idx + 2;
      }
      if (!props.length || objIdx < 0) continue;

      let pin = '';
      let iostd = '';
      let bank = '';
      const attrs = {};
      for (const [k, v] of props) {
        const up = k.toUpperCase();
        if (up === 'PACKAGE_PIN' || up === 'LOC') pin = v;
        else if (up === 'IOSTANDARD') iostd = v;
        else if (up === 'BANK') bank = v;
        else attrs[up] = v;
      }

      const targets = [];
      for (let j = objIdx; j < cmd.words.length; j++) {
        targets.push(...collectPortTokensInWord(text, cmd.words[j]));
      }
      if (!targets.length) continue;

      const entryType = pin ? 'pin' : 'io';
      for (const t of targets) {
        portRefs.push(makePortRef(t.name, t.start, t.end, cmd.start, cmd.end, filePath, kind));
        entries.push(makeEntry({
          type: entryType,
          port: t.name,
          pin,
          iostd,
          bank,
          attrs,
          filePath,
          start: t.start,
          end: t.end,
          statementStart: cmd.start,
          statementEnd: cmd.end,
          raw,
        }));
      }
      continue;
    }

    if (head === 'create_clock') {
      let period = '';
      let freqMHz = '';
      let clockName = '';
      const targets = [];
      for (let i = 1; i < cmd.words.length; i++) {
        const w = cmd.words[i];
        const lower = w.value.toLowerCase();
        if (w.kind === 'bare' && CREATE_CLOCK_BOOL_FLAGS.has(lower)) continue;
        if (w.kind === 'bare' && CREATE_CLOCK_VAL_FLAGS.has(lower)) {
          const valWord = cmd.words[++i];
          if (!valWord) break;
          if (lower === '-period') {
            const parsed = parsePeriodString(stripOuterDelims(valWord));
            period = parsed.period;
            freqMHz = parsed.freqMHz;
          } else if (lower === '-name') {
            clockName = stripOuterDelims(valWord);
          }
          continue;
        }
        targets.push(...collectPortTokensInWord(text, w));
      }
      for (const t of targets) {
        portRefs.push(makePortRef(t.name, t.start, t.end, cmd.start, cmd.end, filePath, kind));
        entries.push(makeEntry({
          type: 'clock',
          port: t.name,
          period,
          freqMHz,
          clockName,
          filePath,
          start: t.start,
          end: t.end,
          statementStart: cmd.start,
          statementEnd: cmd.end,
          raw,
        }));
      }
      continue;
    }

    if (head === 'create_generated_clock') {
      let clockName = '';
      let divideBy = '';
      let multiplyBy = '';
      const sourceTargets = [];
      const targets = [];
      for (let i = 1; i < cmd.words.length; i++) {
        const w = cmd.words[i];
        const lower = w.value.toLowerCase();
        if (w.kind === 'bare' && GEN_CLOCK_BOOL_FLAGS.has(lower)) continue;
        if (w.kind === 'bare' && GEN_CLOCK_VAL_FLAGS.has(lower)) {
          const valWord = cmd.words[++i];
          if (!valWord) break;
          if (lower === '-name') clockName = stripOuterDelims(valWord);
          else if (lower === '-divide_by') divideBy = stripOuterDelims(valWord);
          else if (lower === '-multiply_by') multiplyBy = stripOuterDelims(valWord);
          else if (lower === '-source') sourceTargets.push(...collectPortTokensInWord(text, valWord));
          continue;
        }
        targets.push(...collectPortTokensInWord(text, w));
      }
      const attrs = {};
      if (divideBy) attrs.DIVIDE_BY = divideBy;
      if (multiplyBy) attrs.MULTIPLY_BY = multiplyBy;
      for (const t of sourceTargets) {
        portRefs.push(makePortRef(t.name, t.start, t.end, cmd.start, cmd.end, filePath, kind));
        entries.push(makeEntry({
          type: 'ref',
          port: t.name,
          clockName,
          filePath,
          start: t.start,
          end: t.end,
          statementStart: cmd.start,
          statementEnd: cmd.end,
          raw,
        }));
      }
      for (const t of targets) {
        portRefs.push(makePortRef(t.name, t.start, t.end, cmd.start, cmd.end, filePath, kind));
        entries.push(makeEntry({
          type: 'clock',
          port: t.name,
          clockName,
          attrs,
          filePath,
          start: t.start,
          end: t.end,
          statementStart: cmd.start,
          statementEnd: cmd.end,
          raw,
        }));
      }
      continue;
    }

    if (head === 'set_input_delay' || head === 'set_output_delay') {
      const delayKind = head === 'set_input_delay' ? 'input' : 'output';
      let clockName = '';
      let delay = '';
      const targets = [];
      for (let i = 1; i < cmd.words.length; i++) {
        const w = cmd.words[i];
        const lower = w.value.toLowerCase();
        if (w.kind === 'bare' && IO_DELAY_BOOL_FLAGS.has(lower)) continue;
        if (w.kind === 'bare' && IO_DELAY_VAL_FLAGS.has(lower)) {
          const valWord = cmd.words[++i];
          if (!valWord) break;
          if (lower === '-clock') clockName = extractClockNameFromWord(text, valWord);
          else if (lower === '-reference_pin') targets.push(...collectPortTokensInWord(text, valWord));
          continue;
        }
        const portsInArg = collectPortTokensInWord(text, w);
        if (portsInArg.length) {
          targets.push(...portsInArg);
        } else if (!delay && /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(w.value.trim())) {
          delay = w.value.trim();
        }
      }
      for (const t of targets) {
        portRefs.push(makePortRef(t.name, t.start, t.end, cmd.start, cmd.end, filePath, kind));
        entries.push(makeEntry({
          type: 'delay',
          port: t.name,
          clockName,
          delay,
          delayKind,
          filePath,
          start: t.start,
          end: t.end,
          statementStart: cmd.start,
          statementEnd: cmd.end,
          raw,
        }));
      }
      continue;
    }

    if (
      head === 'set_false_path' ||
      head === 'set_max_delay' ||
      head === 'set_min_delay' ||
      head === 'set_multicycle_path'
    ) {
      let delay = '';
      let delayKind = '';
      let entryType = 'ref';
      if (head === 'set_max_delay') { delayKind = 'max'; entryType = 'delay'; }
      else if (head === 'set_min_delay') { delayKind = 'min'; entryType = 'delay'; }

      const targets = [];
      for (let i = 1; i < cmd.words.length; i++) {
        const w = cmd.words[i];
        const lower = w.value.toLowerCase();
        if (w.kind === 'bare' && EXCEPTION_DELAY_BOOL_FLAGS.has(lower)) continue;
        if (w.kind === 'bare' && EXCEPTION_DELAY_VAL_FLAGS.has(lower)) {
          const valWord = cmd.words[++i];
          if (!valWord) break;
          targets.push(...collectPortTokensInWord(text, valWord));
          continue;
        }
        const portsInArg = collectPortTokensInWord(text, w);
        if (portsInArg.length) {
          targets.push(...portsInArg);
        } else if (entryType === 'delay' && !delay && /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(w.value.trim())) {
          delay = w.value.trim();
        }
      }
      for (const t of targets) {
        portRefs.push(makePortRef(t.name, t.start, t.end, cmd.start, cmd.end, filePath, kind));
        entries.push(makeEntry({
          type: entryType,
          port: t.name,
          delay,
          delayKind,
          filePath,
          start: t.start,
          end: t.end,
          statementStart: cmd.start,
          statementEnd: cmd.end,
          raw,
        }));
      }
      continue;
    }

    // Fallback: record portRefs for any get_ports inside other commands
    const fallbackPorts = [];
    for (let i = 1; i < cmd.words.length; i++) {
      fallbackPorts.push(...collectPortTokensInWord(text, cmd.words[i]));
    }
    for (const t of fallbackPorts) {
      portRefs.push(makePortRef(t.name, t.start, t.end, cmd.start, cmd.end, filePath, kind));
      entries.push(makeEntry({
        type: 'ref',
        port: t.name,
        filePath,
        start: t.start,
        end: t.end,
        statementStart: cmd.start,
        statementEnd: cmd.end,
        raw,
      }));
    }
  }

  return { path: filePath, kind, portRefs, entries, banks };
}

// ============================================================================
// LPF / PRF Parser
// ============================================================================

function parseLpfStatements(text) {
  const statements = [];
  const len = text.length;
  let i = 0;
  let tokens = [];
  let stmtStart = -1;

  while (i < len) {
    const ch = text.charCodeAt(i);
    if (isSpace(ch)) { i++; continue; }

    // # line comment
    if (ch === 35) {
      while (i < len && !isLineBreak(text.charCodeAt(i))) i++;
      continue;
    }
    // // line comment
    if (ch === 47 && i + 1 < len && text.charCodeAt(i + 1) === 47) {
      i += 2;
      while (i < len && !isLineBreak(text.charCodeAt(i))) i++;
      continue;
    }
    // /* ... */ block comment
    if (ch === 47 && i + 1 < len && text.charCodeAt(i + 1) === 42) {
      const close = text.indexOf('*/', i + 2);
      i = close === -1 ? len : close + 2;
      continue;
    }
    // Statement terminator ;
    if (ch === 59) {
      if (tokens.length) {
        statements.push({ tokens, start: stmtStart, end: i + 1 });
        tokens = [];
        stmtStart = -1;
      }
      i++;
      continue;
    }

    if (stmtStart === -1) stmtStart = i;

    // Quoted string
    if (ch === 34) {
      const start = i + 1;
      i++;
      while (i < len) {
        const c = text.charCodeAt(i);
        if (c === 92) { i += i + 1 < len ? 2 : 1; continue; }
        if (c === 34) break;
        i++;
      }
      const contentEnd = i;
      if (i < len && text.charCodeAt(i) === 34) i++;
      tokens.push({
        quoted: true,
        start,
        end: contentEnd,
        value: text.slice(start, contentEnd),
      });
      continue;
    }

    // Bareword (stop at whitespace, ;, comment start)
    const start = i;
    while (i < len) {
      const c = text.charCodeAt(i);
      if (isSpace(c) || c === 59 || c === 35 || c === 34) break;
      if (c === 47 && i + 1 < len && (text.charCodeAt(i + 1) === 47 || text.charCodeAt(i + 1) === 42)) break;
      i++;
    }
    if (i === start) { i++; continue; }
    tokens.push({
      quoted: false,
      start,
      end: i,
      value: text.slice(start, i),
    });
  }

  if (tokens.length) {
    statements.push({ tokens, start: stmtStart, end: tokens[tokens.length - 1].end });
  }
  return statements;
}

function parseLpf(filePath, text) {
  const kind = 'lpf';
  const portRefs = [];
  const entries = [];
  const banks = new Map();
  const statements = parseLpfStatements(text);

  for (const stmt of statements) {
    const { tokens, start, end } = stmt;
    const raw = text.slice(start, end);
    const w0 = (tokens[0]?.value || '').toUpperCase();
    const w1 = (tokens[1]?.value || '').toUpperCase();

    // LOCATE COMP "<port>" SITE "<pin>" ;
    if (w0 === 'LOCATE' && w1 === 'COMP' && tokens.length >= 5) {
      const portTok = tokens[2];
      const w3 = (tokens[3]?.value || '').toUpperCase();
      const pinTok = tokens[4];
      if (!portTok?.value || w3 !== 'SITE' || !pinTok?.value) continue;
      portRefs.push(makePortRef(portTok.value, portTok.start, portTok.end, start, end, filePath, kind));
      entries.push(makeEntry({
        type: 'pin',
        port: portTok.value,
        pin: pinTok.value,
        filePath,
        start: portTok.start,
        end: portTok.end,
        statementStart: start,
        statementEnd: end,
        raw,
      }));
      continue;
    }

    // IOBUF PORT "<port>" IO_TYPE=LVCMOS33 PULLMODE=UP ... ;
    if (w0 === 'IOBUF' && w1 === 'PORT' && tokens.length >= 3) {
      const portTok = tokens[2];
      if (!portTok?.value) continue;
      let iostd = '';
      const attrs = {};
      for (let i = 3; i < tokens.length; i++) {
        const tok = tokens[i].value;
        const eqIdx = tok.indexOf('=');
        let k = '';
        let v = '';
        if (eqIdx > 0 && eqIdx < tok.length - 1) {
          k = tok.slice(0, eqIdx).trim().toUpperCase();
          v = tok.slice(eqIdx + 1).trim();
        } else if (eqIdx === tok.length - 1 && i + 1 < tokens.length) {
          k = tok.slice(0, eqIdx).trim().toUpperCase();
          v = tokens[++i].value.trim();
        } else if (i + 2 < tokens.length && tokens[i + 1].value === '=') {
          k = tok.trim().toUpperCase();
          v = tokens[i + 2].value.trim();
          i += 2;
        }
        if (!k || !v) continue;
        if (k === 'IO_TYPE') iostd = v;
        else attrs[k] = v;
      }
      if (!iostd && !Object.keys(attrs).length) continue;
      portRefs.push(makePortRef(portTok.value, portTok.start, portTok.end, start, end, filePath, kind));
      entries.push(makeEntry({
        type: 'io',
        port: portTok.value,
        iostd,
        attrs,
        filePath,
        start: portTok.start,
        end: portTok.end,
        statementStart: start,
        statementEnd: end,
        raw,
      }));
      continue;
    }

    // FREQUENCY PORT|NET "<port>" <num> [GHz|MHz|kHz|Hz] ... ;
    if (w0 === 'FREQUENCY' && (w1 === 'PORT' || w1 === 'NET') && tokens.length >= 4) {
      const portTok = tokens[2];
      const freqTok = tokens[3];
      if (!portTok?.value || !freqTok?.value) continue;

      let freqMHz = '';
      const inlineMatch = freqTok.value.match(/^([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(GHz|MHz|kHz|Hz)$/i);
      if (inlineMatch) {
        freqMHz = parseFrequencyValue(inlineMatch[1], inlineMatch[2]);
      } else {
        const unitTok = tokens[4]?.value || '';
        const isUnit = /^(?:GHz|MHz|kHz|Hz)$/i.test(unitTok);
        freqMHz = parseFrequencyValue(freqTok.value, isUnit ? unitTok : 'MHz');
      }
      if (!freqMHz) continue;

      portRefs.push(makePortRef(portTok.value, portTok.start, portTok.end, start, end, filePath, kind));
      entries.push(makeEntry({
        type: 'clock',
        port: portTok.value,
        freqMHz,
        filePath,
        start: portTok.start,
        end: portTok.end,
        statementStart: start,
        statementEnd: end,
        raw,
      }));
    }
  }

  return { path: filePath, kind, portRefs, entries, banks };
}

// ============================================================================
// PDC Parser
// ============================================================================

const PDC_ATTR_FLAGS = new Set([
  '-res_pull', '-pull', '-pullup', '-pulldown', '-drive', '-out_drive',
  '-slew', '-slew_rate', '-fixed', '-schmitt_trigger', '-odt', '-vref',
  '-diff_term', '-on_die_term', '-clamping_diode', '-hys', '-iob_state',
]);

function extractSinglePortFromPdcWord(text, word) {
  if (!word) return null;
  if (word.kind === 'quoted' || word.kind === 'braced') {
    const [s, e] = trimSpan(text, word.contentStart, word.contentEnd);
    if (e <= s) return null;
    return { name: text.slice(s, e), start: s, end: e };
  }
  const name = word.value.trim();
  if (!name) return null;
  return { name, start: word.start, end: word.end };
}

function parsePdc(filePath, text) {
  const kind = 'pdc';
  const portRefs = [];
  const entries = [];
  const banks = new Map();
  const commands = parseTclCommands(text, 0, text.length);

  for (const cmd of commands) {
    const raw = text.slice(cmd.start, cmd.end);
    const head = (cmd.words[0]?.value || '').toLowerCase();

    if (head === 'set_io') {
      let portTok = null;
      let pin = '';
      let iostd = '';
      let bank = '';
      const attrs = {};
      let positionalUsed = false;

      for (let i = 1; i < cmd.words.length; i++) {
        const w = cmd.words[i];
        const lower = w.value.toLowerCase();
        if (w.kind === 'bare' && lower.startsWith('-') && lower.length > 1) {
          const valWord = cmd.words[i + 1];
          const hasVal = valWord && !(valWord.kind === 'bare' && valWord.value.startsWith('-') && valWord.value.length > 1);
          if (lower === '-port_name' && hasVal) {
            portTok = extractSinglePortFromPdcWord(text, valWord);
            i++;
          } else if ((lower === '-pinname' || lower === '-pin_name') && hasVal) {
            pin = stripOuterDelims(valWord);
            i++;
          } else if ((lower === '-iostd' || lower === '-io_std') && hasVal) {
            iostd = stripOuterDelims(valWord);
            i++;
          } else if (lower === '-bank' && hasVal) {
            bank = stripOuterDelims(valWord);
            i++;
          } else if (PDC_ATTR_FLAGS.has(lower) && hasVal) {
            attrs[lower.slice(1).toUpperCase()] = stripOuterDelims(valWord);
            i++;
          } else if (hasVal) {
            // Skip unknown flag + its value
            i++;
          }
          continue;
        }
        if (!portTok && !positionalUsed) {
          portTok = extractSinglePortFromPdcWord(text, w);
          positionalUsed = true;
        }
      }

      if (!portTok || !portTok.name) continue;
      const entryType = pin ? 'pin' : (iostd || Object.keys(attrs).length ? 'io' : 'ref');
      portRefs.push(makePortRef(portTok.name, portTok.start, portTok.end, cmd.start, cmd.end, filePath, kind));
      entries.push(makeEntry({
        type: entryType,
        port: portTok.name,
        pin,
        iostd,
        bank,
        attrs,
        filePath,
        start: portTok.start,
        end: portTok.end,
        statementStart: cmd.start,
        statementEnd: cmd.end,
        raw,
      }));
      continue;
    }

    if (head === 'set_iobank') {
      let bankName = '';
      let vcci = '';
      let vref = '';
      let iostd = '';
      let fixed = '';
      const attrs = {};
      for (let i = 1; i < cmd.words.length; i++) {
        const w = cmd.words[i];
        const lower = w.value.toLowerCase();
        if (w.kind === 'bare' && lower.startsWith('-') && lower.length > 1) {
          const valWord = cmd.words[i + 1];
          const hasVal = valWord && !(valWord.kind === 'bare' && valWord.value.startsWith('-') && valWord.value.length > 1);
          if ((lower === '-bank_name' || lower === '-bank') && hasVal) {
            bankName = stripOuterDelims(valWord);
            i++;
          } else if (lower === '-vcci' && hasVal) {
            vcci = stripOuterDelims(valWord);
            i++;
          } else if (lower === '-vref' && hasVal) {
            vref = stripOuterDelims(valWord);
            i++;
          } else if ((lower === '-iostd' || lower === '-io_std') && hasVal) {
            iostd = stripOuterDelims(valWord);
            i++;
          } else if (lower === '-fixed' && hasVal) {
            fixed = stripOuterDelims(valWord);
            i++;
          } else if (hasVal) {
            attrs[lower.slice(1).toUpperCase()] = stripOuterDelims(valWord);
            i++;
          }
          continue;
        }
        if (!bankName) bankName = stripOuterDelims(w);
      }
      if (bankName) {
        banks.set(bankName, {
          name: bankName,
          vcci,
          vref,
          iostd,
          fixed,
          attrs,
          path: filePath,
          statementStart: cmd.start,
          statementEnd: cmd.end,
          raw,
        });
      }
    }
  }

  return { path: filePath, kind, portRefs, entries, banks };
}

// ============================================================================
// Public parse entry point
// ============================================================================

function parseConstraintFile(filePath, text) {
  const safePath = String(filePath || '');
  const safeText = typeof text === 'string' ? text : String(text || '');
  const kind = constraintKind(safePath);
  if (kind === 'lpf') return parseLpf(safePath, safeText);
  if (kind === 'pdc') return parsePdc(safePath, safeText);
  if (kind === 'qsf') return parseQsfConstraints(safeText, safePath);
  if (kind === 'cst') return parseCstConstraints(safeText, safePath);
  return parseXdcOrSdc(safePath, safeText, kind);
}

// ============================================================================
// ConstraintIndex
// ============================================================================

function busIndexSortValue(indexText) {
  const m = String(indexText || '').match(/^\[(\d+)\]$/);
  return m ? Number(m[1]) : Number.POSITIVE_INFINITY;
}

class ConstraintIndex {
  constructor() {
    this._files = new Map();
    this._dirty = true;
    this._entriesByExact = new Map();
    this._entriesByLower = new Map();
  }

  get size() {
    return this._files.size;
  }

  update(filePath, text) {
    if (!filePath || !isConstraintFile(filePath)) return null;
    if (text == null) {
      this.remove(filePath);
      return null;
    }
    const parsed = parseConstraintFile(filePath, text);
    this._files.set(fileKey(filePath), parsed);
    this._dirty = true;
    return parsed;
  }

  updateBatch(entries) {
    if (!entries) return;
    for (const item of entries) {
      const filePath = Array.isArray(item) ? item[0] : item?.path;
      const text = Array.isArray(item) ? item[1] : item?.text;
      if (!filePath || !isConstraintFile(filePath)) continue;
      if (text == null) this._files.delete(fileKey(filePath));
      else this._files.set(fileKey(filePath), parseConstraintFile(filePath, text));
    }
    this._dirty = true;
  }

  remove(filePath) {
    if (!filePath) return;
    if (this._files.delete(fileKey(filePath))) this._dirty = true;
  }

  clear() {
    this._files.clear();
    this._entriesByExact.clear();
    this._entriesByLower.clear();
    this._dirty = false;
  }

  _rebuildIfNeeded() {
    if (!this._dirty) return;
    this._entriesByExact.clear();
    this._entriesByLower.clear();
    for (const parsed of this._files.values()) {
      for (const entry of parsed.entries) {
        const base = entry.baseName;
        if (!base) continue;
        let exactList = this._entriesByExact.get(base);
        if (!exactList) { exactList = []; this._entriesByExact.set(base, exactList); }
        exactList.push(entry);

        const lower = base.toLowerCase();
        let lowerList = this._entriesByLower.get(lower);
        if (!lowerList) { lowerList = []; this._entriesByLower.set(lower, lowerList); }
        lowerList.push(entry);
      }
    }
    this._dirty = false;
  }

  portReferenceAt(filePath, offset) {
    if (!filePath || !Number.isFinite(offset)) return undefined;
    const parsed = this._files.get(fileKey(filePath));
    if (!parsed) return undefined;
    let best;
    for (const ref of parsed.portRefs) {
      if (offset >= ref.start && offset <= ref.end) {
        if (!best || (ref.end - ref.start) < (best.end - best.start)) {
          best = ref;
        }
      }
    }
    return best;
  }

  constraintsForPort(portName, options = {}) {
    if (!portName) return null;
    this._rebuildIfNeeded();
    const caseInsensitive = !!options.caseInsensitive;
    const matched = caseInsensitive
      ? this._entriesByLower.get(String(portName).toLowerCase())
      : this._entriesByExact.get(String(portName));
    if (!matched || !matched.length) return null;

    const pins = [];
    const pinSeen = new Set();
    const iostds = [];
    const iostdSeen = new Set();
    const clocks = [];
    const clockSeen = new Set();
    const delays = [];
    const delaySeen = new Set();
    const attrs = [];
    const attrSeen = new Set();

    for (const entry of matched) {
      if (entry.pin) {
        const pk = `${entry.pin}\u0000${entry.indexText}\u0000${entry.path}\u0000${entry.start}`;
        if (!pinSeen.has(pk)) {
          pinSeen.add(pk);
          pins.push({
            pin: entry.pin,
            indexText: entry.indexText,
            path: entry.path,
            start: entry.start,
            end: entry.end,
          });
        }
      }
      if (entry.iostd && !iostdSeen.has(entry.iostd)) {
        iostdSeen.add(entry.iostd);
        iostds.push(entry.iostd);
      }
      if (entry.type === 'clock' || entry.period || entry.freqMHz) {
        const ck = `${entry.period}\u0000${entry.freqMHz}\u0000${entry.clockName}\u0000${entry.path}\u0000${entry.start}`;
        if (!clockSeen.has(ck)) {
          clockSeen.add(ck);
          clocks.push({
            period: entry.period,
            freqMHz: entry.freqMHz,
            clockName: entry.clockName,
            path: entry.path,
            start: entry.start,
            end: entry.end,
          });
        }
      }
      if (entry.type === 'delay') {
        const dk = `${entry.delayKind}\u0000${entry.delay}\u0000${entry.clockName}\u0000${entry.path}\u0000${entry.start}`;
        if (!delaySeen.has(dk)) {
          delaySeen.add(dk);
          delays.push({
            delayKind: entry.delayKind,
            delay: entry.delay,
            clockName: entry.clockName,
            path: entry.path,
            start: entry.start,
            end: entry.end,
          });
        }
      }
      if (entry.attrs) {
        for (const [key, value] of Object.entries(entry.attrs)) {
          if (value === '' || value == null) continue;
          const ak = `${key}\u0000${value}`;
          if (!attrSeen.has(ak)) {
            attrSeen.add(ak);
            attrs.push({ key, value: String(value) });
          }
        }
      }
    }

    if (pins.length > 1 && pins.every(p => /^\[\d+\]$/.test(p.indexText))) {
      pins.sort((a, b) => busIndexSortValue(a.indexText) - busIndexSortValue(b.indexText));
    }

    return {
      port: portName,
      pins,
      iostds,
      clocks,
      delays,
      attrs,
      entries: matched.slice(),
    };
  }
}

// ============================================================================
// Formatting helpers
// ============================================================================

function formatConstraintSummary(info) {
  if (!info) return '';
  const parts = [];

  const pins = Array.isArray(info.pins) ? info.pins : [];
  if (pins.length === 1) {
    const p = pins[0];
    parts.push(p.indexText ? `Pin ${p.indexText} ${p.pin}` : `Pin ${p.pin}`);
  } else if (pins.length > 1 && pins.length <= 4) {
    const items = pins.map(p => (p.indexText ? `${p.indexText} ${p.pin}` : p.pin));
    parts.push(`Pins: ${items.join(', ')}`);
  } else if (pins.length > 4) {
    const shown = pins.slice(0, 4).map(p => (p.indexText ? `${p.indexText} ${p.pin}` : p.pin));
    parts.push(`Pins: ${shown.join(', ')} (+${pins.length - 4})`);
  }

  const iostds = Array.isArray(info.iostds) ? info.iostds.filter(Boolean) : [];
  if (iostds.length) {
    parts.push(iostds.join('/'));
  }

  const clocks = Array.isArray(info.clocks) ? info.clocks : [];
  const clockLabels = [];
  for (const c of clocks) {
    const label = c.freqMHz || c.period || c.clockName;
    if (label && !clockLabels.includes(label)) clockLabels.push(label);
  }
  if (clockLabels.length) {
    parts.push(clockLabels.join('/'));
  }

  if (!parts.length) {
    const delays = Array.isArray(info.delays) ? info.delays : [];
    const delayLabels = [];
    for (const d of delays) {
      const k = d.delayKind === 'input' ? 'in' : d.delayKind === 'output' ? 'out' : (d.delayKind || 'delay');
      const label = d.delay ? `${k} ${d.delay} ns` : k;
      if (!delayLabels.includes(label)) delayLabels.push(label);
      if (delayLabels.length >= 2) break;
    }
    if (delayLabels.length) parts.push(delayLabels.join(' · '));
  }

  if (!parts.length && Array.isArray(info.attrs) && info.attrs.length) {
    parts.push(info.attrs.slice(0, 2).map(a => `${a.key}=${a.value}`).join(' · '));
  }

  return parts.join(' · ');
}

function formatConstraintMarkdown(info, formatLocation) {
  if (!info) return '';
  const pins = Array.isArray(info.pins) ? info.pins : [];
  const iostds = Array.isArray(info.iostds) ? info.iostds.filter(Boolean) : [];
  const clocks = Array.isArray(info.clocks) ? info.clocks : [];
  const delays = Array.isArray(info.delays) ? info.delays : [];
  const attrs = Array.isArray(info.attrs) ? info.attrs : [];

  if (!pins.length && !iostds.length && !clocks.length && !delays.length && !attrs.length) {
    return '';
  }

  const locSuffix = item => {
    if (typeof formatLocation !== 'function') return '';
    const loc = formatLocation(item);
    return loc ? ` (${loc})` : '';
  };

  const lines = ['**管脚与时序约束**', ''];

  if (pins.length === 1) {
    const p = pins[0];
    const label = p.indexText ? `\`${p.indexText}\` \`${p.pin}\`` : `\`${p.pin}\``;
    lines.push(`- 管脚：${label}${locSuffix(p)}`);
  } else if (pins.length > 1) {
    lines.push(`- 管脚（共 ${pins.length} 项）：`);
    const shown = pins.slice(0, 8);
    for (const p of shown) {
      const label = p.indexText ? `\`${p.indexText}\` \`${p.pin}\`` : `\`${p.pin}\``;
      lines.push(`  - ${label}${locSuffix(p)}`);
    }
    if (pins.length > 8) {
      lines.push(`  - (+${pins.length - 8})`);
    }
  }

  if (iostds.length) {
    lines.push(`- IO 标准：${iostds.map(s => `\`${s}\``).join(' / ')}`);
  }

  for (const c of clocks) {
    const parts = [];
    if (c.clockName) parts.push(`\`${c.clockName}\``);
    const periodText = c.period ? (/[a-zA-Z]/.test(c.period) ? c.period : `${c.period} ns`) : '';
    if (periodText && c.freqMHz) parts.push(`\`${periodText}\` (\`${c.freqMHz}\`)`);
    else if (periodText) parts.push(`\`${periodText}\``);
    else if (c.freqMHz) parts.push(`\`${c.freqMHz}\``);
    if (parts.length) lines.push(`- 时钟：${parts.join(' ')}${locSuffix(c)}`);
  }

  for (const d of delays) {
    const kindLabel = d.delayKind === 'input'
      ? 'input delay'
      : d.delayKind === 'output'
        ? 'output delay'
        : d.delayKind === 'max'
          ? 'max delay'
          : d.delayKind === 'min'
            ? 'min delay'
            : 'delay';
    const parts = [kindLabel];
    if (d.delay) parts.push(`\`${/[a-zA-Z]/.test(d.delay) ? d.delay : `${d.delay} ns`}\``);
    if (d.clockName) parts.push(`(clock \`${d.clockName}\`)`);
    lines.push(`- 时序：${parts.join(' ')}${locSuffix(d)}`);
  }

  if (attrs.length) {
    lines.push(`- 属性：${attrs.map(a => `\`${a.key}=${a.value}\``).join(' · ')}`);
  }

  return lines.join('\n');
}

module.exports = {
  isConstraintFile,
  parseConstraintFile,
  ConstraintIndex,
  formatConstraintSummary,
  formatConstraintMarkdown,
};
