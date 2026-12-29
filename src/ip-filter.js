'use strict';

const path = require('node:path');

/**
 * Multi-vendor IP core descriptor extensions across Vivado/ISE, Quartus,
 * Lattice Diamond/Radiant, Microchip Libero, and Gowin EDA.
 */
const IP_DESCRIPTOR_EXTENSIONS = Object.freeze(new Set([
  '.xci', '.xcix', '.xco',       // Xilinx / AMD Vivado & ISE
  '.ip', '.qip', '.sip', '.qsys', // Intel / Altera Quartus
  '.ipx', '.sbx', '.lpc',        // Lattice Diamond / Radiant
  '.cxf', '.cxz', '.ccz',        // Microchip / Microsemi Libero
  '.ipc', '.mod',                // Gowin EDA
]));

const HDL_FILE_EXTENSIONS = new Set(['.v', '.sv', '.vh', '.svh', '.vhd', '.vhdl']);
const VERILOG_UNIT_EXTENSIONS = new Set(['.v', '.sv']);
const VHDL_UNIT_EXTENSIONS = new Set(['.vhd', '.vhdl']);

/**
 * Generated internal IP implementation subdirectories that contain behavioral
 * simulation models, encrypted vendor primitives, synthesis wrappers, or
 * example designs rather than user RTL.
 */
const IP_INTERNAL_SKIP_SUBDIRS = new Set([
  'hdl',
  'sim',
  'synth',
  'doc',
  'docs',
  'example_design',
  'exdes',
  'simulation',
  'synthesis',
  'testbench',
  'greybox_tmp',
  'ipshared',
  'xgui',
]);

function isWindowsPath(p) {
  return /^[A-Za-z]:[\\/]/.test(String(p || '')) || /^\\\\/.test(String(p || ''));
}

function pathApiFor(p) {
  return process.platform === 'win32' || isWindowsPath(p) ? path.win32 : path.posix;
}

function normalizeFileKey(filePath) {
  if (!filePath) return '';
  let raw = String(filePath).trim();
  if (/^file:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      raw = decodeURIComponent(u.pathname);
      if (/^\/[A-Za-z]:/.test(raw)) raw = raw.slice(1);
    } catch {}
  }
  const win = process.platform === 'win32' || isWindowsPath(raw);
  return win ? path.win32.resolve(raw).toLowerCase() : path.resolve(raw);
}

function splitPathSegments(rawPath) {
  return String(rawPath || '').replace(/\\/g, '/').split('/').filter(Boolean);
}

function isIpDescriptorFile(filePath) {
  if (!filePath) return false;
  const ext = path.extname(String(filePath)).toLowerCase();
  return IP_DESCRIPTOR_EXTENSIONS.has(ext);
}

function isGenSegment(seg) {
  return /\.gen$/i.test(String(seg || ''));
}

function isIpContainerSegment(seg) {
  return /^ip(?:s|_cores|_repo)?$/i.test(String(seg || ''));
}

function hasGenAncestor(filePath) {
  const segs = splitPathSegments(filePath);
  for (let i = 0; i < segs.length - 1; i++) {
    if (isGenSegment(segs[i])) return true;
  }
  return false;
}

function hasGenOrIpAncestor(filePath) {
  const segs = splitPathSegments(filePath);
  for (let i = 0; i < segs.length - 1; i++) {
    if (isGenSegment(segs[i]) || isIpContainerSegment(segs[i])) return true;
  }
  return false;
}

function isInsideSubtree(filePath, dirPath) {
  if (!filePath || !dirPath) return false;
  const fk = normalizeFileKey(filePath).replace(/\\/g, '/');
  const dk = normalizeFileKey(dirPath).replace(/\\/g, '/').replace(/\/+$/, '');
  return fk === dk || fk.startsWith(`${dk}/`);
}

function isDirectChildOfDir(filePath, dirPath) {
  if (!filePath || !dirPath) return false;
  const api = pathApiFor(filePath);
  return normalizeFileKey(api.dirname(filePath)) === normalizeFileKey(dirPath);
}

