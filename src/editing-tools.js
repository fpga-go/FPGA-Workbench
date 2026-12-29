'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { tokenize } = require('./verilog-tokens');
const { extractModuleTemplates, formatInstantiation } = require('./instantiation');
const { HdlIndex } = require('./indexer');
const { readSource } = require('./encoding');

const VERILOG_CONTROL_WORDS = new Set([
  'if', 'else', 'case', 'casez', 'casex', 'default', 'for', 'foreach', 'while',
  'repeat', 'forever', 'wait', 'always', 'always_ff', 'always_comb', 'always_latch',
  'initial', 'final', 'assign', 'deassign', 'force', 'release', 'return', 'break',
  'continue', 'begin', 'end', 'fork', 'join', 'join_any', 'join_none', 'module',
  'endmodule', 'function', 'endfunction', 'task', 'endtask', 'generate', 'endgenerate',
  'input', 'output', 'inout', 'ref', 'wire', 'reg', 'logic', 'parameter', 'localparam',
  'typedef', 'assert', 'assume', 'cover', 'property', 'sequence',
]);

const VERILOG_KEYWORDS_NO_WIRE = new Set([
  ...VERILOG_CONTROL_WORDS,
  'posedge', 'negedge', 'or', 'and', 'signed', 'unsigned', 'genvar', 'integer',
  'int', 'bit', 'byte', 'shortint', 'longint', 'real', 'time', 'supply0', 'supply1',
]);

const VHDL_CONTROL_WORDS = new Set([
  'if', 'elsif', 'else', 'case', 'when', 'for', 'while', 'loop', 'next', 'exit',
  'return', 'wait', 'assert', 'report', 'process', 'begin', 'end', 'entity',
  'architecture', 'component', 'port', 'generic', 'signal', 'constant', 'variable',
  'type', 'subtype', 'library', 'use', 'with',
]);

let cachedGbkMap;
function getGbkEncodeMap() {
  if (cachedGbkMap) return cachedGbkMap;
  const pairs = [];
  for (let lead = 0x81; lead <= 0xfe; lead++) {
    for (let trail = 0x40; trail <= 0xfe; trail++) {
      if (trail === 0x7f) continue;
      pairs.push(lead, trail);
    }
  }
  const buf = Uint8Array.from(pairs);
  const decoded = new TextDecoder('gb18030').decode(buf);
  const map = new Map();
  let byteIdx = 0;
  for (let i = 0; i < decoded.length; i++, byteIdx += 2) {
    const ch = decoded[i];
    if (ch !== '\uFFFD' && !map.has(ch)) {
      map.set(ch, [buf[byteIdx], buf[byteIdx + 1]]);
    }
  }
  cachedGbkMap = map;
  return map;
}

function encodeTextFallback(text, targetEncoding = 'utf-8') {
  const str = String(text ?? '');
  const norm = String(targetEncoding || 'utf-8').trim().toLowerCase();
  if (norm === 'utf-8' || norm === 'utf8') {
    return Buffer.from(str, 'utf8');
  }
  if (norm === 'gb2312' || norm === 'gbk' || norm === 'gb18030') {
    const map = getGbkEncodeMap();
    const out = [];
    for (const ch of str) {
      const code = ch.codePointAt(0);
      if (code < 0x80) {
        out.push(code);
        continue;
      }
      const pair = map.get(ch);
      if (!pair) {
        throw new Error(`字符 "${ch}" (U+${code.toString(16).toUpperCase()}) 无法编码为 ${targetEncoding.toUpperCase()}，请改用 UTF-8 编码或替换该字符。`);
      }
      out.push(pair[0], pair[1]);
    }
    return Buffer.from(out);
  }
  return Buffer.from(str, 'utf8');
}

function encodeOutputText(text, encoding, customEncoder) {
  if (typeof customEncoder === 'function') {
    return customEncoder(text, encoding);
  }
  return encodeTextFallback(text, encoding);
}

function parseVivadoVersionFallback(raw) {
  const m = /(\d{4})\.(\d+)/.exec(String(raw || ''));
  return m ? { year: Number(m[1]), minor: Number(m[2]) } : null;
}

function normalizeEncodingRecommendation(rec, project) {
  if (typeof rec === 'string' && rec.trim()) {
    const isGb = /^gb/i.test(rec.trim());
    return {
      encoding: isGb ? 'gb2312' : 'utf-8',
      label: isGb ? 'GB2312' : 'UTF-8',
      isLegacyVivado: isGb,
      reason: isGb
        ? 'Vivado 2024.2 以前版本内置编辑器默认使用 GB2312 中文编码'
        : 'Vivado 2024.2 及以后版本默认使用 UTF-8 编码',
    };
  }
  if (rec && typeof rec === 'object' && rec.encoding) {
    const isGb = /^gb/i.test(String(rec.encoding));
    return {
      encoding: isGb ? 'gb2312' : 'utf-8',
      label: rec.label || (isGb ? 'GB2312' : 'UTF-8'),
      isLegacyVivado: Boolean(rec.isLegacyVivado ?? isGb),
      reason: rec.reason || (isGb
        ? 'Vivado 2024.2 以前版本内置编辑器默认使用 GB2312 中文编码'
        : '通用 UTF-8（无 BOM）编码'),
    };
  }
  const ver = parseVivadoVersionFallback(project?.vivadoVersion);
  if (ver && (project?.projectType === 'vivado' || !project?.projectType)) {
    if (ver.year < 2024 || (ver.year === 2024 && ver.minor < 2)) {
      return {
        encoding: 'gb2312',
        label: 'GB2312',
        isLegacyVivado: true,
        reason: 'Vivado 2024.2 以前版本内置编辑器默认使用 GB2312 中文编码',
      };
    }
    return {
      encoding: 'utf-8',
      label: 'UTF-8',
      isLegacyVivado: false,
      reason: 'Vivado 2024.2 及以后版本默认使用 UTF-8 编码',
    };
  }
  return {
    encoding: 'utf-8',
    label: 'UTF-8',
    isLegacyVivado: false,
    reason: '通用 UTF-8（无 BOM）编码',
  };
}

function buildEncodingQuickPickItems(rec) {
  if (rec.encoding === 'gb2312') {
    return [
      {
        label: '[推荐] GB2312（兼容当前 Vivado < 2024.2）',
        description: rec.reason,
        encoding: 'gb2312',
        picked: true,
      },
      {
        label: 'UTF-8（Vivado 2024.2+ 通用）',
        description: '通用 UTF-8（无 BOM）编码',
        encoding: 'utf-8',
      },
    ];
  }
  return [
    {
      label: '[推荐] UTF-8（Vivado 2024.2+ 通用）',
      description: rec.reason,
      encoding: 'utf-8',
      picked: true,
    },
    {
      label: 'GB2312（兼容当前 Vivado < 2024.2）',
      description: 'Vivado 2024.2 以前版本内置编辑器默认使用 GB2312 中文编码',
      encoding: 'gb2312',
    },
  ];
}

function compactSpaces(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

// ============================================================================
// 1. Pure HDL Column Aligner
// ============================================================================

/**
 * Scan lines to identify which lines overlap any `/* ... * /` block comment,
 * and split clean single-line code from trailing `//` or `--` comments.
 */
function annotateLinesForAlignment(lines, isVhdl) {
  let inBlockComment = false;
  return lines.map(raw => {
    let touchesBlockComment = inBlockComment;
    let i = 0;
    let commentStart = -1;
    let hasInlineBlockComment = false;

    while (i < raw.length) {
      if (inBlockComment) {
        const close = raw.indexOf('*/', i);
        if (close < 0) {
          i = raw.length;
          break;
        }
        inBlockComment = false;
        i = close + 2;
        continue;
      }

      if (!isVhdl && raw[i] === '/' && raw[i + 1] === '/') {
        commentStart = i;
        break;
      }
      if (isVhdl && raw[i] === '-' && raw[i + 1] === '-') {
        commentStart = i;
        break;
      }
      if (raw[i] === '/' && raw[i + 1] === '*') {
        const close = raw.indexOf('*/', i + 2);
        if (close < 0) {
          inBlockComment = true;
          touchesBlockComment = true;
          break;
        }
        hasInlineBlockComment = true;
        i = close + 2;
        continue;
      }
      if (raw[i] === '"') {
        i++;
        while (i < raw.length) {
          if (!isVhdl && raw[i] === '\\') { i += 2; continue; }
          if (isVhdl && raw[i] === '"' && raw[i + 1] === '"') { i += 2; continue; }
          if (raw[i++] === '"') break;
        }
        continue;
      }
      i++;
    }

    if (touchesBlockComment || hasInlineBlockComment) {
      return { raw, skip: true };
    }

    const indent = /^[ \t]*/.exec(raw)[0];
    const codePart = (commentStart >= 0 ? raw.slice(0, commentStart) : raw).trim();
    const commentBody = commentStart >= 0 ? raw.slice(commentStart + 2).trim() : null;
    if (!codePart) {
      return { raw, skip: true };
    }
    return { raw, skip: false, indent, code: codePart, comment: commentBody };
  });
}

function readLeadingBalancedBrackets(str) {
  let pos = 0;
  let endBracket = 0;
  while (pos < str.length) {
    while (pos < str.length && /\s/.test(str[pos])) pos++;
    if (str[pos] !== '[') break;
    let depth = 0;
    let k = pos;
    while (k < str.length) {
      if (str[k] === '[') depth++;
      else if (str[k] === ']') {
        depth--;
        if (depth === 0) {
          k++;
          break;
        }
      }
      k++;
    }
    if (depth !== 0) return { range: '', rest: str };
    endBracket = k;
    pos = k;
  }
  if (endBracket === 0) return { range: '', rest: str.trim() };
  return {
    range: compactSpaces(str.slice(0, endBracket)).replace(/\]\s+\[/g, ']['),
    rest: str.slice(endBracket).trim(),
  };
}

function findTopLevelEquals(str) {
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inQuotes) {
      if (ch === '\\') { i++; continue; }
      if (ch === '"') inQuotes = false;
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === '(' || ch === '[' || ch === '{') { depth++; continue; }
    if (ch === ')' || ch === ']' || ch === '}') { depth = Math.max(0, depth - 1); continue; }
    if (depth === 0 && ch === '=') {
      const prev = i > 0 ? str[i - 1] : '';
      const next = i + 1 < str.length ? str[i + 1] : '';
      if (['<', '>', '!', '='].includes(prev) || next === '=') continue;
      return i;
    }
  }
  return -1;
}

function findTopLevelNonBlocking(str) {
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < str.length - 1; i++) {
    const ch = str[i];
    if (inQuotes) {
      if (ch === '\\') { i++; continue; }
      if (ch === '"') inQuotes = false;
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === '(' || ch === '[' || ch === '{') { depth++; continue; }
    if (ch === ')' || ch === ']' || ch === '}') { depth = Math.max(0, depth - 1); continue; }
    if (depth === 0 && ch === '<' && str[i + 1] === '=') {
      const prev = i > 0 ? str[i - 1] : '';
      const next = i + 2 < str.length ? str[i + 2] : '';
      if (prev !== '<' && prev !== '?' && next !== '=') return i;
    }
  }
  return -1;
}

