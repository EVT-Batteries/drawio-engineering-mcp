import { readFileSync } from "fs";
import {
  loadDocument,
  selectPages,
  pageNames,
  parseModel,
  cellIndex,
  labelText,
  validateCells,
} from "../core/drawio-file.js";
import {
  geometryIndex,
  overlapArea,
  boxContains,
  inflate,
  pointInBox,
  pointsBounds,
  segmentCrossing,
  segmentHitsBox,
  segmentsOf,
} from "../core/geometry.js";

const APPLIES_TO = new Set(["edges", "vertices", "all"]);

/** "/body/flags" -> RegExp(body, flags); anything else -> RegExp(string). */
export function toRegExp(spec, where) {
  if (spec instanceof RegExp) return spec;
  if (typeof spec !== "string") throw new Error(`${where} must be a string (regular expression)`);
  const m = /^\/([\s\S]*)\/([dgimsuy]*)$/.exec(spec);
  try {
    return m ? new RegExp(m[1], m[2].replace(/g|y/g, "")) : new RegExp(spec);
  } catch (e) {
    throw new Error(`${where}: invalid regular expression: ${e.message}`);
  }
}

/** Validate and compile the `colour_rules` argument. */
export function compileColourRules(rules) {
  if (rules === undefined || rules === null) return [];
  if (!Array.isArray(rules)) throw new Error("colour_rules must be an array");
  return rules.map((r, i) => {
    const where = `colour_rules[${i}]`;
    if (!r || typeof r !== "object") throw new Error(`${where} must be an object`);
    const name = r.name ?? `rule ${i}`;
    const m = r.match;
    if (!m || typeof m !== "object" || Object.keys(m).length === 0) {
      throw new Error(`${where}.match must be an object with at least one matcher`);
    }
    for (const k of Object.keys(m)) {
      if (!["label", "endpoint_label", "style", "id"].includes(k)) {
        throw new Error(`${where}.match.${k} is not a matcher (label, endpoint_label, style, id)`);
      }
    }
    const style = {};
    if (m.style !== undefined) {
      if (!m.style || typeof m.style !== "object") throw new Error(`${where}.match.style must be an object`);
      for (const [k, v] of Object.entries(m.style)) style[k] = toRegExp(v, `${where}.match.style.${k}`);
    }
    const appliesTo = r.applies_to ?? "edges";
    if (!APPLIES_TO.has(appliesTo)) throw new Error(`${where}.applies_to must be edges, vertices or all`);
    if (r.stroke_color === undefined && r.stroke_width === undefined) {
      throw new Error(`${where} needs stroke_color and/or stroke_width`);
    }
    let colours = null;
    if (r.stroke_color !== undefined) {
      if (!Array.isArray(r.stroke_color) || r.stroke_color.some((c) => typeof c !== "string")) {
        throw new Error(`${where}.stroke_color must be an array of colours`);
      }
      colours = new Set(r.stroke_color.map((c) => c.toLowerCase()));
    }
    let width = null;
    if (r.stroke_width !== undefined) {
      const w = r.stroke_width;
      const ok = (v) => v === null || Number.isFinite(v);
      if (!Array.isArray(w) || w.length !== 2 || !ok(w[0]) || !ok(w[1])) {
        throw new Error(`${where}.stroke_width must be [min, max] (numbers; null for no bound)`);
      }
      width = { min: w[0] ?? -Infinity, max: w[1] ?? Infinity };
    }
    return {
      name,
      appliesTo,
      label: m.label !== undefined ? toRegExp(m.label, `${where}.match.label`) : null,
      endpointLabel:
        m.endpoint_label !== undefined ? toRegExp(m.endpoint_label, `${where}.match.endpoint_label`) : null,
      id: m.id !== undefined ? toRegExp(m.id, `${where}.match.id`) : null,
      style,
      colours,
      colourList: r.stroke_color,
      width,
      matched: 0,
      failed: 0,
    };
  });
}

function shortLabel(cell) {
  return cell ? labelText(cell.value).slice(0, 80) : null;
}