/**
 * Fast directory-traversal pruning predicate for `*.gen` trees and IP core folders.
 *
 * Skips generated internal subdirectories (`hdl`, `sim`, `synth`, `doc`,
 * `example_design`, `exdes`, `simulation`, `synthesis`, `testbench`, `greybox_tmp`,
 * `ipshared`, `xgui`) inside `*.gen/**` or inside IP core directories, while
 * PRESERVING `*.gen/<fileset>/bd/<bd_name>/hdl` where Block Design top-level
 * `<bd_name>_wrapper.{v,vhd}` files live, and NEVER skipping user top-level
 * `sim/` or `rtl/` directories.
 */
function shouldSkipIpSubdir(dirName, parentContext = {}) {
  const name = String(dirName || '').trim();
  if (!name) return false;
  const lower = name.toLowerCase();
  if (!IP_INTERNAL_SKIP_SUBDIRS.has(lower)) return false;

  const ctx = typeof parentContext === 'string'
    ? { parentDir: parentContext }
    : (parentContext || {});
  const parentPath = String(ctx.parentDir || ctx.currentDir || ctx.relativePath || ctx.path || '');
  const segs = splitPathSegments(parentPath);

  const inGenTree = Boolean(ctx.inGenTree) || segs.some(isGenSegment);

  // Exception: preserve `*.gen/**/bd/<bd_name>/hdl` so `<bd_name>_wrapper.{v,vhd}` is discovered.
  if (lower === 'hdl' && inGenTree) {
    const parentName = segs[segs.length - 1] || '';
    const grandParentName = segs[segs.length - 2] || '';
    if (grandParentName.toLowerCase() === 'bd' && parentName && !isIpContainerSegment(parentName)) {
      return false;
    }
  }

  if (inGenTree) return true;

  let hasSiblingIpDescriptor = Boolean(ctx.hasIpDescriptor || ctx.inIpDir);
  if (!hasSiblingIpDescriptor && Array.isArray(ctx.siblingNames)) {
    hasSiblingIpDescriptor = ctx.siblingNames.some(isIpDescriptorFile);
  } else if (!hasSiblingIpDescriptor && Array.isArray(ctx.entries)) {
    hasSiblingIpDescriptor = ctx.entries.some(e => isIpDescriptorFile(typeof e === 'string' ? e : e?.name));
  }
  if (hasSiblingIpDescriptor) return true;

  // Check if parentPath is inside an IP core directory such as `.../ip/<ip_name>` or deeper
  for (let i = 0; i < segs.length - 1; i++) {
    if (isIpContainerSegment(segs[i])) {
      return true;
    }
  }

  return false;
}

const ALWAYS_EXCLUDED_ARTIFACT_RE = /_(?:sim_netlist|funcsim|timesim|rfs)$/i;
const AUX_IP_SUFFIX_RE = /^(.+)_(?:tmp|inst|syn|example_design|exdes|support|gt_common|block|clocks|resets|ooc)$/i;

function matchBlockDesignWrapper(filePath) {
  const norm = String(filePath || '').replace(/\\/g, '/');
  const m = norm.match(/\.gen\/.*\/bd\/([^/]+)\/hdl\/([^/]+_wrapper)\.(?:v|sv|vhd|vhdl)$/i);
  if (!m) return null;
  return { bdName: m[1], wrapperStem: m[2] };
}

/**
 * Classify collected HDL paths using discovered IP core filenames, pruning
 * duplicate generated IP implementations, simulation netlists, encrypted `*_rfs`
 * files, and bare `_inst`/`_tmp` templates while selecting AT MOST ONE clean
 * stub/declaration file per IP core.
 */
