'use strict';

const path = require('node:path');
const { tokenize, matchingPairs, split, statementEnd } = require('./verilog-tokens');
const { extractModuleTemplates } = require('./instantiation');

const HDL_COMPLETION_TRIGGER_CHARS = ['[', '_'];
const CONSTRAINT_COMPLETION_TRIGGER_CHARS = ['[', '"', '{', ' '];

const VERILOG_SIGNAL_TYPES = new Set([
  'wire', 'reg', 'logic', 'bit', 'byte', 'shortint', 'int', 'longint', 'integer',
  'genvar', 'tri', 'tri0', 'tri1', 'uwire', 'wand', 'wor', 'triand', 'trior', 'trireg',
  'supply0', 'supply1', 'var', 'time', 'real', 'realtime', 'shortreal',
]);

const VERILOG_PORT_DIRECTIONS = new Set(['input', 'output', 'inout', 'ref']);

const VERILOG_CORE_KEYWORDS = [
  'module', 'endmodule', 'input', 'output', 'inout', 'wire', 'reg',
  'parameter', 'localparam', 'assign', 'always', 'posedge', 'negedge',
  'begin', 'end', 'if', 'else', 'case', 'casez', 'casex', 'endcase', 'default',
  'for', 'while', 'repeat', 'forever', 'generate', 'endgenerate', 'genvar',
  'function', 'endfunction', 'task', 'endtask', 'initial', 'signed', 'unsigned',
  'fork', 'join', 'integer',
];

const SV_EXTRA_KEYWORDS = [
  'logic', 'always_ff', 'always_comb', 'always_latch', 'typedef', 'enum',
  'struct', 'union', 'packed', 'interface', 'endinterface', 'modport',
  'package', 'endpackage', 'import', 'unique', 'priority', 'bit', 'byte',
  'shortint', 'int', 'longint', 'join_any', 'join_none',
];

const VHDL_CORE_KEYWORDS = [
  'library', 'ieee', 'use', 'entity', 'is', 'port', 'generic', 'architecture',
  'of', 'begin', 'end', 'signal', 'constant', 'variable', 'type', 'subtype',
  'process', 'if', 'then', 'elsif', 'else', 'case', 'when', 'others',
  'for', 'while', 'loop', 'generate', 'component', 'map', 'downto', 'to',
  'in', 'out', 'inout', 'buffer', 'std_logic', 'std_logic_vector',
  'unsigned', 'signed', 'integer', 'natural', 'positive', 'boolean',
  'rising_edge', 'falling_edge', 'wait', 'until', 'null', 'open',
];

const CONSTRAINT_EXT_RE = /\.(?:xdc|sdc|fdc|ndc|pdc|lpf|prf|qsf|cst)$/i;
const CONSTRAINT_LANG_IDS = new Set(['xdc', 'sdc', 'fdc', 'ndc', 'pdc', 'lpf', 'prf', 'qsf', 'cst']);

const PORT_CONTEXT_RE = /\b(?:get_ports|LOCATE\s+COMP|IOBUF\s+PORT|FREQUENCY\s+PORT|set_io|ldc_set_location|ldc_set_port|set_location_assignment|set_instance_assignment|IO_LOC|IO_PORT|CLOCK_LOC|NET_LOC)\b/i;

function computeOffset(text, position) {
  const lineTarget = Math.max(0, Number(position?.line) || 0);
  const charTarget = Math.max(0, Number(position?.character) || 0);
  let line = 0;
  let lineStart = 0;
  while (line < lineTarget && lineStart < text.length) {
    const nl = text.indexOf('\n', lineStart);
    if (nl < 0) {
      return text.length;
    }
    lineStart = nl + 1;
    line++;
  }
  const nl = text.indexOf('\n', lineStart);
  const lineEnd = nl < 0 ? text.length : (nl > lineStart && text[nl - 1] === '\r' ? nl - 1 : nl);
  return Math.min(lineEnd, lineStart + charTarget);
}

function getLineText(document, text, lineIndex) {
  if (typeof document?.lineAt === 'function') {
    const lineObj = document.lineAt(lineIndex);
    if (typeof lineObj?.text === 'string') return lineObj.text;
  }
  const lines = String(text || '').split(/\r?\n/);
  return lines[lineIndex] || '';
}

function detectHdlKind(document) {
  const lang = String(document?.languageId || '').toLowerCase();
  const fsPath = String(document?.uri?.fsPath || document?.fileName || '');
  if (lang === 'vhdl' || /\.vhdl?$/i.test(fsPath)) return 'vhdl';
  if (lang === 'systemverilog' || /\.svh?$/i.test(fsPath)) return 'systemverilog';
  return 'verilog';
}

function virtualHdlPath(document, hdlKind) {
  const fsPath = String(document?.uri?.fsPath || document?.fileName || '');
  if (/\.(?:v|sv|vh|svh|vhd|vhdl)$/i.test(fsPath)) return fsPath;
  const ext = hdlKind === 'vhdl' ? 'vhd' : hdlKind === 'systemverilog' ? 'sv' : 'v';
  return `untitled.${ext}`;
}

/**
 * Determine whether `offset` in `text` falls inside a comment or string literal
 * for Verilog, SystemVerilog, or VHDL.
 */
