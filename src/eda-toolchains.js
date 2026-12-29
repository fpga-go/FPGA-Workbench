'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { XMLParser, XMLValidator } = require('fast-xml-parser');
const { readSource } = require('./encoding');
const { inferTopFromSources } = require('./top-scanner');
const {
  isIpDescriptorFile,
  shouldSkipIpSubdir,
  filterIpArtifacts,
} = require('./ip-filter');

const HDL_EXTENSIONS = new Set(['.v', '.sv', '.vh', '.svh', '.vhd', '.vhdl']);
const falseLike = value => /^(0|false|no|off)$/i.test(String(value ?? '').trim());
const toArray = value => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);
const pathKey = (value, isWin = process.platform === 'win32') => (isWin ? String(value || '').toLowerCase() : String(value || ''));

function uniquePaths(values, isWin = process.platform === 'win32') {
  const seen = new Map();
  for (const val of values) {
    if (!val) continue;
    const k = pathKey(val, isWin);
    if (!seen.has(k)) seen.set(k, val);
  }
  return [...seen.values()];
}

function isWindowsStylePath(p) {
  return /^[A-Za-z]:[\\/]/.test(String(p || '')) || /^\\\\/.test(String(p || ''));
}

function getPathApi(refPath, platform = process.platform) {
  return platform === 'win32' || isWindowsStylePath(refPath) ? path.win32 : path.posix;
}

async function isRegularFile(filePath, fsApi = fs) {
  try {
    return (await fsApi.stat(filePath)).isFile();
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR' || err.code === 'EACCES' || err.code === 'EPERM')) {
      return false;
    }
    return false;
  }
}

async function isDirectory(dirPath, fsApi = fs) {
  try {
    return (await fsApi.stat(dirPath)).isDirectory();
  } catch {
    return false;
  }
}

function inferredFileType(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  return ({
    '.v': 'Verilog',
    '.vh': 'Verilog Header',
    '.sv': 'SystemVerilog',
    '.svh': 'SystemVerilog Header',
    '.vhd': 'VHDL',
    '.vhdl': 'VHDL',
    '.qsf': 'QSF',
    '.qip': 'IP',
    '.ip': 'IP',
    '.qsys': 'IP',
    '.sip': 'IP',
    '.cst': 'CST',
    '.sdc': 'SDC',
    '.xdc': 'XDC',
    '.lpf': 'LPF',
    '.pdc': 'PDC',
    '.ipc': 'IP',
    '.mod': 'IP',
  })[ext] || 'File';
}

// ============================================================================
// Line/column & port helper utilities
// ============================================================================

function buildLineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 10) {
      starts.push(i + 1);
    } else if (ch === 13) {
      if (i + 1 < text.length && text.charCodeAt(i + 1) === 10) i++;
      starts.push(i + 1);
    }
  }
  return starts;
}

function offsetToPosition(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lineStarts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  const line = Math.max(0, hi);
  return { line, character: Math.max(0, offset - lineStarts[line]) };
}

function splitPortSpec(rawName) {
  const name = String(rawName || '').trim();
  const bitMatch = name.match(/^(.+?)\[(\d+|\*)\]$/);
  if (bitMatch) {
    return {
      name,
      baseName: bitMatch[1],
      indexText: `[${bitMatch[2]}]`,
      bitIndex: bitMatch[2] === '*' ? null : Number(bitMatch[2]),
    };
  }
  const bracketIdx = name.indexOf('[');
  if (bracketIdx > 0 && name.endsWith(']')) {
    return {
      name,
      baseName: name.slice(0, bracketIdx),
      indexText: name.slice(bracketIdx),
      bitIndex: null,
    };
  }
  return { name, baseName: name, indexText: '', bitIndex: null };
}

function trimSpan(text, start, end) {
  let s = start;
  let e = end;
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  return [s, e];
}

function makeRichPortRef(name, start, end, statementStart, statementEnd, filePath, kind, lineStarts) {
  const parts = splitPortSpec(name);
  const pos = offsetToPosition(lineStarts, start);
  return {
    name: parts.name,
    baseName: parts.baseName,
    portName: parts.baseName,
    indexText: parts.indexText,
    bitIndex: parts.bitIndex,
    start,
    end,
    offset: start,
    endOffset: end,
    line: pos.line,
    character: pos.character,
    statementStart,
    statementEnd,
    path: filePath,
    kind,
  };
}