function filterIpArtifacts({ hdlFiles = [], ipDescriptorFiles = [], entryFile = null } = {}) {
  const entryKey = entryFile ? normalizeFileKey(entryFile) : '';
  const ipCoreMap = new Map(); // lowerIpName -> { name, descriptorPaths: [], dirPaths: [] }

  const registerIpCore = (rawName, descriptorPath = null, dirPath = null) => {
    const clean = String(rawName || '').trim();
    if (!clean) return null;
    const lower = clean.toLowerCase();
    let rec = ipCoreMap.get(lower);
    if (!rec) {
      rec = { name: clean, descriptorPaths: [], dirPaths: [] };
      ipCoreMap.set(lower, rec);
    }
    if (descriptorPath && !rec.descriptorPaths.some(p => normalizeFileKey(p) === normalizeFileKey(descriptorPath))) {
      rec.descriptorPaths.push(descriptorPath);
    }
    if (dirPath && !rec.dirPaths.some(p => normalizeFileKey(p) === normalizeFileKey(dirPath))) {
      rec.dirPaths.push(dirPath);
    }
    return rec;
  };

  // 1. Register IP cores from explicit IP descriptor files (.xci, .qip, .ip, .ipc, .ipx, .cxf, ...)
  for (const descPath of ipDescriptorFiles || []) {
    if (!descPath || !isIpDescriptorFile(descPath)) continue;
    const api = pathApiFor(descPath);
    const ext = api.extname(descPath);
    const stem = api.basename(descPath, ext);
    registerIpCore(stem, descPath, api.dirname(descPath));
  }

  // Also check if any IP descriptors were passed inside hdlFiles
  const cleanHdlInputs = [];
  const seenHdlKeys = new Set();
  for (const filePath of hdlFiles || []) {
    if (!filePath) continue;
    if (isIpDescriptorFile(filePath)) {
      const api = pathApiFor(filePath);
      registerIpCore(api.basename(filePath, api.extname(filePath)), filePath, api.dirname(filePath));
      continue;
    }
    const ext = path.extname(String(filePath)).toLowerCase();
    if (!HDL_FILE_EXTENSIONS.has(ext)) continue;
    const fk = normalizeFileKey(filePath);
    if (seenHdlKeys.has(fk)) continue;
    seenHdlKeys.add(fk);
    cleanHdlInputs.push(filePath);
  }

  // 2. Discover additional IP core names from *_stub.* / *_bb.* / *_sim_netlist.* inside *.gen/** or ip*/**
  for (const filePath of cleanHdlInputs) {
    if (!hasGenOrIpAncestor(filePath)) continue;
    const ext = path.extname(filePath).toLowerCase();
    const stem = path.basename(filePath, ext);
    const stubMatch = stem.match(/^(.+)_stub$/i);
    if (stubMatch) {
      registerIpCore(stubMatch[1], null, pathApiFor(filePath).dirname(filePath));
      continue;
    }
    const bbMatch = VERILOG_UNIT_EXTENSIONS.has(ext) && stem.match(/^(.+)_bb$/i);
    if (bbMatch) {
      registerIpCore(bbMatch[1], null, pathApiFor(filePath).dirname(filePath));
      continue;
    }
    const netlistMatch = stem.match(/^(.+)_sim_netlist$/i);
    if (netlistMatch) {
      registerIpCore(netlistMatch[1], null, null);
    }
  }

  // Detect dominant user RTL language outside *.gen so dual _stub.v + _stub.vhd picks the best match
  let hasUserVerilog = false;
  let hasUserVhdl = false;
  const userNonGenWrapperStems = new Set();
  for (const filePath of cleanHdlInputs) {
    if (hasGenAncestor(filePath)) continue;
    const ext = path.extname(filePath).toLowerCase();
    const stem = path.basename(filePath, ext);
    if (/_wrapper$/i.test(stem)) userNonGenWrapperStems.add(stem.toLowerCase());
    const stubBase = stem.replace(/_(?:stub|bb|tmp|inst|syn|sim_netlist|funcsim|timesim|rfs)$/i, '').toLowerCase();
    if (!ipCoreMap.has(stubBase) && !ipCoreMap.has(stem.toLowerCase())) {
      if (VERILOG_UNIT_EXTENSIONS.has(ext)) hasUserVerilog = true;
      else if (VHDL_UNIT_EXTENSIONS.has(ext)) hasUserVhdl = true;
    }
  }
  const preferVhdlStubs = hasUserVhdl && !hasUserVerilog;

  // 3. Classify every HDL file into userHdlFiles, per-IP stub candidates, or excludedIpFiles
  const userHdlFiles = [];
  const excludedIpFiles = [];
  const candidatesByIp = new Map(); // lowerIpName -> Array<{ path, kindRank, langRank, locRank }>

  const addStubCandidate = (lowerIp, candidate) => {
    let list = candidatesByIp.get(lowerIp);
    if (!list) {
      list = [];
      candidatesByIp.set(lowerIp, list);
    }
    list.push(candidate);
  };

  const langRankFor = ext => {
    const isVhdl = VHDL_UNIT_EXTENSIONS.has(ext);
    if (preferVhdlStubs) return isVhdl ? 0 : 1;
    return isVhdl ? 1 : 0;
  };

  for (const filePath of cleanHdlInputs) {
    const fk = normalizeFileKey(filePath);
    if (entryKey && fk === entryKey) {
      userHdlFiles.push(filePath);
      continue;
    }

    const ext = path.extname(filePath).toLowerCase();
    const stem = path.basename(filePath, ext);
    const stemLower = stem.toLowerCase();
    const inGen = hasGenAncestor(filePath);

    // Always exclude simulation netlists and encrypted *_rfs vendor library models
    if (ALWAYS_EXCLUDED_ARTIFACT_RE.test(stem)) {
      excludedIpFiles.push(filePath);
      continue;
    }

    // Check *_stub.{v,sv,vhd,vhdl} for known IP cores
    const stubMatch = stem.match(/^(.+)_stub$/i);
    if (stubMatch && ipCoreMap.has(stubMatch[1].toLowerCase())) {
      const lowerIp = stubMatch[1].toLowerCase();
      addStubCandidate(lowerIp, {
        path: filePath,
        kindRank: 1, // Priority 1: *_stub.*
        locRank: inGen ? 0 : 1, // Prefer *.gen stub over stale local copy
        langRank: langRankFor(ext),
      });
      continue;
    }

    // Check Quartus *_bb.{v,sv} blackbox stubs for known IP cores
    const bbMatch = VERILOG_UNIT_EXTENSIONS.has(ext) && stem.match(/^(.+)_bb$/i);
    if (bbMatch && ipCoreMap.has(bbMatch[1].toLowerCase())) {
      const lowerIp = bbMatch[1].toLowerCase();
      addStubCandidate(lowerIp, {
        path: filePath,
        kindRank: 2, // Priority 2: *_bb.{v,sv}
        locRank: inGen ? 1 : 0,
        langRank: langRankFor(ext),
      });
      continue;
    }

    // Inside *.gen/**: allow ONLY Block Design top-level `<bd>_wrapper.*` (if not already in user RTL)
    if (inGen) {
      const bdWrap = matchBlockDesignWrapper(filePath);
      if (bdWrap && !userNonGenWrapperStems.has(bdWrap.wrapperStem.toLowerCase())) {
        userHdlFiles.push(filePath);
      } else {
        excludedIpFiles.push(filePath);
      }
      continue;
    }

    // Exclude bare templates & auxiliary deliverables for known IP cores (<ip>_tmp, <ip>_inst, <ip>_syn, <ip>_support, ...)
    const auxMatch = stem.match(AUX_IP_SUFFIX_RE);
    if (auxMatch && ipCoreMap.has(auxMatch[1].toLowerCase())) {
      excludedIpFiles.push(filePath);
      continue;
    }

    // Exact `<ip_name>.{v,sv,vhd,vhdl}` outside *.gen
    if (ipCoreMap.has(stemLower) && (VERILOG_UNIT_EXTENSIONS.has(ext) || VHDL_UNIT_EXTENSIONS.has(ext))) {
      const core = ipCoreMap.get(stemLower);
      const sitsNextToDescriptor = core.dirPaths.some(dir => isDirectChildOfDir(filePath, dir));
      if (sitsNextToDescriptor || hasGenOrIpAncestor(filePath)) {
        addStubCandidate(stemLower, {
          path: filePath,
          kindRank: 3, // Priority 3: top-level <ip_name>.{v,sv,vhd,vhdl} next to descriptor (only used if no _stub / _bb)
          locRank: sitsNextToDescriptor ? 0 : 1,
          langRank: langRankFor(ext),
        });
        continue;
      }
    }

    // Exclude internal sub-modules sitting deep inside a known IP descriptor's dedicated IP directory
    // (e.g. `ip/pll_core/pll_core_0002.v` next to `ip/pll_core/pll_core.qip`)
    let insideDedicatedIpDir = false;
    for (const core of ipCoreMap.values()) {
      for (const descPath of core.descriptorPaths) {
        const descDir = pathApiFor(descPath).dirname(descPath);
        const dirBase = pathApiFor(descDir).basename(descDir).toLowerCase();
        // Only treat descDir as dedicated to this IP when the folder itself is named after the IP or sits under ip/
        if (
          (dirBase === core.name.toLowerCase() || hasGenOrIpAncestor(descPath)) &&
          isInsideSubtree(filePath, descDir)
        ) {
          insideDedicatedIpDir = true;
          break;
        }
      }
      if (insideDedicatedIpDir) break;
    }
    if (insideDedicatedIpDir) {
      excludedIpFiles.push(filePath);
      continue;
    }

    userHdlFiles.push(filePath);
  }

  // 4. Select AT MOST ONE winning stub/declaration file per IP core
  const ipStubFiles = [];
  for (const [lowerIp, core] of ipCoreMap.entries()) {
    const candidates = candidatesByIp.get(lowerIp);
    if (!candidates || !candidates.length) continue;
    candidates.sort((a, b) =>
      (a.kindRank - b.kindRank) ||
      (a.locRank - b.locRank) ||
      (a.langRank - b.langRank) ||
      a.path.localeCompare(b.path, 'en')
    );
    const winner = candidates[0];
    ipStubFiles.push({
      path: winner.path,
      ipName: core.name,
      isIpStub: true,
      origin: core.descriptorPaths[0] || null,
    });
    for (let i = 1; i < candidates.length; i++) {
      excludedIpFiles.push(candidates[i].path);
    }
  }

  const ipNames = new Set([...ipCoreMap.values()].map(c => c.name));
  return {
    userHdlFiles,
    ipStubFiles,
    ipStubPaths: ipStubFiles.map(item => item.path),
    ipNames,
    excludedIpFiles,
  };
}