function describe(cell) {
  const l = shortLabel(cell);
  return l ? `"${cell.id}" (${l.replace(/\n/g, " ")})` : `"${cell.id}"`;
}

/**
 * Drawing-rule warnings of one page's cells.
 *
 * @param {object[]} cells - cells from parseModel
 * @param {object} opts - rule options (see the tool's input schema) with
 *   `colourRules` already compiled by compileColourRules
 * @returns {{warnings: object[], stats: object}}
 */
export function checkCells(cells, opts = {}) {
  const warnings = [];
  const index = cellIndex(cells);
  const warn = (rule, cell, message) =>
    warnings.push({ severity: "warning", rule, id: cell?.id ?? null, label: shortLabel(cell), message });
  const live = cells.filter((c) => !c.unknown && c.id != null);
  const edges = live.filter((c) => c.edge);
  const vertices = live.filter((c) => c.vertex);
  const stats = {};

  if (opts.orthogonal_edges) {
    for (const e of edges) {
      if (e.styleMap.edgeStyle !== "orthogonalEdgeStyle") {
        const got = e.styleMap.edgeStyle ? `edgeStyle=${e.styleMap.edgeStyle}` : "no edgeStyle";
        warn("orthogonal_edges", e, `Edge is not orthogonal (${got}; expected edgeStyle=orthogonalEdgeStyle)`);
      }
    }
  }

  const hasJump = (e) => e.styleMap.jumpStyle !== undefined && e.styleMap.jumpStyle !== "none";
  if (opts.line_jumps) {
    for (const e of edges) {
      if (!hasJump(e)) warn("line_jumps", e, "Edge has no line jump style (jumpStyle)");
    }
  }

  for (const rule of opts.colourRules ?? []) {
    const labelOf = (id) => {
      const c = index.byId.get(id);
      return c ? labelText(c.value) : "";
    };
    for (const c of live) {
      if (!(c.edge || c.vertex)) continue;
      if (rule.appliesTo === "edges" && !c.edge) continue;
      if (rule.appliesTo === "vertices" && !c.vertex) continue;
      if (rule.id && !rule.id.test(c.id)) continue;
      if (rule.label && !rule.label.test(labelText(c.value))) continue;
      if (rule.endpointLabel) {
        if (!c.edge) continue;
        const ends = [c.source, c.target].filter((id) => id !== undefined).map(labelOf);
        if (!ends.some((l) => rule.endpointLabel.test(l))) continue;
      }
      let styleOk = true;
      for (const [k, re] of Object.entries(rule.style)) {
        const v = c.styleMap[k];
        if (v === undefined || !re.test(v === true ? "" : String(v))) {
          styleOk = false;
          break;
        }
      }
      if (!styleOk) continue;
      rule.matched++;
      const problems = [];
      if (rule.colours) {
        const raw = c.styleMap.strokeColor;
        const colour = raw === undefined || raw === true ? "default" : String(raw);
        if (!rule.colours.has(colour.toLowerCase())) {
          problems.push(`strokeColor ${colour} is not one of ${rule.colourList.join(", ")}`);
        }
      }
      if (rule.width) {
        const raw = c.styleMap.strokeWidth;
        const w = raw === undefined || raw === true ? 1 : Number(raw);
        if (!(w >= rule.width.min && w <= rule.width.max)) {
          const range = `${Number.isFinite(rule.width.min) ? rule.width.min : "-"}..${
            Number.isFinite(rule.width.max) ? rule.width.max : "-"
          }`;
          problems.push(`strokeWidth ${raw === undefined ? "1 (default)" : raw} is outside ${range}`);
        }
      }
      if (problems.length) {
        rule.failed++;
        warn("colour_rules", c, `Colour rule "${rule.name}": ${problems.join("; ")}`);
      }
    }
  }

  if (opts.geometry || opts.report_crossings) {
    const geo = geometryIndex(cells, index);
    const routes = [];
    let unresolved = 0;
    for (const e of edges) {
      const r = geo.polylineOf(e);
      if (!r) {
        unresolved++;
        continue;
      }
      const ends = [e.source, e.target]
        .map((id) => (id === undefined ? null : geo.boundsOf(index.byId.get(id))))
        .filter(Boolean);
      routes.push({
        edge: e,
        points: r.points,
        approximate: r.approximate,
        bbox: pointsBounds(r.points),
        ends,
        segs: segmentsOf(r.points),
      });
    }
    stats.edges_resolved = routes.length;
    stats.edges_unresolved = unresolved;
    stats.edges_approximated = routes.filter((r) => r.approximate).length;

    if (opts.report_crossings) {
      const candidates = routes.filter((r) => !hasJump(r.edge));
      let crossings = 0;
      for (let i = 0; i < candidates.length; i++) {
        const a = candidates[i];
        for (let j = i + 1; j < candidates.length; j++) {
          const b = candidates[j];
          if (overlapArea(inflate(a.bbox, 0.5), inflate(b.bbox, 0.5)) === 0) continue;
          const hit = firstCrossing(a, b);
          if (!hit) continue;
          crossings++;
          const at = `(${Math.round(hit.x)}, ${Math.round(hit.y)})`;
          warn(
            "edge_crossing",
            a.edge,
            `Edge crosses edge ${describe(b.edge)} at about ${at} and neither has a line jump style` +
              (a.approximate || b.approximate ? " (approximate route)" : "")
          );
        }
      }
      stats.crossings = crossings;
    }

    if (opts.geometry) {
      checkOverlaps(vertices, geo, index, warn);
      checkEdgesThroughVertices(routes, vertices, geo, index, warn);
    }
  }

  return { warnings, stats };
}