function isCommentOrStringAtOffset(text, offset, languageId = 'verilog') {
  const s = String(text || '');
  const target = Math.max(0, Math.min(s.length, Number(offset) || 0));
  if (target === 0) return false;
  const isVhdl = String(languageId || '').toLowerCase() === 'vhdl';
  let i = 0;

  while (i < target) {
    // Block comment /* ... */ (valid in Verilog, SV, and VHDL-2008)
    if (s[i] === '/' && s[i + 1] === '*') {
      const close = s.indexOf('*/', i + 2);
      if (close < 0 || target <= close + 1) {
        return target >= i + 2;
      }
      i = close + 2;
      continue;
    }

    // Line comment
    if (!isVhdl && s[i] === '/' && s[i + 1] === '/') {
      const nl = s.indexOf('\n', i + 2);
      if (nl < 0 || target <= nl) {
        return target >= i + 2;
      }
      i = nl + 1;
      continue;
    }
    if (isVhdl && s[i] === '-' && s[i + 1] === '-') {
      const nl = s.indexOf('\n', i + 2);
      if (nl < 0 || target <= nl) {
        return target >= i + 2;
      }
      i = nl + 1;
      continue;
    }

    // Escaped identifier in Verilog / VHDL extended identifier
    if (s[i] === '\\') {
      if (isVhdl) {
        i++;
        while (i < s.length && s[i] !== '\r' && s[i] !== '\n') {
          if (s[i] === '\\') {
            if (s[i + 1] === '\\') { i += 2; continue; }
            i++;
            break;
          }
          i++;
        }
        continue;
      }
      i++;
      while (i < s.length && !/\s/.test(s[i])) i++;
      continue;
    }

    // String literal "..."
    if (s[i] === '"') {
      const start = i;
      i++;
      let closedAt = -1;
      if (isVhdl) {
        while (i < s.length && s[i] !== '\r' && s[i] !== '\n') {
          if (s[i] === '"') {
            if (s[i + 1] === '"') { i += 2; continue; }
            closedAt = i;
            i++;
            break;
          }
          i++;
        }
      } else {
        while (i < s.length) {
          if (s[i] === '\\') { i += 2; continue; }
          if (s[i] === '\n' || s[i] === '\r') break;
          if (s[i] === '"') {
            closedAt = i;
            i++;
            break;
          }
          i++;
        }
      }
      if (closedAt >= 0) {
        if (target > start && target <= closedAt) return true;
      } else {
        const lineBreak = s.indexOf('\n', start + 1);
        if (target > start && (lineBreak < 0 || target <= lineBreak)) return true;
      }
      continue;
    }

    // VHDL character literal 'x' (avoid confusing with attribute tick clk'event)
    if (isVhdl && s[i] === '\'' && s[i + 2] === '\'' && s[i + 1] !== '\r' && s[i + 1] !== '\n') {
      const prev = i > 0 ? s[i - 1] : '';
      if (!/[A-Za-z0-9_)\]]/.test(prev)) {
        if (target > i && target <= i + 2) return true;
        i += 3;
        continue;
      }
    }

    i++;
  }
  return false;
}

/**
 * Determine whether `offset` in a constraint document falls inside a comment.
 * Note: quotes `"..."` and braces `{...}` are intentionally NOT suppressed
 * because port names in `.cst`, `.lpf`, `.qsf`, and `.xdc` frequently appear inside quotes/braces.
 */