/**
 * Prioritized `.xpr` IP stub resolver supporting both standard `<stem>.srcs` /
 * `<stem>.gen` layouts AND split `prj/<stem>.xpr` + `../ip/<name>/<name>.xci` +
 * `../<stem>.gen` enterprise directory structures.
 */
function resolveExternalXprIpStubs(xciPath, xprPath, designFileset = 'sources_1') {
  if (!xciPath || !xprPath) return [];
  const win = isWindowsPath(xprPath) || isWindowsPath(xciPath) || process.platform === 'win32';
  const api = win ? path.win32 : path.posix;

  const resolvedXpr = api.resolve(xprPath);
  const resolvedXci = api.resolve(xciPath);
  const xprDir = api.dirname(resolvedXpr);
  const stem = api.basename(resolvedXpr, api.extname(resolvedXpr));
  const ipName = api.basename(resolvedXci, api.extname(resolvedXci));
  const xciDir = api.dirname(resolvedXci);

  const filesets = [...new Set([designFileset || 'sources_1', 'sources_1'].filter(Boolean))];
  const rawCandidates = [];
  const pushStubsInDir = dir => {
    if (!dir) return;
    rawCandidates.push(
      api.join(dir, `${ipName}_stub.v`),
      api.join(dir, `${ipName}_stub.vhd`),
      api.join(dir, `${ipName}_stub.sv`),
      api.join(dir, `${ipName}_stub.vhdl`)
    );
  };

  // 1. Standard `<xprDir>/<stem>.gen/<relFromSrcs>/<name>_stub.{v,vhd}`
  const srcRoot = api.join(xprDir, `${stem}.srcs`);
  const relFromSrcs = api.relative(srcRoot, resolvedXci);
  if (relFromSrcs && relFromSrcs !== '..' && !relFromSrcs.startsWith(`..${api.sep}`) && !api.isAbsolute(relFromSrcs)) {
    pushStubsInDir(api.join(xprDir, `${stem}.gen`, api.dirname(relFromSrcs)));
  }

  // 2. `<xprDir>/<stem>.gen/<designFileset>/ip/<name>/<name>_stub.{v,vhd}` and `sources_1/ip/<name>/...`
  for (const fsName of filesets) {
    pushStubsInDir(api.join(xprDir, `${stem}.gen`, fsName, 'ip', ipName));
  }

  // 3. Parent-of-XPR `<parentOfXprDir>/<stem>.gen/...` (e.g. `prj/<stem>.xpr` + `../<stem>.gen/...`)
  const parentOfXprDir = api.dirname(xprDir);
  if (parentOfXprDir && parentOfXprDir !== xprDir) {
    const parentSrcRoot = api.join(parentOfXprDir, `${stem}.srcs`);
    const relFromParentSrcs = api.relative(parentSrcRoot, resolvedXci);
    if (
      relFromParentSrcs &&
      relFromParentSrcs !== '..' &&
      !relFromParentSrcs.startsWith(`..${api.sep}`) &&
      !api.isAbsolute(relFromParentSrcs)
    ) {
      pushStubsInDir(api.join(parentOfXprDir, `${stem}.gen`, api.dirname(relFromParentSrcs)));
    }
    for (const fsName of filesets) {
      pushStubsInDir(api.join(parentOfXprDir, `${stem}.gen`, fsName, 'ip', ipName));
    }
  }

  // 4. Sibling `<xciDir>/<name>_stub.{v,vhd}` and XCI-ancestor `<ancestor>/<stem>.gen/<fileset>/ip/<name>/...`
  pushStubsInDir(xciDir);
  const parentOfXciDir = api.dirname(xciDir);
  const grandParentOfXciDir = parentOfXciDir ? api.dirname(parentOfXciDir) : '';
  for (const anc of [parentOfXciDir, grandParentOfXciDir]) {
    if (!anc || anc === xciDir) continue;
    for (const fsName of filesets) {
      pushStubsInDir(api.join(anc, `${stem}.gen`, fsName, 'ip', ipName));
    }
  }

  const seen = new Set();
  const deduped = [];
  for (const candidate of rawCandidates) {
    const k = win ? candidate.toLowerCase() : candidate;
    if (seen.has(k)) continue;
    seen.add(k);
    deduped.push(candidate);
  }
  return deduped;
}