function parseVerilogPortLine(code) {
  // Reject multi-port lines inside `module m(input a, output b);`
  if (/^(?:module|macromodule|function|task)\b/.test(code) || /\)\s*;$/.test(code)) return null;
  const dirMatch = /^(input|output|inout)\b\s*(.+)$/.exec(code);
  if (!dirMatch) return null;
  const direction = dirMatch[1];
  let rest = dirMatch[2].trim();

  // Extract trailing ',' or ';'
  let term = '';
  if (rest.endsWith(',') || rest.endsWith(';')) {
    term = rest.slice(-1);
    rest = rest.slice(0, -1).trim();
  }
  if (!rest) return null;
  // Reject if another direction keyword appears on the same line
  if (/\b(?:input|output|inout)\b/.test(rest)) return null;

  const typeTokens = [];
  const typeWordRe = /^(wire|reg|logic|var|tri|uwire|wand|wor|bit|byte|shortint|int|longint|integer|signed|unsigned)\b\s*/;
  while (true) {
    const m = typeWordRe.exec(rest);
    if (!m) break;
    const nextAfter = rest.slice(m[0].length).trim();
    // Do not consume the only identifier if someone somehow named something weird, though these are reserved keywords
    if (!nextAfter) break;
    typeTokens.push(m[1]);
    rest = nextAfter;
  }

  const { range, rest: afterRange } = readLeadingBalancedBrackets(rest);
  if (!afterRange || !/^[A-Za-z_\\]/.test(afterRange)) return null;

  // Optional default value `= expr` on SV port
  const eqIdx = findTopLevelEquals(afterRange);
  let namePart = afterRange;
  let initExpr = null;
  if (eqIdx > 0) {
    namePart = afterRange.slice(0, eqIdx).trim();
    initExpr = afterRange.slice(eqIdx + 1).trim();
  }
  if (!/^[A-Za-z_\\][A-Za-z0-9_$]*(?:\s*\[[^\]]+\])*$/.test(namePart) &&
      !(term === ';' && /^[A-Za-z_][A-Za-z0-9_$,\s]*$/.test(namePart))) {
    return null;
  }

  return {
    category: 'verilog_port',
    direction,
    typeText: typeTokens.join(' '),
    rangeText: range,
    nameText: compactSpaces(namePart),
    initExpr,
    term,
  };
}

function parseVerilogDeclLine(code) {
  const kwMatch = /^(parameter|localparam|wire|reg|logic|bit|byte|shortint|int|longint|integer|genvar|tri|uwire|wand|wor)\b\s*(.+)$/.exec(code);
  if (!kwMatch) return null;
  const baseKw = kwMatch[1];
  let rest = kwMatch[2].trim();

  let term = '';
  if (rest.endsWith(';') || (['parameter', 'localparam'].includes(baseKw) && rest.endsWith(','))) {
    term = rest.slice(-1);
    rest = rest.slice(0, -1).trim();
  } else if (!['parameter', 'localparam'].includes(baseKw)) {
    return null;
  }
  if (!rest) return null;

  const modifiers = [baseKw];
  const modRe = /^(wire|reg|logic|bit|byte|shortint|int|longint|integer|real|time|signed|unsigned)\b\s*/;
  while (true) {
    const m = modRe.exec(rest);
    if (!m) break;
    const nextAfter = rest.slice(m[0].length).trim();
    if (!nextAfter || nextAfter.startsWith('=')) break;
    modifiers.push(m[1]);
    rest = nextAfter;
  }

  const { range, rest: afterRange } = readLeadingBalancedBrackets(rest);
  if (!afterRange || !/^[A-Za-z_\\]/.test(afterRange)) return null;

  const eqIdx = findTopLevelEquals(afterRange);
  let namePart = afterRange;
  let initExpr = null;
  if (eqIdx > 0) {
    // Make sure there isn't a second '=' (like `parameter A = 1, B = 2;` multi-init on one line)
    const rhs = afterRange.slice(eqIdx + 1).trim();
    if (findTopLevelEquals(rhs) >= 0) return null;
    namePart = afterRange.slice(0, eqIdx).trim();
    initExpr = rhs;
  } else if (term === '') {
    // Unterminated parameter line without `= expr` is unlikely a clean single-line param
    return null;
  }

  // Allow `wire a, b;` when no `=`, or `wire a [0:3]`
  if (initExpr !== null) {
    if (!/^[A-Za-z_\\][A-Za-z0-9_$]*(?:\s*\[[^\]]+\])*$/.test(namePart)) return null;
  } else {
    if (!/^[A-Za-z_\\][A-Za-z0-9_$]*(?:(?:\s*\[[^\]]+\])*|\s*,\s*[A-Za-z_][A-Za-z0-9_$]*)*$/.test(namePart)) return null;
  }

  return {
    category: 'verilog_decl',
    kwType: modifiers.join(' '),
    rangeText: range,
    nameText: compactSpaces(namePart),
    initExpr,
    term,
  };
}

function parseVerilogConnectionLine(code) {
  if (!code.startsWith('.')) return null;
  let term = '';
  let body = code;
  if (body.endsWith(',')) {
    term = ',';
    body = body.slice(0, -1).trim();
  }
  const openParen = body.indexOf('(');
  if (openParen < 2 || !body.endsWith(')')) return null;

  const portName = body.slice(1, openParen).trim();
  if (!/^(?:\\[!\x21-\x7E]+|[A-Za-z_$][A-Za-z0-9_$]*)$/.test(portName)) return null;

  // Verify the opening '(' at `openParen` matches the final ')' at `body.length - 1`
  let depth = 0;
  let inQuotes = false;
  for (let i = openParen; i < body.length; i++) {
    const ch = body[i];
    if (inQuotes) {
      if (ch === '\\') { i++; continue; }
      if (ch === '"') inQuotes = false;
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0 && i !== body.length - 1) return null;
    }
  }
  if (depth !== 0) return null;

  const expr = body.slice(openParen + 1, -1).trim();
  return {
    category: 'verilog_conn',
    portName,
    expr,
    term,
  };
}

function parseVerilogAssignLine(code) {
  if (!code.endsWith(';')) return null;
  const body = code.slice(0, -1).trim();
  if (body.includes(';')) return null;

  if (/^assign\b\s+/.test(body)) {
    const afterAssign = body.replace(/^assign\b\s+/, '');
    const eqIdx = findTopLevelEquals(afterAssign);
    if (eqIdx <= 0) return null;
    const lhs = compactSpaces(afterAssign.slice(0, eqIdx));
    const rhs = afterAssign.slice(eqIdx + 1).trim();
    if (!lhs || !rhs) return null;
    return { category: 'verilog_assign', lhs, op: '=', rhs };
  }

  const firstWord = /^([A-Za-z_$][A-Za-z0-9_$]*)/.exec(body)?.[1];
  if (firstWord && VERILOG_CONTROL_WORDS.has(firstWord)) return null;
  if (!/^[A-Za-z_\\{]/.test(body)) return null;

  const nbIdx = findTopLevelNonBlocking(body);
  if (nbIdx > 0) {
    const lhs = compactSpaces(body.slice(0, nbIdx));
    const rhs = body.slice(nbIdx + 2).trim();
    if (!lhs || !rhs || lhs.includes('(') || lhs.includes(')')) return null;
    return { category: 'verilog_nb_assign', lhs, op: '<=', rhs };
  }

  const eqIdx = findTopLevelEquals(body);
  if (eqIdx > 0) {
    const lhs = compactSpaces(body.slice(0, eqIdx));
    const rhs = body.slice(eqIdx + 1).trim();
    if (!lhs || !rhs || lhs.includes('(') || lhs.includes(')')) return null;
    return { category: 'verilog_blk_assign', lhs, op: '=', rhs };
  }

  return null;
}

function findTopLevelVhdlColon(str) {
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inQuotes) {
      if (ch === '"' && str[i + 1] === '"') { i++; continue; }
      if (ch === '"') inQuotes = false;
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === '(') { depth++; continue; }
    if (ch === ')') { depth = Math.max(0, depth - 1); continue; }
    if (depth === 0 && ch === ':' && str[i + 1] !== '=') {
      return i;
    }
  }
  return -1;
}

function findTopLevelVhdlInit(str) {
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < str.length - 1; i++) {
    const ch = str[i];
    if (inQuotes) {
      if (ch === '"' && str[i + 1] === '"') { i++; continue; }
      if (ch === '"') inQuotes = false;
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === '(') { depth++; continue; }
    if (ch === ')') { depth = Math.max(0, depth - 1); continue; }
    if (depth === 0 && ch === ':' && str[i + 1] === '=') {
      return i;
    }
  }
  return -1;
}

