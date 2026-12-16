"use strict";
var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};

// node_modules/fast-xml-parser/lib/fxp.cjs
var require_fxp = __commonJS({
  "node_modules/fast-xml-parser/lib/fxp.cjs"(exports2, module2) {
    (() => {
      "use strict";
      var t = { d: (e2, i2) => {
        for (var n2 in i2) t.o(i2, n2) && !t.o(e2, n2) && Object.defineProperty(e2, n2, { enumerable: true, get: i2[n2] });
      }, o: (t2, e2) => Object.prototype.hasOwnProperty.call(t2, e2), r: (t2) => {
        "undefined" != typeof Symbol && Symbol.toStringTag && Object.defineProperty(t2, Symbol.toStringTag, { value: "Module" }), Object.defineProperty(t2, "__esModule", { value: true });
      } }, e = {};
      t.r(e), t.d(e, { XMLBuilder: () => $e, XMLParser: () => ie, XMLValidator: () => Pe });
      const i = ":A-Za-z_\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD", n = new RegExp("^[" + i + "][" + i + "\\-.\\d\\u00B7\\u0300-\\u036F\\u203F-\\u2040]*$"), r = function(t2) {
        return !(null == n.exec(t2));
      }, s = ["hasOwnProperty", "toString", "valueOf", "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"], o = ["__proto__", "constructor", "prototype"], a = { allowBooleanAttributes: false, unpairedTags: [] };
      function l(t2, e2) {
        e2 = Object.assign({}, a, e2);
        const i2 = [];
        let n2 = false, r2 = false;
        "\uFEFF" === t2[0] && (t2 = t2.substr(1));
        for (let s2 = 0; s2 < t2.length; s2++) if ("<" === t2[s2] && "?" === t2[s2 + 1]) {
          if (s2 += 2, s2 = c(t2, s2), s2.err) return s2;
        } else {
          if ("<" !== t2[s2]) {
            if (p(t2[s2])) continue;
            return x("InvalidChar", "char '" + t2[s2] + "' is not expected.", N(t2, s2));
          }
          {
            let o2 = s2;
            if (s2++, "!" === t2[s2]) {
              s2 = h(t2, s2);
              continue;
            }
            {
              let a2 = false;
              "/" === t2[s2] && (a2 = true, s2++);
              let l2 = "";
              for (; s2 < t2.length && ">" !== t2[s2] && " " !== t2[s2] && "	" !== t2[s2] && "\n" !== t2[s2] && "\r" !== t2[s2]; s2++) l2 += t2[s2];
              if (l2 = l2.trim(), "/" === l2[l2.length - 1] && (l2 = l2.substring(0, l2.length - 1), s2--), !y(l2)) {
                let e3;
                return e3 = 0 === l2.trim().length ? "Invalid space after '<'." : "Tag '" + l2 + "' is an invalid name.", x("InvalidTag", e3, N(t2, s2));
              }
              const d2 = f(t2, s2);
              if (false === d2) return x("InvalidAttr", "Attributes for '" + l2 + "' have open quote.", N(t2, s2));
              let u2 = d2.value;
              if (s2 = d2.index, "/" === u2[u2.length - 1]) {
                const i3 = s2 - u2.length;
                u2 = u2.substring(0, u2.length - 1);
                const r3 = g(u2, e2);
                if (true !== r3) return x(r3.err.code, r3.err.msg, N(t2, i3 + r3.err.line));
                n2 = true;
              } else if (a2) {
                if (!d2.tagClosed) return x("InvalidTag", "Closing tag '" + l2 + "' doesn't have proper closing.", N(t2, s2));
                if (u2.trim().length > 0) return x("InvalidTag", "Closing tag '" + l2 + "' can't have attributes or invalid starting.", N(t2, o2));
                if (0 === i2.length) return x("InvalidTag", "Closing tag '" + l2 + "' has not been opened.", N(t2, o2));
                {
                  const e3 = i2.pop();
                  if (l2 !== e3.tagName) {
                    let i3 = N(t2, e3.tagStartPos);
                    return x("InvalidTag", "Expected closing tag '" + e3.tagName + "' (opened in line " + i3.line + ", col " + i3.col + ") instead of closing tag '" + l2 + "'.", N(t2, o2));
                  }
                  0 == i2.length && (r2 = true);
                }
              } else {
                const a3 = g(u2, e2);
                if (true !== a3) return x(a3.err.code, a3.err.msg, N(t2, s2 - u2.length + a3.err.line));
                if (true === r2) return x("InvalidXml", "Multiple possible root nodes found.", N(t2, s2));
                -1 !== e2.unpairedTags.indexOf(l2) || i2.push({ tagName: l2, tagStartPos: o2 }), n2 = true;
              }
              for (s2++; s2 < t2.length; s2++) if ("<" === t2[s2]) {
                if ("!" === t2[s2 + 1]) {
                  s2++, s2 = h(t2, s2);
                  continue;
                }
                if ("?" !== t2[s2 + 1]) break;
                if (s2 = c(t2, ++s2), s2.err) return s2;
              } else if ("&" === t2[s2]) {
                const e3 = m(t2, s2);
                if (-1 == e3) return x("InvalidChar", "char '&' is not expected.", N(t2, s2));
                s2 = e3;
              } else if (true === r2 && !p(t2[s2])) return x("InvalidXml", "Extra text at the end", N(t2, s2));
              "<" === t2[s2] && s2--;
            }
          }
        }
        return n2 ? 1 == i2.length ? x("InvalidTag", "Unclosed tag '" + i2[0].tagName + "'.", N(t2, i2[0].tagStartPos)) : !(i2.length > 0) || x("InvalidXml", "Invalid '" + JSON.stringify(i2.map((t3) => t3.tagName), null, 4).replace(/\r?\n/g, "") + "' found.", { line: 1, col: 1 }) : x("InvalidXml", "Start tag expected.", 1);
      }
      function p(t2) {
        return " " === t2 || "	" === t2 || "\n" === t2 || "\r" === t2;
      }
      function c(t2, e2) {
        const i2 = e2;
        for (; e2 < t2.length; e2++) if ("?" == t2[e2] || " " == t2[e2]) {
          const n2 = t2.substr(i2, e2 - i2);
          if (e2 > 5 && "xml" === n2) return x("InvalidXml", "XML declaration allowed only at the start of the document.", N(t2, e2));
          if ("?" == t2[e2] && ">" == t2[e2 + 1]) {
            e2++;
            break;
          }
          continue;
        }
        return e2;
      }
      function h(t2, e2) {
        if (t2.length > e2 + 5 && "-" === t2[e2 + 1] && "-" === t2[e2 + 2]) {
          for (e2 += 3; e2 < t2.length; e2++) if ("-" === t2[e2] && "-" === t2[e2 + 1] && ">" === t2[e2 + 2]) {
            e2 += 2;
            break;
          }
        } else if (t2.length > e2 + 8 && "D" === t2[e2 + 1] && "O" === t2[e2 + 2] && "C" === t2[e2 + 3] && "T" === t2[e2 + 4] && "Y" === t2[e2 + 5] && "P" === t2[e2 + 6] && "E" === t2[e2 + 7]) {
          let i2 = 1;
          for (e2 += 8; e2 < t2.length; e2++) if ("<" === t2[e2]) i2++;
          else if (">" === t2[e2] && (i2--, 0 === i2)) break;
        } else if (t2.length > e2 + 9 && "[" === t2[e2 + 1] && "C" === t2[e2 + 2] && "D" === t2[e2 + 3] && "A" === t2[e2 + 4] && "T" === t2[e2 + 5] && "A" === t2[e2 + 6] && "[" === t2[e2 + 7]) {
          for (e2 += 8; e2 < t2.length; e2++) if ("]" === t2[e2] && "]" === t2[e2 + 1] && ">" === t2[e2 + 2]) {
            e2 += 2;
            break;
          }
        }
        return e2;
      }
      const d = '"', u = "'";
      function f(t2, e2) {
        let i2 = "", n2 = "", r2 = false;
        for (; e2 < t2.length; e2++) {
          if (t2[e2] === d || t2[e2] === u) "" === n2 ? n2 = t2[e2] : n2 !== t2[e2] || (n2 = "");
          else if (">" === t2[e2] && "" === n2) {
            r2 = true;
            break;
          }
          i2 += t2[e2];
        }
        return "" === n2 && { value: i2, index: e2, tagClosed: r2 };
      }
      function g(t2, e2) {
        const i2 = (function(t3) {
          const e3 = [], i3 = t3.length;
          let n3 = 0;
          for (; n3 < i3; ) {
            const r2 = n3;
            for (; n3 < i3 && p(t3[n3]); ) n3++;
            if (n3 >= i3) break;
            if ("=" === t3[n3]) {
              n3 = r2 + 1;
              continue;
            }
            const s2 = t3.slice(r2, n3), o2 = n3;
            for (; n3 < i3 && !p(t3[n3]) && "=" !== t3[n3]; ) n3++;
            const a2 = t3.slice(o2, n3);
            let l2, c2, h2, d2 = n3;
            for (; d2 < i3 && p(t3[d2]); ) d2++;
            d2 < i3 && "=" === t3[d2] && (l2 = t3.slice(n3, d2 + 1), n3 = d2 + 1);
            let u2 = n3;
            for (; u2 < i3 && p(t3[u2]); ) u2++;
            if (u2 < i3 && ('"' === t3[u2] || "'" === t3[u2])) {
              const e4 = u2 + 1, i4 = t3.indexOf(t3[u2], e4);
              -1 !== i4 && (c2 = t3[u2], h2 = t3.slice(e4, i4), n3 = i4 + 1);
            }
            const f2 = { startIndex: r2 };
            f2[1] = s2, f2[2] = a2, f2[3] = l2, f2[4] = void 0 !== c2 || void 0, f2[5] = c2, f2[6] = h2, e3.push(f2);
          }
          return e3;
        })(t2), n2 = {};
        for (let t3 = 0; t3 < i2.length; t3++) {
          if (0 === i2[t3][1].length) return x("InvalidAttr", "Attribute '" + i2[t3][2] + "' has no space in starting.", E(i2[t3]));
          if (void 0 !== i2[t3][3] && void 0 === i2[t3][4]) return x("InvalidAttr", "Attribute '" + i2[t3][2] + "' is without value.", E(i2[t3]));
          if (void 0 === i2[t3][3] && !e2.allowBooleanAttributes) return x("InvalidAttr", "boolean attribute '" + i2[t3][2] + "' is not allowed.", E(i2[t3]));
          const r2 = i2[t3][2];
          if (!b(r2)) return x("InvalidAttr", "Attribute '" + r2 + "' is an invalid name.", E(i2[t3]));
          if (Object.prototype.hasOwnProperty.call(n2, r2)) return x("InvalidAttr", "Attribute '" + r2 + "' is repeated.", E(i2[t3]));
          n2[r2] = 1;
        }
        return true;
      }
      function m(t2, e2) {
        if (";" === t2[++e2]) return -1;
        if ("#" === t2[e2]) return (function(t3, e3) {
          let i3 = /\d/;
          for ("x" === t3[e3] && (e3++, i3 = /[\da-fA-F]/); e3 < t3.length; e3++) {
            if (";" === t3[e3]) return e3;
            if (!t3[e3].match(i3)) break;
          }
          return -1;
        })(t2, ++e2);
        let i2 = 0;
        for (; e2 < t2.length; e2++, i2++) if (!(t2[e2].match(/\w/) && i2 < 20)) {
          if (";" === t2[e2]) break;
          return -1;
        }
        return e2;
      }
      function x(t2, e2, i2) {
        return { err: { code: t2, msg: e2, line: i2.line || i2, col: i2.col } };
      }
      function b(t2) {
        return r(t2);
      }
      function y(t2) {
        return r(t2);
      }
      function N(t2, e2) {
        const i2 = t2.substring(0, e2).split(/\r?\n/);
        return { line: i2.length, col: i2[i2.length - 1].length + 1 };
      }
      function E(t2) {
        return t2.startIndex + t2[1].length;
      }
      const w = (t2) => s.includes(t2) ? "__" + t2 : t2, v = { preserveOrder: false, attributeNamePrefix: "@_", attributesGroupName: false, textNodeName: "#text", ignoreAttributes: true, removeNSPrefix: false, allowBooleanAttributes: false, parseTagValue: true, parseAttributeValue: false, trimValues: true, cdataPropName: false, numberParseOptions: { hex: true, leadingZeros: true, eNotation: true, unicode: false }, tagValueProcessor: function(t2, e2) {
        return e2;
      }, attributeValueProcessor: function(t2, e2) {
        return e2;
      }, stopNodes: [], alwaysCreateTextNode: false, isArray: () => false, commentPropName: false, unpairedTags: [], processEntities: true, htmlEntities: false, entityDecoder: null, ignoreDeclaration: false, ignorePiTags: false, transformTagName: false, transformAttributeName: false, updateTag: function(t2, e2, i2) {
        return t2;
      }, captureMetaData: false, maxNestedTags: 100, strictReservedNames: true, jPath: true, onDangerousProperty: w };
      function S(t2, e2) {
        if ("string" != typeof t2) return;
        const i2 = t2.toLowerCase();
        if (s.some((t3) => i2 === t3.toLowerCase())) throw new Error(`[SECURITY] Invalid ${e2}: "${t2}" is a reserved JavaScript keyword that could cause prototype pollution`);
        if (o.some((t3) => i2 === t3.toLowerCase())) throw new Error(`[SECURITY] Invalid ${e2}: "${t2}" is a reserved JavaScript keyword that could cause prototype pollution`);
      }
      function A(t2, e2) {
        return "boolean" == typeof t2 ? { enabled: t2, maxEntitySize: 1e4, maxExpansionDepth: 1e4, maxTotalExpansions: 1 / 0, maxExpandedLength: 1e5, maxEntityCount: 1e3, allowedTags: null, tagFilter: null, appliesTo: "all" } : "object" == typeof t2 && null !== t2 ? { enabled: false !== t2.enabled, maxEntitySize: Math.max(1, t2.maxEntitySize ?? 1e4), maxExpansionDepth: Math.max(1, t2.maxExpansionDepth ?? 1e4), maxTotalExpansions: Math.max(1, t2.maxTotalExpansions ?? 1 / 0), maxExpandedLength: Math.max(1, t2.maxExpandedLength ?? 1e5), maxEntityCount: Math.max(1, t2.maxEntityCount ?? 1e3), allowedTags: t2.allowedTags ?? null, tagFilter: t2.tagFilter ?? null, appliesTo: t2.appliesTo ?? "all" } : A(true);
      }
      const T = function(t2) {
        const e2 = Object.assign({}, v, t2), i2 = [{ value: e2.attributeNamePrefix, name: "attributeNamePrefix" }, { value: e2.attributesGroupName, name: "attributesGroupName" }, { value: e2.textNodeName, name: "textNodeName" }, { value: e2.cdataPropName, name: "cdataPropName" }, { value: e2.commentPropName, name: "commentPropName" }];
        for (const { value: t3, name: e3 } of i2) t3 && S(t3, e3);
        return null === e2.onDangerousProperty && (e2.onDangerousProperty = w), e2.processEntities = A(e2.processEntities, e2.htmlEntities), e2.unpairedTagsSet = new Set(e2.unpairedTags), e2.stopNodes && Array.isArray(e2.stopNodes) && (e2.stopNodes = e2.stopNodes.map((t3) => "string" == typeof t3 && t3.startsWith("*.") ? ".." + t3.substring(2) : t3)), e2;
      };
      let _;
      _ = "function" != typeof Symbol ? "@@xmlMetadata" : Symbol("XML Node Metadata");
      class C {
        constructor(t2) {
          this.tagname = t2, this.child = [], this[":@"] = /* @__PURE__ */ Object.create(null);
        }
        add(t2, e2) {
          "__proto__" === t2 && (t2 = "#__proto__"), this.child.push({ [t2]: e2 });
        }
        addChild(t2, e2) {
          "__proto__" === t2.tagname && (t2.tagname = "#__proto__"), t2[":@"] && Object.keys(t2[":@"]).length > 0 ? this.child.push({ [t2.tagname]: t2.child, ":@": t2[":@"] }) : this.child.push({ [t2.tagname]: t2.child }), this.addStartIndex(e2);
        }
        addStartIndex(t2) {
          void 0 !== t2 && (this.child[this.child.length - 1][_] = { startIndex: t2 });
        }
        addEndIndex(t2) {
          const e2 = this.child[this.child.length - 1];
          void 0 !== e2 && void 0 !== e2[_] && void 0 === e2[_].endIndex && (e2[_].endIndex = t2);
        }
        static getMetaDataSymbol() {
          return _;
        }
      }
      const $ = ":A-Za-z_\xC0-\xD6\xD8-\xF6\xF8-\u02FF\u0370-\u037D\u037F-\u0486\u0488-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD", P = ":A-Za-z_\xC0-\u02FF\u0370-\u037D\u037F-\u0486\u0488-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}", O = P + "\\-\\.\\d\xB7\u0300-\u036F\u0487\u203F-\u2040", I = (t2, e2, i2 = "") => {
        const n2 = `[${t2.replace(":", "")}][${e2.replace(":", "")}]*`;
        return { name: new RegExp(`^[${t2}][${e2}]*$`, i2), ncName: new RegExp(`^${n2}$`, i2), qName: new RegExp(`^${n2}(?::${n2})?$`, i2), nmToken: new RegExp(`^[${e2}]+$`, i2), nmTokens: new RegExp(`^[${e2}]+(?:\\s+[${e2}]+)*$`, i2) };
      }, j = I($, $ + "\\-\\.\\d\xB7\u0300-\u036F\u203F-\u2040"), k = I(P, O, "u"), L = ":A-Za-z_", D = I(L, L + "\\-\\.\\d"), M = (t2, { xmlVersion: e2 = "1.0", asciiOnly: i2 = false } = {}) => (/* @__PURE__ */ ((t3 = "1.0", e3 = false) => e3 ? D : "1.1" === t3 ? k : j)(e2, i2)).qName.test(t2);
      class R {
        constructor(t2, e2) {
          this.suppressValidationErr = !t2, this.options = t2, this.xmlVersion = e2 || 1;
        }
        setXmlVersion(t2 = 1) {
          this.xmlVersion = t2;
        }
        readDocType(t2, e2) {
          const i2 = /* @__PURE__ */ Object.create(null);
          let n2 = 0;
          if ("O" !== t2[e2 + 3] || "C" !== t2[e2 + 4] || "T" !== t2[e2 + 5] || "Y" !== t2[e2 + 6] || "P" !== t2[e2 + 7] || "E" !== t2[e2 + 8]) throw new Error("Invalid Tag instead of DOCTYPE");
          {
            e2 += 9;
            let r2 = 1, s2 = false, o2 = false, a2 = null, l2 = "";
            for (; e2 < t2.length; e2++) if (null === a2) if (s2 || o2 || '"' !== t2[e2] && "'" !== t2[e2]) if ("<" !== t2[e2] || o2) if (">" === t2[e2]) {
              if (o2 ? "-" === t2[e2 - 1] && "-" === t2[e2 - 2] && (o2 = false, r2--) : r2--, 0 === r2) break;
            } else "[" === t2[e2] ? s2 = true : l2 += t2[e2];
            else {
              if (s2 && q(t2, "!ENTITY", e2)) {
                let r3, s3;
                if (e2 += 7, [r3, s3, e2] = this.readEntityExp(t2, e2 + 1, this.suppressValidationErr), -1 === s3.indexOf("&")) {
                  if (false !== this.options.enabled && null != this.options.maxEntityCount && n2 >= this.options.maxEntityCount) throw new Error(`Entity count (${n2 + 1}) exceeds maximum allowed (${this.options.maxEntityCount})`);
                  i2[r3] = s3, n2++;
                }
              } else if (s2 && q(t2, "!ELEMENT", e2)) {
                e2 += 8;
                const { index: i3 } = this.readElementExp(t2, e2 + 1);
                e2 = i3;
              } else if (s2 && q(t2, "!ATTLIST", e2)) e2 += 8;
              else if (s2 && q(t2, "!NOTATION", e2)) {
                e2 += 9;
                const { index: i3 } = this.readNotationExp(t2, e2 + 1, this.suppressValidationErr);
                e2 = i3;
              } else {
                if (!q(t2, "!--", e2)) throw new Error("Invalid DOCTYPE");
                o2 = true;
              }
              r2++, l2 = "";
            }
            else a2 = t2[e2], l2 += t2[e2];
            else t2[e2] === a2 && (a2 = null), l2 += t2[e2];
            if (null !== a2 || 0 !== r2) throw new Error("Unclosed DOCTYPE");
          }
          return { entities: i2, i: e2 };
        }
        readEntityExp(t2, e2) {
          const i2 = e2 = V(t2, e2);
          for (; e2 < t2.length && !/\s/.test(t2[e2]) && '"' !== t2[e2] && "'" !== t2[e2]; ) e2++;
          let n2 = t2.substring(i2, e2);
          if (U(n2, { xmlVersion: this.xmlVersion }), e2 = V(t2, e2), !this.suppressValidationErr) {
            if ("SYSTEM" === t2.substring(e2, e2 + 6).toUpperCase()) throw new Error("External entities are not supported");
            if ("%" === t2[e2]) throw new Error("Parameter entities are not supported");
          }
          let r2 = "";
          if ([e2, r2] = this.readIdentifierVal(t2, e2, "entity"), false !== this.options.enabled && null != this.options.maxEntitySize && r2.length > this.options.maxEntitySize) throw new Error(`Entity "${n2}" size (${r2.length}) exceeds maximum allowed size (${this.options.maxEntitySize})`);
          return [n2, r2, --e2];
        }
        readNotationExp(t2, e2) {
          const i2 = e2 = V(t2, e2);
          for (; e2 < t2.length && !/\s/.test(t2[e2]); ) e2++;
          let n2 = t2.substring(i2, e2);
          !this.suppressValidationErr && U(n2, { xmlVersion: this.xmlVersion }), e2 = V(t2, e2);
          const r2 = t2.substring(e2, e2 + 6).toUpperCase();
          if (!this.suppressValidationErr && "SYSTEM" !== r2 && "PUBLIC" !== r2) throw new Error(`Expected SYSTEM or PUBLIC, found "${r2}"`);
          e2 += r2.length, e2 = V(t2, e2);
          let s2 = null, o2 = null;
          if ("PUBLIC" === r2) [e2, s2] = this.readIdentifierVal(t2, e2, "publicIdentifier"), '"' !== t2[e2 = V(t2, e2)] && "'" !== t2[e2] || ([e2, o2] = this.readIdentifierVal(t2, e2, "systemIdentifier"));
          else if ("SYSTEM" === r2 && ([e2, o2] = this.readIdentifierVal(t2, e2, "systemIdentifier"), !this.suppressValidationErr && !o2)) throw new Error("Missing mandatory system identifier for SYSTEM notation");
          return { notationName: n2, publicIdentifier: s2, systemIdentifier: o2, index: --e2 };
        }
        readIdentifierVal(t2, e2, i2) {
          let n2 = "";
          const r2 = t2[e2];
          if ('"' !== r2 && "'" !== r2) throw new Error(`Expected quoted string, found "${r2}"`);
          const s2 = ++e2;
          for (; e2 < t2.length && t2[e2] !== r2; ) e2++;
          if (n2 = t2.substring(s2, e2), t2[e2] !== r2) throw new Error(`Unterminated ${i2} value`);
          return [++e2, n2];
        }
        readElementExp(t2, e2) {
          const i2 = e2 = V(t2, e2);
          for (; e2 < t2.length && !/\s/.test(t2[e2]); ) e2++;
          let n2 = t2.substring(i2, e2);
          if (!this.suppressValidationErr && !M(n2, { xmlVersion: this.xmlVersion })) throw new Error(`Invalid element name: "${n2}"`);
          let r2 = "";
          if ("E" === t2[e2 = V(t2, e2)] && q(t2, "MPTY", e2)) e2 += 4;
          else if ("A" === t2[e2] && q(t2, "NY", e2)) e2 += 2;
          else if ("(" === t2[e2]) {
            const i3 = ++e2;
            for (; e2 < t2.length && ")" !== t2[e2]; ) e2++;
            if (r2 = t2.substring(i3, e2), ")" !== t2[e2]) throw new Error("Unterminated content model");
          } else if (!this.suppressValidationErr) throw new Error(`Invalid Element Expression, found "${t2[e2]}"`);
          return { elementName: n2, contentModel: r2.trim(), index: e2 };
        }
        readAttlistExp(t2, e2) {
          let i2 = e2 = V(t2, e2);
          for (; e2 < t2.length && !/\s/.test(t2[e2]); ) e2++;
          let n2 = t2.substring(i2, e2);
          for (U(n2, { xmlVersion: this.xmlVersion }), i2 = e2 = V(t2, e2); e2 < t2.length && !/\s/.test(t2[e2]); ) e2++;
          let r2 = t2.substring(i2, e2);
          if (!U(r2, { xmlVersion: this.xmlVersion })) throw new Error(`Invalid attribute name: "${r2}"`);
          e2 = V(t2, e2);
          let s2 = "";
          if ("NOTATION" === t2.substring(e2, e2 + 8).toUpperCase()) {
            if (s2 = "NOTATION", "(" !== t2[e2 = V(t2, e2 += 8)]) throw new Error(`Expected '(', found "${t2[e2]}"`);
            e2++;
            let i3 = [];
            for (; e2 < t2.length && ")" !== t2[e2]; ) {
              const n3 = e2;
              for (; e2 < t2.length && "|" !== t2[e2] && ")" !== t2[e2]; ) e2++;
              let r3 = t2.substring(n3, e2);
              if (r3 = r3.trim(), !U(r3, { xmlVersion: this.xmlVersion })) throw new Error(`Invalid notation name: "${r3}"`);
              i3.push(r3), "|" === t2[e2] && (e2++, e2 = V(t2, e2));
            }
            if (")" !== t2[e2]) throw new Error("Unterminated list of notations");
            e2++, s2 += " (" + i3.join("|") + ")";
          } else {
            const i3 = e2;
            for (; e2 < t2.length && !/\s/.test(t2[e2]); ) e2++;
            s2 += t2.substring(i3, e2);
            const n3 = ["CDATA", "ID", "IDREF", "IDREFS", "ENTITY", "ENTITIES", "NMTOKEN", "NMTOKENS"];
            if (!this.suppressValidationErr && !n3.includes(s2.toUpperCase())) throw new Error(`Invalid attribute type: "${s2}"`);
          }
          e2 = V(t2, e2);
          let o2 = "";
          return "#REQUIRED" === t2.substring(e2, e2 + 8).toUpperCase() ? (o2 = "#REQUIRED", e2 += 8) : "#IMPLIED" === t2.substring(e2, e2 + 7).toUpperCase() ? (o2 = "#IMPLIED", e2 += 7) : [e2, o2] = this.readIdentifierVal(t2, e2, "ATTLIST"), { elementName: n2, attributeName: r2, attributeType: s2, defaultValue: o2, index: e2 };
        }
      }
      const V = (t2, e2) => {
        for (; e2 < t2.length && /\s/.test(t2[e2]); ) e2++;
        return e2;
      };
      function q(t2, e2, i2) {
        for (let n2 = 0; n2 < e2.length; n2++) if (e2[n2] !== t2[i2 + n2 + 1]) return false;
        return true;
      }
      function U(t2, e2) {
        if (M(t2, { xmlVersion: e2 })) return t2;
        throw new Error(`Invalid entity name ${t2}`);
      }
      const B = [48, 1632, 1776, 2406, 2534, 2662, 2790, 2918, 3046, 3174, 3302, 3430, 3558, 3664, 3792, 3872, 4160, 4240, 6112, 6160, 6470, 6608, 6784, 6800, 6992, 7088, 7232, 7248, 65296, 120782, 120792, 120802, 120812, 120822, 66720, 68912, 69734, 69872, 69942, 70096, 70384, 70736, 70864, 71248, 71360, 71472, 71904, 72016, 72688, 72784, 73040, 73120, 73552, 92768, 92864, 93008, 123200, 123632, 124144, 125264, 130032], F = /* @__PURE__ */ new Map(), G = 1632, X = new Uint8Array(63904).fill(255);
      for (const t2 of B) for (let e2 = 0; e2 < 10; e2++) {
        const i2 = t2 + e2;
        i2 <= 65535 ? X[i2 - G] = e2 : F.set(i2, e2);
      }
      const W = /* @__PURE__ */ new Set([8722, 65293, 65123]), z = /^[-+]?0x[a-fA-F0-9]+$/, Y = /^0b[01]+$/, H = /^0o[0-7]+$/, Q = /^([\-\+])?(0*)([0-9]*(\.[0-9]*)?)$/, J = { hex: true, binary: false, octal: false, leadingZeros: true, decimalPoint: ".", eNotation: true, infinity: "original", unicode: false };
      function Z(t2, e2 = {}) {
        if (e2 = Object.assign({}, J, e2), !t2 || "string" != typeof t2) return t2;
        let i2 = t2.trim();
        if (0 === i2.length) return t2;
        if (void 0 !== e2.skipLike && e2.skipLike.test(i2)) return t2;
        if ("0" === i2) return 0;
        if (e2.unicode && (i2 = (function(t3) {
          if ("string" != typeof t3) return t3;
          const e3 = t3.length;
          if (0 === e3) return t3;
          let i3 = -1;
          for (let n3 = 0; n3 < e3; n3++) {
            const r2 = t3.charCodeAt(n3);
            if (!(r2 >= 48 && r2 <= 57 || 45 === r2)) {
              if (r2 < G) {
                if (W.has(r2)) {
                  i3 = n3;
                  break;
                }
              } else if (r2 >= 55296 && r2 <= 56319) {
                if (n3 + 1 < e3) {
                  const e4 = t3.charCodeAt(n3 + 1);
                  if (e4 >= 56320 && e4 <= 57343) {
                    const t4 = 65536 + (r2 - 55296 << 10) + (e4 - 56320);
                    if (F.has(t4)) {
                      i3 = n3;
                      break;
                    }
                  }
                }
              } else if (255 !== X[r2 - G] || W.has(r2)) {
                i3 = n3;
                break;
              }
            }
          }
          if (-1 === i3) return t3;
          const n2 = [];
          i3 > 0 && n2.push(t3.slice(0, i3));
          for (let r2 = i3; r2 < e3; r2++) {
            const i4 = t3.charCodeAt(r2);
            if (i4 >= 48 && i4 <= 57 || 45 === i4) {
              n2.push(t3[r2]);
              continue;
            }
            if (i4 < G) {
              n2.push(W.has(i4) ? "-" : t3[r2]);
              continue;
            }
            if (i4 >= 55296 && i4 <= 56319) {
              if (r2 + 1 < e3) {
                const e4 = t3.charCodeAt(r2 + 1);
                if (e4 >= 56320 && e4 <= 57343) {
                  const t4 = 65536 + (i4 - 55296 << 10) + (e4 - 56320), s3 = F.get(t4);
                  if (void 0 !== s3) {
                    n2.push(String.fromCharCode(s3 + 48)), r2++;
                    continue;
                  }
                }
              }
              n2.push(t3[r2]);
              continue;
            }
            if (W.has(i4)) {
              n2.push("-");
              continue;
            }
            const s2 = X[i4 - G];
            n2.push(255 !== s2 ? String.fromCharCode(s2 + 48) : t3[r2]);
          }
          return n2.join("");
        })(i2), "0" === i2)) return 0;
        if (e2.hex && z.test(i2)) return tt(i2, 16);
        if (e2.binary && Y.test(i2)) return tt(i2, 2);
        if (e2.octal && H.test(i2)) return tt(i2, 8);
        if (isFinite(i2)) {
          if (i2.includes("e") || i2.includes("E")) return (function(t3, e3, i3) {
            if (!i3.eNotation) return t3;
            const n2 = e3.match(K);
            if (n2) {
              let r2 = n2[1] || "";
              const s2 = -1 === n2[3].indexOf("e") ? "E" : "e", o2 = n2[2], a2 = r2 ? t3[o2.length + 1] === s2 : t3[o2.length] === s2;
              return o2.length > 1 && a2 ? t3 : (1 !== o2.length || !n2[3].startsWith(`.${s2}`) && n2[3][0] !== s2) && o2.length > 0 ? i3.leadingZeros && !a2 ? (e3 = (n2[1] || "") + n2[3], Number(e3)) : t3 : Number(e3);
            }
            return t3;
          })(t2, i2, e2);
          {
            const n2 = Q.exec(i2);
            if (n2) {
              const r2 = n2[1] || "", s2 = n2[2];
              let o2 = (function(t3) {
                if (t3 && -1 !== t3.indexOf(".")) {
                  let e3 = t3.length;
                  for (; e3 > 0 && 48 === t3.charCodeAt(e3 - 1); ) e3--;
                  return "." === (t3 = t3.slice(0, e3)) ? t3 = "0" : "." === t3[0] ? t3 = "0" + t3 : "." === t3[t3.length - 1] && (t3 = t3.substring(0, t3.length - 1)), t3;
                }
                return t3;
              })(n2[3]);
              const a2 = r2 ? "." === t2[s2.length + 1] : "." === t2[s2.length];
              if (!e2.leadingZeros && (s2.length > 1 || 1 === s2.length && !a2)) return t2;
              {
                const n3 = Number(i2), a3 = String(n3);
                if (0 === n3) return n3;
                if (-1 !== a3.search(/[eE]/)) return e2.eNotation ? n3 : t2;
                if (-1 !== i2.indexOf(".")) return "0" === a3 || a3 === o2 || a3 === `${r2}${o2}` ? n3 : t2;
                let l2 = s2 ? o2 : i2;
                return s2 ? l2 === a3 || r2 + l2 === a3 ? n3 : t2 : l2 === a3 || l2 === r2 + a3 ? n3 : t2;
              }
            }
            return t2;
          }
        }
        return (function(t3, e3, i3) {
          const n2 = e3 === 1 / 0;
          switch (i3.infinity.toLowerCase()) {
            case "null":
              return null;
            case "infinity":
              return e3;
            case "string":
              return n2 ? "Infinity" : "-Infinity";
            default:
              return t3;
          }
        })(t2, Number(i2), e2);
      }
      const K = /^([-+])?(0*)(\d*(\.\d*)?[eE][-\+]?\d+)$/;
      function tt(t2, e2) {
        const i2 = t2.trim();
        if (2 !== e2 && 8 !== e2 || (t2 = i2.substring(2)), parseInt) return parseInt(t2, e2);
        if (Number.parseInt) return Number.parseInt(t2, e2);
        if (window && window.parseInt) return window.parseInt(t2, e2);
        throw new Error("parseInt, Number.parseInt, window.parseInt are not supported");
      }
      class et {
        constructor(t2) {
          this._matcher = t2;
        }
        get separator() {
          return this._matcher.separator;
        }
        getCurrentTag() {
          const t2 = this._matcher.path;
          return t2.length > 0 ? t2[t2.length - 1].tag : void 0;
        }
        getCurrentNamespace() {
          const t2 = this._matcher.path;
          return t2.length > 0 ? t2[t2.length - 1].namespace : void 0;
        }
        getAttrValue(t2) {
          const e2 = this._matcher.path;
          if (0 !== e2.length) return e2[e2.length - 1].values?.[t2];
        }
        hasAttr(t2) {
          const e2 = this._matcher.path;
          if (0 === e2.length) return false;
          const i2 = e2[e2.length - 1];
          return void 0 !== i2.values && t2 in i2.values;
        }
        getAnyParentAttr(t2) {
          return this._matcher.getAnyParentAttr(t2);
        }
        hasAnyParentAttr(t2) {
          return this._matcher.hasAnyParentAttr(t2);
        }
        getPosition() {
          const t2 = this._matcher.path;
          return 0 === t2.length ? -1 : t2[t2.length - 1].position ?? 0;
        }
        getCounter() {
          const t2 = this._matcher.path;
          return 0 === t2.length ? -1 : t2[t2.length - 1].counter ?? 0;
        }
        getIndex() {
          return this.getPosition();
        }
        getDepth() {
          return this._matcher.path.length;
        }
        toString(t2, e2 = true) {
          return this._matcher.toString(t2, e2);
        }
        toArray() {
          return this._matcher.path.map((t2) => t2.tag);
        }
        matches(t2) {
          return this._matcher.matches(t2);
        }
        matchesAny(t2) {
          return t2.matchesAny(this._matcher);
        }
      }
      class it {
        constructor(t2 = {}) {
          this.separator = t2.separator || ".", this.path = [], this.siblingStacks = [], this._pathStringCache = null, this._view = new et(this), this._keptAttrs = [];
        }
        push(t2, e2 = null, i2 = null, n2 = null) {
          this._pathStringCache = null, this.path.length > 0 && (this.path[this.path.length - 1].values = void 0);
          const r2 = this.path.length;
          let s2 = this.siblingStacks[r2];
          s2 || (s2 = { counts: /* @__PURE__ */ new Map(), total: 0 }, this.siblingStacks[r2] = s2);
          const o2 = i2 ? `${i2}:${t2}` : t2, a2 = s2.counts.get(o2) || 0, l2 = s2.total;
          s2.counts.set(o2, a2 + 1), s2.total++;
          const p2 = { tag: t2, position: l2, counter: a2 };
          null != i2 && (p2.namespace = i2), null != e2 && (p2.values = e2), this.path.push(p2);
          const c2 = this.path.length, h2 = null !== n2 ? n2.keep : null;
          if (null != h2 && h2.length > 0 && e2) for (let t3 = 0; t3 < h2.length; t3++) {
            const i3 = h2[t3];
            void 0 !== e2[i3] && this._keptAttrs.push({ depth: c2, name: i3, value: e2[i3] });
          }
        }
        pop() {
          if (0 === this.path.length) return;
          this._pathStringCache = null;
          const t2 = this.path.pop();
          this.siblingStacks.length > this.path.length + 1 && (this.siblingStacks.length = this.path.length + 1);
          const e2 = this.path.length + 1;
          for (; this._keptAttrs.length > 0 && this._keptAttrs[this._keptAttrs.length - 1].depth >= e2; ) this._keptAttrs.pop();
          return t2;
        }
        updateCurrent(t2) {
          if (this.path.length > 0) {
            const e2 = this.path[this.path.length - 1];
            null != t2 && (e2.values = t2);
          }
        }
        getCurrentTag() {
          return this.path.length > 0 ? this.path[this.path.length - 1].tag : void 0;
        }
        getCurrentNamespace() {
          return this.path.length > 0 ? this.path[this.path.length - 1].namespace : void 0;
        }
        getAttrValue(t2) {
          if (0 !== this.path.length) return this.path[this.path.length - 1].values?.[t2];
        }
        hasAttr(t2) {
          if (0 === this.path.length) return false;
          const e2 = this.path[this.path.length - 1];
          return void 0 !== e2.values && t2 in e2.values;
        }
        getAnyParentAttr(t2) {
          const e2 = this._keptAttrs;
          for (let i2 = e2.length - 1; i2 >= 0; i2--) if (e2[i2].name === t2) return e2[i2].value;
        }
        hasAnyParentAttr(t2) {
          const e2 = this._keptAttrs;
          for (let i2 = e2.length - 1; i2 >= 0; i2--) if (e2[i2].name === t2) return true;
          return false;
        }
        getPosition() {
          return 0 === this.path.length ? -1 : this.path[this.path.length - 1].position ?? 0;
        }
        getCounter() {
          return 0 === this.path.length ? -1 : this.path[this.path.length - 1].counter ?? 0;
        }
        getIndex() {
          return this.getPosition();
        }
        getDepth() {
          return this.path.length;
        }
        toString(t2, e2 = true) {
          const i2 = t2 || this.separator;
          if (i2 === this.separator && true === e2) {
            if (null !== this._pathStringCache) return this._pathStringCache;
            const t3 = this.path.map((t4) => t4.namespace ? `${t4.namespace}:${t4.tag}` : t4.tag).join(i2);
            return this._pathStringCache = t3, t3;
          }
          return this.path.map((t3) => e2 && t3.namespace ? `${t3.namespace}:${t3.tag}` : t3.tag).join(i2);
        }
        toArray() {
          return this.path.map((t2) => t2.tag);
        }
        reset() {
          this._pathStringCache = null, this.path = [], this.siblingStacks = [], this._keptAttrs = [];
        }
        matches(t2) {
          const e2 = t2.segments;
          return 0 !== e2.length && (t2.hasDeepWildcard() ? this._matchWithDeepWildcard(e2) : this._matchSimple(e2));
        }
        _matchSimple(t2) {
          if (this.path.length !== t2.length) return false;
          for (let e2 = 0; e2 < t2.length; e2++) if (!this._matchSegment(t2[e2], this.path[e2], e2 === this.path.length - 1)) return false;
          return true;
        }
        _matchWithDeepWildcard(t2) {
          let e2 = this.path.length - 1, i2 = t2.length - 1;
          for (; i2 >= 0 && e2 >= 0; ) {
            const n2 = t2[i2];
            if ("deep-wildcard" === n2.type) {
              if (i2--, i2 < 0) return true;
              const n3 = t2[i2];
              let r2 = false;
              for (let t3 = e2; t3 >= 0; t3--) if (this._matchSegment(n3, this.path[t3], t3 === this.path.length - 1)) {
                e2 = t3 - 1, i2--, r2 = true;
                break;
              }
              if (!r2) return false;
            } else {
              if (!this._matchSegment(n2, this.path[e2], e2 === this.path.length - 1)) return false;
              e2--, i2--;
            }
          }
          return i2 < 0;
        }
        _matchSegment(t2, e2, i2) {
          if ("*" !== t2.tag && t2.tag !== e2.tag) return false;
          if (void 0 !== t2.namespace && "*" !== t2.namespace && t2.namespace !== e2.namespace) return false;
          if (void 0 !== t2.attrName) {
            if (!i2) return false;
            if (!e2.values || !(t2.attrName in e2.values)) return false;
            if (void 0 !== t2.attrValue && String(e2.values[t2.attrName]) !== String(t2.attrValue)) return false;
          }
          if (void 0 !== t2.position) {
            if (!i2) return false;
            const n2 = e2.counter ?? 0;
            if ("first" === t2.position && 0 !== n2) return false;
            if ("odd" === t2.position && n2 % 2 != 1) return false;
            if ("even" === t2.position && n2 % 2 != 0) return false;
            if ("nth" === t2.position && n2 !== t2.positionValue) return false;
          }
          return true;
        }
        matchesAny(t2) {
          return t2.matchesAny(this);
        }
        snapshot() {
          return { path: this.path.map((t2) => ({ ...t2 })), siblingStacks: this.siblingStacks.map((t2) => t2 ? { counts: new Map(t2.counts), total: t2.total } : t2), keptAttrs: this._keptAttrs.map((t2) => ({ ...t2 })) };
        }
        restore(t2) {
          this._pathStringCache = null, this.path = t2.path.map((t3) => ({ ...t3 })), this.siblingStacks = t2.siblingStacks.map((t3) => t3 ? { counts: new Map(t3.counts), total: t3.total } : t3), this._keptAttrs = (t2.keptAttrs || []).map((t3) => ({ ...t3 }));
        }
        readOnly() {
          return this._view;
        }
      }
      class nt {
        constructor(t2, e2 = {}, i2) {
          this.pattern = t2, this.separator = e2.separator || ".", this.segments = this._parse(t2), this.data = i2, this._hasDeepWildcard = this.segments.some((t3) => "deep-wildcard" === t3.type), this._hasAttributeCondition = this.segments.some((t3) => void 0 !== t3.attrName), this._hasPositionSelector = this.segments.some((t3) => void 0 !== t3.position);
        }
        _parse(t2) {
          const e2 = [];
          let i2 = 0, n2 = "";
          for (; i2 < t2.length; ) t2[i2] === this.separator ? i2 + 1 < t2.length && t2[i2 + 1] === this.separator ? (n2.trim() && (e2.push(this._parseSegment(n2.trim())), n2 = ""), e2.push({ type: "deep-wildcard" }), i2 += 2) : (n2.trim() && e2.push(this._parseSegment(n2.trim())), n2 = "", i2++) : (n2 += t2[i2], i2++);
          return n2.trim() && e2.push(this._parseSegment(n2.trim())), e2;
        }
        _parseSegment(t2) {
          const e2 = { type: "tag" };
          let i2 = null, n2 = t2;
          const r2 = t2.match(/^([^\[]+)(\[[^\]]*\])(.*)$/);
          if (r2 && (n2 = r2[1] + r2[3], r2[2])) {
            const t3 = r2[2].slice(1, -1);
            t3 && (i2 = t3);
          }
          let s2, o2, a2 = n2;
          if (n2.includes("::")) {
            const e3 = n2.indexOf("::");
            if (s2 = n2.substring(0, e3).trim(), a2 = n2.substring(e3 + 2).trim(), !s2) throw new Error(`Invalid namespace in pattern: ${t2}`);
          }
          let l2 = null;
          if (a2.includes(":")) {
            const t3 = a2.lastIndexOf(":"), e3 = a2.substring(0, t3).trim(), i3 = a2.substring(t3 + 1).trim();
            ["first", "last", "odd", "even"].includes(i3) || /^nth\(\d+\)$/.test(i3) ? (o2 = e3, l2 = i3) : o2 = a2;
          } else o2 = a2;
          if (!o2) throw new Error(`Invalid segment pattern: ${t2}`);
          if (e2.tag = o2, s2 && (e2.namespace = s2), i2) if (i2.includes("=")) {
            const t3 = i2.indexOf("=");
            e2.attrName = i2.substring(0, t3).trim(), e2.attrValue = i2.substring(t3 + 1).trim();
          } else e2.attrName = i2.trim();
          if (l2) {
            const t3 = l2.match(/^nth\((\d+)\)$/);
            t3 ? (e2.position = "nth", e2.positionValue = parseInt(t3[1], 10)) : e2.position = l2;
          }
          return e2;
        }
        get length() {
          return this.segments.length;
        }
        hasDeepWildcard() {
          return this._hasDeepWildcard;
        }
        hasAttributeCondition() {
          return this._hasAttributeCondition;
        }
        hasPositionSelector() {
          return this._hasPositionSelector;
        }
        toString() {
          return this.pattern;
        }
      }
      class rt {
        constructor() {
          this._byDepthAndTag = /* @__PURE__ */ new Map(), this._wildcardByDepth = /* @__PURE__ */ new Map(), this._deepWildcards = [], this._deepByTerminalTag = /* @__PURE__ */ new Map(), this._patterns = /* @__PURE__ */ new Set(), this._sealed = false;
        }
        add(t2) {
          if (this._sealed) throw new TypeError("ExpressionSet is sealed. Create a new ExpressionSet to add more expressions.");
          if (this._patterns.has(t2.pattern)) return this;
          if (this._patterns.add(t2.pattern), t2.hasDeepWildcard()) {
            const e3 = t2.segments[t2.segments.length - 1];
            if (e3 && "deep-wildcard" !== e3.type && "*" !== e3.tag) {
              const i3 = e3.tag;
              this._deepByTerminalTag.has(i3) || this._deepByTerminalTag.set(i3, []), this._deepByTerminalTag.get(i3).push(t2);
            } else this._deepWildcards.push(t2);
            return this;
          }
          const e2 = t2.length, i2 = t2.segments[t2.segments.length - 1], n2 = i2?.tag;
          if (n2 && "*" !== n2) {
            const i3 = `${e2}:${n2}`;
            this._byDepthAndTag.has(i3) || this._byDepthAndTag.set(i3, []), this._byDepthAndTag.get(i3).push(t2);
          } else this._wildcardByDepth.has(e2) || this._wildcardByDepth.set(e2, []), this._wildcardByDepth.get(e2).push(t2);
          return this;
        }
        addAll(t2) {
          for (const e2 of t2) this.add(e2);
          return this;
        }
        has(t2) {
          return this._patterns.has(t2.pattern);
        }
        get size() {
          return this._patterns.size;
        }
        seal() {
          return this._sealed = true, this;
        }
        get isSealed() {
          return this._sealed;
        }
        matchesAny(t2) {
          return null !== this.findMatch(t2);
        }
        findMatch(t2) {
          const e2 = t2.getDepth(), i2 = t2.getCurrentTag(), n2 = `${e2}:${i2}`, r2 = this._byDepthAndTag.get(n2);
          if (r2) {
            for (let e3 = 0; e3 < r2.length; e3++) if (t2.matches(r2[e3])) return r2[e3];
          }
          const s2 = this._wildcardByDepth.get(e2);
          if (s2) {
            for (let e3 = 0; e3 < s2.length; e3++) if (t2.matches(s2[e3])) return s2[e3];
          }
          const o2 = this._deepByTerminalTag.get(i2);
          if (o2) {
            for (let e3 = 0; e3 < o2.length; e3++) if (t2.matches(o2[e3])) return o2[e3];
          }
          for (let e3 = 0; e3 < this._deepWildcards.length; e3++) if (t2.matches(this._deepWildcards[e3])) return this._deepWildcards[e3];
          return null;
        }
      }
      const st = { cent: "\xA2", pound: "\xA3", curren: "\xA4", yen: "\xA5", euro: "\u20AC", dollar: "$", fnof: "\u0192", inr: "\u20B9", af: "\u060B", birr: "\u1265\u122D", peso: "\u20B1", rub: "\u20BD", won: "\u20A9", yuan: "\xA5", cedil: "\xB8" }, ot = { amp: "&", apos: "'", gt: ">", lt: "<", quot: '"' }, at = { nbsp: "\xA0", copy: "\xA9", reg: "\xAE", trade: "\u2122", mdash: "\u2014", ndash: "\u2013", hellip: "\u2026", laquo: "\xAB", raquo: "\xBB", lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201C", rdquo: "\u201D", bull: "\u2022", para: "\xB6", sect: "\xA7", deg: "\xB0", frac12: "\xBD", frac14: "\xBC", frac34: "\xBE" }, lt = Object.freeze({ ALLOW: "allow", BLOCK: "block", THROW: "throw" }), pt = new Set("!?\\\\/[]$%{}^&*()<>|+");
      function ct(t2) {
        if ("#" === t2[0]) throw new Error(`[EntityReplacer] Invalid character '#' in entity name: "${t2}"`);
        for (const e2 of t2) if (pt.has(e2)) throw new Error(`[EntityReplacer] Invalid character '${e2}' in entity name: "${t2}"`);
        return t2;
      }
      function ht(...t2) {
        const e2 = /* @__PURE__ */ Object.create(null);
        for (const i2 of t2) if (i2) for (const t3 of Object.keys(i2)) {
          const n2 = i2[t3];
          if ("string" == typeof n2) e2[t3] = n2;
          else if (n2 && "object" == typeof n2 && void 0 !== n2.val) {
            const i3 = n2.val;
            "string" == typeof i3 && (e2[t3] = i3);
          }
        }
        return e2;
      }
      const dt = "external", ut = "base", ft = "all", gt = Object.freeze({ allow: 0, leave: 1, remove: 2, throw: 3 }), mt = /* @__PURE__ */ new Set([9, 10, 13]);
      class xt {
        constructor(t2 = {}) {
          var e2;
          this._limit = t2.limit || {}, this._maxTotalExpansions = this._limit.maxTotalExpansions || 0, this._maxExpandedLength = this._limit.maxExpandedLength || 0, this._postCheck = "function" == typeof t2.postCheck ? t2.postCheck : (t3) => t3, this._limitTiers = (e2 = this._limit.applyLimitsTo ?? dt) && e2 !== dt ? e2 === ft ? /* @__PURE__ */ new Set([ft]) : e2 === ut ? /* @__PURE__ */ new Set([ut]) : Array.isArray(e2) ? new Set(e2) : /* @__PURE__ */ new Set([dt]) : /* @__PURE__ */ new Set([dt]), this._numericAllowed = t2.numericAllowed ?? true, this._baseMap = ht(ot, t2.namedEntities || null), this._externalMap = /* @__PURE__ */ Object.create(null), this._inputMap = /* @__PURE__ */ Object.create(null), this._totalExpansions = 0, this._expandedLength = 0, this._removeSet = new Set(t2.remove && Array.isArray(t2.remove) ? t2.remove : []), this._leaveSet = new Set(t2.leave && Array.isArray(t2.leave) ? t2.leave : []);
          const i2 = (function(t3) {
            if (!t3) return { xmlVersion: 1, onLevel: gt.allow, nullLevel: gt.remove };
            const e3 = 1.1 === t3.xmlVersion ? 1.1 : 1, i3 = gt[t3.onNCR] ?? gt.allow, n2 = gt[t3.nullNCR] ?? gt.remove;
            return { xmlVersion: e3, onLevel: i3, nullLevel: Math.max(n2, gt.remove) };
          })(t2.ncr);
          this._ncrXmlVersion = i2.xmlVersion, this._ncrOnLevel = i2.onLevel, this._ncrNullLevel = i2.nullLevel, this._onExternalEntity = "function" == typeof t2.onExternalEntity ? t2.onExternalEntity : null, this._onInputEntity = "function" == typeof t2.onInputEntity ? t2.onInputEntity : null;
        }
        _applyRegistrationHook(t2, e2, i2, n2) {
          if (!t2) return true;
          const r2 = t2(e2, i2);
          if (r2 === lt.BLOCK) return false;
          if (r2 === lt.THROW) throw new Error(`[EntityDecoder] Registration of ${n2} entity "&${e2};" was rejected by hook`);
          return true;
        }
        setExternalEntities(t2) {
          if (t2) for (const e3 of Object.keys(t2)) ct(e3);
          if (!this._onExternalEntity) return void (this._externalMap = ht(t2));
          const e2 = ht(t2), i2 = /* @__PURE__ */ Object.create(null);
          for (const [t3, n2] of Object.entries(e2)) this._applyRegistrationHook(this._onExternalEntity, t3, n2, "external") && (i2[t3] = n2);
          this._externalMap = i2;
        }
        addExternalEntity(t2, e2) {
          ct(t2), "string" == typeof e2 && -1 === e2.indexOf("&") && this._applyRegistrationHook(this._onExternalEntity, t2, e2, "external") && (this._externalMap[t2] = e2);
        }
        addInputEntities(t2) {
          if (this._totalExpansions = 0, this._expandedLength = 0, !this._onInputEntity) return void (this._inputMap = ht(t2));
          const e2 = ht(t2), i2 = /* @__PURE__ */ Object.create(null);
          for (const [t3, n2] of Object.entries(e2)) this._applyRegistrationHook(this._onInputEntity, t3, n2, "input") && (i2[t3] = n2);
          this._inputMap = i2;
        }
        reset() {
          return this._inputMap = /* @__PURE__ */ Object.create(null), this._totalExpansions = 0, this._expandedLength = 0, this;
        }
        setXmlVersion(t2) {
          this._ncrXmlVersion = 1.1 === t2 ? 1.1 : 1;
        }
        decode(t2) {
          if ("string" != typeof t2 || 0 === t2.length) return t2;
          if (-1 === t2.indexOf("&")) return t2;
          const e2 = t2, i2 = [], n2 = t2.length;
          let r2 = 0, s2 = 0;
          const o2 = this._maxTotalExpansions > 0, a2 = this._maxExpandedLength > 0, l2 = o2 || a2;
          for (; s2 < n2; ) {
            if (38 !== t2.charCodeAt(s2)) {
              s2++;
              continue;
            }
            let e3 = s2 + 1;
            for (; e3 < n2 && 59 !== t2.charCodeAt(e3) && e3 - s2 <= 32; ) e3++;
            if (e3 >= n2 || 59 !== t2.charCodeAt(e3)) {
              s2++;
              continue;
            }
            const p3 = t2.slice(s2 + 1, e3);
            if (0 === p3.length) {
              s2++;
              continue;
            }
            let c2, h2;
            if (this._removeSet.has(p3)) c2 = "", void 0 === h2 && (h2 = dt);
            else {
              if (this._leaveSet.has(p3)) {
                s2++;
                continue;
              }
              if (35 === p3.charCodeAt(0)) {
                const t3 = this._resolveNCR(p3);
                if (void 0 === t3) {
                  s2++;
                  continue;
                }
                c2 = t3, h2 = ut;
              } else {
                const t3 = this._resolveName(p3);
                c2 = t3?.value, h2 = t3?.tier;
              }
            }
            if (void 0 !== c2) {
              if (s2 > r2 && i2.push(t2.slice(r2, s2)), i2.push(c2), r2 = e3 + 1, s2 = r2, l2 && this._tierCounts(h2)) {
                if (o2 && (this._totalExpansions++, this._totalExpansions > this._maxTotalExpansions)) throw new Error(`[EntityReplacer] Entity expansion count limit exceeded: ${this._totalExpansions} > ${this._maxTotalExpansions}`);
                if (a2) {
                  const t3 = c2.length - (p3.length + 2);
                  if (t3 > 0 && (this._expandedLength += t3, this._expandedLength > this._maxExpandedLength)) throw new Error(`[EntityReplacer] Expanded content length limit exceeded: ${this._expandedLength} > ${this._maxExpandedLength}`);
                }
              }
            } else s2++;
          }
          r2 < n2 && i2.push(t2.slice(r2));
          const p2 = 0 === i2.length ? t2 : i2.join("");
          return this._postCheck(p2, e2);
        }
        _tierCounts(t2) {
          return !!this._limitTiers.has(ft) || this._limitTiers.has(t2);
        }
        _resolveName(t2) {
          return t2 in this._inputMap ? { value: this._inputMap[t2], tier: dt } : t2 in this._externalMap ? { value: this._externalMap[t2], tier: dt } : t2 in this._baseMap ? { value: this._baseMap[t2], tier: ut } : void 0;
        }
        _classifyNCR(t2) {
          return 0 === t2 ? this._ncrNullLevel : t2 >= 55296 && t2 <= 57343 || 1 === this._ncrXmlVersion && t2 >= 1 && t2 <= 31 && !mt.has(t2) ? gt.remove : -1;
        }
        _applyNCRAction(t2, e2, i2) {
          switch (t2) {
            case gt.allow:
              return String.fromCodePoint(i2);
            case gt.remove:
              return "";
            case gt.leave:
              return;
            case gt.throw:
              throw new Error(`[EntityDecoder] Prohibited numeric character reference &${e2}; (U+${i2.toString(16).toUpperCase().padStart(4, "0")})`);
            default:
              return String.fromCodePoint(i2);
          }
        }
        _resolveNCR(t2) {
          const e2 = t2.charCodeAt(1);
          let i2;
          if (i2 = 120 === e2 || 88 === e2 ? parseInt(t2.slice(2), 16) : parseInt(t2.slice(1), 10), Number.isNaN(i2) || i2 < 0 || i2 > 1114111) return;
          const n2 = this._classifyNCR(i2);
          if (!this._numericAllowed && n2 < gt.remove) return;
          const r2 = -1 === n2 ? this._ncrOnLevel : Math.max(this._ncrOnLevel, n2);
          return this._applyNCRAction(r2, t2, i2);
        }
      }
      const bt = [{ id: "sql-block-comment-open", description: "SQL block comment open: /* ... */ \u2014 unusual in legitimate user text", pattern: /\/\*/ }, { id: "sql-union-select", description: "UNION SELECT \u2014 most common SQL injection aggregation attack", pattern: /\bUNION\s{1,20}(?:ALL\s{1,20})?SELECT\b/i }, { id: "sql-drop-table", description: "DROP TABLE \u2014 destructive DDL injection", pattern: /\bDROP\s{1,20}TABLE\b/i }, { id: "sql-drop-database", description: "DROP DATABASE \u2014 destructive DDL injection", pattern: /\bDROP\s{1,20}DATABASE\b/i }, { id: "sql-insert-into", description: "INSERT INTO \u2014 data injection", pattern: /\bINSERT\s{1,20}INTO\b/i }, { id: "sql-delete-from", description: "DELETE FROM \u2014 data deletion injection", pattern: /\bDELETE\s{1,20}FROM\b/i }, { id: "sql-update-set", description: "UPDATE ... SET \u2014 data modification injection", pattern: /\bUPDATE\b[\s\S]{1,60}\bSET\b/i }, { id: "sql-exec-xp", description: "EXEC xp_ \u2014 MSSQL extended stored procedure execution", pattern: /\bEXEC(?:UTE)?\s{1,20}xp_/i }, { id: "sql-tautology-string", description: `Classic string tautology: ' OR '1'='1 or " OR "1"="1"`, pattern: /'\s{0,10}OR\s{0,10}'[^']{0,20}'\s*=\s*'[^']{0,20}/i }, { id: "sql-tautology-numeric", description: "Numeric tautology: OR 1=1", pattern: /\bOR\s{1,10}1\s*=\s*1\b/i }, { id: "sql-always-true-zero", description: "Numeric tautology: OR 0=0", pattern: /\bOR\s{1,10}0\s*=\s*0\b/i }, { id: "sql-sleep-benchmark", description: "Time-based blind injection: SLEEP() or BENCHMARK()", pattern: /\b(?:SLEEP|BENCHMARK)\s*\(/i }, { id: "sql-waitfor-delay", description: "MSSQL time-based blind injection: WAITFOR DELAY", pattern: /\bWAITFOR\s{1,20}DELAY\b/i }, { id: "sql-char-function", description: "CHAR() function \u2014 used to obfuscate injected strings", pattern: /\bCHAR\s*\(\s*\d{1,3}/i }, { id: "sql-information-schema", description: "INFORMATION_SCHEMA \u2014 reconnaissance query for table/column enumeration", pattern: /\bINFORMATION_SCHEMA\b/i }], yt = [...bt, { id: "sql-line-comment", description: "SQL line comment: -- followed by whitespace or end of string", pattern: /--(?:\s|$)/ }, { id: "sql-stacked-query", description: "Stacked queries: semicolon immediately followed by a SQL keyword", pattern: /;\s{0,10}(?:SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC)\b/i }, { id: "sql-hex-encoding", description: "Hex-encoded string injection: 0x41414141 style (MySQL)", pattern: /\b0x[0-9a-f]{4,}/i }], Nt = [{ id: "html-script-open", description: "<script opening tag", pattern: /<script[\s>/]/i }, { id: "html-script-close", description: "</script closing tag", pattern: /<\/script[\s>]/i }, { id: "html-javascript-protocol", description: "javascript: URI scheme (with optional whitespace/encoding)", pattern: /j[\t\n\r ]*a[\t\n\r ]*v[\t\n\r ]*a[\t\n\r ]*s[\t\n\r ]*c[\t\n\r ]*r[\t\n\r ]*i[\t\n\r ]*p[\t\n\r ]*t[\t\n\r ]*:/i }, { id: "html-vbscript-protocol", description: "vbscript: URI scheme", pattern: /vbscript[\t\n\r ]*:/i }, { id: "html-data-html", description: "data:text/html URI \u2014 can execute scripts in browsers", pattern: /data[\t\n\r ]*:[\t\n\r ]*text\/html/i }, { id: "html-data-xhtml", description: "data:application/xhtml+xml URI", pattern: /data[\t\n\r ]*:[\t\n\r ]*application\/xhtml/i }, { id: "html-data-svg", description: "data:image/svg+xml URI \u2014 can execute scripts", pattern: /data[\t\n\r ]*:[\t\n\r ]*image\/svg\+xml/i }, { id: "html-inline-event-handler", description: "Inline event handler attributes: onclick=, onerror=, onload=, etc.", pattern: /\bon\w{1,30}\s*=/i }, { id: "html-entity-obfuscated-script", description: "HTML-entity-encoded <script (e.g. &#x3C;script or &lt;script)", pattern: /(?:&#x0*3[Cc];?|&#0*60;?|&lt;)\s*script/i }, { id: "html-entity-obfuscated-javascript", description: 'HTML-entity-encoded javascript: (partial \u2014 catches common &#106; or &#x6a; for "j")', pattern: /(?:&#x0*6[Aa];?|&#0*106;?)\s*(?:&#x0*61;?|a)[\s\S]{0,80}script\s*:/i }, { id: "html-style-expression", description: "CSS expression() \u2014 IE-era code execution in style attributes", pattern: /style[\s\S]{0,20}expression\s*\(/i }, { id: "html-object-embed", description: "<object or <embed tags that can load active content", pattern: /<(?:object|embed)[\s>/]/i }, { id: "html-base-tag", description: "<base href= \u2014 can hijack all relative URLs on a page", pattern: /<base[\s>]/i }, { id: "html-meta-refresh", description: '<meta http-equiv="refresh" \u2014 can redirect users', pattern: /<meta[\s\S]{0,40}http-equiv[\s\S]{0,20}refresh/i }, { id: "html-srcdoc", description: "srcdoc= attribute on iframes \u2014 embeds HTML that can run scripts", pattern: /srcdoc\s*=/i }, { id: "html-iframe", description: "<iframe tag", pattern: /<iframe[\s>/]/i }, { id: "html-form", description: "<form tag \u2014 can be used for phishing / credential harvesting injection", pattern: /<form[\s>/]/i }], Et = [{ id: "xml-cdata-injection", description: "CDATA section injection: <![CDATA[ breaks out of text node context", pattern: /<!\[CDATA\[/i }, { id: "xml-cdata-close", description: "CDATA close sequence: ]]> can terminate an enclosing CDATA section", pattern: /\]\]>/ }, { id: "xml-processing-instruction", description: "XML processing instruction: <?xml-stylesheet or <?php etc.", pattern: /<\?(?:xml[\- ]|php|asp)/i }, { id: "xml-doctype-injection", description: "DOCTYPE declaration embedded in content \u2014 can define entities", pattern: /<!DOCTYPE(?:[\s[]|$)/i }, { id: "xml-entity-system", description: "SYSTEM keyword \u2014 used in external entity declarations (XXE)", pattern: /\bSYSTEM\s+["']/i }, { id: "xml-entity-public", description: "PUBLIC keyword \u2014 used in external entity declarations (XXE)", pattern: /\bPUBLIC\s+["']/i }, { id: "xml-entity-declaration", description: "<!ENTITY declaration \u2014 defines entities, potential XXE or entity expansion", pattern: /<!ENTITY[\s%]/i }, { id: "xml-billion-laughs", description: "Entity reference chaining / billion laughs: repeated &eX; style references", pattern: /(?:&\w{1,20};){3,}/ }, { id: "xml-namespace-confusion", description: "xmlns: attribute injection \u2014 can redefine namespaces to confuse parsers", pattern: /\bxmlns\s*(?::\w{1,40})?\s*=/i }, { id: "xml-comment-injection", description: "<!-- comment injection \u2014 can hide content from some parsers", pattern: /<!--/ }, { id: "xml-comment-close", description: "--> closes an enclosing XML comment", pattern: /-->/ }, { id: "xml-pi-close", description: "?> closes an enclosing processing instruction", pattern: /\?>/ }], wt = [{ id: "svg-script-element", description: "<script element inside SVG executes JavaScript", pattern: /<script[\s>/]/i }, { id: "svg-xlink-href-javascript", description: "xlink:href with javascript: \u2014 classic SVG XSS via <a> or <use>", pattern: /xlink\s*:\s*href\s*=\s*["']?\s*javascript\s*:/i }, { id: "svg-href-javascript", description: "href= with javascript: in SVG context (<a>, <animate>, etc.)", pattern: /href\s*=\s*["']?\s*javascript\s*:/i }, { id: "svg-foreignobject", description: "<foreignObject embeds HTML inside SVG \u2014 can execute scripts", pattern: /<foreignObject[\s>/]/i }, { id: "svg-use-external", description: "<use xlink:href or href pointing to external resource (non-fragment URL)", pattern: /<use[\s\S]{0,60}(?:xlink\s*:\s*)?href\s*=\s*(?:["'][^#]|[^"'#\s>])/i }, { id: "svg-animate-href", description: '<animate attributeName="href" \u2014 can dynamically change href to javascript:', pattern: /<animate[\s\S]{0,80}attributeName\s*=\s*["'][\s]*href["']/i }, { id: "svg-animate-xlinkhref", description: '<animate attributeName="xlink:href"', pattern: /<animate[\s\S]{0,80}attributeName\s*=\s*["'][\s]*xlink\s*:\s*href["']/i }, { id: "svg-set-javascript", description: '<set to="javascript:..." \u2014 sets an attribute to a javascript: URI', pattern: /<set[\s\S]{0,80}to\s*=\s*["']?\s*javascript\s*:/i }, { id: "svg-event-handler", description: "SVG-specific event handler attributes: onload=, onerror=, onactivate=, etc.", pattern: /\bon(?:load|error|activate|begin|end|repeat|focus|blur|click|mouse\w{1,20}|key\w{1,20})\s*=/i }, { id: "svg-handler-generic", description: "Generic on* handler catch-all for SVG attributes", pattern: /\bon\w{1,30}\s*=/i }, { id: "svg-filter-feimage", description: "<feImage href= \u2014 filter primitive that can load external resources", pattern: /<feImage[\s\S]{0,80}(?:xlink\s*:\s*)?href\s*=/i }, { id: "svg-image-external", description: "<image xlink:href with http/https or javascript protocol", pattern: /<image[\s\S]{0,80}(?:xlink\s*:\s*)?href\s*=\s*["']?\s*(?:https?|javascript)\s*:/i }, { id: "svg-style-javascript", description: "style= attribute containing javascript: (e.g. background:url(javascript:...))", pattern: /style\s*=[\s\S]{0,60}javascript\s*:/i }], vt = [{ id: "shell-path-traversal-unix", description: "Unix path traversal: ../  \u2014 climbing the directory tree", pattern: /\.\.\// }, { id: "shell-path-traversal-windows", description: "Windows path traversal: ..\\ \u2014 climbing the directory tree", pattern: /\.\.\\/ }, { id: "shell-path-traversal-encoded", description: "URL-encoded path traversal: %2e%2e or %2f variants", pattern: /%2e%2e|%2f\.\.|\.\.%2f/i }, { id: "shell-null-byte", description: "Null byte injection: \\x00 or %00 \u2014 truncates strings in C-backed functions", pattern: /\x00|%00/ }, { id: "shell-semicolon", description: "Semicolon command separator: cmd1; cmd2", pattern: /;/ }, { id: "shell-pipe", description: "Pipe operator: cmd1 | cmd2", pattern: /\|/ }, { id: "shell-and-operator", description: "AND operator: cmd1 && cmd2", pattern: /&&/ }, { id: "shell-or-operator", description: "OR operator: cmd1 || cmd2", pattern: /\|\|/ }, { id: "shell-backtick", description: "Backtick command substitution: `cmd`", pattern: /`/ }, { id: "shell-dollar-paren", description: "Dollar-paren command substitution: $(cmd)", pattern: /\$\(/ }, { id: "shell-dollar-brace", description: "Dollar-brace variable expansion: ${var} \u2014 can be abused for injection", pattern: /\$\{/ }, { id: "shell-redirect-out", description: "Output redirection: cmd > file or cmd >> file", pattern: />{1,2}/ }, { id: "shell-redirect-in", description: "Input redirection: cmd < file", pattern: /</ }, { id: "shell-newline-injection", description: "Newline injection: \\n or \\r \u2014 can inject new shell commands", pattern: /[\n\r]/ }, { id: "shell-glob-star", description: "Glob expansion: * or ? \u2014 can expand to unintended files", pattern: /[/\\][*?]/ }, { id: "shell-absolute-root", description: "Absolute root path injection: string starting with / or \\ (Windows UNC)", pattern: /^(?:\/|\\\\)/ }, { id: "shell-windows-drive", description: "Windows drive letter path injection: C:\\ or D:/", pattern: /^[a-zA-Z]:[/\\]/ }, { id: "shell-curl-wget", description: "curl/wget with URL or flags \u2014 can exfiltrate data or download payloads", pattern: /\b(?:curl|wget)\s+(?:https?:\/\/|ftp:\/\/|-)/i }], St = [{ id: "redos-nested-quantifier-plus", description: "Nested + quantifier inside a group with outer quantifier: (a+)+, (.+b)*, etc.", pattern: /\([^)]*\+[^)]*\)[+*]/ }, { id: "redos-nested-quantifier-star", description: "Nested * quantifier: (a*)* or (a*)+ \u2014 catastrophic backtracking", pattern: /\([^)]*\*[^)]*\)[*+]/ }, { id: "redos-nested-groups", description: "Doubly nested quantified groups: ((a+)+) \u2014 guaranteed catastrophic", pattern: /\(\([^)]{0,40}\)[+*]\)[+*]/ }, { id: "redos-alternation-overlap", description: "Overlapping alternation under quantifier: (a|a)+ \u2014 ambiguous NFA paths", pattern: /\(([^|()]{1,20})\|(?:\1)(?:\|[^|()]{1,20}){0,5}\)[+*?]{1,2}/ }, { id: "redos-star-plus-concat", description: "(x*x)+ pattern \u2014 triggers super-linear backtracking", pattern: /\([^)]{0,10}\*[^)]{0,10}\)[+*]/ }, { id: "redos-dot-star-greedy", description: "(.*){n,} or (.+){n,} \u2014 repeated greedy dot quantifiers", pattern: /\(\.[*+]\)\{?\d/ }, { id: "redos-large-repetition", description: "Very large fixed or range repetition count {1000,} or {1000,n} \u2014 denial of service via backtracking", pattern: /\{\d{4,}(?:,\d*)?\}/ }, { id: "redos-catastrophic-alternation", description: "Long alternation with many similar branches \u2014 polynomial backtracking risk", pattern: /\([^)]{0,200}(?:\|[^|)]{0,50}){9,}\)/ }], At = `["'\\s]*:`, Tt = [{ id: "nosql-where-operator", description: "$where \u2014 executes arbitrary JavaScript server-side in MongoDB", pattern: new RegExp(`\\$where${At}`, "i") }, { id: "nosql-ne-operator", description: '$ne \u2014 "not equal" operator used to bypass equality checks', pattern: new RegExp(`\\$ne${At}`, "i") }, { id: "nosql-gt-operator", description: '$gt \u2014 "greater than" used to bypass password/value checks', pattern: new RegExp(`\\$gte?${At}`, "i") }, { id: "nosql-lt-operator", description: '$lt / $lte \u2014 "less than" bypass variants', pattern: new RegExp(`\\$lte?${At}`, "i") }, { id: "nosql-regex-operator", description: "$regex \u2014 can be used to extract data character by character (blind injection)", pattern: new RegExp(`\\$regex${At}`, "i") }, { id: "nosql-or-operator", description: "$or \u2014 logical OR; used to create always-true conditions", pattern: new RegExp(`\\$or${At}\\s*\\[`, "i") }, { id: "nosql-and-operator", description: "$and \u2014 logical AND operator injection", pattern: new RegExp(`\\$and${At}\\s*\\[`, "i") }, { id: "nosql-nor-operator", description: "$nor \u2014 logical NOR operator injection", pattern: new RegExp(`\\$nor${At}\\s*\\[`, "i") }, { id: "nosql-exists-operator", description: "$exists \u2014 can enumerate fields to determine schema", pattern: new RegExp(`\\$exists${At}`, "i") }, { id: "nosql-in-operator", description: "$in \u2014 matches any value in a list; can enumerate values", pattern: new RegExp(`\\$in${At}\\s*\\[`, "i") }, { id: "nosql-expr-operator", description: "$expr \u2014 allows aggregation expressions in queries (MongoDB 3.6+)", pattern: new RegExp(`\\$expr${At}`, "i") }, { id: "nosql-function-operator", description: "$function \u2014 executes arbitrary JavaScript in MongoDB 4.4+", pattern: new RegExp(`\\$function${At}`, "i") }, { id: "nosql-accumulator-operator", description: "$accumulator \u2014 custom aggregation with arbitrary JS execution", pattern: new RegExp(`\\$accumulator${At}`, "i") }, { id: "nosql-proto-pollution", description: "__proto__ \u2014 prototype pollution via object key injection", pattern: /__proto__/ }, { id: "nosql-constructor-prototype", description: "constructor.prototype \u2014 alternative prototype pollution vector (dot notation or JSON key)", pattern: /constructor[\s"':.,{\[]*prototype/i }, { id: "nosql-proto-bracket", description: '["__proto__"] \u2014 bracket-notation prototype pollution', pattern: /\[["']__proto__["']\]/ }], _t = [{ id: "log-crlf-injection", description: "CRLF injection: literal \\r or \\n embeds fake log lines", pattern: /[\r\n]/ }, { id: "log-url-encoded-crlf", description: "URL-encoded CRLF: %0d, %0a, %0D, %0A \u2014 decoded by some log parsers", pattern: /%0[dDaA]/ }, { id: "log-unicode-newline", description: "Unicode newline variants: U+2028 (line separator), U+2029 (paragraph separator)", pattern: /[\u2028\u2029]/ }, { id: "log-log4shell-jndi", description: "Log4Shell: ${jndi:...} triggers remote code execution in Apache Log4j", pattern: /\$\{jndi\s*:/i }, { id: "log-log4shell-obfuscated", description: "Obfuscated Log4Shell: ${::-j}... lookup-bypass prefix used to evade WAF detection", pattern: /\$\{::-/ }, { id: "log-log4j-lookup", description: "Log4j lookup syntax: ${env:...}, ${sys:...}, ${ctx:...} \u2014 data exfiltration", pattern: /\$\{(?:env|sys|ctx|main|map|sd|web|docker|k8s|spring)\s*:/i }, { id: "log-ssti-double-brace", description: "SSTI double-brace: {{expression}} \u2014 Jinja2, Twig, Handlebars, etc.", pattern: /\{\{[\s\S]{0,80}\}\}/ }, { id: "log-ssti-hash-brace", description: "SSTI hash-brace: #{expression} \u2014 Thymeleaf, Velocity, Ruby ERB", pattern: /#\{[\s\S]{0,80}\}/ }, { id: "log-ssti-dollar-brace", description: "SSTI/EL injection: ${expression with operators or method calls} \u2014 JSP EL, Freemarker, SpEL", pattern: /\$\{[^}]*(?:\.|\(|\*|\+|\bclass\b|\bruntime\b|\bprocess\b|\bexec\b)[^}]{0,80}\}/i }, { id: "log-ssti-percent-tag", description: "SSTI ERB/ASP tag: <%= expression %> \u2014 Ruby ERB, ASP", pattern: /<%=[\s\S]{0,80}%>/ }, { id: "log-null-byte", description: "Null byte: \\x00 or %00 \u2014 can truncate log entries in C-backed loggers", pattern: /\x00|%00/ }, { id: "log-ansi-escape", description: "ANSI escape sequence: ESC[ \u2014 can manipulate terminal output when logs are tailed", pattern: /\x1b\[/ }];
      function Ct(t2, e2) {
        const i2 = e2.label ?? "CUSTOM";
        for (const n2 of e2) if (n2.pattern.test(t2)) return { context: i2, id: n2.id, description: n2.description, pattern: n2.pattern };
        return null;
      }
      function $t(t2, e2) {
        (function(t3) {
          if ("string" != typeof t3) throw new TypeError("is-unsafe: first argument must be a string, got " + typeof t3);
        })(t2), (function(t3) {
          if (!(t3 instanceof RegExp)) {
            if (!Array.isArray(t3)) throw new TypeError("is-unsafe: second argument must be a PatternList (e.g. HTML), an array of PatternLists (e.g. [HTML, XML]), or a RegExp. Got: " + typeof t3);
            if (0 === t3.length) throw new TypeError("is-unsafe: context must not be an empty array");
            if (Array.isArray(t3[0])) {
              for (const e3 of t3) if (!Array.isArray(e3) || 0 === e3.length) throw new TypeError("is-unsafe: each context in the array must be a non-empty pattern array (PatternList)");
            }
          }
        })(e2);
        const { lists: i2, regex: n2 } = (function(t3) {
          return t3 instanceof RegExp ? { lists: null, regex: t3 } : Array.isArray(t3[0]) ? { lists: t3, regex: null } : { lists: [t3], regex: null };
        })(e2);
        if (n2) return n2.test(t2);
        for (const e3 of i2) if (null !== Ct(t2, e3)) return true;
        return false;
      }
      function Pt(t2, e2) {
        if (!t2) return {};
        const i2 = e2.attributesGroupName ? t2[e2.attributesGroupName] : t2;
        if (!i2) return {};
        const n2 = {};
        for (const t3 in i2) t3.startsWith(e2.attributeNamePrefix) ? n2[t3.substring(e2.attributeNamePrefix.length)] = i2[t3] : n2[t3] = i2[t3];
        return n2;
      }
      function Ot(t2) {
        if (!t2 || "string" != typeof t2) return;
        const e2 = t2.indexOf(":");
        if (-1 !== e2 && e2 > 0) {
          const i2 = t2.substring(0, e2);
          if ("xmlns" !== i2) return i2;
        }
      }
      Nt.label = "HTML", Et.label = "XML", wt.label = "SVG", bt.label = "SQL", yt.label = "SQL-STRICT", vt.label = "SHELL", St.label = "REDOS", Tt.label = "NOSQL", _t.label = "LOG", Object.freeze({ HTML: Nt, XML: Et, SVG: wt, SQL: bt, "SQL-STRICT": yt, SHELL: vt, REDOS: St, NOSQL: Tt, LOG: _t });
      class It {
        constructor(t2, e2) {
          var i2;
          this.options = t2, this.currentNode = null, this.tagsNodeStack = [], this.parseXml = Mt, this.parseTextData = jt, this.resolveNameSpace = kt, this.buildAttributesMap = Dt, this.isItStopNode = Ut, this.replaceEntitiesValue = Vt, this.readStopNodeData = Xt, this.saveTextToParentTag = qt, this.addChild = Rt, this.ignoreAttributesFn = "function" == typeof (i2 = this.options.ignoreAttributes) ? i2 : Array.isArray(i2) ? (t3) => {
            for (const e3 of i2) {
              if ("string" == typeof e3 && t3 === e3) return true;
              if (e3 instanceof RegExp && e3.test(t3)) return true;
            }
          } : () => false, this.entityExpansionCount = 0, this.currentExpandedLength = 0, this.doctypefound = false;
          let n2 = { ...ot };
          this.options.entityDecoder ? this.entityDecoder = this.options.entityDecoder : ("object" == typeof this.options.htmlEntities ? n2 = this.options.htmlEntities : true === this.options.htmlEntities && (n2 = { ...at, ...st }), this.entityDecoder = new xt({ namedEntities: { ...n2, ...e2 }, numericAllowed: this.options.htmlEntities, limit: { maxTotalExpansions: this.options.processEntities.maxTotalExpansions, maxExpandedLength: this.options.processEntities.maxExpandedLength, applyLimitsTo: this.options.processEntities.appliesTo }, onInputEntity: (t3, e3) => $t(e3, [Nt, Et]) ? lt.BLOCK : lt.ALLOW })), this.matcher = new it(), this.readonlyMatcher = this.matcher.readOnly(), this.isCurrentNodeStopNode = false, this.stopNodeExpressionsSet = new rt();
          const r2 = this.options.stopNodes;
          if (r2 && r2.length > 0) {
            for (let t3 = 0; t3 < r2.length; t3++) {
              const e3 = r2[t3];
              "string" == typeof e3 ? this.stopNodeExpressionsSet.add(new nt(e3)) : e3 instanceof nt && this.stopNodeExpressionsSet.add(e3);
            }
            this.stopNodeExpressionsSet.seal();
          }
        }
      }
      function jt(t2, e2, i2, n2, r2, s2, o2) {
        const a2 = this.options;
        if (void 0 !== t2 && (a2.trimValues && !n2 && (t2 = t2.trim()), t2.length > 0)) {
          o2 || (t2 = this.replaceEntitiesValue(t2, e2, i2));
          const n3 = a2.jPath ? i2.toString() : i2, l2 = a2.tagValueProcessor(e2, t2, n3, r2, s2);
          return null == l2 ? t2 : typeof l2 != typeof t2 || l2 !== t2 ? l2 : a2.trimValues || t2.trim() === t2 ? Wt(t2, a2.parseTagValue, a2.numberParseOptions) : t2;
        }
      }
      function kt(t2) {
        if (this.options.removeNSPrefix) {
          const e2 = t2.split(":"), i2 = "/" === t2.charAt(0) ? "/" : "";
          if ("xmlns" === e2[0]) return "";
          2 === e2.length && (t2 = i2 + e2[1]);
        }
        return t2;
      }
      const Lt = new RegExp(`([^\\s=]+)\\s*(=\\s*(['"])([\\s\\S]*?)\\3)?`, "gm");
      function Dt(t2, e2, i2, n2 = false) {
        const r2 = this.options;
        if (true === n2 || true !== r2.ignoreAttributes && "string" == typeof t2) {
          const n3 = (function(t3, e3) {
            const i3 = [];
            let n4 = e3.exec(t3);
            for (; n4; ) {
              const r3 = [];
              r3.startIndex = e3.lastIndex - n4[0].length;
              const s3 = n4.length;
              for (let t4 = 0; t4 < s3; t4++) r3.push(n4[t4]);
              i3.push(r3), n4 = e3.exec(t3);
            }
            return i3;
          })(t2, Lt), s2 = n3.length, o2 = {}, a2 = new Array(s2);
          let l2 = false;
          const p2 = {};
          for (let t3 = 0; t3 < s2; t3++) {
            const e3 = this.resolveNameSpace(n3[t3][1]), s3 = n3[t3][4];
            if (e3.length && void 0 !== s3) {
              let n4 = s3;
              r2.trimValues && (n4 = n4.trim()), n4 = this.replaceEntitiesValue(n4, i2, this.readonlyMatcher), a2[t3] = n4, p2[e3] = n4, l2 = true;
            }
          }
          l2 && "object" == typeof e2 && e2.updateCurrent && e2.updateCurrent(p2);
          const c2 = r2.jPath ? e2.toString() : this.readonlyMatcher;
          let h2 = false;
          for (let t3 = 0; t3 < s2; t3++) {
            const e3 = this.resolveNameSpace(n3[t3][1]);
            if (this.ignoreAttributesFn(e3, c2)) continue;
            let i3 = r2.attributeNamePrefix + e3;
            if (e3.length) if (r2.transformAttributeName && (i3 = r2.transformAttributeName(i3)), i3 = Yt(i3, r2), void 0 !== n3[t3][4]) {
              const n4 = a2[t3], s3 = r2.attributeValueProcessor(e3, n4, c2);
              o2[i3] = null == s3 ? n4 : typeof s3 != typeof n4 || s3 !== n4 ? s3 : Wt(n4, r2.parseAttributeValue, r2.numberParseOptions), h2 = true;
            } else r2.allowBooleanAttributes && (o2[i3] = true, h2 = true);
          }
          if (!h2) return;
          if (r2.attributesGroupName && !r2.preserveOrder) {
            const t3 = {};
            return t3[r2.attributesGroupName] = o2, t3;
          }
          return o2;
        }
      }
      const Mt = function(t2) {
        t2 = t2.replace(/\r\n?/g, "\n");
        const e2 = new C("!xml");
        let i2 = e2, n2 = "";
        this.matcher.reset(), this.entityDecoder.reset(), this.entityExpansionCount = 0, this.currentExpandedLength = 0, this.doctypefound = false;
        const r2 = this.options, s2 = new R(r2.processEntities), o2 = t2.length;
        for (let a2 = 0; a2 < o2; a2++) if ("<" === t2[a2]) {
          const l2 = t2.charCodeAt(a2 + 1);
          if (47 === l2) {
            const s3 = Bt(t2, ">", a2, "Closing Tag is not closed.");
            let o3 = t2.substring(a2 + 2, s3).trim();
            if (r2.removeNSPrefix) {
              const t3 = o3.indexOf(":");
              -1 !== t3 && (o3 = o3.substr(t3 + 1));
            }
            o3 = zt(r2.transformTagName, o3, "", r2).tagName, i2 && (n2 = this.saveTextToParentTag(n2, i2, this.readonlyMatcher));
            const l3 = this.matcher.getCurrentTag();
            if (o3 && r2.unpairedTagsSet.has(o3)) throw new Error(`Unpaired tag can not be used as closing tag: </${o3}>`);
            l3 && r2.unpairedTagsSet.has(l3) && (this.matcher.pop(), this.tagsNodeStack.pop()), this.matcher.pop(), this.isCurrentNodeStopNode = false, i2 = this.tagsNodeStack.pop() || e2, r2.captureMetaData && i2 && i2.addEndIndex(s3 + 1), n2 = "", a2 = s3;
          } else if (63 === l2) {
            let e3 = Gt(t2, a2, false, "?>");
            if (!e3) throw new Error("Pi Tag is not closed.");
            n2 = this.saveTextToParentTag(n2, i2, this.readonlyMatcher);
            const o3 = this.buildAttributesMap(e3.tagExp, this.matcher, e3.tagName, true);
            if (o3) {
              const t3 = o3[this.options.attributeNamePrefix + "version"];
              this.entityDecoder.setXmlVersion(Number(t3) || 1), s2.setXmlVersion(Number(t3) || 1);
            }
            if (r2.ignoreDeclaration && "?xml" === e3.tagName || r2.ignorePiTags) ;
            else {
              const t3 = new C(e3.tagName);
              t3.add(r2.textNodeName, ""), e3.tagName !== e3.tagExp && e3.attrExpPresent && true !== r2.ignoreAttributes && (t3[":@"] = o3), this.addChild(i2, t3, this.readonlyMatcher, a2), r2.captureMetaData && i2.addEndIndex(e3.closeIndex + 2);
            }
            a2 = e3.closeIndex + 1;
          } else if (33 === l2 && 45 === t2.charCodeAt(a2 + 2) && 45 === t2.charCodeAt(a2 + 3)) {
            const e3 = Bt(t2, "-->", a2 + 4, "Comment is not closed.");
            if (r2.commentPropName) {
              const s3 = t2.substring(a2 + 4, e3 - 2);
              n2 = this.saveTextToParentTag(n2, i2, this.readonlyMatcher), i2.add(r2.commentPropName, [{ [r2.textNodeName]: s3 }]);
            }
            a2 = e3;
          } else if (33 === l2 && 68 === t2.charCodeAt(a2 + 2)) {
            if (this.doctypefound) throw new Error("Multiple DOCTYPE declarations found.");
            this.doctypefound = true;
            const e3 = s2.readDocType(t2, a2);
            this.entityDecoder.addInputEntities(e3.entities), a2 = e3.i;
          } else if (33 === l2 && 91 === t2.charCodeAt(a2 + 2)) {
            const e3 = Bt(t2, "]]>", a2, "CDATA is not closed.") - 2, s3 = t2.substring(a2 + 9, e3);
            n2 = this.saveTextToParentTag(n2, i2, this.readonlyMatcher);
            let o3 = this.parseTextData(s3, i2.tagname, this.readonlyMatcher, true, false, true, true);
            null == o3 && (o3 = ""), r2.cdataPropName ? i2.add(r2.cdataPropName, [{ [r2.textNodeName]: s3 }]) : i2.add(r2.textNodeName, o3), a2 = e3 + 2;
          } else {
            let s3 = Gt(t2, a2, r2.removeNSPrefix);
            if (!s3) {
              const e3 = t2.substring(Math.max(0, a2 - 50), Math.min(o2, a2 + 50));
              throw new Error(`readTagExp returned undefined at position ${a2}. Context: "${e3}"`);
            }
            let l3 = s3.tagName;
            const p2 = s3.rawTagName;
            let c2 = s3.tagExp, h2 = s3.attrExpPresent, d2 = s3.closeIndex;
            if ({ tagName: l3, tagExp: c2 } = zt(r2.transformTagName, l3, c2, r2), r2.strictReservedNames && (l3 === r2.commentPropName || l3 === r2.cdataPropName || l3 === r2.textNodeName || l3 === r2.attributesGroupName)) throw new Error(`Invalid tag name: ${l3}`);
            i2 && n2 && "!xml" !== i2.tagname && (n2 = this.saveTextToParentTag(n2, i2, this.readonlyMatcher, false));
            const u2 = i2;
            u2 && r2.unpairedTagsSet.has(u2.tagname) && (i2 = this.tagsNodeStack.pop(), this.matcher.pop());
            let f2 = false;
            c2.length > 0 && c2.lastIndexOf("/") === c2.length - 1 && (f2 = true, "/" === l3[l3.length - 1] ? (l3 = l3.substr(0, l3.length - 1), c2 = l3) : c2 = c2.substr(0, c2.length - 1), h2 = l3 !== c2);
            let g2, m2 = null, x2 = {};
            g2 = Ot(p2), l3 !== e2.tagname && this.matcher.push(l3, {}, g2), l3 !== c2 && h2 && (m2 = this.buildAttributesMap(c2, this.matcher, l3), m2 && (x2 = Pt(m2, r2))), l3 !== e2.tagname && (this.isCurrentNodeStopNode = this.isItStopNode());
            const b2 = a2;
            if (this.isCurrentNodeStopNode) {
              let e3 = "";
              if (f2) a2 = s3.closeIndex;
              else if (r2.unpairedTagsSet.has(l3)) a2 = s3.closeIndex;
              else {
                const i3 = this.readStopNodeData(t2, p2, d2 + 1);
                if (!i3) throw new Error(`Unexpected end of ${p2}`);
                a2 = i3.i, e3 = i3.tagContent;
              }
              const n3 = new C(l3);
              m2 && (n3[":@"] = m2), n3.add(r2.textNodeName, e3), this.matcher.pop(), this.isCurrentNodeStopNode = false, this.addChild(i2, n3, this.readonlyMatcher, b2), r2.captureMetaData && i2.addEndIndex(a2 + 1);
            } else {
              if (f2) {
                ({ tagName: l3, tagExp: c2 } = zt(r2.transformTagName, l3, c2, r2));
                const t3 = new C(l3);
                m2 && (t3[":@"] = m2), this.addChild(i2, t3, this.readonlyMatcher, b2), r2.captureMetaData && i2.addEndIndex(d2 + 1), this.matcher.pop(), this.isCurrentNodeStopNode = false;
              } else {
                if (r2.unpairedTagsSet.has(l3)) {
                  const t3 = new C(l3);
                  m2 && (t3[":@"] = m2), this.addChild(i2, t3, this.readonlyMatcher, b2), r2.captureMetaData && i2.addEndIndex(s3.closeIndex + 1), this.matcher.pop(), this.isCurrentNodeStopNode = false, a2 = s3.closeIndex;
                  continue;
                }
                {
                  const t3 = new C(l3);
                  if (this.tagsNodeStack.length > r2.maxNestedTags) throw new Error("Maximum nested tags exceeded");
                  this.tagsNodeStack.push(i2), m2 && (t3[":@"] = m2), this.addChild(i2, t3, this.readonlyMatcher, b2), i2 = t3;
                }
              }
              n2 = "", a2 = d2;
            }
          }
        } else n2 += t2[a2];
        return e2.child;
      };
      function Rt(t2, e2, i2, n2) {
        this.options.captureMetaData || (n2 = void 0);
        const r2 = this.options.jPath ? i2.toString() : i2, s2 = this.options.updateTag(e2.tagname, r2, e2[":@"]);
        false === s2 || ("string" == typeof s2 ? (e2.tagname = s2, t2.addChild(e2, n2)) : t2.addChild(e2, n2));
      }
      function Vt(t2, e2, i2) {
        const n2 = this.options.processEntities;
        if (!n2 || !n2.enabled) return t2;
        if (n2.allowedTags) {
          const r2 = this.options.jPath ? i2.toString() : i2;
          if (!(Array.isArray(n2.allowedTags) ? n2.allowedTags.includes(e2) : n2.allowedTags(e2, r2))) return t2;
        }
        if (n2.tagFilter) {
          const r2 = this.options.jPath ? i2.toString() : i2;
          if (!n2.tagFilter(e2, r2)) return t2;
        }
        return this.entityDecoder.decode(t2);
      }
      function qt(t2, e2, i2, n2) {
        return t2 && (void 0 === n2 && (n2 = 0 === e2.child.length), void 0 !== (t2 = this.parseTextData(t2, e2.tagname, i2, false, !!e2[":@"] && 0 !== Object.keys(e2[":@"]).length, n2)) && "" !== t2 && e2.add(this.options.textNodeName, t2), t2 = ""), t2;
      }
      function Ut() {
        return 0 !== this.stopNodeExpressionsSet.size && this.matcher.matchesAny(this.stopNodeExpressionsSet);
      }
      function Bt(t2, e2, i2, n2) {
        const r2 = t2.indexOf(e2, i2);
        if (-1 === r2) throw new Error(n2);
        return r2 + e2.length - 1;
      }
      function Ft(t2, e2, i2, n2) {
        const r2 = t2.indexOf(e2, i2);
        if (-1 === r2) throw new Error(n2);
        return r2;
      }
      function Gt(t2, e2, i2, n2 = ">") {
        const r2 = (function(t3, e3, i3 = ">") {
          let n3 = 0;
          const r3 = t3.length, s3 = i3.charCodeAt(0), o3 = i3.length > 1 ? i3.charCodeAt(1) : -1;
          let a3 = "", l3 = e3;
          for (let i4 = e3; i4 < r3; i4++) {
            const e4 = t3.charCodeAt(i4);
            if (n3) e4 === n3 && (n3 = 0);
            else if (34 === e4 || 39 === e4) n3 = e4;
            else if (e4 === s3) {
              if (-1 === o3) return a3 += t3.substring(l3, i4), { data: a3, index: i4 };
              if (t3.charCodeAt(i4 + 1) === o3) return a3 += t3.substring(l3, i4), { data: a3, index: i4 };
            } else 9 !== e4 || n3 || (a3 += t3.substring(l3, i4) + " ", l3 = i4 + 1);
          }
        })(t2, e2 + 1, n2);
        if (!r2) return;
        let s2 = r2.data;
        const o2 = r2.index, a2 = s2.search(/\s/);
        let l2 = s2, p2 = true;
        -1 !== a2 && (l2 = s2.substring(0, a2), s2 = s2.substring(a2 + 1).trimStart());
        const c2 = l2;
        if (i2) {
          const t3 = l2.indexOf(":");
          -1 !== t3 && (l2 = l2.substr(t3 + 1), p2 = l2 !== r2.data.substr(t3 + 1));
        }
        return { tagName: l2, tagExp: s2, closeIndex: o2, attrExpPresent: p2, rawTagName: c2 };
      }
      function Xt(t2, e2, i2) {
        const n2 = i2;
        let r2 = 1;
        const s2 = t2.length;
        for (; i2 < s2; i2++) if ("<" === t2[i2]) {
          const s3 = t2.charCodeAt(i2 + 1);
          if (47 === s3) {
            const s4 = Ft(t2, ">", i2, `${e2} is not closed`);
            if (t2.substring(i2 + 2, s4).trim() === e2 && (r2--, 0 === r2)) return { tagContent: t2.substring(n2, i2), i: s4 };
            i2 = s4;
          } else if (63 === s3) i2 = Bt(t2, "?>", i2 + 1, "StopNode is not closed.");
          else if (33 === s3 && 45 === t2.charCodeAt(i2 + 2) && 45 === t2.charCodeAt(i2 + 3)) i2 = Bt(t2, "-->", i2 + 3, "StopNode is not closed.");
          else if (33 === s3 && 91 === t2.charCodeAt(i2 + 2)) i2 = Bt(t2, "]]>", i2, "StopNode is not closed.") - 2;
          else {
            const n3 = Gt(t2, i2, false);
            n3 && ((n3 && n3.tagName) === e2 && "/" !== n3.tagExp[n3.tagExp.length - 1] && r2++, i2 = n3.closeIndex);
          }
        }
      }
      function Wt(t2, e2, i2) {
        if (e2 && "string" == typeof t2) {
          const e3 = t2.trim();
          return "true" === e3 || "false" !== e3 && Z(t2, i2);
        }
        return void 0 !== t2 ? t2 : "";
      }
      function zt(t2, e2, i2, n2) {
        if (t2) {
          const n3 = t2(e2);
          i2 === e2 && (i2 = n3), e2 = n3;
        }
        return { tagName: e2 = Yt(e2, n2), tagExp: i2 };
      }
      function Yt(t2, e2) {
        if (o.includes(t2)) throw new Error(`[SECURITY] Invalid name: "${t2}" is a reserved JavaScript keyword that could cause prototype pollution`);
        return s.includes(t2) ? e2.onDangerousProperty(t2) : t2;
      }
      const Ht = C.getMetaDataSymbol();
      function Qt(t2, e2) {
        if (!t2 || "object" != typeof t2) return {};
        if (!e2) return t2;
        const i2 = {};
        for (const n2 in t2) n2.startsWith(e2) ? i2[n2.substring(e2.length)] = t2[n2] : i2[n2] = t2[n2];
        return i2;
      }
      function Jt(t2, e2, i2, n2) {
        return Zt(t2, e2, i2, n2);
      }
      function Zt(t2, e2, i2, n2) {
        let r2;
        const s2 = {};
        for (let o2 = 0; o2 < t2.length; o2++) {
          const a2 = t2[o2], l2 = Kt(a2);
          if (void 0 !== l2 && l2 !== e2.textNodeName) {
            const t3 = Qt(a2[":@"] || {}, e2.attributeNamePrefix);
            i2.push(l2, t3);
          }
          if (l2 === e2.textNodeName) void 0 === r2 ? r2 = a2[l2] : r2 += "" + a2[l2];
          else {
            if (void 0 === l2) continue;
            if (a2[l2]) {
              let t3 = Zt(a2[l2], e2, i2, n2);
              const r3 = ee(t3, e2);
              if (0 === Object.keys(t3).length && e2.alwaysCreateTextNode && (t3[e2.textNodeName] = ""), a2[":@"] ? te(t3, a2[":@"], n2, e2) : 1 !== Object.keys(t3).length || void 0 === t3[e2.textNodeName] || e2.alwaysCreateTextNode ? 0 === Object.keys(t3).length && (e2.alwaysCreateTextNode ? t3[e2.textNodeName] = "" : t3 = "") : t3 = t3[e2.textNodeName], void 0 !== a2[Ht] && "object" == typeof t3 && null !== t3 && (t3[Ht] = a2[Ht]), void 0 !== s2[l2] && Object.prototype.hasOwnProperty.call(s2, l2)) Array.isArray(s2[l2]) || (s2[l2] = [s2[l2]]), s2[l2].push(t3);
              else {
                const i3 = e2.jPath ? n2.toString() : n2;
                e2.isArray(l2, i3, r3) ? s2[l2] = [t3] : s2[l2] = t3;
              }
              void 0 !== l2 && l2 !== e2.textNodeName && i2.pop();
            }
          }
        }
        return "string" == typeof r2 ? r2.length > 0 && (s2[e2.textNodeName] = r2) : void 0 !== r2 && (s2[e2.textNodeName] = r2), s2;
      }
      function Kt(t2) {
        const e2 = Object.keys(t2);
        for (let t3 = 0; t3 < e2.length; t3++) {
          const i2 = e2[t3];
          if (":@" !== i2) return i2;
        }
      }
      function te(t2, e2, i2, n2) {
        if (e2) {
          const r2 = Object.keys(e2), s2 = r2.length;
          for (let o2 = 0; o2 < s2; o2++) {
            const s3 = r2[o2], a2 = s3.startsWith(n2.attributeNamePrefix) ? s3.substring(n2.attributeNamePrefix.length) : s3, l2 = n2.jPath ? i2.toString() + "." + a2 : i2;
            n2.isArray(s3, l2, true, true) ? t2[s3] = [e2[s3]] : t2[s3] = e2[s3];
          }
        }
      }
      function ee(t2, e2) {
        const { textNodeName: i2 } = e2, n2 = Object.keys(t2).length;
        return 0 === n2 || !(1 !== n2 || !t2[i2] && "boolean" != typeof t2[i2] && 0 !== t2[i2]);
      }
      class ie {
        constructor(t2) {
          this.externalEntities = {}, this.options = T(t2);
        }
        parse(t2, e2) {
          if ("string" != typeof t2 && t2.toString) t2 = t2 instanceof Uint8Array && ("undefined" == typeof Buffer || !Buffer.isBuffer(t2)) ? new TextDecoder("utf-8", { ignoreBOM: true }).decode(t2) : t2.toString();
          else if ("string" != typeof t2) throw new Error("XML data is accepted in String or Bytes[] form.");
          if (e2) {
            true === e2 && (e2 = {});
            const i3 = l(t2, e2);
            if (true !== i3) throw Error(`${i3.err.msg}:${i3.err.line}:${i3.err.col}`);
          }
          const i2 = new It(this.options, this.externalEntities), n2 = i2.parseXml(t2);
          return this.options.preserveOrder || void 0 === n2 ? n2 : Jt(n2, this.options, i2.matcher, i2.readonlyMatcher);
        }
        addEntity(t2, e2) {
          if (-1 !== e2.indexOf("&")) throw new Error("Entity value can't have '&'");
          if (-1 !== t2.indexOf("&") || -1 !== t2.indexOf(";")) throw new Error("An entity must be set without '&' and ';'. Eg. use '#xD' for '&#xD;'");
          if ("&" === e2) throw new Error("An entity with value '&' is not permitted");
          this.externalEntities[t2] = e2;
        }
        static getMetaDataSymbol() {
          return C.getMetaDataSymbol();
        }
      }
      function ne(t2) {
        return String(t2).replace(/--/g, "- -").replace(/--/g, "- -").replace(/-$/, "- ");
      }
      function re(t2) {
        return String(t2).replace(/\]\]>/g, "]]]]><![CDATA[>");
      }
      function se(t2) {
        return String(t2).replace(/"/g, "&quot;").replace(/'/g, "&apos;");
      }
      const oe = ":A-Za-z_\xC0-\xD6\xD8-\xF6\xF8-\u02FF\u0370-\u037D\u037F-\u0486\u0488-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD", ae = ":A-Za-z_\xC0-\u02FF\u0370-\u037D\u037F-\u0486\u0488-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}", le = ae + "\\-\\.\\d\xB7\u0300-\u036F\u0487\u203F-\u2040", pe = (t2, e2, i2 = "") => {
        const n2 = `[${t2.replace(":", "")}][${e2.replace(":", "")}]*`;
        return { name: new RegExp(`^[${t2}][${e2}]*$`, i2), ncName: new RegExp(`^${n2}$`, i2), qName: new RegExp(`^${n2}(?::${n2})?$`, i2), nmToken: new RegExp(`^[${e2}]+$`, i2), nmTokens: new RegExp(`^[${e2}]+(?:\\s+[${e2}]+)*$`, i2) };
      }, ce = pe(oe, oe + "\\-\\.\\d\xB7\u0300-\u036F\u203F-\u2040"), he = pe(ae, le, "u"), de = (t2, { xmlVersion: e2 = "1.0" } = {}) => (/* @__PURE__ */ ((t3 = "1.0") => "1.1" === t3 ? he : ce)(e2)).qName.test(t2);
      function ue(t2, e2, i2, n2, r2) {
        return i2.sanitizeName ? de(t2, { xmlVersion: r2 }) ? t2 : i2.sanitizeName(t2, { isAttribute: e2, matcher: n2.readOnly() }) : t2;
      }
      function fe(t2, e2) {
        let i2 = "";
        e2.format && (i2 = "\n");
        const n2 = [];
        if (e2.stopNodes && Array.isArray(e2.stopNodes)) for (let t3 = 0; t3 < e2.stopNodes.length; t3++) {
          const i3 = e2.stopNodes[t3];
          "string" == typeof i3 ? n2.push(new nt(i3)) : i3 instanceof nt && n2.push(i3);
        }
        const r2 = (function(t3, e3) {
          if (!Array.isArray(t3) || 0 === t3.length) return "1.0";
          const i3 = t3[0];
          if ("?xml" === ye(i3)) {
            const t4 = i3[":@"];
            if (t4) {
              const i4 = e3.attributeNamePrefix + "version";
              if (t4[i4]) return t4[i4];
            }
          }
          return "1.0";
        })(t2, e2);
        return ge(t2, e2, i2, new it(), n2, r2);
      }
      function ge(t2, e2, i2, n2, r2, s2) {
        let o2 = "", a2 = false;
        if (e2.maxNestedTags && n2.getDepth() > e2.maxNestedTags) throw new Error("Maximum nested tags exceeded");
        if (!Array.isArray(t2)) {
          if (null != t2) {
            let i3 = t2.toString();
            return i3 = we(i3, e2), i3;
          }
          return "";
        }
        for (let l2 = 0; l2 < t2.length; l2++) {
          const p2 = t2[l2], c2 = ye(p2);
          if (void 0 === c2) continue;
          const h2 = c2 === e2.textNodeName || c2 === e2.cdataPropName || c2 === e2.commentPropName || "?" === c2[0] ? c2 : ue(c2, false, e2, n2, s2), d2 = me(p2[":@"], e2);
          n2.push(h2, d2);
          const u2 = Ee(n2, r2);
          if (h2 === e2.textNodeName) {
            let t3 = p2[c2];
            u2 || (t3 = e2.tagValueProcessor(h2, t3), t3 = we(t3, e2)), a2 && (o2 += i2), o2 += t3, a2 = false, n2.pop();
            continue;
          }
          if (h2 === e2.cdataPropName) {
            a2 && (o2 += i2), o2 += `<![CDATA[${re(p2[c2][0][e2.textNodeName])}]]>`, a2 = false, n2.pop();
            continue;
          }
          if (h2 === e2.commentPropName) {
            o2 += i2 + `<!--${ne(p2[c2][0][e2.textNodeName])}-->`, a2 = true, n2.pop();
            continue;
          }
          if ("?" === h2[0]) {
            o2 += ("?xml" === h2 ? "" : i2) + `<${h2}${Ne(p2[":@"], e2, u2, n2, s2)}?>`, a2 = true, n2.pop();
            continue;
          }
          let f2 = i2;
          "" !== f2 && (f2 += e2.indentBy);
          const g2 = i2 + `<${h2}${Ne(p2[":@"], e2, u2, n2, s2)}`;
          let m2;
          m2 = u2 ? xe(p2[c2], e2) : ge(p2[c2], e2, f2, n2, r2, s2), -1 !== e2.unpairedTags.indexOf(h2) ? e2.suppressUnpairedNode ? o2 += g2 + ">" : o2 += g2 + "/>" : m2 && 0 !== m2.length || !e2.suppressEmptyNode ? m2 && m2.endsWith(">") ? o2 += g2 + `>${m2}${i2}</${h2}>` : (o2 += g2 + ">", m2 && "" !== i2 && (m2.includes("/>") || m2.includes("</")) ? o2 += i2 + e2.indentBy + m2 + i2 : o2 += m2, o2 += `</${h2}>`) : o2 += g2 + "/>", a2 = true, n2.pop();
        }
        return o2;
      }
      function me(t2, e2) {
        if (!t2 || e2.ignoreAttributes) return null;
        const i2 = {};
        let n2 = false;
        for (let r2 in t2) Object.prototype.hasOwnProperty.call(t2, r2) && (i2[r2.startsWith(e2.attributeNamePrefix) ? r2.substr(e2.attributeNamePrefix.length) : r2] = se(t2[r2]), n2 = true);
        return n2 ? i2 : null;
      }
      function xe(t2, e2) {
        if (!Array.isArray(t2)) return null != t2 ? t2.toString() : "";
        let i2 = "";
        for (let n2 = 0; n2 < t2.length; n2++) {
          const r2 = t2[n2], s2 = ye(r2);
          if (s2 === e2.textNodeName) i2 += r2[s2];
          else if (s2 === e2.cdataPropName) i2 += r2[s2][0][e2.textNodeName];
          else if (s2 === e2.commentPropName) i2 += r2[s2][0][e2.textNodeName];
          else {
            if (s2 && "?" === s2[0]) continue;
            if (s2) {
              const t3 = be(r2[":@"], e2), n3 = xe(r2[s2], e2);
              n3 && 0 !== n3.length ? i2 += `<${s2}${t3}>${n3}</${s2}>` : i2 += `<${s2}${t3}/>`;
            }
          }
        }
        return i2;
      }
      function be(t2, e2) {
        let i2 = "";
        if (t2 && !e2.ignoreAttributes) for (let n2 in t2) {
          if (!Object.prototype.hasOwnProperty.call(t2, n2)) continue;
          let r2 = t2[n2];
          true === r2 && e2.suppressBooleanAttributes ? i2 += ` ${n2.substr(e2.attributeNamePrefix.length)}` : i2 += ` ${n2.substr(e2.attributeNamePrefix.length)}="${se(r2)}"`;
        }
        return i2;
      }
      function ye(t2) {
        const e2 = Object.keys(t2);
        for (let i2 = 0; i2 < e2.length; i2++) {
          const n2 = e2[i2];
          if (Object.prototype.hasOwnProperty.call(t2, n2) && ":@" !== n2) return n2;
        }
      }
      function Ne(t2, e2, i2, n2, r2) {
        let s2 = "";
        if (t2 && !e2.ignoreAttributes) for (let o2 in t2) {
          if (!Object.prototype.hasOwnProperty.call(t2, o2)) continue;
          const a2 = o2.substr(e2.attributeNamePrefix.length), l2 = i2 ? a2 : ue(a2, true, e2, n2, r2);
          let p2;
          i2 ? p2 = t2[o2] : (p2 = e2.attributeValueProcessor(o2, t2[o2]), p2 = we(p2, e2)), true === p2 && e2.suppressBooleanAttributes ? s2 += ` ${l2}` : s2 += ` ${l2}="${se(p2)}"`;
        }
        return s2;
      }
      function Ee(t2, e2) {
        if (!e2 || 0 === e2.length) return false;
        for (let i2 = 0; i2 < e2.length; i2++) if (t2.matches(e2[i2])) return true;
        return false;
      }
      function we(t2, e2) {
        if (t2 && t2.length > 0 && e2.processEntities) for (let i2 = 0; i2 < e2.entities.length; i2++) {
          const n2 = e2.entities[i2];
          t2 = t2.replace(n2.regex, n2.val);
        }
        return t2;
      }
      const ve = { attributeNamePrefix: "@_", attributesGroupName: false, textNodeName: "#text", ignoreAttributes: true, cdataPropName: false, format: false, indentBy: "  ", suppressEmptyNode: false, suppressUnpairedNode: true, suppressBooleanAttributes: true, tagValueProcessor: function(t2, e2) {
        return e2;
      }, attributeValueProcessor: function(t2, e2) {
        return e2;
      }, preserveOrder: false, commentPropName: false, unpairedTags: [], entities: [{ regex: new RegExp("&", "g"), val: "&amp;" }, { regex: new RegExp(">", "g"), val: "&gt;" }, { regex: new RegExp("<", "g"), val: "&lt;" }, { regex: new RegExp("'", "g"), val: "&apos;" }, { regex: new RegExp('"', "g"), val: "&quot;" }], processEntities: true, stopNodes: [], oneListGroup: false, maxNestedTags: 100, jPath: true, sanitizeName: false };
      function Se(t2) {
        if (this.options = Object.assign({}, ve, t2), this.options.stopNodes && Array.isArray(this.options.stopNodes) && (this.options.stopNodes = this.options.stopNodes.map((t3) => "string" == typeof t3 && t3.startsWith("*.") ? ".." + t3.substring(2) : t3)), this.stopNodeExpressions = [], this.options.stopNodes && Array.isArray(this.options.stopNodes)) for (let t3 = 0; t3 < this.options.stopNodes.length; t3++) {
          const e3 = this.options.stopNodes[t3];
          "string" == typeof e3 ? this.stopNodeExpressions.push(new nt(e3)) : e3 instanceof nt && this.stopNodeExpressions.push(e3);
        }
        var e2;
        true === this.options.ignoreAttributes || this.options.attributesGroupName ? this.isAttribute = function() {
          return false;
        } : (this.ignoreAttributesFn = "function" == typeof (e2 = this.options.ignoreAttributes) ? e2 : Array.isArray(e2) ? (t3) => {
          for (const i2 of e2) {
            if ("string" == typeof i2 && t3 === i2) return true;
            if (i2 instanceof RegExp && i2.test(t3)) return true;
          }
        } : () => false, this.attrPrefixLen = this.options.attributeNamePrefix.length, this.isAttribute = Ce), this.processTextOrObjNode = Te, this.options.format ? (this.indentate = _e, this.tagEndChar = ">\n", this.newLine = "\n") : (this.indentate = function() {
          return "";
        }, this.tagEndChar = ">", this.newLine = "");
      }
      function Ae(t2, e2, i2, n2, r2) {
        return i2.sanitizeName ? de(t2, { xmlVersion: r2 }) ? t2 : i2.sanitizeName(t2, { isAttribute: e2, matcher: n2.readOnly() }) : t2;
      }
      function Te(t2, e2, i2, n2, r2) {
        const s2 = this.extractAttributes(t2);
        if (n2.push(e2, s2), this.checkStopNode(n2)) {
          const r3 = this.buildRawContent(t2), s3 = this.buildAttributesForStopNode(t2);
          return n2.pop(), this.buildObjectNode(r3, e2, s3, i2);
        }
        const o2 = this.j2x(t2, i2 + 1, n2, r2);
        return n2.pop(), "?" === e2[0] ? this.buildTextValNode("", e2, o2.attrStr, i2, n2) : void 0 !== t2[this.options.textNodeName] && 1 === Object.keys(t2).length ? this.buildTextValNode(t2[this.options.textNodeName], e2, o2.attrStr, i2, n2) : this.buildObjectNode(o2.val, e2, o2.attrStr, i2);
      }
      function _e(t2) {
        return this.options.indentBy.repeat(t2);
      }
      function Ce(t2) {
        return !(!t2.startsWith(this.options.attributeNamePrefix) || t2 === this.options.textNodeName) && t2.substr(this.attrPrefixLen);
      }
      Se.prototype.build = function(t2) {
        if (this.options.preserveOrder) return fe(t2, this.options);
        {
          Array.isArray(t2) && this.options.arrayNodeName && this.options.arrayNodeName.length > 1 && (t2 = { [this.options.arrayNodeName]: t2 });
          const e2 = new it(), i2 = (function(t3, e3) {
            const i3 = t3["?xml"];
            if (i3 && "object" == typeof i3) {
              if (e3.attributesGroupName && i3[e3.attributesGroupName]) {
                const t5 = i3[e3.attributesGroupName][e3.attributeNamePrefix + "version"];
                if (t5) return t5;
              }
              const t4 = i3[e3.attributeNamePrefix + "version"];
              if (t4) return t4;
            }
            return "1.0";
          })(t2, this.options);
          return this.j2x(t2, 0, e2, i2).val;
        }
      }, Se.prototype.j2x = function(t2, e2, i2, n2) {
        let r2 = "", s2 = "";
        if (this.options.maxNestedTags && i2.getDepth() >= this.options.maxNestedTags) throw new Error("Maximum nested tags exceeded");
        const o2 = this.options.jPath ? i2.toString() : i2, a2 = this.checkStopNode(i2);
        for (let l2 in t2) {
          if (!Object.prototype.hasOwnProperty.call(t2, l2)) continue;
          const p2 = l2 === this.options.textNodeName || l2 === this.options.cdataPropName || l2 === this.options.commentPropName || this.options.attributesGroupName && l2 === this.options.attributesGroupName || this.isAttribute(l2) || "?" === l2[0] ? l2 : Ae(l2, false, this.options, i2, n2);
          if (void 0 === t2[l2]) this.isAttribute(l2) && (s2 += "");
          else if (null === t2[l2]) this.isAttribute(l2) || p2 === this.options.cdataPropName || p2 === this.options.commentPropName ? s2 += "" : "?" === p2[0] ? s2 += this.indentate(e2) + "<" + p2 + "?" + this.tagEndChar : s2 += this.indentate(e2) + "<" + p2 + "/" + this.tagEndChar;
          else if (t2[l2] instanceof Date) s2 += this.buildTextValNode(t2[l2], p2, "", e2, i2);
          else if ("object" != typeof t2[l2]) {
            const c2 = this.isAttribute(l2);
            if (c2 && !this.ignoreAttributesFn(c2, o2)) {
              const e3 = Ae(c2, true, this.options, i2, n2);
              r2 += this.buildAttrPairStr(e3, "" + t2[l2], a2);
            } else if (!c2) if (l2 === this.options.textNodeName) {
              let e3 = this.options.tagValueProcessor(l2, "" + t2[l2]);
              s2 += this.replaceEntitiesValue(e3);
            } else {
              i2.push(p2);
              const n3 = this.checkStopNode(i2);
              if (i2.pop(), n3) {
                const i3 = "" + t2[l2];
                s2 += "" === i3 ? this.indentate(e2) + "<" + p2 + this.closeTag(p2) + this.tagEndChar : this.indentate(e2) + "<" + p2 + ">" + i3 + "</" + p2 + this.tagEndChar;
              } else s2 += this.buildTextValNode(t2[l2], p2, "", e2, i2);
            }
          } else if (Array.isArray(t2[l2])) {
            const r3 = t2[l2].length;
            let o3 = "", a3 = "";
            for (let c2 = 0; c2 < r3; c2++) {
              const r4 = t2[l2][c2];
              if (void 0 === r4) ;
              else if (null === r4) "?" === p2[0] ? s2 += this.indentate(e2) + "<" + p2 + "?" + this.tagEndChar : s2 += this.indentate(e2) + "<" + p2 + "/" + this.tagEndChar;
              else if ("object" == typeof r4) if (this.options.oneListGroup) {
                i2.push(p2);
                const t3 = this.j2x(r4, e2 + 1, i2, n2);
                i2.pop(), o3 += t3.val, this.options.attributesGroupName && r4.hasOwnProperty(this.options.attributesGroupName) && (a3 += t3.attrStr);
              } else o3 += this.processTextOrObjNode(r4, p2, e2, i2, n2);
              else if (this.options.oneListGroup) {
                let t3 = this.options.tagValueProcessor(p2, r4);
                t3 = this.replaceEntitiesValue(t3), o3 += t3;
              } else {
                i2.push(p2);
                const t3 = this.checkStopNode(i2);
                if (i2.pop(), t3) {
                  const t4 = "" + r4;
                  o3 += "" === t4 ? this.indentate(e2) + "<" + p2 + this.closeTag(p2) + this.tagEndChar : this.indentate(e2) + "<" + p2 + ">" + t4 + "</" + p2 + this.tagEndChar;
                } else o3 += this.buildTextValNode(r4, p2, "", e2, i2);
              }
            }
            this.options.oneListGroup && (o3 = this.buildObjectNode(o3, p2, a3, e2)), s2 += o3;
          } else if (this.options.attributesGroupName && l2 === this.options.attributesGroupName) {
            const e3 = Object.keys(t2[l2]), s3 = e3.length;
            for (let o3 = 0; o3 < s3; o3++) {
              const s4 = Ae(e3[o3], true, this.options, i2, n2);
              r2 += this.buildAttrPairStr(s4, "" + t2[l2][e3[o3]], a2);
            }
          } else s2 += this.processTextOrObjNode(t2[l2], p2, e2, i2, n2);
        }
        return { attrStr: r2, val: s2 };
      }, Se.prototype.buildAttrPairStr = function(t2, e2, i2) {
        return i2 || (e2 = this.options.attributeValueProcessor(t2, "" + e2), e2 = this.replaceEntitiesValue(e2)), this.options.suppressBooleanAttributes && "true" === e2 ? " " + t2 : " " + t2 + '="' + se(e2) + '"';
      }, Se.prototype.extractAttributes = function(t2) {
        if (!t2 || "object" != typeof t2) return null;
        const e2 = {};
        let i2 = false;
        if (this.options.attributesGroupName && t2[this.options.attributesGroupName]) {
          const n2 = t2[this.options.attributesGroupName];
          for (let t3 in n2) Object.prototype.hasOwnProperty.call(n2, t3) && (e2[t3.startsWith(this.options.attributeNamePrefix) ? t3.substring(this.options.attributeNamePrefix.length) : t3] = se(n2[t3]), i2 = true);
        } else for (let n2 in t2) {
          if (!Object.prototype.hasOwnProperty.call(t2, n2)) continue;
          const r2 = this.isAttribute(n2);
          r2 && (e2[r2] = se(t2[n2]), i2 = true);
        }
        return i2 ? e2 : null;
      }, Se.prototype.buildRawContent = function(t2) {
        if ("string" == typeof t2) return t2;
        if ("object" != typeof t2 || null === t2) return String(t2);
        if (void 0 !== t2[this.options.textNodeName]) return t2[this.options.textNodeName];
        let e2 = "";
        for (let i2 in t2) {
          if (!Object.prototype.hasOwnProperty.call(t2, i2)) continue;
          if (this.isAttribute(i2)) continue;
          if (this.options.attributesGroupName && i2 === this.options.attributesGroupName) continue;
          const n2 = t2[i2];
          if (i2 === this.options.textNodeName) e2 += n2;
          else if (Array.isArray(n2)) {
            for (let t3 of n2) if ("string" == typeof t3 || "number" == typeof t3) e2 += `<${i2}>${t3}</${i2}>`;
            else if ("object" == typeof t3 && null !== t3) {
              const n3 = this.buildRawContent(t3), r2 = this.buildAttributesForStopNode(t3);
              e2 += "" === n3 ? `<${i2}${r2}/>` : `<${i2}${r2}>${n3}</${i2}>`;
            }
          } else if ("object" == typeof n2 && null !== n2) {
            const t3 = this.buildRawContent(n2), r2 = this.buildAttributesForStopNode(n2);
            e2 += "" === t3 ? `<${i2}${r2}/>` : `<${i2}${r2}>${t3}</${i2}>`;
          } else e2 += `<${i2}>${n2}</${i2}>`;
        }
        return e2;
      }, Se.prototype.buildAttributesForStopNode = function(t2) {
        if (!t2 || "object" != typeof t2) return "";
        let e2 = "";
        if (this.options.attributesGroupName && t2[this.options.attributesGroupName]) {
          const i2 = t2[this.options.attributesGroupName];
          for (let t3 in i2) {
            if (!Object.prototype.hasOwnProperty.call(i2, t3)) continue;
            const n2 = t3.startsWith(this.options.attributeNamePrefix) ? t3.substring(this.options.attributeNamePrefix.length) : t3, r2 = i2[t3];
            true === r2 && this.options.suppressBooleanAttributes ? e2 += " " + n2 : e2 += " " + n2 + '="' + r2 + '"';
          }
        } else for (let i2 in t2) {
          if (!Object.prototype.hasOwnProperty.call(t2, i2)) continue;
          const n2 = this.isAttribute(i2);
          if (n2) {
            const r2 = t2[i2];
            true === r2 && this.options.suppressBooleanAttributes ? e2 += " " + n2 : e2 += " " + n2 + '="' + r2 + '"';
          }
        }
        return e2;
      }, Se.prototype.buildObjectNode = function(t2, e2, i2, n2) {
        if ("" === t2) return "?" === e2[0] ? this.indentate(n2) + "<" + e2 + i2 + "?" + this.tagEndChar : this.indentate(n2) + "<" + e2 + i2 + this.closeTag(e2) + this.tagEndChar;
        if ("?" === e2[0]) return this.indentate(n2) + "<" + e2 + i2 + "?" + this.tagEndChar;
        {
          let r2 = "</" + e2 + this.tagEndChar, s2 = "";
          return "?" === e2[0] && (s2 = "?", r2 = ""), !i2 && "" !== i2 || -1 !== t2.indexOf("<") ? false !== this.options.commentPropName && e2 === this.options.commentPropName && 0 === s2.length ? this.indentate(n2) + `<!--${t2}-->` + this.newLine : this.indentate(n2) + "<" + e2 + i2 + s2 + this.tagEndChar + t2 + this.indentate(n2) + r2 : this.indentate(n2) + "<" + e2 + i2 + s2 + ">" + t2 + r2;
        }
      }, Se.prototype.closeTag = function(t2) {
        let e2 = "";
        return -1 !== this.options.unpairedTags.indexOf(t2) ? this.options.suppressUnpairedNode || (e2 = "/") : e2 = this.options.suppressEmptyNode ? "/" : `></${t2}`, e2;
      }, Se.prototype.checkStopNode = function(t2) {
        if (!this.stopNodeExpressions || 0 === this.stopNodeExpressions.length) return false;
        for (let e2 = 0; e2 < this.stopNodeExpressions.length; e2++) if (t2.matches(this.stopNodeExpressions[e2])) return true;
        return false;
      }, Se.prototype.buildTextValNode = function(t2, e2, i2, n2, r2) {
        if (false !== this.options.cdataPropName && e2 === this.options.cdataPropName) {
          const e3 = re(t2);
          return this.indentate(n2) + `<![CDATA[${e3}]]>` + this.newLine;
        }
        if (false !== this.options.commentPropName && e2 === this.options.commentPropName) {
          const e3 = ne(t2);
          return this.indentate(n2) + `<!--${e3}-->` + this.newLine;
        }
        if ("?" === e2[0]) return this.indentate(n2) + "<" + e2 + i2 + "?" + this.tagEndChar;
        {
          let r3 = this.options.tagValueProcessor(e2, t2);
          return r3 = this.replaceEntitiesValue(r3), "" === r3 ? this.indentate(n2) + "<" + e2 + i2 + this.closeTag(e2) + this.tagEndChar : this.indentate(n2) + "<" + e2 + i2 + ">" + r3 + "</" + e2 + this.tagEndChar;
        }
      }, Se.prototype.replaceEntitiesValue = function(t2) {
        if (t2 && t2.length > 0 && this.options.processEntities) for (let e2 = 0; e2 < this.options.entities.length; e2++) {
          const i2 = this.options.entities[e2];
          t2 = t2.replace(i2.regex, i2.val);
        }
        return t2;
      };
      const $e = Se, Pe = { validate: l };
      module2.exports = e;
    })();
  }
});

// src/encoding.js
var require_encoding = __commonJS({
  "src/encoding.js"(exports2, module2) {
    "use strict";
    var fs2 = require("node:fs/promises");
    function decode(buffer, encoding = "auto") {
      if (encoding !== "auto") return new TextDecoder(encoding).decode(buffer);
      if (buffer[0] === 255 && buffer[1] === 254) return new TextDecoder("utf-16le").decode(buffer);
      try {
        return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      } catch {
        return new TextDecoder("gb18030").decode(buffer);
      }
    }
    async function readSource(file, encoding) {
      return decode(await fs2.readFile(file), encoding);
    }
    module2.exports = { decode, readSource };
  }
});

// src/vhdl-indexer.js
var require_vhdl_indexer = __commonJS({
  "src/vhdl-indexer.js"(exports2, module2) {
    "use strict";
    var GENERATE_WARNING = "Generate blocks are source hierarchy; loop iterations and branch conditions are not elaborated.";
    var VHDL_KEYWORDS = new Set("abs access after alias all and architecture array assert assume assume_guarantee attribute begin block body buffer bus case component configuration constant context cover default disconnect downto else elsif end entity exit fairness file for force function generate generic group guarded if impure in inertial inout is label library linkage literal loop map mod nand new next nor not null of on open or others out package parameter port postponed procedure process property protected pure range record register reject release rem report restrict restrict_guarantee return rol ror select sequence severity shared signal sla sll sra srl strong subtype then to transport type unaffected units until use variable vmode vprop vunit wait when while with xnor xor".split(" "));
    var VHDL_CORE_RESERVED = new Set("abs access after alias all and architecture array assert attribute begin block body buffer bus case component configuration constant disconnect downto else elsif end entity exit file for function generate generic group guarded if impure in inertial inout is label library linkage literal loop map mod nand new next nor not null of on open or others out package port postponed procedure process pure range record register reject rem report return rol ror select severity shared signal sla sll sra srl subtype then to transport type unaffected units until use variable wait when while with xnor xor".split(" "));
    var DECL_START_WORDS = /* @__PURE__ */ new Set([
      "signal",
      "constant",
      "type",
      "subtype",
      "alias",
      "component",
      "attribute",
      "use",
      "library",
      "function",
      "procedure",
      "impure",
      "pure",
      "shared",
      "variable",
      "file",
      "disconnect",
      "group",
      "for"
    ]);
    var CONCURRENT_CONTROL_WORDS = /* @__PURE__ */ new Set([
      "process",
      "postponed",
      "for",
      "if",
      "case",
      "block",
      "assert",
      "with",
      "null"
    ]);
    var DIRECTION_MAP = {
      in: "input",
      out: "output",
      buffer: "output",
      inout: "inout",
      linkage: "inout"
    };
    var MULTI_CHAR_OPS = [
      "?/=",
      "?<=",
      "?>=",
      "<=",
      "=>",
      ":=",
      "/=",
      ">=",
      "<>",
      "**",
      "??",
      "?=",
      "?<",
      "?>",
      "<<",
      ">>"
    ];
    function symbolKey(tokenOrSymbol) {
      if (!tokenOrSymbol) return "";
      if (tokenOrSymbol.escaped) return `\\${tokenOrSymbol.value ?? tokenOrSymbol.name}\\`;
      const raw = tokenOrSymbol.lower ?? (tokenOrSymbol.value ?? tokenOrSymbol.name ?? "").toLowerCase();
      return raw;
    }
    function isIdentToken(token, allow2008Keywords = true) {
      if (!token || token.kind !== "identifier") return false;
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
        ...token.escaped ? { escaped: true } : {},
        ...extra
      };
    }
    function tokenizeVhdl(text) {
      const tokens = [];
      let i = 0;
      while (i < text.length) {
        const ch = text[i];
        if (/\s/.test(ch)) {
          i++;
          continue;
        }
        if (text.startsWith("--", i)) {
          const end = text.indexOf("\n", i + 2);
          i = end < 0 ? text.length : end;
          continue;
        }
        if (text.startsWith("/*", i)) {
          const end = text.indexOf("*/", i + 2);
          i = end < 0 ? text.length : end + 2;
          continue;
        }
        const start = i;
        if (ch === '"') {
          i++;
          while (i < text.length) {
            if (text[i] === '"') {
              if (text[i + 1] === '"') {
                i += 2;
                continue;
              }
              i++;
              break;
            }
            if (text[i] === "\r" || text[i] === "\n") break;
            i++;
          }
          tokens.push({ value: text.slice(start, i), lower: "", start, end: i, kind: "literal", conditionalContext: "", conditional: false });
          continue;
        }
        if (ch === "\\") {
          i++;
          let inner = "";
          while (i < text.length && text[i] !== "\r" && text[i] !== "\n") {
            if (text[i] === "\\") {
              if (text[i + 1] === "\\") {
                inner += "\\";
                i += 2;
                continue;
              }
              i++;
              break;
            }
            inner += text[i++];
          }
          tokens.push({ value: inner, lower: inner, start, end: i, kind: "identifier", escaped: true, conditionalContext: "", conditional: false });
          continue;
        }
        if (ch === "'") {
          const prev = tokens.at(-1);
          const isAttrPrefix = prev && (prev.value === ")" || prev.value === "]" || prev.kind === "identifier" && (prev.escaped || !VHDL_KEYWORDS.has(prev.lower) || prev.lower === "all" || tokens.at(-2)?.value === "'"));
          if (!isAttrPrefix && i + 2 < text.length && text[i + 2] === "'" && text[i + 1] !== "\r" && text[i + 1] !== "\n") {
            i += 3;
            tokens.push({ value: text.slice(start, i), lower: "", start, end: i, kind: "literal", conditionalContext: "", conditional: false });
            continue;
          }
          i++;
          tokens.push({ value: "'", lower: "'", start, end: i, kind: "punctuation", conditionalContext: "", conditional: false });
          continue;
        }
        if (/[A-Za-z]/.test(ch)) {
          i++;
          while (i < text.length && /[A-Za-z0-9_]/.test(text[i])) i++;
          const word = text.slice(start, i);
          if (text[i] === '"' && /^(?:[boxd]|[us][box])$/i.test(word)) {
            i++;
            while (i < text.length) {
              if (text[i] === '"') {
                if (text[i + 1] === '"') {
                  i += 2;
                  continue;
                }
                i++;
                break;
              }
              if (text[i] === "\r" || text[i] === "\n") break;
              i++;
            }
            tokens.push({ value: text.slice(start, i), lower: "", start, end: i, kind: "literal", conditionalContext: "", conditional: false });
            continue;
          }
          tokens.push({ value: word, lower: word.toLowerCase(), start, end: i, kind: "identifier", conditionalContext: "", conditional: false });
          continue;
        }
        if (/[0-9]/.test(ch)) {
          i++;
          while (i < text.length && /[0-9_]/.test(text[i])) i++;
          const bitBaseMatch = text.slice(i, i + 4).match(/^(?:[us][box]|[boxd])"/i);
          if (bitBaseMatch) {
            i += bitBaseMatch[0].length;
            while (i < text.length) {
              if (text[i] === '"') {
                if (text[i + 1] === '"') {
                  i += 2;
                  continue;
                }
                i++;
                break;
              }
              if (text[i] === "\r" || text[i] === "\n") break;
              i++;
            }
            tokens.push({ value: text.slice(start, i), lower: "", start, end: i, kind: "literal", conditionalContext: "", conditional: false });
            continue;
          }
          if (text[i] === "#") {
            i++;
            while (i < text.length && /[0-9A-Za-z_.]/.test(text[i])) i++;
            if (text[i] === "#") i++;
          } else if (text[i] === "." && /[0-9]/.test(text[i + 1] || "")) {
            i++;
            while (i < text.length && /[0-9_]/.test(text[i])) i++;
          }
          if (/[eE]/.test(text[i] || "") && /[0-9+-]/.test(text[i + 1] || "")) {
            const nextIdx = /[+-]/.test(text[i + 1]) ? i + 2 : i + 1;
            if (/[0-9]/.test(text[nextIdx] || "")) {
              i = nextIdx + 1;
              while (i < text.length && /[0-9_]/.test(text[i])) i++;
            }
          }
          tokens.push({ value: text.slice(start, i), lower: "", start, end: i, kind: "literal", conditionalContext: "", conditional: false });
          continue;
        }
        let matchedOp;
        for (const op of MULTI_CHAR_OPS) {
          if (text.startsWith(op, i)) {
            matchedOp = op;
            break;
          }
        }
        if (matchedOp) {
          i += matchedOp.length;
          tokens.push({ value: matchedOp, lower: matchedOp, start, end: i, kind: "punctuation", conditionalContext: "", conditional: false });
          continue;
        }
        i++;
        tokens.push({ value: ch, lower: ch, start, end: i, kind: "punctuation", conditionalContext: "", conditional: false });
      }
      return { tokens, hasDirectives: false };
    }
    function matchingPairs(tokens) {
      const pairs = /* @__PURE__ */ new Map();
      const stack = [];
      const expected = { ")": "(", "]": "[", "}": "{" };
      for (let i = 0; i < tokens.length; i++) {
        const value = tokens[i].value;
        if (["(", "[", "{"].includes(value)) stack.push(i);
        else if (expected[value] && stack.length && tokens[stack.at(-1)].value === expected[value]) {
          const start = stack.pop();
          pairs.set(start, i);
          pairs.set(i, start);
        }
      }
      return pairs;
    }
    function split(tokens, pairs, start, end, separator = ",") {
      const parts = [];
      let from = start;
      for (let i = start; i < end; i++) {
        if (["(", "[", "{"].includes(tokens[i].value) && pairs.has(i)) {
          i = pairs.get(i);
          continue;
        }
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
        if (["(", "[", "{"].includes(tokens[i].value) && pairs.has(i)) {
          i = pairs.get(i);
          continue;
        }
        if (tokens[i].value === ";") return i;
      }
      return limit;
    }
    function newScope(unit, parent, token, kind, name) {
      const scope = {
        id: unit.scopes.length,
        parent,
        kind,
        name,
        lowerName: name ? name.toLowerCase() : void 0,
        start: token.start,
        end: unit.bodyEnd,
        symbols: [],
        instances: [],
        children: [],
        generated: kind === "generate" || !!parent?.generated,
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
      const existing = scope.symbols.filter((s) => symbolKey(s) === targetKey);
      if (existing.length && !["function", "procedure"].includes(kind)) {
        const old = existing[0];
        if (kind === "port" && old.kind !== "port") {
          old.kind = "port";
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
      for (const [from, to] of split(tokens, pairs, useIdx + 1, semi, ",")) {
        const parts = [];
        let ok = true;
        for (let k = from; k < to; k += 2) {
          const tok = tokens[k];
          if (!tok || tok.kind !== "identifier" && tok.kind !== "literal") {
            ok = false;
            break;
          }
          parts.push(tok);
          if (k + 1 < to && tokens[k + 1]?.value !== ".") {
            ok = false;
            break;
          }
        }
        if (!ok || parts.length < 2) continue;
        const itemTok = parts.at(-1);
        const pkgTok = parts.at(-2);
        const libTok = parts.length >= 3 ? parts[0] : void 0;
        uses.push({
          lib: libTok ? libTok.lower : "work",
          libToken: libTok,
          pkg: pkgTok.value,
          pkgLower: symbolKey(pkgTok),
          pkgToken: pkgTok,
          item: itemTok.value,
          itemLower: itemTok.escaped ? symbolKey(itemTok) : itemTok.lower,
          itemToken: itemTok,
          all: !itemTok.escaped && itemTok.lower === "all",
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
      while (i + 2 < end && tokens[i + 1].value === "." && isIdentToken(tokens[i + 2])) {
        pkgKey = symbolKey(tokens[i]);
        i += 2;
      }
      return { token: tokens[i], pkgKey };
    }
    function parseInterfaceList(unit, scope, openParen, closeParen, defaultKind) {
      const { tokens, pairs } = unit.file;
      assignScopeRange(unit, scope, openParen, closeParen + 1);
      for (const [from, to] of split(tokens, pairs, openParen + 1, closeParen, ";")) {
        if (from >= to) continue;
        let cursor = from;
        const lead = tokens[cursor]?.lower;
        if (!tokens[cursor]?.escaped) {
          if (lead === "type") {
            if (isIdentToken(tokens[cursor + 1])) addSymbol(unit, scope, tokens[cursor + 1], "parameter");
            continue;
          }
          if (["function", "procedure", "impure", "pure", "package"].includes(lead)) {
            continue;
          }
          if (["constant", "signal", "variable", "file"].includes(lead)) cursor++;
        }
        let colonIdx = -1;
        for (let k = cursor; k < to; k++) {
          if (["(", "[", "{"].includes(tokens[k].value) && pairs.has(k)) {
            k = pairs.get(k);
            continue;
          }
          if (tokens[k].value === ":") {
            colonIdx = k;
            break;
          }
        }
        if (colonIdx < 0) continue;
        const idTokens = [];
        for (const [idFrom, idTo] of split(tokens, pairs, cursor, colonIdx, ",")) {
          if (idFrom < idTo && isIdentToken(tokens[idFrom])) idTokens.push(tokens[idFrom]);
        }
        if (!idTokens.length) continue;
        let extras = {};
        if (defaultKind === "port") {
          const modeWord = !tokens[colonIdx + 1]?.escaped ? tokens[colonIdx + 1]?.lower : void 0;
          extras = { direction: DIRECTION_MAP[modeWord] || "input" };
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
        if (!tokens[i].escaped && tokens[i].lower === "end" && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === "record") {
          const semi2 = statementEnd(tokens, pairs, i + 2, limit);
          assignScopeRange(unit, scope, recordIdx, Math.min(semi2 + 1, limit));
          return { fields, nextIndex: Math.min(semi2 + 1, limit) };
        }
        const semi = statementEnd(tokens, pairs, i, limit);
        let colonIdx = -1;
        for (let k = i; k < semi; k++) {
          if (["(", "[", "{"].includes(tokens[k].value) && pairs.has(k)) {
            k = pairs.get(k);
            continue;
          }
          if (tokens[k].value === ":") {
            colonIdx = k;
            break;
          }
        }
        if (colonIdx > i) {
          const typeTok = extractTypeMark(tokens, pairs, colonIdx + 1, semi);
          for (const [fFrom, fTo] of split(tokens, pairs, i, colonIdx, ",")) {
            if (fFrom < fTo && isIdentToken(tokens[fFrom])) {
              const fSym = location(unit.path, tokens[fFrom], "field", { scopeId: scope.id, conditional: false });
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
      const nameTok = isIdentToken(tokens[i]) ? tokens[i++] : void 0;
      if (tokens[i] && !tokens[i].escaped && tokens[i].lower === "is") i++;
      const compSym = nameTok ? addSymbol(unit, scope, nameTok, "component") : void 0;
      const dummyUnit = {
        path: unit.path,
        file: unit.file,
        bodyEnd: unit.bodyEnd,
        scopes: [],
        symbols: [],
        tokenScopes: unit.tokenScopes,
        _symbolTypes: unit._symbolTypes
      };
      const compScope = newScope(dummyUnit, scope, tokens[compIdx], "component", nameTok?.value);
      while (i < limit) {
        const tok = tokens[i];
        if (!tok.escaped && tok.lower === "end" && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === "component") {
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
        if (!tok.escaped && (tok.lower === "generic" || tok.lower === "port") && tokens[i + 1]?.value === "(" && pairs.has(i + 1)) {
          const closeParen = pairs.get(i + 1);
          parseInterfaceList(dummyUnit, compScope, i + 1, closeParen, tok.lower === "generic" ? "parameter" : "port");
          i = closeParen + 1;
          if (tokens[i]?.value === ";") i++;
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
        let kwIdx = i;
        if (isIdentToken(tok) && tokens[i + 1]?.value === ":") {
          unit.tokenScopes.set(i, scope);
          unit.tokenScopes.set(i + 1, scope);
          kwIdx = i + 2;
        }
        const kwTok = tokens[kwIdx];
        if (!kwTok) break;
        const kw = !kwTok.escaped ? kwTok.lower : "";
        if (kw === "for" && isIdentToken(tokens[kwIdx + 1]) && !tokens[kwIdx + 2]?.escaped && tokens[kwIdx + 2]?.lower === "in") {
          let loopKw = kwIdx + 3;
          while (loopKw < limit) {
            if (["(", "[", "{"].includes(tokens[loopKw].value) && pairs.has(loopKw)) {
              loopKw = pairs.get(loopKw) + 1;
              continue;
            }
            if (!tokens[loopKw].escaped && tokens[loopKw].lower === "loop") break;
            if (tokens[loopKw].value === ";") break;
            loopKw++;
          }
          if (loopKw < limit && !tokens[loopKw].escaped && tokens[loopKw].lower === "loop") {
            const loopScope = newScope(unit, scope, tokens[i], "block", kwIdx > i ? tok.value : void 0);
            assignScopeRange(unit, scope, kwIdx + 3, loopKw + 1);
            addSymbol(unit, loopScope, tokens[kwIdx + 1], "signal");
            unit.tokenScopes.set(kwIdx, loopScope);
            unit.tokenScopes.set(kwIdx + 1, loopScope);
            unit.tokenScopes.set(kwIdx + 2, loopScope);
            const endIdx = scanSequentialStatements(
              unit,
              loopScope,
              loopKw + 1,
              limit,
              (idx) => !tokens[idx].escaped && tokens[idx].lower === "end" && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === "loop"
            );
            const semi = statementEnd(tokens, pairs, endIdx, limit);
            loopScope.end = tokens[Math.min(semi, tokens.length - 1)]?.end ?? unit.bodyEnd;
            assignScopeRange(unit, loopScope, endIdx, Math.min(semi + 1, limit));
            i = Math.min(semi + 1, limit);
            continue;
          }
        }
        if (kw === "while" || kw === "loop") {
          let loopKw = kwIdx;
          if (kw === "while") {
            while (loopKw < limit) {
              if (["(", "[", "{"].includes(tokens[loopKw].value) && pairs.has(loopKw)) {
                loopKw = pairs.get(loopKw) + 1;
                continue;
              }
              if (!tokens[loopKw].escaped && tokens[loopKw].lower === "loop") break;
              if (tokens[loopKw].value === ";") break;
              loopKw++;
            }
          }
          if (loopKw < limit && !tokens[loopKw].escaped && tokens[loopKw].lower === "loop") {
            assignScopeRange(unit, scope, i, loopKw + 1);
            const endIdx = scanSequentialStatements(
              unit,
              scope,
              loopKw + 1,
              limit,
              (idx) => !tokens[idx].escaped && tokens[idx].lower === "end" && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === "loop"
            );
            const semi = statementEnd(tokens, pairs, endIdx, limit);
            assignScopeRange(unit, scope, endIdx, Math.min(semi + 1, limit));
            i = Math.min(semi + 1, limit);
            continue;
          }
        }
        if (kw === "if") {
          assignScopeRange(unit, scope, i, kwIdx + 1);
          const endIdx = scanSequentialStatements(
            unit,
            scope,
            kwIdx + 1,
            limit,
            (idx) => !tokens[idx].escaped && tokens[idx].lower === "end" && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === "if"
          );
          const semi = statementEnd(tokens, pairs, endIdx, limit);
          assignScopeRange(unit, scope, endIdx, Math.min(semi + 1, limit));
          i = Math.min(semi + 1, limit);
          continue;
        }
        if (kw === "case") {
          assignScopeRange(unit, scope, i, kwIdx + 1);
          const endIdx = scanSequentialStatements(
            unit,
            scope,
            kwIdx + 1,
            limit,
            (idx) => !tokens[idx].escaped && tokens[idx].lower === "end" && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === "case"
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
      if (!tokens[i].escaped && (tokens[i].lower === "pure" || tokens[i].lower === "impure")) {
        unit.tokenScopes.set(i, scope);
        i++;
      }
      const kind = tokens[i]?.lower === "procedure" ? "procedure" : "function";
      unit.tokenScopes.set(i, scope);
      i++;
      const designator = tokens[i];
      let subSym;
      if (isIdentToken(designator)) {
        subSym = addSymbol(unit, scope, designator, kind);
        unit.tokenScopes.set(i, scope);
        i++;
      } else if (designator?.kind === "literal") {
        unit.tokenScopes.set(i, scope);
        i++;
      }
      while (i < limit && !tokens[i].escaped && ["generic", "parameter"].includes(tokens[i].lower)) {
        unit.tokenScopes.set(i, scope);
        i++;
        if (!tokens[i]?.escaped && tokens[i]?.lower === "map") {
          unit.tokenScopes.set(i, scope);
          i++;
        }
        if (tokens[i]?.value === "(" && pairs.has(i)) {
          const close = pairs.get(i);
          assignScopeRange(unit, scope, i, close + 1);
          i = close + 1;
        }
      }
      const subScope = newScope(unit, scope, tokens[startIdx], kind, isIdentToken(designator) ? designator.value : void 0);
      if (tokens[i]?.value === "(" && pairs.has(i)) {
        const closeParen = pairs.get(i);
        parseInterfaceList(unit, subScope, i, closeParen, "signal");
        i = closeParen + 1;
      }
      let isIdx = -1;
      while (i < limit) {
        if (["(", "[", "{"].includes(tokens[i].value) && pairs.has(i)) {
          assignScopeRange(unit, subScope, i, pairs.get(i) + 1);
          i = pairs.get(i) + 1;
          continue;
        }
        if (tokens[i].value === ";") {
          unit.tokenScopes.set(i, scope);
          subScope.end = tokens[i].end;
          return i + 1;
        }
        if (!tokens[i].escaped && tokens[i].lower === "is") {
          isIdx = i;
          break;
        }
        unit.tokenScopes.set(i, subScope);
        i++;
      }
      if (isIdx < 0) return limit;
      unit.tokenScopes.set(isIdx, subScope);
      if (!tokens[isIdx + 1]?.escaped && tokens[isIdx + 1]?.lower === "new") {
        const semi = statementEnd(tokens, pairs, isIdx + 2, limit);
        assignScopeRange(unit, scope, isIdx, Math.min(semi + 1, limit));
        subScope.end = tokens[Math.min(semi, tokens.length - 1)]?.end ?? unit.bodyEnd;
        return Math.min(semi + 1, limit);
      }
      const afterDecls = parseDeclarativeRegion(
        unit,
        subScope,
        isIdx + 1,
        limit,
        (idx) => !tokens[idx].escaped && (tokens[idx].lower === "begin" || tokens[idx].lower === "end")
      );
      let stmtStart = afterDecls;
      if (stmtStart < limit && !tokens[stmtStart].escaped && tokens[stmtStart].lower === "begin") {
        unit.tokenScopes.set(stmtStart, subScope);
        stmtStart++;
      }
      const endIdx = scanSequentialStatements(unit, subScope, stmtStart, limit, (idx) => {
        if (tokens[idx].escaped || tokens[idx].lower !== "end") return false;
        const next = !tokens[idx + 1]?.escaped ? tokens[idx + 1]?.lower : "";
        if (["if", "case", "loop", "record", "units", "protected", "component", "process", "block", "generate"].includes(next)) return false;
        return true;
      });
      if (endIdx < limit) {
        let k = endIdx + 1;
        if (!tokens[k]?.escaped && (tokens[k]?.lower === "function" || tokens[k]?.lower === "procedure")) k++;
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
    function parseComponentBinding(tokens, pairs, start, end) {
      let i = start + 1;
      const labels = [];
      while (i < end) {
        labels.push(symbolKey(tokens[i++]));
        if (tokens[i]?.value !== ",") break;
        i++;
      }
      if (tokens[i]?.value !== ":" || !isIdentToken(tokens[i + 1]) || tokens[i + 2]?.lower !== "use" || !["entity", "configuration"].includes(tokens[i + 3]?.lower)) return;
      const component = symbolKey(tokens[i + 1]);
      const form = tokens[i + 3].lower;
      i += 4;
      if (!isIdentToken(tokens[i])) return;
      while (tokens[i + 1]?.value === "." && isIdentToken(tokens[i + 2])) i += 2;
      const target = tokens[i++];
      const architecture = tokens[i]?.value === "(" && isIdentToken(tokens[i + 1]) ? symbolKey(tokens[i + 1]) : void 0;
      if (architecture && pairs.has(i)) i = pairs.get(i) + 1;
      const maps = {};
      while (i < end && ["port", "generic"].includes(tokens[i].lower) && tokens[i + 1]?.lower === "map" && tokens[i + 2]?.value === "(" && pairs.has(i + 2)) {
        const close = pairs.get(i + 2);
        const names = /* @__PURE__ */ new Map();
        for (const [from, to] of split(tokens, pairs, i + 3, close)) {
          if (to === from + 3 && tokens[from + 1].value === "=>" && isIdentToken(tokens[from]) && isIdentToken(tokens[from + 2])) {
            names.set(symbolKey(tokens[from + 2]), tokens[from]);
          }
        }
        maps[tokens[i].lower] = names;
        i = close + 1;
      }
      return { labels, component, form, target, architecture, maps };
    }
    function matchingBinding(bindings, component, label) {
      const matches = bindings.filter((b) => b.component === component);
      return matches.find((b) => b.labels.includes(label)) || matches.find((b) => b.labels.includes("all") || b.labels.includes("others"));
    }
    function readConfiguration(tokens, pairs, start, end) {
      const scopes = [], bindings = [];
      let architecture;
      for (let i = start + 5; i < end; i++) {
        if (tokens[i].escaped) continue;
        if (tokens[i].lower === "end" && tokens[i + 1]?.lower === "for") {
          scopes.pop();
          i++;
        } else if (tokens[i].lower === "for") {
          const semi = statementEnd(tokens, pairs, i, end);
          const binding = parseComponentBinding(tokens, pairs, i, semi);
          if (binding && scopes.length && !scopes.includes(null)) {
            bindings.push({ ...binding, scopePath: scopes.slice(1) });
          }
          const block = !binding && isIdentToken(tokens[i + 1]) && ![":", ",", "("].includes(tokens[i + 2]?.value) ? symbolKey(tokens[i + 1]) : null;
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
        const word = !tok.escaped ? tok.lower : "";
        if (word === "for") {
          const semi2 = statementEnd(tokens, pairs, i, limit);
          const binding = parseComponentBinding(tokens, pairs, i, semi2);
          if (binding) scope.bindings.push(binding);
          assignScopeRange(unit, scope, i, Math.min(semi2 + 1, limit));
          i = Math.min(semi2 + 1, limit);
          continue;
        }
        if (word === "use") {
          const { uses, nextIndex } = parseUseStatement(tokens, pairs, i, limit);
          scope._uses.push(...uses);
          unit.file.uses.push(...uses);
          assignScopeRange(unit, scope, i, nextIndex);
          i = nextIndex;
          continue;
        }
        if (word === "library") {
          const semi2 = statementEnd(tokens, pairs, i + 1, limit);
          assignScopeRange(unit, scope, i, Math.min(semi2 + 1, limit));
          i = Math.min(semi2 + 1, limit);
          continue;
        }
        if (word === "component") {
          i = parseComponentDecl(unit, scope, i, limit);
          continue;
        }
        if (word === "function" || word === "procedure" || (word === "pure" || word === "impure") && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === "function") {
          i = parseSubprogram(unit, scope, i, limit);
          continue;
        }
        if (word === "signal" || word === "variable" || word === "constant" || word === "shared" && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === "variable") {
          const declStart = word === "shared" ? i + 2 : i + 1;
          const symKind = word === "constant" ? "constant" : "signal";
          const semi2 = statementEnd(tokens, pairs, declStart, limit);
          let colonIdx = -1;
          for (let k = declStart; k < semi2; k++) {
            if (["(", "[", "{"].includes(tokens[k].value) && pairs.has(k)) {
              k = pairs.get(k);
              continue;
            }
            if (tokens[k].value === ":") {
              colonIdx = k;
              break;
            }
          }
          if (colonIdx > declStart) {
            const typeTok = extractTypeMark(tokens, pairs, colonIdx + 1, semi2);
            for (const [idFrom, idTo] of split(tokens, pairs, declStart, colonIdx, ",")) {
              if (idFrom < idTo && isIdentToken(tokens[idFrom])) {
                const sym = addSymbol(unit, scope, tokens[idFrom], symKind);
                if (typeTok && unit._symbolTypes) unit._symbolTypes.set(sym.start, typeTok);
              }
            }
          }
          assignScopeRange(unit, scope, i, Math.min(semi2 + 1, limit));
          i = Math.min(semi2 + 1, limit);
          continue;
        }
        if (word === "type") {
          const nameTok = tokens[i + 1];
          let typeSym;
          if (isIdentToken(nameTok)) typeSym = addSymbol(unit, scope, nameTok, "type");
          if (tokens[i + 2]?.value === ";") {
            assignScopeRange(unit, scope, i, i + 3);
            i += 3;
            continue;
          }
          if (!tokens[i + 2]?.escaped && tokens[i + 2]?.lower === "is") {
            const defTok = tokens[i + 3];
            if (defTok?.value === "(" && pairs.has(defTok ? i + 3 : -1)) {
              const closeParen = pairs.get(i + 3);
              for (const [eFrom, eTo] of split(tokens, pairs, i + 4, closeParen, ",")) {
                if (eFrom + 1 === eTo && isIdentToken(tokens[eFrom])) {
                  addSymbol(unit, scope, tokens[eFrom], "constant");
                }
              }
              const semi2 = statementEnd(tokens, pairs, closeParen + 1, limit);
              assignScopeRange(unit, scope, i, Math.min(semi2 + 1, limit));
              i = Math.min(semi2 + 1, limit);
              continue;
            }
            if (defTok && !defTok.escaped && defTok.lower === "record") {
              assignScopeRange(unit, scope, i, i + 4);
              const { fields, nextIndex } = parseRecordFields(unit, scope, i + 3, limit);
              if (typeSym && unit._recordFields) unit._recordFields.set(typeSym.start, fields);
              i = nextIndex;
              continue;
            }
            if (defTok && !defTok.escaped && defTok.lower === "protected") {
              let k = i + 4;
              while (k < limit) {
                if (!tokens[k].escaped && tokens[k].lower === "end" && !tokens[k + 1]?.escaped && tokens[k + 1]?.lower === "protected") {
                  const semi2 = statementEnd(tokens, pairs, k + 2, limit);
                  assignScopeRange(unit, scope, i, Math.min(semi2 + 1, limit));
                  k = Math.min(semi2 + 1, limit);
                  break;
                }
                k++;
              }
              i = k;
              continue;
            }
          }
          let cursor = i + 2;
          let ofIdx = -1;
          while (cursor < limit) {
            if (["(", "[", "{"].includes(tokens[cursor].value) && pairs.has(cursor)) {
              cursor = pairs.get(cursor) + 1;
              continue;
            }
            if (!tokens[cursor].escaped && tokens[cursor].lower === "of" && ofIdx < 0) ofIdx = cursor;
            if (!tokens[cursor].escaped && tokens[cursor].lower === "units") {
              while (cursor < limit && !(!tokens[cursor].escaped && tokens[cursor].lower === "end" && !tokens[cursor + 1]?.escaped && tokens[cursor + 1]?.lower === "units")) cursor++;
              const semi2 = statementEnd(tokens, pairs, cursor, limit);
              cursor = Math.min(semi2 + 1, limit);
              break;
            }
            if (tokens[cursor].value === ";") {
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
        if (word === "subtype") {
          const nameTok = tokens[i + 1];
          const semi2 = statementEnd(tokens, pairs, i + 1, limit);
          if (isIdentToken(nameTok)) {
            const sym = addSymbol(unit, scope, nameTok, "subtype");
            if (!tokens[i + 2]?.escaped && tokens[i + 2]?.lower === "is") {
              const baseTok = extractTypeMark(tokens, pairs, i + 3, semi2);
              if (baseTok && unit._symbolTypes) unit._symbolTypes.set(sym.start, baseTok);
            }
          }
          assignScopeRange(unit, scope, i, Math.min(semi2 + 1, limit));
          i = Math.min(semi2 + 1, limit);
          continue;
        }
        if (word === "alias") {
          const nameTok = tokens[i + 1];
          const semi2 = statementEnd(tokens, pairs, i + 1, limit);
          if (isIdentToken(nameTok)) addSymbol(unit, scope, nameTok, "alias");
          assignScopeRange(unit, scope, i, Math.min(semi2 + 1, limit));
          i = Math.min(semi2 + 1, limit);
          continue;
        }
        if (word === "attribute") {
          const nameTok = tokens[i + 1];
          const semi2 = statementEnd(tokens, pairs, i + 1, limit);
          if (isIdentToken(nameTok) && tokens[i + 2]?.value === ":") {
            addSymbol(unit, scope, nameTok, "attribute");
          }
          assignScopeRange(unit, scope, i, Math.min(semi2 + 1, limit));
          i = Math.min(semi2 + 1, limit);
          continue;
        }
        if (word === "file") {
          const semi2 = statementEnd(tokens, pairs, i + 1, limit);
          let colonIdx = -1;
          for (let k = i + 1; k < semi2; k++) {
            if (["(", "[", "{"].includes(tokens[k].value) && pairs.has(k)) {
              k = pairs.get(k);
              continue;
            }
            if (tokens[k].value === ":") {
              colonIdx = k;
              break;
            }
          }
          if (colonIdx > i + 1) {
            for (const [idFrom, idTo] of split(tokens, pairs, i + 1, colonIdx, ",")) {
              if (idFrom < idTo && isIdentToken(tokens[idFrom])) addSymbol(unit, scope, tokens[idFrom], "signal");
            }
          }
          assignScopeRange(unit, scope, i, Math.min(semi2 + 1, limit));
          i = Math.min(semi2 + 1, limit);
          continue;
        }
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
        if (s.symbols.some((sym) => ["parameter", "constant"].includes(sym.kind) && symbolKey(sym) === target)) return true;
      }
      return false;
    }
    function extractFormalToken(tokens, pairs, scope, from, arrowIdx) {
      if (from >= arrowIdx) return void 0;
      const first = tokens[from];
      if (!isIdentToken(first)) return void 0;
      if (!first.escaped && first.lower === "others" && from + 1 === arrowIdx) return void 0;
      if (from + 1 === arrowIdx) return first;
      let fnIdx = from;
      while (tokens[fnIdx + 1]?.value === "." && isIdentToken(tokens[fnIdx + 2])) fnIdx += 2;
      if (tokens[fnIdx + 1]?.value === "(" && pairs.get(fnIdx + 1) === arrowIdx - 1) {
        const innerStart = fnIdx + 2;
        const innerEnd = arrowIdx - 1;
        if (innerStart < innerEnd) {
          let hasSliceOrOp = false;
          for (let k = innerStart; k < innerEnd; k++) {
            if (["(", "[", "{"].includes(tokens[k].value) && pairs.has(k)) {
              k = pairs.get(k);
              continue;
            }
            const t = tokens[k];
            if (!t.escaped && (t.lower === "to" || t.lower === "downto") || t.value === "," || t.value === "'" || ["+", "-", "*", "/", "&"].includes(t.value)) {
              hasSliceOrOp = true;
              break;
            }
          }
          if (!hasSliceOrOp && isIdentToken(tokens[innerStart])) {
            const innerTok = tokens[innerStart];
            const soleOrSliced = innerStart + 1 === innerEnd || tokens[innerStart + 1]?.value === "(" && pairs.get(innerStart + 1) === innerEnd - 1 || tokens[innerStart + 1]?.value === ".";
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
      for (const [from, to] of split(tokens, pairs, openParen + 1, closeParen, ",")) {
        if (from >= to) continue;
        let arrowIdx = -1;
        for (let k = from; k < to; k++) {
          if (["(", "[", "{"].includes(tokens[k].value) && pairs.has(k)) {
            k = pairs.get(k);
            continue;
          }
          if (tokens[k].value === "=>") {
            arrowIdx = k;
            break;
          }
        }
        if (arrowIdx < 0) continue;
        const formalTok = extractFormalToken(tokens, pairs, scope, from, arrowIdx);
        if (!formalTok) continue;
        const hasActual = arrowIdx + 1 < to;
        result.push({
          ...location(unit.path, formalTok, kind),
          vhdl: true,
          ...formalTok !== tokens[from] ? {
            formalCandidates: [tokens[from], formalTok]
          } : {},
          conditional: !!scope.generated,
          conditionalContext: "",
          expressionStart: tokens[arrowIdx].end,
          expressionEnd: hasActual ? tokens[to - 1].end : tokens[arrowIdx].end,
          implicit: false,
          ...hasActual ? { connectionStart: tokens[from].start, connectionEnd: tokens[to - 1].end } : {}
        });
      }
      return result;
    }
    function hasProcedureInScope(scope, token) {
      const target = symbolKey(token);
      for (let s = scope; s; s = s.parent) {
        if (s.symbols.some((sym) => sym.kind === "procedure" && symbolKey(sym) === target)) return true;
      }
      return false;
    }
    function tryParseInstantiation(unit, scope, labelIdx, limit) {
      const { tokens, pairs } = unit.file;
      const labelTok = tokens[labelIdx];
      let i = labelIdx + 2;
      if (i >= limit) return void 0;
      let form = "implicit";
      if (!tokens[i].escaped && (tokens[i].lower === "entity" || tokens[i].lower === "component" || tokens[i].lower === "configuration")) {
        form = tokens[i].lower;
        i++;
      }
      if (!isIdentToken(tokens[i])) return void 0;
      let targetTok = tokens[i];
      i++;
      while (tokens[i]?.value === "." && isIdentToken(tokens[i + 1])) {
        targetTok = tokens[i + 1];
        i += 2;
      }
      let architecture, architectureStart;
      if (form === "entity" && tokens[i]?.value === "(" && pairs.has(i)) {
        architecture = symbolKey(tokens[i + 1]);
        architectureStart = tokens[i + 1].start;
        i = pairs.get(i) + 1;
      }
      if (form === "implicit") {
        const nextTok = tokens[i];
        if (!nextTok) return void 0;
        const isGenericMap = !nextTok.escaped && nextTok.lower === "generic" && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === "map";
        const isPortMap = !nextTok.escaped && nextTok.lower === "port" && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === "map";
        if (!isGenericMap && !isPortMap) {
          if (nextTok.value !== ";" || hasProcedureInScope(scope, targetTok)) return void 0;
        }
      }
      let parameters = [];
      let ports = [];
      let parameterized = false;
      let lastEndTok = targetTok;
      while (i < limit) {
        const kw = !tokens[i].escaped ? tokens[i].lower : "";
        if ((kw === "generic" || kw === "port") && !tokens[i + 1]?.escaped && tokens[i + 1]?.lower === "map" && tokens[i + 2]?.value === "(" && pairs.has(i + 2)) {
          const closeParen = pairs.get(i + 2);
          assignScopeRange(unit, scope, labelIdx, i + 2);
          if (kw === "generic") {
            parameterized = true;
            parameters = parseAssociationList(unit, scope, i + 2, closeParen, "parameter");
          } else {
            ports = parseAssociationList(unit, scope, i + 2, closeParen, "port");
          }
          lastEndTok = tokens[closeParen];
          i = closeParen + 1;
          continue;
        }
        break;
      }
      const semi = tokens[i]?.value === ";" ? i : statementEnd(tokens, pairs, i, limit);
      const endTok = tokens[Math.min(semi, tokens.length - 1)] || lastEndTok;
      assignScopeRange(unit, scope, labelIdx, Math.min(semi + 1, limit));
      const binding = form === "implicit" || form === "component" ? matchingBinding(scope.bindings, symbolKey(targetTok), symbolKey(labelTok)) : void 0;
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
        if (current.name && ["generate", "block"].includes(current.kind)) {
          hierarchyScopes.unshift({ name: current.name, key: current.lowerName, start: current.start, kind: current.kind });
        }
      }
      const inst = {
        hierarchyScopes,
        ...location(unit.path, labelTok, "instance"),
        vhdl: true,
        form,
        type: boundTarget.value,
        typeLower: symbolKey(boundTarget),
        typeEscaped: !!boundTarget.escaped,
        componentKey: symbolKey(targetTok),
        componentName: targetTok.value,
        configurationName: (binding?.form || form) === "configuration" ? boundTarget.value : void 0,
        configuration: (binding?.form || form) === "configuration" ? symbolKey(boundTarget) : void 0,
        architecture: binding?.architecture || architecture,
        architectureStart,
        parentArchitecture: unit.archKey,
        typeStart: targetTok.start,
        typeEnd: targetTok.end,
        conditionalContext: "",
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
      if (first && !first.escaped && (first.lower === "begin" || DECL_START_WORDS.has(first.lower))) {
        i = parseDeclarativeRegion(
          unit,
          genScope,
          i,
          limit,
          (idx) => !tokens[idx].escaped && tokens[idx].lower === "begin" || isBranchOrEnd(idx)
        );
        if (i < limit && !tokens[i].escaped && tokens[i].lower === "begin") {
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
        const hasLabel = isIdentToken(tok) && tokens[i + 1]?.value === ":";
        const labelTok = hasLabel ? tok : void 0;
        let kwIdx = hasLabel ? i + 2 : i;
        if (kwIdx >= limit) {
          unit.tokenScopes.set(i, scope);
          break;
        }
        let postponed = false;
        if (!tokens[kwIdx].escaped && tokens[kwIdx].lower === "postponed") {
          postponed = true;
          kwIdx++;
        }
        const kwTok = tokens[kwIdx];
        const kw = kwTok && !kwTok.escaped ? kwTok.lower : "";
        if (kw === "process") {
          const procScope = newScope(unit, scope, tok, "process", labelTok?.value);
          assignScopeRange(unit, scope, i, kwIdx + 1);
          let cursor = kwIdx + 1;
          if (tokens[cursor]?.value === "(" && pairs.has(cursor)) {
            const closeParen = pairs.get(cursor);
            assignScopeRange(unit, scope, cursor, closeParen + 1);
            cursor = closeParen + 1;
          }
          if (tokens[cursor] && !tokens[cursor].escaped && tokens[cursor].lower === "is") {
            unit.tokenScopes.set(cursor, procScope);
            cursor++;
          }
          cursor = parseDeclarativeRegion(
            unit,
            procScope,
            cursor,
            limit,
            (idx) => !tokens[idx].escaped && (tokens[idx].lower === "begin" || tokens[idx].lower === "end")
          );
          if (cursor < limit && !tokens[cursor].escaped && tokens[cursor].lower === "begin") {
            unit.tokenScopes.set(cursor, procScope);
            cursor++;
          }
          const endIdx = scanSequentialStatements(unit, procScope, cursor, limit, (idx) => {
            if (tokens[idx].escaped || tokens[idx].lower !== "end") return false;
            const n1 = !tokens[idx + 1]?.escaped ? tokens[idx + 1]?.lower : "";
            const n2 = !tokens[idx + 2]?.escaped ? tokens[idx + 2]?.lower : "";
            return n1 === "process" || n1 === "postponed" && n2 === "process";
          });
          const semi2 = statementEnd(tokens, pairs, endIdx, limit);
          procScope.end = tokens[Math.min(semi2, tokens.length - 1)]?.end ?? unit.bodyEnd;
          assignScopeRange(unit, procScope, endIdx, Math.min(semi2 + 1, limit));
          i = Math.min(semi2 + 1, limit);
          continue;
        }
        if (!postponed && kw === "for") {
          let genKw = kwIdx + 1;
          while (genKw < limit) {
            if (["(", "[", "{"].includes(tokens[genKw].value) && pairs.has(genKw)) {
              genKw = pairs.get(genKw) + 1;
              continue;
            }
            if (!tokens[genKw].escaped && tokens[genKw].lower === "generate") break;
            if (tokens[genKw].value === ";") break;
            genKw++;
          }
          if (genKw < limit && !tokens[genKw].escaped && tokens[genKw].lower === "generate") {
            const genScope = newScope(unit, scope, tok, "generate", labelTok?.value);
            assignScopeRange(unit, scope, i, genKw + 1);
            if (isIdentToken(tokens[kwIdx + 1]) && !tokens[kwIdx + 2]?.escaped && tokens[kwIdx + 2]?.lower === "in") {
              addSymbol(unit, genScope, tokens[kwIdx + 1], "parameter");
              unit.tokenScopes.set(kwIdx + 1, genScope);
            }
            const isEndGen = (idx) => !tokens[idx].escaped && tokens[idx].lower === "end" && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === "generate";
            const endIdx = parseGenerateBody(unit, genScope, genKw + 1, limit, isEndGen);
            const semi2 = statementEnd(tokens, pairs, endIdx, limit);
            genScope.end = tokens[Math.min(semi2, tokens.length - 1)]?.end ?? unit.bodyEnd;
            assignScopeRange(unit, genScope, endIdx, Math.min(semi2 + 1, limit));
            i = Math.min(semi2 + 1, limit);
            continue;
          }
        }
        if (!postponed && kw === "if") {
          let genKw = kwIdx + 1;
          while (genKw < limit) {
            if (["(", "[", "{"].includes(tokens[genKw].value) && pairs.has(genKw)) {
              genKw = pairs.get(genKw) + 1;
              continue;
            }
            if (!tokens[genKw].escaped && tokens[genKw].lower === "generate") break;
            if (tokens[genKw].value === ";") break;
            genKw++;
          }
          if (genKw < limit && !tokens[genKw].escaped && tokens[genKw].lower === "generate") {
            const outerGen = newScope(unit, scope, tok, "generate", labelTok?.value);
            assignScopeRange(unit, scope, i, genKw + 1);
            let cursor = genKw + 1;
            const isEndGen = (idx) => !tokens[idx].escaped && tokens[idx].lower === "end" && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === "generate";
            const isBranch = (idx) => !tokens[idx].escaped && (tokens[idx].lower === "elsif" || tokens[idx].lower === "else");
            while (cursor < limit && !isEndGen(cursor)) {
              const branchScope = newScope(unit, outerGen, tokens[cursor] || tok, "generate", void 0);
              cursor = parseGenerateBody(unit, branchScope, cursor, limit, (idx) => isEndGen(idx) || isBranch(idx));
              branchScope.end = tokens[Math.max(0, cursor - 1)]?.end ?? unit.bodyEnd;
              if (cursor < limit && isBranch(cursor)) {
                let nextGen = cursor + 1;
                while (nextGen < limit && !(!tokens[nextGen].escaped && tokens[nextGen].lower === "generate") && !isEndGen(nextGen)) {
                  if (["(", "[", "{"].includes(tokens[nextGen].value) && pairs.has(nextGen)) {
                    nextGen = pairs.get(nextGen) + 1;
                    continue;
                  }
                  nextGen++;
                }
                assignScopeRange(unit, outerGen, cursor, Math.min(nextGen + 1, limit));
                cursor = nextGen < limit && !isEndGen(nextGen) ? nextGen + 1 : nextGen;
              }
            }
            const semi2 = statementEnd(tokens, pairs, cursor, limit);
            outerGen.end = tokens[Math.min(semi2, tokens.length - 1)]?.end ?? unit.bodyEnd;
            assignScopeRange(unit, outerGen, cursor, Math.min(semi2 + 1, limit));
            i = Math.min(semi2 + 1, limit);
            continue;
          }
        }
        if (!postponed && kw === "case") {
          let genKw = kwIdx + 1;
          while (genKw < limit) {
            if (["(", "[", "{"].includes(tokens[genKw].value) && pairs.has(genKw)) {
              genKw = pairs.get(genKw) + 1;
              continue;
            }
            if (!tokens[genKw].escaped && tokens[genKw].lower === "generate") break;
            if (tokens[genKw].value === ";") break;
            genKw++;
          }
          if (genKw < limit && !tokens[genKw].escaped && tokens[genKw].lower === "generate") {
            const outerGen = newScope(unit, scope, tok, "generate", labelTok?.value);
            assignScopeRange(unit, scope, i, genKw + 1);
            let cursor = genKw + 1;
            const isEndGen = (idx) => !tokens[idx].escaped && tokens[idx].lower === "end" && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === "generate";
            const isWhen = (idx) => !tokens[idx].escaped && tokens[idx].lower === "when";
            while (cursor < limit && !isEndGen(cursor)) {
              if (isWhen(cursor)) {
                let arrow = cursor + 1;
                while (arrow < limit && tokens[arrow].value !== "=>" && !isEndGen(arrow)) {
                  if (["(", "[", "{"].includes(tokens[arrow].value) && pairs.has(arrow)) {
                    arrow = pairs.get(arrow) + 1;
                    continue;
                  }
                  arrow++;
                }
                assignScopeRange(unit, outerGen, cursor, Math.min(arrow + 1, limit));
                cursor = Math.min(arrow + 1, limit);
              }
              const branchScope = newScope(unit, outerGen, tokens[cursor] || tok, "generate", void 0);
              cursor = parseGenerateBody(unit, branchScope, cursor, limit, (idx) => isEndGen(idx) || isWhen(idx));
              branchScope.end = tokens[Math.max(0, cursor - 1)]?.end ?? unit.bodyEnd;
            }
            const semi2 = statementEnd(tokens, pairs, cursor, limit);
            outerGen.end = tokens[Math.min(semi2, tokens.length - 1)]?.end ?? unit.bodyEnd;
            assignScopeRange(unit, outerGen, cursor, Math.min(semi2 + 1, limit));
            i = Math.min(semi2 + 1, limit);
            continue;
          }
        }
        if (!postponed && kw === "block") {
          const blkScope = newScope(unit, scope, tok, "block", labelTok?.value);
          assignScopeRange(unit, scope, i, kwIdx + 1);
          let cursor = kwIdx + 1;
          if (tokens[cursor]?.value === "(" && pairs.has(cursor)) {
            const closeParen = pairs.get(cursor);
            assignScopeRange(unit, scope, cursor, closeParen + 1);
            cursor = closeParen + 1;
          }
          if (tokens[cursor] && !tokens[cursor].escaped && tokens[cursor].lower === "is") {
            unit.tokenScopes.set(cursor, blkScope);
            cursor++;
          }
          while (cursor < limit && !tokens[cursor].escaped && (tokens[cursor].lower === "generic" || tokens[cursor].lower === "port")) {
            const gOrP = tokens[cursor].lower;
            if (!tokens[cursor + 1]?.escaped && tokens[cursor + 1]?.lower === "map" && tokens[cursor + 2]?.value === "(" && pairs.has(cursor + 2)) {
              const close = pairs.get(cursor + 2);
              assignScopeRange(unit, blkScope, cursor, close + 1);
              cursor = close + 1;
              if (tokens[cursor]?.value === ";") {
                unit.tokenScopes.set(cursor, blkScope);
                cursor++;
              }
              continue;
            }
            if (tokens[cursor + 1]?.value === "(" && pairs.has(cursor + 1)) {
              const close = pairs.get(cursor + 1);
              parseInterfaceList(unit, blkScope, cursor + 1, close, gOrP === "generic" ? "parameter" : "port");
              cursor = close + 1;
              if (tokens[cursor]?.value === ";") {
                unit.tokenScopes.set(cursor, blkScope);
                cursor++;
              }
              continue;
            }
            break;
          }
          cursor = parseDeclarativeRegion(
            unit,
            blkScope,
            cursor,
            limit,
            (idx) => !tokens[idx].escaped && (tokens[idx].lower === "begin" || tokens[idx].lower === "end")
          );
          if (cursor < limit && !tokens[cursor].escaped && tokens[cursor].lower === "begin") {
            unit.tokenScopes.set(cursor, blkScope);
            cursor++;
          }
          const endIdx = parseConcurrentStatements(
            unit,
            blkScope,
            cursor,
            limit,
            (idx) => !tokens[idx].escaped && tokens[idx].lower === "end" && !tokens[idx + 1]?.escaped && tokens[idx + 1]?.lower === "block"
          );
          const semi2 = statementEnd(tokens, pairs, endIdx, limit);
          blkScope.end = tokens[Math.min(semi2, tokens.length - 1)]?.end ?? unit.bodyEnd;
          assignScopeRange(unit, blkScope, endIdx, Math.min(semi2 + 1, limit));
          i = Math.min(semi2 + 1, limit);
          continue;
        }
        if (hasLabel && !postponed && !CONCURRENT_CONTROL_WORDS.has(kw)) {
          const nextAfterInst = tryParseInstantiation(unit, scope, i, limit);
          if (nextAfterInst !== void 0) {
            i = nextAfterInst;
            continue;
          }
        }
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
      if (tokens[idx]?.escaped || tokens[idx]?.lower !== "end") return false;
      const next = !tokens[idx + 1]?.escaped ? tokens[idx + 1]?.lower : "";
      if (["if", "case", "loop", "record", "units", "protected", "component", "process", "block", "generate", "for"].includes(next)) {
        return false;
      }
      if (next === "postponed" && !tokens[idx + 2]?.escaped && tokens[idx + 2]?.lower === "process") return false;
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
        tokenScopes: /* @__PURE__ */ new Map(),
        excluded: /* @__PURE__ */ new Set(),
        portAliases: [],
        _uses: [],
        _components: [],
        _symbolTypes: /* @__PURE__ */ new Map(),
        _recordFields: /* @__PURE__ */ new Map(),
        _entityRefTokens: /* @__PURE__ */ new Set(),
        _localRefTargets: /* @__PURE__ */ new Map()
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
      if (expectedKeyword === "package" && !tokens[k]?.escaped && tokens[k]?.lower === "body") k++;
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
      const mod = createBaseUnit(file, tokens[entityIdx], nameTok, "module");
      mod._uses.push(...pendingUses);
      const root = newScope(mod, null, tokens[entityIdx], "module", mod.name);
      root._uses.push(...pendingUses);
      let i = entityIdx + 2;
      if (tokens[i] && !tokens[i].escaped && tokens[i].lower === "is") i++;
      assignScopeRange(mod, root, entityIdx, i);
      while (i < limit && !tokens[i].escaped && (tokens[i].lower === "generic" || tokens[i].lower === "port")) {
        const gOrP = tokens[i].lower;
        if (tokens[i + 1]?.value === "(" && pairs.has(i + 1)) {
          mod.tokenScopes.set(i, root);
          const closeParen = pairs.get(i + 1);
          parseInterfaceList(mod, root, i + 1, closeParen, gOrP === "generic" ? "parameter" : "port");
          i = closeParen + 1;
          if (tokens[i]?.value === ";") {
            mod.tokenScopes.set(i, root);
            i++;
          }
          continue;
        }
        break;
      }
      i = parseDeclarativeRegion(
        mod,
        root,
        i,
        limit,
        (idx) => isUnitEnd(tokens, idx) || !tokens[idx].escaped && tokens[idx].lower === "begin"
      );
      if (i < limit && !tokens[i].escaped && tokens[i].lower === "begin") {
        mod.tokenScopes.set(i, root);
        i = parseConcurrentStatements(mod, root, i + 1, limit, (idx) => isUnitEnd(tokens, idx));
      }
      mod.bodyEnd = 0;
      const nextIndex = finalizeUnitEnd(mod, root, i, "entity", nameTok, (endNameTok) => {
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
      const archSym = addSymbol(targetUnit, parentScope, archNameTok, "architecture");
      targetUnit.archSymbol = archSym;
      targetUnit._entityRefTokens.add(entityNameTok.start);
      const archScope = newScope(targetUnit, parentScope, tokens[archIdx], "architecture", archNameTok.value);
      archScope._uses.push(...archUses);
      let i = archIdx + 4;
      if (tokens[i] && !tokens[i].escaped && tokens[i].lower === "is") i++;
      assignScopeRange(targetUnit, archScope, archIdx, i);
      i = parseDeclarativeRegion(
        targetUnit,
        archScope,
        i,
        limit,
        (idx) => isUnitEnd(tokens, idx) || !tokens[idx].escaped && tokens[idx].lower === "begin"
      );
      if (i < limit && !tokens[i].escaped && tokens[i].lower === "begin") {
        targetUnit.tokenScopes.set(i, archScope);
        i = parseConcurrentStatements(targetUnit, archScope, i + 1, limit, (idx) => isUnitEnd(tokens, idx));
      }
      targetUnit.bodyEnd = 0;
      const nextIndex = finalizeUnitEnd(targetUnit, archScope, i, "architecture", archNameTok, (endArchTok) => {
        targetUnit._localRefTargets.set(endArchTok.start, archSym);
      });
      if (targetUnit.scopes.some((s) => s.generated) && !targetUnit.warnings.includes(GENERATE_WARNING)) {
        targetUnit.warnings.push(GENERATE_WARNING);
      }
      return nextIndex;
    }
    function parsePackageUnit(file, pkgIdx, pendingUses, sameFilePackages) {
      const { tokens, pairs } = file;
      const limit = tokens.length;
      const isBody = !tokens[pkgIdx + 1]?.escaped && tokens[pkgIdx + 1]?.lower === "body";
      const nameIdx = isBody ? pkgIdx + 2 : pkgIdx + 1;
      const nameTok = tokens[nameIdx];
      if (!isIdentToken(nameTok)) {
        const semi = statementEnd(tokens, pairs, pkgIdx + 1, limit);
        return { pkg: void 0, nextIndex: Math.min(semi + 1, limit) };
      }
      let isKwIdx = nameIdx + 1;
      if (!isBody && tokens[isKwIdx] && !tokens[isKwIdx].escaped && tokens[isKwIdx].lower === "is" && tokens[isKwIdx + 1] && !tokens[isKwIdx + 1].escaped && tokens[isKwIdx + 1].lower === "new") {
        const semi = statementEnd(tokens, pairs, isKwIdx + 2, limit);
        const pkgAlias = createBaseUnit(file, tokens[pkgIdx], nameTok, "package");
        pkgAlias.isBody = false;
        pkgAlias.bodyEnd = tokens[Math.min(semi, limit - 1)]?.end ?? file.text.length;
        const root2 = newScope(pkgAlias, null, tokens[pkgIdx], "package", pkgAlias.name);
        assignScopeRange(pkgAlias, root2, pkgIdx, Math.min(semi + 1, limit));
        return { pkg: pkgAlias, nextIndex: Math.min(semi + 1, limit) };
      }
      const pkg = createBaseUnit(file, tokens[pkgIdx], nameTok, "package");
      pkg.isBody = isBody;
      pkg._uses.push(...pendingUses);
      const headerPkg = isBody ? sameFilePackages.get(pkg.lowerName) : void 0;
      const root = newScope(pkg, headerPkg ? headerPkg.scopes[0] : null, tokens[pkgIdx], isBody ? "package_body" : "package", pkg.name);
      root._uses.push(...pendingUses);
      let i = nameIdx + 1;
      if (tokens[i] && !tokens[i].escaped && tokens[i].lower === "is") i++;
      assignScopeRange(pkg, root, pkgIdx, i);
      while (i < limit && !tokens[i].escaped && tokens[i].lower === "generic") {
        if (!tokens[i + 1]?.escaped && tokens[i + 1]?.lower === "map" && tokens[i + 2]?.value === "(" && pairs.has(i + 2)) {
          const closeParen = pairs.get(i + 2);
          assignScopeRange(pkg, root, i, closeParen + 1);
          i = closeParen + 1;
          if (tokens[i]?.value === ";") {
            pkg.tokenScopes.set(i, root);
            i++;
          }
          continue;
        }
        if (tokens[i + 1]?.value === "(" && pairs.has(i + 1)) {
          const closeParen = pairs.get(i + 1);
          parseInterfaceList(pkg, root, i + 1, closeParen, "parameter");
          i = closeParen + 1;
          if (tokens[i]?.value === ";") {
            pkg.tokenScopes.set(i, root);
            i++;
          }
          continue;
        }
        break;
      }
      i = parseDeclarativeRegion(pkg, root, i, limit, (idx) => isUnitEnd(tokens, idx));
      pkg.bodyEnd = 0;
      const nextIndex = finalizeUnitEnd(pkg, root, i, "package", nameTok, (endNameTok) => {
        pkg._entityRefTokens.add(endNameTok.start);
      });
      return { pkg, nextIndex };
    }
    function skipConfigurationOrContext(tokens, pairs, startIdx) {
      const limit = tokens.length;
      const kw = tokens[startIdx].lower;
      if (kw === "context") {
        const semi = statementEnd(tokens, pairs, startIdx + 1, limit);
        let hasIs = false;
        for (let k = startIdx + 1; k < semi; k++) {
          if (!tokens[k].escaped && tokens[k].lower === "is") {
            hasIs = true;
            break;
          }
        }
        if (!hasIs) return Math.min(semi + 1, limit);
      }
      let i = startIdx + 1;
      let forDepth = 0;
      while (i < limit) {
        if (!tokens[i].escaped && tokens[i].lower === "for") {
          forDepth++;
          i++;
          continue;
        }
        if (!tokens[i].escaped && tokens[i].lower === "end") {
          const next = !tokens[i + 1]?.escaped ? tokens[i + 1]?.lower : "";
          if (next === "for" && forDepth > 0) {
            forDepth--;
            i = Math.min(statementEnd(tokens, pairs, i, limit) + 1, limit);
            continue;
          }
          if (forDepth === 0 && (next === kw || next !== "for")) {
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
      const sameFilePackages = /* @__PURE__ */ new Map();
      let pendingUses = [];
      let i = 0;
      while (i < tokens.length) {
        const tok = tokens[i];
        const word = !tok.escaped ? tok.lower : "";
        if (word === "library") {
          i = Math.min(statementEnd(tokens, pairs, i + 1, tokens.length) + 1, tokens.length);
          continue;
        }
        if (word === "use") {
          const { uses, nextIndex } = parseUseStatement(tokens, pairs, i, tokens.length);
          pendingUses.push(...uses);
          file.uses.push(...uses);
          i = nextIndex;
          continue;
        }
        if (word === "entity" && isIdentToken(tokens[i + 1])) {
          const { mod, nextIndex } = parseEntity(file, i, pendingUses);
          pendingUses = [];
          file.modules.push(mod);
          i = nextIndex;
          continue;
        }
        if (word === "architecture" && isIdentToken(tokens[i + 1]) && !tokens[i + 2]?.escaped && tokens[i + 2]?.lower === "of" && isIdentToken(tokens[i + 3])) {
          const archUses = pendingUses;
          pendingUses = [];
          const entityKey = symbolKey(tokens[i + 3]);
          const archUnit = createBaseUnit(file, tok, tokens[i + 3], "module");
          archUnit.isStandaloneArch = true;
          archUnit.archName = tokens[i + 1].value;
          archUnit.archKey = symbolKey(tokens[i + 1]);
          archUnit.entityName = tokens[i + 3].value;
          archUnit.entityLowerName = entityKey;
          archUnit._uses.push(...archUses);
          const root = newScope(archUnit, null, tok, "module", archUnit.entityName);
          archUnit.bodyEnd = 0;
          i = parseArchitectureInto(archUnit, root, i, archUses);
          file.architectures.push(archUnit);
          continue;
        }
        if (word === "package") {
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
        if (word === "configuration" && isIdentToken(tokens[i + 1]) && tokens[i + 2]?.lower === "of" && isIdentToken(tokens[i + 3]) && tokens[i + 4]?.lower === "is") {
          const end = skipConfigurationOrContext(tokens, pairs, i);
          file.configurations.push(readConfiguration(tokens, pairs, i, end));
          pendingUses = [];
          i = end;
          continue;
        }
        if (word === "context") {
          pendingUses = [];
          i = skipConfigurationOrContext(tokens, pairs, i);
          continue;
        }
        i++;
      }
      for (const mod of file.modules) {
        mod._ownInstances = [...mod.instances];
        mod._ownSymbols = [...mod.symbols];
        mod._ownWarnings = [...mod.warnings];
      }
      file.units = [...file.modules, ...file.architectures, ...file.packages].sort((a, b) => a.bodyStart - b.bodyStart);
      return file;
    }
    function vhdlConnectionExpression(text, port) {
      if (typeof text !== "string" || !port || port.conditional || port.implicit) return void 0;
      const start = port.expressionStart;
      const end = port.expressionEnd;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > text.length) {
        return void 0;
      }
      const { tokens } = tokenizeVhdl(text.slice(start, end));
      if (!tokens.length) return void 0;
      if (tokens.length === 1 && !tokens[0].escaped && tokens[0].lower === "open") return void 0;
      return {
        ...port,
        start: start + tokens[0].start,
        end: start + tokens.at(-1).end
      };
    }
    module2.exports = {
      tokenizeVhdl,
      parseVhdlFile,
      vhdlConnectionExpression,
      symbolKey,
      matchingBinding
    };
  }
});

// src/verilog-tokens.js
var require_verilog_tokens = __commonJS({
  "src/verilog-tokens.js"(exports2, module2) {
    "use strict";
    function tokenize(text) {
      const tokens = [];
      let i = 0;
      let conditionalDepth = 0;
      const conditionalBranches = [];
      let branchSerial = 0;
      let hasDirectives = false;
      while (i < text.length) {
        const ch = text[i];
        if (/\s/.test(ch)) {
          i++;
          continue;
        }
        if (text.startsWith("//", i)) {
          const end = text.indexOf("\n", i + 2);
          i = end < 0 ? text.length : end;
          continue;
        }
        if (text.startsWith("/*", i)) {
          const end = text.indexOf("*/", i + 2);
          i = end < 0 ? text.length : end + 2;
          continue;
        }
        const start = i;
        if (ch === '"') {
          i++;
          while (i < text.length) {
            if (text[i] === "\\") {
              i += 2;
              continue;
            }
            if (text[i++] === '"') break;
          }
          tokens.push({ value: "", start, end: i, kind: "literal", conditionalContext: conditionalBranches.join("/"), conditional: conditionalDepth > 0 });
          continue;
        }
        if (ch === "`") {
          i++;
          while (/[A-Za-z0-9_$]/.test(text[i] || "") && i < text.length) i++;
          const word = text.slice(start + 1, i);
          const directives = /* @__PURE__ */ new Set(["define", "undef", "ifdef", "ifndef", "elsif", "else", "endif", "include", "timescale", "default_nettype", "resetall", "celldefine", "endcelldefine", "line", "pragma", "begin_keywords", "end_keywords", "unconnected_drive", "nounconnected_drive"]);
          if (directives.has(word)) {
            hasDirectives = true;
            if (word === "ifdef" || word === "ifndef") {
              conditionalDepth++;
              conditionalBranches.push(++branchSerial);
            }
            if ((word === "else" || word === "elsif") && conditionalBranches.length) conditionalBranches[conditionalBranches.length - 1] = ++branchSerial;
            if (word === "endif") {
              conditionalDepth = Math.max(0, conditionalDepth - 1);
              conditionalBranches.pop();
            }
            let end;
            do {
              end = text.indexOf("\n", i);
              if (end < 0) {
                i = text.length;
                break;
              }
              const continued = text.slice(i, end).replace(/\r$/, "").endsWith("\\");
              i = end + 1;
              if (!continued) break;
            } while (i < text.length);
            continue;
          }
          tokens.push({ value: text.slice(start, i), start, end: i, kind: "macro", conditionalContext: conditionalBranches.join("/"), conditional: conditionalDepth > 0 });
          continue;
        }
        let kind = "punctuation";
        let escaped = false;
        let value;
        if (ch === "\\") {
          i++;
          while (i < text.length && !/\s/.test(text[i])) i++;
          value = text.slice(start + 1, i);
          kind = "identifier";
          escaped = true;
        } else if (/[A-Za-z_$]/.test(ch)) {
          i++;
          while (i < text.length && /[A-Za-z0-9_$]/.test(text[i])) i++;
          value = text.slice(start, i);
          kind = "identifier";
        } else if (/[0-9]/.test(ch) || ch === "'" && /[sSbBoOdDhH01xXzZ]/.test(text[i + 1] || "")) {
          i++;
          while (i < text.length && /[A-Za-z0-9_'?.]/.test(text[i])) i++;
          value = text.slice(start, i);
          kind = "literal";
        } else if (text.startsWith("::", i)) {
          i += 2;
          value = "::";
        } else {
          i++;
          value = ch;
        }
        tokens.push({ value, start, end: i, kind, conditionalContext: conditionalBranches.join("/"), conditional: conditionalDepth > 0, ...escaped ? { escaped: true } : {} });
      }
      return { tokens, hasDirectives };
    }
    function matchingPairs(tokens) {
      const pairs = /* @__PURE__ */ new Map();
      const stack = [];
      const expected = { ")": "(", "]": "[", "}": "{" };
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i].kind !== "punctuation") continue;
        const value = tokens[i].value;
        if (["(", "[", "{"].includes(value)) stack.push(i);
        else if (expected[value] && stack.length && tokens[stack.at(-1)].value === expected[value]) {
          const start = stack.pop();
          pairs.set(start, i);
          pairs.set(i, start);
        }
      }
      return pairs;
    }
    function split(tokens, pairs, start, end, separator = ",") {
      const parts = [];
      let from = start;
      for (let i = start; i < end; i++) {
        if (tokens[i].kind !== "punctuation") continue;
        if (["(", "[", "{"].includes(tokens[i].value) && pairs.has(i)) {
          i = pairs.get(i);
          continue;
        }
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
        if (tokens[i].kind !== "punctuation") continue;
        if (["(", "[", "{"].includes(tokens[i].value) && pairs.has(i)) {
          i = pairs.get(i);
          continue;
        }
        if (tokens[i].value === ";") return i;
      }
      return limit;
    }
    module2.exports = { tokenize, matchingPairs, split, statementEnd };
  }
});

// src/instantiation.js
var require_instantiation = __commonJS({
  "src/instantiation.js"(exports2, module2) {
    "use strict";
    var { tokenize, matchingPairs, split, statementEnd } = require_verilog_tokens();
    var { parseVhdlFile } = require_vhdl_indexer();
    var directions = /* @__PURE__ */ new Set(["input", "output", "inout", "ref"]);
    var portTypes = new Set("wire wand wor tri tri0 tri1 triand trior trireg uwire supply0 supply1 reg logic bit byte shortint int longint integer time real realtime shortreal var".split(" "));
    function word(token) {
      return token && !token.escaped ? token.lower ?? token.value : "";
    }
    function named(token) {
      return { name: token.value ?? token.name, ...token.escaped ? { escaped: true } : {} };
    }
    function source(file, from, to) {
      if (from >= to) return "";
      return file.text.slice(file.tokens[from].start, file.tokens[to - 1].end);
    }
    function* topLevel(file, from, to) {
      for (let i = from; i < to; i++) {
        yield i;
        const close = file.pairs.get(i);
        if (close > i && close < to) i = close;
      }
    }
    function skipAttributes(file, from, to) {
      while (from < to && word(file.tokens[from]) === "(" && word(file.tokens[from + 1]) === "*" && file.pairs.get(from) > from) from = file.pairs.get(from) + 1;
      return from;
    }
    function verilogDeclaration(file, from, to) {
      const { tokens } = file;
      from = skipAttributes(file, from, to);
      let nameIndex, equals = to;
      for (const i of topLevel(file, from, to)) {
        if (word(tokens[i]) === "=") {
          equals = i;
          break;
        }
        if (tokens[i].kind === "identifier") nameIndex = i;
      }
      if (nameIndex === void 0) return;
      let packed = nameIndex;
      while (word(tokens[packed - 1]) === "]" && file.pairs.get(packed - 1) >= from) {
        packed = file.pairs.get(packed - 1);
      }
      return {
        ...named(tokens[nameIndex]),
        prefix: source(file, from, nameIndex),
        type: source(file, from, packed),
        packed: source(file, packed, nameIndex),
        unpacked: source(file, nameIndex + 1, equals),
        defaultValue: source(file, Math.min(equals + 1, to), to)
      };
    }
    function readParameters(file, from, to) {
      const parameters = [];
      let kind = "parameter", type = "";
      for (let [start, end] of split(file.tokens, file.pairs, from, to)) {
        start = skipAttributes(file, start, end);
        const first = word(file.tokens[start]);
        const explicit = first === "parameter" || first === "localparam";
        if (explicit) {
          kind = first;
          start++;
        }
        const decl = verilogDeclaration(file, start, end);
        if (!decl) continue;
        if (!explicit && decl.prefix) kind = "parameter";
        if (explicit || decl.prefix) type = decl.prefix;
        if (kind === "parameter") {
          parameters.push({
            ...named(decl),
            typeText: [type, decl.unpacked].filter(Boolean).join(" "),
            defaultValue: decl.defaultValue
          });
        }
      }
      return parameters;
    }
    function readPorts(file, from, to) {
      const ports = [];
      let direction = "", type = "", packed = "";
      for (let [start, end] of split(file.tokens, file.pairs, from, to)) {
        start = skipAttributes(file, start, end);
        const first = word(file.tokens[start]);
        const explicit = directions.has(first);
        if (explicit) {
          direction = first;
          start++;
        }
        if (first === "const" && word(file.tokens[start + 1]) === "ref") {
          direction = "ref";
          start += 2;
        }
        if (first === ".") {
          const alias = file.tokens[start + 1];
          if (start + 1 < end && alias.kind === "identifier") {
            ports.push({ ...named(alias), direction: "", typeText: "", rangeText: "" });
          }
          continue;
        }
        const decl = verilogDeclaration(file, start, end);
        if (!decl) continue;
        const interfacePort = !explicit && decl.prefix && (first === "interface" || word(file.tokens[start + 1]) === ".");
        if (interfacePort) direction = "interface";
        else if (!explicit && decl.prefix && (!direction || direction === "interface")) direction = "inout";
        if (explicit || first === "const" || decl.prefix) {
          type = decl.type;
          packed = decl.packed;
        }
        ports.push({
          ...named(decl),
          direction,
          typeText: type,
          rangeText: [packed, decl.unpacked].filter(Boolean).join(" "),
          ...decl.unpacked ? { unpackedRangeText: decl.unpacked } : {}
        });
      }
      return ports;
    }
    var scopeEnds = new Map(Object.entries({
      begin: "end",
      generate: "endgenerate",
      function: "endfunction",
      task: "endtask",
      class: "endclass",
      specify: "endspecify",
      property: "endproperty",
      sequence: "endsequence",
      clocking: "endclocking",
      covergroup: "endgroup",
      fork: "join",
      case: "endcase",
      casez: "endcase",
      casex: "endcase"
    }));
    function readBody(file, from, to, parameters, ports, headerParameters) {
      const { tokens, pairs } = file;
      const byName = new Map(ports.map((p) => [p.name, p]));
      const ends = [];
      for (let i = from; i < to; i++) {
        const token = word(tokens[i]);
        if (pairs.get(i) > i) {
          i = pairs.get(i);
          continue;
        }
        if (token === ends.at(-1) || ends.at(-1) === "join" && ["join_any", "join_none"].includes(token)) {
          ends.pop();
          continue;
        }
        if (scopeEnds.has(token) && !["assert", "assume", "cover", "restrict"].includes(word(tokens[i - 1]))) {
          ends.push(scopeEnds.get(token));
          continue;
        }
        if (ends.length) continue;
        if (["import", "export", "typedef", "extern"].includes(token)) {
          i = statementEnd(tokens, pairs, i, to);
          continue;
        }
        let previousIndex = i - 1;
        while (word(tokens[previousIndex]) === ")" && word(tokens[pairs.get(previousIndex) + 1]) === "*") {
          previousIndex = pairs.get(previousIndex) - 1;
        }
        const previous = word(tokens[previousIndex]);
        if (previous === ")" || previous === "else" || previous === ":") continue;
        if (token === "parameter" && !headerParameters) {
          const end = statementEnd(tokens, pairs, i, to);
          parameters.push(...readParameters(file, i, end));
          i = end;
        } else if (directions.has(token) || portTypes.has(token)) {
          const end = statementEnd(tokens, pairs, i, to);
          for (const decl of readPorts(file, i, end)) {
            const port = byName.get(decl.name);
            if (!port) continue;
            if (directions.has(token)) {
              port.direction = decl.direction;
            }
            if (decl.typeText) port.typeText = decl.typeText;
            if (decl.rangeText) port.rangeText = decl.rangeText;
            if (decl.unpackedRangeText) port.unpackedRangeText = decl.unpackedRangeText;
          }
          i = end;
        }
      }
    }
    function verilogTemplates(text) {
      const { tokens } = tokenize(text);
      const pairs = matchingPairs(tokens);
      const file = { text, tokens, pairs };
      const templates = [];
      for (let i = 0; i < tokens.length; i++) {
        if (!["module", "macromodule"].includes(word(tokens[i])) || word(tokens[i - 1]) === "extern") continue;
        let cursor = i + 1;
        if (["automatic", "static"].includes(word(tokens[cursor]))) cursor++;
        const name = tokens[cursor++];
        if (name?.kind !== "identifier") continue;
        while (word(tokens[cursor]) === "import") cursor = statementEnd(tokens, pairs, cursor, tokens.length) + 1;
        const headerParameters = word(tokens[cursor]) === "#";
        let parameters = [], ports = [];
        if (headerParameters && pairs.get(cursor + 1) > cursor + 1) {
          const close = pairs.get(cursor + 1);
          parameters = readParameters(file, cursor + 2, close);
          cursor = close + 1;
        }
        if (word(tokens[cursor]) === "(" && pairs.get(cursor) > cursor) {
          const close = pairs.get(cursor);
          ports = readPorts(file, cursor + 1, close);
          cursor = close + 1;
        }
        if (word(tokens[cursor]) !== ";") continue;
        let end = cursor + 1;
        while (end < tokens.length && word(tokens[end]) !== "endmodule") end++;
        readBody(file, cursor + 1, end, parameters, ports, headerParameters);
        if (word(tokens[end + 1]) === ":" && tokens[end + 2]?.kind === "identifier") end += 2;
        templates.push({
          ...named(name),
          start: name.start,
          end: name.end,
          bodyStart: tokens[i].start,
          bodyEnd: tokens[end]?.end ?? text.length,
          vhdl: false,
          parameters,
          ports
        });
        i = end;
      }
      return templates;
    }
    var vhdlModes = /* @__PURE__ */ new Set(["in", "out", "inout", "buffer", "linkage"]);
    function vhdlInterface(file, from, to, generic) {
      const { tokens, pairs } = file;
      const result = [];
      for (let [start, end] of split(tokens, pairs, from, to, ";")) {
        if (["constant", "signal", "variable", "file"].includes(word(tokens[start]))) start++;
        if (generic && word(tokens[start]) === "type" && tokens[start + 1]?.kind === "identifier") {
          result.push({ ...named(tokens[start + 1]), typeText: "type", defaultValue: "" });
          continue;
        }
        const colon = [...topLevel(file, start, end)].find((i) => word(tokens[i]) === ":");
        if (colon === void 0) continue;
        let typeStart = colon + 1, mode = "in";
        if (vhdlModes.has(word(tokens[typeStart]))) mode = word(tokens[typeStart++]);
        let range = end, equals = end;
        for (const i of topLevel(file, typeStart, end)) {
          if (word(tokens[i]) === ":=") {
            equals = i;
            break;
          }
          if (range === end && ["(", "range"].includes(word(tokens[i]))) range = i;
        }
        const fields = generic ? {
          typeText: source(file, typeStart, equals),
          defaultValue: source(file, Math.min(equals + 1, end), end)
        } : {
          direction: mode,
          typeText: source(file, typeStart, Math.min(range, equals)),
          rangeText: source(file, range, equals)
        };
        for (const [a, b] of split(tokens, pairs, start, colon)) {
          if (a + 1 === b && tokens[a].kind === "identifier") result.push({ ...named(tokens[a]), ...fields });
        }
      }
      return result;
    }
    function vhdlTemplates(filePath, text) {
      const file = parseVhdlFile(filePath, text);
      const { tokens, pairs } = file;
      const indices = new Map(tokens.map((token, i) => [token.start, i]));
      const architectures = /* @__PURE__ */ new Map();
      for (const arch of file.architectures) {
        if (!architectures.has(arch.entityLowerName)) architectures.set(arch.entityLowerName, []);
        architectures.get(arch.entityLowerName).push({ start: arch.bodyStart, end: arch.bodyEnd });
      }
      return file.modules.map((mod) => {
        let i = indices.get(mod.start) + 2;
        const parameters = [], ports = [];
        while (["port", "generic"].includes(word(tokens[i])) && pairs.get(i + 1) > i + 1) {
          const close = pairs.get(i + 1);
          const generic = word(tokens[i]) === "generic";
          (generic ? parameters : ports).push(...vhdlInterface(file, i + 2, close, generic));
          i = close + 1;
          if (word(tokens[i]) === ";") i++;
        }
        const bodyRanges = [{ start: mod.bodyStart, end: mod.bodyEnd }, ...architectures.get(mod.lowerName) || []];
        return {
          ...named(tokens[indices.get(mod.start)]),
          start: mod.start,
          end: mod.end,
          bodyStart: Math.min(...bodyRanges.map((r) => r.start)),
          bodyEnd: Math.max(...bodyRanges.map((r) => r.end)),
          bodyRanges,
          vhdl: true,
          parameters,
          ports
        };
      });
    }
    function extractModuleTemplates(filePath, text) {
      if (/\.vhdl?$/i.test(filePath)) return vhdlTemplates(filePath, text);
      return /\.(?:s?vh?)$/i.test(filePath) ? verilogTemplates(text) : [];
    }
    var vhdlReserved = new Set("abs access after alias all and architecture array assert assume assume_guarantee attribute begin block body buffer bus case component configuration constant context cover default disconnect downto else elsif end entity exit fairness file for force function generate generic group guarded if impure in inertial inout is label library linkage literal loop map mod nand new next nor not null of on open or others out package parameter port postponed procedure process property protected pure range record register reject release rem report restrict restrict_guarantee return rol ror select sequence severity shared signal sla sll sra srl strong subtype then to transport type unaffected units until use variable view vmode vprop vunit wait when while with xnor xor".split(" "));
    var verilogReserved = new Set("accept_on alias always always_comb always_ff always_latch and assert assign assume automatic before begin bind bins binsof bit break buf bufif0 bufif1 byte case casex casez cell chandle checker class clocking cmos config const constraint context continue cover covergroup coverpoint cross deassign default defparam design disable dist do edge else end endcase endchecker endclass endclocking endconfig endfunction endgenerate endgroup endinterface endmodule endpackage endprimitive endprogram endproperty endspecify endsequence endtable endtask enum event eventually expect export extends extern final first_match for force foreach forever fork forkjoin function generate genvar global highz0 highz1 if iff ifnone ignore_bins illegal_bins implements implies import incdir include initial inout input inside int integer interconnect interface intersect join join_any join_none large let liblist library local localparam logic longint macromodule matches medium modport module nand negedge nettype new nexttime nmos nor noshowcancelled not notif0 notif1 null or output package packed parameter pmos posedge primitive priority program property protected pull0 pull1 pulldown pullup pulsestyle_ondetect pulsestyle_onevent pure rand randc randcase randsequence rcmos real realtime ref reg reject_on release repeat restrict return rnmos rpmos rtran rtranif0 rtranif1 s_always s_eventually s_nexttime s_until s_until_with scalared sequence shortint shortreal showcancelled signed small soft solve specify specparam static string strong strong0 strong1 struct super supply0 supply1 sync_accept_on sync_reject_on table tagged task this throughout time timeprecision timeunit tran tranif0 tranif1 tri tri0 tri1 triand trior trireg type typedef union unique unique0 unsigned until until_with untyped use uwire var vectored virtual void wait wait_order wand weak weak0 weak1 while wildcard wire with within wor xnor xor".split(" "));
    function identifier(name, escaped, vhdl) {
      if (vhdl) {
        if (!escaped && /^[a-z](?:_?[a-z0-9])*$/i.test(name) && !vhdlReserved.has(name.toLowerCase())) return name;
        return "\\" + name.replace(/\\/g, "\\\\") + "\\";
      }
      if (!escaped && /^[a-z_][a-z0-9_$]*$/i.test(name) && !verilogReserved.has(name)) return name;
      return "\\" + name;
    }
    function actual(parameter, formal, sameLanguage, sourceVhdl) {
      const value = parameter.defaultValue;
      if (!value) return formal;
      if (sameLanguage) return value;
      if (/^[+-]?\d(?:_?\d)*(?:\.\d(?:_?\d)*)?$/.test(value)) return value;
      const stringType = sourceVhdl ? /(?:^|\.)string(?:\s*\(|$)/i.test(parameter.typeText) : !parameter.typeText || parameter.typeText === "string";
      if (stringType && /^"[^"\\\r\n]*"$/.test(value)) return value;
      return formal;
    }
    function alignmentWidth(rows, field) {
      let width = 0;
      for (const row of rows) {
        const text = row[field] || "";
        if (text.length <= 80 && !/[\r\n]/.test(text)) width = Math.max(width, text.length);
      }
      return width;
    }
    function commentText(text) {
      return (text || "").split(/\r\n?|\n/).map((line) => line.trim()).join(" ");
    }
    function formatInstantiation(template, options = {}) {
      const vhdl = options.targetLanguage === "vhdl";
      const snippet = options.snippet === true;
      const indent = snippet ? "" : options.indent ?? "";
      const unit = options.indentUnit ?? "    ";
      const comments = options.includeComments ?? true;
      const escape = snippet ? (s) => s.replace(/[\\$}]/g, "\\$&") : (s) => s;
      const id = (item) => identifier(item.name, item.escaped, vhdl);
      const moduleName = id(template);
      const instanceName = identifier(options.instanceName ?? "u_" + template.name, false, vhdl);
      const instance = snippet ? "${1:" + escape(instanceName) + "}" : instanceName;
      const parameters = template.parameters.map((p) => ({
        name: id(p),
        value: actual(p, id(p), vhdl === !!template.vhdl, template.vhdl)
      }));
      const ports = template.ports.map((p) => ({
        name: id(p),
        value: id(p),
        direction: commentText(p.direction),
        typeText: commentText(p.typeText),
        rangeText: commentText(p.rangeText)
      }));
      const directionWidth = alignmentWidth(ports, "direction"), typeWidth = alignmentWidth(ports, "typeText");
      const lines = [];
      function appendAssociations(rows, portMap) {
        const formalWidth = alignmentWidth(rows, "name"), actualWidth = alignmentWidth(rows, "value");
        for (const [i, row] of rows.entries()) {
          const comma = i < rows.length - 1 ? "," : "";
          let comment = "";
          if (portMap && comments) {
            const type = row.typeText || "", range = row.rangeText || "";
            const detail = template.vhdl && range.startsWith("(") ? type + range : [range ? type.padEnd(typeWidth) : type, range].filter(Boolean).join(" ");
            const direction = row.direction || "";
            comment = (detail ? direction.padEnd(directionWidth) + " " + detail : direction).trim();
          }
          const formal = row.name.padEnd(formalWidth);
          const association = row.value + comma;
          const text = vhdl ? unit + unit + formal + " => " + (comment ? association.padEnd(actualWidth + 1) : association) : unit + "." + formal + " ( " + row.value.padEnd(actualWidth) + " )" + comma;
          lines.push(escape(text + (comment ? (vhdl || comma ? " " : "  ") + (vhdl ? "-- " : "// ") + comment : "")));
        }
      }
      if (vhdl) {
        const target = template.vhdl ? "entity work." : "component ";
        lines.push(instance + " : " + target + escape(moduleName));
        for (const [keyword, rows] of [["generic", parameters], ["port", ports]]) {
          if (!rows.length) continue;
          lines.push(unit + keyword + " map (");
          appendAssociations(rows, keyword === "port");
          lines.push(unit + ")");
        }
        lines[lines.length - 1] += ";";
      } else {
        let prefix = escape(moduleName) + " ";
        if (parameters.length) {
          lines.push(prefix + "#(");
          appendAssociations(parameters, false);
          prefix = ") ";
        }
        lines.push(prefix + instance + (ports.length ? " (" : " ();"));
        if (ports.length) {
          appendAssociations(ports, true);
          lines.push(");");
        }
      }
      return lines.map((line) => indent + line).join("\n");
    }
    module2.exports = { extractModuleTemplates, formatInstantiation };
  }
});

// src/indexer.js
var require_indexer = __commonJS({
  "src/indexer.js"(exports2, module2) {
    "use strict";
    var path2 = require("node:path");
    var { parseVhdlFile, vhdlConnectionExpression, matchingBinding, symbolKey: vhdlSymbolKey } = require_vhdl_indexer();
    var { tokenize, matchingPairs, split, statementEnd } = require_verilog_tokens();
    var { extractModuleTemplates, formatInstantiation } = require_instantiation();
    function isVhdlPath(filePath) {
      return /\.(?:vhd|vhdl)$/i.test(filePath);
    }
    function fileKey(filePath) {
      const windowsPath = process.platform === "win32" || /^[A-Za-z]:[\\/]/.test(filePath) || /^\\\\/.test(filePath);
      return windowsPath ? path2.win32.resolve(filePath).toLowerCase() : path2.resolve(filePath);
    }
    var DECLARATIONS = new Set("input output inout ref wire tri tri0 tri1 wand wor triand trior trireg uwire supply0 supply1 reg logic bit byte shortint int longint integer time real realtime shortreal parameter localparam genvar".split(" "));
    var DIRECTIONS = /* @__PURE__ */ new Set(["input", "output", "inout", "ref"]);
    var KEYWORDS = new Set("module endmodule interface endinterface program endprogram package endpackage class endclass virtual automatic static signed unsigned const var rand randc struct union enum packed typedef type void function endfunction task endtask begin end generate endgenerate if else for foreach while repeat forever case casex casez endcase default assign always always_comb always_ff always_latch initial final return break continue fork join join_any join_none wait disable force release deassign specify endspecify import export modport clocking endclocking property endproperty sequence endsequence assert assume cover restrict bind alias defparam new local protected extern pure context do unique unique0 priority inside dist matches with let checker endchecker".split(" ").concat([...DECLARATIONS]));
    var TYPE_WORDS = /* @__PURE__ */ new Set([...KEYWORDS, "string", "event", "chandle"]);
    function location(path3, token, kind, extra = {}) {
      return { path: path3, start: token.start, end: token.end, name: token.value, kind, ...extra };
    }
    function key(loc) {
      return `${loc.path}\0${loc.start}\0${loc.end}`;
    }
    function unique(locations) {
      return [...new Map(locations.map((loc) => [key(loc), loc])).values()];
    }
    function addSymbol(mod, scope, token, kind, extras = {}) {
      const symbol = location(mod.path, token, kind, { scopeId: scope.id, conditional: !!token.conditional, ...extras });
      const existing = scope.symbols.filter((s) => s.name === symbol.name);
      const replace = existing.find((s) => s.provisional);
      if (replace && !symbol.provisional) {
        scope.symbols.splice(scope.symbols.indexOf(replace), 1);
        mod.symbols.splice(mod.symbols.indexOf(replace), 1);
      } else if (existing.length && (!symbol.conditional || existing.some((s) => s.start === symbol.start))) {
        const old = existing[0];
        if (kind === "port" && old.kind !== "port") {
          old.kind = "port";
          old.direction = extras.direction;
        }
        return old;
      }
      scope.symbols.push(symbol);
      mod.symbols.push(symbol);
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
          if (token.value === "=") break;
          if (["(", "[", "{"].includes(token.value) && pairs.has(i)) {
            i = pairs.get(i);
            continue;
          }
          if (DIRECTIONS.has(token.value)) {
            kind = "port";
            direction = token.value;
            continue;
          }
          if (["parameter", "localparam"].includes(token.value)) {
            kind = "parameter";
            continue;
          }
          if (token.kind === "macro") sawMacro = true;
          if (token.kind === "identifier" && !TYPE_WORDS.has(token.value)) candidate = token;
        }
        if (candidate && !sawMacro) addSymbol(mod, scope, candidate, kind || "signal", { ...direction ? { direction } : {}, ...provisional ? { provisional: true } : {} });
      }
    }
    function newScope(mod, parent, token, kind, name) {
      const scope = { id: mod.scopes.length, parent, kind, name, start: token.start, end: mod.bodyEnd, symbols: [], instances: [], children: [], generated: kind === "generate" || !!parent?.generated };
      mod.scopes.push(scope);
      if (parent) parent.children.push(scope);
      return scope;
    }
    function parseModule(file, moduleStart, nameIndex, headerEnd, moduleEnd) {
      const { tokens, pairs } = file;
      const nameToken = tokens[nameIndex];
      const mod = {
        ...location(file.path, nameToken, "module"),
        bodyStart: tokens[moduleStart].start,
        bodyEnd: tokens[moduleEnd]?.end ?? file.text.length,
        instances: [],
        symbols: [],
        warnings: [],
        conditional: !!nameToken.conditional,
        file,
        scopes: [],
        tokenScopes: /* @__PURE__ */ new Map(),
        excluded: /* @__PURE__ */ new Set(),
        portAliases: []
      };
      const root = newScope(mod, null, tokens[moduleStart], "module", mod.name);
      let i = nameIndex + 1;
      if (tokens[i]?.value === "#" && tokens[i + 1]?.value === "(" && pairs.has(i + 1)) {
        const end = pairs.get(i + 1);
        declarations(mod, root, i + 2, end, "parameter");
        i = end + 1;
      }
      if (tokens[i]?.value === "(" && pairs.has(i)) {
        const end = pairs.get(i);
        const ansi = tokens.slice(i + 1, end).some((t) => DIRECTIONS.has(t.value));
        declarations(mod, root, i + 1, end, "port", !ansi);
        if (!ansi) mod.portAliases = root.symbols.filter((symbol) => symbol.kind === "port").map((symbol) => ({ ...symbol }));
      }
      for (let n = moduleStart; n <= headerEnd; n++) mod.tokenScopes.set(n, root);
      const stack = [root];
      const closes = { end: "block", endgenerate: "generate", endfunction: "function", endtask: "task", endclass: "class", endproperty: "property", endsequence: "sequence", endclocking: "clocking", endspecify: "specify" };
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
          mod.tokenScopes.set(i, current);
          continue;
        }
        if (["function", "task", "class", "property", "sequence", "clocking", "specify"].includes(token.value)) {
          const end = statementEnd(tokens, pairs, i + 1, moduleEnd);
          let name;
          let paren = -1;
          for (let n = i + 1; n < end; n++) {
            if (tokens[n].value === "(") {
              paren = n;
              break;
            }
            if (tokens[n].kind === "identifier" && !TYPE_WORDS.has(tokens[n].value)) name = tokens[n];
          }
          const nested = newScope(mod, current, token, token.value, name?.value);
          if (name && ["function", "task"].includes(token.value)) addSymbol(mod, current, name, token.value);
          if (paren >= 0 && pairs.has(paren)) declarations(mod, nested, paren + 1, pairs.get(paren), "port");
          stack.push(nested);
          for (let n = i; n <= end; n++) {
            mod.tokenScopes.set(n, nested);
            mod.excluded.add(n);
          }
          i = end;
          continue;
        }
        if (token.value === "begin" || token.value === "generate") {
          const label = tokens[i + 1]?.value === ":" ? tokens[i + 2]?.value : void 0;
          current = newScope(mod, current, token, token.value === "begin" ? "block" : "generate", label);
          stack.push(current);
          if (label) {
            mod.excluded.add(i + 1);
            mod.excluded.add(i + 2);
          }
        }
        mod.tokenScopes.set(i, current);
      }
      const unsupported = (scope) => {
        for (let current = scope; current; current = current.parent) {
          if (["class", "property", "sequence", "clocking", "specify"].includes(current.kind)) return true;
        }
        return false;
      };
      for (i = headerEnd + 1; i < moduleEnd; i++) {
        if (mod.excluded.has(i)) continue;
        const scope = mod.tokenScopes.get(i) || root;
        if (unsupported(scope)) continue;
        if (tokens[i].value === "typedef") {
          i = statementEnd(tokens, pairs, i + 1, moduleEnd);
          continue;
        }
        if (DECLARATIONS.has(tokens[i].value)) {
          const end = statementEnd(tokens, pairs, i + 1, moduleEnd);
          declarations(mod, scope, i, end, "signal");
          i = end;
          continue;
        }
        if (tokens[i].kind !== "identifier" || KEYWORDS.has(tokens[i].value) || [".", "::"].includes(tokens[i - 1]?.value)) continue;
        if (["function", "task"].some((kind) => {
          for (let s = scope; s; s = s.parent) if (s.kind === kind) return true;
          return false;
        })) continue;
        const parsed = parseInstances(mod, scope, i, moduleEnd);
        if (parsed) i = parsed - 1;
      }
      if (tokens.slice(moduleStart, moduleEnd).some((t) => t.conditional)) mod.warnings.push("Preprocessor branches are indexed as possible source; conditions are not evaluated.");
      if (tokens.slice(moduleStart, moduleEnd).some((t) => t.kind === "macro")) mod.warnings.push("Macro expansion is unavailable in the structural index.");
      if (mod.scopes.some((s) => s.generated)) mod.warnings.push("Generate blocks are source hierarchy; loop iterations and branch conditions are not elaborated.");
      return mod;
    }
    function namedConnections(mod, start, end, kind) {
      const { tokens, pairs } = mod.file;
      const result = [];
      for (const [from, to] of split(tokens, pairs, start, end)) {
        if (tokens[from]?.value !== "." || tokens[from + 1]?.kind !== "identifier") continue;
        const name = tokens[from + 1];
        const complete = tokens[from + 2]?.value === "(" && pairs.get(from + 2) === to - 1;
        result.push({
          ...location(mod.path, name, kind),
          conditional: !!name.conditional,
          conditionalContext: name.conditionalContext,
          expressionStart: tokens[from + 2]?.end ?? name.end,
          expressionEnd: tokens[to - 1]?.start ?? name.end,
          implicit: tokens[from + 2]?.value !== "(",
          ...complete ? { connectionStart: tokens[from].start, connectionEnd: tokens[to - 1].end } : {}
        });
      }
      return result;
    }
    function connectionExpression(text, port) {
      if (port?.vhdl) return vhdlConnectionExpression(text, port);
      if (typeof text !== "string" || !port || port.conditional) return void 0;
      if (port.implicit) {
        if (!Number.isInteger(port.start) || !Number.isInteger(port.end) || port.start < 0 || port.end <= port.start || port.end > text.length) return void 0;
        let cursor = port.end;
        while (cursor < text.length) {
          if (/\s/.test(text[cursor])) {
            cursor++;
            continue;
          }
          if (text.startsWith("//", cursor)) {
            const end2 = text.indexOf("\n", cursor + 2);
            if (end2 < 0) return void 0;
            cursor = end2 + 1;
            continue;
          }
          if (text.startsWith("/*", cursor)) {
            const end2 = text.indexOf("*/", cursor + 2);
            if (end2 < 0) return void 0;
            cursor = end2 + 2;
            continue;
          }
          return [",", ")"].includes(text[cursor]) ? { ...port } : void 0;
        }
        return void 0;
      }
      const start = port.expressionStart, end = port.expressionEnd;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > text.length) return void 0;
      if (text[start - 1] !== "(" || text[end] !== ")") return void 0;
      const { tokens, hasDirectives } = tokenize(text.slice(start, end));
      if (!tokens.length || hasDirectives || tokens.some((token) => token.kind === "macro" || token.conditional)) return void 0;
      return { ...port, start: start + tokens[0].start, end: start + tokens.at(-1).end };
    }
    function parseInstances(mod, scope, start, limit) {
      const { tokens, pairs } = mod.file;
      const type = tokens[start];
      let i = start + 1;
      let parameters = [];
      if (tokens[i]?.value === "#") {
        if (tokens[i + 1]?.value !== "(" || !pairs.has(i + 1)) return void 0;
        const end = pairs.get(i + 1);
        parameters = namedConnections(mod, i + 2, end, "parameter");
        i = end + 1;
      }
      let enclosingBlock = scope;
      while (enclosingBlock && enclosingBlock.kind !== "block") enclosingBlock = enclosingBlock.parent;
      const instances = [];
      do {
        const name = tokens[i];
        if (!name || name.kind !== "identifier" || KEYWORDS.has(name.value)) return void 0;
        i++;
        while (tokens[i]?.value === "[" && pairs.has(i)) i = pairs.get(i) + 1;
        if (tokens[i]?.value !== "(" || !pairs.has(i)) return void 0;
        const end = pairs.get(i);
        if (end >= limit) return void 0;
        instances.push({
          ...location(mod.path, name, "instance"),
          type: type.value,
          typeStart: type.start,
          typeEnd: type.end,
          conditionalContext: type.conditionalContext,
          parameterized: tokens[start + 1]?.value === "#",
          enclosingBlockStart: enclosingBlock?.start,
          scopeId: scope.id,
          conditional: !!type.conditional || scope.generated,
          ports: namedConnections(mod, i + 1, end, "port"),
          parameters,
          bodyStart: type.start,
          bodyEnd: tokens[end].end
        });
        i = end + 1;
        if (tokens[i]?.value !== ",") break;
        i++;
      } while (i < limit);
      if (tokens[i]?.value !== ";") return void 0;
      mod.instances.push(...instances);
      scope.instances.push(...instances);
      return i + 1;
    }
    function parseFile(path3, text) {
      const { tokens, hasDirectives } = tokenize(text);
      const file = { path: path3, text, tokens, hasDirectives, pairs: matchingPairs(tokens), modules: [] };
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i].value !== "module" || tokens[i].escaped) continue;
        let name = i + 1;
        if (["automatic", "static"].includes(tokens[name]?.value)) name++;
        if (tokens[name]?.kind !== "identifier") continue;
        const headerEnd = statementEnd(tokens, file.pairs, name + 1, tokens.length);
        let end = headerEnd + 1;
        while (end < tokens.length && (tokens[end].value !== "endmodule" || tokens[end].escaped)) end++;
        file.modules.push(parseModule(file, i, name, headerEnd, end));
        i = end;
      }
      return file;
    }
    function symbolsIn(scope, name) {
      for (let current = scope; current; current = current.parent) {
        const matches = current.symbols.filter((s) => s.name === name);
        if (matches.length) return matches;
      }
      return [];
    }
    function instanceIn(scope, name) {
      for (let current = scope; current; current = current.parent) {
        const matches = current.instances.filter((s) => s.name === name);
        if (matches.length) return matches;
      }
      return [];
    }
    function tokenAt(tokens, offset) {
      let low = 0;
      let high = tokens.length - 1;
      while (low <= high) {
        const mid = low + high >> 1;
        const token = tokens[mid];
        if (offset < token.start) high = mid - 1;
        else if (offset >= token.end) low = mid + 1;
        else return mid;
      }
      if (high >= 0 && tokens[high].end === offset && tokens[high].kind === "identifier") return high;
      return -1;
    }
    function sourceItemEnd(tokens, pairs, start, limit) {
      const word = tokens[start]?.value;
      if (word === "if" || word === "for") {
        if (tokens[start + 1]?.value !== "(" || !pairs.has(start + 1)) return limit;
        let end = sourceItemEnd(tokens, pairs, pairs.get(start + 1) + 1, limit);
        if (word === "if" && tokens[end]?.value === "else") end = sourceItemEnd(tokens, pairs, end + 1, limit);
        return end;
      }
      if (word === "begin" || ["case", "casex", "casez"].includes(word)) {
        const opening = word === "begin" ? /* @__PURE__ */ new Set(["begin"]) : /* @__PURE__ */ new Set(["case", "casex", "casez"]);
        const closing = word === "begin" ? "end" : "endcase";
        let depth = 1;
        for (let i = start + 1; i < limit; i++) {
          if (opening.has(tokens[i].value)) depth++;
          if (tokens[i].value === closing) depth--;
          if (depth === 0) {
            return tokens[i + 1]?.value === ":" ? Math.min(i + 3, limit) : i + 1;
          }
        }
        return limit;
      }
      return Math.min(statementEnd(tokens, pairs, start, limit) + 1, limit);
    }
    function conditionalSourceRanges(mod) {
      if (mod.vhdl) return mod.scopes.filter((s) => s.kind === "generate").map((s) => [s.start, s.end]);
      const { tokens, pairs } = mod.file;
      const ranges = [];
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i].start < mod.bodyStart || tokens[i].end > mod.bodyEnd) continue;
        if (!["if", "for", "case", "casex", "casez"].includes(tokens[i].value)) continue;
        const end = sourceItemEnd(tokens, pairs, i, tokens.length);
        ranges.push([tokens[i].start, tokens[Math.max(i, end - 1)]?.end ?? mod.bodyEnd]);
      }
      return ranges;
    }
    function localConditionalRanges(mod) {
      if (mod.vhdl) return mod.scopes.filter((s) => s.kind === "generate").map((s) => [s.start, s.end]);
      const { tokens, pairs } = mod.file;
      const procedural = [];
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i].start < mod.bodyStart || tokens[i].end > mod.bodyEnd) continue;
        if (!["always", "always_comb", "always_ff", "always_latch", "initial", "final"].includes(tokens[i].value)) continue;
        let start = i + 1;
        while (["@", "#"].includes(tokens[start]?.value)) {
          start++;
          if (tokens[start]?.value === "(" && pairs.has(start)) start = pairs.get(start) + 1;
          else start++;
        }
        while (tokens[start]?.value === "forever" || ["repeat", "while", "foreach"].includes(tokens[start]?.value)) {
          if (tokens[start].value === "forever") start++;
          else if (tokens[start + 1]?.value === "(" && pairs.has(start + 1)) start = pairs.get(start + 1) + 1;
          else break;
        }
        const end = sourceItemEnd(tokens, pairs, start, tokens.length);
        procedural.push([tokens[i].start, tokens[Math.max(i, end - 1)]?.end ?? mod.bodyEnd]);
      }
      return conditionalSourceRanges(mod).filter(([start]) => {
        for (let scope = mod.tokenScopes.get(tokenAt(tokens, start)); scope; scope = scope.parent) {
          if (scope.kind === "function" || scope.kind === "task") return false;
        }
        return !procedural.some(([from, to]) => start >= from && start < to);
      });
    }
    function vhdlSymbolsIn(scope, token) {
      const target = vhdlSymbolKey(token);
      for (let current = scope; current; current = current.parent) {
        const matches = current.symbols.filter((s) => vhdlSymbolKey(s) === target);
        if (matches.length) return matches;
      }
      return [];
    }
    function vhdlInstanceIn(scope, token) {
      const target = vhdlSymbolKey(token);
      for (let current = scope; current; current = current.parent) {
        const matches = current.instances.filter((s) => vhdlSymbolKey(s) === target);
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
    var HdlIndex = class {
      constructor() {
        this._files = /* @__PURE__ */ new Map();
        this._modules = [];
        this._byName = /* @__PURE__ */ new Map();
        this._byLowerName = /* @__PURE__ */ new Map();
        this._packagesByLower = /* @__PURE__ */ new Map();
      }
      _publicModule({
        file,
        scopes,
        tokenScopes,
        excluded,
        portAliases,
        lowerName,
        entityLowerName,
        entityName,
        archName,
        archSymbol,
        archKey,
        isStandaloneArch,
        isBody,
        _conditionalRanges,
        _instanceTokens,
        _uses,
        _components,
        _symbolTypes,
        _recordFields,
        _entityRefTokens,
        _localRefTargets,
        _ownInstances,
        _ownSymbols,
        _ownWarnings,
        _linkedArchs,
        _linkedEntity,
        _linkedHeader,
        _combinedBodyEnd,
        ...mod
      }) {
        return { ...mod, bodyEnd: _combinedBodyEnd ?? mod.bodyEnd };
      }
      update(filePath, text) {
        const parsed = parseAnyFile(filePath, text);
        this._files.set(fileKey(filePath), parsed);
        this._rebuild();
        return parsed.modules.map((mod) => this._publicModule(mod));
      }
      updateBatch(entries) {
        for (const [filePath, text] of entries) this._files.set(fileKey(filePath), parseAnyFile(filePath, text));
        this._rebuild();
      }
      remove(filePath) {
        this._files.delete(fileKey(filePath));
        this._rebuild();
      }
      clear() {
        this._files.clear();
        this._rebuild();
      }
      _rebuild() {
        this._packagesByLower = /* @__PURE__ */ new Map();
        const vhdlEntitiesByKey = /* @__PURE__ */ new Map();
        const configurations = /* @__PURE__ */ new Map();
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
            arch._linkedEntity = void 0;
            arch.scopes[0].parent = null;
          }
          for (const pkg of file.packages) {
            if (!pkg.isBody) {
              if (!this._packagesByLower.has(pkg.lowerName)) this._packagesByLower.set(pkg.lowerName, []);
              this._packagesByLower.get(pkg.lowerName).push(pkg);
            }
          }
        }
        for (const file of this._files.values()) {
          if (!file.vhdl) continue;
          for (const pkg of file.packages) {
            if (!pkg.isBody) continue;
            const sameFileHdr = file.packages.find((p) => !p.isBody && p.lowerName === pkg.lowerName);
            const hdr = sameFileHdr || (this._packagesByLower.get(pkg.lowerName) || [])[0];
            pkg._linkedHeader = hdr;
            pkg.scopes[0].parent = hdr ? hdr.scopes[0] : null;
          }
        }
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
            const owner = owners.find((candidate) => candidate.file === file) || (owners.length === 1 ? owners[0] : void 0);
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
              owner = unit.kind === "module" && !unit.isStandaloneArch ? unit : void 0;
              if (owner) owner._combinedBodyEnd = owner.bodyEnd;
            }
          }
        }
        this._modules = [...[...this._files.values()].flatMap((file) => file.modules), ...orphanArchs];
        this._byName = /* @__PURE__ */ new Map();
        this._byLowerName = /* @__PURE__ */ new Map();
        for (const mod of this._modules) {
          if (!this._byName.has(mod.name)) this._byName.set(mod.name, []);
          this._byName.get(mod.name).push(mod);
          const lower = mod.name.toLowerCase();
          if (!this._byLowerName.has(lower)) this._byLowerName.set(lower, []);
          this._byLowerName.get(lower).push(mod);
        }
        for (const file of this._files.values()) {
          if (!file.vhdl) continue;
          for (const unit of file.units) {
            const configs = unit.isStandaloneArch ? [...configurations.values()].filter((cfg) => cfg.architecture === unit.archKey && vhdlSymbolKey(cfg.entity) === unit.entityLowerName && cfg.bindings.length) : [];
            unit._instanceTokens = /* @__PURE__ */ new Map();
            for (const inst of unit._ownInstances || unit.instances) {
              for (const start of [inst.start, inst.typeStart, inst.architectureStart]) {
                if (start !== void 0) unit._instanceTokens.set(start, { inst });
              }
              for (const conn of [...inst.ports, ...inst.parameters]) {
                if (conn.formalCandidates) {
                  const [outer, inner] = conn.formalCandidates;
                  const members = this._matchingModules(inst.type, true).flatMap((m) => m.scopes[0].symbols);
                  const componentMembers = this._vhdlFindComponents(unit, unit.scopes[inst.scopeId], inst.componentName, inst.typeEscaped).flatMap((component) => component.symbols);
                  const outerIsFormal = [...members, ...componentMembers].some((s) => s.kind === conn.kind && vhdlSymbolKey(s) === vhdlSymbolKey(outer));
                  Object.assign(conn, location(unit.path, outerIsFormal ? outer : inner, conn.kind));
                }
                unit._instanceTokens.set(conn.start, { inst, conn });
              }
              inst.variants = [];
              if (!["component", "implicit"].includes(inst.form)) continue;
              for (const cfg of configs) {
                const scoped = cfg.bindings.filter((b) => b.scopePath.length === inst.hierarchyScopes.length && b.scopePath.every((name, i) => name === inst.hierarchyScopes[i].key));
                const binding = matchingBinding(scoped, inst.componentKey, vhdlSymbolKey(inst));
                if (!binding) continue;
                const childCfg = binding.form === "configuration" ? configurations.get(vhdlSymbolKey(binding.target)) : void 0;
                const rename = (ports, names) => ports.map((p) => ({ ...p, boundName: names?.get(vhdlSymbolKey(p))?.value }));
                inst.variants.push({
                  type: childCfg?.entity.value ?? binding.target.value,
                  architecture: childCfg?.architecture || binding.architecture,
                  configuration: childCfg?.name,
                  parentConfiguration: cfg.name,
                  ports: rename(inst.ports, binding.maps.port),
                  parameters: rename(inst.parameters, binding.maps.generic)
                });
              }
            }
          }
        }
      }
      modules({ declarationsOnly = false } = {}) {
        const modules = declarationsOnly ? this._modules.filter((mod) => !mod.isStandaloneArch) : this._modules;
        return modules.map((mod) => this._publicModule(mod));
      }
      // Slang omits unresolved mixed-language instances. Supplement only the
      // immediate source block it reported, excluding any unconfirmed inner branch.
      instancesInVerilogBlock(filePath, moduleStart, blockStart) {
        const mod = this._files.get(fileKey(filePath))?.modules.find((m) => m.start === moduleStart);
        if (!mod || mod.vhdl) return [];
        mod._conditionalRanges ??= conditionalSourceRanges(mod);
        const scopeToken = mod.file.tokens.find((token) => token.start === (blockStart ?? mod.bodyStart));
        if (!scopeToken) return [];
        return mod.instances.filter((inst) => inst.enclosingBlockStart === blockStart && inst.conditionalContext === scopeToken.conditionalContext && !mod._conditionalRanges.some(([start, end]) => start > (blockStart ?? -1) && start <= inst.bodyStart && inst.bodyEnd <= end));
      }
      documentUnits(filePath) {
        const file = this._files.get(fileKey(filePath));
        if (!file) return [];
        if (!file.vhdl) return file.modules;
        return file.units.map((unit) => unit.isStandaloneArch ? {
          ...unit.archSymbol,
          bodyStart: unit.bodyStart,
          bodyEnd: unit.bodyEnd,
          detail: "architecture of " + unit.entityName
        } : unit);
      }
      _matchingModules(name, fromVhdl = false) {
        if (!name) return [];
        if (fromVhdl) return this._byLowerName.get(name.toLowerCase()) || [];
        const exact = this._byName.get(name) || [];
        const vhdlMatches = (this._byLowerName.get(name.toLowerCase()) || []).filter((mod) => mod.vhdl && mod.name !== name);
        return vhdlMatches.length ? [...exact, ...vhdlMatches] : exact;
      }
      hierarchyTarget(filePath, offset, endOffset = offset) {
        const file = this._files.get(fileKey(filePath));
        if (!file) return void 0;
        const units = file.vhdl ? [...file.modules, ...file.architectures] : file.modules;
        if (!units.length) return void 0;
        const from = Math.min(offset, endOffset);
        const to = Math.max(offset, endOffset);
        const unit = units.find((item) => unitContains(item, from, from)) || units.find((item) => unitOverlaps(item, from, to)) || (units.length === 1 && !file.packages?.length ? units[0] : void 0);
        if (!unit) return void 0;
        const owner = unit._linkedEntity || unit;
        const localInstances = file.vhdl ? unit._ownInstances || unit.instances : unit.instances;
        const inst = from === to ? localInstances.find((item) => from >= item.bodyStart && from <= item.bodyEnd) : localInstances.find((item) => Math.min(item.start, item.typeStart) < to && Math.max(item.end, item.typeEnd) > from) || localInstances.find((item) => item.bodyStart < to && item.bodyEnd > from);
        if (inst) {
          return {
            kind: "instance",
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
            typeEnd: inst.typeEnd
          };
        }
        return {
          kind: "module",
          moduleName: owner.name,
          path: owner.path,
          start: owner.start,
          end: owner.end,
          bodyStart: owner.bodyStart,
          ...unit.archKey ? { architecture: unit.archKey } : {}
        };
      }
      _moduleLocations(name, fromVhdl = false) {
        return this._matchingModules(name, fromVhdl).map((mod) => location(mod.path, { start: mod.start, end: mod.end, value: mod.name }, "module"));
      }
      _connectionDefinitions(instance, connection, parentUnit = void 0, scope = void 0) {
        const fromVhdl = !!(parentUnit?.vhdl || instance.vhdl);
        const targets = this._matchingModules(instance.type, fromVhdl);
        if (targets.length) {
          return targets.flatMap((mod) => {
            const ci = !!(fromVhdl || mod.vhdl);
            return mod.scopes[0].symbols.filter((symbol) => symbol.kind === connection.kind && (ci ? symbol.name.toLowerCase() === (connection.boundName || connection.name).toLowerCase() : symbol.name === connection.name));
          });
        }
        if (fromVhdl && parentUnit) {
          const comps = this._vhdlFindComponents(parentUnit, scope || parentUnit.scopes[0], instance.type, !!instance.typeEscaped);
          return comps.flatMap((comp) => comp.symbols.filter((symbol) => symbol.kind === connection.kind && symbol.name.toLowerCase() === (connection.boundName || connection.name).toLowerCase()));
        }
        return [];
      }
      // A presentation span for an already-confirmed target, never a source of
      // semantic references. Keep the original word ranges intact for navigation.
      instancePreview(filePath, start, end) {
        const file = this._files.get(fileKey(filePath));
        if (!file) return void 0;
        const units = file.vhdl ? [...file.modules, ...file.architectures] : file.modules;
        const matches = units.flatMap((u) => file.vhdl ? u._ownInstances || u.instances : u.instances).filter((instance2) => instance2.start === start && instance2.end === end);
        if (matches.length !== 1) return void 0;
        const instance = matches[0];
        const spanStart = Math.min(instance.typeStart, instance.start);
        const spanEnd = Math.max(instance.typeEnd, instance.end);
        if (!/[\r\n]/.test(file.text.slice(spanStart, spanEnd))) return void 0;
        return { path: file.path, start: spanStart, end: spanEnd };
      }
      candidateSummaries(filePath, start, end) {
        const file = this._files.get(fileKey(filePath));
        if (!file || !Number.isInteger(start) || !Number.isInteger(end) || end <= start) return [];
        const vhdlSpacedOps = /* @__PURE__ */ new Set(["=>", "<=", ":=", "/=", ">=", "<>", "??"]);
        const compact = (from, to) => {
          const tokens = file.tokens.filter((token) => token.start >= from && token.end <= to);
          let result2 = "", previous;
          for (const token of tokens) {
            if (previous && token.start > previous.end && (previous.escaped || file.vhdl && (vhdlSpacedOps.has(previous.value) || vhdlSpacedOps.has(token.value)) || previous.kind !== "punctuation" && token.kind !== "punctuation" || previous.kind === "punctuation" && token.kind === "punctuation" && !/[()[\]{},.]/.test(previous.value + token.value))) result2 += " ";
            result2 += file.text.slice(token.start, token.end).replace(/\r?\n/g, " ");
            previous = token;
          }
          return result2;
        };
        const result = [];
        const units = file.vhdl ? [...file.modules, ...file.architectures] : file.modules;
        for (const unit of units) {
          const ownerName = (unit._linkedEntity || unit).name;
          const localInstances = file.vhdl ? unit._ownInstances || unit.instances : unit.instances;
          for (const instance of localInstances) {
            const type = compact(instance.typeStart, instance.typeEnd);
            const name = compact(instance.start, instance.end);
            const add = (label, target, kind) => result.push({
              label,
              path: file.path,
              start: target.start,
              end: target.end,
              kind,
              parentModule: ownerName,
              instance: instance.name
            });
            if (start === instance.start && end === instance.end || start === instance.typeStart && (end === instance.typeEnd || end === instance.end) || instance.vhdl && start === instance.start && end === instance.typeEnd) {
              add(instance.vhdl ? `${type}${instance.parameterized ? " generic map ()" : ""} ${name}` : `${type}${instance.parameterized ? " #()" : ""} ${name} (`, instance, "instance");
              continue;
            }
            for (const connection of [...instance.parameters, ...instance.ports]) {
              const exact = start === connection.start && end === connection.end;
              const expression = start >= connection.expressionStart && end <= connection.expressionEnd;
              const whole = start === connection.connectionStart && end === connection.connectionEnd;
              if (!exact && !expression && !whole) continue;
              const part = connection.implicit ? "." + compact(connection.start, connection.end) : compact(connection.connectionStart, connection.connectionEnd);
              if (!part) continue;
              const label = connection.kind === "parameter" ? connection.vhdl ? `${type} generic map (${part}) ${name}` : `${type} #(${part}) ${name}` : `${type} ${name} (${part})`;
              add(label, connection, connection.kind);
            }
          }
        }
        if (!result.length) {
          for (const unit of units) {
            const ownerName = (unit._linkedEntity || unit).name;
            const localSymbols = file.vhdl ? unit._ownSymbols || unit.symbols : unit.symbols;
            for (const symbol of localSymbols) {
              if (symbol.start === start && symbol.end === end && ["port", "parameter", "constant", "signal"].includes(symbol.kind)) {
                result.push({
                  label: `${ownerName} \xB7 ${symbol.direction || symbol.kind} ${compact(start, end)}`,
                  path: file.path,
                  start,
                  end,
                  kind: symbol.kind,
                  parentModule: ownerName
                });
              }
            }
          }
        }
        return result;
      }
      connectionPreview(filePath, start, end) {
        const file = this._files.get(fileKey(filePath));
        if (!file || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > file.text.length) return void 0;
        let result;
        const units = file.vhdl ? [...file.modules, ...file.architectures] : file.modules;
        for (const unit of units) {
          const localInstances = file.vhdl ? unit._ownInstances || unit.instances : unit.instances;
          for (const instance of localInstances) for (const port of instance.ports) {
            if (port.implicit || !Number.isInteger(port.connectionStart) || !Number.isInteger(port.connectionEnd)) continue;
            const expression = start >= port.expressionStart && end <= port.expressionEnd;
            const formal = start === port.start && end === port.end;
            if (!expression && !formal || /[\r\n]/.test(file.text.slice(port.connectionStart, port.connectionEnd))) continue;
            if (result) return void 0;
            result = { path: file.path, start: port.connectionStart, end: port.connectionEnd };
          }
        }
        return result;
      }
      localSignal(filePath, offset) {
        const file = this._files.get(fileKey(filePath));
        if (!file) return void 0;
        let tokenIndex = tokenAt(file.tokens, offset);
        if (tokenIndex > 0 && file.tokens[tokenIndex].start === offset && file.tokens[tokenIndex].kind === "punctuation" && file.tokens[tokenIndex - 1].end === offset && file.tokens[tokenIndex - 1].kind === "identifier") tokenIndex--;
        if (tokenIndex < 0 || file.tokens[tokenIndex].kind !== "identifier") return void 0;
        if (file.vhdl) return this._vhdlLocalSignal(file, tokenIndex);
        const token = file.tokens[tokenIndex];
        const mod = file.modules.find((item) => token.start >= item.bodyStart && token.end <= item.bodyEnd);
        if (!mod) return void 0;
        const explicitPorts = new Set(mod.instances.flatMap((instance) => instance.ports.filter((port) => !port.implicit).map((port) => port.start)));
        if (explicitPorts.has(token.start)) return void 0;
        const localTargets = (start) => unique(this.definitions(file.path, start).filter((target) => ["port", "signal"].includes(target.kind) && fileKey(target.path) === fileKey(file.path) && target.start >= mod.bodyStart && target.end <= mod.bodyEnd));
        const targets = localTargets(token.start);
        if (targets.length !== 1) return void 0;
        const declaration = targets[0], declarationKey = key(declaration);
        const conditions = localConditionalRanges(mod);
        const uncertain = (candidate, index) => candidate.conditional || mod.tokenScopes.get(index)?.generated || conditions.some(([start, end]) => candidate.start >= start && candidate.end <= end);
        const hasMacro = file.tokens.some((candidate) => candidate.start >= mod.bodyStart && candidate.end <= mod.bodyEnd && candidate.kind === "macro");
        const references = [];
        for (let index = 0; index < file.tokens.length; index++) {
          const candidate = file.tokens[index];
          if (candidate.kind !== "identifier" || candidate.value !== declaration.name || candidate.start < mod.bodyStart || candidate.end > mod.bodyEnd || candidate.start === declaration.start || explicitPorts.has(candidate.start) || uncertain(candidate, index)) continue;
          const resolved = localTargets(candidate.start);
          if (resolved.length === 1 && key(resolved[0]) === declarationKey) references.push(location(file.path, candidate, "reference"));
        }
        return {
          declaration,
          module: { name: mod.name, path: mod.path, start: mod.start, end: mod.end, bodyStart: mod.bodyStart, bodyEnd: mod.bodyEnd },
          references: unique(references),
          certain: !mod.conditional && !declaration.conditional && !hasMacro && !uncertain(token, tokenIndex)
        };
      }
      _vhdlLocalSignal(file, tokenIndex) {
        const token = file.tokens[tokenIndex];
        if (file.tokens[tokenIndex - 1]?.value === "'" || file.tokens[tokenIndex - 1]?.value === ".") return void 0;
        const units = [...file.modules, ...file.architectures];
        const unit = units.find((item) => unitContains(item, token.start, token.end));
        if (!unit || unit.tokenScopes.get(tokenIndex)?.kind === "component") return void 0;
        const owner = unit._linkedEntity || unit;
        const memberUnits = owner._linkedArchs?.length ? [owner, ...owner._linkedArchs] : [owner];
        const explicitByFile = /* @__PURE__ */ new Map();
        for (const u of memberUnits) {
          const fKey = fileKey(u.path);
          if (!explicitByFile.has(fKey)) explicitByFile.set(fKey, /* @__PURE__ */ new Set());
          const set = explicitByFile.get(fKey);
          for (const inst of u._ownInstances || u.instances) {
            for (const conn of [...inst.ports, ...inst.parameters]) {
              if (!conn.implicit) set.add(conn.start);
            }
          }
        }
        if (explicitByFile.get(fileKey(file.path))?.has(token.start)) return void 0;
        const localTargets = (candFilePath, start) => unique(this.definitions(candFilePath, start).filter((target) => ["port", "signal"].includes(target.kind) && memberUnits.some((u) => fileKey(u.path) === fileKey(target.path) && unitContains(u, target.start, target.end))));
        const targets = localTargets(file.path, token.start);
        if (targets.length !== 1) return void 0;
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
            if (candidate.kind !== "identifier" || vhdlSymbolKey(candidate) !== declSymKey) continue;
            if (!unitContains(u, candidate.start, candidate.end)) continue;
            if (uFile.tokens[index - 1]?.value === "'" || uFile.tokens[index - 1]?.value === ".") continue;
            if (uKey === fileKey(declaration.path) && candidate.start === declaration.start) continue;
            if (explicitSet?.has(candidate.start)) continue;
            const resolved = localTargets(uFile.path, candidate.start);
            if (resolved.length === 1 && key(resolved[0]) === declarationKey) {
              references.push(location(uFile.path, candidate, "reference"));
            }
          }
        }
        const rangeUnit = memberUnits.find((u) => fileKey(u.path) === fileKey(declaration.path) && unitContains(u, declaration.start, declaration.end));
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
        if (!file) return void 0;
        let tokenIndex = tokenAt(file.tokens, offset);
        if (tokenIndex > 0 && file.tokens[tokenIndex].start === offset && file.tokens[tokenIndex].kind === "punctuation" && file.tokens[tokenIndex - 1].end === offset && file.tokens[tokenIndex - 1].kind === "identifier") tokenIndex--;
        if (tokenIndex < 0 || file.tokens[tokenIndex].kind !== "identifier") return void 0;
        const token = file.tokens[tokenIndex];
        const mod = file.modules.find((item) => unitContains(item, token.start, token.end));
        if (!mod) return void 0;
        let declaration;
        if (token.start === mod.start) declaration = location(mod.path, token, "module", { conditional: mod.conditional });
        else {
          const ports = mod.scopes[0].symbols.filter((symbol) => symbol.kind === "port" && symbol.direction && !symbol.provisional);
          declaration = ports.find((symbol) => symbol.start === token.start);
          if (!declaration) {
            const alias = mod.portAliases.find((symbol) => symbol.start === token.start);
            const matches = alias ? ports.filter((symbol) => symbol.name === alias.name) : [];
            if (matches.length === 1) declaration = matches[0];
          }
        }
        if (!declaration) return void 0;
        const module3 = { name: mod.name, path: mod.path, start: mod.start, end: mod.end, bodyStart: mod.bodyStart, bodyEnd: mod.bodyEnd };
        const connections = [];
        if (this._matchingModules(mod.name, !!mod.vhdl).length !== 1 || mod.conditional || declaration.conditional) return { declaration, module: module3, connections };
        for (const parent of this._modules) {
          if (parent.conditional) continue;
          let conditionalRanges = [];
          if (!parent.vhdl) {
            const parentTokens = parent.file.tokens.filter((item) => item.start >= parent.bodyStart && item.end <= parent.bodyEnd);
            if (parentTokens.some((item) => item.kind === "macro")) continue;
            conditionalRanges = conditionalSourceRanges(parent);
          }
          const ci = !!(parent.vhdl || mod.vhdl);
          const instances = parent.instances.flatMap((inst) => [inst, ...(inst.variants || []).map((v) => ({ ...inst, ...v }))]);
          for (const instance of instances) {
            const sourceGenerate = instance.vhdl && options.includeVhdlGenerate;
            if ((ci ? instance.type.toLowerCase() !== mod.name.toLowerCase() : instance.type !== mod.name) || instance.conditional && !sourceGenerate) continue;
            if (!parent.vhdl && conditionalRanges.some(([start, end]) => instance.start >= start && instance.bodyEnd <= end)) continue;
            const instPath = instance.path || parent.path;
            const instFile = this._files.get(fileKey(instPath)) || parent.file;
            const extras = { parentModule: parent.name, instance: instance.name, type: instance.type };
            if (declaration.kind === "module") {
              connections.push(location(instPath, { start: instance.start, end: instance.end, value: instance.name }, "instance", extras));
            } else {
              const ports = instance.ports.filter((port) => (ci ? (port.boundName || port.name).toLowerCase() === declaration.name.toLowerCase() : port.name === declaration.name) && (!port.conditional || sourceGenerate));
              if (options.target === "expression") {
                if (instance.vhdl || ports.length === 1) {
                  for (const port of ports) {
                    const expression = connectionExpression(instFile.text, { ...port, ...extras, conditional: port.conditional && !sourceGenerate });
                    if (expression) connections.push(expression);
                  }
                }
              } else if (options.target === "port") {
                if (instance.vhdl || ports.length === 1) connections.push(...ports.map((port) => ({ ...port, ...extras })));
              } else connections.push(...ports.map((port) => ({ ...port, ...extras })));
            }
          }
        }
        return { declaration, module: module3, connections: unique(connections) };
      }
      definitions(filePath, offset) {
        const file = this._files.get(fileKey(filePath));
        if (!file) return [];
        const tokenIndex = tokenAt(file.tokens, offset);
        if (tokenIndex < 0 || file.tokens[tokenIndex].kind !== "identifier") return [];
        if (file.vhdl) return this._vhdlDefinitions(file, tokenIndex);
        const token = file.tokens[tokenIndex];
        const mod = file.modules.find((item) => token.start >= item.bodyStart && token.end <= item.bodyEnd);
        if (!mod) return [];
        if (token.start === mod.start) return this._moduleLocations(mod.name).filter((loc) => fileKey(loc.path) === fileKey(filePath) && loc.start === token.start);
        const scope = mod.tokenScopes.get(tokenIndex) || mod.scopes[0];
        for (const instance of mod.instances) {
          if (token.start === instance.typeStart || token.start === instance.start) return this._moduleLocations(instance.type);
          const connection = [...instance.ports, ...instance.parameters].find((p) => p.start === token.start);
          if (connection) {
            const targets = this._connectionDefinitions(instance, connection, mod, scope);
            if (connection.implicit && connection.kind === "port") targets.push(...symbolsIn(scope, connection.name));
            return unique(targets);
          }
        }
        if (file.tokens[tokenIndex - 1]?.value === "::" || file.tokens[tokenIndex + 1]?.value === "::") return [];
        const chain = [token.value];
        let cursor = tokenIndex;
        while (file.tokens[cursor - 1]?.value === ".") {
          let previous = cursor - 2;
          while (file.tokens[previous]?.value === "]" && file.pairs.has(previous)) previous = file.pairs.get(previous) - 1;
          if (file.tokens[previous]?.kind !== "identifier") return [];
          chain.unshift(file.tokens[previous].value);
          cursor = previous;
        }
        if (chain.length > 1) return unique(this._hierarchical(mod, scope, chain));
        const symbols = symbolsIn(scope, token.value);
        if (symbols.length) return unique(symbols);
        const instances = instanceIn(scope, token.value);
        return unique(instances.flatMap((instance) => this._moduleLocations(instance.type)));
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
          const local = (s._components || []).filter((c) => c.lowerName === targetKey);
          if (local.length) return local;
        }
        const uses = this._vhdlUsesFor(unit, scope);
        const results = [];
        for (const u of uses) {
          if (!u.all && u.itemLower !== targetKey) continue;
          for (const pkg of this._packagesByLower.get(u.pkgLower) || []) {
            results.push(...(pkg._components || []).filter((c) => c.lowerName === targetKey));
          }
        }
        return results;
      }
      _vhdlPackageLocations(pkgLower) {
        return (this._packagesByLower.get(pkgLower) || []).map((pkg) => location(pkg.path, { start: pkg.start, end: pkg.end, value: pkg.name, ...pkg.escaped ? { escaped: true } : {} }, "package"));
      }
      _vhdlResolveUnqualified(unit, scope, token, kinds = void 0) {
        const targetKey = vhdlSymbolKey(token);
        const matchesKind = (sym) => !kinds || kinds.includes(sym.kind);
        const local = vhdlSymbolsIn(scope, token).filter(matchesKind);
        if (local.length) return local;
        const uses = this._vhdlUsesFor(unit, scope);
        const explicit = [];
        for (const u of uses) {
          if (u.all || u.itemLower !== targetKey) continue;
          for (const pkg of this._packagesByLower.get(u.pkgLower) || []) {
            explicit.push(...pkg.scopes[0].symbols.filter((sym) => vhdlSymbolKey(sym) === targetKey && matchesKind(sym)));
          }
        }
        if (explicit.length) return explicit;
        const wildcard = [];
        for (const u of uses) {
          if (!u.all) continue;
          for (const pkg of this._packagesByLower.get(u.pkgLower) || []) {
            wildcard.push(...pkg.scopes[0].symbols.filter((sym) => vhdlSymbolKey(sym) === targetKey && matchesKind(sym)));
          }
        }
        return wildcard;
      }
      _vhdlRecordFields(symbol) {
        const seen = /* @__PURE__ */ new Set();
        while (symbol && !seen.has(symbol)) {
          seen.add(symbol);
          const owner = this._files.get(fileKey(symbol.path))?.units?.find((u) => unitContains(u, symbol.start, symbol.end));
          const fields = owner?._recordFields.get(symbol.start);
          if (fields) return fields;
          const mark = owner?._symbolTypes.get(symbol.start);
          if (!mark) return;
          const types = mark.pkgKey ? (this._packagesByLower.get(mark.pkgKey) || []).flatMap((pkg) => pkg.scopes[0].symbols.filter((s) => ["type", "subtype"].includes(s.kind) && vhdlSymbolKey(s) === vhdlSymbolKey(mark.token))) : this._vhdlResolveUnqualified(owner, owner.scopes[symbol.scopeId], mark.token, ["type", "subtype"]);
          const matches = unique(types);
          symbol = matches.length === 1 ? matches[0] : void 0;
        }
      }
      _vhdlDefinitions(file, tokenIndex) {
        const token = file.tokens[tokenIndex];
        for (const u of file.uses || []) {
          if (u.pkgToken && token.start === u.pkgToken.start) {
            return unique(this._vhdlPackageLocations(u.pkgLower));
          }
          if (u.itemToken && token.start === u.itemToken.start) {
            if (u.all) return [];
            const targets = [];
            for (const pkg of this._packagesByLower.get(u.pkgLower) || []) {
              targets.push(...pkg.scopes[0].symbols.filter((sym) => vhdlSymbolKey(sym) === u.itemLower));
            }
            return unique(targets);
          }
        }
        const unit = file.units.find((item) => unitContains(item, token.start, token.end));
        if (!unit) return [];
        if (unit.kind === "package") {
          if (token.start === unit.start || unit._entityRefTokens?.has(token.start)) {
            const locs = this._vhdlPackageLocations(unit.lowerName);
            return locs.length ? unique(locs) : [location(unit.path, { start: unit.start, end: unit.end, value: unit.name }, "package")];
          }
        } else if (!unit.isStandaloneArch && token.start === unit.start) {
          return this._moduleLocations(unit.name, true).filter((loc) => fileKey(loc.path) === fileKey(file.path) && loc.start === token.start);
        } else if (unit._entityRefTokens?.has(token.start)) {
          const entName = unit.entityName || unit.name;
          return unique(this._moduleLocations(entName, true));
        }
        if (unit._localRefTargets?.has(token.start)) {
          return [unit._localRefTargets.get(token.start)];
        }
        const scope = unit.tokenScopes.get(tokenIndex) || unit.scopes[0];
        if (file.tokens[tokenIndex - 1]?.value === "'") {
          return unique(this._vhdlResolveUnqualified(unit, scope, token, ["attribute"]));
        }
        const hit = unit._instanceTokens.get(token.start);
        if (hit) {
          const { inst, conn } = hit;
          if (conn) {
            const variants = (inst.variants || []).flatMap((variant) => {
              const connections = conn.kind === "parameter" ? variant.parameters : variant.ports;
              const formal = connections.find((p) => p.start === conn.start);
              return this._connectionDefinitions({ ...inst, ...variant }, formal, unit, scope);
            });
            if (variants.length && !this._matchingModules(inst.type, true).length) return unique(variants);
            return unique([...variants, ...this._connectionDefinitions(inst, conn, unit, scope)]);
          }
          if (token.start === inst.architectureStart) {
            return this._matchingModules(inst.type, true).flatMap((mod) => mod._linkedArchs || []).filter((a) => a.archKey === inst.architecture).map((a) => a.archSymbol);
          }
          const modTargets = [inst, ...inst.variants || []].flatMap((i) => this._moduleLocations(i.type, true));
          if (modTargets.length) return unique(modTargets);
          const comps = this._vhdlFindComponents(unit, scope, inst.componentName, inst.typeEscaped);
          return unique(comps.map((c) => c.symbol).filter(Boolean));
        }
        const chainTokens = [token];
        let cursor = tokenIndex;
        while (file.tokens[cursor - 1]?.value === ".") {
          let previous = cursor - 2;
          while ((file.tokens[previous]?.value === ")" || file.tokens[previous]?.value === "]") && file.pairs.has(previous)) {
            previous = file.pairs.get(previous) - 1;
          }
          if (file.tokens[previous]?.kind !== "identifier") return [];
          chainTokens.unshift(file.tokens[previous]);
          cursor = previous;
        }
        if (chainTokens.length === 1 && file.tokens[tokenIndex + 1]?.value === ".") {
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
              fields = fields.flatMap((s) => (this._vhdlRecordFields(s) || []).filter((f) => vhdlSymbolKey(f) === vhdlSymbolKey(field)));
            }
            return unique(fields);
          }
          if (chainTokens.length === 2 && file.tokens[tokenIndex + 1]?.value === ".") {
            const pkgLocs = this._vhdlPackageLocations(vhdlSymbolKey(token));
            if (pkgLocs.length) return unique(pkgLocs);
          }
          const pkgCandidate = chainTokens.length === 2 ? chainTokens[0] : chainTokens.length === 3 ? chainTokens[1] : void 0;
          if (pkgCandidate) {
            const pkgs = this._packagesByLower.get(vhdlSymbolKey(pkgCandidate)) || [];
            if (pkgs.length) {
              const itemTok = chainTokens.at(-1);
              if (!itemTok.escaped && itemTok.lower === "all") return [];
              const itemKey = vhdlSymbolKey(itemTok);
              const pkgItems = pkgs.flatMap((pkg) => pkg.scopes[0].symbols.filter((sym) => vhdlSymbolKey(sym) === itemKey));
              if (pkgItems.length) return unique(pkgItems);
              const pkgComps = pkgs.flatMap((pkg) => (pkg._components || []).filter((c) => c.lowerName === itemKey).map((c) => c.symbol).filter(Boolean));
              if (pkgComps.length) return unique(pkgComps);
            }
          }
          const ownerMod = unit._linkedEntity || unit;
          return unique(this._hierarchical(ownerMod, scope, chainTokens.map((t) => t.value), true));
        }
        const self = scope.symbols.find((s) => s.path === file.path && s.start === token.start);
        if (self) return [self];
        const symbols = this._vhdlResolveUnqualified(unit, scope, token);
        if (symbols.length) return unique(symbols);
        const instances = vhdlInstanceIn(scope, token);
        if (instances.length) {
          return unique(instances.flatMap((inst) => {
            const mods = this._moduleLocations(inst.type, true);
            if (mods.length) return mods;
            return this._vhdlFindComponents(unit, scope, inst.type, !!inst.typeEscaped).map((c) => c.symbol).filter(Boolean);
          }));
        }
        return [];
      }
      _hierarchical(mod, scope, chain, fromVhdl = false) {
        const sameName = (a, b, ci) => ci ? String(a || "").toLowerCase() === String(b || "").toLowerCase() : a === b;
        let contexts = [{ mod, scope }];
        for (let i = 0; i < chain.length; i++) {
          const name = chain[i];
          const final = i === chain.length - 1;
          const next = [];
          const locations = [];
          for (const context of contexts) {
            const ci = !!(fromVhdl || context.mod.vhdl);
            if (i === 0 && sameName(name, context.mod.name, ci)) {
              next.push({ mod: context.mod, scope: context.mod.scopes[0] });
              continue;
            }
            const archScopes = context.scope === context.mod.scopes[0] && context.mod.vhdl ? [
              ...context.scope.children.filter((c) => c.kind === "architecture"),
              ...(context.mod._linkedArchs || []).flatMap((a) => a.scopes[0].children.filter((c) => c.kind === "architecture"))
            ] : [];
            const searchScopes = [context.scope, ...archScopes];
            const instances = i === 0 ? ci ? vhdlInstanceIn(context.scope, { value: name, lower: name.toLowerCase() }) : instanceIn(context.scope, name) : searchScopes.flatMap((s) => s.instances.filter((instance) => sameName(instance.name, name, ci)));
            for (const instance of instances) {
              if (final) locations.push(...this._moduleLocations(instance.type, ci));
              else for (const child of this._matchingModules(instance.type, ci)) next.push({ mod: child, scope: child.scopes[0] });
            }
            let scopes = searchScopes.flatMap((s) => s.children.filter((child) => child.kind !== "architecture" && sameName(child.name, name, ci)));
            scopes = scopes.concat(searchScopes.flatMap((s) => s.children.filter((child) => child.kind === "generate")).flatMap((child) => child.children.filter((nested) => sameName(nested.name, name, ci))));
            if (i === 0) {
              for (let parent = context.scope.parent; parent && !scopes.length; parent = parent.parent) {
                scopes = parent.children.filter((child) => child.kind !== "architecture" && sameName(child.name, name, ci));
              }
            }
            for (const child of scopes) next.push({ mod: context.mod, scope: child });
            if (final) locations.push(...searchScopes.flatMap((s) => s.symbols.filter((symbol) => sameName(symbol.name, name, ci))));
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
            if (token.kind !== "identifier") continue;
            const loc = location(file.path, token, "reference");
            if (!includeDeclaration && targetKeys.has(key(loc))) continue;
            if (this.definitions(file.path, token.start).some((target) => targetKeys.has(key(target)))) results.push(loc);
          }
        }
        return unique(results);
      }
    };
    module2.exports = { HdlIndex, connectionExpression, extractModuleTemplates, formatInstantiation };
  }
});

// src/xpr.js
var require_xpr = __commonJS({
  "src/xpr.js"(exports2, module2) {
    "use strict";
    var fs2 = require("node:fs/promises");
    var path2 = require("node:path");
    var { XMLParser, XMLValidator } = require_fxp();
    var { readSource } = require_encoding();
    var { HdlIndex } = require_indexer();
    var HDL_EXTENSIONS = /* @__PURE__ */ new Set([".v", ".sv", ".vh", ".svh", ".vhd", ".vhdl"]);
    var CONSTRAINT_EXTENSIONS = /* @__PURE__ */ new Set([".xdc", ".sdc", ".lpf", ".pdc", ".fdc", ".ndc", ".prf"]);
    var NON_PROJECT_SKIP_DIRS = /^(\..*|node_modules|__pycache__|xsim\.dir|.*_tcr\.dir|.*\.runs|.*\.cache|.*\.hw|.*\.ip_user_files|syntmp|synwork|synlog)$/i;
    var NON_PROJECT_MAX_DEPTH = 10;
    var NON_PROJECT_MAX_FILES = 5e3;
    var isVhdlPath = (file) => /\.(?:vhd|vhdl)$/i.test(String(file || ""));
    var ipStubType = (file) => isVhdlPath(file) ? "VHDL IP Stub" : "Verilog IP Stub";
    var LATTICE_IP_EXTENSIONS = /* @__PURE__ */ new Set([".ipx", ".sbx", ".lpc"]);
    var LIBERO_IP_EXTENSIONS = /* @__PURE__ */ new Set([".cxf", ".sbx", ".cxz", ".ccz"]);
    var truth = (value) => /^(1|true|yes)$/i.test(String(value));
    var falsehood = (value) => /^(0|false|no)$/i.test(String(value));
    var array = (value) => value === void 0 || value === null ? [] : Array.isArray(value) ? value : [value];
    var key = (value) => process.platform === "win32" ? value.toLowerCase() : value;
    var unique = (values) => [...new Map(values.map((value) => [key(value), value])).values()];
    function resolveXprPath(raw, xprPath) {
      if (typeof raw !== "string" || !raw.trim()) throw new Error("XPR \u8DEF\u5F84\u4E3A\u7A7A\u3002");
      if (/[\0\r\n]/.test(raw)) throw new Error(`XPR \u8DEF\u5F84\u5305\u542B\u4E0D\u652F\u6301\u7684\u63A7\u5236\u5B57\u7B26\uFF1A${JSON.stringify(raw)}`);
      const api = /^[a-z]:[\\/]/i.test(xprPath) || /^\\\\/.test(xprPath) ? path2.win32 : path2;
      const project = api.resolve(xprPath);
      const root = api.dirname(project);
      const stem = api.basename(project, api.extname(project));
      const tokens = {
        PPRDIR: root,
        PROJECT_DIR: root,
        PRJ_DIR: root,
        PSRCDIR: api.join(root, `${stem}.srcs`),
        PGENDIR: api.join(root, `${stem}.gen`),
        PRUNDIR: api.join(root, `${stem}.runs`),
        PCACHEDIR: api.join(root, `${stem}.cache`),
        PIPUSERFILESDIR: api.join(root, `${stem}.ip_user_files`)
      };
      const expanded = raw.replace(/\$\{([A-Za-z_][A-Za-z_0-9]*)\}|\$([A-Za-z_][A-Za-z_0-9]*)/g, (_, braced, plain) => {
        const name = braced || plain;
        if (!Object.hasOwn(tokens, name)) throw new Error(`\u672A\u77E5 XPR \u8DEF\u5F84\u53D8\u91CF $${name}\uFF1A${raw}`);
        return tokens[name];
      });
      if (expanded.includes("$")) throw new Error(`\u65E0\u6CD5\u89E3\u6790 XPR \u8DEF\u5F84\u8868\u8FBE\u5F0F\uFF1A${raw}`);
      const normalized = expanded.replace(/\\/g, "/");
      if (api !== path2.win32 && (/^[a-z]:/i.test(normalized) || normalized.startsWith("//"))) {
        throw new Error(`\u5F53\u524D\u5E73\u53F0\u65E0\u6CD5\u8BBF\u95EE Windows \u7EDD\u5BF9\u8DEF\u5F84\uFF1A${raw}`);
      }
      if (/^[a-z]:[^/]/i.test(normalized)) throw new Error(`\u4E0D\u652F\u6301\u4F9D\u8D56\u5F53\u524D\u76D8\u76EE\u5F55\u7684\u8DEF\u5F84\uFF1A${raw}`);
      return api.resolve(root, normalized);
    }
    function properties(node, tag) {
      const result = /* @__PURE__ */ new Map();
      for (const item of array(node && node[tag])) {
        const name = String(item.Name || "").toLowerCase();
        result.set(name, [...result.get(name) || [], String(item.Val ?? "")]);
      }
      return result;
    }
    function first(propertiesMap, name, fallback = "") {
      return (propertiesMap.get(name.toLowerCase()) || [])[0] ?? fallback;
    }
    function listWords(value) {
      const words = [];
      let word = "";
      let depth = 0;
      let quote = false;
      let started = false;
      for (let i = 0; i < value.length; i++) {
        const ch = value[i];
        if (ch === "\\" && /[{}"\s;\\]/.test(value[i + 1] || "") && value[i + 1]) {
          word += value[++i];
          started = true;
          continue;
        }
        if (ch === "{" && !quote && (depth || !started)) {
          if (depth++) word += ch;
          started = true;
          continue;
        }
        if (ch === "}" && !quote && depth) {
          if (--depth) word += ch;
          continue;
        }
        if (ch === '"' && !depth && (quote || !started)) {
          quote = !quote;
          started = true;
          continue;
        }
        if (/[\s;]/.test(ch) && !depth && !quote) {
          if (started) words.push(word);
          word = "";
          started = false;
        } else {
          word += ch;
          started = true;
        }
      }
      if (depth || quote) throw new Error(`\u5217\u8868\u4E2D\u5B58\u5728\u672A\u95ED\u5408\u7684\u5F15\u53F7\u6216\u82B1\u62EC\u53F7\uFF1A${value}`);
      if (started) words.push(word);
      return words.filter(Boolean);
    }
    async function isFile(file) {
      try {
        return (await fs2.stat(file)).isFile();
      } catch (error) {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
        throw error;
      }
    }
    function inferredType(file) {
      return {
        ".v": "Verilog",
        ".vh": "Verilog Header",
        ".sv": "SystemVerilog",
        ".svh": "SystemVerilog Header",
        ".vhd": "VHDL",
        ".vhdl": "VHDL",
        ".xdc": "XDC",
        ".lpf": "LPF",
        ".sdc": "SDC",
        ".prf": "PRF",
        ".pdc": "PDC",
        ".fdc": "FDC",
        ".ndc": "NDC",
        ".gcf": "GCF",
        ".xci": "IP",
        ".xcix": "IP Core Container",
        ".bd": "Block Design",
        ".ipx": "IP",
        ".sbx": "IP",
        ".lpc": "IP",
        ".cxf": "IP",
        ".cxz": "IP",
        ".ccz": "IP"
      }[path2.extname(file).toLowerCase()] || "File";
    }
    function parseLpfKeyValues(tokens) {
      const attributes = {};
      for (let i = 0; i < tokens.length; i++) {
        const text = tokens[i].text;
        const eq = text.indexOf("=");
        if (eq > 0) {
          const name = text.slice(0, eq).trim();
          const rest = text.slice(eq + 1).trim();
          if (rest) attributes[name] = rest;
          else if (tokens[i + 1]) attributes[name] = tokens[++i].text;
        } else if (tokens[i + 1] && !tokens[i + 1].quoted && tokens[i + 1].text === "=" && tokens[i + 2]) {
          attributes[text] = tokens[i + 2].text;
          i += 2;
        } else if (tokens[i + 1] && !tokens[i + 1].quoted && tokens[i + 1].text.startsWith("=")) {
          attributes[text] = tokens[i + 1].text.slice(1);
          i += 1;
        }
      }
      return attributes;
    }
    function parseLpf(text) {
      if (typeof text !== "string" || /\0/.test(text)) throw new Error("LPF \u5305\u542B\u4E0D\u652F\u6301\u7684\u7A7A\u5B57\u7B26\u6216\u4E8C\u8FDB\u5236\u5185\u5BB9\u3002");
      const source = text.replace(/^\uFEFF/, "");
      if (/^\s*</.test(source)) throw new Error("LPF \u8BED\u6CD5\u65E0\u6548\uFF1A\u68C0\u6D4B\u5230 XML \u6807\u7B7E\u3002");
      const rawStatements = [];
      let current = [];
      let i = 0;
      while (i < source.length) {
        const ch = source[i];
        if (/\s/.test(ch)) {
          i++;
          continue;
        }
        if (ch === "#" || source.startsWith("//", i)) {
          const end = source.indexOf("\n", i + 1);
          i = end < 0 ? source.length : end + 1;
          continue;
        }
        if (source.startsWith("/*", i)) {
          const end = source.indexOf("*/", i + 2);
          if (end < 0) throw new Error("LPF \u4E2D\u5B58\u5728\u672A\u95ED\u5408\u7684\u5757\u6CE8\u91CA\u3002");
          i = end + 2;
          continue;
        }
        if (ch === ";") {
          if (current.length) {
            rawStatements.push(current);
            current = [];
          }
          i++;
          continue;
        }
        if (ch === '"') {
          let value = "";
          const start2 = i++;
          let closed = false;
          while (i < source.length) {
            if (source[i] === "\\" && i + 1 < source.length) {
              value += source[i + 1];
              i += 2;
              continue;
            }
            if (source[i] === "\r" || source[i] === "\n") break;
            if (source[i] === '"') {
              closed = true;
              i++;
              break;
            }
            value += source[i++];
          }
          if (!closed) throw new Error("LPF \u4E2D\u5B58\u5728\u672A\u95ED\u5408\u7684\u5F15\u53F7\u3002");
          current.push({ text: value, raw: source.slice(start2, i), quoted: true });
          continue;
        }
        const start = i;
        while (i < source.length && !/[\s;"#]/.test(source[i]) && !source.startsWith("//", i) && !source.startsWith("/*", i)) i++;
        const raw = source.slice(start, i);
        current.push({ text: raw, raw, quoted: false });
      }
      if (current.length) {
        throw new Error(`LPF \u8BED\u53E5\u7F3A\u5C11\u5206\u53F7\u7ED3\u5C3E\uFF1A${current.map((token) => token.raw).join(" ")}`);
      }
      const statements = [];
      const ports = [];
      const locates = [];
      const iobufs = [];
      const frequencies = [];
      const sysconfig = {};
      const blocks = [];
      for (const stmt of rawStatements) {
        const firstToken = stmt[0];
        const keyword = firstToken.text.toUpperCase();
        if (firstToken.quoted || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(keyword)) {
          throw new Error(`LPF \u8BED\u53E5\u5173\u952E\u5B57\u65E0\u6548\uFF1A${firstToken.raw}`);
        }
        const raw = stmt.map((token) => token.raw).join(" ");
        statements.push({ keyword, tokens: stmt.map((token) => token.text), raw });
        if (keyword === "LOCATE") {
          const targetType = (stmt[1]?.text || "").toUpperCase();
          const name = stmt[2]?.text || "";
          const siteIndex = stmt.findIndex((token, index) => index >= 3 && !token.quoted && token.text.toUpperCase() === "SITE");
          const site = siteIndex >= 0 ? stmt[siteIndex + 1]?.text || "" : "";
          locates.push({ targetType, name, site, raw });
          if (targetType === "COMP" && name) ports.push(name);
        } else if (keyword === "IOBUF") {
          const targetType = (stmt[1]?.text || "").toUpperCase();
          const hasName = targetType === "PORT" || targetType === "GROUP";
          const name = hasName ? stmt[2]?.text || "" : "";
          const attributes = parseLpfKeyValues(stmt.slice(hasName ? 3 : 2));
          iobufs.push({ targetType, name, attributes, raw });
          if (targetType === "PORT" && name) ports.push(name);
        } else if (keyword === "FREQUENCY") {
          const targetType = (stmt[1]?.text || "").toUpperCase();
          const name = stmt[2]?.text || "";
          const value = stmt[3]?.text || "";
          const unit = stmt[4]?.text || "";
          frequencies.push({ targetType, name, value, unit, raw });
          if (targetType === "PORT" && name) ports.push(name);
        } else if (keyword === "SYSCONFIG") {
          Object.assign(sysconfig, parseLpfKeyValues(stmt.slice(1)));
        } else if (keyword === "BLOCK") {
          blocks.push(stmt.slice(1).map((token) => token.raw).join(" "));
        }
      }
      return { statements, ports: [...new Set(ports)], locates, iobufs, frequencies, sysconfig, blocks };
    }
    function latticeOptions(node) {
      const result = /* @__PURE__ */ new Map();
      const add = (rawName, rawValue) => {
        const name = String(rawName || "").toLowerCase();
        if (!name) return;
        result.set(name, [...result.get(name) || [], String(rawValue ?? "")]);
      };
      for (const item of array(node)) {
        if (!item || typeof item !== "object") continue;
        for (const [k, v] of Object.entries(item)) {
          if (k === "Option" || k === "Property") continue;
          if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") add(k, v);
        }
        for (const child of [...array(item.Option), ...array(item.Property)]) {
          if (child && typeof child === "object") add(child.name ?? child.Name, child.value ?? child.Val ?? "");
        }
      }
      return result;
    }
    function latticeFileType(rawPath, typeShort, typeLong) {
      const inferred = inferredType(rawPath);
      if (inferred !== "File") return inferred;
      const short = String(typeShort || "").toUpperCase();
      const long = String(typeLong || "");
      if (short === "LPF" || /logic preference/i.test(long)) return "LPF";
      if (short === "SDC" || /constraints/i.test(long)) return "SDC";
      if (["IPX", "SBX", "LPC"].includes(short)) return "IP";
      if (/verilog/i.test(short) || /verilog/i.test(long)) return "Verilog";
      if (/vhdl/i.test(short) || /vhdl/i.test(long)) return "VHDL";
      return long || short || "File";
    }
    async function candidateLatticeIpFiles(ipPath) {
      const dir = path2.dirname(ipPath);
      const stem = path2.basename(ipPath, path2.extname(ipPath));
      const stubs = [];
      if (path2.extname(ipPath).toLowerCase() === ".ipx" && await isFile(ipPath)) {
        try {
          const xml = await readSource(ipPath, "auto");
          if (!/<!DOCTYPE\b|<!ENTITY\b/i.test(xml) && XMLValidator.validate(xml) === true) {
            const parser = new XMLParser({
              ignoreAttributes: false,
              attributeNamePrefix: "",
              removeNSPrefix: true,
              parseAttributeValue: false,
              parseTagValue: false,
              trimValues: false,
              processEntities: true
            });
            const mod = parser.parse(xml).DiamondModule;
            for (const pkg of array(mod && mod.Package)) {
              for (const f of array(pkg && pkg.File)) {
                const type = String(f.type || "").toLowerCase();
                const name = String(f.name || "");
                if (name && (type === "top_level_verilog" || type === "top_level_systemverilog" || type === "top_level_vhdl")) {
                  stubs.push(resolveXprPath(name, ipPath));
                }
              }
            }
          }
        } catch (_) {
        }
      }
      stubs.push(
        path2.join(dir, `${stem}.v`),
        path2.join(dir, `${stem}_stub.v`),
        path2.join(dir, `${stem}.vhd`),
        path2.join(dir, `${stem}_stub.vhd`)
      );
      const netlists = [
        path2.join(dir, `${stem}_sim_netlist.v`),
        path2.join(dir, `${stem}_sim_netlist.vhd`)
      ];
      return { stubs: unique(stubs), netlist: netlists[0], netlists };
    }
    async function inferTopFromSources(sourceFiles, lpf, preferredName) {
      if (!sourceFiles.length) return "";
      const index = new HdlIndex();
      const entries = [];
      for (const file of sourceFiles) {
        try {
          const text = await readSource(file, "auto");
          entries.push([file, text]);
        } catch (_) {
        }
      }
      if (!entries.length) return "";
      index.updateBatch(entries);
      const mods = index.modules();
      if (!mods.length) return "";
      const calledExact = /* @__PURE__ */ new Set();
      const allCalledLower = /* @__PURE__ */ new Set();
      const calledLowerFromVhdl = /* @__PURE__ */ new Set();
      for (const mod of mods) {
        for (const inst of mod.instances.flatMap((i) => [i, ...i.variants || []])) {
          if (!inst?.type) continue;
          calledExact.add(inst.type);
          allCalledLower.add(inst.type.toLowerCase());
          if (mod.vhdl) calledLowerFromVhdl.add(inst.type.toLowerCase());
        }
      }
      const isCalled = (mod) => mod.vhdl ? allCalledLower.has(mod.name.toLowerCase()) : calledExact.has(mod.name) || calledLowerFromVhdl.has(mod.name.toLowerCase());
      const roots = mods.filter((m) => !isCalled(m));
      const candidates = roots.length ? roots : mods;
      if (lpf?.ports?.length) {
        let best = null;
        let bestScore = 0;
        for (const mod of candidates) {
          const declared = new Set(mod.symbols.filter((s) => s.scopeId === 0 && s.kind === "port").map((s) => s.name));
          const declaredLower = mod.vhdl ? new Set([...declared].map((p) => p.toLowerCase())) : null;
          const score = lpf.ports.filter((p) => mod.vhdl ? declaredLower.has(p.toLowerCase()) : declared.has(p)).length;
          if (score > bestScore) {
            bestScore = score;
            best = mod;
          }
        }
        if (best && bestScore > 0) return best.name;
      }
      if (preferredName) {
        const exact = candidates.find((m) => m.name.toLowerCase() === preferredName.toLowerCase()) || mods.find((m) => m.name.toLowerCase() === preferredName.toLowerCase());
        if (exact) return exact.name;
      }
      return candidates[0].name;
    }
    async function findCompanionLdf(lpfPath) {
      const dir = path2.dirname(lpfPath);
      const stem = path2.basename(lpfPath, path2.extname(lpfPath));
      const sameStem = path2.join(dir, `${stem}.ldf`);
      if (await isFile(sameStem)) return sameStem;
      const searchDirs = [dir];
      const parentDir = path2.dirname(dir);
      if (parentDir && parentDir !== dir) searchDirs.push(parentDir);
      for (const candidateDir of searchDirs) {
        let entries = [];
        try {
          entries = await fs2.readdir(candidateDir, { withFileTypes: true });
        } catch {
          continue;
        }
        const ldfs = entries.filter((e) => e.isFile() && path2.extname(e.name).toLowerCase() === ".ldf").map((e) => path2.join(candidateDir, e.name)).sort((a, b) => a.localeCompare(b, "en"));
        if (!ldfs.length) continue;
        for (const ldf of ldfs) {
          try {
            const xml = await readSource(ldf, "auto");
            if (/<!DOCTYPE\b|<!ENTITY\b/i.test(xml) || XMLValidator.validate(xml) !== true) continue;
            const parser = new XMLParser({
              ignoreAttributes: false,
              attributeNamePrefix: "",
              removeNSPrefix: true,
              parseAttributeValue: false,
              parseTagValue: false,
              trimValues: false,
              processEntities: true
            });
            const bali = parser.parse(xml).BaliProject;
            if (!bali) continue;
            for (const impl of array(bali.Implementation)) {
              for (const src of array(impl && impl.Source)) {
                try {
                  if (key(resolveXprPath(String(src.name || src.Path || ""), ldf)) === key(lpfPath)) return ldf;
                } catch (_) {
                }
              }
              if (candidateDir === parentDir && impl?.dir) {
                try {
                  if (key(resolveXprPath(String(impl.dir), ldf)) === key(dir)) return ldf;
                } catch (_) {
                }
              }
            }
          } catch (_) {
          }
        }
        if (candidateDir === dir && ldfs.length === 1) return ldfs[0];
      }
      return null;
    }
    async function loadBaliProject(ldfPath, xml, root, options = {}) {
      const projectPath = options.selectedProjectPath ? path2.resolve(options.selectedProjectPath) : ldfPath;
      const projectRoot = path2.dirname(ldfPath);
      const implNodes = array(root.Implementation);
      if (!implNodes.length) throw new Error("Lattice \u5DE5\u7A0B\u4E2D\u6CA1\u6709 Implementation\u3002");
      const warnings = [];
      const globalProps = latticeOptions(root.Options);
      const sets = implNodes.map((node) => {
        const props = latticeOptions(node.Options);
        let sourceTop = "";
        for (const src of array(node.Source)) {
          const srcOpts = latticeOptions(src.Options);
          const enabled = ![src.excluded, ...srcOpts.get("excluded") || [], ...srcOpts.get("isdisabled") || [], ...srcOpts.get("autodisabled") || []].filter(Boolean).some(truth) && ![src.enabled, ...srcOpts.get("enabled") || [], ...srcOpts.get("isenabled") || []].filter(Boolean).some(falsehood);
          if (enabled && !sourceTop) {
            sourceTop = first(srcOpts, "top_module") || first(srcOpts, "top") || first(srcOpts, "top_entity") || String(src.top_module || src.top_entity || "");
          }
        }
        const top2 = first(props, "top") || first(props, "topmodule") || first(props, "top_module") || first(props, "top_entity") || sourceTop || first(props, "def_top");
        return {
          name: String(node.title || node.name || ""),
          type: "DesignSrcs",
          dir: String(node.dir || node.title || node.name || ""),
          defaultStrategy: String(node.default_strategy || ""),
          top: top2,
          node,
          props
        };
      });
      if (new Set(sets.map((set) => set.name)).size !== sets.length || sets.some((set) => !set.name)) {
        throw new Error("Lattice Implementation \u540D\u79F0\u4E3A\u7A7A\u6216\u91CD\u590D\u3002");
      }
      const byName = new Map(sets.map((set) => [set.name, set]));
      let defaultImplName = String(root.default_implementation || first(globalProps, "default_implementation") || "");
      if (!options.fileset && options.primaryLpfPath) {
        const lpfDir = path2.dirname(options.primaryLpfPath);
        const matchingDirImpl = sets.find((set) => {
          try {
            return key(resolveXprPath(set.dir, ldfPath)) === key(lpfDir);
          } catch {
            return false;
          }
        });
        if (matchingDirImpl) defaultImplName = matchingDirImpl.name;
      }
      const main2 = options.fileset ? byName.get(options.fileset) : byName.get(defaultImplName) || sets[0];
      if (!main2) throw new Error(options.fileset ? `\u627E\u4E0D\u5230 fileset\uFF1A${options.fileset}` : "Lattice \u5DE5\u7A0B\u4E2D\u6CA1\u6709\u53EF\u9009\u7684\u8BBE\u8BA1 Implementation\u3002");
      const selected = /* @__PURE__ */ new Set([main2.name]);
      const includeSimulation = Boolean(options.includeSimulation);
      const defaultLibrary = first(globalProps, "defaultlib", "work") || "work";
      const files = [];
      for (const set of sets) {
        for (const node of array(set.node.Source)) {
          const srcOpts = latticeOptions(node.Options);
          const rawPath = String(node.name || node.Path || "");
          let resolved = null;
          try {
            resolved = resolveXprPath(rawPath, ldfPath);
          } catch (error) {
            warnings.push(`${set.name}\uFF1A${error.message}`);
          }
          const enabled = ![node.excluded, ...srcOpts.get("excluded") || [], ...srcOpts.get("isdisabled") || [], ...srcOpts.get("autodisabled") || []].filter(Boolean).some(truth) && ![node.enabled, ...srcOpts.get("enabled") || [], ...srcOpts.get("isenabled") || []].filter(Boolean).some(falsehood);
          const synSim = String(node.syn_sim || first(srcOpts, "syn_sim") || "").toLowerCase();
          const usedIn = /simonly|simulationonly|^sim$/i.test(synSim) ? ["simulation"] : /synthesisonly|^syn$/i.test(synSim) ? ["synthesis"] : ["synthesis", "simulation"];
          const sourcePurpose = includeSimulation || usedIn.includes("synthesis");
          const library = String(node.work_lib || first(srcOpts, "work_lib") || first(srcOpts, "library") || defaultLibrary);
          files.push({
            path: resolved,
            rawPath,
            fileset: set.name,
            type: latticeFileType(rawPath, node.type_short, node.type),
            exists: false,
            existence: "unknown",
            enabled,
            usedIn,
            library,
            generated: false,
            selected: selected.has(set.name) && sourcePurpose
          });
        }
      }
      if (options.primaryLpfPath) {
        const primaryKey = key(options.primaryLpfPath);
        if (!files.some((file) => file.path && key(file.path) === primaryKey && file.fileset === main2.name)) {
          const relRaw = path2.relative(projectRoot, options.primaryLpfPath).replace(/\\/g, "/");
          files.push({
            path: options.primaryLpfPath,
            rawPath: relRaw || path2.basename(options.primaryLpfPath),
            fileset: main2.name,
            type: "LPF",
            exists: true,
            existence: "exists",
            enabled: true,
            usedIn: ["synthesis", "simulation"],
            library: defaultLibrary,
            generated: false,
            selected: true
          });
        }
      }
      await Promise.all(files.map(async (file) => {
        if (file.path) {
          try {
            file.exists = await isFile(file.path);
            file.existence = file.exists ? "exists" : "missing";
          } catch (error) {
            warnings.push(`\u65E0\u6CD5\u68C0\u67E5\u6587\u4EF6 ${file.path}\uFF1A${error.message}`);
          }
        }
        if (file.path && !file.exists && file.enabled && file.selected) warnings.push(`\u5DE5\u7A0B\u6587\u4EF6\u4E0D\u5B58\u5728\uFF1A${file.path}`);
      }));
      const isLatticeIp = (file) => LATTICE_IP_EXTENSIONS.has(path2.extname(file.path || file.rawPath).toLowerCase());
      if (options.includeIpStubs !== false) {
        const seenIp = /* @__PURE__ */ new Set();
        const known = new Set(files.filter((file) => file.path && file.enabled && file.selected).map((file) => key(file.path)));
        for (const file of [...files]) {
          if (!file.selected || !file.enabled || !file.exists || !isLatticeIp(file)) continue;
          if (seenIp.has(key(file.path))) continue;
          seenIp.add(key(file.path));
          const { stubs } = await candidateLatticeIpFiles(file.path);
          for (const candidate of stubs) {
            let exists = false;
            try {
              exists = await isFile(candidate);
            } catch (error) {
              warnings.push(`\u65E0\u6CD5\u68C0\u67E5 IP \u58F0\u660E\uFF1A${error.message}`);
            }
            if (!exists) continue;
            if (!known.has(key(candidate))) {
              files.push({ ...file, path: candidate, rawPath: candidate, type: ipStubType(candidate), exists: true, existence: "exists", generated: true, origin: file.path });
              known.add(key(candidate));
            }
            break;
          }
        }
      }
      const ipReferences = [];
      const seenReferences = /* @__PURE__ */ new Map();
      for (const file of files) {
        if (!file.selected || !file.enabled || !isLatticeIp(file)) continue;
        const identity = file.path ? key(file.path) : `raw:${file.rawPath}`;
        const previous = seenReferences.get(identity);
        if (previous) {
          previous.rawPaths = [.../* @__PURE__ */ new Set([...previous.rawPaths, file.rawPath])];
          previous.filesets = [.../* @__PURE__ */ new Set([...previous.filesets, file.fileset])];
          continue;
        }
        const reference = {
          path: file.path,
          rawPaths: [file.rawPath],
          filesets: [file.fileset],
          existence: file.existence,
          netlistPath: null,
          netlistExistence: "unknown",
          artifactPaths: []
        };
        if (file.path) {
          const { stubs, netlist, netlists } = await candidateLatticeIpFiles(file.path);
          reference.netlistPath = netlist;
          reference.artifactPaths = unique([...stubs, ...netlists]);
          try {
            let foundNetlist = null;
            for (const candidateNetlistPath of netlists) {
              if (await isFile(candidateNetlistPath)) {
                foundNetlist = candidateNetlistPath;
                break;
              }
            }
            if (foundNetlist) {
              reference.netlistPath = foundNetlist;
              reference.netlistExistence = "exists";
            } else {
              reference.netlistExistence = "missing";
            }
          } catch (error) {
            warnings.push(`\u65E0\u6CD5\u68C0\u67E5 IP \u4EFF\u771F\u7F51\u8868\u5019\u9009\u8DEF\u5F84 ${reference.netlistPath}\uFF1A${error.message}`);
          }
        }
        seenReferences.set(identity, reference);
        ipReferences.push(reference);
      }
      const sourceFiles = unique(files.filter((file) => file.enabled && file.selected && file.exists && HDL_EXTENSIONS.has(path2.extname(file.path).toLowerCase())).map((file) => file.path));
      const includeDirs = [];
      const defines = [];
      const addValues = (values, target, resolve) => {
        for (const value of values) {
          if (!value || !String(value).trim()) continue;
          try {
            target.push(resolve ? resolveXprPath(String(value).trim(), ldfPath) : String(value).trim());
          } catch (error) {
            warnings.push(error.message);
          }
        }
      };
      const strategies = array(root.Strategy);
      for (const set of sets.filter((set2) => selected.has(set2.name))) {
        for (const [propertyName, target, resolve] of [
          ["include path", includeDirs, true],
          ["include_path", includeDirs, true],
          ["includedirs", includeDirs, true],
          ["search_path", includeDirs, true],
          ["hdl_param", defines, false],
          ["ver_directive", defines, false],
          ["verilogdefines", defines, false],
          ["verilogdefine", defines, false],
          ["defines", defines, false]
        ]) {
          for (const value of set.props.get(propertyName) || []) {
            try {
              addValues(listWords(value), target, resolve);
            } catch (error) {
              warnings.push(`${set.name} ${propertyName}\uFF1A${error.message}`);
            }
          }
        }
        const strategyNode = strategies.find((item) => String(item.name || "") === set.defaultStrategy) || strategies[0];
        if (strategyNode?.file) {
          try {
            const styPath = resolveXprPath(String(strategyNode.file), ldfPath);
            if (await isFile(styPath)) {
              const styRaw = await readSource(styPath, "auto");
              if (!/<!ENTITY\b/i.test(styRaw)) {
                const styXml = styRaw.replace(/<!DOCTYPE[^>]*>/gi, "");
                if (XMLValidator.validate(styXml) === true) {
                  const parser = new XMLParser({
                    ignoreAttributes: false,
                    attributeNamePrefix: "",
                    removeNSPrefix: true,
                    parseAttributeValue: false,
                    parseTagValue: false,
                    trimValues: false,
                    processEntities: true
                  });
                  const styProps = latticeOptions(parser.parse(styXml).Strategy);
                  for (const propName of ["prop_lst_edfinlibpath", "prop_syn_edfinlibpath", "prop_syn_libpath", "prop_bd_edfinlibpath"]) {
                    for (const val of styProps.get(propName) || []) {
                      if (val.trim()) try {
                        addValues(listWords(val), includeDirs, true);
                      } catch (error) {
                        warnings.push(`${propName}\uFF1A${error.message}`);
                      }
                    }
                  }
                  for (const propName of ["prop_lst_hashdefine", "prop_syn_hashdefine", "prop_pre_hashdefine"]) {
                    for (const val of styProps.get(propName) || []) {
                      if (val.trim()) try {
                        addValues(listWords(val), defines, false);
                      } catch (error) {
                        warnings.push(`${propName}\uFF1A${error.message}`);
                      }
                    }
                  }
                }
              }
            }
          } catch (error) {
            warnings.push(`\u8BFB\u53D6\u7B56\u7565\u6587\u4EF6\u5931\u8D25\uFF1A${error.message}`);
          }
        }
      }
      addValues(array(options.includeDirs), includeDirs, true);
      addValues(array(options.defines), defines, false);
      for (const file of sourceFiles.filter((file2) => /\.(vh|svh)$/i.test(file2))) includeDirs.push(path2.dirname(file));
      let activeLpf = options.primaryLpf || null;
      let activeLpfPath = options.primaryLpfPath || null;
      for (const file of files) {
        if (!file.selected || !file.enabled || !file.exists || !file.path || path2.extname(file.path).toLowerCase() !== ".lpf") continue;
        if (options.primaryLpfPath && key(file.path) === key(options.primaryLpfPath) && options.primaryLpf) {
          file.lpf = options.primaryLpf;
          continue;
        }
        try {
          const lpfText = await readSource(file.path, "auto");
          const parsed = parseLpf(lpfText);
          file.lpf = parsed;
          if (!activeLpf) {
            activeLpf = parsed;
            activeLpfPath = file.path;
          }
        } catch (error) {
          warnings.push(`LPF ${path2.basename(file.path)}\uFF1A${error.message}`);
        }
      }
      if (files.some((file) => file.selected && file.enabled && isLatticeIp(file))) {
        warnings.push("Lattice IP \u4EC5\u7D22\u5F15\u5DE5\u7A0B\u5DF2\u5217\u51FA\u7684\u6E90\u7801\u53CA\u7CBE\u786E\u5339\u914D\u7684\u73B0\u6709 IP \u6A21\u5757\uFF1B\u672A\u542F\u52A8 Diamond \u5C55\u5F00\u6216\u751F\u6210\u8F93\u51FA\u3002");
      }
      const projectName = String(root.title || path2.basename(projectPath, path2.extname(projectPath)));
      const top = main2.top || await inferTopFromSources(sourceFiles, activeLpf, projectName);
      const version = String(root.version || "");
      return {
        path: projectPath,
        root: projectRoot,
        name: projectName,
        part: String(root.device || ""),
        vivadoVersion: version,
        diamondVersion: version,
        projectType: "lattice",
        ldfPath,
        lpfPath: activeLpfPath,
        lpf: activeLpf,
        top,
        filesets: sets.map(({ name, type, top: setTop }) => ({ name, type, top: setTop || top, srcSets: [] })),
        selectedFilesets: [...selected],
        files,
        sourceFiles,
        ipReferences,
        includeSimulation,
        includeDirs: unique(includeDirs),
        defines: [...new Set(defines)],
        warnings: [...new Set(warnings)]
      };
    }
    async function collectStandaloneHdlFiles(rootDir) {
      const skipDirs = /^(\..*|node_modules|dist|output|test-tmp|impl\d*|syntmp|synwork|synlog|backup|.*_tcr\.dir|.*\.dir)$/i;
      const discovered = [];
      async function walk(currentDir, depth) {
        if (depth > 4) return;
        let entries = [];
        try {
          entries = await fs2.readdir(currentDir, { withFileTypes: true });
        } catch {
          return;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
        for (const entry of entries) {
          const fullPath = path2.join(currentDir, entry.name);
          if (entry.isDirectory()) {
            if (!skipDirs.test(entry.name)) await walk(fullPath, depth + 1);
          } else if (entry.isFile()) {
            const ext = path2.extname(entry.name).toLowerCase();
            if (HDL_EXTENSIONS.has(ext) || ext === ".sdc") {
              discovered.push(fullPath);
            }
          }
        }
      }
      await walk(rootDir, 0);
      return discovered;
    }
    async function loadStandaloneLpfProject(lpfPath, parsedLpf, options = {}) {
      const projectRoot = path2.dirname(lpfPath);
      const projectName = path2.basename(lpfPath, path2.extname(lpfPath));
      const filesetName = options.fileset || "impl1";
      if (options.fileset && !["impl1", "sources_1", "impl"].includes(options.fileset)) {
        throw new Error(`\u627E\u4E0D\u5230 fileset\uFF1A${options.fileset}`);
      }
      const warnings = [];
      const includeSimulation = Boolean(options.includeSimulation);
      const discovered = await collectStandaloneHdlFiles(projectRoot);
      const files = [];
      for (const filePath of discovered) {
        const base = path2.basename(filePath);
        const isSim = /^(tb_|test_|.*_tb\.)/i.test(base);
        const usedIn = isSim ? ["simulation"] : ["synthesis", "simulation"];
        const selected = includeSimulation || usedIn.includes("synthesis");
        files.push({
          path: filePath,
          rawPath: path2.relative(projectRoot, filePath).replace(/\\/g, "/"),
          fileset: filesetName,
          type: inferredType(filePath),
          exists: true,
          existence: "exists",
          enabled: true,
          usedIn,
          library: "work",
          generated: false,
          selected
        });
      }
      files.push({
        path: lpfPath,
        rawPath: path2.basename(lpfPath),
        fileset: filesetName,
        type: "LPF",
        exists: true,
        existence: "exists",
        enabled: true,
        usedIn: ["synthesis", "simulation"],
        library: "work",
        generated: false,
        selected: true,
        lpf: parsedLpf
      });
      const sourceFiles = unique(files.filter((file) => file.enabled && file.selected && file.exists && HDL_EXTENSIONS.has(path2.extname(file.path).toLowerCase())).map((file) => file.path));
      const includeDirs = [];
      const defines = [];
      const addValues = (values, target, resolve) => {
        for (const value of values) {
          if (!value || !String(value).trim()) continue;
          try {
            target.push(resolve ? resolveXprPath(String(value).trim(), lpfPath) : String(value).trim());
          } catch (error) {
            warnings.push(error.message);
          }
        }
      };
      addValues(array(options.includeDirs), includeDirs, true);
      addValues(array(options.defines), defines, false);
      for (const file of sourceFiles.filter((file2) => /\.(vh|svh)$/i.test(file2))) includeDirs.push(path2.dirname(file));
      const top = await inferTopFromSources(sourceFiles, parsedLpf, projectName);
      return {
        path: lpfPath,
        root: projectRoot,
        name: projectName,
        part: "",
        vivadoVersion: "",
        diamondVersion: "",
        projectType: "lattice",
        ldfPath: null,
        lpfPath,
        lpf: parsedLpf,
        top,
        filesets: [{ name: filesetName, type: "DesignSrcs", top, srcSets: [] }],
        selectedFilesets: [filesetName],
        files,
        sourceFiles,
        ipReferences: [],
        includeSimulation,
        includeDirs: unique(includeDirs),
        defines: [...new Set(defines)],
        warnings: [...new Set(warnings)]
      };
    }
    async function loadLatticeProject(projectPath, options = {}) {
      const ext = path2.extname(projectPath).toLowerCase();
      const content = await readSource(projectPath, "auto");
      const trimmed = content.replace(/^\uFEFF/, "").trimStart();
      if (ext === ".ldf" || trimmed.startsWith("<")) {
        if (/<!DOCTYPE\b|<!ENTITY\b/i.test(content)) throw new Error("Lattice \u5DE5\u7A0B\u4E0D\u652F\u6301 DTD \u6216\u81EA\u5B9A\u4E49\u5B9E\u4F53\u58F0\u660E\u3002");
        const validity = XMLValidator.validate(content);
        if (validity !== true) throw new Error(`Lattice XML \u65E0\u6548\uFF1A${validity.err.msg}\uFF08\u7B2C ${validity.err.line} \u884C\uFF09`);
        const parser = new XMLParser({
          ignoreAttributes: false,
          attributeNamePrefix: "",
          removeNSPrefix: true,
          parseAttributeValue: false,
          parseTagValue: false,
          trimValues: false,
          processEntities: true
        });
        const parsed = parser.parse(content);
        if (!parsed.BaliProject) throw new Error("XML \u6839\u8282\u70B9\u4E0D\u662F Lattice BaliProject\u3002");
        return loadBaliProject(projectPath, content, parsed.BaliProject, options);
      }
      const parsedLpf = parseLpf(content);
      const companionLdf = await findCompanionLdf(projectPath);
      if (companionLdf) {
        const ldfContent = await readSource(companionLdf, "auto");
        if (/<!DOCTYPE\b|<!ENTITY\b/i.test(ldfContent)) throw new Error("Lattice \u5DE5\u7A0B\u4E0D\u652F\u6301 DTD \u6216\u81EA\u5B9A\u4E49\u5B9E\u4F53\u58F0\u660E\u3002");
        const validity = XMLValidator.validate(ldfContent);
        if (validity !== true) throw new Error(`Lattice XML \u65E0\u6548\uFF1A${validity.err.msg}\uFF08\u7B2C ${validity.err.line} \u884C\uFF09`);
        const parser = new XMLParser({
          ignoreAttributes: false,
          attributeNamePrefix: "",
          removeNSPrefix: true,
          parseAttributeValue: false,
          parseTagValue: false,
          trimValues: false,
          processEntities: true
        });
        const parsed = parser.parse(ldfContent);
        if (!parsed.BaliProject) throw new Error("XML \u6839\u8282\u70B9\u4E0D\u662F Lattice BaliProject\u3002");
        return loadBaliProject(companionLdf, ldfContent, parsed.BaliProject, {
          ...options,
          selectedProjectPath: projectPath,
          primaryLpfPath: projectPath,
          primaryLpf: parsedLpf
        });
      }
      return loadStandaloneLpfProject(projectPath, parsedLpf, options);
    }
    function candidateStubs(xci, xpr) {
      const root = path2.dirname(xpr);
      const stem = path2.basename(xpr, path2.extname(xpr));
      const srcRoot = path2.join(root, `${stem}.srcs`);
      const relative = path2.relative(srcRoot, xci);
      const name = path2.basename(xci, path2.extname(xci));
      const candidates = [];
      if (relative && relative !== ".." && !relative.startsWith(`..${path2.sep}`) && !path2.isAbsolute(relative)) {
        const genDir = path2.join(root, `${stem}.gen`, path2.dirname(relative));
        candidates.push(path2.join(genDir, `${name}_stub.v`), path2.join(genDir, `${name}_stub.vhd`));
      }
      const xciDir = path2.dirname(xci);
      candidates.push(path2.join(xciDir, `${name}_stub.v`), path2.join(xciDir, `${name}_stub.vhd`));
      return unique(candidates);
    }
    function candidateNetlist(xci, xpr, designFileset) {
      const root = path2.dirname(xpr);
      const stem = path2.basename(xpr, path2.extname(xpr));
      const relative = path2.relative(path2.join(root, `${stem}.srcs`), xci);
      const name = path2.basename(xci, path2.extname(xci));
      const directory = relative && relative !== ".." && !relative.startsWith(`..${path2.sep}`) && !path2.isAbsolute(relative) ? path2.dirname(relative) : path2.join(designFileset, "ip", name);
      return path2.join(root, `${stem}.gen`, directory, `${name}_sim_netlist.v`);
    }
    async function loadFilelistProject(filelistPath, options = {}) {
      const projectRoot = path2.dirname(filelistPath);
      const projectName = path2.basename(filelistPath, path2.extname(filelistPath)) || path2.basename(filelistPath);
      const filesetName = options.fileset || "sources_1";
      if (options.fileset && !["sources_1", "impl1", "filelist"].includes(options.fileset)) {
        throw new Error(`\u627E\u4E0D\u5230 fileset\uFF1A${options.fileset}`);
      }
      const content = await readSource(filelistPath, "auto");
      if (/\0/.test(content)) throw new Error("Filelist \u5305\u542B\u4E0D\u652F\u6301\u7684\u7A7A\u5B57\u7B26\u6216\u4E8C\u8FDB\u5236\u5185\u5BB9\u3002");
      const source = content.replace(/^\uFEFF/, "");
      let commentTop = "";
      const topMatch = source.match(/^\s*\/\/\s*Top:\s*([A-Za-z_][A-Za-z0-9_$]*)\s*$/m);
      if (topMatch && topMatch[1] !== "not") commentTop = topMatch[1];
      const tokens = [];
      let i = 0;
      while (i < source.length) {
        const ch = source[i];
        if (/\s/.test(ch)) {
          i++;
          continue;
        }
        if (ch === "#" || source.startsWith("//", i)) {
          const end = source.indexOf("\n", i + 1);
          i = end < 0 ? source.length : end + 1;
          continue;
        }
        if (source.startsWith("/*", i)) {
          const end = source.indexOf("*/", i + 2);
          if (end < 0) throw new Error("Filelist \u4E2D\u5B58\u5728\u672A\u95ED\u5408\u7684\u5757\u6CE8\u91CA\u3002");
          i = end + 2;
          continue;
        }
        if (ch === '"') {
          let value = "";
          i++;
          let closed = false;
          while (i < source.length) {
            if (source[i] === "\\" && i + 1 < source.length && source[i + 1] === '"') {
              value += '"';
              i += 2;
              continue;
            }
            if (source[i] === "\r" || source[i] === "\n") break;
            if (source[i] === '"') {
              closed = true;
              i++;
              break;
            }
            value += source[i++];
          }
          if (!closed) throw new Error("Filelist \u4E2D\u5B58\u5728\u672A\u95ED\u5408\u7684\u5F15\u53F7\u3002");
          if (value.trim()) tokens.push(value.trim());
          continue;
        }
        const start = i;
        while (i < source.length && !/[\s"]/.test(source[i]) && !source.startsWith("//", i) && !source.startsWith("/*", i)) i++;
        const token = source.slice(start, i);
        if (token) tokens.push(token);
      }
      const warnings = [];
      const includeDirs = [];
      const defines = [];
      const rawFiles = [];
      let explicitTop = "";
      const addInclude = (raw) => {
        if (!raw || !raw.trim()) return;
        try {
          includeDirs.push(resolveXprPath(raw.trim(), filelistPath));
        } catch (error) {
          warnings.push(error.message);
        }
      };
      const valueFlags = /* @__PURE__ */ new Set(["--error-limit", "-timescale", "--timescale", "-work", "--work", "-L"]);
      for (let idx = 0; idx < tokens.length; idx++) {
        const tok = tokens[idx];
        if (tok.startsWith("+incdir+")) {
          for (const dir of tok.slice("+incdir+".length).split("+").filter(Boolean)) addInclude(dir);
        } else if (tok.startsWith("+define+")) {
          for (const def of tok.slice("+define+".length).split("+").filter(Boolean)) defines.push(def);
        } else if (tok === "-I" || tok === "--incdir" || tok === "-incdir" || tok === "-y") {
          if (tokens[idx + 1]) addInclude(tokens[++idx]);
        } else if (tok.startsWith("-I") && tok.length > 2) {
          addInclude(tok.slice(2));
        } else if (tok === "-D" || tok === "--define" || tok === "-define") {
          if (tokens[idx + 1]) defines.push(tokens[++idx]);
        } else if (tok.startsWith("-D") && tok.length > 2) {
          defines.push(tok.slice(2));
        } else if (tok === "--top" || tok === "-top") {
          if (tokens[idx + 1]) explicitTop = tokens[++idx];
        } else if (tok === "-v") {
          if (tokens[idx + 1]) rawFiles.push(tokens[++idx]);
        } else if (valueFlags.has(tok)) {
          idx++;
        } else if (tok.startsWith("-") || tok.startsWith("+")) {
          continue;
        } else {
          rawFiles.push(tok);
        }
      }
      const includeSimulation = Boolean(options.includeSimulation);
      const files = [];
      for (const rawPath of rawFiles) {
        let resolved = null;
        try {
          resolved = resolveXprPath(rawPath, filelistPath);
        } catch (error) {
          warnings.push(`${filesetName}\uFF1A${error.message}`);
        }
        files.push({
          path: resolved,
          rawPath,
          fileset: filesetName,
          type: inferredType(rawPath),
          exists: false,
          existence: "unknown",
          enabled: true,
          usedIn: ["synthesis", "simulation"],
          library: "work",
          generated: false,
          selected: true
        });
      }
      await Promise.all(files.map(async (file) => {
        if (file.path) {
          try {
            file.exists = await isFile(file.path);
            file.existence = file.exists ? "exists" : "missing";
          } catch (error) {
            warnings.push(`\u65E0\u6CD5\u68C0\u67E5\u6587\u4EF6 ${file.path}\uFF1A${error.message}`);
          }
        }
        if (file.path && !file.exists && file.enabled && file.selected) warnings.push(`\u5DE5\u7A0B\u6587\u4EF6\u4E0D\u5B58\u5728\uFF1A${file.path}`);
      }));
      const sourceFiles = unique(files.filter((file) => file.enabled && file.selected && file.exists && HDL_EXTENSIONS.has(path2.extname(file.path).toLowerCase())).map((file) => file.path));
      for (const dir of array(options.includeDirs)) addInclude(String(dir));
      for (const def of array(options.defines)) if (def && String(def).trim()) defines.push(String(def).trim());
      for (const file of sourceFiles.filter((file2) => /\.(vh|svh)$/i.test(file2))) includeDirs.push(path2.dirname(file));
      const top = explicitTop || commentTop || await inferTopFromSources(sourceFiles, null, projectName);
      return {
        path: filelistPath,
        root: projectRoot,
        name: projectName,
        part: "",
        vivadoVersion: "",
        projectType: "filelist",
        top,
        filesets: [{ name: filesetName, type: "DesignSrcs", top, srcSets: [] }],
        selectedFilesets: [filesetName],
        files,
        sourceFiles,
        ipReferences: [],
        includeSimulation,
        includeDirs: unique(includeDirs),
        defines: [...new Set(defines)],
        warnings: [...new Set(warnings)]
      };
    }
    function splitLiberoFileValue(rawValue) {
      const text = String(rawValue || "").trim();
      const comma = text.lastIndexOf(",");
      if (comma > 0 && /^[A-Za-z0-9_]+$/.test(text.slice(comma + 1))) {
        return { rawPath: text.slice(0, comma).trim(), fileKind: text.slice(comma + 1).toLowerCase() };
      }
      return { rawPath: text, fileKind: "" };
    }
    function parseQuotedCsv(line) {
      const fields = [];
      let i = 0;
      while (i < line.length) {
        while (i < line.length && /[\s,]/.test(line[i])) i++;
        if (i >= line.length) break;
        if (line[i] === '"') {
          let val = "";
          i++;
          while (i < line.length) {
            if (line[i] === "\\" && i + 1 < line.length && line[i + 1] === '"') {
              val += '"';
              i += 2;
              continue;
            }
            if (line[i] === '"') {
              i++;
              break;
            }
            val += line[i++];
          }
          fields.push(val);
        } else {
          const start = i;
          while (i < line.length && line[i] !== ",") i++;
          fields.push(line.slice(start, i).trim());
        }
      }
      return fields;
    }
    function parsePdc(text) {
      if (typeof text !== "string" || /\0/.test(text)) throw new Error("PDC \u5305\u542B\u4E0D\u652F\u6301\u7684\u7A7A\u5B57\u7B26\u6216\u4E8C\u8FDB\u5236\u5185\u5BB9\u3002");
      const source = text.replace(/^\uFEFF/, "");
      if (/^\s*</.test(source)) throw new Error("PDC \u8BED\u6CD5\u65E0\u6548\uFF1A\u68C0\u6D4B\u5230 XML \u6807\u7B7E\u3002");
      let headerDie = "";
      const dieMatch = source.match(/^\s*#\s*Family\s*:\s*[^,\r\n]+\s*,\s*Die\s*:\s*([^\s,\r\n]+)/im);
      if (dieMatch) headerDie = dieMatch[1].trim();
      const joined = source.replace(/\\\r?\n/g, " ");
      const ios = [];
      const iobanks = [];
      const ports = [];
      for (const rawLine of joined.split(/\r?\n/)) {
        const trimmed = rawLine.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const commentIdx = trimmed.indexOf(" #");
        const clean = (commentIdx >= 0 ? trimmed.slice(0, commentIdx) : trimmed).trim();
        if (!clean) continue;
        let tokens;
        try {
          tokens = listWords(clean);
        } catch {
          continue;
        }
        if (!tokens.length) continue;
        const cmd = tokens[0].toLowerCase();
        if (cmd === "set_io") {
          const attributes = {};
          let port = "";
          let idx = 1;
          if (tokens[idx] && !tokens[idx].startsWith("-")) port = tokens[idx++];
          while (idx < tokens.length) {
            const flag = tokens[idx];
            if (flag.startsWith("-") && idx + 1 < tokens.length && !tokens[idx + 1].startsWith("-")) {
              const flagName = flag.slice(1).toLowerCase();
              attributes[flagName] = tokens[idx + 1];
              idx += 2;
            } else {
              attributes[flag.replace(/^-/, "").toLowerCase()] = "true";
              idx++;
            }
          }
          if (!port) port = attributes.port_name || attributes.portname || "";
          const pin = attributes.pinname || attributes.pin_name || "";
          const iostd = attributes.iostd || attributes.io_std || "";
          if (port) {
            ios.push({ port, pin, iostd, attributes, raw: clean });
            ports.push(port.replace(/\[.*$/, ""));
          }
        } else if (cmd === "set_iobank") {
          const attributes = {};
          let bank = "";
          let idx = 1;
          if (tokens[idx] && !tokens[idx].startsWith("-")) bank = tokens[idx++];
          while (idx < tokens.length) {
            const flag = tokens[idx];
            if (flag.startsWith("-") && idx + 1 < tokens.length && !tokens[idx + 1].startsWith("-")) {
              attributes[flag.slice(1).toLowerCase()] = tokens[idx + 1];
              idx += 2;
            } else idx++;
          }
          if (!bank) bank = attributes.bank_name || attributes.bankname || "";
          if (bank) iobanks.push({ bank, vcci: attributes.vcci || "", attributes, raw: clean });
        }
      }
      return { ios, iobanks, ports: [...new Set(ports.filter(Boolean))], headerDie };
    }
    function parsePrjx(text) {
      if (typeof text !== "string" || /\0/.test(text)) throw new Error("PRJX \u5305\u542B\u4E0D\u652F\u6301\u7684\u7A7A\u5B57\u7B26\u6216\u4E8C\u8FDB\u5236\u5185\u5BB9\u3002");
      const source = text.replace(/^\uFEFF/, "");
      if (/^\s*</.test(source)) throw new Error("PRJX \u8BED\u6CD5\u65E0\u6548\uFF1A\u68C0\u6D4B\u5230 XML \u6807\u7B7E\u3002");
      const keys = /* @__PURE__ */ new Map();
      const rootLists = [];
      const stack = [];
      let currentFile = null;
      let sawDirective = false;
      for (const rawLine of source.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#") || line.startsWith("//")) continue;
        const keyMatch = !stack.length && line.match(/^KEY\s+([^\s"]+)\s+"((?:\\.|[^"])*)"$/);
        if (keyMatch) {
          sawDirective = true;
          keys.set(keyMatch[1].toLowerCase(), keyMatch[2].replace(/\\"/g, '"'));
          continue;
        }
        if (/^LIST(?:\s+|$)/.test(line)) {
          sawDirective = true;
          const header = line.slice(4).trim();
          const node = { header, lines: [], files: [], children: [] };
          if (stack.length) stack.at(-1).children.push(node);
          else rootLists.push(node);
          stack.push(node);
          continue;
        }
        if (line === "ENDLIST") {
          if (!stack.length) throw new Error("PRJX \u8BED\u6CD5\u65E0\u6548\uFF1A\u5B58\u5728\u591A\u4F59\u7684 ENDLIST\u3002");
          if (currentFile && stack.at(-1).header === "FileManager") {
            throw new Error("PRJX FileManager \u4E2D\u5B58\u5728\u672A\u95ED\u5408\u7684 VALUE \u6761\u76EE\uFF08\u7F3A\u5C11 ENDFILE\uFF09\u3002");
          }
          stack.pop();
          continue;
        }
        if (!stack.length) continue;
        const topList = stack.at(-1);
        if (topList.header === "FileManager") {
          const valMatch = line.match(/^VALUE\s+"((?:\\.|[^"])*)"$/);
          if (valMatch) {
            if (currentFile) throw new Error("PRJX FileManager \u4E2D\u5B58\u5728\u5D4C\u5957\u6216\u672A\u95ED\u5408\u7684 VALUE \u6761\u76EE\u3002");
            const { rawPath, fileKind } = splitLiberoFileValue(valMatch[1].replace(/\\"/g, '"'));
            currentFile = { rawValue: valMatch[1], rawPath, fileKind, props: /* @__PURE__ */ new Map() };
            continue;
          }
          if (line === "ENDFILE") {
            if (!currentFile) throw new Error("PRJX FileManager \u4E2D\u5B58\u5728\u591A\u4F59\u7684 ENDFILE\u3002");
            topList.files.push(currentFile);
            currentFile = null;
            continue;
          }
          if (currentFile) {
            const eqMatch = line.match(/^([A-Za-z0-9_]+)\s*=\s*"((?:\\.|[^"])*)"$/);
            const spMatch = !eqMatch && line.match(/^([A-Za-z0-9_]+)\s+"((?:\\.|[^"])*)"$/);
            const m = eqMatch || spMatch;
            if (m) currentFile.props.set(m[1].toLowerCase(), m[2].replace(/\\"/g, '"'));
            continue;
          }
        }
        topList.lines.push(line);
      }
      if (stack.length) throw new Error(`PRJX \u4E2D\u5B58\u5728\u672A\u95ED\u5408\u7684 LIST \u5757\uFF1A${stack.at(-1).header}`);
      if (!sawDirective || !keys.has("libero") && !rootLists.some((item) => item.header === "FileManager" || item.header === "REVISIONS")) {
        throw new Error("PRJX \u8BED\u6CD5\u65E0\u6548\uFF1A\u672A\u68C0\u6D4B\u5230 Libero \u5DE5\u7A0B\u7ED3\u6784\u3002");
      }
      const revisions = [];
      let curRev = "";
      for (const revList of rootLists.filter((item) => item.header === "REVISIONS")) {
        for (const line of revList.lines) {
          const revMatch = line.match(/^VALUE\s*=\s*"([^"]+)"\s*,\s*NUM\s*=\s*(\d+)$/i);
          if (revMatch) revisions.push({ name: revMatch[1].trim(), num: revMatch[2] });
          const curMatch = line.match(/^CURREV\s*=\s*(\d+)$/i);
          if (curMatch) curRev = curMatch[1];
        }
      }
      const collectValues = (listNode) => {
        const out = [];
        const walk = (node) => {
          for (const l of node.lines) {
            const m = l.match(/^(?:VALUE|FILE)\s+"((?:\\.|[^"])*)"$/i);
            if (m) out.push(m[1].replace(/\\"/g, '"'));
          }
          for (const child of node.children) walk(child);
        };
        if (listNode) walk(listNode);
        return out;
      };
      const findRoot = (name) => rootLists.find((item) => item.header === name);
      const fileManager = findRoot("FileManager")?.files || [];
      const stimulusValues = [
        ...collectValues(findRoot("AssociatedStimulus")),
        ...collectValues(findRoot("IncludeModuleForSimulation")),
        ...collectValues(findRoot("ActiveTestBenchList"))
      ];
      const simOnlyValues = collectValues(findRoot("ExcludePackageForSynthesis"));
      const synOnlyValues = collectValues(findRoot("ExcludePackageForSimulation"));
      const subBlocks = [];
      for (const child of findRoot("ModuleSubBlockList")?.children || []) {
        const fields = parseQuotedCsv(child.header);
        if (fields.length >= 2) {
          subBlocks.push({
            moduleSpec: fields[0],
            rawPath: fields[1],
            isCore: truth(fields[2]),
            isTestbench: truth(fields[3])
          });
        }
      }
      const newModuleFiles = collectValues(findRoot("NewModulesInfo"));
      return { keys, revisions, curRev, fileManager, stimulusValues, simOnlyValues, synOnlyValues, subBlocks, newModuleFiles };
    }
    function resolveLiberoCandidatePaths(raw, prjxPath, recordedProjectLocation) {
      if (typeof raw !== "string" || !raw.trim()) throw new Error("PRJX \u8DEF\u5F84\u4E3A\u7A7A\u3002");
      if (/[\0\r\n]/.test(raw)) throw new Error(`PRJX \u8DEF\u5F84\u5305\u542B\u4E0D\u652F\u6301\u7684\u63A7\u5236\u5B57\u7B26\uFF1A${JSON.stringify(raw)}`);
      const winProject = /^[a-z]:[\\/]/i.test(prjxPath) || /^\\\\/.test(prjxPath);
      const api = winProject ? path2.win32 : path2;
      const projectRoot = api.dirname(api.resolve(prjxPath));
      const trimmed = raw.trim();
      const projectToken = trimmed.match(/^<project>(?:[\\/](.*))?$/i);
      if (projectToken) {
        const suffix = (projectToken[1] || "").replace(/\\/g, "/");
        return [api.resolve(projectRoot, suffix)];
      }
      const normalized = trimmed.replace(/\\/g, "/");
      if (/^[a-z]:[^/]/i.test(normalized)) throw new Error(`\u4E0D\u652F\u6301\u4F9D\u8D56\u5F53\u524D\u76D8\u76EE\u5F55\u7684\u8DEF\u5F84\uFF1A${raw}`);
      const isWinAbs = /^[a-z]:\//i.test(normalized) || normalized.startsWith("//");
      const isPosixAbs = normalized.startsWith("/") && !normalized.startsWith("//");
      if (!isWinAbs && !isPosixAbs) {
        return [api.resolve(projectRoot, normalized)];
      }
      let rebased = null;
      if (isWinAbs && recordedProjectLocation && (/^[a-z]:[\\/]/i.test(recordedProjectLocation) || /^\\\\/.test(recordedProjectLocation))) {
        const oldRoot = path2.win32.resolve(recordedProjectLocation.replace(/\\/g, "/"));
        const targetWin = path2.win32.resolve(normalized);
        const rel = path2.win32.relative(oldRoot, targetWin);
        if (rel === "") rebased = projectRoot;
        else if (!path2.win32.isAbsolute(rel)) rebased = api.resolve(projectRoot, rel.replace(/\\/g, "/"));
      } else if (isPosixAbs && recordedProjectLocation?.startsWith("/")) {
        const oldRoot = path2.posix.resolve(recordedProjectLocation);
        const rel = path2.posix.relative(oldRoot, path2.posix.resolve(normalized));
        if (rel === "") rebased = projectRoot;
        else if (!path2.posix.isAbsolute(rel)) rebased = api.resolve(projectRoot, rel);
      }
      const direct = isWinAbs ? winProject ? path2.win32.resolve(normalized) : null : !winProject ? path2.resolve(normalized) : null;
      const candidates = unique([rebased, direct].filter(Boolean));
      if (!candidates.length) throw new Error(`\u5F53\u524D\u5E73\u53F0\u65E0\u6CD5\u8BBF\u95EE\u7EDD\u5BF9\u8DEF\u5F84\uFF1A${raw}`);
      return candidates;
    }
    async function resolveLiberoPath(raw, prjxPath, recordedProjectLocation) {
      const candidates = resolveLiberoCandidatePaths(raw, prjxPath, recordedProjectLocation);
      if (candidates.length === 1) return candidates[0];
      for (const candidate of candidates) {
        if (await isFile(candidate)) return candidate;
      }
      return candidates[0];
    }
    async function candidateLiberoIpFiles(cxfPath) {
      const dir = path2.dirname(cxfPath);
      const stem = path2.basename(cxfPath, path2.extname(cxfPath));
      const stubs = [];
      if (path2.extname(cxfPath).toLowerCase() === ".cxf" && await isFile(cxfPath)) {
        try {
          const xml = await readSource(cxfPath, "auto");
          if (!/<!DOCTYPE\b|<!ENTITY\b/i.test(xml) && XMLValidator.validate(xml) === true) {
            const parser = new XMLParser({
              ignoreAttributes: false,
              attributeNamePrefix: "",
              removeNSPrefix: true,
              parseAttributeValue: false,
              parseTagValue: false,
              trimValues: false,
              processEntities: true
            });
            const comp = parser.parse(xml).Component;
            for (const fset of array(comp?.fileSets?.fileSet)) {
              const fsetId = String(fset?.fileSetId || "").toUpperCase();
              if (fsetId && !fsetId.includes("HDL") && !fsetId.includes("VERILOG")) continue;
              for (const f of array(fset?.file)) {
                const name = String(f?.name || "").trim();
                const ftype = String(f?.fileType || "").toLowerCase();
                if (!name) continue;
                const ext = path2.extname(name).toLowerCase();
                if (HDL_EXTENSIONS.has(ext) || /verilog|vhdl/i.test(ftype)) {
                  stubs.push(path2.resolve(dir, name.replace(/\\/g, "/")));
                }
              }
            }
          }
        } catch (_) {
        }
      }
      stubs.push(
        path2.join(dir, `${stem}.v`),
        path2.join(dir, `${stem}.sv`),
        path2.join(dir, `${stem}.vhd`),
        path2.join(dir, `${stem}.vhdl`)
      );
      const netlists = [
        path2.join(dir, `${stem}_sim_netlist.v`),
        path2.join(dir, `${stem}_sim_netlist.vhd`)
      ];
      return { stubs: unique(stubs), netlist: netlists[0], netlists };
    }
    async function readSynplifyOptions(synPrjPaths, prjxPath, recordedProjectLocation) {
      const result = { part: "", top: "", includeDirs: [], defines: [] };
      for (const synPath of synPrjPaths) {
        if (!synPath || !await isFile(synPath)) continue;
        let content = "";
        try {
          content = await readSource(synPath, "auto");
        } catch {
          continue;
        }
        for (const rawLine of content.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line.startsWith("set_option") && !line.startsWith("hdl_param")) continue;
          let words;
          try {
            words = listWords(line);
          } catch {
            continue;
          }
          if (words[0] === "set_option") {
            const opt = words[1];
            const val = words[2] === "-set" ? words[3] : words[2];
            if (opt === "-part" && val && !result.part) result.part = val;
            else if (opt === "-top_module" && val && !result.top) result.top = val.replace(/::.*$/, "").split(".").at(-1);
            else if (opt === "-include_path" && val) {
              for (const part of val.split(/[;]+/).map((s) => s.trim()).filter(Boolean)) {
                try {
                  result.includeDirs.push(await resolveLiberoPath(part, prjxPath, recordedProjectLocation));
                } catch (_) {
                }
              }
            } else if ((opt === "-hdl_define" || opt === "-vlog_define") && val) {
              try {
                result.defines.push(...listWords(val));
              } catch {
                result.defines.push(val);
              }
            }
          } else if (words[0] === "hdl_param" && words[1] === "-set" && words[2]) {
            result.defines.push(words[3] !== void 0 ? `${words[2]}=${words[3]}` : words[2]);
          }
        }
      }
      return result;
    }
    function liberoFileType(rawPath, fileKind) {
      const inferred = inferredType(rawPath);
      if (inferred !== "File") return inferred;
      if (["actgen_cxf", "sd_cxf", "cxf", "sbx", "cxz", "ccz"].includes(fileKind)) return "IP";
      if (fileKind === "pdc" || fileKind === "io_pdc" || fileKind === "fp_pdc") return "PDC";
      if (fileKind === "sdc") return "SDC";
      if (fileKind === "fdc") return "FDC";
      if (fileKind === "ndc") return "NDC";
      if (fileKind === "vhdl") return "VHDL";
      if (["hdl", "tb_hdl", "stimulus", "sim_hdl", "verilog", "systemverilog"].includes(fileKind)) return "Verilog";
      return fileKind || "File";
    }
    async function loadLiberoProject(prjxPath, options = {}) {
      const projectRoot = path2.dirname(prjxPath);
      const projectName = path2.basename(prjxPath, path2.extname(prjxPath));
      const content = await readSource(prjxPath, "auto");
      const parsed = parsePrjx(content);
      const warnings = [];
      const recordedLocation = parsed.keys.get("projectlocation") || "";
      const liberoVersion = parsed.keys.get("libero") || parsed.keys.get("capture") || "";
      const activeRootRaw = parsed.keys.get("activeroot") || "";
      const activeRootTop = activeRootRaw ? activeRootRaw.split("::")[0].trim() : "";
      const sets = parsed.revisions.length ? parsed.revisions.map((rev) => ({ name: rev.name, num: rev.num, type: "DesignSrcs", top: activeRootTop })) : [{ name: "Impl1", num: "1", type: "DesignSrcs", top: activeRootTop }];
      if (new Set(sets.map((set) => set.name)).size !== sets.length || sets.some((set) => !set.name)) {
        throw new Error("Libero \u5DE5\u7A0B Revision \u540D\u79F0\u4E3A\u7A7A\u6216\u91CD\u590D\u3002");
      }
      const byName = new Map(sets.map((set) => [set.name, set]));
      const defaultRev = sets.find((set) => set.num === parsed.curRev) || sets[0];
      const main2 = options.fileset ? byName.get(options.fileset) : defaultRev;
      if (!main2) throw new Error(`\u627E\u4E0D\u5230 fileset\uFF1A${options.fileset}`);
      const selected = /* @__PURE__ */ new Set([main2.name]);
      const includeSimulation = Boolean(options.includeSimulation);
      const resolveSetPaths = async (rawList) => {
        const resolvedSet = /* @__PURE__ */ new Set();
        for (const rawItem of rawList) {
          const { rawPath } = splitLiberoFileValue(rawItem);
          if (!rawPath) continue;
          try {
            resolvedSet.add(key(await resolveLiberoPath(rawPath, prjxPath, recordedLocation)));
          } catch (_) {
          }
        }
        return resolvedSet;
      };
      const stimulusSet = await resolveSetPaths(parsed.stimulusValues);
      const simOnlySet = await resolveSetPaths(parsed.simOnlyValues);
      const synOnlySet = await resolveSetPaths(parsed.synOnlyValues);
      for (const sb of parsed.subBlocks) {
        if (sb.isTestbench && sb.rawPath) {
          try {
            stimulusSet.add(key(await resolveLiberoPath(sb.rawPath, prjxPath, recordedLocation)));
          } catch (_) {
          }
        }
      }
      const designKinds = /* @__PURE__ */ new Set([
        "hdl",
        "tb_hdl",
        "stimulus",
        "sim_hdl",
        "verilog",
        "vhdl",
        "systemverilog",
        "actgen_cxf",
        "sd_cxf",
        "cxf",
        "sbx",
        "cxz",
        "ccz",
        "pdc",
        "io_pdc",
        "fp_pdc",
        "sdc",
        "fdc",
        "ndc",
        "gcf"
      ]);
      const synPrjPaths = [];
      const rawEntries = [];
      for (const entry of parsed.fileManager) {
        if (entry.fileKind === "prj") {
          try {
            synPrjPaths.push(await resolveLiberoPath(entry.rawPath, prjxPath, recordedLocation));
          } catch (_) {
          }
          continue;
        }
        const ext = path2.extname(entry.rawPath).toLowerCase();
        const relevant = entry.fileKind ? designKinds.has(entry.fileKind) : HDL_EXTENSIONS.has(ext) || [".pdc", ".sdc", ".fdc", ".ndc", ".gcf", ".cxf", ".sbx"].includes(ext);
        if (!relevant) continue;
        rawEntries.push(entry);
      }
      if (!rawEntries.length) {
        const fallbackValues = [
          ...parsed.newModuleFiles,
          ...parsed.subBlocks.map((sb) => `${sb.rawPath},${LIBERO_IP_EXTENSIONS.has(path2.extname(sb.rawPath).toLowerCase()) ? "actgen_cxf" : sb.isTestbench ? "tb_hdl" : "hdl"}`)
        ];
        const seenRaw = /* @__PURE__ */ new Set();
        for (const val of fallbackValues) {
          const { rawPath, fileKind } = splitLiberoFileValue(val);
          if (!rawPath || seenRaw.has(rawPath.toLowerCase())) continue;
          seenRaw.add(rawPath.toLowerCase());
          rawEntries.push({ rawPath, fileKind, props: /* @__PURE__ */ new Map() });
        }
      }
      const files = [];
      const seenFileKeys = /* @__PURE__ */ new Set();
      for (const entry of rawEntries) {
        let resolved = null;
        try {
          resolved = await resolveLiberoPath(entry.rawPath, prjxPath, recordedLocation);
        } catch (error) {
          warnings.push(`${main2.name}\uFF1A${error.message}`);
        }
        if (resolved) {
          const fKey = key(resolved);
          if (seenFileKeys.has(fKey)) continue;
          seenFileKeys.add(fKey);
        }
        const disabled = [entry.props.get("disabled"), entry.props.get("is_disabled"), entry.props.get("excluded")].filter(Boolean).some(truth);
        const enabled = !disabled;
        const relToRoot = resolved ? path2.relative(projectRoot, resolved).replace(/\\/g, "/") : "";
        const inStimulusDir = /^stimulus(\/|$)/i.test(relToRoot) || /^<project>[\\/]stimulus[\\/]/i.test(entry.rawPath);
        const isSimOnly = ["tb_hdl", "stimulus", "sim_hdl"].includes(entry.fileKind) || truth(entry.props.get("simulation_only")) || inStimulusDir || Boolean(resolved && (stimulusSet.has(key(resolved)) || simOnlySet.has(key(resolved))));
        const isSynOnly = Boolean(resolved && synOnlySet.has(key(resolved)));
        const usedIn = isSimOnly ? ["simulation"] : isSynOnly ? ["synthesis"] : ["synthesis", "simulation"];
        const sourcePurpose = includeSimulation || usedIn.includes("synthesis");
        let parentOrigin;
        const rawParent = entry.props.get("parent");
        if (rawParent) {
          try {
            parentOrigin = await resolveLiberoPath(rawParent, prjxPath, recordedLocation);
          } catch (_) {
          }
        }
        const isGeneratedStub = Boolean(parentOrigin && LIBERO_IP_EXTENSIONS.has(path2.extname(parentOrigin).toLowerCase()) && HDL_EXTENSIONS.has(path2.extname(entry.rawPath).toLowerCase()));
        files.push({
          path: resolved,
          rawPath: entry.rawPath,
          fileset: main2.name,
          type: isGeneratedStub ? ipStubType(entry.rawPath) : liberoFileType(entry.rawPath, entry.fileKind),
          exists: false,
          existence: "unknown",
          enabled,
          usedIn,
          library: "work",
          generated: isGeneratedStub,
          ...parentOrigin ? { origin: parentOrigin } : {},
          selected: selected.has(main2.name) && sourcePurpose
        });
      }
      await Promise.all(files.map(async (file) => {
        if (file.path) {
          try {
            file.exists = await isFile(file.path);
            file.existence = file.exists ? "exists" : "missing";
          } catch (error) {
            warnings.push(`\u65E0\u6CD5\u68C0\u67E5\u6587\u4EF6 ${file.path}\uFF1A${error.message}`);
          }
        }
        if (file.path && !file.exists && file.enabled && file.selected) warnings.push(`\u5DE5\u7A0B\u6587\u4EF6\u4E0D\u5B58\u5728\uFF1A${file.path}`);
      }));
      const isLiberoIp = (file) => LIBERO_IP_EXTENSIONS.has(path2.extname(file.path || file.rawPath).toLowerCase());
      if (options.includeIpStubs !== false) {
        const seenIp = /* @__PURE__ */ new Set();
        const known = new Set(files.filter((file) => file.path && file.enabled && file.selected).map((file) => key(file.path)));
        const coveredOrigins = new Set(files.filter((file) => file.generated && file.origin && file.enabled && file.selected && file.exists).map((file) => key(file.origin)));
        for (const file of [...files]) {
          if (!file.selected || !file.enabled || !file.exists || !isLiberoIp(file)) continue;
          const ipKey = key(file.path);
          if (seenIp.has(ipKey) || coveredOrigins.has(ipKey)) continue;
          seenIp.add(ipKey);
          const { stubs } = await candidateLiberoIpFiles(file.path);
          for (const candidate of stubs) {
            let exists = false;
            try {
              exists = await isFile(candidate);
            } catch (error) {
              warnings.push(`\u65E0\u6CD5\u68C0\u67E5 IP \u58F0\u660E\uFF1A${error.message}`);
            }
            if (!exists) continue;
            if (!known.has(key(candidate))) {
              files.push({ ...file, path: candidate, rawPath: candidate, type: ipStubType(candidate), exists: true, existence: "exists", generated: true, origin: file.path });
              known.add(key(candidate));
            }
            break;
          }
        }
      }
      const ipReferences = [];
      const seenReferences = /* @__PURE__ */ new Map();
      for (const file of files) {
        if (!file.selected || !file.enabled || !isLiberoIp(file)) continue;
        const identity = file.path ? key(file.path) : `raw:${file.rawPath}`;
        const previous = seenReferences.get(identity);
        if (previous) {
          previous.rawPaths = [.../* @__PURE__ */ new Set([...previous.rawPaths, file.rawPath])];
          previous.filesets = [.../* @__PURE__ */ new Set([...previous.filesets, file.fileset])];
          continue;
        }
        const reference = {
          path: file.path,
          rawPaths: [file.rawPath],
          filesets: [file.fileset],
          existence: file.existence,
          netlistPath: null,
          netlistExistence: "unknown",
          artifactPaths: []
        };
        if (file.path) {
          const { stubs, netlist, netlists } = await candidateLiberoIpFiles(file.path);
          const childStubs = files.filter((f) => f.generated && f.origin && f.path && key(f.origin) === key(file.path)).map((f) => f.path);
          reference.netlistPath = netlist;
          reference.artifactPaths = unique([...childStubs, ...stubs, ...netlists]);
          try {
            let foundNetlist = null;
            for (const candidateNetlistPath of netlists) {
              if (await isFile(candidateNetlistPath)) {
                foundNetlist = candidateNetlistPath;
                break;
              }
            }
            if (foundNetlist) {
              reference.netlistPath = foundNetlist;
              reference.netlistExistence = "exists";
            } else {
              reference.netlistExistence = "missing";
            }
          } catch (error) {
            warnings.push(`\u65E0\u6CD5\u68C0\u67E5 IP \u4EFF\u771F\u7F51\u8868\u5019\u9009\u8DEF\u5F84 ${reference.netlistPath}\uFF1A${error.message}`);
          }
        }
        seenReferences.set(identity, reference);
        ipReferences.push(reference);
      }
      let activePdc = null;
      let activePdcPath = null;
      for (const file of files) {
        if (!file.selected || !file.enabled || !file.exists || !file.path || path2.extname(file.path).toLowerCase() !== ".pdc") continue;
        try {
          const pdcText = await readSource(file.path, "auto");
          const parsedPdc = parsePdc(pdcText);
          file.pdc = parsedPdc;
          if (!activePdc) {
            activePdc = parsedPdc;
            activePdcPath = file.path;
          }
        } catch (error) {
          warnings.push(`PDC ${path2.basename(file.path)}\uFF1A${error.message}`);
        }
      }
      if (!synPrjPaths.length && activeRootTop) {
        const candidateSyn = path2.join(projectRoot, "synthesis", `${activeRootTop}_syn.prj`);
        if (await isFile(candidateSyn)) synPrjPaths.push(candidateSyn);
      }
      const synOpts = await readSynplifyOptions(synPrjPaths, prjxPath, recordedLocation);
      const sourceFiles = unique(files.filter((file) => file.enabled && file.selected && file.exists && HDL_EXTENSIONS.has(path2.extname(file.path).toLowerCase())).map((file) => file.path));
      const includeDirs = [...synOpts.includeDirs];
      const defines = [...synOpts.defines];
      for (const dir of array(options.includeDirs)) {
        if (!dir || !String(dir).trim()) continue;
        try {
          includeDirs.push(resolveXprPath(String(dir).trim(), prjxPath));
        } catch (error) {
          warnings.push(error.message);
        }
      }
      for (const def of array(options.defines)) {
        if (def && String(def).trim()) defines.push(String(def).trim());
      }
      for (const file of sourceFiles.filter((file2) => /\.(vh|svh)$/i.test(file2))) includeDirs.push(path2.dirname(file));
      if (files.some((file) => file.selected && file.enabled && isLiberoIp(file))) {
        warnings.push("Libero IP/SmartGen \u4EC5\u7D22\u5F15\u5DE5\u7A0B\u5DF2\u5217\u51FA\u7684\u6E90\u7801\u53CA\u7CBE\u786E\u5339\u914D\u7684\u73B0\u6709\u751F\u6210\u6A21\u5757\uFF1B\u672A\u542F\u52A8 Libero \u5C55\u5F00\u6216\u751F\u6210\u8F93\u51FA\u3002");
      }
      const family = parsed.keys.get("vendortechnology_family") || "";
      const die = synOpts.part || activePdc?.headerDie || parsed.keys.get("vendortechnology_die") || "";
      const pkg = parsed.keys.get("vendortechnology_package") || "";
      const speed = parsed.keys.get("vendortechnology_speed") || "";
      const part = [family, [die, pkg].filter(Boolean).join("-"), speed.replace(/^-/, "") ? speed : ""].filter(Boolean).join(" ").replace(/\s+-/g, "-");
      const top = activeRootTop || synOpts.top || await inferTopFromSources(
        sourceFiles,
        activePdc?.ports?.length ? { ports: activePdc.ports } : null,
        projectName
      );
      return {
        path: prjxPath,
        root: projectRoot,
        name: projectName,
        part,
        vivadoVersion: liberoVersion,
        liberoVersion,
        projectType: "libero",
        prjxPath,
        pdcPath: activePdcPath,
        pdc: activePdc,
        top,
        filesets: sets.map(({ name, type, top: setTop }) => ({ name, type, top: setTop || top, srcSets: [] })),
        selectedFilesets: [...selected],
        files,
        sourceFiles,
        ipReferences,
        includeSimulation,
        includeDirs: unique(includeDirs),
        defines: [...new Set(defines)],
        warnings: [...new Set(warnings)]
      };
    }
    function isNonProjectSimFile(relativePath) {
      const normalized = String(relativePath || "").replace(/\\/g, "/");
      const segments = normalized.split("/").filter(Boolean);
      const parents = segments.slice(0, -1);
      const base = segments.at(-1) || "";
      if (parents.some((seg) => /^(tb|sim|testbench|simulation)$/i.test(seg))) return true;
      return /^(tb_|.*_tb\.)/i.test(base);
    }
    async function collectNonProjectFiles(rootDir, options = {}) {
      const resolvedRoot = path2.resolve(rootDir);
      const maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth >= 0 ? Math.min(options.maxDepth, 32) : NON_PROJECT_MAX_DEPTH;
      const maxFiles = Number.isInteger(options.maxFiles) && options.maxFiles >= 1 ? Math.min(options.maxFiles, 5e4) : NON_PROJECT_MAX_FILES;
      const excludeRules = array(options.excludeDirs).map((item) => String(item || "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")).filter((rule) => rule && rule !== "." && rule !== "..").map((rule) => ({
        isPath: rule.includes("/"),
        value: process.platform === "win32" ? rule.toLowerCase() : rule
      }));
      const isExcluded = (entryName, fullPath) => {
        if (!excludeRules.length) return false;
        const nameKey = process.platform === "win32" ? entryName.toLowerCase() : entryName;
        const rel = path2.relative(resolvedRoot, fullPath).replace(/\\/g, "/");
        const relKey = process.platform === "win32" ? rel.toLowerCase() : rel;
        return excludeRules.some((rule) => rule.isPath ? relKey === rule.value || relKey.startsWith(`${rule.value}/`) : nameKey === rule.value);
      };
      const files = [];
      const includeHintDirs = [];
      let truncated = false;
      async function walk(currentDir, depth) {
        if (truncated || depth > maxDepth) return;
        let entries = [];
        try {
          entries = await fs2.readdir(currentDir, { withFileTypes: true });
        } catch {
          return;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
        for (const entry of entries) {
          if (truncated) return;
          const fullPath = path2.join(currentDir, entry.name);
          if (entry.isDirectory()) {
            if (NON_PROJECT_SKIP_DIRS.test(entry.name) || isExcluded(entry.name, fullPath)) continue;
            if (/^(inc|include|includes|hdr|headers)$/i.test(entry.name)) {
              includeHintDirs.push(fullPath);
            }
            if (depth < maxDepth) await walk(fullPath, depth + 1);
          } else if (entry.isFile()) {
            const ext = path2.extname(entry.name).toLowerCase();
            if (HDL_EXTENSIONS.has(ext) || CONSTRAINT_EXTENSIONS.has(ext)) {
              if (files.length >= maxFiles) {
                truncated = true;
                return;
              }
              files.push(fullPath);
            }
          }
        }
      }
      await walk(resolvedRoot, 0);
      return { files, includeHintDirs: unique(includeHintDirs), truncated };
    }
    function isWithinDir(targetPath, baseDir) {
      if (!targetPath || !baseDir) return false;
      const resolvedTarget = path2.resolve(targetPath);
      const resolvedBase = path2.resolve(baseDir);
      const rel = path2.relative(resolvedBase, resolvedTarget);
      return rel === "" || rel !== ".." && !rel.startsWith(`..${path2.sep}`) && !path2.isAbsolute(rel);
    }
    async function inferNonProjectTop(sourceFiles, entryFile) {
      if (!sourceFiles.length) return "";
      const entries = [];
      for (let i = 0; i < sourceFiles.length; i += 16) {
        const chunk = sourceFiles.slice(i, i + 16);
        const results = await Promise.all(chunk.map(async (file) => {
          try {
            return [file, await readSource(file, "auto")];
          } catch (_) {
            return null;
          }
        }));
        for (const item of results) if (item) entries.push(item);
      }
      if (!entries.length) return "";
      const index = new HdlIndex();
      index.updateBatch(entries);
      const mods = index.modules();
      if (!mods.length) return "";
      const calledExact = /* @__PURE__ */ new Set();
      const allCalledLower = /* @__PURE__ */ new Set();
      const calledLowerFromVhdl = /* @__PURE__ */ new Set();
      for (const mod of mods) {
        for (const inst of mod.instances.flatMap((i) => [i, ...i.variants || []])) {
          if (!inst?.type) continue;
          calledExact.add(inst.type);
          allCalledLower.add(inst.type.toLowerCase());
          if (mod.vhdl) calledLowerFromVhdl.add(inst.type.toLowerCase());
        }
      }
      const isCalled = (mod) => mod.vhdl ? allCalledLower.has(mod.name.toLowerCase()) : calledExact.has(mod.name) || calledLowerFromVhdl.has(mod.name.toLowerCase());
      const roots = mods.filter((m) => !isCalled(m));
      if (roots.length === 1) return roots[0].name;
      if (roots.length > 1) return "";
      if (entryFile) {
        const entryKey = key(entryFile);
        const entryMod = mods.find((m) => m.path && key(m.path) === entryKey);
        if (entryMod) return entryMod.name;
      }
      return mods[0]?.name || "";
    }
    async function loadNonProject(targetPath, options = {}) {
      const resolvedTarget = path2.resolve(targetPath);
      const stat = await fs2.stat(resolvedTarget);
      let defaultRoot;
      let entryFile = null;
      let nonProjectMode;
      if (stat.isDirectory()) {
        defaultRoot = resolvedTarget;
        nonProjectMode = "directory";
      } else if (stat.isFile() && HDL_EXTENSIONS.has(path2.extname(resolvedTarget).toLowerCase())) {
        defaultRoot = path2.dirname(resolvedTarget);
        entryFile = resolvedTarget;
        nonProjectMode = "file";
      } else {
        throw new Error(`\u975E\u5DE5\u7A0B\u6A21\u5F0F\u4EC5\u652F\u6301\u6E90\u7801\u76EE\u5F55\u6216 HDL \u6E90\u6587\u4EF6\uFF08.v/.sv/.vh/.svh/.vhd/.vhdl\uFF09\uFF1A${resolvedTarget}`);
      }
      const boundaries = unique([
        ...array(options.boundaryRoots),
        ...options.boundaryRoot ? [options.boundaryRoot] : []
      ].filter((v) => typeof v === "string" && v.trim()).map((v) => path2.resolve(v)));
      const matchedBoundaries = boundaries.filter((b) => isWithinDir(resolvedTarget, b)).sort((a, b) => b.length - a.length);
      if (boundaries.length && !matchedBoundaries.length) {
        throw new Error(`\u975E\u5DE5\u7A0B\u6A21\u5F0F\u76EE\u6807\u8D85\u51FA\u5F53\u524D\u6253\u5F00\u76EE\u5F55\u8303\u56F4\uFF1A${resolvedTarget}\uFF08\u6700\u5927\u8303\u56F4\uFF1A${boundaries.join("\u3001")}\uFF09`);
      }
      const boundary = matchedBoundaries[0];
      const root = options.scopeRoot ? path2.resolve(options.scopeRoot) : defaultRoot;
      if (boundary && !isWithinDir(root, boundary)) {
        throw new Error(`\u975E\u5DE5\u7A0B\u6A21\u5F0F\u626B\u63CF\u8303\u56F4\u4E0D\u80FD\u8D85\u51FA\u6253\u5F00\u7684\u672C\u76EE\u5F55\uFF1A${root}\uFF08\u6700\u5927\u8303\u56F4\uFF1A${boundary}\uFF09`);
      }
      if (entryFile && !isWithinDir(entryFile, root)) {
        throw new Error(`\u975E\u5DE5\u7A0B\u6A21\u5F0F\u626B\u63CF\u8303\u56F4\u5FC5\u987B\u5305\u542B\u5165\u53E3\u6587\u4EF6\uFF1A${entryFile}`);
      }
      const boundaryRoot = boundary || root;
      const maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth >= 0 ? Math.min(options.maxDepth, 32) : NON_PROJECT_MAX_DEPTH;
      const maxFiles = Number.isInteger(options.maxFiles) && options.maxFiles >= 1 ? Math.min(options.maxFiles, 5e4) : NON_PROJECT_MAX_FILES;
      const excludeDirs = array(options.excludeDirs).filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim());
      const collected = await collectNonProjectFiles(root, { maxDepth, maxFiles, excludeDirs });
      const warnings = [];
      if (collected.truncated) {
        warnings.push(`\u6E90\u7801\u76EE\u5F55\u6587\u4EF6\u6570\u8D85\u8FC7\u4E0A\u9650\uFF08${maxFiles}\uFF09\uFF0C\u5DF2\u622A\u65AD\u90E8\u5206\u6587\u4EF6\u3002`);
      }
      const collectedFiles = [...collected.files];
      if (entryFile && !collectedFiles.some((file) => key(file) === key(entryFile))) {
        collectedFiles.push(entryFile);
      }
      const designFiles = [];
      const headerFiles = [];
      const simFiles = [];
      const constrFiles = [];
      const makeEntry = (filePath, relPath, fileset, usedIn) => ({
        path: filePath,
        rawPath: relPath,
        fileset,
        type: inferredType(filePath),
        exists: true,
        existence: "exists",
        enabled: true,
        usedIn,
        library: "work",
        generated: false,
        selected: true
      });
      for (const filePath of collectedFiles) {
        const ext = path2.extname(filePath).toLowerCase();
        const relPath = path2.relative(root, filePath).replace(/\\/g, "/");
        if (CONSTRAINT_EXTENSIONS.has(ext)) {
          constrFiles.push(makeEntry(filePath, relPath, "\u7EA6\u675F\u6587\u4EF6", ["synthesis", "implementation"]));
        } else if (ext === ".vh" || ext === ".svh") {
          headerFiles.push(makeEntry(filePath, relPath, "\u5934\u6587\u4EF6", ["synthesis", "simulation"]));
        } else if (isNonProjectSimFile(relPath)) {
          simFiles.push(makeEntry(filePath, relPath, "\u4EFF\u771F\u6E90\u7801", ["simulation"]));
        } else if (HDL_EXTENSIONS.has(ext)) {
          designFiles.push(makeEntry(filePath, relPath, "\u8BBE\u8BA1\u6E90\u7801", ["synthesis", "simulation"]));
        }
      }
      const hdlFiles = [...designFiles, ...headerFiles, ...simFiles];
      const files = [...hdlFiles, ...constrFiles];
      const sourceFiles = unique(hdlFiles.map((file) => file.path));
      const refPath = path2.join(root, ".nonproject");
      const includeDirs = [root, ...collected.includeHintDirs];
      for (const file of sourceFiles.filter((file2) => /\.(vh|svh)$/i.test(file2))) {
        includeDirs.push(path2.dirname(file));
      }
      for (const dir of array(options.includeDirs)) {
        if (!dir || !String(dir).trim()) continue;
        try {
          const resolvedDir = resolveXprPath(String(dir).trim(), refPath);
          if (boundary && !isWithinDir(resolvedDir, boundary)) {
            warnings.push(`\u975E\u5DE5\u7A0B\u6A21\u5F0F\u5DF2\u5FFD\u7565\u8D85\u51FA\u5F53\u524D\u6253\u5F00\u76EE\u5F55\u7684 include \u8DEF\u5F84\uFF1A${resolvedDir}\uFF08\u6700\u5927\u8303\u56F4\uFF1A${boundary}\uFF09`);
            continue;
          }
          includeDirs.push(resolvedDir);
        } catch (error) {
          warnings.push(error.message);
        }
      }
      const defines = [];
      for (const def of array(options.defines)) {
        if (def && String(def).trim()) defines.push(String(def).trim());
      }
      const top = await inferNonProjectTop(sourceFiles, entryFile);
      const filesets = [];
      if (designFiles.length) filesets.push({ name: "\u8BBE\u8BA1\u6E90\u7801", type: "DesignSrcs", top, srcSets: [] });
      if (headerFiles.length) filesets.push({ name: "\u5934\u6587\u4EF6", type: "Headers", top: "", srcSets: [] });
      if (simFiles.length) filesets.push({ name: "\u4EFF\u771F\u6E90\u7801", type: "SimulationSrcs", top: "", srcSets: [] });
      if (constrFiles.length) filesets.push({ name: "\u7EA6\u675F\u6587\u4EF6", type: "Constrs", top: "", srcSets: [] });
      if (!filesets.length) {
        filesets.push({ name: "\u8BBE\u8BA1\u6E90\u7801", type: "DesignSrcs", top: "", srcSets: [] });
        warnings.push(`\u672A\u5728\u76EE\u5F55\u4E2D\u53D1\u73B0 HDL \u6E90\u7801\u6216\u7EA6\u675F\u6587\u4EF6\uFF1A${root}`);
      }
      return {
        path: resolvedTarget,
        root,
        boundaryRoot,
        scopeRoot: root,
        name: path2.basename(root) || root,
        part: "",
        vivadoVersion: "",
        projectType: "nonproject",
        nonProjectMode,
        nonProjectConfig: { maxDepth, maxFiles, excludeDirs },
        entryFile,
        top,
        filesets,
        selectedFilesets: filesets.map((set) => set.name),
        files,
        sourceFiles,
        ipReferences: [],
        includeSimulation: true,
        includeDirs: unique(includeDirs),
        defines: [...new Set(defines)],
        warnings: [...new Set(warnings)]
      };
    }
    async function loadProject2(xprPath, options = {}) {
      const projectPath = path2.resolve(xprPath);
      let stat = null;
      try {
        stat = await fs2.stat(projectPath);
      } catch (error) {
        if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      }
      if (stat?.isDirectory()) return loadNonProject(projectPath, options);
      const ext = path2.extname(projectPath).toLowerCase();
      if (HDL_EXTENSIONS.has(ext)) return loadNonProject(projectPath, options);
      if (ext === ".lpf" || ext === ".ldf") return loadLatticeProject(projectPath, options);
      if (ext === ".prjx") return loadLiberoProject(projectPath, options);
      if (ext !== ".xpr") return loadFilelistProject(projectPath, options);
      const xml = await fs2.readFile(projectPath, "utf8");
      if (/<!DOCTYPE\b|<!ENTITY\b/i.test(xml)) throw new Error("XPR \u4E0D\u652F\u6301 DTD \u6216\u81EA\u5B9A\u4E49\u5B9E\u4F53\u58F0\u660E\u3002");
      const validity = XMLValidator.validate(xml);
      if (validity !== true) throw new Error(`XPR XML \u65E0\u6548\uFF1A${validity.err.msg}\uFF08\u7B2C ${validity.err.line} \u884C\uFF09`);
      const parser = new XMLParser({
        ignoreAttributes: false,
        attributeNamePrefix: "",
        removeNSPrefix: true,
        parseAttributeValue: false,
        parseTagValue: false,
        trimValues: false,
        processEntities: true
      });
      const root = parser.parse(xml).Project;
      if (!root) throw new Error("XML \u6839\u8282\u70B9\u4E0D\u662F Vivado Project\u3002");
      const nodes = array(root.FileSets && root.FileSets.FileSet);
      if (!nodes.length) throw new Error("XPR \u4E2D\u6CA1\u6709 FileSet\u3002");
      const warnings = [];
      const config = properties(root.Configuration, "Option");
      const sets = nodes.map((node) => {
        const props = properties(node.Config, "Option");
        return { name: String(node.Name || ""), type: String(node.Type || ""), top: first(props, "topmodule"), node, props };
      });
      if (new Set(sets.map((set) => set.name)).size !== sets.length || sets.some((set) => !set.name)) {
        throw new Error("XPR FileSet \u540D\u79F0\u4E3A\u7A7A\u6216\u91CD\u590D\u3002");
      }
      const isDesign = (set) => /^(designsrcs|design)$/i.test(set.type) || !set.type && /^sources?_1$/i.test(set.name);
      const isSimulation = (set) => /^simulationsrcs$/i.test(set.type);
      const byName = new Map(sets.map((set) => [set.name, set]));
      const runs = array(root.Runs && root.Runs.Run);
      const activeRun = runs.find((run) => run.Id === root.Runs?.SynthRun) || runs.find((run) => /synth/i.test(run.Type || "") && run.State === "current" && isDesign(byName.get(run.SrcSet) || {}));
      const activeName = first(config, "activesrcset") || first(config, "activesourceset") || activeRun?.SrcSet;
      const main2 = options.fileset ? byName.get(options.fileset) : (byName.get(activeName) && isDesign(byName.get(activeName)) ? byName.get(activeName) : null) || sets.find((set) => set.name === "sources_1" && isDesign(set)) || sets.find(isDesign);
      if (!main2) throw new Error(options.fileset ? `\u627E\u4E0D\u5230 fileset\uFF1A${options.fileset}` : "XPR \u4E2D\u6CA1\u6709\u53EF\u9009\u7684\u8BBE\u8BA1 fileset\u3002");
      if (!isDesign(main2) && !isSimulation(main2) && !/^blocksrcs$/i.test(main2.type)) {
        throw new Error(`fileset ${main2.name} \u4E0D\u5305\u542B\u8BBE\u8BA1\u6216\u4EFF\u771F\u6E90\u6587\u4EF6\u3002`);
      }
      const selected = /* @__PURE__ */ new Set([main2.name, ...sets.filter((set) => /^blocksrcs$/i.test(set.type)).map((set) => set.name)]);
      const visit = (set, stack = /* @__PURE__ */ new Set()) => {
        if (stack.has(set.name)) throw new Error(`fileset SrcSet \u5B58\u5728\u5FAA\u73AF\uFF1A${[...stack, set.name].join(" \u2192 ")}`);
        const next = /* @__PURE__ */ new Set([...stack, set.name]);
        for (const name of set.props.get("srcset") || []) {
          const dependency = byName.get(name);
          if (!dependency) {
            warnings.push(`fileset ${set.name} \u5F15\u7528\u4E86\u4E0D\u5B58\u5728\u7684 SrcSet\uFF1A${name}`);
            continue;
          }
          selected.add(name);
          visit(dependency, next);
        }
      };
      if (isSimulation(main2)) visit(main2);
      if (options.includeSimulation) {
        const activeSim = byName.get(first(config, "activesimset")) || sets.find(isSimulation);
        if (activeSim && isSimulation(activeSim)) {
          selected.add(activeSim.name);
          visit(activeSim);
        }
      }
      const includeSimulation = Boolean(options.includeSimulation || isSimulation(main2));
      const defaultLibrary = first(config, "defaultlib", "xil_defaultlib");
      const files = [];
      for (const set of sets) {
        for (const node of array(set.node.File)) {
          const attrs = properties(node.FileInfo, "Attr");
          const rawPath = String(node.Path || "");
          let resolved = null;
          try {
            resolved = resolveXprPath(rawPath, projectPath);
          } catch (error) {
            warnings.push(`${set.name}\uFF1A${error.message}`);
          }
          const enabled = ![...attrs.get("autodisabled") || [], ...attrs.get("isdisabled") || []].some(truth) && !(attrs.get("isenabled") || []).some(falsehood);
          const usedIn = [...new Set((attrs.get("usedin") || []).flatMap((value) => value.toLowerCase().split(/[\s,;]+/)).filter(Boolean))];
          const sourcePurpose = includeSimulation || (!usedIn.length || usedIn.some((value) => ["synthesis", "implementation"].includes(value))) && !(attrs.get("usedinsynthesis") || []).some(falsehood);
          files.push({
            path: resolved,
            rawPath,
            fileset: set.name,
            type: first(attrs, "filetype", inferredType(rawPath)),
            exists: false,
            existence: "unknown",
            enabled,
            usedIn,
            library: first(attrs, "library", defaultLibrary),
            generated: false,
            selected: selected.has(set.name) && sourcePurpose
          });
        }
      }
      await Promise.all(files.map(async (file) => {
        if (file.path) {
          try {
            file.exists = await isFile(file.path);
            file.existence = file.exists ? "exists" : "missing";
          } catch (error) {
            warnings.push(`\u65E0\u6CD5\u68C0\u67E5\u6587\u4EF6 ${file.path}\uFF1A${error.message}`);
          }
        }
        if (file.path && !file.exists && file.enabled && file.selected) warnings.push(`\u5DE5\u7A0B\u6587\u4EF6\u4E0D\u5B58\u5728\uFF1A${file.path}`);
      }));
      if (options.includeIpStubs !== false) {
        const seenIp = /* @__PURE__ */ new Set();
        const known = new Set(files.filter((file) => file.path && file.enabled && file.selected).map((file) => key(file.path)));
        for (const file of [...files]) {
          if (!file.selected || !file.enabled || !file.exists || path2.extname(file.path).toLowerCase() !== ".xci") continue;
          if (seenIp.has(key(file.path))) continue;
          seenIp.add(key(file.path));
          for (const candidate of candidateStubs(file.path, projectPath)) {
            let exists = false;
            try {
              exists = await isFile(candidate);
            } catch (error) {
              warnings.push(`\u65E0\u6CD5\u68C0\u67E5 IP \u58F0\u660E\uFF1A${error.message}`);
            }
            if (!exists) continue;
            if (!known.has(key(candidate))) {
              files.push({ ...file, path: candidate, rawPath: candidate, type: ipStubType(candidate), exists: true, generated: true, origin: file.path });
              known.add(key(candidate));
            }
            break;
          }
        }
      }
      const designFileset = isDesign(main2) ? main2.name : sets.find((set) => selected.has(set.name) && isDesign(set))?.name || "sources_1";
      const ipReferences = [];
      const seenReferences = /* @__PURE__ */ new Map();
      for (const file of files) {
        if (!file.selected || !file.enabled || path2.extname(file.path || file.rawPath).toLowerCase() !== ".xci") continue;
        const identity = file.path ? key(file.path) : `raw:${file.rawPath}`;
        const previous = seenReferences.get(identity);
        if (previous) {
          previous.rawPaths = [.../* @__PURE__ */ new Set([...previous.rawPaths, file.rawPath])];
          previous.filesets = [.../* @__PURE__ */ new Set([...previous.filesets, file.fileset])];
          continue;
        }
        const reference = {
          path: file.path,
          rawPaths: [file.rawPath],
          filesets: [file.fileset],
          existence: file.existence,
          netlistPath: null,
          netlistExistence: "unknown",
          artifactPaths: []
        };
        if (file.path) {
          const name = path2.basename(file.path, path2.extname(file.path));
          const netlistV = candidateNetlist(file.path, projectPath, designFileset);
          const netlistDir = path2.dirname(netlistV);
          const netlistVhd = path2.join(netlistDir, `${name}_sim_netlist.vhd`);
          const xciDir = path2.dirname(file.path);
          reference.netlistPath = netlistV;
          reference.artifactPaths = unique([
            ...candidateStubs(file.path, projectPath),
            path2.join(netlistDir, `${name}_stub.v`),
            path2.join(netlistDir, `${name}_stub.vhd`),
            netlistV,
            netlistVhd,
            path2.join(xciDir, `${name}_sim_netlist.v`),
            path2.join(xciDir, `${name}_sim_netlist.vhd`)
          ]);
          try {
            if (await isFile(netlistV)) {
              reference.netlistPath = netlistV;
              reference.netlistExistence = "exists";
            } else if (await isFile(netlistVhd)) {
              reference.netlistPath = netlistVhd;
              reference.netlistExistence = "exists";
            } else {
              reference.netlistExistence = "missing";
            }
          } catch (error) {
            warnings.push(`\u65E0\u6CD5\u68C0\u67E5 IP \u4EFF\u771F\u7F51\u8868\u5019\u9009\u8DEF\u5F84 ${reference.netlistPath}\uFF1A${error.message}`);
          }
        }
        seenReferences.set(identity, reference);
        ipReferences.push(reference);
      }
      const sourceFiles = unique(files.filter((file) => file.enabled && file.selected && file.exists && HDL_EXTENSIONS.has(path2.extname(file.path).toLowerCase())).map((file) => file.path));
      const includeDirs = [];
      const defines = [];
      const addValues = (values, target, resolve) => {
        for (const value of values) {
          try {
            target.push(resolve ? resolveXprPath(value, projectPath) : value);
          } catch (error) {
            warnings.push(error.message);
          }
        }
      };
      for (const set of sets.filter((set2) => selected.has(set2.name))) {
        for (const [propertyName, target, resolve] of [["includedirs", includeDirs, true], ["verilogdefines", defines, false], ["verilogdefine", defines, false]]) {
          for (const value of set.props.get(propertyName) || []) {
            try {
              addValues(listWords(value), target, resolve);
            } catch (error) {
              warnings.push(`${set.name} ${propertyName}\uFF1A${error.message}`);
            }
          }
        }
      }
      addValues(array(options.includeDirs), includeDirs, true);
      addValues(array(options.defines), defines, false);
      for (const file of sourceFiles.filter((file2) => /\.(vh|svh)$/i.test(file2))) includeDirs.push(path2.dirname(file));
      const version = xml.match(/Product Version:\s*Vivado\s+v?([^\s<(]+)/i)?.[1] || first(config, "simulatorversionxsim");
      if (files.some((file) => file.selected && file.enabled && /\.(xci|xcix|bd)$/i.test(file.path || file.rawPath))) {
        warnings.push("IP \u548C Block Design \u4EC5\u7D22\u5F15\u5DE5\u7A0B\u5DF2\u5217\u51FA\u7684\u6E90\u7801\u53CA\u7CBE\u786E\u5339\u914D\u7684\u73B0\u6709 IP stub\uFF1B\u672A\u542F\u52A8 Vivado \u5C55\u5F00\u6216\u751F\u6210\u8F93\u51FA\u3002");
      }
      return {
        path: projectPath,
        root: path2.dirname(projectPath),
        name: path2.basename(projectPath, path2.extname(projectPath)),
        part: first(config, "part"),
        vivadoVersion: version,
        top: main2.top,
        filesets: sets.map(({ name, type, top, props }) => ({ name, type, top, srcSets: [...props.get("srcset") || []] })),
        selectedFilesets: [...selected],
        files,
        sourceFiles,
        ipReferences,
        includeSimulation,
        includeDirs: unique(includeDirs),
        defines: [...new Set(defines)],
        warnings: [...new Set(warnings)]
      };
    }
    function filelist2(project, baseDirectory, options = {}) {
      const comment = (value) => value === void 0 || value === null || value === "" ? "not recorded" : String(value).replace(/[\r\n\0]/g, " ");
      const slash = (value) => comment(value).replace(/\\/g, "/");
      const displayPath = (file) => {
        const api = /^[a-z]:[\\/]/i.test(file) || /^\\\\/.test(file) ? path2.win32 : path2;
        let display = baseDirectory ? api.relative(api.resolve(baseDirectory), file) : file;
        display = display.replace(/\\/g, "/");
        if (/[\r\n\0"]/.test(display)) throw new Error(`\u65E0\u6CD5\u5C06\u8DEF\u5F84\u5199\u5165\u5355\u884C filelist\uFF1A${JSON.stringify(display)}`);
        return /[\s#]/.test(display) ? `"${display}"` : display;
      };
      const references = project.ipReferences || [];
      const artifacts = new Set(references.flatMap((reference) => reference.artifactPaths).filter(Boolean).map(key));
      for (const file of project.files || []) if (file.generated && file.origin && file.path) artifacts.add(key(file.path));
      const sources = project.sourceFiles.filter((file) => !artifacts.has(key(file)));
      const lines = [
        "// FPGA Workbench: static XPR source filelist; XPR order, NOT elaborated compile order.",
        `// Output file: ${slash(options.outputPath)}`,
        `// Project: ${comment(project.name)}`,
        `// XPR: ${slash(project.path)}`,
        ...project.projectType === "lattice" ? [
          `// Lattice LDF: ${slash(project.ldfPath)}`,
          `// Lattice LPF: ${slash(project.lpfPath)}`,
          ...project.lpf ? [`// LPF constraints: locates ${project.lpf.locates.length}; iobufs ${project.lpf.iobufs.length}; frequencies ${project.lpf.frequencies.length}`] : []
        ] : [],
        ...project.projectType === "libero" ? [
          `// Libero PRJX: ${slash(project.prjxPath || project.path)}`,
          `// Libero PDC: ${slash(project.pdcPath)}`,
          ...project.pdc ? [`// PDC constraints: ios ${project.pdc.ios.length}; iobanks ${project.pdc.iobanks.length}`] : []
        ] : [],
        ...project.projectType === "nonproject" ? [
          `// Mode: Non-project (${comment(project.nonProjectMode || "directory")})`,
          `// Source root: ${slash(project.root)}`
        ] : [],
        `// Part: ${comment(project.part)}`,
        `// XPR-recorded Vivado version: ${comment(project.vivadoVersion)} (not the installed tool version).`,
        `// Exported at (ISO 8601 with timezone): ${comment(options.exportedAt || (/* @__PURE__ */ new Date()).toISOString())}`,
        `// Selected filesets: ${comment(project.selectedFilesets?.join(", "))}`,
        `// Top: ${comment(options.top || project.top)}`,
        `// Scope: enabled, selected, existing Verilog/SystemVerilog/VHDL sources and headers; simulation indexing ${project.includeSimulation ? "included" : "excluded"}.`,
        "// IP stubs and matching simulation netlists are excluded from active paths; XCI/netlist references below are comments only.",
        "// Candidate netlist paths are inferred from XPR layout; existence does not establish generation, usage or compile order.",
        `// Counts: active source paths ${sources.length}; XCI references ${references.length}.`,
        "// Include directories and macro definitions remain available in project status information.",
        baseDirectory ? "// Paths relative to this filelist directory." : "// Absolute source paths.",
        "",
        "// ---------------- Active RTL sources and headers ----------------"
      ];
      for (const file of sources) lines.push(displayPath(file));
      if (references.length) lines.push("", "// ---------------- IP references (comments only; checked when XPR was loaded) ----------------");
      for (const reference of references) {
        for (const raw of reference.rawPaths) lines.push(`// XCI original path: ${comment(raw)}`);
        lines.push(`// XCI resolved [${comment(reference.existence)}]: ${reference.path ? displayPath(reference.path) : "unresolved"}`);
        lines.push(`// Simulation netlist candidate [${comment(reference.netlistExistence)}]: ${reference.netlistPath ? displayPath(reference.netlistPath) : "unresolved"}`);
      }
      return `${lines.join("\n")}
`;
    }
    module2.exports = { loadProject: loadProject2, loadNonProject, collectNonProjectFiles, isWithinDir, resolveXprPath, resolveLiberoPath, filelist: filelist2, parseLpf, parsePdc, parsePrjx };
  }
});

// src/filelist-cli.js
var fs = require("node:fs/promises");
var path = require("node:path");
var { randomUUID } = require("node:crypto");
var { loadProject, filelist } = require_xpr();
var HELP = `FPGA Workbench: export a static XPR source filelist (Node.js 20+).

Usage:
  node export-filelist.cjs --xpr <project.xpr> --out <sources.f> [options]

Options:
  --fileset <name>  Select a fileset instead of the active design fileset.
  --top <module>    Record an explicit top module in the filelist header.
  --with-sim        Include the active simulation fileset in the static scope.
  --force           Replace an existing output; project inputs remain protected.
  --help            Show this help without exporting.

Paths are relative to the output file directory (absolute across Windows drives).
This does not run Vivado, elaborate a design, generate IP or determine compile order.
`;
function parseArgs(args) {
  const values = /* @__PURE__ */ new Set(["--xpr", "--lpf", "--ldf", "--prjx", "--out", "--fileset", "--top"]);
  const switches = /* @__PURE__ */ new Set(["--with-sim", "--force", "--help"]);
  const parsed = {};
  const seen = /* @__PURE__ */ new Set();
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (!values.has(flag) && !switches.has(flag)) throw new Error(`\u672A\u77E5\u53C2\u6570\uFF1A${flag}`);
    if (seen.has(flag)) throw new Error(`\u53C2\u6570\u91CD\u590D\uFF1A${flag}`);
    seen.add(flag);
    if (values.has(flag)) {
      const value = args[++i];
      if (typeof value !== "string" || !value.trim() || value.startsWith("--")) throw new Error(`\u53C2\u6570 ${flag} \u7F3A\u5C11\u503C\u3002`);
      parsed[flag.slice(2)] = value;
    } else parsed[flag.slice(2)] = true;
  }
  if (parsed.help) {
    if (seen.size !== 1) throw new Error("--help \u4E0D\u80FD\u4E0E\u5BFC\u51FA\u53C2\u6570\u540C\u65F6\u4F7F\u7528\u3002");
    return parsed;
  }
  const projectFlags = [parsed.xpr, parsed.lpf, parsed.ldf, parsed.prjx].filter(Boolean);
  if (projectFlags.length > 1) throw new Error("\u53C2\u6570\u91CD\u590D\uFF1A\u4E0D\u80FD\u540C\u65F6\u6307\u5B9A\u591A\u4E2A\u5DE5\u7A0B\u6587\u4EF6\u53C2\u6570\u3002");
  parsed.xpr = projectFlags[0];
  if (!parsed.xpr || !parsed.out) throw new Error("\u5FC5\u987B\u63D0\u4F9B --xpr <project.xpr>\uFF08\u6216 --lpf / --ldf / --prjx\uFF09\u548C --out <sources.f>\u3002");
  return parsed;
}
var canonical = (file) => {
  const resolved = path.resolve(file);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
};
async function statOrMissing(file, options) {
  try {
    return await fs.stat(file, options);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
}
async function realComparable(file) {
  let current = path.resolve(file);
  const suffix = [];
  for (; ; ) {
    try {
      return canonical(path.join(await fs.realpath(current), ...suffix.reverse()));
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      suffix.push(path.basename(current));
      current = parent;
    }
  }
}
async function checkOutput(project, output, force) {
  const inputs = [...new Set([
    project.path,
    project.ldfPath,
    project.lpfPath,
    project.prjxPath,
    project.pdcPath,
    ...project.files.map((file) => file.path),
    ...project.ipReferences.flatMap((reference) => [reference.path, ...reference.artifactPaths])
  ].filter(Boolean))];
  const outputPath = canonical(output);
  const actualOutput = await realComparable(output);
  const outputStat = await statOrMissing(output, { bigint: true });
  for (const input of inputs) {
    if (outputPath === canonical(input) || actualOutput === await realComparable(input)) {
      throw new Error(`\u8F93\u51FA\u8DEF\u5F84\u6307\u5411\u5DE5\u7A0B\u8F93\u5165\u6587\u4EF6\u6216 IP \u53C2\u8003\u5DE5\u4EF6\uFF0C\u62D2\u7EDD\u8986\u76D6\uFF1A${output}`);
    }
    if (outputStat) {
      const inputStat = await statOrMissing(input, { bigint: true });
      if (inputStat && outputStat.dev === inputStat.dev && outputStat.ino === inputStat.ino) {
        throw new Error(`\u8F93\u51FA\u4E0E\u5DE5\u7A0B\u8F93\u5165\u6587\u4EF6\u6216 IP \u53C2\u8003\u5DE5\u4EF6\u5177\u6709\u76F8\u540C\u6587\u4EF6\u8EAB\u4EFD\uFF0C\u62D2\u7EDD\u8986\u76D6\uFF1A${output}`);
      }
    }
  }
  let existing;
  try {
    existing = await fs.lstat(output);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (existing?.isSymbolicLink()) throw new Error(`\u8F93\u51FA\u8DEF\u5F84\u662F\u7B26\u53F7\u94FE\u63A5\uFF0C\u62D2\u7EDD\u8986\u76D6\uFF1A${output}`);
  if (existing && !existing.isFile()) throw new Error(`\u8F93\u51FA\u8DEF\u5F84\u4E0D\u662F\u666E\u901A\u6587\u4EF6\uFF1A${output}`);
  if (existing && !force) throw new Error(`\u8F93\u51FA\u6587\u4EF6\u5DF2\u5B58\u5728\uFF1B\u5982\u9700\u66FF\u6362\u72EC\u7ACB\u5BFC\u51FA\u6587\u4EF6\uFF0C\u8BF7\u663E\u5F0F\u4F7F\u7528 --force\uFF1A${output}`);
  const parent = await statOrMissing(path.dirname(output));
  if (!parent?.isDirectory()) throw new Error(`\u8F93\u51FA\u7236\u76EE\u5F55\u4E0D\u5B58\u5728\u6216\u4E0D\u662F\u76EE\u5F55\uFF1A${path.dirname(output)}`);
}
async function main(args = process.argv.slice(2), io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  try {
    const options = parseArgs(args);
    if (options.help) {
      stdout.write(HELP);
      return 0;
    }
    const xpr = path.resolve(options.xpr);
    const output = path.resolve(options.out);
    const project = await loadProject(xpr, { fileset: options.fileset, includeSimulation: Boolean(options["with-sim"]) });
    await checkOutput(project, output, Boolean(options.force));
    const text = filelist(project, path.dirname(output), { outputPath: output, top: options.top });
    if (options.force) {
      const temporary = path.join(path.dirname(output), `.${path.basename(output)}.${randomUUID()}.tmp`);
      try {
        await fs.writeFile(temporary, text, { encoding: "utf8", flag: "wx" });
        await fs.rename(temporary, output);
      } finally {
        await fs.rm(temporary, { force: true });
      }
    } else await fs.writeFile(output, text, { encoding: "utf8", flag: "wx" });
    stdout.write(`\u5DF2\u5BFC\u51FA\u9759\u6001 XPR Filelist\uFF1A${output}
`);
    for (const warning of project.warnings) stderr.write(`\u8B66\u544A\uFF08\u9759\u6001 XPR\uFF09\uFF1A${warning}
`);
    return 0;
  } catch (error) {
    stderr.write(`Filelist \u5BFC\u51FA\u5931\u8D25\uFF1A${error.message}
`);
    return 1;
  }
}
if (require.main === module) void main().then((code) => {
  process.exitCode = code;
});
module.exports = { main, parseArgs };