/** First crossing point of two routes, ignoring points inside an end shape. */
function firstCrossing(a, b) {
  const ends = [...a.ends, ...b.ends];
  for (const [p, q] of a.segs) {
    for (const [r, s] of b.segs) {
      const hit = segmentCrossing(p, q, r, s);
      if (hit && !ends.some((box) => pointInBox(hit, box))) return hit;
    }
  }
  return null;
}

function isGroup(c) {
  return c.styleMap.group === true;
}

/**
 * Vertices with the same parent whose boxes overlap. A box strictly nested in
 * a sibling's box (a frame drawn behind shapes without being their container)
 * is not reported; two boxes of the same size and position are.
 */
function checkOverlaps(vertices, geo, index, warn) {
  const byParent = new Map();
  for (const v of vertices) {
    const parent = index.byId.get(v.parent);
    if (parent?.edge) continue; // edge label
    if (isGroup(v)) continue;
    const box = geo.boundsOf(v);
    if (!box || !(box.width > 0 && box.height > 0)) continue;
    if (!byParent.has(v.parent)) byParent.set(v.parent, []);
    byParent.get(v.parent).push({ v, box });
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.box.x - b.box.x);
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.box.x >= a.box.x + a.box.width) break;
        if (overlapArea(a.box, b.box) === 0) continue;
        const same =
          Math.abs(a.box.x - b.box.x) < 0.5 &&
          Math.abs(a.box.y - b.box.y) < 0.5 &&
          Math.abs(a.box.width - b.box.width) < 0.5 &&
          Math.abs(a.box.height - b.box.height) < 0.5;
        if (!same && (boxContains(a.box, b.box) || boxContains(b.box, a.box))) continue;
        warn(
          "vertex_overlap",
          a.v,
          same
            ? `Vertex lies exactly on top of vertex ${describe(b.v)}`
            : `Vertex overlaps vertex ${describe(b.v)}`
        );
      }
    }
  }
}

/**
 * Edges whose route passes through a vertex they are not attached to. The
 * end shapes, their containers and children, the edge's own containers,
 * vertices whose box encloses an end (frames drawn behind shapes), edge
 * labels and groups are not counted; boxes are shrunk by 1 px so a route
 * along a border does not count.
 */
