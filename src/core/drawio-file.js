// Shared .drawio file handling: pages, compression, cells with their source
// spans, structural validation and serialization.
//
// The parser keeps the offset of every element in the source text, so tools
// that change a diagram can replace or insert single cells and leave every
// other byte of the file as it was.

import { createHash } from "node:crypto";
import pako from "pako";

// ---------------------------------------------------------------------------
// Low-level XML scanning
// ---------------------------------------------------------------------------

const NAME = /[A-Za-z_][\w:.-]*/y;
const ATTR = /\s+([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
const XML_ENTITY = /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g;
const HTML_ENTITY = /&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g;
const NAMED_HTML_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  deg: "°",
  micro: "µ",
  plusmn: "±",
  times: "×",
  Omega: "Ω",
  ohm: "Ω",
};

/** 1-based line number of an offset, for error messages. */
export function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function numericEntity(code) {
  const n = code[1] === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
  return Number.isFinite(n) ? String.fromCodePoint(n) : null;
}

/** Decode the five XML entities and numeric references (attribute values). */
export function decodeXmlEntities(s) {
  return s.replace(XML_ENTITY, (m, code) => {
    if (code[0] === "#") return numericEntity(code) ?? m;
    return NAMED_HTML_ENTITIES[code];
  });
}

/** Encode an attribute value the way draw.io writes it. */
export function encodeAttr(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r/g, "&#xd;")
    .replace(/\n/g, "&#xa;")
    .replace(/\t/g, "&#x9;");
}

/**
 * Parse one element starting at `start` (text[start] === "<").
 * Returns {name, attrs: [{name, value, raw}], children, start, end, openEnd,
 * closeStart, selfClosing}. Offsets index into `text`; `end` is exclusive.
 * Text nodes are skipped (diagram cells carry none); comments and processing
 * instructions inside an element are skipped.
 */
export function parseElement(text, start) {
  if (text[start] !== "<") {
    throw new Error(`Expected "<" at line ${lineOf(text, start)}`);
  }
  NAME.lastIndex = start + 1;
  const nm = NAME.exec(text);
  if (!nm) throw new Error(`Malformed tag at line ${lineOf(text, start)}`);
  const el = {
    name: nm[0],
    attrs: [],
    children: [],
    start,
    end: -1,
    openEnd: -1,
    closeStart: -1,
    selfClosing: false,
  };
  let i = NAME.lastIndex;
  for (;;) {
    ATTR.lastIndex = i;
    const am = ATTR.exec(text);
    if (am) {
      const raw = am[2] !== undefined ? am[2] : am[3];
      el.attrs.push({ name: am[1], raw, value: decodeXmlEntities(raw) });
      i = ATTR.lastIndex;
      continue;
    }
    while (i < text.length && /\s/.test(text[i])) i++;
    if (text.startsWith("/>", i)) {
      el.selfClosing = true;
      el.end = i + 2;
      el.openEnd = el.end;
      return el;
    }
    if (text[i] === ">") {
      el.openEnd = i + 1;
      break;
    }
    throw new Error(`Malformed attribute in <${el.name}> at line ${lineOf(text, i)}`);
  }
  i = el.openEnd;
  for (;;) {
    const lt = text.indexOf("<", i);
    if (lt < 0) throw new Error(`Unclosed <${el.name}> from line ${lineOf(text, start)}`);
    if (text.startsWith("<!--", lt)) {
      const ce = text.indexOf("-->", lt + 4);
      if (ce < 0) throw new Error(`Unclosed comment at line ${lineOf(text, lt)}`);
      i = ce + 3;
      continue;
    }
    if (text.startsWith("<?", lt)) {
      const pe = text.indexOf("?>", lt + 2);
      if (pe < 0) throw new Error(`Unclosed processing instruction at line ${lineOf(text, lt)}`);
      i = pe + 2;
      continue;
    }
    if (text.startsWith("</", lt)) {
      NAME.lastIndex = lt + 2;
      const cm = NAME.exec(text);
      if (!cm || cm[0] !== el.name) {
        throw new Error(
          `Mismatched closing tag at line ${lineOf(text, lt)}: expected </${el.name}>`
        );
      }
      const gt = text.indexOf(">", NAME.lastIndex);
      el.closeStart = lt;
      el.end = gt + 1;
      return el;
    }
    const child = parseElement(text, lt);
    el.children.push(child);
    i = child.end;
  }
}

/** Attributes of a parsed element as a plain object (decoded values). */
export function attrMap(el) {
  const out = {};
  for (const a of el.attrs) out[a.name] = a.value;
  return out;
}