const UNKNOWN_MODULE_DIAG_PATTERNS = [
  /unknown module(?:\s+or\s+interface)?(?:\s+type)?[:\s]+[`'"<]?([A-Za-z_][\w$.]*)[`'">]?/i,
  /module\s+[`'"<]?([A-Za-z_][\w$.]*)[`'">]?\s+(?:is\s+not\s+defined|not\s+found)/i,
  /cannot\s+find\s+(?:module|entity|design\s+unit)\s+[`'"<]?([A-Za-z_][\w$.]*)[`'">]?/i,
  /instantiat(?:es|ion\s+of)\s+(?:unknown\s+module\s+)?[`'"<]?([A-Za-z_][\w$.]*)[`'">]?(?:\s+failed)?/i,
  /design\s+unit\s+[`'"<]?([A-Za-z_][\w$.]*)[`'">]?\s+not\s+found/i,
  /unresolved\s+module[:\s]+[`'"<]?([A-Za-z_][\w$.]*)[`'">]?/i,
  /entity\s+[`'"<]?([A-Za-z_][\w$.]*)[`'">]?\s+(?:is\s+not\s+compiled|not\s+found)/i,
];

function extractMissingModuleName(message) {
  const text = String(message || '').trim();
  if (!text) return '';
  for (const pattern of UNKNOWN_MODULE_DIAG_PATTERNS) {
    const m = pattern.exec(text);
    if (m && m[1]) {
      const raw = m[1];
      const dotIdx = raw.lastIndexOf('.');
      return dotIdx >= 0 ? raw.slice(dotIdx + 1) : raw;
    }
  }
  return '';
}

function buildLowerIpNameSet(ipNames) {
  const set = new Set();
  if (!ipNames) return set;
  const iter = ipNames instanceof Map ? ipNames.keys() : ipNames;
  for (const item of iter) {
    if (typeof item === 'string' && item.trim()) {
      set.add(item.trim().toLowerCase());
    } else if (item && typeof item.ipName === 'string') {
      set.add(item.ipName.trim().toLowerCase());
    }
  }
  return set;
}

function buildNormalizedFileSet(files) {
  const set = new Set();
  if (!files) return set;
  for (const item of files) {
    const raw = typeof item === 'string' ? item : item?.path;
    if (raw) set.add(normalizeFileKey(raw));
  }
  return set;
}

/**
 * Determine whether an LSP / compiler diagnostic should be suppressed because:
 * 1. It originates inside a generated IP stub or `*.gen/**` artifact file that
 *    is NOT the user's currently active editor file; OR
 * 2. It reports an `unknown module '<ip_name>'` in user RTL where `<ip_name>`
 *    matches a known IP descriptor in `ipNames` whose synthesis stub has not
 *    yet been generated on disk.
 */
function shouldSuppressIpDiagnostic({
  filePath = '',
  message = '',
  ipNames = null,
  generatedFiles = null,
  activeFilePath = '',
} = {}) {
  const lowerIpSet = buildLowerIpNameSet(ipNames);

  // 1. Suppress diagnostics emitted inside generated IP stubs / *.gen artifacts (unless actively viewed)
  if (filePath) {
    const fileKey = normalizeFileKey(filePath);
    const activeKey = activeFilePath ? normalizeFileKey(activeFilePath) : '';
    const isActiveFile = Boolean(activeKey && fileKey === activeKey);

    if (!isActiveFile) {
      const generatedSet = buildNormalizedFileSet(generatedFiles);
      if (generatedSet.has(fileKey)) return true;
      if (hasGenAncestor(filePath)) return true;

      const ext = path.extname(String(filePath)).toLowerCase();
      const stem = path.basename(String(filePath), ext);
      if (ALWAYS_EXCLUDED_ARTIFACT_RE.test(stem)) return true;

      const stubOrBb = stem.match(/^(.+)_(?:stub|bb)$/i);
      if (stubOrBb && (lowerIpSet.has(stubOrBb[1].toLowerCase()) || hasGenOrIpAncestor(filePath))) {
        return true;
      }
    }
  }

  // 2. Suppress false-positive "unknown module '<ip_name>'" in user RTL when <ip_name> is a known IP core
  if (message && lowerIpSet.size > 0) {
    const missingMod = extractMissingModuleName(message);
    if (missingMod && lowerIpSet.has(missingMod.toLowerCase())) {
      return true;
    }
  }

  return false;
}

module.exports = {
  IP_DESCRIPTOR_EXTENSIONS,
  IP_INTERNAL_SKIP_SUBDIRS,
  isIpDescriptorFile,
  shouldSkipIpSubdir,
  filterIpArtifacts,
  resolveExternalXprIpStubs,
  extractMissingModuleName,
  shouldSuppressIpDiagnostic,
};
