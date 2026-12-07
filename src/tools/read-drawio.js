import { readFileSync } from "fs";
import {
  loadDocument,
  selectPages,
  pageNames,
  parseModel,
  cellIndex,
  layerOf,
  labelText,
} from "../core/drawio-file.js";

/**
 * Structured shapes / edges / layers of one page's cells.
 *
 * @param {object[]} cells - cells from parseModel
 * @param {object} opts - {include_context}
 */
export function describeCells(cells, { include_context = true } = {}) {
  const index = cellIndex(cells);
  const shapes = [];
  const edges = [];
  const layers = [];

  const labelOf = (id) => {
    const c = index.byId.get(id);
    return c ? labelText(c.value) : undefined;
  };

  for (const c of cells) {
    if (c.unknown || c.id === index.rootId) continue;
    if (index.layerIds.has(c.id)) {
      layers.push({
        id: c.id,
        parent: c.parent,
        value: c.value || (layers.length === 0 ? "Default Layer" : `Layer ${c.id}`),
      });
      continue;
    }
    const base = { id: c.id, parent: c.parent, value: c.value };
    const text = labelText(c.value);
    if (text !== c.value) base.text = text;
    if (c.wrapper) base.properties = c.properties;
    if (include_context) {
      const layer = layerOf(c, index);
      if (layer) base.layer = layer.value || layer.id;
      if (!index.layerIds.has(c.parent)) {
        const container = index.byId.get(c.parent);
        if (container) base.container = labelText(container.value) || container.id;
      }
    }

    if (c.edge) {
      const edge = {
        ...base,
        style: { ...c.styleMap },
        source: c.source,
        target: c.target,
        // Only reported for an end not attached to a cell; draw.io keeps a
        // stale point on attached ends, which it ignores when rendering.
        source_point: c.source ? undefined : c.sourcePoint,
        target_point: c.target ? undefined : c.targetPoint,
        points: c.points,
      };
      if (include_context) {
        if (c.source) edge.source_label = labelOf(c.source);
        if (c.target) edge.target_label = labelOf(c.target);
      }
      edges.push(edge);
    } else if (c.vertex) {
      shapes.push({ ...base, style: { ...c.styleMap }, geometry: c.geometry });
    }
  }

  return { shapes, edges, layers };
}

export const readDrawioTool = {
  name: "read_drawio",
  description:
    "Reads and parses a .drawio or .xml diagram file, returning structured JSON with all shapes, " +
    "edges, and their properties (labels, positions, styles, connections). " +
    "Handles multi-page files (all pages, or one with `page`) and compressed pages. " +
    "`text` gives an HTML label as plain text; `layer` / `container` and an edge's " +
    "`source_label` / `target_label` give context. " +
    "An edge end not attached to a shape is given as source_point / target_point. " +
    "`sha256` identifies the file version (pass it to edit_drawio as `base_sha256`). " +
    "Use this to analyze existing diagrams, extract component lists, or understand diagram structure " +
    "before making modifications.",
  inputSchema: {
    type: "object",
    properties: {
      file_path: {
        type: "string",
        description: "Absolute path to the .drawio or .xml file to read",
      },
      page: {
        type: ["string", "number"],
        description:
          "Page name or 0-based index. Default: all pages (one page is returned flat, " +
          "several as `pages`).",
      },
      include_style_details: {
        type: "boolean",
        description:
          "Include parsed style properties for each shape/edge. Default: true",
      },
      include_geometry: {
        type: "boolean",
        description:
          "Include position and size for each shape, and waypoints and free end " +
          "points for each edge. Default: true",
      },
      include_context: {
        type: "boolean",
        description:
          "Include each cell's layer and container, and the labels of an edge's " +
          "source and target. Default: true",
      },
    },
    required: ["file_path"],
  },
  isReader: true,

  /**
   * Read and parse a .drawio file.
   * @param {object} args - Tool arguments
   * @returns {object} Parsed diagram data
   */
  read(args) {
    const {
      file_path,
      page,
      include_style_details = true,
      include_geometry = true,
      include_context = true,
    } = args;

    const doc = loadDocument(readFileSync(file_path, "utf-8"));
    const selected = selectPages(doc, page);

    const pages = selected.map((p) => {
      const { cells } = parseModel(p.modelXml);
      const result = describeCells(cells, { include_context });
      if (!include_style_details) {
        for (const s of result.shapes) delete s.style;
        for (const e of result.edges) delete e.style;
      }
      if (!include_geometry) {
        for (const s of result.shapes) delete s.geometry;
        for (const e of result.edges) {
          delete e.points;
          delete e.source_point;
          delete e.target_point;
        }
      }
      return {
        index: p.index,
        id: p.id,
        name: p.name,
        compressed: p.compressed,
        summary: {
          shapes: result.shapes.length,
          edges: result.edges.length,
          layers: result.layers.length,
        },
        ...result,
      };
    });

    const header = { file_path, sha256: doc.sha256, page_names: pageNames(doc) };
    if (pages.length === 1) {
      const { index, id, name, compressed, ...rest } = pages[0];
      return { ...header, page: { index, id, name, compressed }, ...rest };
    }
    return { ...header, pages };
  },
};