function isConstraintCommentAtOffset(text, offset, languageIdOrPath = 'xdc') {
  const s = String(text || '');
  const target = Math.max(0, Math.min(s.length, Number(offset) || 0));
  if (target === 0) return false;
  const tag = String(languageIdOrPath || '').toLowerCase();
  const isCst = tag === 'cst' || /\.cst$/i.test(tag);
  const isLpf = tag === 'lpf' || tag === 'prf' || /\.(?:lpf|prf)$/i.test(tag);
  const supportsSlashComments = isCst || isLpf;
  const supportsHashComments = !isCst;

  let i = 0;
  let inQuotes = false;
  while (i < target) {
    if (inQuotes) {
      if (s[i] === '\\') { i += 2; continue; }
      if (s[i] === '"' || s[i] === '\n' || s[i] === '\r') inQuotes = false;
      i++;
      continue;
    }
    if (s[i] === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (supportsSlashComments && s[i] === '/' && s[i + 1] === '*') {
      const close = s.indexOf('*/', i + 2);
      if (close < 0 || target <= close + 1) return target >= i + 2;
      i = close + 2;
      continue;
    }
    if (supportsSlashComments && s[i] === '/' && s[i + 1] === '/') {
      const nl = s.indexOf('\n', i + 2);
      if (nl < 0 || target <= nl) return target >= i + 2;
      i = nl + 1;
      continue;
    }
    if (supportsHashComments && s[i] === '#') {
      const nl = s.indexOf('\n', i + 1);
      if (nl < 0 || target <= nl) return target >= i + 1;
      i = nl + 1;
      continue;
    }
    i++;
  }
  return false;
}

function directionToChinese(direction, isTop = false) {
  const dir = String(direction || '').trim().toLowerCase();
  const prefix = isTop ? '顶层' : '';
  if (dir === 'input' || dir === 'in') return `${prefix}输入端口`;
  if (dir === 'output' || dir === 'out' || dir === 'buffer') return `${prefix}输出端口`;
  if (dir === 'inout' || dir === 'linkage') return `${prefix}双向端口`;
  if (dir === 'interface') return `${prefix}接口端口`;
  if (dir === 'ref') return `${prefix}引用端口`;
  return `${prefix}端口`;
}

function compactSpace(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function findEnclosingTemplate(templates, offset) {
  if (!Array.isArray(templates) || !templates.length) return undefined;
  for (const tpl of templates) {
    const ranges = tpl.bodyRanges?.length ? tpl.bodyRanges : [{ start: tpl.bodyStart, end: tpl.bodyEnd }];
    if (ranges.some(r => offset >= r.start && offset <= r.end)) return tpl;
  }
  return templates.length === 1 ? templates[0] : undefined;
}

function scanVerilogLocalDeclarations(text, bodyStart, bodyEnd, existingNames) {
  const slice = text.slice(bodyStart, bodyEnd);
  const { tokens } = tokenize(slice);
  const pairs = matchingPairs(tokens);
  const parameters = [];
  const signals = [];
  const seen = new Set(existingNames);

  // Skip module header up to first ';'
  let headerSemi = 0;
  while (headerSemi < tokens.length) {
    if (['(', '[', '{'].includes(tokens[headerSemi].value) && pairs.has(headerSemi)) {
      headerSemi = pairs.get(headerSemi) + 1;
      continue;
    }
    if (tokens[headerSemi].value === ';') {
      headerSemi++;
      break;
    }
    headerSemi++;
  }

  for (let i = headerSemi; i < tokens.length; i++) {
    const tok = tokens[i];
    const val = tok.escaped ? '' : tok.value;

    // Skip subroutine headers' parentheses or balanced groups when advancing
    if (['function', 'task', 'class'].includes(val)) {
      const closeKw = val === 'function' ? 'endfunction' : val === 'task' ? 'endtask' : 'endclass';
      let j = i + 1;
      while (j < tokens.length && (tokens[j].escaped || tokens[j].value !== closeKw)) j++;
      i = j;
      continue;
    }

    if (['(', '[', '{'].includes(val) && pairs.has(i)) {
      i = pairs.get(i);
      continue;
    }

    if (val === 'typedef') {
      i = statementEnd(tokens, pairs, i + 1, tokens.length);
      continue;
    }

    if (val === 'parameter' || val === 'localparam') {
      const end = statementEnd(tokens, pairs, i + 1, tokens.length);
      for (const [from, to] of split(tokens, pairs, i + 1, end)) {
        let sIdx = from;
        if (!tokens[sIdx]?.escaped && (tokens[sIdx]?.value === 'parameter' || tokens[sIdx]?.value === 'localparam')) {
          sIdx++;
        }
        let eqIdx = to;
        let nameTok;
        for (let k = sIdx; k < to; k++) {
          if (['(', '[', '{'].includes(tokens[k].value) && pairs.has(k)) { k = pairs.get(k); continue; }
          if (tokens[k].value === '=') { eqIdx = k; break; }
          if (tokens[k].kind === 'identifier') nameTok = tokens[k];
        }
        if (nameTok && !seen.has(nameTok.value)) {
          seen.add(nameTok.value);
          const defVal = eqIdx + 1 < to
            ? compactSpace(slice.slice(tokens[eqIdx + 1].start, tokens[to - 1].end))
            : '';
          parameters.push({ name: nameTok.value, defaultValue: defVal });
        }
      }
      i = end;
      continue;
    }

    if (VERILOG_PORT_DIRECTIONS.has(val)) {
      i = statementEnd(tokens, pairs, i + 1, tokens.length);
      continue;
    }

    if (VERILOG_SIGNAL_TYPES.has(val)) {
      const end = statementEnd(tokens, pairs, i + 1, tokens.length);
      let inheritedType = val;
      let inheritedRange = '';
      for (const [from, to] of split(tokens, pairs, i, end)) {
        let eqIdx = to;
        let nameIdx = -1;
        for (let k = from; k < to; k++) {
          if (['(', '[', '{'].includes(tokens[k].value) && pairs.has(k)) { k = pairs.get(k); continue; }
          if (tokens[k].value === '=') { eqIdx = k; break; }
          if (tokens[k].kind === 'identifier' && !VERILOG_SIGNAL_TYPES.has(tokens[k].value) &&
              !['signed', 'unsigned', 'const', 'var'].includes(tokens[k].value)) {
            nameIdx = k;
          }
        }
        if (nameIdx < 0) continue;
        let packedStart = nameIdx;
        while (packedStart > from && tokens[packedStart - 1]?.value === ']' && pairs.get(packedStart - 1) >= from) {
          packedStart = pairs.get(packedStart - 1);
        }
        if (packedStart > from) {
          inheritedType = compactSpace(slice.slice(tokens[from].start, tokens[packedStart - 1].end));
          inheritedRange = packedStart < nameIdx
            ? compactSpace(slice.slice(tokens[packedStart].start, tokens[nameIdx - 1].end))
            : '';
        } else if (from === i && packedStart === from) {
          inheritedRange = '';
        }
        const unpacked = nameIdx + 1 < eqIdx
          ? compactSpace(slice.slice(tokens[nameIdx + 1].start, tokens[eqIdx - 1].end))
          : '';
        const sigName = tokens[nameIdx].value;
        if (!seen.has(sigName)) {
          seen.add(sigName);
          const summary = [inheritedType, inheritedRange, unpacked].filter(Boolean).join(' ');
          signals.push({ name: sigName, typeSummary: summary });
        }
      }
      i = end;
    }
  }

  return { parameters, signals };
}

function stripVhdlComments(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '-' && text[i + 1] === '-') {
      const nl = text.indexOf('\n', i + 2);
      if (nl < 0) break;
      out += ' '.repeat(nl - i) + '\n';
      i = nl + 1;
      continue;
    }
    if (text[i] === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      if (close < 0) break;
      const chunk = text.slice(i, close + 2);
      out += chunk.replace(/[^\r\n]/g, ' ');
      i = close + 2;
      continue;
    }
    if (text[i] === '"') {
      out += text[i++];
      while (i < text.length && text[i] !== '\r' && text[i] !== '\n') {
        if (text[i] === '"' && text[i + 1] === '"') { out += '""'; i += 2; continue; }
        if (text[i] === '"') { out += '"'; i++; break; }
        out += ' ';
        i++;
      }
      continue;
    }
    out += text[i++];
  }
  return out;
}