function parseVhdlLine(code) {
  if (/^(?:entity|architecture|component|process|function|procedure|package)\b/i.test(code)) return null;

  // 1. Architecture signal / constant / variable declaration
  const declKw = /^(signal|constant|variable)\b\s+([\s\S]+)$/i.exec(code);
  if (declKw && code.endsWith(';')) {
    const keyword = declKw[1].toLowerCase();
    const body = declKw[2].slice(0, -1).trim();
    const colonIdx = findTopLevelVhdlColon(body);
    if (colonIdx > 0) {
      const names = compactSpaces(body.slice(0, colonIdx));
      if (/^[A-Za-z_][A-Za-z0-9_,\s]*$/.test(names)) {
        const afterColon = body.slice(colonIdx + 1).trim();
        // Exclude signal port inside `port ( signal clk : in std_logic; )`
        if (!/^(?:in|out|inout|buffer|linkage)\b/i.test(afterColon)) {
          const initIdx = findTopLevelVhdlInit(afterColon);
          const typeText = initIdx >= 0 ? afterColon.slice(0, initIdx).trim() : afterColon;
          const initExpr = initIdx >= 0 ? afterColon.slice(initIdx + 2).trim() : null;
          if (typeText) {
            return {
              category: 'vhdl_decl',
              keyword,
              names,
              typeText,
              initExpr,
              term: ';',
            };
          }
        }
      }
    }
  }

  // 2. Entity / Component port declaration (`name : in std_logic_vector(...);`)
  let portBody = code;
  let portTerm = '';
  if (portBody.endsWith(';')) {
    portTerm = ';';
    portBody = portBody.slice(0, -1).trim();
  }
  // Avoid matching `port ( ... )` wrapper lines
  if (!/^(?:port|generic)\s*\(/i.test(portBody) && !(portTerm === ';' && portBody.endsWith(')') && !findTopLevelVhdlColon(portBody))) {
    const colonIdx = findTopLevelVhdlColon(portBody);
    if (colonIdx > 0) {
      let names = compactSpaces(portBody.slice(0, colonIdx));
      let signalPrefix = '';
      if (/^signal\b\s+/i.test(names)) {
        signalPrefix = 'signal ';
        names = names.replace(/^signal\b\s+/i, '').trim();
      }
      if (/^[A-Za-z_][A-Za-z0-9_,\s]*$/.test(names) && !VHDL_CONTROL_WORDS.has(names.toLowerCase())) {
        const afterColon = portBody.slice(colonIdx + 1).trim();
        const modeMatch = /^(in|out|inout|buffer|linkage)\b\s+([\s\S]+)$/i.exec(afterColon);
        if (modeMatch) {
          const direction = modeMatch[1].toLowerCase();
          let restType = modeMatch[2].trim();
          // Strip closing `);` if user didn't put `)` on its own line — skip those one-liner closing parens to be safe
          const initIdx = findTopLevelVhdlInit(restType);
          const typeText = initIdx >= 0 ? restType.slice(0, initIdx).trim() : restType;
          const initExpr = initIdx >= 0 ? restType.slice(initIdx + 2).trim() : null;
          // Ensure balanced parens in typeText so we don't mangle a closing `);` of `port (...);`
          let pDepth = 0;
          for (const ch of typeText) {
            if (ch === '(') pDepth++;
            else if (ch === ')') pDepth--;
          }
          if (pDepth === 0 && typeText) {
            return {
              category: 'vhdl_port',
              names: signalPrefix + names,
              direction,
              typeText,
              initExpr,
              term: portTerm,
            };
          }
        }
      }
    }
  }

  // 3. Port / Generic map association (`formal => actual,`)
  const arrowIdx = code.indexOf('=>');
  if (arrowIdx > 0 && !code.endsWith(';') && !/\bwhen\b/i.test(code)) {
    let mapBody = code;
    let mapTerm = '';
    if (mapBody.endsWith(',')) {
      mapTerm = ',';
      mapBody = mapBody.slice(0, -1).trim();
    }
    const aIdx = mapBody.indexOf('=>');
    const formal = mapBody.slice(0, aIdx).trim();
    const actual = mapBody.slice(aIdx + 2).trim();
    if (/^[A-Za-z_][A-Za-z0-9_()']*$/.test(formal) && actual && !/^others$/i.test(formal)) {
      return {
        category: 'vhdl_map',
        formal,
        actual,
        term: mapTerm,
      };
    }
  }

  return null;
}

function classifyLine(entry, isVhdl) {
  if (entry.skip) return null;
  if (isVhdl) {
    return parseVhdlLine(entry.code);
  }
  return parseVerilogPortLine(entry.code)
    || parseVerilogDeclLine(entry.code)
    || parseVerilogConnectionLine(entry.code)
    || parseVerilogAssignLine(entry.code);
}

function maxLen(items, getter) {
  let w = 0;
  for (const it of items) {
    const val = getter(it) || '';
    if (val.length <= 80) w = Math.max(w, val.length);
  }
  return w;
}

function appendAlignedComments(codeStrings, entries, isVhdl) {
  const hasAnyComment = entries.some(e => e.comment !== null);
  if (!hasAnyComment) return codeStrings;
  const codeWidth = maxLen(codeStrings, s => s);
  const marker = isVhdl ? '--' : '//';
  return codeStrings.map((codeStr, idx) => {
    const c = entries[idx].comment;
    if (c === null) return codeStr;
    const padded = codeStr.length <= 80 ? codeStr.padEnd(codeWidth) : codeStr;
    return c ? `${padded} ${marker} ${c}` : `${padded} ${marker}`;
  });
}

function formatAlignedGroup(group, isVhdl) {
  if (group.length < 1) return [];
  const category = group[0].parsed.category;
  const baseIndent = group[0].entry.indent;
  const rows = group.map(g => g.parsed);
  const entries = group.map(g => g.entry);

  if (category === 'verilog_port') {
    const dirW = maxLen(rows, r => r.direction);
    const typeW = maxLen(rows, r => r.typeText);
    const rangeW = maxLen(rows, r => r.rangeText);
    const hasInit = rows.some(r => r.initExpr !== null);
    const nameW = hasInit ? maxLen(rows, r => r.nameText) : 0;

    const codes = rows.map(r => {
      const parts = [r.direction.padEnd(dirW)];
      if (typeW > 0) parts.push(r.typeText.padEnd(typeW));
      if (rangeW > 0) parts.push(r.rangeText.padEnd(rangeW));
      let tail;
      if (hasInit) {
        tail = r.initExpr !== null
          ? `${r.nameText.padEnd(nameW)} = ${r.initExpr}${r.term}`
          : `${r.nameText}${r.term}`;
      } else {
        tail = `${r.nameText}${r.term}`;
      }
      parts.push(tail);
      return baseIndent + parts.join(' ');
    });
    return appendAlignedComments(codes, entries, false);
  }

  if (category === 'verilog_decl') {
    const kwW = maxLen(rows, r => r.kwType);
    const rangeW = maxLen(rows, r => r.rangeText);
    const hasInit = rows.some(r => r.initExpr !== null);
    const nameW = hasInit ? maxLen(rows, r => r.nameText) : 0;

    const codes = rows.map(r => {
      const parts = [r.kwType.padEnd(kwW)];
      if (rangeW > 0) parts.push(r.rangeText.padEnd(rangeW));
      let tail;
      if (hasInit) {
        tail = r.initExpr !== null
          ? `${r.nameText.padEnd(nameW)} = ${r.initExpr}${r.term}`
          : `${r.nameText}${r.term}`;
      } else {
        tail = `${r.nameText}${r.term}`;
      }
      parts.push(tail);
      return baseIndent + parts.join(' ');
    });
    return appendAlignedComments(codes, entries, false);
  }

  if (category === 'verilog_conn') {
    const portW = maxLen(rows, r => r.portName);
    const exprW = maxLen(rows, r => r.expr);
    const codes = rows.map(r => (
      `${baseIndent}.${r.portName.padEnd(portW)} ( ${r.expr.padEnd(exprW)} )${r.term}`
    ));
    return appendAlignedComments(codes, entries, false);
  }

  if (category === 'verilog_assign') {
    const lhsW = maxLen(rows, r => r.lhs);
    const codes = rows.map(r => `${baseIndent}assign ${r.lhs.padEnd(lhsW)} = ${r.rhs};`);
    return appendAlignedComments(codes, entries, false);
  }

  if (category === 'verilog_nb_assign' || category === 'verilog_blk_assign') {
    const lhsW = maxLen(rows, r => r.lhs);
    const codes = rows.map(r => `${baseIndent}${r.lhs.padEnd(lhsW)} ${r.op} ${r.rhs};`);
    return appendAlignedComments(codes, entries, false);
  }

  if (category === 'vhdl_port') {
    const nameW = maxLen(rows, r => r.names);
    const dirW = maxLen(rows, r => r.direction);
    const hasInit = rows.some(r => r.initExpr !== null);
    const typeW = hasInit ? maxLen(rows, r => r.typeText) : 0;
    const codes = rows.map(r => {
      const tail = hasInit && r.initExpr !== null
        ? `${r.typeText.padEnd(typeW)} := ${r.initExpr}${r.term}`
        : `${r.typeText}${r.term}`;
      return `${baseIndent}${r.names.padEnd(nameW)} : ${r.direction.padEnd(dirW)} ${tail}`;
    });
    return appendAlignedComments(codes, entries, true);
  }

  if (category === 'vhdl_decl') {
    const kwW = maxLen(rows, r => r.keyword);
    const nameW = maxLen(rows, r => r.names);
    const hasInit = rows.some(r => r.initExpr !== null);
    const typeW = hasInit ? maxLen(rows, r => r.typeText) : 0;
    const codes = rows.map(r => {
      const tail = hasInit && r.initExpr !== null
        ? `${r.typeText.padEnd(typeW)} := ${r.initExpr}${r.term}`
        : `${r.typeText}${r.term}`;
      return `${baseIndent}${r.keyword.padEnd(kwW)} ${r.names.padEnd(nameW)} : ${tail}`;
    });
    return appendAlignedComments(codes, entries, true);
  }

  if (category === 'vhdl_map') {
    const formalW = maxLen(rows, r => r.formal);
    const codes = rows.map(r => `${baseIndent}${r.formal.padEnd(formalW)} => ${r.actual}${r.term}`);
    return appendAlignedComments(codes, entries, true);
  }

  return group.map(g => g.entry.raw);
}

/**
 * Pure column aligner for Verilog, SystemVerilog, and VHDL source text.
 * Preserves original line endings (`\r\n` vs `\n`) and never alters lines inside `/* ... * /` block comments.
 */
function alignHdlText(text, languageId = 'verilog', options = {}) {
  const src = String(text ?? '');
  if (!src) return src;
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  const lines = src.split(/\r?\n/);
  const isVhdl = options.vhdl === true || String(languageId || '').toLowerCase() === 'vhdl';

  const annotated = annotateLinesForAlignment(lines, isVhdl);
  const classified = annotated.map(entry => ({
    entry,
    parsed: classifyLine(entry, isVhdl),
  }));

  const outLines = [];
  let i = 0;
  while (i < classified.length) {
    const cur = classified[i];
    if (!cur.parsed) {
      outLines.push(cur.entry.raw);
      i++;
      continue;
    }
    const group = [cur];
    let j = i + 1;
    while (j < classified.length && classified[j].parsed?.category === cur.parsed.category) {
      group.push(classified[j]);
      j++;
    }
    // Single standalone assignment line need not be reformatted unless it's a declaration/port/connection
    // or part of a multi-line group; formatting declarations/ports/connections even on 1 line normalizes spacing cleanly,
    // while single procedural assignments stay untouched unless >=2 contiguous lines!
    const isSingleAssignment = group.length === 1 &&
      ['verilog_nb_assign', 'verilog_blk_assign', 'verilog_assign'].includes(cur.parsed.category);
    if (isSingleAssignment) {
      outLines.push(cur.entry.raw);
    } else {
      outLines.push(...formatAlignedGroup(group, isVhdl));
    }
    i = j;
  }

  return outLines.join(eol);
}

async function alignEditorCode(vscode) {
  const editor = vscode?.window?.activeTextEditor;
  if (!editor?.document) {
    vscode?.window?.showInformationMessage?.('请先在编辑器中打开需要对齐的 HDL 文件。');
    return false;
  }
  const doc = editor.document;
  const fullText = doc.getText();
  const sel = editor.selection;
  const Pos = vscode.Position || ((line, character) => ({ line, character }));
  const Range = vscode.Range || ((start, end) => ({ start, end }));

  const hasSelection = Boolean(
    sel && (sel.isEmpty === false ||
      (sel.start && sel.end && (sel.start.line !== sel.end.line || sel.start.character !== sel.end.character)))
  );

  let targetRange;
  let originalSlice;
  if (hasSelection) {
    const startLine = Math.min(sel.start.line, sel.end.line);
    let endLine = Math.max(sel.start.line, sel.end.line);
    const maxPos = sel.end.line >= sel.start.line ? sel.end : sel.start;
    if (maxPos.character === 0 && endLine > startLine) {
      endLine--;
    }
    const endLineText = typeof doc.lineAt === 'function'
      ? doc.lineAt(endLine).text
      : (fullText.split(/\r?\n/)[endLine] || '');
    targetRange = new Range(new Pos(startLine, 0), new Pos(endLine, endLineText.length));
    originalSlice = typeof doc.getText === 'function' && doc.getText.length >= 1
      ? doc.getText(targetRange)
      : fullText.split(/\r?\n/).slice(startLine, endLine + 1).join(fullText.includes('\r\n') ? '\r\n' : '\n');
  } else {
    const lines = fullText.split(/\r?\n/);
    const lastIdx = Math.max(0, lines.length - 1);
    targetRange = new Range(new Pos(0, 0), new Pos(lastIdx, lines[lastIdx].length));
    originalSlice = fullText;
  }

  const aligned = alignHdlText(originalSlice, doc.languageId);
  let changed = false;
  if (aligned !== originalSlice) {
    const applied = await editor.edit(builder => {
      builder.replace(targetRange, aligned);
    });
    if (applied === false) return false;
    changed = true;
  }

  vscode?.window?.showInformationMessage?.('已完成代码列对齐。');
  return changed;
}

// ============================================================================
// 2. Pure Testbench Generator & Interactive Wizard
// ============================================================================

function isScalarPort(port) {
  const r = compactSpaces(port?.rangeText);
  return !r;
}

function detectClockAndResetPorts(ports = []) {
  const inputPorts = ports.filter(p => {
    const d = String(p.direction || '').toLowerCase();
    return d === 'input' || d === 'in' || d === '';
  });

  const strictClkRe = /^(?:i_|in_|sys_|s_axis_|m_axis_)?(?:aclk|clk|clock)(?:_i|_in|\d*|_?\d+m(?:hz)?)?$/i;
  const looseClkRe = /(?:aclk|clk|clock)/i;
  const excludeClkAuxRe = /(?:clk_en|clken|clk_valid|clk_div|clk_sel|clk_out)/i;

  let clkPort = inputPorts.find(p => isScalarPort(p) && strictClkRe.test(p.name))
    || inputPorts.find(p => isScalarPort(p) && looseClkRe.test(p.name) && !excludeClkAuxRe.test(p.name))
    || inputPorts.find(p => strictClkRe.test(p.name));

  const remainingInputs = inputPorts.filter(p => p !== clkPort);
  const strictRstRe = /^(?:i_|in_|sys_|s_axis_|m_axis_)?(?:aresetn|areset_n|rst_n|reset_n|rstn|resetn|arst_n|srst_n|rst|reset|arst|srst)(?:_i|_in)?$/i;
  const looseRstRe = /(?:aresetn|areset_n|rst_n|reset_n|rstn|resetn|reset|rst)/i;

  const rstPort = remainingInputs.find(p => isScalarPort(p) && strictRstRe.test(p.name))
    || remainingInputs.find(p => isScalarPort(p) && looseRstRe.test(p.name))
    || remainingInputs.find(p => strictRstRe.test(p.name));

  let activeLow = true;
  if (rstPort) {
    activeLow = /(?:\b|_)(?:rst_n|reset_n|rstn|resetn|aresetn|areset_n|arst_n|srst_n)(?:\b|_)|n$/i.test(rstPort.name);
  }

  return { clkPort, rstPort, activeLow };
}

function splitVerilogPortDimensions(port) {
  const full = compactSpaces(port?.rangeText);
  const unpacked = compactSpaces(port?.unpackedRangeText);
  if (!full) return { packed: '', unpacked: '' };
  if (unpacked && full.endsWith(unpacked)) {
    return {
      packed: full.slice(0, full.length - unpacked.length).trim(),
      unpacked,
    };
  }
  // Convert VHDL `(7 downto 0)` / `(0 to 7)` if instantiating VHDL entity in Verilog TB
  const vhdlRange = /^\(\s*(.+?)\s+(?:downto|to)\s+(.+?)\s*\)$/i.exec(full);
  if (vhdlRange) {
    return { packed: `[${vhdlRange[1].trim()}:${vhdlRange[2].trim()}]`, unpacked: '' };
  }
  return { packed: full, unpacked: '' };
}

function buildVhdlTestbench(template, options = {}) {
  const dutName = template.name;
  const tbName = options.tbName || `tb_${dutName}`;
  const clkPeriod = Number(options.clkPeriod) > 0 ? Number(options.clkPeriod) : 10;
  const freqMHz = Math.round(1000 / clkPeriod);
  const { clkPort, rstPort, activeLow } = detectClockAndResetPorts(template.ports || []);

  const declLines = [];
  for (const param of template.parameters || []) {
    const typeText = compactSpaces(param.typeText) || 'integer';
    if (typeText.toLowerCase() === 'type') continue;
    const defVal = compactSpaces(param.defaultValue) || '8';
    declLines.push(`    constant ${param.name} : ${typeText} := ${defVal};`);
  }
  declLines.push(`    constant CLK_PERIOD : time := ${clkPeriod} ns; -- ${freqMHz} MHz 仿真时钟周期`);

  for (const port of template.ports || []) {
    const baseType = compactSpaces(port.typeText) || 'std_logic';
    const range = compactSpaces(port.rangeText);
    const fullType = range
      ? (range.startsWith('(') ? `${baseType}${range}` : `${baseType} ${range}`)
      : baseType;
    const isInput = ['in', 'input', ''].includes(String(port.direction || '').toLowerCase());
    let initText = '';
    if (isInput) {
      if (port === rstPort) {
        const assertBit = activeLow ? `'0'` : `'1'`;
        initText = range ? ` := (others => ${assertBit})` : ` := ${assertBit}`;
      } else if (/std_logic_vector|unsigned|signed/i.test(fullType) || range.startsWith('(')) {
        initText = ` := (others => '0')`;
      } else if (/integer|natural|positive/i.test(fullType)) {
        initText = ' := 0';
      } else if (/boolean/i.test(fullType)) {
        initText = ' := false';
      } else {
        initText = ` := '0'`;
      }
    }
    declLines.push(`    signal ${port.name} : ${fullType}${initText};`);
  }
  declLines.push('    signal sim_done : boolean := false;');

  const alignedDecls = alignHdlText(declLines.join('\n'), 'vhdl');
  const dutInst = formatInstantiation(template, {
    targetLanguage: 'vhdl',
    instanceName: `u_${dutName}`,
    indent: '    ',
    indentUnit: '    ',
    includeComments: true,
  });

  const lines = [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'use ieee.numeric_std.all;',
    '',
    `-- 仿真测试平台: ${tbName}`,
    `entity ${tbName} is`,
    `end entity ${tbName};`,
    '',
    `architecture sim of ${tbName} is`,
    alignedDecls,
    'begin',
    '',
    '    -- 待测模块 (DUT) 实例化',
    dutInst,
  ];

  if (clkPort) {
    lines.push(
      '',
      '    -- 时钟发生进程',
      '    p_clk : process',
      '    begin',
      '        while not sim_done loop',
      `            ${clkPort.name} <= '0';`,
      '            wait for CLK_PERIOD / 2;',
      `            ${clkPort.name} <= '1';`,
      '            wait for CLK_PERIOD / 2;',
      '        end loop;',
      '        wait;',
      '    end process p_clk;'
    );
  }

  lines.push(
    '',
    '    -- 复位释放与测试激励进程',
    '    p_stim : process',
    '    begin'
  );
  if (rstPort) {
    lines.push(`        ${rstPort.name} <= '${activeLow ? '0' : '1'}';`);
  }
  for (const port of template.ports || []) {
    const isInput = ['in', 'input', ''].includes(String(port.direction || '').toLowerCase());
    if (!isInput || port === clkPort || port === rstPort) continue;
    const range = compactSpaces(port.rangeText);
    const fullType = `${port.typeText || ''} ${range}`;
    if (/std_logic_vector|unsigned|signed/i.test(fullType) || range.startsWith('(')) {
      lines.push(`        ${port.name} <= (others => '0');`);
    } else if (/integer|natural|positive/i.test(fullType)) {
      lines.push(`        ${port.name} <= 0;`);
    } else if (/boolean/i.test(fullType)) {
      lines.push(`        ${port.name} <= false;`);
    } else {
      lines.push(`        ${port.name} <= '0';`);
    }
  }
  lines.push('        wait for 100 ns;');
  if (clkPort) {
    lines.push(`        wait until rising_edge(${clkPort.name});`);
  }
  if (rstPort) {
    lines.push(`        ${rstPort.name} <= '${activeLow ? '1' : '0'}';`);
  }
  lines.push(
    '        wait for 200 ns;',
    '',
    '        -- 在此添加测试激励',
    '',
    '        wait for 100 ns;',
    '        sim_done <= true;',
    '        wait;',
    '    end process p_stim;',
    '',
    'end architecture sim;',
    ''
  );

  return lines.join('\n');
}

/**
 * Generate a complete, Chinese-commented runnable Testbench for a module/entity `template`.
 */
function buildTestbenchCode(template, options = {}) {
  if (!template?.name) {
    throw new Error('缺少有效的模块或实体模板信息。');
  }
  const targetLang = String(options.targetLanguage || (template.vhdl ? 'vhdl' : 'verilog')).toLowerCase();
  if (targetLang === 'vhdl') {
    return buildVhdlTestbench(template, options);
  }

  const isSv = targetLang === 'systemverilog' || targetLang === 'sv';
  const dutName = template.name;
  const tbName = options.tbName || `tb_${dutName}`;
  const timescale = options.timescale || '1ns / 1ps';
  const clkPeriod = Number(options.clkPeriod) > 0 ? Number(options.clkPeriod) : 10;
  const freqMHz = Math.round(1000 / clkPeriod);
  const { clkPort, rstPort, activeLow } = detectClockAndResetPorts(template.ports || []);

  const paramLines = [];
  for (const param of template.parameters || []) {
    const t = compactSpaces(param.typeText);
    if (t === 'type') continue;
    const def = compactSpaces(param.defaultValue) || '8';
    const prefix = t ? `parameter ${t}` : 'parameter';
    paramLines.push(`    ${prefix} ${param.name} = ${def};`);
  }
  paramLines.push(`    parameter CLK_PERIOD = ${clkPeriod}; // ${freqMHz} MHz 仿真时钟 (${clkPeriod}ns)`);

  const sigLines = [];
  for (const port of template.ports || []) {
    const dir = String(port.direction || '').toLowerCase();
    const isInput = dir === 'input' || dir === 'in' || dir === '';
    const isInout = dir === 'inout';
    const signed = /\bsigned\b/.test(port.typeText || '') ? ' signed' : '';
    const { packed, unpacked } = splitVerilogPortDimensions(port);
    const declKw = isInout ? 'wire' : (isSv ? 'logic' : (isInput ? 'reg' : 'wire'));
    const rangePart = packed ? ` ${packed}` : '';
    const unpackedPart = unpacked ? ` ${unpacked}` : '';
    sigLines.push(`    ${declKw}${signed}${rangePart} ${port.name}${unpackedPart};`);
  }

  const alignedParams = alignHdlText(paramLines.join('\n'), isSv ? 'systemverilog' : 'verilog');
  const alignedSigs = sigLines.length
    ? alignHdlText(sigLines.join('\n'), isSv ? 'systemverilog' : 'verilog')
    : '';

  const initAssignLines = [];
  for (const port of template.ports || []) {
    const dir = String(port.direction || '').toLowerCase();
    const isInput = dir === 'input' || dir === 'in' || dir === '';
    if (!isInput || port.unpackedRangeText) continue;
    if (port === rstPort) {
      initAssignLines.push(`        ${port.name} = ${activeLow ? '0' : '1'};`);
    } else {
      initAssignLines.push(`        ${port.name} = 0;`);
    }
  }
  const alignedInits = initAssignLines.length
    ? alignHdlText(initAssignLines.join('\n'), isSv ? 'systemverilog' : 'verilog')
    : '';

  const dutInst = formatInstantiation(template, {
    targetLanguage: 'verilog',
    instanceName: `u_${dutName}`,
    indent: '    ',
    indentUnit: '    ',
    includeComments: true,
  });

  const lines = [
    `\`timescale ${timescale}`,
    '',
    `// 仿真测试平台: ${tbName}`,
    `module ${tbName};`,
    '',
    '    // 参数与时钟周期定义',
    alignedParams,
  ];

  if (alignedSigs) {
    lines.push('', '    // 端口激励与观测信号声明', alignedSigs);
  }

  if (clkPort) {
    lines.push(
      '',
      '    // 生成仿真时钟',
      `    always #(CLK_PERIOD/2) ${clkPort.name} = ~${clkPort.name};`
    );
  }

  lines.push('', '    // 复位与测试激励流程', '    initial begin');
  if (alignedInits) {
    lines.push(alignedInits);
  }
  lines.push('        #100;');
  if (rstPort) {
    if (clkPort) {
      lines.push(`        @(posedge ${clkPort.name});`);
    }
    lines.push(`        ${rstPort.name} = ${activeLow ? '1' : '0'};`);
  }
  lines.push(
    '        #200;',
    '',
    '        // 在此添加测试激励',
    '',
    '        #100;',
    '        $finish;',
    '    end',
    '',
    '    // 待测模块 (DUT) 实例化',
    dutInst,
    '',
    'endmodule',
    ''
  );

  return lines.join('\n');
}

async function resolveDefaultTbDirectory(sourcePath, projectRoot) {
  const candidates = [];
  if (projectRoot) {
    candidates.push(path.join(projectRoot, 'sim'), path.join(projectRoot, 'tb'));
  }
  if (sourcePath) {
    const srcDir = path.dirname(sourcePath);
    const parentDir = path.dirname(srcDir);
    candidates.push(path.join(srcDir, 'sim'), path.join(parentDir, 'sim'), path.join(parentDir, 'tb'));
  }
  for (const dir of candidates) {
    try {
      const st = await fs.stat(dir);
      if (st.isDirectory()) return dir;
    } catch {
      // Directory does not exist; try next candidate
    }
  }
  return sourcePath ? path.dirname(sourcePath) : (projectRoot || process.cwd());
}

async function readModuleSourceText(filePath, vscode, helpers) {
  const normTarget = process.platform === 'win32'
    ? path.win32.resolve(filePath).toLowerCase()
    : path.resolve(filePath);
  for (const doc of vscode?.workspace?.textDocuments || []) {
    if (doc?.uri?.scheme === 'file' && doc.uri.fsPath) {
      const docKey = process.platform === 'win32'
        ? path.win32.resolve(doc.uri.fsPath).toLowerCase()
        : path.resolve(doc.uri.fsPath);
      if (docKey === normTarget && typeof doc.getText === 'function') {
        return doc.getText();
      }
    }
  }
  const ctx = helpers?.getContext?.() || {};
  if (ctx.texts?.has?.(normTarget)) return ctx.texts.get(normTarget);
  if (typeof helpers?.readSource === 'function') return helpers.readSource(filePath);
  return readSource(filePath, 'auto');
}

async function pickTemplateForTestbench(vscode, helpers = {}, resource) {
  const resourceUri = resource?.resourceUri ?? resource;
  const editor = vscode?.window?.activeTextEditor;

  // 1. Explicit resource URI from Explorer context menu
  if (resourceUri?.fsPath && /\.(?:v|sv|vh|svh|vhd|vhdl)$/i.test(resourceUri.fsPath)) {
    const text = await readModuleSourceText(resourceUri.fsPath, vscode, helpers);
    const templates = extractModuleTemplates(resourceUri.fsPath, text);
    if (templates.length === 1) {
      return { template: templates[0], sourcePath: resourceUri.fsPath };
    }
    if (templates.length > 1) {
      const picked = await vscode.window.showQuickPick(
        templates.map(t => ({ label: t.name, description: path.basename(resourceUri.fsPath), template: t })),
        { title: '选择要生成 Testbench 的模块或实体' }
      );
      return picked ? { template: picked.template, sourcePath: resourceUri.fsPath } : null;
    }
  }

  // 2. Active HDL editor
  if (editor?.document) {
    const doc = editor.document;
    const rawPath = doc.uri?.fsPath || '';
    const langExt = { verilog: 'v', systemverilog: 'sv', vhdl: 'vhd' }[String(doc.languageId || '').toLowerCase()];
    const vPath = /\.(?:v|sv|vh|svh|vhd|vhdl)$/i.test(rawPath)
      ? rawPath
      : (langExt ? `untitled.${langExt}` : '');
    if (vPath) {
      const text = doc.getText();
      const templates = extractModuleTemplates(vPath, text);
      if (templates.length === 1) {
        return { template: templates[0], sourcePath: rawPath || undefined, languageId: doc.languageId };
      }
      if (templates.length > 1) {
        if (editor.selection?.active && typeof doc.offsetAt === 'function') {
          const offset = doc.offsetAt(editor.selection.active);
          const enclosing = templates.find(t => {
            const ranges = t.bodyRanges?.length ? t.bodyRanges : [{ start: t.bodyStart, end: t.bodyEnd }];
            return ranges.some(r => offset >= r.start && offset <= r.end);
          });
          if (enclosing) {
            return { template: enclosing, sourcePath: rawPath || undefined, languageId: doc.languageId };
          }
        }
        const picked = await vscode.window.showQuickPick(
          templates.map(t => ({ label: t.name, description: rawPath ? path.basename(rawPath) : '当前文档', template: t })),
          { title: '选择要生成 Testbench 的模块或实体' }
        );
        return picked ? { template: picked.template, sourcePath: rawPath || undefined, languageId: doc.languageId } : null;
      }
    }
  }

  // 3. Project modules QuickPick fallback
  const ctx = helpers.getContext?.() || {};
  const index = helpers.index || helpers.getIndex?.() || ctx.index;
  const mods = helpers.getModules?.() || index?.modules?.({ declarationsOnly: true }) || [];
  if (!mods.length) {
    vscode?.window?.showInformationMessage?.('未找到可生成 Testbench 的模块，请先打开 HDL 源文件或加载工程。');
    return null;
  }

  const pickedMod = await vscode.window.showQuickPick(
    mods.map(m => ({
      label: m.name,
      description: m.path ? path.basename(m.path) : '',
      detail: m.path || '',
      mod: m,
    })),
    { title: '选择要生成 Testbench 的工程模块', matchOnDescription: true, matchOnDetail: true }
  );
  if (!pickedMod) return null;

  const text = await readModuleSourceText(pickedMod.mod.path, vscode, helpers);
  const templates = extractModuleTemplates(pickedMod.mod.path, text);
  const matched = templates.find(t => t.vhdl
    ? t.name.toLowerCase() === pickedMod.mod.name.toLowerCase()
    : t.name === pickedMod.mod.name) || templates[0];
  if (!matched) {
    vscode?.window?.showInformationMessage?.(`源文件中未找到模块 ${pickedMod.mod.name} 的端口声明。`);
    return null;
  }
  return { template: matched, sourcePath: pickedMod.mod.path };
}

async function writeBytesToUri(vscode, targetUri, bytes) {
  if (typeof vscode?.workspace?.fs?.writeFile === 'function') {
    await vscode.workspace.fs.writeFile(targetUri, bytes);
  } else if (targetUri?.fsPath) {
    await fs.mkdir(path.dirname(targetUri.fsPath), { recursive: true });
    await fs.writeFile(targetUri.fsPath, bytes);
  }
}

async function generateTestbenchWizard(vscode, helpers = {}, resource) {
  const chosen = await pickTemplateForTestbench(vscode, helpers, resource);
  if (!chosen) return undefined;

  const { template, sourcePath, languageId } = chosen;
  const isVhdl = Boolean(template.vhdl || /\.vhdl?$/i.test(sourcePath || '') || languageId === 'vhdl');
  const isSv = !isVhdl && (Boolean(/\.svh?$/i.test(sourcePath || '')) || languageId === 'systemverilog');
  const defaultExt = isVhdl ? '.vhd' : (isSv ? '.sv' : '.v');

  const ctx = helpers.getContext?.() || {};
  const project = helpers.getProject?.() || ctx.project;
  const rec = normalizeEncodingRecommendation(helpers.getRecommendedEncoding?.(), project);
  const encItems = buildEncodingQuickPickItems(rec);

  const pickedEnc = await vscode.window.showQuickPick(encItems, {
    title: `生成 Testbench (tb_${template.name})：选择文件字符编码`,
    placeHolder: `当前推荐编码：${rec.label}（${rec.reason}）`,
  });
  if (!pickedEnc) return undefined;

  const workspaceDir = vscode?.workspace?.workspaceFolders?.[0]?.uri?.fsPath;
  const defaultDir = await resolveDefaultTbDirectory(sourcePath, project?.root || workspaceDir);
  const defaultFile = path.join(defaultDir, `tb_${template.name}${defaultExt}`);
  const makeUri = vscode?.Uri?.file ? p => vscode.Uri.file(p) : p => ({ scheme: 'file', fsPath: p });

  const saveUri = await vscode.window.showSaveDialog({
    title: `保存 Testbench 仿真文件 (tb_${template.name})`,
    defaultUri: makeUri(defaultFile),
    filters: {
      'HDL Testbench': ['v', 'sv', 'vhd', 'vhdl'],
    },
  });
  if (!saveUri) return undefined;

  const savedExt = path.extname(saveUri.fsPath || defaultFile).toLowerCase();
  const targetLanguage = (savedExt === '.vhd' || savedExt === '.vhdl')
    ? 'vhdl'
    : (savedExt === '.sv' ? 'systemverilog' : (isSv && !savedExt ? 'systemverilog' : 'verilog'));
  const tbBaseName = path.basename(saveUri.fsPath || defaultFile, savedExt || defaultExt);
  const tbName = /^[A-Za-z_][A-Za-z0-9_]*$/.test(tbBaseName) ? tbBaseName : `tb_${template.name}`;

  const code = buildTestbenchCode(template, { targetLanguage, tbName });
  const bytes = encodeOutputText(code, pickedEnc.encoding, helpers.encodeText);
  await writeBytesToUri(vscode, saveUri, bytes);
  await vscode.window.showTextDocument?.(saveUri, { preview: false });
  vscode.window.showInformationMessage?.(`已生成仿真平台 ${path.basename(saveUri.fsPath || defaultFile)}（编码：${pickedEnc.encoding.toUpperCase()}）。`);
  return { uri: saveUri, code, encoding: pickedEnc.encoding, targetLanguage };
}

// ============================================================================
// 3. New FPGA Module Wizard
// ============================================================================

const VALID_MODULE_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function buildNewVerilogModule(name, preset, isSv) {
  const netIn = isSv ? 'logic' : 'wire';
  const varOut = isSv ? 'logic' : 'reg';
  const ffHeader = isSv
    ? 'always_ff @(posedge clk or negedge rst_n) begin'
    : 'always @(posedge clk or negedge rst_n) begin';
  const combHeader = isSv ? 'always_comb begin' : 'always @(*) begin';

  if (preset === 'comb') {
    return [
      `// 纯组合逻辑模块: ${name}`,
      `module ${name} #(`,
      '    parameter integer DATA_WIDTH = 8',
      ') (',
      `    input  ${netIn} [DATA_WIDTH-1:0] a_in,   // 输入数据 A`,
      `    input  ${netIn} [DATA_WIDTH-1:0] b_in,   // 输入数据 B`,
      `    input  ${netIn}                  sel_in, // 选择控制`,
      `    output ${varOut} [DATA_WIDTH-1:0] y_out   // 组合逻辑输出`,
      ');',
      '',
      '    // 组合逻辑：先赋默认值，防止综合产生意外锁存器 (Latch)',
      `    ${combHeader}`,
      "        y_out = {DATA_WIDTH{1'b0}};",
      '        if (sel_in) begin',
      '            y_out = b_in;',
      '        end else begin',
      '            y_out = a_in;',
      '        end',
      '    end',
      '',
      'endmodule',
      '',
    ].join('\n');
  }

  if (preset === 'fsm') {
    const stateDecl = isSv
      ? [
        '    // 状态枚举定义',
        '    typedef enum logic [1:0] {',
        "        S_IDLE = 2'd0,",
        "        S_RUN  = 2'd1,",
        "        S_DONE = 2'd2",
        '    } state_t;',
        '',
        '    state_t state;',
        '    state_t state_next;',
      ]
      : [
        '    // 状态编码定义',
        "    localparam [1:0] S_IDLE = 2'd0;",
        "    localparam [1:0] S_RUN  = 2'd1;",
        "    localparam [1:0] S_DONE = 2'd2;",
        '',
        '    reg [1:0] state;',
        '    reg [1:0] state_next;',
      ];

    return [
      `// 三段式状态机模块: ${name}`,
      `module ${name} (`,
      `    input  ${netIn} clk,       // 系统时钟`,
      `    input  ${netIn} rst_n,     // 异步低电平复位`,
      `    input  ${netIn} start_in,  // 启动脉冲`,
      `    input  ${netIn} stop_in,   // 完成条件`,
      `    output ${varOut} busy_out,  // 运行忙标志`,
      `    output ${varOut} done_out   // 完成脉冲输出`,
      ');',
      '',
      ...stateDecl,
      '',
      '    // 第一段：时序逻辑，同步更新状态寄存器',
      `    ${ffHeader}`,
      '        if (!rst_n) begin',
      '            state <= S_IDLE;',
      '        end else begin',
      '            state <= state_next;',
      '        end',
      '    end',
      '',
      '    // 第二段：组合逻辑，计算下一状态跳转条件',
      `    ${combHeader}`,
      '        state_next = state;',
      '        case (state)',
      '            S_IDLE: begin',
      '                if (start_in) begin',
      '                    state_next = S_RUN;',
      '                end',
      '            end',
      '            S_RUN: begin',
      '                if (stop_in) begin',
      '                    state_next = S_DONE;',
      '                end',
      '            end',
      '            S_DONE: begin',
      '                state_next = S_IDLE;',
      '            end',
      '            default: begin',
      '                state_next = S_IDLE;',
      '            end',
      '        endcase',
      '    end',
      '',
      '    // 第三段：时序逻辑，同步寄存器输出避免毛刺',
      `    ${ffHeader}`,
      '        if (!rst_n) begin',
      "            busy_out <= 1'b0;",
      "            done_out <= 1'b0;",
      '        end else begin',
      '            busy_out <= (state_next == S_RUN);',
      '            done_out <= (state_next == S_DONE);',
      '        end',
      '    end',
      '',
      'endmodule',
      '',
    ].join('\n');
  }

  if (preset === 'axis') {
    const axisFf = isSv
      ? 'always_ff @(posedge aclk or negedge aresetn) begin'
      : 'always @(posedge aclk or negedge aresetn) begin';
    return [
      `// AXI-Stream 握手流水模块: ${name}`,
      `module ${name} #(`,
      '    parameter integer DATA_WIDTH = 32',
      ') (',
      `    input  ${netIn}                  aclk,          // AXI 时钟`,
      `    input  ${netIn}                  aresetn,       // AXI 低电平异步复位`,
      `    input  ${netIn} [DATA_WIDTH-1:0] s_axis_tdata,  // 从接口输入数据`,
      `    input  ${netIn}                  s_axis_tvalid, // 从接口输入有效`,
      `    output ${netIn}                  s_axis_tready, // 从接口输入就绪`,
      `    input  ${netIn}                  s_axis_tlast,  // 从接口帧尾标志`,
      `    output ${varOut} [DATA_WIDTH-1:0] m_axis_tdata,  // 主接口输出数据`,
      `    output ${varOut}                  m_axis_tvalid, // 主接口输出有效`,
      `    input  ${netIn}                  m_axis_tready, // 主接口下游就绪`,
      `    output ${varOut}                  m_axis_tlast   // 主接口帧尾标志`,
      ');',
      '',
      '    // 下游空闲或下游已就绪时允许接收新数据（零气泡流水握手）',
      '    assign s_axis_tready = ~m_axis_tvalid | m_axis_tready;',
      '',
      `    ${axisFf}`,
      '        if (!aresetn) begin',
      "            m_axis_tvalid <= 1'b0;",
      "            m_axis_tdata  <= {DATA_WIDTH{1'b0}};",
      "            m_axis_tlast  <= 1'b0;",
      '        end else begin',
      '            if (s_axis_tvalid && s_axis_tready) begin',
      "                m_axis_tvalid <= 1'b1;",
      '                m_axis_tdata  <= s_axis_tdata;',
      '                m_axis_tlast  <= s_axis_tlast;',
      '            end else if (m_axis_tready) begin',
      "                m_axis_tvalid <= 1'b0;",
      '            end',
      '        end',
      '    end',
      '',
      'endmodule',
      '',
    ].join('\n');
  }

  // Default: `standard`
  return [
    `// 标准时序模块: ${name}`,
    `module ${name} #(`,
    '    parameter integer DATA_WIDTH = 8',
    ') (',
    `    input  ${netIn}                  clk,       // 系统时钟`,
    `    input  ${netIn}                  rst_n,     // 异步低电平复位`,
    `    input  ${netIn}                  valid_in,  // 输入有效使能`,
    `    input  ${netIn} [DATA_WIDTH-1:0] data_in,   // 输入数据`,
    `    output ${varOut}                  valid_out, // 输出有效标志`,
    `    output ${varOut} [DATA_WIDTH-1:0] data_out   // 输出数据`,
    ');',
    '',
    '    // 时序逻辑骨架：异步低电平复位，上升沿同步寄存',
    `    ${ffHeader}`,
    '        if (!rst_n) begin',
    "            valid_out <= 1'b0;",
    "            data_out  <= {DATA_WIDTH{1'b0}};",
    '        end else begin',
    '            valid_out <= valid_in;',
    '            if (valid_in) begin',
    '                data_out <= data_in;',
    '            end',
    '        end',
    '    end',
    '',
    'endmodule',
    '',
  ].join('\n');
}

function buildNewVhdlModule(name, preset) {
  if (preset === 'comb') {
    return [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'use ieee.numeric_std.all;',
      '',
      `-- 纯组合逻辑模块: ${name}`,
      `entity ${name} is`,
      '    generic (',
      '        DATA_WIDTH : positive := 8',
      '    );',
      '    port (',
      '        a_in   : in  std_logic_vector(DATA_WIDTH - 1 downto 0); -- 输入数据 A',
      '        b_in   : in  std_logic_vector(DATA_WIDTH - 1 downto 0); -- 输入数据 B',
      '        sel_in : in  std_logic;                                 -- 选择控制',
      '        y_out  : out std_logic_vector(DATA_WIDTH - 1 downto 0)  -- 组合逻辑输出',
      '    );',
      `end entity ${name};`,
      '',
      `architecture rtl of ${name} is`,
      'begin',
      '',
      '    -- 组合逻辑进程：完整覆盖所有分支避免产生锁存器',
      '    p_comb : process(a_in, b_in, sel_in)',
      '    begin',
      "        y_out <= (others => '0');",
      "        if sel_in = '1' then",
      '            y_out <= b_in;',
      '        else',
      '            y_out <= a_in;',
      '        end if;',
      '    end process p_comb;',
      '',
      'end architecture rtl;',
      '',
    ].join('\n');
  }

  if (preset === 'fsm') {
    return [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'use ieee.numeric_std.all;',
      '',
      `-- 三段式状态机模块: ${name}`,
      `entity ${name} is`,
      '    port (',
      '        clk      : in  std_logic; -- 系统时钟',
      '        rst_n    : in  std_logic; -- 异步低电平复位',
      '        start_in : in  std_logic; -- 启动脉冲',
      '        stop_in  : in  std_logic; -- 完成条件',
      '        busy_out : out std_logic; -- 运行忙标志',
      '        done_out : out std_logic  -- 完成脉冲输出',
      '    );',
      `end entity ${name};`,
      '',
      `architecture rtl of ${name} is`,
      '    type state_t is (S_IDLE, S_RUN, S_DONE);',
      '    signal state      : state_t := S_IDLE;',
      '    signal state_next : state_t := S_IDLE;',
      'begin',
      '',
      '    -- 第一段：状态寄存器更新',
      '    p_state_reg : process(clk, rst_n)',
      '    begin',
      "        if rst_n = '0' then",
      '            state <= S_IDLE;',
      '        elsif rising_edge(clk) then',
      '            state <= state_next;',
      '        end if;',
      '    end process p_state_reg;',
      '',
      '    -- 第二段：下一状态组合译码',
      '    p_state_next : process(state, start_in, stop_in)',
      '    begin',
      '        state_next <= state;',
      '        case state is',
      '            when S_IDLE =>',
      "                if start_in = '1' then",
      '                    state_next <= S_RUN;',
      '                end if;',
      '            when S_RUN =>',
      "                if stop_in = '1' then",
      '                    state_next <= S_DONE;',
      '                end if;',
      '            when S_DONE =>',
      '                state_next <= S_IDLE;',
      '        end case;',
      '    end process p_state_next;',
      '',
      '    -- 第三段：同步寄存器输出',
      '    p_output : process(clk, rst_n)',
      '    begin',
      "        if rst_n = '0' then",
      "            busy_out <= '0';",
      "            done_out <= '0';",
      '        elsif rising_edge(clk) then',
      "            if state_next = S_RUN then busy_out <= '1'; else busy_out <= '0'; end if;",
      "            if state_next = S_DONE then done_out <= '1'; else done_out <= '0'; end if;",
      '        end if;',
      '    end process p_output;',
      '',
      'end architecture rtl;',
      '',
    ].join('\n');
  }

  if (preset === 'axis') {
    return [
      'library ieee;',
      'use ieee.std_logic_1164.all;',
      'use ieee.numeric_std.all;',
      '',
      `-- AXI-Stream 握手流水模块: ${name}`,
      `entity ${name} is`,
      '    generic (',
      '        DATA_WIDTH : positive := 32',
      '    );',
      '    port (',
      '        aclk          : in  std_logic;                                 -- AXI 时钟',
      '        aresetn       : in  std_logic;                                 -- AXI 低电平异步复位',
      '        s_axis_tdata  : in  std_logic_vector(DATA_WIDTH - 1 downto 0); -- 从接口输入数据',
      '        s_axis_tvalid : in  std_logic;                                 -- 从接口输入有效',
      '        s_axis_tready : out std_logic;                                 -- 从接口输入就绪',
      '        s_axis_tlast  : in  std_logic;                                 -- 从接口帧尾标志',
      '        m_axis_tdata  : out std_logic_vector(DATA_WIDTH - 1 downto 0); -- 主接口输出数据',
      '        m_axis_tvalid : out std_logic;                                 -- 主接口输出有效',
      '        m_axis_tready : in  std_logic;                                 -- 主接口下游就绪',
      '        m_axis_tlast  : out std_logic                                  -- 主接口帧尾标志',
      '    );',
      `end entity ${name};`,
      '',
      `architecture rtl of ${name} is`,
      "    signal m_valid_reg : std_logic := '0';",
      '    signal s_ready_int : std_logic;',
      'begin',
      '',
      '    s_ready_int   <= (not m_valid_reg) or m_axis_tready;',
      '    s_axis_tready <= s_ready_int;',
      '    m_axis_tvalid <= m_valid_reg;',
      '',
      '    p_pipe : process(aclk, aresetn)',
      '    begin',
      "        if aresetn = '0' then",
      "            m_valid_reg  <= '0';",
      "            m_axis_tdata <= (others => '0');",
      "            m_axis_tlast <= '0';",
      '        elsif rising_edge(aclk) then',
      "            if s_axis_tvalid = '1' and s_ready_int = '1' then",
      "                m_valid_reg  <= '1';",
      '                m_axis_tdata <= s_axis_tdata;',
      '                m_axis_tlast <= s_axis_tlast;',
      "            elsif m_axis_tready = '1' then",
      "                m_valid_reg  <= '0';",
      '            end if;',
      '        end if;',
      '    end process p_pipe;',
      '',
      'end architecture rtl;',
      '',
    ].join('\n');
  }

  // Default: `standard`
  return [
    'library ieee;',
    'use ieee.std_logic_1164.all;',
    'use ieee.numeric_std.all;',
    '',
    `-- 标准时序模块: ${name}`,
    `entity ${name} is`,
    '    generic (',
    '        DATA_WIDTH : positive := 8',
    '    );',
    '    port (',
    '        clk       : in  std_logic;                                 -- 系统时钟',
    '        rst_n     : in  std_logic;                                 -- 异步低电平复位',
    '        valid_in  : in  std_logic;                                 -- 输入有效使能',
    '        data_in   : in  std_logic_vector(DATA_WIDTH - 1 downto 0); -- 输入数据',
    '        valid_out : out std_logic;                                 -- 输出有效标志',
    '        data_out  : out std_logic_vector(DATA_WIDTH - 1 downto 0)  -- 输出数据',
    '    );',
    `end entity ${name};`,
    '',
    `architecture rtl of ${name} is`,
    'begin',
    '',
    '    -- 时序逻辑骨架：异步低电平复位，上升沿同步寄存',
    '    p_seq : process(clk, rst_n)',
    '    begin',
    "        if rst_n = '0' then",
    "            valid_out <= '0';",
    "            data_out  <= (others => '0');",
    '        elsif rising_edge(clk) then',
    '            valid_out <= valid_in;',
    "            if valid_in = '1' then",
    '                data_out <= data_in;',
    '            end if;',
    '        end if;',
    '    end process p_seq;',
    '',
    'end architecture rtl;',
    '',
  ].join('\n');
}

/**
 * Pure HDL module skeleton generator supporting `standard`, `fsm`, `comb`, and `axis`
 * across `verilog`, `systemverilog`, and `vhdl`.
 */
function buildNewModuleCode({ name = 'new_module', language = 'verilog', preset = 'standard' } = {}) {
  const modName = String(name || 'new_module').trim();
  if (!VALID_MODULE_NAME_RE.test(modName)) {
    throw new Error(`非法模块名称 "${modName}"：模块名必须以字母或下划线开头，且仅包含字母、数字或下划线。`);
  }
  const lang = String(language || 'verilog').trim().toLowerCase();
  const normPreset = ['standard', 'fsm', 'comb', 'axis'].includes(String(preset || '').toLowerCase())
    ? String(preset).toLowerCase()
    : 'standard';

  if (lang === 'vhdl' || lang === 'vhd') {
    return buildNewVhdlModule(modName, normPreset);
  }
  const isSv = lang === 'systemverilog' || lang === 'sv';
  return buildNewVerilogModule(modName, normPreset, isSv);
}

async function resolveDefaultModuleDirectory(vscode, helpers, resource) {
  const resUri = resource?.resourceUri ?? resource;
  if (resUri?.fsPath) {
    try {
      const st = await fs.stat(resUri.fsPath);
      return st.isDirectory() ? resUri.fsPath : path.dirname(resUri.fsPath);
    } catch {
      return path.extname(resUri.fsPath) ? path.dirname(resUri.fsPath) : resUri.fsPath;
    }
  }
  const activeFile = vscode?.window?.activeTextEditor?.document?.uri?.fsPath;
  if (activeFile && vscode?.window?.activeTextEditor?.document?.uri?.scheme === 'file') {
    return path.dirname(activeFile);
  }
  const ctx = helpers?.getContext?.() || {};
  const project = helpers?.getProject?.() || ctx.project;
  if (project?.root) {
    for (const sub of ['rtl', 'src', 'hdl']) {
      const candidate = path.join(project.root, sub);
      try {
        const st = await fs.stat(candidate);
        if (st.isDirectory()) return candidate;
      } catch {
        // continue
      }
    }
    return project.root;
  }
  return vscode?.workspace?.workspaceFolders?.[0]?.uri?.fsPath || process.cwd();
}

async function createModuleWizard(vscode, helpers = {}, resource) {
  const rawName = await vscode.window.showInputBox({
    title: '新建 FPGA 模块向导 (1/4)：输入模块名称',
    prompt: '请输入模块或实体名称（仅含字母、数字、下划线，且不以数字开头）',
    value: 'new_module',
    validateInput: val => VALID_MODULE_NAME_RE.test(String(val || '').trim())
      ? null
      : '模块名称必须以字母或下划线开头，且仅包含字母、数字或下划线',
  });
  if (rawName === undefined) return undefined;
  const name = String(rawName).trim();
  if (!VALID_MODULE_NAME_RE.test(name)) {
    vscode.window.showWarningMessage?.('模块名称不合法，已取消创建。');
    return undefined;
  }

  const pickedLang = await vscode.window.showQuickPick([
    { label: 'Verilog (.v)', description: '经典 RTL 设计标准（推荐入门与通用工程）', language: 'verilog', ext: '.v' },
    { label: 'SystemVerilog (.sv)', description: '支持 logic / always_ff / always_comb / enum', language: 'systemverilog', ext: '.sv' },
    { label: 'VHDL (.vhd)', description: 'IEEE 1076 实体与结构体标准', language: 'vhdl', ext: '.vhd' },
  ], {
    title: `新建 FPGA 模块向导 (2/4)：选择硬件描述语言 (${name})`,
    placeHolder: '选择目标 HDL 语言类型',
  });
  if (!pickedLang) return undefined;

  const pickedPreset = await vscode.window.showQuickPick([
    { label: '标准时序模块', description: '含 clk、rst_n 低电平异步复位与时序逻辑骨架', preset: 'standard' },
    { label: '三段式状态机模块', description: '含状态定义、状态跳转与同步输出逻辑骨架', preset: 'fsm' },
    { label: '纯组合逻辑模块', description: '含防锁存器默认赋值与组合逻辑骨架', preset: 'comb' },
    { label: 'AXI-Stream 握手流水模块', description: '含 tvalid / tready / tdata 零气泡握手流水骨架', preset: 'axis' },
  ], {
    title: `新建 FPGA 模块向导 (3/4)：选择代码骨架模板 (${name}${pickedLang.ext})`,
    placeHolder: '选择最贴近当前设计功能的模块骨架',
  });
  if (!pickedPreset) return undefined;

  const ctx = helpers.getContext?.() || {};
  const project = helpers.getProject?.() || ctx.project;
  const rec = normalizeEncodingRecommendation(helpers.getRecommendedEncoding?.(), project);
  const encItems = buildEncodingQuickPickItems(rec);

  const pickedEnc = await vscode.window.showQuickPick(encItems, {
    title: `新建 FPGA 模块向导 (4/4)：选择文件字符编码 (${name}${pickedLang.ext})`,
    placeHolder: `当前推荐编码：${rec.label}（${rec.reason}）`,
  });
  if (!pickedEnc) return undefined;

  const defaultDir = await resolveDefaultModuleDirectory(vscode, helpers, resource);
  const defaultFile = path.join(defaultDir, `${name}${pickedLang.ext}`);
  const makeUri = vscode?.Uri?.file ? p => vscode.Uri.file(p) : p => ({ scheme: 'file', fsPath: p });

  const saveUri = await vscode.window.showSaveDialog({
    title: `保存新建 FPGA 模块 (${name}${pickedLang.ext})`,
    defaultUri: makeUri(defaultFile),
    filters: {
      'HDL Source': ['v', 'sv', 'vhd', 'vhdl'],
    },
  });
  if (!saveUri) return undefined;

  const code = buildNewModuleCode({
    name,
    language: pickedLang.language,
    preset: pickedPreset.preset,
  });
  const bytes = encodeOutputText(code, pickedEnc.encoding, helpers.encodeText);
  await writeBytesToUri(vscode, saveUri, bytes);
  await vscode.window.showTextDocument?.(saveUri, { preview: false });
  vscode.window.showInformationMessage?.(`已创建模块 ${path.basename(saveUri.fsPath || defaultFile)}（编码：${pickedEnc.encoding.toUpperCase()}）。`);
  return {
    uri: saveUri,
    code,
    name,
    language: pickedLang.language,
    preset: pickedPreset.preset,
    encoding: pickedEnc.encoding,
  };
}

// ============================================================================
// 4. Auto-Declare Missing Instance Wires
// ============================================================================

function collectParentDeclaredNames(docText, virtualPath, parentMod) {
  const declared = new Set();
  for (const sym of parentMod.symbols || []) {
    if (sym?.name) declared.add(sym.name);
  }
  for (const inst of parentMod.instances || []) {
    if (inst?.name) declared.add(inst.name);
  }

  const templates = extractModuleTemplates(virtualPath, docText);
  const matchingTpl = templates.find(t => t.name === parentMod.name);
  if (matchingTpl) {
    for (const p of matchingTpl.ports || []) declared.add(p.name);
    for (const param of matchingTpl.parameters || []) declared.add(param.name);
  }

  // Also scan user-defined typedef variable declarations inside parent module body (`my_type_t sig_a;`)
  const bodySlice = docText.slice(parentMod.bodyStart, parentMod.bodyEnd);
  const { tokens } = tokenize(bodySlice);
  for (let i = 0; i + 2 < tokens.length; i++) {
    const prev = i > 0 ? tokens[i - 1].value : ';';
    if (![';', 'end', 'begin'].includes(prev)) continue;
    if (tokens[i].kind === 'identifier' && !VERILOG_KEYWORDS_NO_WIRE.has(tokens[i].value) &&
        tokens[i + 1].kind === 'identifier' && !VERILOG_KEYWORDS_NO_WIRE.has(tokens[i + 1].value) &&
        [';', '=', ','].includes(tokens[i + 2].value)) {
      declared.add(tokens[i + 1].value);
    }
  }

  return declared;
}

function lineBoundsAt(text, offset) {
  let lineStart = offset;
  while (lineStart > 0 && text[lineStart - 1] !== '\n') lineStart--;
  let lineEnd = text.indexOf('\n', offset);
  if (lineEnd < 0) lineEnd = text.length;
  return { lineStart, lineEnd };
}

function resolveChildPortRangeForParent(childPort, childTemplate, instance, docText, parentDeclared) {
  const { packed } = splitVerilogPortDimensions(childPort);
  if (!packed) return '';

  // Build map of instance parameter overrides `.PARAM(EXPR)`
  const overrides = new Map();
  for (const pConn of instance.parameters || []) {
    if (!pConn?.name) continue;
    if (pConn.implicit) {
      overrides.set(pConn.name, pConn.name);
    } else if (Number.isInteger(pConn.expressionStart) && Number.isInteger(pConn.expressionEnd)) {
      const expr = docText.slice(pConn.expressionStart, pConn.expressionEnd).trim();
      if (expr) overrides.set(pConn.name, expr);
    }
  }

  const defaults = new Map();
  for (const param of childTemplate.parameters || []) {
    if (param?.name && param.defaultValue) {
      defaults.set(param.name, compactSpaces(param.defaultValue));
    }
  }

  // Substitute child parameter identifiers when overridden or undeclared in parent
  let substituted = packed.replace(/\b([A-Za-z_][A-Za-z0-9_$]*)\b/g, ident => {
    if (overrides.has(ident)) return overrides.get(ident);
    if (defaults.has(ident)) return defaults.get(ident);
    if (parentDeclared.has(ident)) return ident;
    return ident;
  });

  // Simplify `[16-1:0]` or `[32 - 1 : 0]` to `[15:0]` / `[31:0]` when purely integer `N - M`
  substituted = substituted.replace(/\[\s*(\d+)\s*-\s*(\d+)\s*:\s*(\d+)\s*\]/g, (_, a, b, lsb) => {
    const msb = Number(a) - Number(b);
    return msb >= 0 ? `[${msb}:${lsb}]` : `[${a}-${b}:${lsb}]`;
  });

  return substituted;
}

/**
 * Pure computation of missing bare-identifier `wire` declarations for the Verilog/SV
 * module instantiation containing (or nearest to) `cursorOffset`.
 */
function computeMissingInstanceWires(docText, filePath, cursorOffset = 0, lookupModuleTemplate) {
  const src = String(docText ?? '');
  const vPath = /\.(?:v|sv|vh|svh)$/i.test(String(filePath || '')) ? filePath : 'untitled.sv';
  const eol = src.includes('\r\n') ? '\r\n' : '\n';

  const tempIndex = new HdlIndex();
  const parsedMods = tempIndex.update(vPath, src);
  if (!parsedMods.length) {
    return { instance: null, templateFound: false, wires: [], insertOffset: 0, textToInsert: '' };
  }

  // Access internal parsed module with full instances & symbols via a second direct lookup
  const clampedOffset = Math.max(0, Math.min(src.length, Number(cursorOffset) || 0));
  let parentMod = parsedMods.find(m => clampedOffset >= m.bodyStart && clampedOffset <= m.bodyEnd);
  if (!parentMod) {
    parentMod = parsedMods.reduce((best, m) => {
      const dist = Math.min(Math.abs(clampedOffset - m.bodyStart), Math.abs(clampedOffset - m.bodyEnd));
      return !best || dist < best.dist ? { mod: m, dist } : best;
    }, null)?.mod;
  }
  if (!parentMod || !parentMod.instances?.length) {
    return { instance: null, templateFound: false, wires: [], insertOffset: 0, textToInsert: '' };
  }

  // Pick instantiation containing cursorOffset (including full start/end lines), else nearest in parentMod
  let targetInst = parentMod.instances.find(inst => {
    const startLine = lineBoundsAt(src, inst.bodyStart).lineStart;
    const endLine = lineBoundsAt(src, inst.bodyEnd).lineEnd;
    return clampedOffset >= startLine && clampedOffset <= endLine;
  });
  if (!targetInst) {
    targetInst = parentMod.instances.reduce((best, inst) => {
      const dist = Math.min(Math.abs(clampedOffset - inst.bodyStart), Math.abs(clampedOffset - inst.bodyEnd));
      return !best || dist < best.dist ? { inst, dist } : best;
    }, null)?.inst;
  }
  if (!targetInst) {
    return { instance: null, templateFound: false, wires: [], insertOffset: 0, textToInsert: '' };
  }

  const childTemplate = typeof lookupModuleTemplate === 'function'
    ? lookupModuleTemplate(targetInst.type)
    : undefined;
  const { lineStart: insertOffset } = lineBoundsAt(src, targetInst.bodyStart);
  const instLinePrefix = src.slice(insertOffset, targetInst.bodyStart);
  const baseIndent = /^[ \t]*/.exec(instLinePrefix)[0];

  if (!childTemplate || !Array.isArray(childTemplate.ports)) {
    return {
      instance: targetInst,
      templateFound: false,
      wires: [],
      insertOffset,
      textToInsert: '',
    };
  }

  const parentDeclared = collectParentDeclaredNames(src, vPath, parentMod);
  const childPortMap = new Map();
  for (const p of childTemplate.ports) {
    const key = childTemplate.vhdl ? p.name.toLowerCase() : p.name;
    if (!childPortMap.has(key)) childPortMap.set(key, p);
  }

  const wires = [];
  const addedSignals = new Set();

  for (const conn of targetInst.ports || []) {
    if (!conn?.name) continue;
    const formalKey = childTemplate.vhdl ? conn.name.toLowerCase() : conn.name;
    const childPort = childPortMap.get(formalKey);
    if (!childPort) continue;

    let sigName = '';
    if (conn.implicit) {
      sigName = conn.name;
    } else if (Number.isInteger(conn.expressionStart) && Number.isInteger(conn.expressionEnd) &&
               conn.expressionEnd > conn.expressionStart) {
      const exprSlice = src.slice(conn.expressionStart, conn.expressionEnd);
      const { tokens, hasDirectives } = tokenize(exprSlice);
      if (hasDirectives || tokens.length !== 1 || tokens[0].kind !== 'identifier' || tokens[0].escaped) {
        continue;
      }
      sigName = tokens[0].value;
    }

    if (!sigName || VERILOG_KEYWORDS_NO_WIRE.has(sigName)) continue;
    if (parentDeclared.has(sigName) || addedSignals.has(sigName)) continue;

    addedSignals.add(sigName);
    const signed = /\bsigned\b/.test(childPort.typeText || '');
    const rangeText = resolveChildPortRangeForParent(childPort, childTemplate, targetInst, src, parentDeclared);
    wires.push({
      name: sigName,
      portName: childPort.name,
      signed,
      rangeText,
    });
  }

  if (!wires.length) {
    return {
      instance: targetInst,
      templateFound: true,
      wires: [],
      insertOffset,
      textToInsert: '',
    };
  }

  const rawWireLines = wires.map(w => {
    const kw = w.signed ? 'wire signed' : 'wire';
    const rangePart = w.rangeText ? ` ${w.rangeText}` : '';
    return `${baseIndent}${kw}${rangePart} ${w.name};`;
  });
  const alignedBlock = alignHdlText(rawWireLines.join(eol), 'verilog');
  const textToInsert = alignedBlock + eol;

  return {
    instance: targetInst,
    templateFound: true,
    wires,
    insertOffset,
    textToInsert,
  };
}

async function resolveChildTemplateAsync(moduleName, vscode, helpers = {}) {
  if (typeof helpers.lookupModuleTemplate === 'function') {
    const direct = await helpers.lookupModuleTemplate(moduleName);
    if (direct) return direct;
  }

  // Check currently open documents first (handles unsaved / non-project open files)
  for (const doc of vscode?.workspace?.textDocuments || []) {
    const fsPath = doc?.uri?.fsPath || '';
    const langExt = { verilog: 'v', systemverilog: 'sv', vhdl: 'vhd' }[String(doc?.languageId || '').toLowerCase()];
    const vPath = /\.(?:v|sv|vh|svh|vhd|vhdl)$/i.test(fsPath) ? fsPath : (langExt ? `untitled.${langExt}` : '');
    if (!vPath || typeof doc.getText !== 'function') continue;
    const templates = extractModuleTemplates(vPath, doc.getText());
    const found = templates.find(t => t.vhdl ? t.name.toLowerCase() === moduleName.toLowerCase() : t.name === moduleName);
    if (found) return found;
  }

  // Check project HdlIndex
  const ctx = helpers.getContext?.() || {};
  const index = helpers.index || helpers.getIndex?.() || ctx.index;
  const mods = index?.modules?.({ declarationsOnly: true }) || [];
  const targetMod = mods.find(m => m.vhdl ? m.name.toLowerCase() === moduleName.toLowerCase() : m.name === moduleName);
  if (targetMod?.path) {
    const text = await readModuleSourceText(targetMod.path, vscode, helpers);
    const templates = extractModuleTemplates(targetMod.path, text);
    return templates.find(t => t.vhdl ? t.name.toLowerCase() === moduleName.toLowerCase() : t.name === moduleName);
  }

  return undefined;
}

function offsetToPosition(doc, text, offset, vscode) {
  if (typeof doc?.positionAt === 'function') return doc.positionAt(offset);
  const Pos = vscode?.Position || ((line, character) => ({ line, character }));
  let line = 0;
  let lastStart = 0;
  for (let idx = text.indexOf('\n'); idx >= 0 && idx < offset; idx = text.indexOf('\n', idx + 1)) {
    line++;
    lastStart = idx + 1;
  }
  return new Pos(line, offset - lastStart);
}

async function declareInstanceWires(vscode, helpers = {}) {
  const editor = vscode?.window?.activeTextEditor;
  if (!editor?.document) {
    vscode?.window?.showInformationMessage?.('请先在编辑器中打开包含模块例化的 Verilog / SystemVerilog 文件。');
    return { count: 0 };
  }
  const doc = editor.document;
  const lang = String(doc.languageId || '').toLowerCase();
  const fsPath = doc.uri?.fsPath || '';
  if (lang === 'vhdl' || /\.vhdl?$/i.test(fsPath)) {
    vscode?.window?.showInformationMessage?.('自动补充 wire 声明目前仅适用于 Verilog / SystemVerilog 模块例化。');
    return { count: 0 };
  }

  const docText = doc.getText();
  const cursorPos = editor.selection?.active || { line: 0, character: 0 };
  const cursorOffset = typeof doc.offsetAt === 'function'
    ? doc.offsetAt(cursorPos)
    : (() => {
      let line = 0, pos = 0;
      while (line < cursorPos.line && pos < docText.length) {
        const nl = docText.indexOf('\n', pos);
        if (nl < 0) return docText.length;
        pos = nl + 1;
        line++;
      }
      return Math.min(docText.length, pos + (cursorPos.character || 0));
    })();

  // First Probe to find which child module type is instantiated at cursorOffset
  const probe = computeMissingInstanceWires(docText, fsPath || 'untitled.sv', cursorOffset, () => undefined);
  if (!probe.instance) {
    vscode?.window?.showInformationMessage?.('当前模块中未找到模块例化语句。');
    return { count: 0 };
  }

  const childTemplate = await resolveChildTemplateAsync(probe.instance.type, vscode, helpers);
  if (!childTemplate) {
    vscode?.window?.showInformationMessage?.(`未找到子模块 ${probe.instance.type} 的端口定义，请先加载工程或打开该模块源文件。`);
    return { count: 0 };
  }

  const result = computeMissingInstanceWires(
    docText,
    fsPath || 'untitled.sv',
    cursorOffset,
    name => (name === probe.instance.type ? childTemplate : undefined)
  );

  if (!result.wires.length) {
    vscode?.window?.showInformationMessage?.('当前例化的连接信号均已声明，无需补充。');
    return { count: 0, instance: result.instance };
  }

  const insertPos = offsetToPosition(doc, docText, result.insertOffset, vscode);
  const applied = await editor.edit(builder => {
    builder.insert(insertPos, result.textToInsert);
  });
  if (applied === false) return { count: 0 };

  vscode?.window?.showInformationMessage?.(`已自动补充 ${result.wires.length} 条连线声明。`);
  return {
    count: result.wires.length,
    wires: result.wires,
    textInserted: result.textToInsert,
    instance: result.instance,
  };
}

class EditingTools {
  constructor(vscode, helpers = {}) {
    this.vscode = vscode;
    this.helpers = helpers;
  }

  alignCode() {
    return alignEditorCode(this.vscode);
  }

  generateTestbench(resource) {
    return generateTestbenchWizard(this.vscode, this.helpers, resource);
  }

  createModule(resource) {
    return createModuleWizard(this.vscode, this.helpers, resource);
  }

  declareInstanceWires() {
    return declareInstanceWires(this.vscode, this.helpers);
  }
}

module.exports = {
  alignHdlText,
  alignEditorCode,
  buildTestbenchCode,
  generateTestbenchWizard,
  buildNewModuleCode,
  createModuleWizard,
  computeMissingInstanceWires,
  declareInstanceWires,
  EditingTools,
  encodeTextFallback,
};