// ---------------------------------------------------------------------------
// Compression (draw.io "compressed" diagram pages)
// ---------------------------------------------------------------------------

/** Inverse of draw.io page compression: base64 -> inflateRaw -> decodeURIComponent. */
export function decompressPage(data) {
  const bytes = Buffer.from(data.trim(), "base64");
  const inflated = pako.inflateRaw(bytes, { to: "string" });
  return decodeURIComponent(inflated);
}

/** draw.io page compression: encodeURIComponent -> deflateRaw -> base64. */
export function compressPage(xml) {
  return Buffer.from(pako.deflateRaw(encodeURIComponent(xml))).toString("base64");
}

// ---------------------------------------------------------------------------
// File and page loading
// ---------------------------------------------------------------------------

export function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Split a .drawio / .xml document into pages.
 *
 * Returns {text, sha256, format: "mxfile" | "mxGraphModel", pages}. Each page:
 * {index, id, name, compressed, diagram: {start, end, innerStart, innerEnd} | null,
 *  modelXml, modelStart (offset of modelXml in text, null when compressed)}.
 */
export function loadDocument(text) {
  const doc = { text, sha256: sha256(text), format: null, pages: [] };
  const mxfileAt = findTag(text, "mxfile", 0);
  if (mxfileAt >= 0) {
    doc.format = "mxfile";
    let at = findTag(text, "diagram", mxfileAt);
    while (at >= 0) {
      const page = loadDiagramPage(text, at, doc.pages.length);
      doc.pages.push(page);
      at = findTag(text, "diagram", page.diagram.end);
    }
    if (doc.pages.length === 0) throw new Error("The <mxfile> holds no <diagram> page");
    return doc;
  }
  const modelAt = findTag(text, "mxGraphModel", 0);
  if (modelAt < 0) throw new Error("No <mxfile> or <mxGraphModel> element found");
  const model = parseElement(text, modelAt);
  doc.format = "mxGraphModel";
  doc.pages.push({
    index: 0,
    id: null,
    name: null,
    compressed: false,
    diagram: null,
    modelXml: text.slice(model.start, model.end),
    modelStart: model.start,
  });
  return doc;
}

/** Index of the next start tag `<name` (followed by space, ">" or "/"), or -1. */
function findTag(text, name, from) {
  const re = new RegExp(`<${name}(?=[\\s/>])`, "g");
  re.lastIndex = from;
  const m = re.exec(text);
  return m ? m.index : -1;
}

function loadDiagramPage(text, at, index) {
  // Parse only the start tag; the inner content may be compressed text.
  const startTag = parseStartTagOnly(text, at);
  const attrs = attrMap(startTag);
  const page = {
    index,
    id: attrs.id ?? null,
    name: attrs.name ?? null,
    compressed: false,
    diagram: null,
    modelXml: null,
    modelStart: null,
  };
  if (startTag.selfClosing) {
    throw new Error(`Page ${index} (${page.name}) is empty`);
  }
  const close = text.indexOf("</diagram>", startTag.openEnd);
  if (close < 0) throw new Error(`Unclosed <diagram> at line ${lineOf(text, at)}`);
  page.diagram = { start: at, end: close + "</diagram>".length, innerStart: startTag.openEnd, innerEnd: close };
  const inner = text.slice(startTag.openEnd, close);
  const modelRel = inner.search(/<mxGraphModel(?=[\s/>])/);
  if (modelRel >= 0) {
    const model = parseElement(text, startTag.openEnd + modelRel);
    page.modelXml = text.slice(model.start, model.end);
    page.modelStart = model.start;
  } else if (inner.trim()) {
    page.compressed = true;
    try {
      page.modelXml = decompressPage(inner);
    } catch (e) {
      throw new Error(`Page ${index} (${page.name}): cannot decompress: ${e.message}`);
    }
  } else {
    throw new Error(`Page ${index} (${page.name}) has no content`);
  }
  return page;
}

function parseStartTagOnly(text, at) {
  NAME.lastIndex = at + 1;
  const nm = NAME.exec(text);
  const el = { name: nm[0], attrs: [], openEnd: -1, selfClosing: false, start: at };
  let i = NAME.lastIndex;
  for (;;) {
    ATTR.lastIndex = i;
    const am = ATTR.exec(text);
    if (am) {
      const raw = am[2] !== undefined ? am[2] : am[3];
      el.attrs.push({ name: am[1], raw, value: decodeXmlEntities(raw) });
      i = ATTR.lastIndex;
      continue;
    }
    while (i < text.length && /\s/.test(text[i])) i++;
    if (text.startsWith("/>", i)) {
      el.selfClosing = true;
      el.openEnd = i + 2;
      return el;
    }
    if (text[i] === ">") {
      el.openEnd = i + 1;
      return el;
    }
    throw new Error(`Malformed <${el.name}> tag at line ${lineOf(text, i)}`);
  }
}