function scanVhdlLocalDeclarations(text, ranges, existingNames) {
  const parameters = [];
  const signals = [];
  const seen = new Set([...existingNames].map(n => String(n).toLowerCase()));
  const targetRanges = ranges?.length ? ranges : [{ start: 0, end: text.length }];

  for (const r of targetRanges) {
    const rawSlice = text.slice(r.start, r.end);
    const clean = stripVhdlComments(rawSlice);
    const declRe = /\b(constant|signal|variable)\s+([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)*)\s*:\s*([^;]+);/gi;
    let m;
    while ((m = declRe.exec(clean)) !== null) {
      const kind = m[1].toLowerCase();
      const names = m[2].split(',').map(s => s.trim()).filter(Boolean);
      const rhsRaw = rawSlice.slice(m.index + m[0].indexOf(':') + 1, m.index + m[0].length - 1);
      const assignIdx = rhsRaw.indexOf(':=');
      const typeSummary = compactSpace(assignIdx >= 0 ? rhsRaw.slice(0, assignIdx) : rhsRaw);
      const defVal = assignIdx >= 0 ? compactSpace(rhsRaw.slice(assignIdx + 2)) : '';
      for (const name of names) {
        const lower = name.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        if (kind === 'constant') {
          parameters.push({ name, defaultValue: defVal, typeText: typeSummary });
        } else {
          signals.push({ name, typeSummary });
        }
      }
    }
  }
  return { parameters, signals };
}

/**
 * Extract ports, parameters/localparams, and internal signals for the module/entity
 * enclosing `offset` in `text`.
 */
function extractLocalHdlSymbols(filePath, text, offset = 0) {
  const isVhdl = /\.vhdl?$/i.test(filePath || '');
  const templates = extractModuleTemplates(filePath, text);
  const enclosing = findEnclosingTemplate(templates, offset);

  const ports = [];
  const parameters = [];
  const existing = new Set();

  if (enclosing) {
    for (const p of enclosing.ports || []) {
      ports.push(p);
      existing.add(isVhdl ? p.name.toLowerCase() : p.name);
    }
    for (const param of enclosing.parameters || []) {
      parameters.push(param);
      existing.add(isVhdl ? param.name.toLowerCase() : param.name);
    }
  }

  let extra = { parameters: [], signals: [] };
  if (isVhdl) {
    const ranges = enclosing?.bodyRanges?.length
      ? enclosing.bodyRanges
      : (enclosing ? [{ start: enclosing.bodyStart, end: enclosing.bodyEnd }] : [{ start: 0, end: text.length }]);
    extra = scanVhdlLocalDeclarations(text, ranges, existing);
  } else if (enclosing) {
    extra = scanVerilogLocalDeclarations(text, enclosing.bodyStart, enclosing.bodyEnd, existing);
  } else {
    extra = scanVerilogLocalDeclarations(`module __tmp;\n${text}\nendmodule`, 0, text.length + 24, existing);
  }

  return {
    enclosingModule: enclosing,
    ports,
    parameters: [...parameters, ...extra.parameters],
    signals: extra.signals,
  };
}

function makeCompletionItem(vscode, label, kindName, fallbackKind) {
  const kind = vscode?.CompletionItemKind?.[kindName] ?? fallbackKind;
  if (typeof vscode?.CompletionItem === 'function') {
    return new vscode.CompletionItem(label, kind);
  }
  return { label, kind };
}

class HdlCompletionProvider {
  constructor(vscode, getContext) {
    this.vscode = vscode;
    this.getContext = typeof getContext === 'function' ? getContext : () => undefined;
  }

  provideCompletionItems(document, position, token) {
    if (token?.isCancellationRequested || !document || !position) return [];
    const cfg = this.vscode?.workspace?.getConfiguration?.('fpgaWorkbench', document.uri);
    if (cfg && cfg.get('completion.enabled', true) === false) return [];

    const text = typeof document.getText === 'function' ? document.getText() : String(document.text || '');
    const offset = typeof document.offsetAt === 'function'
      ? document.offsetAt(position)
      : computeOffset(text, position);
    const hdlKind = detectHdlKind(document);

    if (isCommentOrStringAtOffset(text, offset, hdlKind)) {
      return [];
    }

    const vPath = virtualHdlPath(document, hdlKind);
    const { enclosingModule, ports, parameters, signals } = extractLocalHdlSymbols(vPath, text, offset);
    const items = [];
    const seenLabels = new Set();
    const isVhdl = hdlKind === 'vhdl';
    const normKey = name => isVhdl ? String(name).toLowerCase() : String(name);

    // 1. Ports (sorted first: 0_)
    for (const port of ports) {
      const k = normKey(port.name);
      if (seenLabels.has(k)) continue;
      seenLabels.add(k);
      const item = makeCompletionItem(this.vscode, port.name, 'Interface', 7);
      const dirText = directionToChinese(port.direction, false);
      const typePart = isVhdl && port.rangeText?.startsWith('(')
        ? `${compactSpace(port.typeText)}${compactSpace(port.rangeText)}`
        : [compactSpace(port.typeText), compactSpace(port.rangeText)].filter(Boolean).join(' ');
      item.detail = typePart ? `${dirText} ${typePart}` : dirText;
      item.sortText = `0_${port.name}`;
      item.insertText = port.name;
      items.push(item);
    }

    // 2. Parameters / Localparams (sorted second: 1_)
    for (const param of parameters) {
      const k = normKey(param.name);
      if (seenLabels.has(k)) continue;
      seenLabels.add(k);
      const item = makeCompletionItem(this.vscode, param.name, 'Constant', 20);
      const def = compactSpace(param.defaultValue);
      item.detail = def ? `参数 = ${def}` : (param.typeText ? `参数 ${compactSpace(param.typeText)}` : '参数');
      item.sortText = `1_${param.name}`;
      item.insertText = param.name;
      items.push(item);
    }

    // 3. Local Signals (sorted third: 2_)
    for (const sig of signals) {
      const k = normKey(sig.name);
      if (seenLabels.has(k)) continue;
      seenLabels.add(k);
      const item = makeCompletionItem(this.vscode, sig.name, 'Variable', 5);
      item.detail = sig.typeSummary ? `内部信号 ${sig.typeSummary}` : '内部信号';
      item.sortText = `2_${sig.name}`;
      item.insertText = sig.name;
      items.push(item);
    }

    // 4. Project Modules / Entities (sorted fourth: 3_)
    const ctx = this.getContext() || {};
    const projectModules = ctx.index?.modules?.({ declarationsOnly: true }) || [];
    const enclosingKey = enclosingModule ? normKey(enclosingModule.name) : '';
    const seenModules = new Set();
    for (const mod of projectModules) {
      if (!mod?.name) continue;
      const mKey = normKey(mod.name);
      if (mKey === enclosingKey || seenModules.has(mKey)) continue;
      seenModules.add(mKey);
      const item = makeCompletionItem(this.vscode, mod.name, 'Module', 8);
      const base = mod.path ? path.basename(mod.path) : 'project';
      item.detail = `工程模块 (${base})`;
      item.sortText = `3_${mod.name}`;
      item.insertText = mod.name;
      items.push(item);
    }

    // 5. Core HDL Keywords (sorted fifth: 4_)
    const keywords = isVhdl
      ? VHDL_CORE_KEYWORDS
      : hdlKind === 'systemverilog'
        ? [...VERILOG_CORE_KEYWORDS, ...SV_EXTRA_KEYWORDS]
        : VERILOG_CORE_KEYWORDS;
    const kwDetail = isVhdl ? 'VHDL 关键字' : hdlKind === 'systemverilog' ? 'SystemVerilog 关键字' : 'Verilog 关键字';
    for (const kw of keywords) {
      const k = normKey(kw);
      if (seenLabels.has(k)) continue;
      seenLabels.add(k);
      const item = makeCompletionItem(this.vscode, kw, 'Keyword', 13);
      item.detail = kwDetail;
      item.sortText = `4_${kw}`;
      item.insertText = kw;
      items.push(item);
    }

    return items;
  }
}

