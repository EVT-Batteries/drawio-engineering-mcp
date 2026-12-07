import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  loadDocument,
  selectPages,
  pageNames,
  parseModel,
  parseElement,
  validateCells,
  cellIndex,
  labelText,
  parseStyle,
  formatStyle,
  serializeElement,
  spliceText,
  detectIndentUnit,
  replacePageModel,
  renamePageText,
} from "../core/drawio-file.js";
import { writeDiagramFile } from "../core/file-io.js";

// ---------------------------------------------------------------------------
// Element-tree helpers (attributes keep their order; new ones are appended)
// ---------------------------------------------------------------------------

function cloneEl(el) {
  return {
    name: el.name,
    attrs: el.attrs.map((a) => ({ name: a.name, value: a.value })),
    children: el.children.map(cloneEl),
  };
}

function getAttr(el, name) {
  const a = el.attrs.find((x) => x.name === name);
  return a ? a.value : undefined;
}

/** Set (value !== null/undefined) or remove (null) an attribute. `before`: insert before that attr if new. */
function setAttr(el, name, value, before) {
  const i = el.attrs.findIndex((x) => x.name === name);
  if (value === null || value === undefined) {
    if (i >= 0) el.attrs.splice(i, 1);
    return;
  }
  const v = String(value);
  if (i >= 0) {
    el.attrs[i].value = v;
    return;
  }
  const j = before ? el.attrs.findIndex((x) => x.name === before) : -1;
  if (j >= 0) el.attrs.splice(j, 0, { name, value: v });
  else el.attrs.push({ name, value: v });
}

function el(name, attrs = [], children = []) {
  return { name, attrs: attrs.filter(([, v]) => v !== undefined && v !== null).map(([n, v]) => ({ name: n, value: String(v) })), children };
}

// A working cell: the wrapper (UserObject / object) or mxCell element tree.
function cellEl(tree) {
  return tree.name === "mxCell" ? tree : tree.children.find((c) => c.name === "mxCell");
}

function cellId(tree) {
  return getAttr(tree, "id");
}

function cellLabel(tree) {
  return tree.name === "mxCell" ? getAttr(tree, "value") ?? "" : getAttr(tree, "label") ?? "";
}

function setLabel(tree, value) {
  if (tree.name === "mxCell") setAttr(tree, "value", value, "style");
  else setAttr(tree, "label", value);
}

function geometryEl(tree, create = false) {
  const c = cellEl(tree);
  let g = c.children.find((x) => x.name === "mxGeometry");
  if (!g && create) {
    g = el("mxGeometry", [["as", "geometry"]]);
    c.children.push(g);
  }
  return g;
}

function toXY(p) {
  if (Array.isArray(p)) return { x: p[0], y: p[1] };
  if (p && typeof p === "object") return { x: p.x ?? 0, y: p.y ?? 0 };
  throw new Error(`Bad point ${JSON.stringify(p)}: use [x, y] or {x, y}`);
}

function setNamedPoint(g, as, point) {
  const i = g.children.findIndex((c) => c.name === "mxPoint" && getAttr(c, "as") === as);
  if (point === null) {
    if (i >= 0) g.children.splice(i, 1);
    return;
  }
  const { x, y } = toXY(point);
  const p = el("mxPoint", [["x", x], ["y", y], ["as", as]]);
  if (i >= 0) g.children[i] = p;
  else g.children.push(p);
}

function setPoints(g, points) {
  const i = g.children.findIndex((c) => c.name === "Array" && getAttr(c, "as") === "points");
  if (points === null || (Array.isArray(points) && points.length === 0)) {
    if (i >= 0) g.children.splice(i, 1);
    return;
  }
  const arr = el(
    "Array",
    [["as", "points"]],
    points.map((p) => {
      const { x, y } = toXY(p);
      return el("mxPoint", [["x", x], ["y", y]]);
    })
  );
  if (i >= 0) g.children[i] = arr;
  else g.children.push(arr);
}

const GEO_KEYS = ["x", "y", "width", "height"];