/**
 * Pick pages by name or 0-based index. `page` undefined -> all pages.
 * Throws with the list of page names when nothing matches.
 */
export function selectPages(doc, page) {
  if (page === undefined || page === null || page === "") return doc.pages;
  const byIndex =
    typeof page === "number" || /^\d+$/.test(String(page))
      ? doc.pages.filter((p) => p.index === Number(page))
      : [];
  const byName = doc.pages.filter((p) => p.name === String(page));
  const found = byName.length ? byName : byIndex;
  if (!found.length) {
    throw new Error(
      `Page "${page}" not found. Pages: ${pageNames(doc).map((n, i) => `${i}: ${n}`).join(", ")}`
    );
  }
  return found;
}

export function pageNames(doc) {
  return doc.pages.map((p) => p.name ?? `Page-${p.index + 1}`);
}

// ---------------------------------------------------------------------------
// Model and cells
// ---------------------------------------------------------------------------

/**
 * Parse an mxGraphModel string into its cells.
 *
 * Returns {model (element), root (element), cells}. Each cell:
 * {id, tag, wrapper, element, start, end, indent, value, properties, parent,
 *  style (raw string), styleMap, vertex, edge, source, target, geometry,
 *  points, sourcePoint, targetPoint}. `start` / `end` index into modelXml.
 */
export function parseModel(modelXml) {
  const model = parseElement(modelXml, modelXml.search(/<mxGraphModel(?=[\s/>])/));
  const root = model.children.find((c) => c.name === "root");
  if (!root) throw new Error("mxGraphModel has no <root>");
  const cells = root.children.map((el) => cellFromElement(el, modelXml));
  return { model, root, cells };
}

function cellFromElement(el, modelXml) {
  let wrapper = null;
  let cellEl = el;
  if (el.name === "UserObject" || el.name === "object") {
    wrapper = el;
    cellEl = el.children.find((c) => c.name === "mxCell") ?? null;
  }
  const a = cellEl && cellEl.name === "mxCell" ? attrMap(cellEl) : {};
  const w = wrapper ? attrMap(wrapper) : null;
  const properties = {};
  if (w) {
    for (const [k, v] of Object.entries(w)) {
      if (k !== "id" && k !== "label") properties[k] = v;
    }
  }
  const style = a.style ?? "";
  const geoEl = cellEl?.children.find((c) => c.name === "mxGeometry") ?? null;
  const geo = geoEl ? readGeometry(geoEl) : {};
  const lineStart = modelXml.lastIndexOf("\n", el.start) + 1;
  const before = modelXml.slice(lineStart, el.start);
  return {
    id: w ? w.id : a.id,
    tag: el.name,
    wrapper: Boolean(wrapper),
    element: el,
    start: el.start,
    end: el.end,
    indent: /^\s*$/.test(before) ? before : "",
    value: (w ? w.label : a.value) ?? "",
    properties,
    parent: a.parent,
    style,
    styleMap: parseStyle(style),
    vertex: a.vertex === "1",
    edge: a.edge === "1",
    source: a.source,
    target: a.target,
    geometry: geo.geometry,
    points: geo.points,
    sourcePoint: geo.sourcePoint,
    targetPoint: geo.targetPoint,
    unknown: !cellEl || cellEl.name !== "mxCell",
  };
}

function readGeometry(geoEl) {
  const g = attrMap(geoEl);
  const geometry = {
    x: g.x != null ? Number(g.x) : 0,
    y: g.y != null ? Number(g.y) : 0,
    width: g.width != null ? Number(g.width) : undefined,
    height: g.height != null ? Number(g.height) : undefined,
    relative: g.relative === "1",
  };
  const out = { geometry };
  for (const ch of geoEl.children) {
    const ca = attrMap(ch);
    if (ch.name === "Array" && ca.as === "points") {
      out.points = ch.children.filter((p) => p.name === "mxPoint").map((p) => toPoint(attrMap(p)));
    } else if (ch.name === "mxPoint" && ca.as) {
      if (ca.as === "offset") geometry.offset = toPoint(ca);
      else if (ca.as === "sourcePoint") out.sourcePoint = toPoint(ca);
      else if (ca.as === "targetPoint") out.targetPoint = toPoint(ca);
    }
  }
  return out;
}