function makeConstraintEntry({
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
  const parts = splitPortSpec(port);
  return {
    type,
    port: parts.name,
    baseName: parts.baseName,
    indexText: parts.indexText,
    bitIndex: parts.bitIndex,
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

function normalizeConstraintArgs(arg0, arg1, expectedExtRe, argCount) {
  if (
    argCount >= 2 &&
    typeof arg0 === 'string' &&
    !/[\r\n]/.test(arg0) &&
    expectedExtRe.test(arg0.trim()) &&
    !expectedExtRe.test(String(arg1 ?? '').trim())
  ) {
    return {
      text: typeof arg1 === 'string' ? arg1 : String(arg1 ?? ''),
      filePath: arg0,
    };
  }
  return {
    text: typeof arg0 === 'string' ? arg0 : String(arg0 ?? ''),
    filePath: typeof arg1 === 'string' ? arg1 : String(arg1 ?? ''),
  };
}

// ============================================================================
// Offset-preserving Tcl / QSF Lexer
// ============================================================================

function isLineBreakCode(ch) {
  return ch === 10 || ch === 13;
}

function isHorizontalSpaceCode(ch) {
  return ch === 32 || ch === 9 || ch === 11 || ch === 12;
}

function skipLineBreakAt(text, pos, end) {
  if (pos < end && text.charCodeAt(pos) === 13) {
    pos++;
    if (pos < end && text.charCodeAt(pos) === 10) pos++;
    return pos;
  }
  if (pos < end && text.charCodeAt(pos) === 10) return pos + 1;
  return pos;
}

function isBackslashNewline(text, pos, end) {
  return pos + 1 < end && text.charCodeAt(pos) === 92 && isLineBreakCode(text.charCodeAt(pos + 1));
}

function skipBackslashNewline(text, pos, end) {
  let p = skipLineBreakAt(text, pos + 1, end);
  while (p < end && isHorizontalSpaceCode(text.charCodeAt(p))) p++;
  return p;
}

function unescapeTclQuoted(str) {
  if (str.indexOf('\\') === -1) return str;
  return str.replace(/\\(\r\n|\r|\n)|\\(.)/g, (_, nl, ch) => (nl ? ' ' : ch));
}

function scanQuotedWord(text, start, end) {
  let i = start + 1;
  while (i < end) {
    const ch = text.charCodeAt(i);
    if (ch === 92) {
      i += i + 1 < end ? 2 : 1;
      continue;
    }
    if (ch === 34) {
      return {
        kind: 'quoted',
        start,
        end: i + 1,
        contentStart: start + 1,
        contentEnd: i,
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
    value: unescapeTclQuoted(text.slice(start + 1, end)),
    raw: text.slice(start, end),
  };
}

function scanBracedWord(text, start, end) {
  let i = start + 1;
  let depth = 1;
  while (i < end) {
    const ch = text.charCodeAt(i);
    if (ch === 92) {
      i += i + 1 < end ? 2 : 1;
      continue;
    }
    if (ch === 123) depth++;
    else if (ch === 125) {
      depth--;
      if (depth === 0) {
        return {
          kind: 'braced',
          start,
          end: i + 1,
          contentStart: start + 1,
          contentEnd: i,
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
    value: text.slice(start + 1, end),
    raw: text.slice(start, end),
  };
}

function scanBracketWord(text, start, end) {
  let i = start + 1;
  let depth = 1;
  while (i < end) {
    const ch = text.charCodeAt(i);
    if (ch === 92) {
      i += i + 1 < end ? 2 : 1;
      continue;
    }
    if (ch === 34) {
      i = scanQuotedWord(text, i, end).end;
      continue;
    }
    if (ch === 123) {
      i = scanBracedWord(text, i, end).end;
      continue;
    }
    if (ch === 91) {
      depth++;
      i++;
      continue;
    }
    if (ch === 93) {
      depth--;
      if (depth === 0) {
        return {
          kind: 'bracket',
          start,
          end: i + 1,
          contentStart: start + 1,
          contentEnd: i,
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
    value: text.slice(start + 1, end),
    raw: text.slice(start, end),
  };
}

function scanQsfWord(text, start, end) {
  const first = text.charCodeAt(start);
  if (first === 34) return scanQuotedWord(text, start, end);
  if (first === 123) return scanBracedWord(text, start, end);
  if (first === 91) return scanBracketWord(text, start, end);

  let i = start;
  while (i < end) {
    const ch = text.charCodeAt(i);
    if (isBackslashNewline(text, i, end)) break;
    if (ch === 92) {
      i += i + 1 < end ? 2 : 1;
      continue;
    }
    if (isHorizontalSpaceCode(ch) || isLineBreakCode(ch) || ch === 59) break;
    if (ch === 91) {
      i = scanBracketWord(text, i, end).end;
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
    value: raw,
    raw,
  };
}

function parseQsfCommands(text, start = 0, end = text.length) {
  const commands = [];
  let i = start;
  if (i === 0 && text.charCodeAt(0) === 0xFEFF) i = 1;

  while (i < end) {
    while (i < end) {
      const ch = text.charCodeAt(i);
      if (isHorizontalSpaceCode(ch) || isLineBreakCode(ch) || ch === 59) {
        i++;
        continue;
      }
      if (isBackslashNewline(text, i, end)) {
        i = skipBackslashNewline(text, i, end);
        continue;
      }
      break;
    }
    if (i >= end) break;

    if (text.charCodeAt(i) === 35) { // '#' comment
      while (i < end) {
        if (isBackslashNewline(text, i, end)) {
          i = skipBackslashNewline(text, i, end);
          continue;
        }
        if (isLineBreakCode(text.charCodeAt(i))) {
          i = skipLineBreakAt(text, i, end);
          break;
        }
        i++;
      }
      continue;
    }

    const words = [];
    const cmdStart = i;
    let cmdEnd = i;
    while (i < end) {
      while (i < end) {
        if (isHorizontalSpaceCode(text.charCodeAt(i))) {
          i++;
          continue;
        }
        if (isBackslashNewline(text, i, end)) {
          i = skipBackslashNewline(text, i, end);
          continue;
        }
        break;
      }
      if (i >= end) break;
      const ch = text.charCodeAt(i);
      if (isLineBreakCode(ch) || ch === 59) {
        i++;
        break;
      }
      // Trailing '#' comment after whitespace in QSF lines
      if (ch === 35) {
        while (i < end && !isLineBreakCode(text.charCodeAt(i))) {
          if (isBackslashNewline(text, i, end)) {
            i = skipBackslashNewline(text, i, end);
            continue;
          }
          i++;
        }
        break;
      }
      const w = scanQsfWord(text, i, end);
      if (w.end <= i) {
        i++;
        continue;
      }
      words.push(w);
      cmdEnd = w.end;
      i = w.end;
    }
    if (words.length) {
      commands.push({ words, start: cmdStart, end: cmdEnd });
    }
  }
  return commands;
}

function extractPortTokenSpan(text, word) {
  if (!word) return null;
  if (word.kind === 'quoted' || word.kind === 'braced') {
    const [s, e] = trimSpan(text, word.contentStart, word.contentEnd);
    if (e <= s) return null;
    return { name: text.slice(s, e), start: s, end: e };
  }
  const [s, e] = trimSpan(text, word.start, word.end);
  if (e <= s) return null;
  return { name: text.slice(s, e), start: s, end: e };
}

function isTopLevelPortCandidate(portName) {
  if (!portName) return false;
  // Exclude Quartus hierarchy paths ("u_sub|sig"), root partition "|", or bare wildcards "*"
  if (portName === '|' || portName === '*' || portName.includes('|')) return false;
  if (/^[*?]+$/.test(portName)) return false;
  return true;
}

const QSF_VALUE_FLAGS = new Set([
  '-name', '-to', '-from', '-section_id', '-library', '-entity', '-tag', '-comment', '-target',
]);
const QSF_BOOL_FLAGS = new Set(['-disable', '-remove', '-fall', '-rise']);

function parseQsfAssignmentArgs(words) {
  const flags = {};
  const boolFlags = new Set();
  const positional = [];

  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    const lower = w.value.toLowerCase();
    if (w.kind === 'bare' && lower.startsWith('-') && lower.length > 1) {
      if (QSF_BOOL_FLAGS.has(lower)) {
        boolFlags.add(lower);
        continue;
      }
      if (QSF_VALUE_FLAGS.has(lower) && i + 1 < words.length) {
        flags[lower] = words[++i];
        continue;
      }
      if (i + 1 < words.length && !(words[i + 1].kind === 'bare' && words[i + 1].value.startsWith('-'))) {
        flags[lower] = words[++i];
        continue;
      }
      boolFlags.add(lower);
      continue;
    }
    positional.push(w);
  }
  return { flags, boolFlags, positional };
}

// ============================================================================
// 1. Quartus .qsf Constraint Parser
// ============================================================================

function parseQsfConstraints(rawText, rawFilePath = '') {
  const { text, filePath } = normalizeConstraintArgs(rawText, rawFilePath, /\.qsf$/i, arguments.length);
  const kind = 'qsf';
  const lineStarts = buildLineStarts(text);
  const portRefs = [];
  const entries = [];
  const banks = new Map();
  const clocks = [];
  const mergedPins = new Map();

  const getOrCreateMergedPin = (portTok, stmtStart, stmtEnd) => {
    let item = mergedPins.get(portTok.name);
    if (!item) {
      const parts = splitPortSpec(portTok.name);
      const pos = offsetToPosition(lineStarts, portTok.start);
      item = {
        port: parts.name,
        portName: parts.baseName,
        baseName: parts.baseName,
        indexText: parts.indexText,
        bitIndex: parts.bitIndex,
        pin: '',
        iostd: '',
        iostandard: '',
        drive: '',
        pull: '',
        slew: '',
        bank: '',
        attrs: {},
        path: filePath,
        start: portTok.start,
        end: portTok.end,
        offset: portTok.start,
        endOffset: portTok.end,
        line: pos.line,
        character: pos.character,
        statementStart: stmtStart,
        statementEnd: stmtEnd,
      };
      mergedPins.set(portTok.name, item);
    }
    return item;
  };

  const commands = parseQsfCommands(text);
  for (const cmd of commands) {
    const head = (cmd.words[0]?.value || '').toLowerCase();
    if (head !== 'set_location_assignment' && head !== 'set_instance_assignment') continue;

    const { flags, boolFlags, positional } = parseQsfAssignmentArgs(cmd.words);
    if (boolFlags.has('-disable') || boolFlags.has('-remove')) continue;

    const toWord = flags['-to'];
    if (!toWord) continue;
    const portTok = extractPortTokenSpan(text, toWord);
    if (!portTok || !isTopLevelPortCandidate(portTok.name)) continue;

    const raw = text.slice(cmd.start, cmd.end);

    if (head === 'set_location_assignment') {
      const locRaw = String(positional[0]?.value || '').trim();
      if (!locRaw) continue;

      let pin = '';
      let bank = '';
      if (/^PIN_(.+)$/i.test(locRaw)) {
        pin = locRaw.replace(/^PIN_/i, '');
      } else if (/^IOBANK_(.+)$/i.test(locRaw)) {
        bank = locRaw.replace(/^IOBANK_/i, '');
        pin = locRaw;
      } else if (/^[A-Za-z]{0,3}\d+[A-Za-z0-9]*$/.test(locRaw)) {
        pin = locRaw;
      } else {
        // Internal cell locations like LCCOMB_X1_Y2_N0 or PLL_1 are not external pin locations
        continue;
      }

      portRefs.push(makeRichPortRef(portTok.name, portTok.start, portTok.end, cmd.start, cmd.end, filePath, kind, lineStarts));
      entries.push(makeConstraintEntry({
        type: 'pin',
        port: portTok.name,
        pin,
        bank,
        filePath,
        start: portTok.start,
        end: portTok.end,
        statementStart: cmd.start,
        statementEnd: cmd.end,
        raw,
      }));

      const merged = getOrCreateMergedPin(portTok, cmd.start, cmd.end);
      merged.pin = pin;
      if (bank) merged.bank = bank;
      const pos = offsetToPosition(lineStarts, portTok.start);
      merged.start = portTok.start;
      merged.end = portTok.end;
      merged.offset = portTok.start;
      merged.endOffset = portTok.end;
      merged.line = pos.line;
      merged.character = pos.character;
      merged.statementStart = cmd.start;
      merged.statementEnd = cmd.end;
      continue;
    }

    if (head === 'set_instance_assignment') {
      const propName = String(flags['-name']?.value || '').trim().toUpperCase();
      const val = String(positional[0]?.value ?? '').trim();
      if (!propName || !val) continue;

      let iostd = '';
      let drive = '';
      let pull = '';
      let slew = '';
      const attrs = {};

      if (propName === 'IO_STANDARD') {
        iostd = val;
      } else if (propName === 'CURRENT_STRENGTH_NEW' || propName === 'CURRENT_STRENGTH') {
        drive = val;
        attrs[propName] = val;
      } else if (propName === 'SLEW_RATE') {
        slew = val;
        attrs.SLEW_RATE = val;
      } else if (propName === 'WEAK_PULL_UP_RESISTOR') {
        pull = /^(on|true|yes|1)$/i.test(val) ? 'UP' : /^(off|false|no|0)$/i.test(val) ? 'OFF' : val;
        attrs.WEAK_PULL_UP_RESISTOR = val;
      } else if (
        propName === 'INPUT_TERMINATION' ||
        propName === 'OUTPUT_TERMINATION' ||
        propName === 'FAST_INPUT_REGISTER' ||
        propName === 'FAST_OUTPUT_REGISTER' ||
        propName === 'IO_MAXIMUM_TOGGLE_RATE'
      ) {
        attrs[propName] = val;
      } else {
        continue;
      }

      portRefs.push(makeRichPortRef(portTok.name, portTok.start, portTok.end, cmd.start, cmd.end, filePath, kind, lineStarts));
      entries.push(makeConstraintEntry({
        type: 'io',
        port: portTok.name,
        iostd,
        attrs,
        filePath,
        start: portTok.start,
        end: portTok.end,
        statementStart: cmd.start,
        statementEnd: cmd.end,
        raw,
      }));

      const merged = getOrCreateMergedPin(portTok, cmd.start, cmd.end);
      if (iostd) {
        merged.iostd = iostd;
        merged.iostandard = iostd;
      }
      if (drive) merged.drive = drive;
      if (pull) merged.pull = pull;
      if (slew) merged.slew = slew;
      Object.assign(merged.attrs, attrs);
    }
  }

  return {
    path: filePath,
    kind,
    pins: [...mergedPins.values()],
    clocks,
    portRefs,
    entries,
    banks,
  };
}

// ============================================================================
// 2. Gowin .cst Constraint Parser
// ============================================================================

function parseCstStatements(text) {
  const statements = [];
  let tokens = [];
  let stmtStart = -1;
  let i = 0;
  const end = text.length;
  if (end > 0 && text.charCodeAt(0) === 0xFEFF) i = 1;

  while (i < end) {
    const ch = text.charCodeAt(i);
    if (isHorizontalSpaceCode(ch) || isLineBreakCode(ch)) {
      i++;
      continue;
    }
    // '//' or '#' line comment
    if ((ch === 47 && i + 1 < end && text.charCodeAt(i + 1) === 47) || ch === 35) {
      i += ch === 35 ? 1 : 2;
      while (i < end && !isLineBreakCode(text.charCodeAt(i))) i++;
      continue;
    }
    // '/* ... */' block comment
    if (ch === 47 && i + 1 < end && text.charCodeAt(i + 1) === 42) {
      const closeIdx = text.indexOf('*/', i + 2);
      i = closeIdx === -1 ? end : closeIdx + 2;
      continue;
    }
    // ';' statement terminator
    if (ch === 59) {
      if (tokens.length) {
        statements.push({ tokens, start: stmtStart, end: i + 1 });
        tokens = [];
        stmtStart = -1;
      }
      i++;
      continue;
    }
    // Double-quoted string
    if (ch === 34) {
      const tokStart = i;
      if (stmtStart === -1) stmtStart = tokStart;
      i++;
      const contentStart = i;
      while (i < end) {
        const c = text.charCodeAt(i);
        if (c === 92 && i + 1 < end) {
          i += 2;
          continue;
        }
        if (c === 34) break;
        if (isLineBreakCode(c)) break; // recover on unclosed quote at EOL
        i++;
      }
      const contentEnd = i;
      if (i < end && text.charCodeAt(i) === 34) i++;
      tokens.push({
        quoted: true,
        start: contentStart,
        end: contentEnd,
        tokenStart: tokStart,
        tokenEnd: i,
        value: text.slice(contentStart, contentEnd),
      });
      continue;
    }
    // '=' or ',' single-char punctuation tokens so spaces around '=' or ',' parse cleanly
    if (ch === 61 || ch === 44) {
      if (stmtStart === -1) stmtStart = i;
      tokens.push({
        quoted: false,
        start: i,
        end: i + 1,
        tokenStart: i,
        tokenEnd: i + 1,
        value: text[i],
      });
      i++;
      continue;
    }
    // Bare token
    const tokStart = i;
    if (stmtStart === -1) stmtStart = tokStart;
    while (i < end) {
      const c = text.charCodeAt(i);
      if (
        isHorizontalSpaceCode(c) ||
        isLineBreakCode(c) ||
        c === 59 ||
        c === 34 ||
        c === 61 ||
        c === 44 ||
        c === 35 ||
        (c === 47 && i + 1 < end && (text.charCodeAt(i + 1) === 47 || text.charCodeAt(i + 1) === 42))
      ) {
        break;
      }
      i++;
    }
    tokens.push({
      quoted: false,
      start: tokStart,
      end: i,
      tokenStart: tokStart,
      tokenEnd: i,
      value: text.slice(tokStart, i),
    });
  }

  if (tokens.length) {
    statements.push({ tokens, start: stmtStart, end: tokens[tokens.length - 1].tokenEnd });
  }
  return statements;
}

const CST_STATEMENT_HEADS = new Set(['IO_LOC', 'IO_PORT', 'INS_LOC', 'CLOCK_LOC', 'GROUP', 'NET_LOC', 'REL_LOC', 'PROHIBIT']);

function splitRecoveredCstStatements(statements) {
  // Recover gracefully when a preceding line forgot its trailing ';'
  const result = [];
  for (const stmt of statements) {
    let sliceStart = 0;
    for (let i = 1; i < stmt.tokens.length; i++) {
      const tok = stmt.tokens[i];
      if (!tok.quoted && CST_STATEMENT_HEADS.has(tok.value.toUpperCase())) {
        const sub = stmt.tokens.slice(sliceStart, i);
        if (sub.length) {
          result.push({ tokens: sub, start: sub[0].tokenStart, end: sub[sub.length - 1].tokenEnd });
        }
        sliceStart = i;
      }
    }
    const tail = stmt.tokens.slice(sliceStart);
    if (tail.length) {
      result.push({
        tokens: tail,
        start: sliceStart === 0 ? stmt.start : tail[0].tokenStart,
        end: stmt.end,
      });
    }
  }
  return result;
}

function parseCstConstraints(rawText, rawFilePath = '') {
  const { text, filePath } = normalizeConstraintArgs(rawText, rawFilePath, /\.cst$/i, arguments.length);
  const kind = 'cst';
  const lineStarts = buildLineStarts(text);
  const portRefs = [];
  const entries = [];
  const banks = new Map();
  const clocks = [];
  const mergedPins = new Map();

  const getOrCreateMergedPin = (portName, portStart, portEnd, stmtStart, stmtEnd) => {
    let item = mergedPins.get(portName);
    if (!item) {
      const parts = splitPortSpec(portName);
      const pos = offsetToPosition(lineStarts, portStart);
      item = {
        port: parts.name,
        portName: parts.baseName,
        baseName: parts.baseName,
        indexText: parts.indexText,
        bitIndex: parts.bitIndex,
        pin: '',
        iostd: '',
        iostandard: '',
        drive: '',
        pull: '',
        slew: '',
        bank: '',
        attrs: {},
        path: filePath,
        start: portStart,
        end: portEnd,
        offset: portStart,
        endOffset: portEnd,
        line: pos.line,
        character: pos.character,
        statementStart: stmtStart,
        statementEnd: stmtEnd,
      };
      mergedPins.set(portName, item);
    }
    return item;
  };

  const statements = splitRecoveredCstStatements(parseCstStatements(text));
  for (const stmt of statements) {
    const { tokens, start, end } = stmt;
    const head = (tokens[0]?.value || '').toUpperCase();
    const raw = text.slice(start, end);

    // IO_LOC "<port>" <pin>[,<pin2>] [EXCLUSIVE] ;
    if (head === 'IO_LOC' && tokens.length >= 3) {
      const portTok = tokens[1];
      const [ps, pe] = trimSpan(text, portTok.start, portTok.end);
      if (pe <= ps) continue;
      const portName = text.slice(ps, pe);

      const pinParts = [];
      let idx = 2;
      while (idx < tokens.length) {
        const val = tokens[idx].value;
        if (!tokens[idx].quoted && val.toUpperCase() === 'EXCLUSIVE') break;
        if (val === '=') break;
        if (val === ',') {
          idx++;
          continue;
        }
        pinParts.push(val.trim());
        idx++;
        if (idx < tokens.length && tokens[idx].value === ',') {
          idx++;
          continue;
        }
        break;
      }
      const pin = pinParts.filter(Boolean).join(',');
      if (!pin) continue;

      portRefs.push(makeRichPortRef(portName, ps, pe, start, end, filePath, kind, lineStarts));
      entries.push(makeConstraintEntry({
        type: 'pin',
        port: portName,
        pin,
        filePath,
        start: ps,
        end: pe,
        statementStart: start,
        statementEnd: end,
        raw,
      }));

      const merged = getOrCreateMergedPin(portName, ps, pe, start, end);
      merged.pin = pin;
      const pos = offsetToPosition(lineStarts, ps);
      merged.start = ps;
      merged.end = pe;
      merged.offset = ps;
      merged.endOffset = pe;
      merged.line = pos.line;
      merged.character = pos.character;
      merged.statementStart = start;
      merged.statementEnd = end;
      continue;
    }

    // IO_PORT "<port>" IO_TYPE=LVCMOS33 PULL_MODE=UP DRIVE=8 BANK_VCCIO=3.3 ;
    if (head === 'IO_PORT' && tokens.length >= 3) {
      const portTok = tokens[1];
      const [ps, pe] = trimSpan(text, portTok.start, portTok.end);
      if (pe <= ps) continue;
      const portName = text.slice(ps, pe);

      let iostd = '';
      let pull = '';
      let drive = '';
      let slew = '';
      let bank = '';
      const attrs = {};

      for (let i = 2; i < tokens.length; i++) {
        if (tokens[i + 1]?.value === '=' && tokens[i + 2]) {
          const k = tokens[i].value.trim().toUpperCase();
          const v = tokens[i + 2].value.trim();
          i += 2;
          if (!k || !v) continue;
          if (k === 'IO_TYPE') {
            iostd = v;
          } else {
            attrs[k] = v;
            if (k === 'PULL_MODE') pull = v;
            else if (k === 'DRIVE') drive = v;
            else if (k === 'SLEW_RATE') slew = v;
            else if (k === 'BANK_VCCIO') bank = v;
          }
        }
      }
      if (!iostd && !Object.keys(attrs).length) continue;

      portRefs.push(makeRichPortRef(portName, ps, pe, start, end, filePath, kind, lineStarts));
      entries.push(makeConstraintEntry({
        type: 'io',
        port: portName,
        iostd,
        bank,
        attrs,
        filePath,
        start: ps,
        end: pe,
        statementStart: start,
        statementEnd: end,
        raw,
      }));

      const merged = getOrCreateMergedPin(portName, ps, pe, start, end);
      if (iostd) {
        merged.iostd = iostd;
        merged.iostandard = iostd;
      }
      if (pull) merged.pull = pull;
      if (drive) merged.drive = drive;
      if (slew) merged.slew = slew;
      if (bank) merged.bank = bank;
      Object.assign(merged.attrs, attrs);
      continue;
    }

    // CLOCK_LOC "<port>" BUFG ;
    if (head === 'CLOCK_LOC' && tokens.length >= 3) {
      const portTok = tokens[1];
      const [ps, pe] = trimSpan(text, portTok.start, portTok.end);
      if (pe <= ps) continue;
      const portName = text.slice(ps, pe);
      if (portName.includes('/') || portName.includes('.')) continue;
      const bufVal = tokens[2].value.trim();
      if (!bufVal) continue;

      portRefs.push(makeRichPortRef(portName, ps, pe, start, end, filePath, kind, lineStarts));
      entries.push(makeConstraintEntry({
        type: 'io',
        port: portName,
        attrs: { CLOCK_LOC: bufVal },
        filePath,
        start: ps,
        end: pe,
        statementStart: start,
        statementEnd: end,
        raw,
      }));
    }
  }

  return {
    path: filePath,
    kind,
    pins: [...mergedPins.values()],
    clocks,
    portRefs,
    entries,
    banks,
  };
}

// ============================================================================
// 3. Quartus Project Loader (.qpf / .qsf + shallow .qip)
// ============================================================================

function parseQpfContent(text) {
  if (typeof text !== 'string' || /\0/.test(text)) {
    throw new Error('QPF 包含不支持的空字符或二进制内容。');
  }
  const revisions = [];
  let quartusVersion = '';
  let activeRevision = '';
  for (const rawLine of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z0-9_]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))\s*$/);
    if (!m) continue;
    const prop = m[1].toUpperCase();
    const val = (m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (!val) continue;
    if (prop === 'PROJECT_REVISION') revisions.push(val);
    else if (prop === 'QUARTUS_VERSION' && !quartusVersion) quartusVersion = val;
    else if ((prop === 'ACTIVE_REVISION' || prop === 'CURRENT_REVISION') && !activeRevision) activeRevision = val;
  }
  return { revisions, activeRevision, quartusVersion };
}

function resolveQuartusVarToken(token, baseDir, projectRoot) {
  return String(token || '')
    .replace(/\$\{?::quartus\(qip_path\)\}?/gi, baseDir)
    .replace(/\$\{?::quartus\((?:project_path|qsf_path)\)\}?/gi, projectRoot);
}

function expandQuartusSegment(word, baseDir, projectRoot, api) {
  if (!word) return '';
  const evalBracket = innerText => {
    const innerCmds = parseQsfCommands(innerText);
    const firstCmd = innerCmds[0];
    if (!firstCmd || !firstCmd.words.length) return '';
    if (
      firstCmd.words[0].value.toLowerCase() === 'file' &&
      (firstCmd.words[1]?.value || '').toLowerCase() === 'join'
    ) {
      const segments = [];
      for (let i = 2; i < firstCmd.words.length; i++) {
        const seg = expandQuartusSegment(firstCmd.words[i], baseDir, projectRoot, api);
        if (seg) segments.push(seg);
      }
      if (!segments.length) return baseDir;
      let acc = segments[0];
      for (let i = 1; i < segments.length; i++) {
        acc = api.join(acc, segments[i].replace(/\\/g, '/'));
      }
      return acc;
    }
    return innerText;
  };

  if (word.kind === 'bracket') {
    return resolveQuartusVarToken(evalBracket(word.value), baseDir, projectRoot).trim();
  }
  let raw = String(word.value || '').trim();
  if (word.kind === 'quoted' && raw.startsWith('[') && raw.endsWith(']')) {
    return resolveQuartusVarToken(evalBracket(raw.slice(1, -1)), baseDir, projectRoot).trim();
  }
  raw = raw.replace(/\[file\s+join\s+([^\]]+)\]/gi, (_, inner) => evalBracket(`file join ${inner}`));
  return resolveQuartusVarToken(raw, baseDir, projectRoot).trim();
}

function resolveQuartusPathExpr(word, baseDir, projectRoot) {
  if (!word) throw new Error('Quartus 文件路径为空。');
  const api = getPathApi(projectRoot);
  const resolvedStr = expandQuartusSegment(word, baseDir, projectRoot, api);
  if (!resolvedStr) throw new Error('Quartus 文件路径为空。');
  if (/[\0\r\n]/.test(resolvedStr)) {
    throw new Error(`Quartus 路径包含不支持的控制字符：${JSON.stringify(resolvedStr)}`);
  }
  if (resolvedStr.includes('$') || resolvedStr.includes('[')) {
    throw new Error(`无法静态解析 Quartus 路径表达式：${word.raw}`);
  }
  const normalized = resolvedStr.replace(/\\/g, '/');
  if (/^[A-Za-z]:[^/]/.test(normalized)) {
    throw new Error(`不支持依赖当前盘目录的相对路径：${resolvedStr}`);
  }
  return api.resolve(baseDir, normalized);
}

async function findSiblingQpf(qsfPath, fsApi = fs) {
  const dir = path.dirname(qsfPath);
  const qsfStem = path.basename(qsfPath, path.extname(qsfPath));
  const sameStem = path.join(dir, `${qsfStem}.qpf`);
  if (await isRegularFile(sameStem, fsApi)) return sameStem;

  let entries = [];
  try { entries = await fsApi.readdir(dir, { withFileTypes: true }); } catch { return null; }
  const qpfs = entries
    .filter(e => (typeof e === 'string' ? /\.qpf$/i.test(e) : e.isFile() && /\.qpf$/i.test(e.name)))
    .map(e => path.join(dir, typeof e === 'string' ? e : e.name))
    .sort((a, b) => a.localeCompare(b, 'en'));
  if (!qpfs.length) return null;

  for (const candidate of qpfs) {
    try {
      const txt = await readSource(candidate, 'auto');
      const parsed = parseQpfContent(txt);
      if (parsed.revisions.some(rev => rev.toLowerCase() === qsfStem.toLowerCase())) {
        return candidate;
      }
    } catch {}
  }
  return qpfs.length === 1 ? qpfs[0] : null;
}

async function collectStandaloneDirHdlFiles(rootDir, fsApi = fs) {
  const skipDirs = /^(\..*|node_modules|dist|output|test-tmp|db|incremental_db|output_files|simulation|greybox_tmp|qdb|impl)$/i;
  const discovered = [];
  const ipDescriptors = [];
  async function walk(curDir, depth) {
    if (depth > 4) return;
    let entries = [];
    try { entries = await fsApi.readdir(curDir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => String(a.name || a).localeCompare(String(b.name || b), 'en'));
    const entryNames = entries.map(e => (typeof e === 'string' ? e : e?.name || ''));
    const hasIpDescHere = entryNames.some(isIpDescriptorFile);
    for (const entry of entries) {
      const name = typeof entry === 'string' ? entry : entry.name;
      const full = path.join(curDir, name);
      const isDir = typeof entry === 'string' ? await isDirectory(full, fsApi) : entry.isDirectory();
      const isFileEntry = typeof entry === 'string' ? await isRegularFile(full, fsApi) : entry.isFile();
      if (isDir) {
        if (skipDirs.test(name)) continue;
        if (shouldSkipIpSubdir(name, { parentDir: curDir, hasIpDescriptor: hasIpDescHere, siblingNames: entryNames })) continue;
        await walk(full, depth + 1);
      } else if (isFileEntry) {
        const ext = path.extname(name).toLowerCase();
        if (isIpDescriptorFile(name)) ipDescriptors.push(full);
        else if (HDL_EXTENSIONS.has(ext) || ext === '.sdc') discovered.push(full);
      }
    }
  }
  await walk(rootDir, 0);
  const sdcFiles = discovered.filter(f => path.extname(f).toLowerCase() === '.sdc');
  const hdlCandidates = discovered.filter(f => path.extname(f).toLowerCase() !== '.sdc');
  const hdlStemDirs = new Map();
  for (const hdlPath of hdlCandidates) {
    const ext = path.extname(hdlPath);
    const stem = path.basename(hdlPath, ext).toLowerCase();
    hdlStemDirs.set(`${pathKey(path.dirname(hdlPath))}|${stem}`, hdlPath);
  }
  for (const hdlPath of hdlCandidates) {
    const ext = path.extname(hdlPath);
    const stem = path.basename(hdlPath, ext);
    const m = stem.match(/^(.+)_(?:tmp|inst|bb)$/i);
    if (m) {
      const dir = path.dirname(hdlPath);
      if (hdlStemDirs.has(`${pathKey(dir)}|${m[1].toLowerCase()}`)) {
        ipDescriptors.push(path.join(dir, `${m[1]}.ip`));
      }
    }
  }
  const filtered = filterIpArtifacts({ hdlFiles: hdlCandidates, ipDescriptorFiles: ipDescriptors });
  return [...filtered.userHdlFiles, ...filtered.ipStubPaths, ...sdcFiles];
}

const QUARTUS_SOURCE_PROPS = new Set([
  'VERILOG_FILE',
  'SYSTEMVERILOG_FILE',
  'VHDL_FILE',
  'SOURCE_FILE',
  'SDC_FILE',
  'QIP_FILE',
  'IP_FILE',
  'QSYS_FILE',
  'SIP_FILE',
]);

async function loadQuartusProject(inputPath, options = {}) {
  const fsApi = options.fsApi || fs;
  const selectedPath = path.resolve(inputPath);
  const ext = path.extname(selectedPath).toLowerCase();
  if (ext !== '.qpf' && ext !== '.qsf') {
    throw new Error(`不支持的 Quartus 工程文件扩展名：${selectedPath}`);
  }
  if (options.fileset && !['sources_1', 'constrs_1'].includes(options.fileset)) {
    throw new Error(`找不到 fileset：${options.fileset}`);
  }

  const warnings = [];
  const includeSimulation = Boolean(options.includeSimulation);
  let qpfPath = null;
  let qsfPath = null;
  let qpfVersion = '';
  let activeRevision = '';

  if (ext === '.qpf') {
    qpfPath = selectedPath;
    const qpfText = await readSource(qpfPath, options.sourceEncoding || 'auto');
    const parsedQpf = parseQpfContent(qpfText);
    qpfVersion = parsedQpf.quartusVersion;
    const qpfDir = path.dirname(qpfPath);
    const qpfStem = path.basename(qpfPath, '.qpf');
    const candidates = parsedQpf.revisions.length ? parsedQpf.revisions : [qpfStem];

    if (options.revision && candidates.includes(options.revision)) {
      activeRevision = options.revision;
    } else if (parsedQpf.activeRevision) {
      activeRevision = parsedQpf.activeRevision;
    } else {
      const existingRevs = [];
      for (const rev of candidates) {
        if (await isRegularFile(path.join(qpfDir, `${rev}.qsf`), fsApi)) existingRevs.push(rev);
      }
      if (existingRevs.length) {
        activeRevision = existingRevs[existingRevs.length - 1];
      } else {
        activeRevision = candidates[candidates.length - 1];
      }
    }
    qsfPath = path.join(qpfDir, `${activeRevision}.qsf`);
  } else {
    qsfPath = selectedPath;
    activeRevision = path.basename(qsfPath, path.extname(qsfPath));
    qpfPath = await findSiblingQpf(qsfPath, fsApi);
    if (qpfPath) {
      try {
        const qpfText = await readSource(qpfPath, options.sourceEncoding || 'auto');
        qpfVersion = parseQpfContent(qpfText).quartusVersion;
      } catch {}
    }
  }

  const projectRoot = path.dirname(qpfPath || qsfPath);
  const projectName = path.basename(qpfPath || qsfPath, path.extname(qpfPath || qsfPath));

  let qsfText = '';
  const qsfExists = await isRegularFile(qsfPath, fsApi);
  if (qsfExists) {
    qsfText = await readSource(qsfPath, options.sourceEncoding || 'auto');
    if (/\0/.test(qsfText)) throw new Error('QSF 包含不支持的空字符或二进制内容。');
  } else if (ext === '.qsf') {
    throw new Error(`找不到 QSF 文件：${qsfPath}`);
  } else {
    warnings.push(`未找到 QPF 关联的 QSF 配置文件：${qsfPath}`);
  }

  let explicitTop = '';
  let device = '';
  let family = '';
  let lastVersion = '';
  let originalVersion = '';
  const includeDirs = [];
  const defines = [];
  const files = [];
  const ipReferences = [];
  const visitedQips = new Set();
  let sawExplicitSourceAssignment = false;

  const parseAssignmentFile = async (assignFilePath, assignText, isQip = false, depth = 0) => {
    const baseDir = path.dirname(assignFilePath);
    const cmds = parseQsfCommands(assignText);
    for (const cmd of cmds) {
      const head = (cmd.words[0]?.value || '').toLowerCase();
      if (head !== 'set_global_assignment') continue;
      const { flags, boolFlags, positional } = parseQsfAssignmentArgs(cmd.words);
      if (boolFlags.has('-remove')) continue;
      const enabled = !boolFlags.has('-disable');
      const prop = String(flags['-name']?.value || '').trim().toUpperCase();
      const valWord = positional[0];
      if (!prop || !valWord) continue;
      const val = String(valWord.value || '').trim();
      const library = String(flags['-library']?.value || 'work').trim() || 'work';

      if (!isQip) {
        if (prop === 'TOP_LEVEL_ENTITY' && enabled && val) {
          explicitTop = val;
          continue;
        }
        if (prop === 'DEVICE' && enabled && val) {
          device = val;
          continue;
        }
        if (prop === 'FAMILY' && enabled && val) {
          family = val;
          continue;
        }
        if (prop === 'LAST_QUARTUS_VERSION' && enabled && val) {
          lastVersion = val;
          continue;
        }
        if (prop === 'ORIGINAL_QUARTUS_VERSION' && enabled && val) {
          originalVersion = val;
          continue;
        }
      }

      if (prop === 'SEARCH_PATH' && enabled && val) {
        try {
          includeDirs.push(resolveQuartusPathExpr(valWord, baseDir, projectRoot));
        } catch (err) {
          warnings.push(`SEARCH_PATH：${err.message}`);
        }
        continue;
      }
      if (prop === 'USER_LIBRARIES' && enabled && val) {
        for (const seg of val.split(';').map(s => s.trim()).filter(Boolean)) {
          try {
            includeDirs.push(getPathApi(projectRoot).resolve(baseDir, seg.replace(/\\/g, '/')));
          } catch (err) {
            warnings.push(`USER_LIBRARIES：${err.message}`);
          }
        }
        continue;
      }
      if (prop === 'VERILOG_MACRO' && enabled && val) {
        defines.push(val);
        continue;
      }

      if (!QUARTUS_SOURCE_PROPS.has(prop)) continue;
      if (!isQip) sawExplicitSourceAssignment = true;

      let resolved = null;
      try {
        resolved = resolveQuartusPathExpr(valWord, baseDir, projectRoot);
      } catch (err) {
        warnings.push(`${prop}：${err.message}`);
      }
      const rawPath = valWord.raw;
      const fileExt = path.extname(resolved || val).toLowerCase();
      const isConstr = prop === 'SDC_FILE' || fileExt === '.sdc';
      const isIp = prop === 'QIP_FILE' || prop === 'IP_FILE' || prop === 'QSYS_FILE' || prop === 'SIP_FILE';
      const fileset = isConstr ? 'constrs_1' : 'sources_1';
      const type = prop === 'VERILOG_FILE'
        ? 'Verilog'
        : prop === 'SYSTEMVERILOG_FILE'
          ? 'SystemVerilog'
          : prop === 'VHDL_FILE'
            ? 'VHDL'
            : isConstr
              ? 'SDC'
              : isIp
                ? 'IP'
                : inferredFileType(resolved || val);

      files.push({
        path: resolved,
        rawPath,
        fileset,
        type,
        exists: false,
        existence: 'unknown',
        enabled,
        usedIn: isConstr ? ['synthesis', 'implementation'] : ['synthesis', 'simulation'],
        library,
        generated: isQip,
        ...(isQip ? { origin: assignFilePath } : {}),
        selected: enabled,
      });

      if (isIp && enabled && resolved && depth < 4) {
        const ipKey = pathKey(resolved);
        if (!visitedQips.has(ipKey)) {
          visitedQips.add(ipKey);
          const ipExists = await isRegularFile(resolved, fsApi);
          ipReferences.push({
            path: resolved,
            rawPaths: [rawPath],
            filesets: ['sources_1'],
            existence: ipExists ? 'exists' : 'missing',
            netlistPath: null,
            netlistExistence: 'missing',
            artifactPaths: [],
          });
          if (ipExists && (fileExt === '.qip' || fileExt === '.sip')) {
            try {
              const qipText = await readSource(resolved, options.sourceEncoding || 'auto');
              if (!/\0/.test(qipText)) {
                await parseAssignmentFile(resolved, qipText, true, depth + 1);
              }
            } catch (err) {
              warnings.push(`读取 QIP ${path.basename(resolved)} 失败：${err.message}`);
            }
            if (options.includeIpStubs !== false) {
              const ipDir = path.dirname(resolved);
              const ipStem = path.basename(resolved, fileExt);
              for (const bbCandidate of [path.join(ipDir, `${ipStem}_bb.v`), path.join(ipDir, `${ipStem}_bb.sv`)]) {
                if (await isRegularFile(bbCandidate, fsApi) && !files.some(f => f.path && pathKey(f.path) === pathKey(bbCandidate))) {
                  files.push({
                    path: bbCandidate,
                    rawPath: bbCandidate,
                    fileset: 'sources_1',
                    type: inferredFileType(bbCandidate),
                    exists: true,
                    existence: 'exists',
                    enabled: true,
                    usedIn: ['synthesis', 'simulation'],
                    library,
                    generated: true,
                    origin: resolved,
                    selected: true,
                  });
                  break;
                }
              }
            }
          } else if (ipExists && options.includeIpStubs !== false && (fileExt === '.ip' || fileExt === '.qsys')) {
            const ipDir = path.dirname(resolved);
            const ipStem = path.basename(resolved, fileExt);
            const wrapperCandidates = [
              path.join(ipDir, `${ipStem}_bb.v`),
              path.join(ipDir, `${ipStem}_bb.sv`),
              path.join(ipDir, `${ipStem}.v`),
              path.join(ipDir, `${ipStem}.sv`),
              path.join(ipDir, `${ipStem}.vhd`),
              path.join(ipDir, 'synth', `${ipStem}.v`),
              path.join(ipDir, 'synth', `${ipStem}.sv`),
              path.join(ipDir, 'synth', `${ipStem}.vhd`),
            ];
            for (const candidate of wrapperCandidates) {
              if (await isRegularFile(candidate, fsApi)) {
                files.push({
                  path: candidate,
                  rawPath: candidate,
                  fileset: 'sources_1',
                  type: inferredFileType(candidate),
                  exists: true,
                  existence: 'exists',
                  enabled: true,
                  usedIn: ['synthesis', 'simulation'],
                  library,
                  generated: true,
                  origin: resolved,
                  selected: true,
                });
                break;
              }
            }
          }
        }
      }
    }
  };

  if (qsfExists) {
    await parseAssignmentFile(qsfPath, qsfText, false, 0);
  }

  // Standalone pin-only .qsf without .qpf or explicit *_FILE assignments: discover sibling HDL files
  if (!qpfPath && !sawExplicitSourceAssignment) {
    const discovered = await collectStandaloneDirHdlFiles(projectRoot, fsApi);
    for (const filePath of discovered) {
      const fExt = path.extname(filePath).toLowerCase();
      const isConstr = fExt === '.sdc';
      const base = path.basename(filePath);
      const isSim = !isConstr && /^(tb_|test_|.*_tb\.)/i.test(base);
      const usedIn = isConstr ? ['synthesis', 'implementation'] : isSim ? ['simulation'] : ['synthesis', 'simulation'];
      const selected = isConstr || includeSimulation || usedIn.includes('synthesis');
      files.push({
        path: filePath,
        rawPath: path.relative(projectRoot, filePath).replace(/\\/g, '/'),
        fileset: isConstr ? 'constrs_1' : 'sources_1',
        type: inferredFileType(filePath),
        exists: true,
        existence: 'exists',
        enabled: true,
        usedIn,
        library: 'work',
        generated: false,
        selected,
      });
    }
  }

  // Always register the .qsf file itself in constrs_1 so ConstraintIndex indexes .qsf pin assignments!
  if (qsfExists && !files.some(f => f.path && pathKey(f.path) === pathKey(qsfPath))) {
    files.push({
      path: qsfPath,
      rawPath: path.relative(projectRoot, qsfPath).replace(/\\/g, '/') || path.basename(qsfPath),
      fileset: 'constrs_1',
      type: 'QSF',
      exists: true,
      existence: 'exists',
      enabled: true,
      usedIn: ['synthesis', 'implementation'],
      library: 'work',
      generated: false,
      selected: true,
    });
  }

  await Promise.all(files.map(async file => {
    if (file.path && file.existence === 'unknown') {
      file.exists = await isRegularFile(file.path, fsApi);
      file.existence = file.exists ? 'exists' : 'missing';
    }
    if (file.path && !file.exists && file.enabled && file.selected) {
      warnings.push(`工程文件不存在：${file.path}`);
    }
  }));

  // Filter Quartus IP artifacts (preferring <ip>_bb.v over full behavioral <ip>.v and excluding <ip>_inst.v / <ip>_syn.v)
  const rawQuartusHdl = uniquePaths(
    files
      .filter(f => f.enabled && f.selected && f.exists && f.path && HDL_EXTENSIONS.has(path.extname(f.path).toLowerCase()))
      .map(f => f.path)
  );
  const quartusIpDescs = uniquePaths([
    ...ipReferences.map(r => r.path),
    ...files.filter(f => f.enabled && f.selected && f.path && isIpDescriptorFile(f.path)).map(f => f.path),
  ].filter(Boolean));
  for (const hdlPath of rawQuartusHdl) {
    const stem = path.basename(hdlPath, path.extname(hdlPath));
    const m = stem.match(/^(.+)_(?:bb|inst|syn)$/i);
    if (m) {
      const dir = path.dirname(hdlPath);
      if (rawQuartusHdl.some(p => pathKey(path.dirname(p)) === pathKey(dir) && path.basename(p, path.extname(p)).toLowerCase() === m[1].toLowerCase())) {
        quartusIpDescs.push(path.join(dir, `${m[1]}.ip`));
      }
    }
  }
  const quartusIpFiltered = filterIpArtifacts({
    hdlFiles: rawQuartusHdl,
    ipDescriptorFiles: uniquePaths(quartusIpDescs),
  });
  const excludedQuartusSet = new Set(quartusIpFiltered.excludedIpFiles.map(p => pathKey(p)));
  const sourceFiles = uniquePaths(
    rawQuartusHdl.filter(p => !excludedQuartusSet.has(pathKey(p)))
  );

  for (const extraDir of toArray(options.includeDirs)) {
    if (extraDir && String(extraDir).trim()) {
      includeDirs.push(getPathApi(projectRoot).resolve(projectRoot, String(extraDir).trim()));
    }
  }
  for (const extraDef of toArray(options.defines)) {
    if (extraDef && String(extraDef).trim()) defines.push(String(extraDef).trim());
  }
  for (const hdr of sourceFiles.filter(f => /\.(vh|svh)$/i.test(f))) {
    includeDirs.push(path.dirname(hdr));
  }

  const qsfConstraints = qsfExists ? parseQsfConstraints(qsfText, qsfPath) : null;
  const constrainedPorts = qsfConstraints
    ? [...new Set(qsfConstraints.portRefs.map(r => r.baseName).filter(Boolean))]
    : [];
  const portHint = constrainedPorts.length ? { ports: constrainedPorts } : null;

  const topInference = !explicitTop && options.deferTopInference
    ? { kind: 'sources', lpf: portHint, preferredName: activeRevision || projectName }
    : undefined;
  const top = explicitTop || (topInference ? '' : await inferTopFromSources(sourceFiles, portHint, activeRevision || projectName));

  const cleanDevice = device && !/^auto$/i.test(device) ? device : '';
  const part = cleanDevice && family
    ? `${cleanDevice} (${family})`
    : cleanDevice || family || device || '';
  const quartusVersion = lastVersion || originalVersion || qpfVersion || '';

  return {
    path: selectedPath,
    root: projectRoot,
    name: projectName,
    projectType: 'quartus',
    qpfPath,
    qsfPath,
    revision: activeRevision,
    part,
    vivadoVersion: quartusVersion,
    quartusVersion,
    qsf: qsfConstraints,
    top,
    ...(topInference ? { topInference } : {}),
    filesets: [
      { name: 'sources_1', type: 'DesignSrcs', top, srcSets: [] },
      { name: 'constrs_1', type: 'Constrs', top: '', srcSets: [] },
    ],
    selectedFilesets: ['sources_1', 'constrs_1'],
    files,
    sourceFiles,
    ipReferences,
    ipNames: [...quartusIpFiltered.ipNames],
    includeSimulation,
    includeDirs: uniquePaths(includeDirs),
    defines: [...new Set(defines)],
    warnings: [...new Set(warnings)],
  };
}

// ============================================================================
// 4. Gowin Project Loader (.gprj / .cst)
// ============================================================================

function parseGprjXml(xmlText) {
  if (typeof xmlText !== 'string' || /\0/.test(xmlText)) {
    throw new Error('Gowin 工程文件包含不支持的空字符或二进制内容。');
  }
  if (/<!ENTITY\b/i.test(xmlText) || /<!DOCTYPE[^>]+(?:\[|\bSYSTEM\b|\bPUBLIC\b)/i.test(xmlText)) {
    throw new Error('Gowin 工程不支持外部 DTD 或自定义实体声明。');
  }
  // Strip Gowin IDE's standard header `<!DOCTYPE gowin-fpga-project>` before XML validation
  const sanitized = xmlText.replace(/^\uFEFF/, '').replace(/<!DOCTYPE\s+[A-Za-z0-9_:-]+\s*>/gi, '');
  const validity = XMLValidator.validate(sanitized);
  if (validity !== true) {
    throw new Error(`Gowin GPRJ XML 无效：${validity.err.msg}（第 ${validity.err.line} 行）`);
  }
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    removeNSPrefix: true,
    parseAttributeValue: false,
    parseTagValue: false,
    trimValues: true,
    processEntities: true,
  });
  const parsed = parser.parse(sanitized);
  if (!parsed || !parsed.Project) {
    throw new Error('XML 根节点不是 Gowin Project。');
  }
  return parsed.Project;
}

function resolveGowinRelativePath(rawPath, gprjDir) {
  const s = String(rawPath || '').trim();
  if (!s) throw new Error('Gowin 文件路径为空。');
  if (/[\0\r\n]/.test(s)) throw new Error(`Gowin 路径包含不支持的控制字符：${JSON.stringify(s)}`);
  const api = getPathApi(gprjDir);
  const normalized = s.replace(/\\/g, '/');
  if (/^[A-Za-z]:[^/]/.test(normalized)) {
    throw new Error(`不支持依赖当前盘目录的相对路径：${s}`);
  }
  return api.resolve(gprjDir, normalized);
}

async function findCompanionGprj(cstPath, fsApi = fs) {
  const dir = path.dirname(cstPath);
  const stem = path.basename(cstPath, path.extname(cstPath));
  const sameStem = path.join(dir, `${stem}.gprj`);
  if (await isRegularFile(sameStem, fsApi)) return sameStem;

  const searchDirs = [dir];
  const parentDir = path.dirname(dir);
  if (parentDir && parentDir !== dir) searchDirs.push(parentDir);

  const candidatesByDir = [];
  for (const candidateDir of searchDirs) {
    let entries = [];
    try { entries = await fsApi.readdir(candidateDir, { withFileTypes: true }); } catch { continue; }
    const gprjs = entries
      .filter(e => (typeof e === 'string' ? /\.gprj$/i.test(e) : e.isFile() && /\.gprj$/i.test(e.name)))
      .map(e => path.join(candidateDir, typeof e === 'string' ? e : e.name))
      .sort((a, b) => a.localeCompare(b, 'en'));
    if (!gprjs.length) continue;
    candidatesByDir.push({ dir: candidateDir, gprjs });

    for (const gprj of gprjs) {
      try {
        const xml = await readSource(gprj, 'auto');
        const proj = parseGprjXml(xml);
        const gprjDir = path.dirname(gprj);
        for (const f of toArray(proj.FileList?.File)) {
          try {
            const resolved = resolveGowinRelativePath(f.path, gprjDir);
            if (pathKey(resolved) === pathKey(cstPath)) return gprj;
          } catch {}
        }
      } catch {}
    }
  }

  for (const group of candidatesByDir) {
    if (group.gprjs.length === 1) return group.gprjs[0];
  }
  return null;
}

function extractGowinExplicitTop(proj) {
  const readNodeVal = node => {
    if (!node) return '';
    if (typeof node === 'string') return node.trim();
    return String(node.value ?? node.val ?? node['#text'] ?? '').trim();
  };
  const direct = readNodeVal(proj.TopModule) || readNodeVal(proj.Option?.TopModule);
  if (direct) return direct;
  for (const opt of [
    ...toArray(proj.Option),
    ...toArray(proj.Options?.Option),
  ]) {
    const name = String(opt?.name || opt?.Name || '').toLowerCase();
    if (name === 'top_module' || name === 'topmodule' || name === 'top') {
      const val = readNodeVal(opt);
      if (val) return val;
    }
  }
  return '';
}

async function loadStandaloneCstProject(cstPath, cstConstraints, options = {}) {
  const fsApi = options.fsApi || fs;
  const projectRoot = path.dirname(cstPath);
  const projectName = path.basename(cstPath, path.extname(cstPath));
  const warnings = [];
  const includeSimulation = Boolean(options.includeSimulation);
  const discovered = await collectStandaloneDirHdlFiles(projectRoot, fsApi);
  const files = [];

  for (const filePath of discovered) {
    const fExt = path.extname(filePath).toLowerCase();
    const isConstr = fExt === '.sdc';
    const base = path.basename(filePath);
    const isSim = !isConstr && /^(tb_|test_|.*_tb\.)/i.test(base);
    const usedIn = isConstr ? ['synthesis', 'implementation'] : isSim ? ['simulation'] : ['synthesis', 'simulation'];
    const selected = isConstr || includeSimulation || usedIn.includes('synthesis');
    files.push({
      path: filePath,
      rawPath: path.relative(projectRoot, filePath).replace(/\\/g, '/'),
      fileset: isConstr ? 'constrs_1' : 'sources_1',
      type: inferredFileType(filePath),
      exists: true,
      existence: 'exists',
      enabled: true,
      usedIn,
      library: 'work',
      generated: false,
      selected,
    });
  }

  files.push({
    path: cstPath,
    rawPath: path.basename(cstPath),
    fileset: 'constrs_1',
    type: 'CST',
    exists: true,
    existence: 'exists',
    enabled: true,
    usedIn: ['synthesis', 'implementation'],
    library: 'work',
    generated: false,
    selected: true,
  });

  const sourceFiles = uniquePaths(
    files
      .filter(f => f.enabled && f.selected && f.exists && HDL_EXTENSIONS.has(path.extname(f.path).toLowerCase()))
      .map(f => f.path)
  );
  const includeDirs = [];
  const defines = [];
  for (const extraDir of toArray(options.includeDirs)) {
    if (extraDir && String(extraDir).trim()) {
      includeDirs.push(getPathApi(projectRoot).resolve(projectRoot, String(extraDir).trim()));
    }
  }
  for (const extraDef of toArray(options.defines)) {
    if (extraDef && String(extraDef).trim()) defines.push(String(extraDef).trim());
  }
  for (const hdr of sourceFiles.filter(f => /\.(vh|svh)$/i.test(f))) {
    includeDirs.push(path.dirname(hdr));
  }

  const constrainedPorts = cstConstraints
    ? [...new Set(cstConstraints.portRefs.map(r => r.baseName).filter(Boolean))]
    : [];
  const portHint = constrainedPorts.length ? { ports: constrainedPorts } : null;
  const topInference = options.deferTopInference
    ? { kind: 'sources', lpf: portHint, preferredName: projectName }
    : undefined;
  const top = topInference ? '' : await inferTopFromSources(sourceFiles, portHint, projectName);

  return {
    path: cstPath,
    root: projectRoot,
    name: projectName,
    projectType: 'gowin',
    gprjPath: null,
    cstPath,
    cst: cstConstraints,
    part: '',
    vivadoVersion: '',
    gowinVersion: '',
    top,
    ...(topInference ? { topInference } : {}),
    filesets: [
      { name: 'sources_1', type: 'DesignSrcs', top, srcSets: [] },
      { name: 'constrs_1', type: 'Constrs', top: '', srcSets: [] },
    ],
    selectedFilesets: ['sources_1', 'constrs_1'],
    files,
    sourceFiles,
    ipReferences: [],
    includeSimulation,
    includeDirs: uniquePaths(includeDirs),
    defines: [...new Set(defines)],
    warnings: [...new Set(warnings)],
  };
}

async function loadGowinProject(inputPath, options = {}) {
  const fsApi = options.fsApi || fs;
  const selectedPath = path.resolve(inputPath);
  const ext = path.extname(selectedPath).toLowerCase();
  if (ext !== '.gprj' && ext !== '.cst') {
    throw new Error(`不支持的 Gowin 工程文件扩展名：${selectedPath}`);
  }
  if (options.fileset && !['sources_1', 'constrs_1'].includes(options.fileset)) {
    throw new Error(`找不到 fileset：${options.fileset}`);
  }

  let gprjPath = selectedPath;
  let primaryCstPath = null;
  let primaryCstParsed = null;

  if (ext === '.cst') {
    const cstText = await readSource(selectedPath, options.sourceEncoding || 'auto');
    if (/\0/.test(cstText)) throw new Error('CST 包含不支持的空字符或二进制内容。');
    primaryCstPath = selectedPath;
    primaryCstParsed = parseCstConstraints(cstText, selectedPath);
    const companion = await findCompanionGprj(selectedPath, fsApi);
    if (!companion) {
      return loadStandaloneCstProject(selectedPath, primaryCstParsed, options);
    }
    gprjPath = companion;
  }

  const xmlText = await readSource(gprjPath, options.sourceEncoding || 'auto');
  const proj = parseGprjXml(xmlText);
  const projectRoot = path.dirname(gprjPath);
  const projectName = path.basename(gprjPath, path.extname(gprjPath));
  const warnings = [];
  const includeSimulation = Boolean(options.includeSimulation);

  const version = typeof proj.Version === 'object'
    ? String(proj.Version?.['#text'] ?? proj.Version?.value ?? '').trim()
    : String(proj.Version ?? '').trim();

  const devNode = proj.Device;
  let part = '';
  if (typeof devNode === 'string') {
    part = devNode.trim();
  } else if (devNode && typeof devNode === 'object') {
    const devName = String(devNode.name || '').trim();
    const devPn = String(devNode.pn || '').trim();
    const devText = String(devNode['#text'] || '').trim();
    if (devPn && devName && devPn !== devName) part = `${devPn} (${devName})`;
    else part = devPn || devName || devText;
  }

  const files = [];
  for (const node of toArray(proj.FileList?.File)) {
    const rawPath = String(node?.path || '').trim();
    if (!rawPath) continue;
    let resolved = null;
    try {
      resolved = resolveGowinRelativePath(rawPath, projectRoot);
    } catch (err) {
      warnings.push(`FileList：${err.message}`);
    }
    const enabled = node.enable === undefined ? true : !falseLike(node.enable);
    const gowinType = String(node.type || '').trim().toLowerCase();
    const fExt = path.extname(resolved || rawPath).toLowerCase();
    const isConstr = gowinType === 'file.cst' || gowinType === 'file.sdc' || fExt === '.cst' || fExt === '.sdc';
    const fileset = isConstr ? 'constrs_1' : 'sources_1';
    const type = gowinType === 'file.cst' || fExt === '.cst'
      ? 'CST'
      : gowinType === 'file.sdc' || fExt === '.sdc'
        ? 'SDC'
        : gowinType === 'file.vhdl'
          ? 'VHDL'
          : gowinType === 'file.verilog' && !HDL_EXTENSIONS.has(fExt)
            ? 'Verilog'
            : inferredFileType(resolved || rawPath);
    const library = String(node.library || 'work').trim() || 'work';

    files.push({
      path: resolved,
      rawPath,
      fileset,
      type,
      exists: false,
      existence: 'unknown',
      enabled,
      usedIn: isConstr ? ['synthesis', 'implementation'] : ['synthesis', 'simulation'],
      library,
      generated: false,
      selected: enabled,
    });
  }

  if (primaryCstPath && !files.some(f => f.path && pathKey(f.path) === pathKey(primaryCstPath))) {
    files.push({
      path: primaryCstPath,
      rawPath: path.relative(projectRoot, primaryCstPath).replace(/\\/g, '/') || path.basename(primaryCstPath),
      fileset: 'constrs_1',
      type: 'CST',
      exists: true,
      existence: 'exists',
      enabled: true,
      usedIn: ['synthesis', 'implementation'],
      library: 'work',
      generated: false,
      selected: true,
    });
  }

  await Promise.all(files.map(async file => {
    if (file.path && file.existence === 'unknown') {
      file.exists = await isRegularFile(file.path, fsApi);
      file.existence = file.exists ? 'exists' : 'missing';
    }
    if (file.path && !file.exists && file.enabled && file.selected) {
      warnings.push(`工程文件不存在：${file.path}`);
    }
  }));

  let activeCstPath = primaryCstPath;
  let activeCstParsed = primaryCstParsed;
  if (!activeCstPath) {
    const firstCst = files.find(f => f.enabled && f.exists && f.path && path.extname(f.path).toLowerCase() === '.cst');
    if (firstCst) {
      activeCstPath = firstCst.path;
      try {
        const txt = await readSource(activeCstPath, options.sourceEncoding || 'auto');
        if (!/\0/.test(txt)) activeCstParsed = parseCstConstraints(txt, activeCstPath);
      } catch (err) {
        warnings.push(`读取 CST ${path.basename(activeCstPath)} 失败：${err.message}`);
      }
    }
  }

  // Filter Gowin IP artifacts (excluding bare <ip>_tmp.v instantiation templates and tracking .ipc/.mod IP cores)
  const rawGowinHdl = uniquePaths(
    files
      .filter(f => f.enabled && f.selected && f.exists && f.path && HDL_EXTENSIONS.has(path.extname(f.path).toLowerCase()))
      .map(f => f.path)
  );
  const gowinIpDescs = uniquePaths(
    files
      .filter(f => f.enabled && f.selected && f.path && isIpDescriptorFile(f.path))
      .map(f => f.path)
  );
  for (const hdlPath of rawGowinHdl) {
    const extName = path.extname(hdlPath);
    const stem = path.basename(hdlPath, extName);
    const dir = path.dirname(hdlPath);
    const tmpMatch = stem.match(/^(.+)_tmp$/i);
    const baseStem = tmpMatch ? tmpMatch[1] : stem;
    const ipcCandidate = path.join(dir, `${baseStem}.ipc`);
    const modCandidate = path.join(dir, `${baseStem}.mod`);
    if (await isRegularFile(ipcCandidate, fsApi)) {
      gowinIpDescs.push(ipcCandidate);
    } else if (await isRegularFile(modCandidate, fsApi)) {
      gowinIpDescs.push(modCandidate);
    } else if (tmpMatch && rawGowinHdl.some(p => pathKey(path.dirname(p)) === pathKey(dir) && path.basename(p, path.extname(p)).toLowerCase() === baseStem.toLowerCase())) {
      gowinIpDescs.push(ipcCandidate);
    }
  }
  const gowinIpFiltered = filterIpArtifacts({
    hdlFiles: rawGowinHdl,
    ipDescriptorFiles: uniquePaths(gowinIpDescs),
  });
  const excludedGowinSet = new Set(gowinIpFiltered.excludedIpFiles.map(p => pathKey(p)));
  const sourceFiles = uniquePaths(
    rawGowinHdl.filter(p => !excludedGowinSet.has(pathKey(p)))
  );
  const gowinIpReferences = [];
  for (const descPath of uniquePaths(gowinIpDescs)) {
    const existsOnDisk = await isRegularFile(descPath, fsApi);
    if (!existsOnDisk && !files.some(f => f.path && pathKey(f.path) === pathKey(descPath))) continue;
    const stemLower = path.basename(descPath, path.extname(descPath)).toLowerCase();
    const matchedStub = gowinIpFiltered.ipStubFiles.find(s => s.ipName.toLowerCase() === stemLower);
    gowinIpReferences.push({
      path: descPath,
      rawPaths: [path.relative(projectRoot, descPath).replace(/\\/g, '/') || path.basename(descPath)],
      filesets: ['sources_1'],
      existence: existsOnDisk ? 'exists' : 'missing',
      netlistPath: null,
      netlistExistence: 'missing',
      artifactPaths: matchedStub ? [matchedStub.path] : [],
    });
  }
  const includeDirs = [];
  const defines = [];
  for (const extraDir of toArray(options.includeDirs)) {
    if (extraDir && String(extraDir).trim()) {
      includeDirs.push(getPathApi(projectRoot).resolve(projectRoot, String(extraDir).trim()));
    }
  }
  for (const extraDef of toArray(options.defines)) {
    if (extraDef && String(extraDef).trim()) defines.push(String(extraDef).trim());
  }
  for (const hdr of sourceFiles.filter(f => /\.(vh|svh)$/i.test(f))) {
    includeDirs.push(path.dirname(hdr));
  }

  const explicitTop = extractGowinExplicitTop(proj);
  const constrainedPorts = activeCstParsed
    ? [...new Set(activeCstParsed.portRefs.map(r => r.baseName).filter(Boolean))]
    : [];
  const portHint = constrainedPorts.length ? { ports: constrainedPorts } : null;
  const topInference = !explicitTop && options.deferTopInference
    ? { kind: 'sources', lpf: portHint, preferredName: projectName }
    : undefined;
  const top = explicitTop || (topInference ? '' : await inferTopFromSources(sourceFiles, portHint, projectName));

  return {
    path: selectedPath,
    root: projectRoot,
    name: projectName,
    projectType: 'gowin',
    gprjPath,
    cstPath: activeCstPath,
    cst: activeCstParsed,
    part,
    vivadoVersion: version,
    gowinVersion: version,
    top,
    ...(topInference ? { topInference } : {}),
    filesets: [
      { name: 'sources_1', type: 'DesignSrcs', top, srcSets: [] },
      { name: 'constrs_1', type: 'Constrs', top: '', srcSets: [] },
    ],
    selectedFilesets: ['sources_1', 'constrs_1'],
    files,
    sourceFiles,
    ipReferences: gowinIpReferences,
    ipNames: [...gowinIpFiltered.ipNames],
    includeSimulation,
    includeDirs: uniquePaths(includeDirs),
    defines: [...new Set(defines)],
    warnings: [...new Set(warnings)],
  };
}

// ============================================================================
// 5. Zero-PATH Local EDA Compiler Discovery
// ============================================================================

function getEnvCaseInsensitive(env, name) {
  if (!env || typeof env !== 'object') return '';
  const target = name.toLowerCase();
  const foundKey = Object.keys(env).find(k => k.toLowerCase() === target);
  return foundKey ? String(env[foundKey] || '').trim().replace(/^"(.*)"$/, '$1') : '';
}

function readSettingHint(settings, keyName) {
  if (!settings) return '';
  if (typeof settings.get === 'function') {
    const val = settings.get(keyName);
    if (typeof val === 'string' && val.trim()) return val.trim().replace(/^"(.*)"$/, '$1');
  }
  if (typeof settings === 'object') {
    if (typeof settings[keyName] === 'string' && settings[keyName].trim()) {
      return settings[keyName].trim().replace(/^"(.*)"$/, '$1');
    }
    const parts = keyName.split('.');
    let cur = settings;
    for (const part of parts) {
      if (!cur || typeof cur !== 'object') { cur = undefined; break; }
      cur = cur[part];
    }
    if (typeof cur === 'string' && cur.trim()) return cur.trim().replace(/^"(.*)"$/, '$1');
  }
  return '';
}

async function listSubdirNames(dirPath, fsApi) {
  let entries;
  try {
    entries = await fsApi.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
  if (!Array.isArray(entries)) return [];
  const names = [];
  await Promise.all(entries.map(async entry => {
    if (typeof entry === 'string') {
      if (await isDirectory(dirPath.includes('\\') || /^[A-Za-z]:/.test(dirPath) ? path.win32.join(dirPath, entry) : path.posix.join(dirPath, entry), fsApi)) {
        names.push(entry);
      }
    } else if (entry && typeof entry.name === 'string') {
      if (typeof entry.isDirectory === 'function' ? entry.isDirectory() : true) {
        names.push(entry.name);
      }
    }
  }));
  return names;
}

function normalizeVersionToken(raw) {
  const s = String(raw || '').trim().replace(/^[vV]/, '');
  const m = s.match(/(\d{4}\.\d+(?:\.\d+)?|\d+\.\d+(?:\.\d+)?[a-z]?)/i);
  return m ? m[1] : s;
}

function parseVersionNumbers(verStr) {
  const clean = String(verStr || '').trim().replace(/^[vV]/, '');
  const m = clean.match(/\d+(?:\.\d+)*/);
  if (!m) return [];
  return m[0].split('.').map(n => Number(n));
}

function compareVersionsDesc(a, b) {
  const pa = parseVersionNumbers(a);
  const pb = parseVersionNumbers(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na !== nb) return nb - na;
  }
  return String(b || '').localeCompare(String(a || ''), 'en');
}

function extractVivadoVersionFromRoot(vivadoRoot, api) {
  const base = api.basename(vivadoRoot);
  if (/^\d{4}\.\d+(?:\.\d+)?$/.test(base)) return base;
  if (/^vivado$/i.test(base)) {
    const parentBase = api.basename(api.dirname(vivadoRoot));
    if (/^\d{4}\.\d+(?:\.\d+)?$/.test(parentBase)) return parentBase;
  }
  const m = String(vivadoRoot).match(/\b(20\d{2}\.\d+(?:\.\d+)?)\b/);
  return m ? m[1] : '';
}

function extractGenericVersion(pathStr) {
  const m = String(pathStr || '').match(/(\d{4}\.\d+(?:\.\d+)?|\d{2}\.\d+(?:\.\d+)?)/);
  return m ? m[1] : '';
}

async function probeVivadoCandidate(candidate, fsApi, isWin, api, source) {
  if (!candidate) return null;
  const norm = api.normalize(candidate);
  let root = null;
  const base = api.basename(norm);
  if (/^xvlog(?:\.bat|\.exe)?$/i.test(base)) {
    const dir = api.dirname(norm);
    if (/^win64\.o$/i.test(api.basename(dir))) {
      root = api.dirname(api.dirname(api.dirname(dir)));
    } else if (/^bin$/i.test(api.basename(dir))) {
      root = api.dirname(dir);
    }
  } else if (/^vivado(?:\.bat|\.exe)?$/i.test(base)) {
    const dir = api.dirname(norm);
    root = /^bin$/i.test(api.basename(dir)) ? api.dirname(dir) : norm;
  } else if (/^bin$/i.test(base)) {
    root = api.dirname(norm);
  } else {
    root = norm;
  }
  if (!root) return null;

  const binDir = api.join(root, 'bin');
  if (isWin) {
    const batPath = api.join(binDir, 'xvlog.bat');
    const unwrappedPath = api.join(binDir, 'unwrapped', 'win64.o', 'xvlog.exe');
    const [hasBat, hasUnwrapped] = await Promise.all([
      isRegularFile(batPath, fsApi),
      isRegularFile(unwrappedPath, fsApi),
    ]);
    if (!hasBat && !hasUnwrapped) return null;

    const xvhdlBat = api.join(binDir, 'xvhdl.bat');
    const xvhdlUnwrapped = api.join(binDir, 'unwrapped', 'win64.o', 'xvhdl.exe');
    const [hasXvhdlBat, hasXvhdlUnwrapped] = await Promise.all([
      isRegularFile(xvhdlBat, fsApi),
      isRegularFile(xvhdlUnwrapped, fsApi),
    ]);

    return {
      backend: 'xsim',
      executable: hasBat ? batPath : unwrappedPath,
      batExecutable: hasBat ? batPath : null,
      unwrappedExecutable: hasUnwrapped ? unwrappedPath : null,
      vhdlExecutable: hasXvhdlBat ? xvhdlBat : (hasXvhdlUnwrapped ? xvhdlUnwrapped : null),
      binDir,
      root,
      version: extractVivadoVersionFromRoot(root, api),
      source,
    };
  }

  const xvlogPath = api.join(binDir, 'xvlog');
  if (!await isRegularFile(xvlogPath, fsApi)) return null;
  const xvhdlPath = api.join(binDir, 'xvhdl');
  const hasXvhdl = await isRegularFile(xvhdlPath, fsApi);
  return {
    backend: 'xsim',
    executable: xvlogPath,
    batExecutable: null,
    unwrappedExecutable: null,
    vhdlExecutable: hasXvhdl ? xvhdlPath : null,
    binDir,
    root,
    version: extractVivadoVersionFromRoot(root, api),
    source,
  };
}

async function probeIverilogCandidate(candidate, fsApi, isWin, api, source) {
  if (!candidate) return null;
  const norm = api.normalize(candidate);
  const exeName = isWin ? 'iverilog.exe' : 'iverilog';
  const trials = uniquePaths([
    norm,
    api.join(norm, exeName),
    api.join(norm, 'bin', exeName),
  ], isWin);
  for (const exe of trials) {
    if (!/^iverilog(?:\.exe)?$/i.test(api.basename(exe))) continue;
    if (await isRegularFile(exe, fsApi)) {
      const binDir = api.dirname(exe);
      const root = /^bin$/i.test(api.basename(binDir)) ? api.dirname(binDir) : binDir;
      return {
        backend: 'iverilog',
        executable: exe,
        binDir,
        root,
        version: extractGenericVersion(root),
        source,
      };
    }
  }
  return null;
}

async function probeModelsimCandidate(candidate, fsApi, isWin, api, source) {
  if (!candidate) return null;
  const norm = api.normalize(candidate);
  const vlogName = isWin ? 'vlog.exe' : 'vlog';
  const vcomName = isWin ? 'vcom.exe' : 'vcom';
  const vlibName = isWin ? 'vlib.exe' : 'vlib';
  const vmapName = isWin ? 'vmap.exe' : 'vmap';

  const trials = uniquePaths([
    norm,
    api.join(norm, vlogName),
    api.join(norm, isWin ? 'win64' : 'bin', vlogName),
    ...(isWin
      ? [api.join(norm, 'win32aloem', vlogName), api.join(norm, 'win32', vlogName), api.join(norm, 'win32pe', vlogName)]
      : [api.join(norm, 'linux_x86_64', vlogName), api.join(norm, 'linuxaloem', vlogName)]),
  ], isWin);

  for (const exe of trials) {
    if (!/^vlog(?:\.exe)?$/i.test(api.basename(exe))) continue;
    if (!await isRegularFile(exe, fsApi)) continue;
    const binDir = api.dirname(exe);
    const [hasVcom, hasVlib, hasVmap] = await Promise.all([
      isRegularFile(api.join(binDir, vcomName), fsApi),
      isRegularFile(api.join(binDir, vlibName), fsApi),
      isRegularFile(api.join(binDir, vmapName), fsApi),
    ]);
    const root = api.dirname(binDir);
    return {
      backend: 'modelsim',
      executable: exe,
      vhdlExecutable: hasVcom ? api.join(binDir, vcomName) : null,
      vlibExecutable: hasVlib ? api.join(binDir, vlibName) : null,
      vmapExecutable: hasVmap ? api.join(binDir, vmapName) : null,
      hasCompanionVlib: hasVlib,
      binDir,
      root,
      version: extractGenericVersion(exe),
      source,
    };
  }
  return null;
}

async function probeQuartusCandidate(candidate, fsApi, isWin, api, source) {
  if (!candidate) return null;
  const norm = api.normalize(candidate);
  const mapName = isWin ? 'quartus_map.exe' : 'quartus_map';
  const trials = uniquePaths([
    norm,
    ...(isWin ? [api.join(norm, 'bin64', mapName), api.join(norm, 'quartus', 'bin64', mapName)] : []),
    api.join(norm, 'bin', mapName),
    api.join(norm, 'quartus', 'bin', mapName),
  ], isWin);
  for (const exe of trials) {
    if (!/^quartus_map(?:\.exe)?$/i.test(api.basename(exe))) continue;
    if (await isRegularFile(exe, fsApi)) {
      const binDir = api.dirname(exe);
      const root = /^bin(?:64)?$/i.test(api.basename(binDir)) ? api.dirname(binDir) : binDir;
      return {
        backend: 'quartus',
        executable: exe,
        binDir,
        root,
        version: extractGenericVersion(root),
        source,
      };
    }
  }
  return null;
}

const SOURCE_PRIORITY = { settings: 3, env: 2, scan: 1 };

async function discoverInstalledEdaTools(options = {}) {
  const fsApi = options.fsApi || fs;
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const isWin = platform === 'win32';
  const api = isWin ? path.win32 : path.posix;
  const editorSettings = options.editorSettings || null;
  const preferredVivado = normalizeVersionToken(options.preferredVivadoVersion || '');

  const vivadoPromises = [];
  const iverilogPromises = [];
  const modelsimPromises = [];
  const quartusPromises = [];

  // 1. Editor settings hints
  const vivadoSettingHint = readSettingHint(editorSettings, 'vivadoAI.vivadoPath')
    || readSettingHint(editorSettings, 'fpgaWorkbench.vivadoPath');
  if (vivadoSettingHint) {
    vivadoPromises.push(probeVivadoCandidate(vivadoSettingHint, fsApi, isWin, api, 'settings'));
  }

  const verilogLintPathHint = readSettingHint(editorSettings, 'verilog.linting.path')
    || readSettingHint(editorSettings, 'verilog.linting.iverilog.path');
  if (verilogLintPathHint) {
    iverilogPromises.push(probeIverilogCandidate(verilogLintPathHint, fsApi, isWin, api, 'settings'));
    modelsimPromises.push(probeModelsimCandidate(verilogLintPathHint, fsApi, isWin, api, 'settings'));
    vivadoPromises.push(probeVivadoCandidate(verilogLintPathHint, fsApi, isWin, api, 'settings'));
  }

  // 2. Environment variables
  const envVivado = getEnvCaseInsensitive(env, 'XILINX_VIVADO');
  if (envVivado) vivadoPromises.push(probeVivadoCandidate(envVivado, fsApi, isWin, api, 'env'));

  const envIverilog = getEnvCaseInsensitive(env, 'IVERILOG_ROOT');
  if (envIverilog) iverilogPromises.push(probeIverilogCandidate(envIverilog, fsApi, isWin, api, 'env'));

  const envModelTech = getEnvCaseInsensitive(env, 'MODEL_TECH');
  if (envModelTech) modelsimPromises.push(probeModelsimCandidate(envModelTech, fsApi, isWin, api, 'env'));

  const envMtiHome = getEnvCaseInsensitive(env, 'MTI_HOME');
  if (envMtiHome) modelsimPromises.push(probeModelsimCandidate(envMtiHome, fsApi, isWin, api, 'env'));

  const envQuartus = getEnvCaseInsensitive(env, 'QUARTUS_ROOTDIR');
  if (envQuartus) quartusPromises.push(probeQuartusCandidate(envQuartus, fsApi, isWin, api, 'env'));

  // 3. Fast bounded drive / standard installation directory scan
  if (isWin) {
    const candidateRoots = Array.isArray(options.roots) && options.roots.length
      ? options.roots.map(r => (/^[A-Za-z]:$/.test(r) ? `${r}\\` : r))
      : Array.from({ length: 24 }, (_, idx) => `${String.fromCharCode(67 + idx)}:\\`); // C:\ .. Z:\

    const existingDrives = (
      await Promise.all(candidateRoots.map(async d => (await isDirectory(d, fsApi) ? d : null)))
    ).filter(Boolean);

    await Promise.all(existingDrives.map(async drive => {
      // Direct fixed iverilog locations
      for (const rel of [
        api.join(drive, 'iverilog'),
        api.join(drive, 'eda', 'iverilog'),
        api.join(drive, 'tools', 'iverilog'),
        api.join(drive, 'Program Files', 'iverilog'),
        api.join(drive, 'msys64', 'mingw64'),
        api.join(drive, 'msys64', 'ucrt64'),
      ]) {
        iverilogPromises.push(probeIverilogCandidate(rel, fsApi, true, api, 'scan'));
      }

      // Vivado: <Drive>:\Xilinx\Vivado\<ver>
      const classicVivadoParent = api.join(drive, 'Xilinx', 'Vivado');
      const classicVers = await listSubdirNames(classicVivadoParent, fsApi);
      for (const ver of classicVers) {
        vivadoPromises.push(probeVivadoCandidate(api.join(classicVivadoParent, ver), fsApi, true, api, 'scan'));
      }

      // Vivado 2025+: <Drive>:\AMDDesignTools\<ver>\Vivado, <Drive>:\eda\AMDDesignTools\<ver>\Vivado, <Drive>:\AMD\<ver>\Vivado
      for (const amdParent of [
        api.join(drive, 'AMDDesignTools'),
        api.join(drive, 'eda', 'AMDDesignTools'),
        api.join(drive, 'AMD'),
      ]) {
        const amdVers = await listSubdirNames(amdParent, fsApi);
        for (const ver of amdVers) {
          vivadoPromises.push(probeVivadoCandidate(api.join(amdParent, ver, 'Vivado'), fsApi, true, api, 'scan'));
        }
      }

      // Top-level drive entries for modeltech*, questasim*, intelFPGA*, altera*
      const topEntries = await listSubdirNames(drive, fsApi);
      const edaEntries = await listSubdirNames(api.join(drive, 'eda'), fsApi);

      const scanVendorParents = async (baseDir, names) => {
        await Promise.all(names.map(async name => {
          const full = api.join(baseDir, name);
          if (/^(?:modeltech64|questasim64|questasim)[_-]/i.test(name) || /^(?:modeltech64|questasim64)$/i.test(name)) {
            modelsimPromises.push(probeModelsimCandidate(api.join(full, 'win64', 'vlog.exe'), fsApi, true, api, 'scan'));
          } else if (/^modeltech[_-]/i.test(name) || /^modeltech$/i.test(name)) {
            const subDirs = await listSubdirNames(full, fsApi);
            for (const sub of subDirs) {
              if (/^win(?:32|64)/i.test(sub)) {
                modelsimPromises.push(probeModelsimCandidate(api.join(full, sub, 'vlog.exe'), fsApi, true, api, 'scan'));
              }
            }
          } else if (/^(?:intelFPGA|altera)/i.test(name)) {
            const verDirs = await listSubdirNames(full, fsApi);
            for (const ver of verDirs) {
              const verRoot = api.join(full, ver);
              modelsimPromises.push(
                probeModelsimCandidate(api.join(verRoot, 'modelsim_ase', 'win32aloem', 'vlog.exe'), fsApi, true, api, 'scan'),
                probeModelsimCandidate(api.join(verRoot, 'modelsim_ae', 'win32aloem', 'vlog.exe'), fsApi, true, api, 'scan'),
                probeModelsimCandidate(api.join(verRoot, 'questa_fse', 'win64', 'vlog.exe'), fsApi, true, api, 'scan'),
                probeModelsimCandidate(api.join(verRoot, 'questa_fe', 'win64', 'vlog.exe'), fsApi, true, api, 'scan')
              );
              quartusPromises.push(
                probeQuartusCandidate(api.join(verRoot, 'quartus'), fsApi, true, api, 'scan')
              );
            }
          }
        }));
      };

      await Promise.all([
        scanVendorParents(drive, topEntries),
        scanVendorParents(api.join(drive, 'eda'), edaEntries),
      ]);
    }));
  } else {
    // Linux / macOS standard roots
    const posixRoots = Array.isArray(options.roots) && options.roots.length
      ? options.roots
      : ['/tools', '/opt', '/usr/local', '/usr'];

    for (const prefix of posixRoots) {
      iverilogPromises.push(probeIverilogCandidate(api.join(prefix, 'bin', 'iverilog'), fsApi, false, api, 'scan'));
      iverilogPromises.push(probeIverilogCandidate(api.join(prefix, 'iverilog', 'bin', 'iverilog'), fsApi, false, api, 'scan'));

      // /tools/Xilinx/Vivado/<ver> or /opt/Xilinx/Vivado/<ver>
      for (const vivadoParent of [
        api.join(prefix, 'Xilinx', 'Vivado'),
        api.join(prefix, 'Vivado'),
      ]) {
        const vers = await listSubdirNames(vivadoParent, fsApi);
        for (const ver of vers) {
          vivadoPromises.push(probeVivadoCandidate(api.join(vivadoParent, ver), fsApi, false, api, 'scan'));
        }
      }

      // /tools/Xilinx/<ver>/Vivado or /opt/AMDDesignTools/<ver>/Vivado
      for (const amdParent of [
        api.join(prefix, 'Xilinx'),
        api.join(prefix, 'AMDDesignTools'),
        api.join(prefix, 'AMD'),
      ]) {
        const vers = await listSubdirNames(amdParent, fsApi);
        for (const ver of vers) {
          if (/^\d{4}\.\d+/.test(ver)) {
            vivadoPromises.push(probeVivadoCandidate(api.join(amdParent, ver, 'Vivado'), fsApi, false, api, 'scan'));
          }
        }
      }

      const entries = await listSubdirNames(prefix, fsApi);
      for (const name of entries) {
        const full = api.join(prefix, name);
        if (/^(?:intelFPGA|altera)/i.test(name)) {
          const vers = await listSubdirNames(full, fsApi);
          for (const ver of vers) {
            const verRoot = api.join(full, ver);
            modelsimPromises.push(
              probeModelsimCandidate(api.join(verRoot, 'modelsim_ase', 'bin', 'vlog'), fsApi, false, api, 'scan'),
              probeModelsimCandidate(api.join(verRoot, 'modelsim_ase', 'linuxaloem', 'vlog'), fsApi, false, api, 'scan'),
              probeModelsimCandidate(api.join(verRoot, 'questa_fse', 'bin', 'vlog'), fsApi, false, api, 'scan'),
              probeModelsimCandidate(api.join(verRoot, 'questa_fse', 'linux_x86_64', 'vlog'), fsApi, false, api, 'scan')
            );
            quartusPromises.push(probeQuartusCandidate(api.join(verRoot, 'quartus'), fsApi, false, api, 'scan'));
          }
        } else if (/^(?:modelsim|questasim|mentor)/i.test(name)) {
          modelsimPromises.push(probeModelsimCandidate(full, fsApi, false, api, 'scan'));
          const subVers = await listSubdirNames(full, fsApi);
          for (const sub of subVers) {
            modelsimPromises.push(
              probeModelsimCandidate(api.join(full, sub), fsApi, false, api, 'scan'),
              probeModelsimCandidate(api.join(full, sub, 'questasim'), fsApi, false, api, 'scan')
            );
          }
        }
      }
    }
  }

  const [rawVivado, rawIverilog, rawModelsim, rawQuartus] = await Promise.all([
    Promise.all(vivadoPromises),
    Promise.all(iverilogPromises),
    Promise.all(modelsimPromises),
    Promise.all(quartusPromises),
  ]);

  const dedupeAndSort = (items, customComparator) => {
    const byExe = new Map();
    for (const item of items) {
      if (!item || !item.executable) continue;
      const k = pathKey(item.executable, isWin);
      const prev = byExe.get(k);
      if (!prev || (SOURCE_PRIORITY[item.source] || 0) > (SOURCE_PRIORITY[prev.source] || 0)) {
        byExe.set(k, item);
      }
    }
    return [...byExe.values()].sort(customComparator);
  };

  const vivadoMatchRank = ver => {
    if (!preferredVivado || !ver) return 0;
    if (ver.toLowerCase() === preferredVivado.toLowerCase()) return 2;
    if (ver.toLowerCase().startsWith(preferredVivado.toLowerCase() + '.')) return 1;
    return 0;
  };

  const xsim = dedupeAndSort(rawVivado, (a, b) => {
    const rankDiff = vivadoMatchRank(b.version) - vivadoMatchRank(a.version);
    if (rankDiff !== 0) return rankDiff;
    const verDiff = compareVersionsDesc(a.version, b.version);
    if (verDiff !== 0) return verDiff;
    return (SOURCE_PRIORITY[b.source] || 0) - (SOURCE_PRIORITY[a.source] || 0);
  });

  const iverilog = dedupeAndSort(rawIverilog, (a, b) => {
    const srcDiff = (SOURCE_PRIORITY[b.source] || 0) - (SOURCE_PRIORITY[a.source] || 0);
    if (srcDiff !== 0) return srcDiff;
    return compareVersionsDesc(a.version, b.version);
  });

  const modelsim = dedupeAndSort(rawModelsim, (a, b) => {
    const compDiff = Number(Boolean(b.hasCompanionVlib)) - Number(Boolean(a.hasCompanionVlib));
    if (compDiff !== 0) return compDiff;
    const srcDiff = (SOURCE_PRIORITY[b.source] || 0) - (SOURCE_PRIORITY[a.source] || 0);
    if (srcDiff !== 0) return srcDiff;
    return compareVersionsDesc(a.version, b.version);
  });

  const quartus = dedupeAndSort(rawQuartus, (a, b) => {
    const srcDiff = (SOURCE_PRIORITY[b.source] || 0) - (SOURCE_PRIORITY[a.source] || 0);
    if (srcDiff !== 0) return srcDiff;
    return compareVersionsDesc(a.version, b.version);
  });

  const tools = [];
  if (iverilog[0]) tools.push(iverilog[0]);
  if (xsim[0]) tools.push(xsim[0]);
  if (modelsim[0]) tools.push(modelsim[0]);

  return {
    iverilog,
    xsim,
    modelsim,
    quartus,
    tools,
  };
}

module.exports = {
  loadQuartusProject,
  loadGowinProject,
  parseQsfConstraints,
  parseCstConstraints,
  discoverInstalledEdaTools,
  parseQpfContent,
  parseGprjXml,
};