function setGeometry(g, geo) {
  for (const k of GEO_KEYS) {
    if (k in geo) setAttr(g, k, geo[k] === null ? null : Number(geo[k]), "as");
  }
  if ("relative" in geo) setAttr(g, "relative", geo.relative ? "1" : null, "as");
}

function styleString(style, current = "") {
  if (style === undefined) return undefined;
  if (style === null) return "";
  if (typeof style === "string") return style;
  const merged = parseStyle(current);
  for (const [k, v] of Object.entries(style)) {
    if (v === null || v === false) delete merged[k];
    else merged[k] = v === true ? true : String(v);
  }
  return formatStyle(merged);
}

function isHtmlStyle(style) {
  return parseStyle(style).html === "1";
}

/** Plain text -> label value for the cell's style (HTML-escaped for html=1 cells). */
function labelValue(text, style, html) {
  if (text === null || text === undefined) return "";
  const s = String(text);
  if (html || !isHtmlStyle(style)) return s;
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, "<br>");
}

// ---------------------------------------------------------------------------
// The edit session
// ---------------------------------------------------------------------------

class EditSession {
  constructor(modelXml) {
    this.modelXml = modelXml;
    const { root, cells } = parseModel(modelXml);
    this.root = root;
    this.cells = cells;
    this.eol = modelXml.includes("\r\n") ? "\r\n" : "\n";
    this.unit = detectIndentUnit(cells, modelXml);
    const sample = cells.find((c) => c.indent && c.parent !== undefined) ?? cells.find((c) => c.indent);
    this.cellIndent = sample ? sample.indent : null;
    // id -> record {tree, orig (cell|null), dirty, deleted}
    this.records = new Map();
    this.order = [];
    for (const c of cells) {
      if (c.id == null || this.records.has(c.id)) continue;
      this.records.set(c.id, { tree: null, orig: c, dirty: false, deleted: false });
      this.order.push(c.id);
    }
    const idx = cellIndex(cells);
    this.rootId = idx.rootId;
    this.defaultLayer = idx.layers[0]?.id;
    this.added = [];
    this.changed = new Map();
    this.removed = [];
  }

  live(id) {
    const r = this.records.get(id);
    return r && !r.deleted ? r : undefined;
  }

  tree(id) {
    const r = this.live(id);
    if (!r) throw new Error(`Cell "${id}" does not exist`);
    if (!r.tree) r.tree = cloneEl(r.orig.element);
    return r.tree;
  }

  attrsOf(id) {
    const r = this.live(id);
    const t = r.tree ?? r.orig.element;
    const c = cellEl(t);
    return {
      parent: getAttr(c, "parent"),
      source: getAttr(c, "source"),
      target: getAttr(c, "target"),
      edge: getAttr(c, "edge") === "1",
      vertex: getAttr(c, "vertex") === "1",
    };
  }

  snapshot(id) {
    const t = this.live(id).tree ?? this.records.get(id).orig.element;
    const c = cellEl(t);
    const g = c.children.find((x) => x.name === "mxGeometry");
    const out = { value: labelText(cellLabel(t)), style: getAttr(c, "style") ?? "" };
    if (getAttr(c, "parent") !== undefined) out.parent = getAttr(c, "parent");
    if (getAttr(c, "source")) out.source = getAttr(c, "source");
    if (getAttr(c, "target")) out.target = getAttr(c, "target");
    if (g) {
      const geo = {};
      for (const k of GEO_KEYS) if (getAttr(g, k) !== undefined) geo[k] = Number(getAttr(g, k));
      if (Object.keys(geo).length) out.geometry = geo;
    }
    return out;
  }

  newId(prefix = "cell") {
    let id;
    do id = `${prefix}-${randomUUID().slice(0, 8)}`;
    while (this.records.has(id));
    return id;
  }

  requireCell(id, what) {
    if (!this.live(id)) throw new Error(`${what} "${id}" does not exist`);
  }

  markChanged(id) {
    const r = this.live(id);
    if (!r.orig || this.added.includes(id)) return;
    if (!this.changed.has(id)) this.changed.set(id, { before: this.snapshotOrig(id) });
    r.dirty = true;
  }