function toPoint(p) {
  return { x: p.x != null ? Number(p.x) : 0, y: p.y != null ? Number(p.y) : 0 };
}

/** "a=1;b;c=x" -> {a: "1", b: true, c: "x"} (order kept). */
export function parseStyle(style) {
  const out = {};
  if (!style) return out;
  for (const part of style.split(";")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    if (eq > 0) out[part.slice(0, eq)] = part.slice(eq + 1);
    else out[part] = true;
  }
  return out;
}

/** Inverse of parseStyle; a value of null / undefined / false drops the key. */
export function formatStyle(map) {
  const parts = [];
  for (const [k, v] of Object.entries(map)) {
    if (v === null || v === undefined || v === false) continue;
    parts.push(v === true ? k : `${k}=${v}`);
  }
  return parts.length ? parts.join(";") + ";" : "";
}

/**
 * Plain text of a label: tags removed, <br> / block ends as newlines,
 * entities decoded, whitespace trimmed per line.
 */
export function labelText(value) {
  if (!value) return "";
  let s = String(value)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(div|p|li|tr|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "");
  s = s.replace(HTML_ENTITY, (m, code) => {
    if (code[0] === "#") return numericEntity(code) ?? m;
    return NAMED_HTML_ENTITIES[code] ?? m;
  });
  return s
    .replace(/ /g, " ")
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter((l, i, arr) => l || (i > 0 && arr[i - 1]))
    .join("\n")
    .trim();
}

/**
 * Structure of a parsed cell list: the root (no parent), the layers (parent
 * is the root), and lookups.
 */
export function cellIndex(cells) {
  const byId = new Map();
  for (const c of cells) if (c.id != null && !byId.has(c.id)) byId.set(c.id, c);
  const roots = cells.filter((c) => c.parent === undefined && !c.unknown);
  const rootId = roots[0]?.id;
  const layers = cells.filter((c) => rootId !== undefined && c.parent === rootId && !c.vertex && !c.edge);
  const layerIds = new Set(layers.map((l) => l.id));
  return { byId, roots, rootId, layers, layerIds };
}