/**
 * Parse numeric bus range `[7:0]`, `[0:7]`, `(7 downto 0)`, or `(0 to 7)` into bit indices
 * when total width is between 1 and `maxBits` (default 64).
 */
function expandBusPortRange(rangeText, maxBits = 64) {
  const raw = compactSpace(rangeText);
  if (!raw) return [];
  // Match single packed dimension `[MSB:LSB]` or VHDL `(MSB downto LSB)` / `(LSB to MSB)`
  const verilogMatch = /^\[\s*([+-]?\d+)\s*:\s*([+-]?\d+)\s*\]$/.exec(raw);
  const vhdlMatch = !verilogMatch
    ? /^\(\s*([+-]?\d+)\s+(downto|to)\s+([+-]?\d+)\s*\)$/i.exec(raw)
    : null;
  const match = verilogMatch || vhdlMatch;
  if (!match) return [];
  const a = Number(match[1]);
  const b = Number(verilogMatch ? match[2] : match[3]);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return [];
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const width = hi - lo + 1;
  if (width <= 0 || width > maxBits) return [];
  const indices = [];
  for (let bit = lo; bit <= hi; bit++) indices.push(bit);
  return indices;
}

/**
 * Helper for `@integrator` to extract `{ name, direction, typeText, rangeText }[]`
 * from `Workbench`'s `topModules()` + `texts` / `dirtyDocs`.
 */
function extractTopPorts({ topModules = [], texts, dirtyDocs, normalizeKey } = {}) {
  const result = [];
  const seen = new Set();
  const keyFn = typeof normalizeKey === 'function'
    ? normalizeKey
    : p => (process.platform === 'win32' ? path.win32.resolve(String(p || '')).toLowerCase() : path.resolve(String(p || '')));

  for (const mod of topModules) {
    if (!mod?.path) continue;
    const k = keyFn(mod.path);
    const dirty = dirtyDocs?.get?.(k);
    const text = (typeof dirty?.getText === 'function' ? dirty.getText() : undefined) ?? texts?.get?.(k);
    if (typeof text === 'string') {
      const templates = extractModuleTemplates(mod.path, text);
      const isVhdl = Boolean(mod.vhdl || /\.vhdl?$/i.test(mod.path));
      const matched = templates.find(t => isVhdl
        ? t.name.toLowerCase() === String(mod.name || '').toLowerCase()
        : t.name === mod.name) || templates[0];
      if (matched?.ports?.length) {
        for (const p of matched.ports) {
          const pKey = isVhdl ? p.name.toLowerCase() : p.name;
          if (seen.has(pKey)) continue;
          seen.add(pKey);
          result.push({
            name: p.name,
            direction: p.direction || '',
            typeText: p.typeText || '',
            rangeText: p.rangeText || '',
          });
        }
        continue;
      }
    }
    for (const sym of mod.symbols || []) {
      if (sym.scopeId !== 0 || sym.kind !== 'port' || !sym.name) continue;
      if (seen.has(sym.name)) continue;
      seen.add(sym.name);
      result.push({
        name: sym.name,
        direction: sym.direction || '',
        typeText: sym.typeText || '',
        rangeText: sym.rangeText || '',
      });
    }
  }
  return result;
}

function isSupportedConstraintDocument(document) {
  const lang = String(document?.languageId || '').toLowerCase();
  if (CONSTRAINT_LANG_IDS.has(lang)) return true;
  const fsPath = String(document?.uri?.fsPath || document?.fileName || '');
  return CONSTRAINT_EXT_RE.test(fsPath);
}