  snapshotOrig(id) {
    const r = this.records.get(id);
    const saved = r.tree;
    r.tree = null;
    const s = this.snapshot(id);
    r.tree = saved;
    return s;
  }

  addRecord(id, tree) {
    if (this.records.has(id) && !this.records.get(id).deleted) throw new Error(`Cell id "${id}" already exists`);
    this.records.set(id, { tree, orig: null, dirty: true, deleted: false });
    this.order.push(id);
    this.added.push(id);
  }

  // --- operations -------------------------------------------------------

  addVertex(op) {
    const id = op.id ?? this.newId("v");
    const parent = op.parent ?? this.defaultLayer;
    this.requireCell(parent, "Parent");
    const style = styleString(op.style) ?? "";
    const value = labelValue(op.value, style, op.html);
    const geo = op.geometry ?? {};
    const g = el("mxGeometry", [
      ["x", geo.x ?? 0],
      ["y", geo.y ?? 0],
      ["width", geo.width ?? 120],
      ["height", geo.height ?? 60],
      ["relative", geo.relative ? "1" : undefined],
      ["as", "geometry"],
    ]);
    let tree;
    if (op.properties && Object.keys(op.properties).length) {
      tree = el(
        "UserObject",
        [["label", value], ...Object.entries(op.properties).map(([k, v]) => [k, v]), ["id", id]],
        [el("mxCell", [["style", style], ["vertex", "1"], ["parent", parent]], [g])]
      );
    } else {
      tree = el("mxCell", [["id", id], ["value", value], ["style", style], ["vertex", "1"], ["parent", parent]], [g]);
    }
    this.addRecord(id, tree);
    return id;
  }

  addEdge(op) {
    const id = op.id ?? this.newId("e");
    const parent = op.parent ?? this.defaultLayer;
    this.requireCell(parent, "Parent");
    if (op.source) this.requireCell(op.source, "Source");
    if (op.target) this.requireCell(op.target, "Target");
    if (!op.source && !op.source_point) throw new Error("add_edge needs source or source_point");
    if (!op.target && !op.target_point) throw new Error("add_edge needs target or target_point");
    const style = styleString(op.style) ?? "";
    const value = labelValue(op.value ?? "", style, op.html);
    const g = el("mxGeometry", [["relative", "1"], ["as", "geometry"]]);
    if (op.source_point) setNamedPoint(g, "sourcePoint", op.source_point);
    if (op.target_point) setNamedPoint(g, "targetPoint", op.target_point);
    if (op.points) setPoints(g, op.points);
    const tree = el(
      "mxCell",
      [
        ["id", id],
        ["value", value],
        ["style", style],
        ["edge", "1"],
        ["parent", parent],
        ["source", op.source],
        ["target", op.target],
      ],
      [g]
    );
    this.addRecord(id, tree);
    return id;
  }

  insertXml(op) {
    if (!op.xml || !op.xml.trim()) throw new Error("insert_xml needs xml");
    const wrapped = `<root>${op.xml}</root>`;
    const root = parseElement(wrapped, 0);
    const ids = [];
    for (const child of root.children) {
      const tree = cloneEl(child);
      const id = cellId(tree);
      if (!id) throw new Error(`insert_xml: <${tree.name}> has no id`);
      if (!cellEl(tree)) throw new Error(`insert_xml: <${tree.name}> "${id}" is not a cell`);
      this.addRecord(id, tree);
      ids.push(id);
    }
    if (!ids.length) throw new Error("insert_xml: no cells in xml");
    return ids;
  }