/** The layer a cell sits in (walking up containers), or undefined. */
export function layerOf(cell, index) {
  let c = cell;
  const seen = new Set();
  while (c && !seen.has(c.id)) {
    seen.add(c.id);
    if (index.layerIds.has(c.parent)) return index.byId.get(c.parent);
    c = index.byId.get(c.parent);
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Structural validation
// ---------------------------------------------------------------------------

const BAD_AMP = /&(?!(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);)/;

function issue(rule, cell, message) {
  return {
    severity: "error",
    rule,
    id: cell?.id ?? null,
    label: cell ? labelText(cell.value).slice(0, 80) : null,
    message,
  };
}

/**
 * Structural errors of a page's cells: ids, parents, root and layers, edge
 * ends, attribute escaping. `modelXml` is optional and adds the comment check.
 */
export function validateCells(cells, modelXml) {
  const errors = [];
  const ids = new Map();
  for (const c of cells) {
    if (c.unknown) {
      errors.push(issue("unknown_element", c, `<${c.tag}> in <root> is not a cell`));
      continue;
    }
    if (c.id == null || c.id === "") {
      errors.push(issue("missing_id", c, "Cell has no id"));
      continue;
    }
    if (ids.has(c.id)) errors.push(issue("duplicate_id", c, `Duplicate cell id "${c.id}"`));
    ids.set(c.id, c);
  }
  const index = cellIndex(cells);
  if (index.roots.length === 0) errors.push(issue("no_root", null, "No root cell (a cell without parent)"));
  if (index.roots.length > 1) {
    for (const r of index.roots.slice(1)) {
      errors.push(issue("extra_root", r, `Second cell without parent ("${r.id}")`));
    }
  }
  if (index.roots.length && index.layers.length === 0) {
    errors.push(issue("no_layer", null, "No layer (a cell whose parent is the root)"));
  }
  for (const c of cells) {
    if (c.unknown || c.parent === undefined) continue;
    if (!ids.has(c.parent)) {
      errors.push(issue("missing_parent", c, `Parent "${c.parent}" does not exist`));
    } else if (c.parent === c.id) {
      errors.push(issue("self_parent", c, "Cell is its own parent"));
    }
    if (c.vertex && c.edge) errors.push(issue("vertex_and_edge", c, "Cell is both vertex and edge"));
    if (c.edge) {
      for (const end of ["source", "target"]) {
        const ref = c[end];
        const point = c[`${end}Point`];
        if (ref !== undefined && !ids.has(ref)) {
          errors.push(issue(`dangling_${end}`, c, `Edge ${end} "${ref}" does not exist`));
        } else if (ref === undefined && !point) {
          errors.push(issue(`missing_${end}`, c, `Edge has neither a ${end} cell nor a ${end}Point`));
        }
      }
    }
    for (const el of [c.element, ...c.element.children]) {
      for (const a of el.attrs) {
        if (BAD_AMP.test(a.raw) || a.raw.includes("<")) {
          errors.push(
            issue("unescaped_attribute", c, `Attribute ${a.name} of <${el.name}> holds an unescaped & or <`)
          );
        }
      }
    }
  }
  if (modelXml) {
    const comments = modelXml.match(/<!--[\s\S]*?-->/g) ?? [];
    for (const cm of comments) {
      if (cm.slice(4, -3).includes("--")) {
        errors.push(issue("comment_double_dash", null, "XML comment contains '--'"));
      }
    }
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Serialization and splicing
// ---------------------------------------------------------------------------

/**
 * Serialize an element tree ({name, attrs: [{name, value}], children}) the way
 * draw.io desktop writes it: one element per line, ` />` for empty elements.
 */
export function serializeElement(el, indent = "", unit = "  ") {
  const attrs = el.attrs.map((a) => ` ${a.name}="${encodeAttr(a.value)}"`).join("");
  if (!el.children || el.children.length === 0) return `${indent}<${el.name}${attrs} />`;
  const inner = el.children.map((c) => serializeElement(c, indent + unit, unit)).join("\n");
  return `${indent}<${el.name}${attrs}>\n${inner}\n${indent}</${el.name}>`;
}

/** Apply non-overlapping {start, end, text} replacements to a string. */
export function spliceText(text, replacements) {
  const sorted = [...replacements].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  let lastStart = Infinity;
  for (const r of sorted) {
    if (r.end > lastStart) throw new Error("Overlapping replacements");
    out = out.slice(0, r.start) + r.text + out.slice(r.end);
    lastStart = r.start;
  }
  return out;
}

/**
 * Indentation unit used in a model: the extra indent of a cell's first child
 * line over the cell's own line ("  " if it cannot be told).
 */
export function detectIndentUnit(cells, modelXml) {
  for (const c of cells) {
    const child = c.element.children[0];
    if (!child || !c.indent) continue;
    const lineStart = modelXml.lastIndexOf("\n", child.start) + 1;
    const childIndent = modelXml.slice(lineStart, child.start);
    if (/^\s+$/.test(childIndent) && childIndent.startsWith(c.indent) && childIndent.length > c.indent.length) {
      return childIndent.slice(c.indent.length);
    }
  }
  return "  ";
}

/**
 * Set the `name` attribute of `page`'s <diagram> start tag in `text`, keeping
 * every other byte. `text` may already have edits after the start tag (the
 * page model), but not before it. Returns the new text.
 */
export function renamePageText(text, page, newName) {
  if (!page.diagram) throw new Error("The file is a bare <mxGraphModel> without pages; there is no page name to change");
  const start = page.diagram.start;
  const tag = parseStartTagOnly(text, start);
  const tagText = text.slice(start, tag.openEnd);
  const value = encodeAttr(String(newName));
  const m = /(\sname\s*=\s*)("[^"]*"|'[^']*')/.exec(tagText);
  if (m) {
    const at = start + m.index + m[1].length;
    return spliceText(text, [{ start: at, end: at + m[2].length, text: `"${value}"` }]);
  }
  const at = start + "<diagram".length;
  return spliceText(text, [{ start: at, end: at, text: ` name="${value}"` }]);
}

/**
 * Put a new model string back into the document text for `page`.
 * Compressed pages are written compressed unless `decompress` is true.
 */
export function replacePageModel(doc, page, newModelXml, { decompress = false } = {}) {
  if (!page.compressed) {
    return spliceText(doc.text, [
      { start: page.modelStart, end: page.modelStart + page.modelXml.length, text: newModelXml },
    ]);
  }
  const inner = decompress ? newModelXml : compressPage(newModelXml);
  return spliceText(doc.text, [
    { start: page.diagram.innerStart, end: page.diagram.innerEnd, text: inner },
  ]);
}
