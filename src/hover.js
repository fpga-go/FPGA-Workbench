'use strict';

const path = require('node:path');
const { extractModuleTemplates } = require('./instantiation');

function fileKey(filePath) {
  if (!filePath) return '';
  const windowsPath = process.platform === 'win32' || /^[A-Za-z]:[\\/]/.test(filePath) || /^\\\\/.test(filePath);
  return windowsPath ? path.win32.resolve(filePath).toLowerCase() : path.resolve(filePath);
}

function isVhdlPath(filePath) {
  return /\.(?:vhd|vhdl)$/i.test(filePath || '');
}

function isSvPath(filePath) {
  return /\.svh?$/i.test(filePath || '');
}

function languageForPath(filePath) {
  if (isVhdlPath(filePath)) return 'vhdl';
  if (isSvPath(filePath)) return 'systemverilog';
  return 'verilog';
}

function lookupText(texts, filePath) {
  if (!texts || !filePath) return undefined;
  const key = fileKey(filePath);
  if (typeof texts.get === 'function') {
    if (texts.has(filePath)) return texts.get(filePath);
    if (texts.has(key)) return texts.get(key);
    for (const [entryKey, value] of texts.entries()) {
      if (fileKey(entryKey) === key) return value;
    }
    return undefined;
  }
  if (typeof texts === 'object') {
    if (Object.prototype.hasOwnProperty.call(texts, filePath)) return texts[filePath];
    if (Object.prototype.hasOwnProperty.call(texts, key)) return texts[key];
    for (const [entryKey, value] of Object.entries(texts)) {
      if (fileKey(entryKey) === key) return value;
    }
  }
  return undefined;
}