  update(op) {
    const id = op.id;
    this.requireCell(id, "Cell");
    this.markChanged(id);
    const tree = this.tree(id);
    const c = cellEl(tree);
    if (op.style !== undefined) {
      if (op.replace_style && typeof op.style === "object") {
        setAttr(c, "style", formatStyle(op.style));
      } else {
        setAttr(c, "style", styleString(op.style, getAttr(c, "style") ?? ""));
      }
    }
    if (op.value !== undefined) setLabel(tree, labelValue(op.value, getAttr(c, "style") ?? "", op.html));
    if (op.parent !== undefined) {
      this.requireCell(op.parent, "Parent");
      if (op.parent === id) throw new Error("A cell cannot be its own parent");
      setAttr(c, "parent", op.parent);
    }
    for (const end of ["source", "target"]) {
      if (op[end] === undefined) continue;
      if (op[end] !== null) this.requireCell(op[end], end === "source" ? "Source" : "Target");
      setAttr(c, end, op[end], end === "source" ? "target" : undefined);
    }
    if (op.properties !== undefined) {
      if (tree.name === "mxCell") throw new Error(`Cell "${id}" has no properties (not a UserObject); delete and add it with properties`);
      for (const [k, v] of Object.entries(op.properties)) {
        if (k === "id" || k === "label") throw new Error(`Property "${k}" is reserved`);
        setAttr(tree, k, v, "id");
      }
    }
    const needGeo =
      op.geometry !== undefined || op.points !== undefined || op.source_point !== undefined || op.target_point !== undefined;
    if (needGeo) {
      const g = geometryEl(tree, true);
      if (op.geometry) setGeometry(g, op.geometry);
      if (op.points !== undefined) setPoints(g, op.points);
      if (op.source_point !== undefined) setNamedPoint(g, "sourcePoint", op.source_point);
      if (op.target_point !== undefined) setNamedPoint(g, "targetPoint", op.target_point);
    }
    return id;
  }

  delete(op) {
    const id = op.id;
    this.requireCell(id, "Cell");
    if (id === this.rootId) throw new Error("The root cell cannot be deleted");
    // Collect the cell, its children (edge label children always), and edges.
    const toDelete = new Set([id]);
    const liveIds = () => this.order.filter((x) => this.live(x));
    let grew = true;
    while (grew) {
      grew = false;
      for (const x of liveIds()) {
        if (toDelete.has(x)) continue;
        const a = this.attrsOf(x);
        if (toDelete.has(a.parent)) {
          const parentIsEdge = this.attrsOf(a.parent).edge;
          if (!parentIsEdge && !op.cascade_children) {
            throw new Error(`"${a.parent}" has child "${x}"; pass cascade_children: true to delete children too`);
          }
          toDelete.add(x);
          grew = true;
        } else if (a.edge && (toDelete.has(a.source) || toDelete.has(a.target))) {
          if (!op.cascade_edges) {
            throw new Error(`Edge "${x}" is attached to "${toDelete.has(a.source) ? a.source : a.target}"; pass cascade_edges: true to delete attached edges too`);
          }
          toDelete.add(x);
          grew = true;
        }
      }
    }
    for (const x of toDelete) {
      this.records.get(x).deleted = true;
      if (this.added.includes(x)) this.added.splice(this.added.indexOf(x), 1);
      else {
        this.removed.push(x);
        this.changed.delete(x);
      }
    }
    return [...toDelete];
  }

  // --- output -----------------------------------------------------------

  render() {
    const text = this.modelXml;
    const eol = this.eol;
    const reps = [];
    const ser = (tree, indent) => serializeElement(tree, indent, this.unit).replace(/\n/g, eol);
    for (const id of this.order) {
      const r = this.records.get(id);
      if (!r.orig) continue;
      const c = r.orig;
      if (r.deleted) {
        let start = c.start - c.indent.length;
        let end = c.end;
        const after = /^[ \t]*\r?\n/.exec(text.slice(end, end + 200));
        if (c.indent && after) end += after[0].length;
        else start = c.start;
        reps.push({ start, end, text: "" });
      } else if (r.dirty) {
        const out = c.indent
          ? ser(r.tree, "").split(eol).join(eol + c.indent)
          : serializeElement(r.tree, "", "").replace(/\n/g, "");
        reps.push({ start: c.start, end: c.end, text: out });
      }
    }
    const newOnes = this.order.filter((id) => {
      const r = this.records.get(id);
      return !r.orig && !r.deleted;
    });
    if (newOnes.length) {
      const close = this.root.closeStart;
      if (close < 0) throw new Error("<root/> is empty and self-closing; cannot insert cells");
      const lineStart = text.lastIndexOf("\n", close - 1) + 1;
      const beforeClose = text.slice(lineStart, close);
      if (this.cellIndent !== null && /^[ \t]*$/.test(beforeClose)) {
        const block = newOnes.map((id) => ser(this.records.get(id).tree, this.cellIndent) + eol).join("");
        reps.push({ start: lineStart, end: lineStart, text: block });
      } else {
        const block = newOnes.map((id) => serializeElement(this.records.get(id).tree, "", "").replace(/\n/g, "")).join("");
        reps.push({ start: close, end: close, text: block });
      }
    }
    return spliceText(text, reps);
  }
}

