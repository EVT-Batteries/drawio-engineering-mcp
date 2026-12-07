import { existsSync } from "node:fs";
import { isAbsolute } from "node:path";
import { randomUUID } from "node:crypto";
import { loadDocument, parseModel, validateCells, encodeAttr } from "../core/drawio-file.js";
import { writeDiagramFile } from "../core/file-io.js";

/** Wrap a bare <mxGraphModel> in an <mxfile> envelope with one page. */
export function wrapModel(modelXml, pageName = "Page-1") {
  const id = randomUUID().replace(/-/g, "").slice(0, 20);
  const body = modelXml.trim().replace(/\r?\n/g, "\n    ");
  return (
    `<mxfile host="drawio-engineering-mcp">\n` +
    `  <diagram id="${id}" name="${encodeAttr(pageName)}">\n` +
    `    ${body}\n` +
    `  </diagram>\n` +
    `</mxfile>\n`
  );
}

/** Structural errors of every page of a document text (parse errors included). */
export function documentErrors(text) {
  let doc;
  try {
    doc = loadDocument(text);
  } catch (e) {
    return { doc: null, errors: [{ severity: "error", rule: "parse_error", page: null, message: e.message }] };
  }
  const errors = [];
  const pages = [];
  for (const p of doc.pages) {
    try {
      const { cells } = parseModel(p.modelXml);
      pages.push({ index: p.index, name: p.name, compressed: p.compressed, cells: cells.length });
      for (const e of validateCells(cells, p.modelXml)) errors.push({ ...e, page: p.name });
    } catch (e) {
      errors.push({ severity: "error", rule: "parse_error", page: p.name, message: e.message });
    }
  }
  return { doc, errors, pages };
}

export const writeDrawioTool = {
  name: "write_drawio",
  description:
    "Writes a complete draw.io diagram to a .drawio file on disk (no browser). " +
    "`content` is an <mxGraphModel> (wrapped in an <mxfile> page named `page_name`) or a full " +
    "<mxfile>. The XML is parsed and its structure validated first (unique ids, parents, root " +
    "and layer cells, edge ends, escaping); with any error nothing is written and the errors " +
    "are returned. An existing file is only replaced with `overwrite: true`; it is backed up " +
    "first. Use edit_drawio to change single cells of an existing file, check_drawio for " +
    "drawing rules and export_drawio to render it.",
  inputSchema: {
    type: "object",
    properties: {
      file_path: { type: "string", description: "Absolute path of the .drawio file to write" },
      content: {
        type: "string",
        description: "Diagram XML: an <mxGraphModel> or a full <mxfile> document",
      },
      page_name: {
        type: "string",
        description: "Page name when `content` is a bare <mxGraphModel>. Default: Page-1",
      },
      overwrite: {
        type: "boolean",
        description: "Replace an existing file (backed up first). Default: false",
      },
      base_sha256: {
        type: "string",
        description:
          "With overwrite: the sha256 of the file as last read (read_drawio); fails if it changed since",
      },
      dry_run: {
        type: "boolean",
        description: "Validate and report without writing. Default: false",
      },
    },
    required: ["file_path", "content"],
  },
  isWriter: true,

  write(args) {
    const { file_path, content, page_name, overwrite = false, base_sha256, dry_run = false } = args;
    if (!file_path || !isAbsolute(file_path)) {
      return { ok: false, written: false, error: "file_path must be an absolute path" };
    }
    if (!content || !content.trim()) {
      return { ok: false, written: false, error: "content is empty" };
    }
    const trimmed = content.trimStart();
    const isMxfile = /^(<\?xml[^>]*>\s*)?<mxfile[\s>]/.test(trimmed);
    const text = isMxfile ? content : wrapModel(content, page_name);

    const { errors, pages } = documentErrors(text);
    if (errors.length) {
      return { ok: false, written: false, file_path, errors, error: "Structure errors: nothing written" };
    }
    const exists = existsSync(file_path);
    if (exists && !overwrite) {
      return {
        ok: false,
        written: false,
        file_path,
        error: "File exists. Pass overwrite: true to replace it, or use edit_drawio to change it.",
      };
    }
    if (dry_run) {
      return { ok: true, written: false, dry_run: true, file_path, would_create: !exists, pages, errors: [] };
    }
    let res;
    try {
      res = writeDiagramFile(file_path, text, { expectSha: base_sha256 });
    } catch (e) {
      return { ok: false, written: false, file_path, error: e.message };
    }
    return { ok: true, written: true, file_path, ...res, pages, errors: [] };
  },
};