function checkEdgesThroughVertices(routes, vertices, geo, index, warn) {
  const boxes = [];
  for (const v of vertices) {
    const parent = index.byId.get(v.parent);
    if (parent?.edge || isGroup(v)) continue;
    const box = geo.boundsOf(v);
    if (!box) continue;
    const inner = inflate(box, -1);
    if (!(inner.width > 0 && inner.height > 0)) continue;
    boxes.push({ v, inner });
  }
  for (const r of routes) {
    const e = r.edge;
    const skip = new Set(geo.ancestorsOf(e));
    const endIds = [e.source, e.target].filter((id) => id !== undefined);
    for (const id of endIds) {
      skip.add(id);
      const c = index.byId.get(id);
      if (c) for (const a of geo.ancestorsOf(c)) skip.add(a);
    }
    const first = r.points[0];
    const last = r.points[r.points.length - 1];
    const hits = [];
    for (const { v, inner } of boxes) {
      if (skip.has(v.id)) continue;
      if (endIds.some((id) => geo.ancestorsOf(v).has(id))) continue; // child of an end shape
      if (overlapArea(inflate(r.bbox, 0.5), inner) === 0) continue;
      // A frame around an end (drawn behind it without being its container).
      if (r.ends.some((box) => boxContains(inner, box))) continue;
      if (
        (e.source === undefined && pointInBox(first, inner)) ||
        (e.target === undefined && pointInBox(last, inner))
      ) {
        continue;
      }
      if (r.segs.some(([p, q]) => segmentHitsBox(p, q, inner))) hits.push(v);
    }
    // Report a container once, not each of its children the route also crosses.
    const hitIds = new Set(hits.map((v) => v.id));
    for (const v of hits) {
      if ([...geo.ancestorsOf(v)].some((a) => hitIds.has(a))) continue;
      warn(
        "edge_through_vertex",
        e,
        `Edge passes through vertex ${describe(v)}, which it does not connect` +
          (r.approximate ? " (approximate route)" : "")
      );
    }
  }
}

/** An issue in the output form; `at` is {id, label} or null for a file / page issue. */
function pageIssue(severity, rule, page, at, message) {
  return { severity, rule, page, id: at?.id ?? null, label: at?.label ?? null, message };
}