// ---------------------------------------------------------------------------
// Tool
// ---------------------------------------------------------------------------

const OPS = ["add_vertex", "add_edge", "insert_xml", "update", "delete", "rename_page"];

/** Check a rename_page op against the document; returns the new name. */
function checkPageName(doc, target, op) {
  if (typeof op.name !== "string" || !op.name.trim()) throw new Error("rename_page needs a non-empty name");
  if (!target.diagram) throw new Error("The file is a bare <mxGraphModel> without pages; there is no page name to change");
  const clash = doc.pages.find((p) => p !== target && p.name === op.name);
  if (clash) throw new Error(`Page ${clash.index} is already named "${op.name}"; page names must stay unique`);
  return op.name;
}

function errKey(e) {
  return `${e.rule}|${e.id}|${e.message}`;
}

export function editDiagramText(text, args) {
  const { page, operations, decompress = false } = args;
  if (!Array.isArray(operations) || operations.length === 0) throw new Error("operations must be a non-empty array");
  const doc = loadDocument(text);
  let target;
  if (page === undefined || page === null || page === "") {
    if (doc.pages.length > 1) {
      throw new Error(
        `The file has ${doc.pages.length} pages; pass page. Pages: ${pageNames(doc).map((n, i) => `${i}: ${n}`).join(", ")}`
      );
    }
    target = doc.pages[0];
  } else {
    target = selectPages(doc, page)[0];
  }

  const session = new EditSession(target.modelXml);
  const beforeErrors = new Set(validateCells(session.cells, target.modelXml).map(errKey));
  const results = [];
  let newPageName = null;
  for (let i = 0; i < operations.length; i++) {
    const op = operations[i];
    try {
      if (!OPS.includes(op?.op)) throw new Error(`Unknown op "${op?.op}". Use one of ${OPS.join(", ")}`);
      let ids;
      if (op.op === "add_vertex") ids = session.addVertex(op);
      else if (op.op === "add_edge") ids = session.addEdge(op);
      else if (op.op === "insert_xml") ids = session.insertXml(op);
      else if (op.op === "update") ids = session.update(op);
      else if (op.op === "rename_page") {
        newPageName = checkPageName(doc, target, op);
        ids = [];
      } else ids = session.delete(op);
      results.push({ index: i, op: op.op, status: "applied", ids: [].concat(ids) });
    } catch (e) {
      results.push({ index: i, op: op?.op, status: "failed", reason: e.message });
      return { ok: false, written: false, error: `Operation ${i} (${op?.op}) failed: ${e.message}. Nothing written.`, results };
    }
  }

  const newModel = session.render();
  const { cells: newCells } = parseModel(newModel);
  const afterErrors = validateCells(newCells, newModel);
  const introduced = afterErrors.filter((e) => !beforeErrors.has(errKey(e)));
  if (introduced.length) {
    return {
      ok: false,
      written: false,
      error: "The edit would introduce structure errors. Nothing written.",
      errors: introduced,
      results,
    };
  }
  // Leave an unchanged model alone (a compressed page would be recompressed).
  let newText =
    newModel === target.modelXml && !(decompress && target.compressed)
      ? doc.text
      : replacePageModel(doc, target, newModel, { decompress });
  // The <diagram> start tag comes before the model, so its offsets still hold.
  if (newPageName !== null && newPageName !== target.name) newText = renamePageText(newText, target, newPageName);
  const changed = [...session.changed.entries()].map(([id, { before }]) => ({ id, before, after: session.snapshot(id) }));
  return {
    ok: true,
    doc,
    newText,
    page: {
      index: target.index,
      name: newPageName ?? target.name,
      ...(newPageName !== null && newPageName !== target.name ? { renamed_from: target.name } : {}),
      compressed: target.compressed && !decompress,
      was_compressed: target.compressed,
    },
    results,
    added: session.added,
    changed,
    removed: session.removed,
    remaining_errors: afterErrors,
  };
}