function lineNumberAt(text, offset) {
  if (typeof text !== 'string' || !Number.isInteger(offset) || offset < 0) return undefined;
  const clamped = Math.min(offset, text.length);
  let line = 1;
  for (let i = 0; i < clamped; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function extractLine(text, offset) {
  if (typeof text !== 'string' || !Number.isInteger(offset) || offset < 0) return '';
  const clamped = Math.min(offset, text.length);
  const start = text.lastIndexOf('\n', Math.max(0, clamped - 1)) + 1;
  let end = text.indexOf('\n', clamped);
  if (end < 0) end = text.length;
  return text.slice(start, end).replace(/\r$/, '').trim();
}

function inlineCode(text) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (!value) return '';
  if (!value.includes('`')) return `\`${value}\``;
  const ticks = '`'.repeat((value.match(/`+/g) || []).reduce((max, run) => Math.max(max, run.length), 0) + 1);
  return `${ticks} ${value} ${ticks}`;
}

function codeFence(lang, body) {
  const text = String(body || '').trim();
  if (!text) return '';
  return `\`\`\`${lang || ''}\n${text}\n\`\`\``;
}

function formatFallbackLocation(loc) {
  if (!loc?.path) return '';
  const name = path.basename(loc.path);
  return Number.isInteger(loc.line) ? `${name}:${loc.line}` : name;
}

function formatLoc(loc, formatLocation) {
  if (!loc) return '';
  if (typeof formatLocation === 'function') {
    const formatted = formatLocation(loc);
    if (formatted) return formatted;
  }
  return formatFallbackLocation(loc);
}

function resolveConstraintFormatter(formatConstraintMarkdown) {
  if (typeof formatConstraintMarkdown === 'function') return formatConstraintMarkdown;
  try {
    const constraints = require('./constraints');
    if (typeof constraints?.formatConstraintMarkdown === 'function') {
      return constraints.formatConstraintMarkdown;
    }
  } catch (_) {
    // Optional dependency during isolated unit tests.
  }
  return undefined;
}

function formatVhdlType(typeText, rangeText) {
  const type = String(typeText || '').trim();
  const range = String(rangeText || '').trim();
  if (!range) return type;
  if (range.startsWith('(')) return `${type}${range}`;
  return [type, range].filter(Boolean).join(' ');
}

function formatVerilogPortDecl(port) {
  const unpacked = String(port.unpackedRangeText || '').trim();
  let packed = String(port.rangeText || '').trim();
  if (unpacked && packed.endsWith(unpacked)) {
    packed = packed.slice(0, packed.length - unpacked.length).trim();
  }
  const typeText = String(port.typeText || '').trim();
  const prefix = [port.direction, typeText, packed].filter(Boolean).join(' ');
  const namePart = `${port.name}${unpacked ? ` ${unpacked}` : ''}`;
  return [prefix, namePart].filter(Boolean).join(' ').trim();
}

function formatVerilogParamDecl(param) {
  const typeText = String(param.typeText || '').trim();
  const def = String(param.defaultValue || '').trim();
  const lhs = ['parameter', typeText, param.name].filter(Boolean).join(' ');
  return def ? `${lhs} = ${def}` : lhs;
}

function formatVhdlPortDecl(port) {
  const typeText = formatVhdlType(port.typeText, port.rangeText);
  const rhs = [port.direction, typeText].filter(Boolean).join(' ');
  return rhs ? `${port.name} : ${rhs}` : port.name;
}

function formatVhdlGenericDecl(param) {
  const typeText = String(param.typeText || '').trim();
  const def = String(param.defaultValue || '').trim();
  const base = typeText ? `${param.name} : ${typeText}` : param.name;
  return def ? `${base} := ${def}` : base;
}

function formatTemplateHeader(template, vhdl) {
  const maxItems = 12;
  const params = template.parameters || [];
  const ports = template.ports || [];
  const lines = [];
  if (vhdl) {
    lines.push(`entity ${template.name} is`);
    if (params.length) {
      lines.push('  generic (');
      const slice = params.slice(0, maxItems);
      slice.forEach((p, idx) => {
        const semi = idx < slice.length - 1 ? ';' : '';
        lines.push(`    ${formatVhdlGenericDecl(p)}${semi}`);
      });
      if (params.length > maxItems) lines.push(`    -- ... (+${params.length - maxItems})`);
      lines.push('  );');
    }
    if (ports.length) {
      lines.push('  port (');
      const slice = ports.slice(0, maxItems);
      slice.forEach((p, idx) => {
        const semi = idx < slice.length - 1 ? ';' : '';
        lines.push(`    ${formatVhdlPortDecl(p)}${semi}`);
      });
      if (ports.length > maxItems) lines.push(`    -- ... (+${ports.length - maxItems})`);
      lines.push('  );');
    }
    lines.push(`end entity ${template.name};`);
  } else {
    if (params.length) {
      lines.push(`module ${template.name} #(`);
      const slice = params.slice(0, maxItems);
      slice.forEach((p, idx) => {
        const comma = idx < slice.length - 1 || params.length > maxItems ? ',' : '';
        lines.push(`  ${formatVerilogParamDecl(p)}${comma}`);
      });
      if (params.length > maxItems) lines.push(`  // ... (+${params.length - maxItems})`);
      lines.push(`) (${ports.length ? '' : ');'}`);
    } else {
      lines.push(`module ${template.name} (${ports.length ? '' : ');'}`);
    }
    if (ports.length) {
      const slice = ports.slice(0, maxItems);
      slice.forEach((p, idx) => {
        const comma = idx < slice.length - 1 || ports.length > maxItems ? ',' : '';
        lines.push(`  ${formatVerilogPortDecl(p)}${comma}`);
      });
      if (ports.length > maxItems) lines.push(`  // ... (+${ports.length - maxItems})`);
      lines.push(');');
    }
  }
  return lines.join('\n');
}

function findTemplateForModule(targetPath, targetText, modName, modStart, vhdl) {
  if (!targetPath || typeof targetText !== 'string') return undefined;
  let templates;
  try {
    templates = extractModuleTemplates(targetPath, targetText);
  } catch (_) {
    return undefined;
  }
  if (!templates.length) return undefined;
  if (Number.isInteger(modStart)) {
    const exact = templates.find(t => t.start === modStart);
    if (exact) return exact;
  }
  const targetName = vhdl ? String(modName || '').toLowerCase() : String(modName || '');
  return templates.find(t => (vhdl ? t.name.toLowerCase() : t.name) === targetName);
}

function findOwningModule(index, decl) {
  if (!index?.modules || !decl?.path) return undefined;
  const targetKey = fileKey(decl.path);
  const vhdl = isVhdlPath(decl.path);
  const mods = index.modules();
  if (decl.kind === 'module') {
    const exact = mods.find(m => fileKey(m.path) === targetKey && m.start === decl.start);
    if (exact) return exact;
  }
  const byRange = mods.find(m => {
    if (fileKey(m.path) === targetKey && decl.start >= m.bodyStart && decl.end <= m.bodyEnd) return true;
    return false;
  });
  if (byRange) return byRange;
  // Split-file VHDL: decl might be inside an entity or an architecture file linked to the entity.
  if (vhdl && index._files) {
    const file = index._files.get(targetKey);
    const unit = file?.units?.find(u => decl.start >= u.bodyStart && decl.end <= u.bodyEnd);
    if (unit) return unit._linkedEntity || unit;
  }
  return mods.find(m => fileKey(m.path) === targetKey && (vhdl ? m.name.toLowerCase() === String(decl.name || '').toLowerCase() : m.name === decl.name));
}

function findHoveredInstance(index, filePath, offset) {
  if (!index?._files || !filePath || !Number.isInteger(offset)) return undefined;
  const file = index._files.get(fileKey(filePath));
  if (!file) return undefined;
  const units = file.vhdl ? [...(file.modules || []), ...(file.architectures || [])] : (file.modules || []);
  for (const unit of units) {
    const list = file.vhdl ? (unit._ownInstances || unit.instances || []) : (unit.instances || []);
    for (const inst of list) {
      if ((offset >= inst.start && offset <= inst.end) || (offset >= inst.typeStart && offset <= inst.typeEnd)) {
        return { instance: inst, owner: unit._linkedEntity || unit, vhdl: !!file.vhdl };
      }
    }
  }
  return undefined;
}

function findDeclarationFromIndex(index, filePath, offset) {
  const local = index.localSignal?.(filePath, offset);
  const defs = index.definitions?.(filePath, offset) || [];
  if (defs.length) {
    const primary = defs[0];
    return {
      decl: primary,
      owner: local?.module || findOwningModule(index, primary),
      allDefs: defs
    };
  }
  if (local?.declaration) {
    return {
      decl: local.declaration,
      owner: local.module,
      allDefs: [local.declaration]
    };
  }
  return undefined;
}

function detectDeclKindLabel(decl, declLine, vhdl) {
  if (decl.kind === 'module') return vhdl ? 'entity' : 'module';
  if (decl.kind === 'parameter') {
    if (vhdl) return 'generic';
    if (/^\s*localparam\b/i.test(declLine)) return 'localparam';
    return 'parameter';
  }
  if (decl.kind === 'port') {
    return decl.direction ? `${decl.direction} port` : 'port';
  }
  if (decl.kind === 'signal' && vhdl && /^\s*(?:shared\s+)?variable\b/i.test(declLine)) {
    return 'variable';
  }
  return decl.kind || 'symbol';
}

function formatStructuralHover({ index, texts, filePath, offset, formatLocation, isTopModule }) {
  if (!index || !filePath || !Number.isInteger(offset)) return null;

  const instHit = findHoveredInstance(index, filePath, offset);
  const found = findDeclarationFromIndex(index, filePath, offset);
  if (!found && !instHit) return null;

  const parts = [];

  if (instHit && (!found || found.decl.kind === 'module')) {
    const { instance, vhdl } = instHit;
    const targetMod = found?.owner || findOwningModule(index, found?.decl || { path: filePath, name: instance.type, kind: 'module' });
    const targetPath = found?.decl?.path || targetMod?.path;
    const targetText = lookupText(texts, targetPath);
    const targetVhdl = isVhdlPath(targetPath || filePath);
    const lang = languageForPath(targetPath || filePath);
    const template = targetPath && targetText !== undefined
      ? findTemplateForModule(targetPath, targetText, instance.type, targetMod?.start, targetVhdl)
      : undefined;

    const topBadge = isTopModule ? ' (top)' : '';
    const header = `**(instance${topBadge})** \`${instance.name} : ${instance.type}\``;
    parts.push(header);

    const snippet = template
      ? formatTemplateHeader(template, targetVhdl)
      : (targetText !== undefined ? extractLine(targetText, found?.decl?.start ?? targetMod?.start ?? instance.start) : '');
    if (snippet) parts.push(codeFence(lang, snippet));

    if (found?.decl && formatLocation) {
      const locText = formatLoc(found.decl, formatLocation);
      if (locText) parts.push(`定义：${locText}`);
    } else if (vhdl && !found && instance.type) {
      parts.push(`类型：\`${instance.type}\``);
    }
    return parts.join('\n\n');
  }

  const { decl, owner } = found;
  const targetPath = decl.path || filePath;
  const targetText = lookupText(texts, targetPath);
  const vhdl = isVhdlPath(targetPath);
  const lang = languageForPath(targetPath);
  const declLine = targetText !== undefined ? extractLine(targetText, decl.start) : '';
  const template = owner && targetText !== undefined
    ? findTemplateForModule(owner.path || targetPath, lookupText(texts, owner.path || targetPath) ?? targetText, owner.name, owner.start, isVhdlPath(owner.path || targetPath))
    : undefined;

  let snippet = '';
  let kindLabel = detectDeclKindLabel(decl, declLine, vhdl);

  if (decl.kind === 'module') {
    const topBadge = isTopModule ? ' (top)' : '';
    parts.push(`**(${kindLabel}${topBadge})** \`${decl.name}\``);
    snippet = template ? formatTemplateHeader(template, vhdl) : declLine;
  } else if (decl.kind === 'port') {
    const match = template?.ports?.find(p => (vhdl ? p.name.toLowerCase() === decl.name.toLowerCase() : p.name === decl.name));
    if (match) {
      if (match.direction) kindLabel = `${match.direction} port`;
      snippet = vhdl ? formatVhdlPortDecl(match) : formatVerilogPortDecl(match);
    } else {
      snippet = declLine;
    }
    const qual = owner?.name ? `${owner.name}.${decl.name}` : decl.name;
    const topBadge = isTopModule ? ' (top)' : '';
    parts.push(`**(${kindLabel}${topBadge})** \`${qual}\``);
  } else if (decl.kind === 'parameter') {
    const match = template?.parameters?.find(p => (vhdl ? p.name.toLowerCase() === decl.name.toLowerCase() : p.name === decl.name));
    if (match && kindLabel !== 'localparam') {
      snippet = vhdl ? formatVhdlGenericDecl(match) : formatVerilogParamDecl(match);
    } else {
      snippet = declLine;
    }
    const qual = owner?.name ? `${owner.name}.${decl.name}` : decl.name;
    parts.push(`**(${kindLabel})** \`${qual}\``);
  } else {
    const qual = owner?.name ? `${owner.name}.${decl.name}` : decl.name;
    parts.push(`**(${kindLabel})** \`${qual}\``);
    snippet = declLine;
  }

  if (snippet) {
    parts.push(codeFence(lang, snippet));
  }

  if (formatLocation && decl.path) {
    const locObj = {
      ...decl,
      ...(targetText !== undefined && decl.line === undefined ? { line: lineNumberAt(targetText, decl.start) } : {})
    };
    const locText = formatLoc(locObj, formatLocation);
    if (locText) parts.push(`定义：${locText}`);
  }

  return parts.join('\n\n');
}

function formatParentLinksSection(parentLinks, formatLocation) {
  if (!Array.isArray(parentLinks) || !parentLinks.length) return '';
  const maxShown = 5;
  const lines = ['**上层连接**'];
  for (const link of parentLinks.slice(0, maxShown)) {
    const loc = formatLoc(link, formatLocation);
    const text = link?.text ? inlineCode(link.text) : '';
    if (loc && text) lines.push(`- ${loc} ${text}`);
    else if (loc) lines.push(`- ${loc}`);
    else if (text) lines.push(`- ${text}`);
  }
  if (parentLinks.length > maxShown) {
    lines.push(`- … 共 ${parentLinks.length} 处`);
  }
  return lines.join('\n');
}

function buildSymbolHover({
  index,
  texts,
  filePath,
  offset,
  slangHover,
  parentLinks,
  constraintInfo,
  formatLocation,
  isTopModule,
  formatConstraintMarkdown
}) {
  const parts = [];
  let range;

  if (slangHover?.markdown && String(slangHover.markdown).trim()) {
    parts.push(String(slangHover.markdown).trim());
    if (slangHover.range) range = slangHover.range;
  } else {
    const body = formatStructuralHover({ index, texts, filePath, offset, formatLocation, isTopModule });
    if (body) parts.push(body);
  }

  if (!parts.length) return null;

  const parentsSection = formatParentLinksSection(parentLinks, formatLocation);
  if (parentsSection) parts.push(parentsSection);

  if (constraintInfo) {
    const formatter = resolveConstraintFormatter(formatConstraintMarkdown);
    if (formatter) {
      const constraintSection = formatter(constraintInfo, formatLocation);
      if (constraintSection) parts.push(String(constraintSection).trim());
    }
  }

  return {
    markdown: parts.join('\n\n'),
    ...(range ? { range } : {})
  };
}

function buildConstraintHover({
  portRef,
  rtlPort,
  rtlDeclText,
  constraintInfo,
  formatLocation,
  formatConstraintMarkdown
}) {
  if (!portRef) return null;
  const parts = [];
  const refLabel = portRef.name || portRef.baseName || '';

  if (rtlPort?.name) {
    const suffix = refLabel && refLabel !== rtlPort.name ? `（引用 \`${refLabel}\`）` : '';
    parts.push(`**顶层端口** \`${rtlPort.name}\`${suffix}`);
  } else if (refLabel) {
    parts.push(`**约束端口引用** \`${refLabel}\``);
  }

  if (rtlDeclText && String(rtlDeclText).trim()) {
    parts.push(codeFence(languageForPath(rtlPort?.path), rtlDeclText));
  }

  if (rtlPort && formatLocation) {
    const locText = formatLoc(rtlPort, formatLocation);
    if (locText) parts.push(`定义：${locText}`);
  }

  if (constraintInfo) {
    const formatter = resolveConstraintFormatter(formatConstraintMarkdown);
    if (formatter) {
      const constraintSection = formatter(constraintInfo, formatLocation);
      if (constraintSection) parts.push(String(constraintSection).trim());
    }
  }

  return {
    markdown: parts.join('\n\n'),
    range: { start: portRef.start, end: portRef.end }
  };
}

module.exports = { buildSymbolHover, buildConstraintHover };