export const checkDrawioTool = {
  name: "check_drawio",
  description:
    "Checks a .drawio diagram (file or XML string) against structure rules and opt-in drawing " +
    "rules, without changing it. Structure errors (always checked): duplicate or missing ids, " +
    "missing parents, root or layer, dangling edge ends, unescaped attributes, '--' in comments; " +
    "unparseable XML is reported as a parse_error. Opt-in warnings: single_page, " +
    "orthogonal_edges, line_jumps, report_crossings (crossing edges without line jumps), " +
    "colour_rules (stroke colour / width of matching cells), geometry (overlapping vertices, " +
    "edges through vertices they don't connect). Edge routes are approximated, so crossings " +
    "and edge_through_vertex are hints. Returns errors, warnings (rule, page, cell id and " +
    "label) and `clean`. Run it after writing or editing a diagram.",
  inputSchema: {
    type: "object",
    properties: {
      file_path: {
        type: "string",
        description: "Absolute path to the .drawio or .xml file to check (or give `content`)",
      },
      content: {
        type: "string",
        description: "Diagram XML to check: a <mxfile> or a bare <mxGraphModel> (or give `file_path`)",
      },
      page: {
        type: ["string", "number"],
        description: "Page name or 0-based index. Default: all pages",
      },
      single_page: {
        type: "boolean",
        description: "Warn when the file holds more than one page. Default: false",
      },
      orthogonal_edges: {
        type: "boolean",
        description: "Warn on every edge without edgeStyle=orthogonalEdgeStyle. Default: false",
      },
      line_jumps: {
        type: "boolean",
        description: "Warn on every edge without a jumpStyle (other than none). Default: false",
      },
      report_crossings: {
        type: "boolean",
        description:
          "Warn on each pair of crossing edges where neither has a jumpStyle (approximate routes). " +
          "Default: false",
      },
      colour_rules: {
        type: "array",
        description:
          "Rules for the stroke of matching cells. A cell matches when every given matcher " +
          "matches (regular expressions; '/re/i' for flags). A missing strokeColor is 'default', " +
          "a missing strokeWidth is 1.",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "Name used in the warnings" },
            match: {
              type: "object",
              description: "Matchers (at least one)",
              properties: {
                label: { type: "string", description: "Regex on the cell's plain-text label" },
                endpoint_label: {
                  type: "string",
                  description: "Regex on the plain-text label of an edge's source or target (edges only)",
                },
                style: {
                  type: "object",
                  description: "Style key -> regex on its value (key must be present)",
                  additionalProperties: { type: "string" },
                },
                id: { type: "string", description: "Regex on the cell id" },
              },
            },
            stroke_color: {
              type: "array",
              items: { type: "string" },
              description: "Allowed strokeColor values (case-insensitive; 'default' allows a missing one)",
            },
            stroke_width: {
              type: "array",
              items: { type: ["number", "null"] },
              description: "[min, max] strokeWidth (null: no bound)",
            },
            applies_to: {
              type: "string",
              enum: ["edges", "vertices", "all"],
              description: "Cells the rule applies to. Default: edges",
            },
          },
          required: ["match"],
        },
      },
      geometry: {
        type: "boolean",
        description:
          "Warn on overlapping sibling vertices and on edges passing through a vertex they don't " +
          "connect (approximate routes). Default: false",
      },
    },
  },
  isReader: true,

  /**
   * Check a diagram.
   * @param {object} args - Tool arguments
   * @returns {object} {file_path?, sha256, clean, errors, warnings, summary}
   */
  read(args = {}) {
    const { file_path, content, page } = args;
    const hasFile = typeof file_path === "string" && file_path !== "";
    const hasContent = typeof content === "string" && content !== "";
    if (hasFile === hasContent) throw new Error("Give exactly one of file_path or content");
    const colourRules = compileColourRules(args.colour_rules);

    const text = hasFile ? readFileSync(file_path, "utf-8") : content;
    const result = { ...(hasFile ? { file_path } : {}), sha256: null, clean: false, errors: [], warnings: [] };
    const finish = (pagesChecked, stats) => {
      result.clean = result.errors.length === 0 && result.warnings.length === 0;
      result.summary = {
        errors: result.errors.length,
        warnings: result.warnings.length,
        pages_checked: pagesChecked,
        ...stats,
      };
      if (colourRules.length) {
        result.summary.colour_rules = colourRules.map((r) => ({ name: r.name, matched: r.matched, failed: r.failed }));
      }
      return result;
    };

    let doc;
    try {
      doc = loadDocument(text);
    } catch (e) {
      result.errors.push(pageIssue("error", "parse_error", null, null, e.message));
      return finish(0, {});
    }
    result.sha256 = doc.sha256;
    const names = pageNames(doc);
    const selected = selectPages(doc, page);

    if (args.single_page && doc.pages.length > 1) {
      const message = `File holds ${doc.pages.length} pages (${names.join(", ")}); expected one`;
      result.warnings.push(pageIssue("warning", "single_page", null, null, message));
    }

    const totals = {};
    for (const p of selected) {
      const pageName = names[p.index];
      let cells;
      try {
        cells = parseModel(p.modelXml).cells;
      } catch (e) {
        result.errors.push(pageIssue("error", "parse_error", pageName, null, e.message));
        continue;
      }
      for (const err of validateCells(cells, p.modelXml)) {
        result.errors.push(pageIssue(err.severity, err.rule, pageName, err, err.message));
      }
      const { warnings, stats } = checkCells(cells, { ...args, colourRules });
      for (const w of warnings) {
        result.warnings.push(pageIssue(w.severity, w.rule, pageName, w, w.message));
      }
      for (const [k, v] of Object.entries(stats)) totals[k] = (totals[k] ?? 0) + v;
    }
    return finish(selected.length, totals);
  },
};