class ConstraintCompletionProvider {
  constructor(vscode, getTopPorts) {
    this.vscode = vscode;
    this.getTopPorts = typeof getTopPorts === 'function' ? getTopPorts : () => [];
  }

  provideCompletionItems(document, position, token) {
    if (token?.isCancellationRequested || !document || !position) return [];
    const cfg = this.vscode?.workspace?.getConfiguration?.('fpgaWorkbench', document.uri);
    if (cfg && cfg.get('completion.enabled', true) === false) return [];
    if (!isSupportedConstraintDocument(document)) return [];

    const text = typeof document.getText === 'function' ? document.getText() : String(document.text || '');
    const offset = typeof document.offsetAt === 'function'
      ? document.offsetAt(position)
      : computeOffset(text, position);
    const fsPath = String(document?.uri?.fsPath || document?.fileName || document?.languageId || 'xdc');
    if (isConstraintCommentAtOffset(text, offset, fsPath)) return [];

    const lineText = getLineText(document, text, position.line);
    const linePrefix = lineText.slice(0, position.character);

    const hasPortContext = PORT_CONTEXT_RE.test(linePrefix);
    // Match trailing partial port reference such as `led`, `led[`, `led[2`
    const tokenMatch = /([A-Za-z_\\][A-Za-z0-9_$]*)(?:\[(\d*))?$/.exec(linePrefix);
    const bracketOnlyMatch = !tokenMatch ? /\[(\d*)$/.exec(linePrefix) : null;
    const isFlagPrefix = /(?:^|\s)-[A-Za-z_]*$/.test(linePrefix);

    if (isFlagPrefix) return [];
    if (!hasPortContext && !tokenMatch) return [];

    const topPorts = this.getTopPorts(document) || [];
    if (!topPorts.length) return [];

    const typedBase = tokenMatch ? tokenMatch[1] : '';
    const hasBracket = Boolean((tokenMatch && tokenMatch[2] !== undefined) || bracketOnlyMatch);
    const replaceStartChar = tokenMatch
      ? position.character - tokenMatch[0].length
      : (bracketOnlyMatch ? position.character - bracketOnlyMatch[0].length : position.character);

    let replaceRange;
    if (replaceStartChar < position.character && typeof this.vscode?.Range === 'function' && typeof this.vscode?.Position === 'function') {
      replaceRange = new this.vscode.Range(
        new this.vscode.Position(position.line, replaceStartChar),
        new this.vscode.Position(position.line, position.character)
      );
    }

    const items = [];
    for (const port of topPorts) {
      if (!port?.name) continue;
      const dirLabel = directionToChinese(port.direction, true);
      const rangeStr = compactSpace(port.rangeText);
      const detail = rangeStr ? `${dirLabel} ${rangeStr}` : dirLabel;
      const baseLower = port.name.toLowerCase();
      const typedLower = typedBase.toLowerCase();

      // Base port completion (skip only when user already typed `otherBus[`)
      if (!hasBracket || !typedBase || baseLower === typedLower) {
        if (!hasBracket) {
          const baseItem = makeCompletionItem(this.vscode, port.name, 'Interface', 7);
          baseItem.detail = detail;
          baseItem.sortText = `0_${port.name}`;
          baseItem.insertText = port.name;
          if (replaceRange) baseItem.range = replaceRange;
          items.push(baseItem);
        }
      }

      // Indexed bit completions for buses <= 64 bits when prefix has `[` or matches bus name
      const shouldExpandBits = hasBracket
        ? (!typedBase || baseLower === typedLower || baseLower.startsWith(typedLower))
        : (typedBase.length > 0 && baseLower.startsWith(typedLower));

      if (shouldExpandBits) {
        const bits = expandBusPortRange(rangeStr, 64);
        for (const bit of bits) {
          const bitLabel = `${port.name}[${bit}]`;
          const bitItem = makeCompletionItem(this.vscode, bitLabel, 'Interface', 7);
          bitItem.detail = detail;
          bitItem.sortText = `1_${port.name}_${String(bit).padStart(3, '0')}`;
          bitItem.insertText = bitLabel;
          if (replaceRange) bitItem.range = replaceRange;
          items.push(bitItem);
        }
      }
    }

    return items;
  }
}

function stripSingleLineComments(line, isVhdl) {
  let out = '';
  let i = 0;
  while (i < line.length) {
    if (!isVhdl && line[i] === '/' && line[i + 1] === '/') break;
    if (isVhdl && line[i] === '-' && line[i + 1] === '-') break;
    if (line[i] === '/' && line[i + 1] === '*') {
      const close = line.indexOf('*/', i + 2);
      if (close < 0) break;
      out += ' ';
      i = close + 2;
      continue;
    }
    if (line[i] === '"') {
      out += line[i++];
      while (i < line.length) {
        if (!isVhdl && line[i] === '\\') { out += line.slice(i, i + 2); i += 2; continue; }
        if (isVhdl && line[i] === '"' && line[i + 1] === '"') { out += '""'; i += 2; continue; }
        out += line[i];
        if (line[i++] === '"') break;
      }
      continue;
    }
    out += line[i++];
  }
  return out;
}

function hasBalancedParens(s) {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

function detectBlockOpenerOnLine(rawLine, languageId) {
  const isVhdl = languageId === 'vhdl';
  const stripped = stripSingleLineComments(rawLine, isVhdl).trimEnd();
  if (!stripped) return null;

  if (isVhdl) {
    if (/(?<![A-Za-z0-9_])if\b[\s\S]+\bthen$/i.test(stripped) && !/(?<![A-Za-z0-9_])elsif\b/i.test(stripped)) {
      return { kind: 'vhdl_if', closer: 'end if;' };
    }
    if (/(?<![A-Za-z0-9_])case\b[\s\S]+\bis$/i.test(stripped)) {
      return { kind: 'vhdl_case', closer: 'end case;' };
    }
    if (/(?<![A-Za-z0-9_])loop$/i.test(stripped) && !/(?<![A-Za-z0-9_])end\s+loop$/i.test(stripped)) {
      return { kind: 'vhdl_loop', closer: 'end loop;' };
    }
    return null;
  }

  // Verilog / SystemVerilog
  if (!/\bextern\b/.test(stripped) && /^\s*(?:module|macromodule)\s+[A-Za-z_\\][\s\S]*;$/.test(stripped) &&
      !/\bendmodule\b/.test(stripped)) {
    return { kind: 'module', closer: 'endmodule' };
  }
  if (/(?<![`A-Za-z0-9_$])begin(?:\s*:\s*[A-Za-z_][A-Za-z0-9_$]*)?$/.test(stripped)) {
    return { kind: 'begin', closer: 'end' };
  }
  const caseMatch = /(?<![`A-Za-z0-9_$])case[xz]?\s*(\([^;]*\))$/.exec(stripped);
  if (caseMatch && hasBalancedParens(caseMatch[1])) {
    return { kind: 'case', closer: 'endcase' };
  }
  if (/(?<![`A-Za-z0-9_$])generate$/.test(stripped)) {
    return { kind: 'generate', closer: 'endgenerate' };
  }
  if (/(?<![`A-Za-z0-9_$])fork(?:\s*:\s*[A-Za-z_][A-Za-z0-9_$]*)?$/.test(stripped)) {
    return { kind: 'fork', closer: 'join' };
  }
  return null;
}

function isVerilogBlockUnbalanced(text, offset, kind) {
  // Scope balance check to enclosing module..endmodule when possible
  const { tokens } = tokenize(text);
  if (kind === 'module') {
    let mods = 0;
    let endmods = 0;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.escaped || t.kind !== 'identifier') continue;
      const prev = i > 0 && !tokens[i - 1].escaped ? tokens[i - 1].value : '';
      if ((t.value === 'module' || t.value === 'macromodule') && prev !== 'extern') mods++;
      else if (t.value === 'endmodule') endmods++;
    }
    return mods > endmods;
  }
  let startIdx = 0;
  let endIdx = tokens.length;
  for (let i = 0; i < tokens.length; i++) {
    if (!tokens[i].escaped && (tokens[i].value === 'module' || tokens[i].value === 'macromodule')) {
      let j = i + 1;
      while (j < tokens.length && (tokens[j].escaped || tokens[j].value !== 'endmodule')) j++;
      const modStart = tokens[i].start;
      const modEnd = j < tokens.length ? tokens[j].end : text.length;
      if (offset >= modStart && offset <= modEnd) {
        startIdx = i;
        endIdx = Math.min(tokens.length, j + 1);
        break;
      }
      i = j;
    }
  }

  let openers = 0;
  let closers = 0;
  for (let i = startIdx; i < endIdx; i++) {
    const t = tokens[i];
    if (t.escaped || t.kind !== 'identifier') continue;
    const v = t.value;
    if (kind === 'begin') {
      if (v === 'begin') openers++;
      else if (v === 'end') closers++;
    } else if (kind === 'case') {
      if (v === 'case' || v === 'casez' || v === 'casex' || v === 'randcase') openers++;
      else if (v === 'endcase') closers++;
    } else if (kind === 'generate') {
      if (v === 'generate') openers++;
      else if (v === 'endgenerate') closers++;
    } else if (kind === 'fork') {
      if (v === 'fork') openers++;
      else if (v === 'join' || v === 'join_any' || v === 'join_none') closers++;
    }
  }
  return openers > closers;
}

function isVhdlBlockUnbalanced(text, kind) {
  const clean = stripVhdlComments(text);
  const words = clean.match(/[A-Za-z_][A-Za-z0-9_]*|;/g) || [];
  let openers = 0;
  let closers = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase();
    const prev = i > 0 ? words[i - 1].toLowerCase() : '';
    if (kind === 'vhdl_if') {
      if (w === 'if' && prev !== 'end') openers++;
      else if (prev === 'end' && w === 'if') closers++;
    } else if (kind === 'vhdl_case') {
      if (w === 'case' && prev !== 'end') openers++;
      else if (prev === 'end' && w === 'case') closers++;
    } else if (kind === 'vhdl_loop') {
      if (w === 'loop' && prev !== 'end') openers++;
      else if (prev === 'end' && w === 'loop') closers++;
    }
  }
  return openers > closers;
}

function visualIndentWidth(indent, tabSize = 4) {
  let col = 0;
  for (let i = 0; i < indent.length; i++) {
    col += indent[i] === '\t' ? (tabSize - (col % tabSize)) : 1;
  }
  return col;
}

function hasMatchingCloserAtBaseIndent(lines, startLine, baseIndent, openerInfo, isVhdl, tabSize) {
  const baseWidth = visualIndentWidth(baseIndent, tabSize);
  const closerPrefix = openerInfo.closer.replace(/;$/, '').trim().toLowerCase();
  const closerRe = openerInfo.kind === 'fork'
    ? /^join(?:_any|_none)?\b/
    : new RegExp(`^${closerPrefix.replace(/\s+/g, '\\s+')}\\b`, 'i');

  for (let ln = startLine; ln < lines.length; ln++) {
    const stripped = stripSingleLineComments(lines[ln], isVhdl).trim();
    if (!stripped) continue;
    const lineIndent = /^[ \t]*/.exec(lines[ln])[0];
    const width = visualIndentWidth(lineIndent, tabSize);
    if (width < baseWidth) return false;
    if (width === baseWidth) {
      return closerRe.test(stripped);
    }
  }
  return false;
}

class AutoCloseBlocks {
  constructor(vscode) {
    this.vscode = vscode;
    this._applying = false;
    this.lastEditPromise = Promise.resolve(false);
    this._subscription = vscode?.workspace?.onDidChangeTextDocument?.(event => {
      this.lastEditPromise = this.handleDocumentChange(event);
    });
  }