export const editDrawioTool = {
  name: "edit_drawio",
  description:
    "Changes cells of an existing .drawio file in place (no browser), keeping every other byte of " +
    "the file unchanged so a diff shows only the edit. Operations, applied in order and all-or-nothing: " +
    "add_vertex {id?, parent?, value, style, geometry {x,y,width,height}, properties?, html?}; " +
    "add_edge {id?, parent?, value?, style, source | source_point [x,y], target | target_point, points [[x,y],...]}; " +
    "insert_xml {xml: one or more <mxCell>/<UserObject> elements with ids}; " +
    "update {id, value?, style? (object merges: null removes a key; string replaces; replace_style: true " +
    "replaces with the object), geometry? (merges), parent?, source?/target? (null detaches), " +
    "source_point?/target_point? (null removes), points? (null removes), properties? (UserObject)}; " +
    "delete {id, cascade_edges?, cascade_children?}; " +
    "rename_page {name}: renames the selected page (its <diagram name>; page links use page ids and keep working). " +
    "`value` is plain text (escaped as HTML for html=1 cells) unless html: true. Missing parent means the " +
    "first layer. The result is validated: an edit that adds structure errors (dangling references, " +
    "duplicate ids...) writes nothing. The file is backed up before writing. Use check_drawio for " +
    "drawing rules and export_drawio to render the result.",
  inputSchema: {
    type: "object",
    properties: {
      file_path: { type: "string", description: "Absolute path of the .drawio file to change" },
      page: {
        type: ["string", "number"],
        description: "Page name or 0-based index; required when the file has several pages",
      },
      operations: {
        type: "array",
        description: "Operations, applied in order (see the tool description)",
        items: { type: "object" },
      },
      base_sha256: {
        type: "string",
        description: "sha256 of the file as last read (read_drawio); the edit fails if the file changed since",
      },
      dry_run: { type: "boolean", description: "Apply and report without writing. Default: false" },
      decompress: {
        type: "boolean",
        description: "Write a compressed page back uncompressed. Default: false (kept as it was)",
      },
    },
    required: ["file_path", "operations"],
  },
  isWriter: true,

  write(args) {
    const { file_path, base_sha256, dry_run = false } = args;
    const text = readFileSync(file_path, "utf-8");
    let res;
    try {
      res = editDiagramText(text, args);
    } catch (e) {
      return { ok: false, written: false, file_path, error: e.message };
    }
    if (!res.ok) return { file_path, ...res };
    const { doc, newText, ok, ...report } = res;
    void ok;
    if (base_sha256 && base_sha256 !== doc.sha256) {
      return {
        ok: false,
        written: false,
        file_path,
        error: "File changed since base_sha256 was read. Read it again and retry. Nothing written.",
      };
    }
    const unchanged = newText === text;
    if (dry_run || unchanged) {
      return { ok: true, file_path, written: false, dry_run, unchanged, sha256_before: doc.sha256, ...report };
    }
    let w;
    try {
      w = writeDiagramFile(file_path, newText, { expectSha: doc.sha256 });
    } catch (e) {
      return { ok: false, written: false, file_path, error: e.message };
    }
    return {
      ok: true,
      file_path,
      written: true,
      backup_path: w.backup_path,
      sha256_before: doc.sha256,
      sha256: w.sha256,
      ...report,
    };
  },
};