  dispose() {
    this._subscription?.dispose?.();
    this._subscription = undefined;
  }

  async handleDocumentChange(event) {
    if (this._applying || !event?.document || !Array.isArray(event.contentChanges)) return false;
    if (event.contentChanges.length !== 1) return false;
    // Skip Undo (1) and Redo (2)
    if (event.reason === 1 || event.reason === 2) return false;

    const doc = event.document;
    const lang = String(doc.languageId || '').toLowerCase();
    if (!['verilog', 'systemverilog', 'vhdl'].includes(lang)) return false;

    const cfg = this.vscode?.workspace?.getConfiguration?.('fpgaWorkbench', doc.uri);
    if (cfg && cfg.get('editing.autoCloseBlocks', true) === false) return false;

    const change = event.contentChanges[0];
    if (!change || (change.rangeLength !== undefined && change.rangeLength !== 0)) return false;
    if (!/^\r?\n[ \t]*$/.test(change.text)) return false;

    const editor = this.vscode?.window?.activeTextEditor;
    if (!editor || editor.document !== doc) return false;

    const prevLineNum = change.range?.start?.line;
    if (!Number.isInteger(prevLineNum) || prevLineNum < 0) return false;
    const newLineNum = prevLineNum + 1;

    const fullText = typeof doc.getText === 'function' ? doc.getText() : String(doc.text || '');
    const lines = fullText.split(/\r?\n/);
    if (newLineNum >= lines.length) return false;

    // Only trigger if the newly created line has no trailing code after the newline indentation
    const newLineText = lines[newLineNum];
    if (!/^[ \t]*$/.test(newLineText)) return false;

    const prevLineText = lines[prevLineNum];
    const isVhdl = lang === 'vhdl';
    const strippedPrevLine = stripSingleLineComments(prevLineText, isVhdl).trimEnd();
    if (!strippedPrevLine.trim()) return false;

    const prevLineCodeEndOffset = typeof doc.offsetAt === 'function' && typeof this.vscode?.Position === 'function'
      ? doc.offsetAt(new this.vscode.Position(prevLineNum, strippedPrevLine.length))
      : computeOffset(fullText, { line: prevLineNum, character: strippedPrevLine.length });

    // Ignore if the code portion of the previous line was inside a block comment or string literal
    if (isCommentOrStringAtOffset(fullText, prevLineCodeEndOffset, lang)) return false;

    const opener = detectBlockOpenerOnLine(prevLineText, lang);
    if (!opener) return false;
    const unbalanced = isVhdl
      ? isVhdlBlockUnbalanced(fullText, opener.kind)
      : isVerilogBlockUnbalanced(fullText, prevLineCodeEndOffset, opener.kind);
    if (!unbalanced) return false;

    const tabSizeRaw = Number(editor.options?.tabSize);
    const tabSize = Number.isInteger(tabSizeRaw) && tabSizeRaw > 0 ? tabSizeRaw : 4;
    const indentUnit = editor.options?.insertSpaces === false ? '\t' : ' '.repeat(tabSize);
    const baseIndent = /^[ \t]*/.exec(prevLineText)[0];

    if (hasMatchingCloserAtBaseIndent(lines, newLineNum + 1, baseIndent, opener, isVhdl, tabSize)) {
      return false;
    }

    const eol = change.text.startsWith('\r\n') ? '\r\n' : '\n';
    const desiredInnerIndent = baseIndent + indentUnit;
    const needsExtraInnerIndent = visualIndentWidth(newLineText, tabSize) <= visualIndentWidth(baseIndent, tabSize);
    const middleLineIndent = needsExtraInnerIndent ? desiredInnerIndent : newLineText;
    const prefixFix = needsExtraInnerIndent ? desiredInnerIndent : '';

    const Pos = this.vscode?.Position || ((line, character) => ({ line, character }));
    const Range = this.vscode?.Range || ((start, end) => ({ start, end }));
    const Sel = this.vscode?.Selection || ((anchor, active) => ({ anchor, active, start: anchor, end: active }));

    const insertText = `${prefixFix}${eol}${baseIndent}${opener.closer}`;
    this._applying = true;
    try {
      const applied = await editor.edit(builder => {
        if (needsExtraInnerIndent && typeof builder.replace === 'function') {
          builder.replace(
            new Range(new Pos(newLineNum, 0), new Pos(newLineNum, newLineText.length)),
            insertText
          );
        } else {
          builder.insert(new Pos(newLineNum, newLineText.length), `${eol}${baseIndent}${opener.closer}`);
        }
      }, { undoStopBefore: false, undoStopAfter: false });

      if (applied === false) return false;

      const cursorPos = new Pos(newLineNum, middleLineIndent.length);
      editor.selection = new Sel(cursorPos, cursorPos);
      if (Array.isArray(editor.selections)) {
        editor.selections = [editor.selection];
      }
      return true;
    } finally {
      this._applying = false;
    }
  }
}

module.exports = {
  HDL_COMPLETION_TRIGGER_CHARS,
  CONSTRAINT_COMPLETION_TRIGGER_CHARS,
  HdlCompletionProvider,
  ConstraintCompletionProvider,
  AutoCloseBlocks,
  isCommentOrStringAtOffset,
  isConstraintCommentAtOffset,
  extractLocalHdlSymbols,
  expandBusPortRange,
  extractTopPorts,
};
