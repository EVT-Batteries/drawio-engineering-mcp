import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { basename, dirname, extname, join, resolve } from "path";
import { randomBytes } from "crypto";
import { generateDrawioUrl } from "../core/compression.js";
import { EXPORT_FORMATS, findDrawioCli, runDrawioExport } from "../core/drawio-cli.js";

const INSTALL_HINT =
  "Install draw.io desktop (https://github.com/jgraph/drawio-desktop/releases) " +
  "or set the DRAWIO_CLI environment variable to the path of its executable.";

/** Output extensions that select a format of their own. */
const FORMAT_EXTENSIONS = {
  ".png": "png",
  ".svg": "svg",
  ".pdf": "pdf",
  ".jpg": "jpg",
  ".jpeg": "jpg",
  ".xml": "xml",
  ".drawio": "xml",
  ".html": "html",
};

export const exportDrawioTool = {
  name: "export_drawio",
  description:
    "Renders a draw.io diagram to a PNG, SVG or PDF file through the draw.io desktop " +
    "command-line exporter, so the image can be viewed without opening an editor. " +
    "Give either file_path (an existing .drawio / .xml file) or content (diagram XML: " +
    "<mxGraphModel> or <mxfile>). Finds the CLI via the DRAWIO_CLI environment variable " +
    "or the standard install locations. Without the CLI, SVG falls back to an unrendered " +
    "placeholder (rendered: false) and PNG to puppeteer-core if installed. " +
    "Returns the output file path, renderer and size in bytes.",
  inputSchema: {
    type: "object",
    properties: {
      file_path: {
        type: "string",
        description:
          "Path to an existing .drawio / .xml diagram file. Give this or content, not both.",
      },
      content: {
        type: "string",
        description:
          "Diagram XML: a bare <mxGraphModel> (wrapped as a one-page file) or a full " +
          "<mxfile>. Give this or file_path, not both.",
      },
      format: {
        type: "string",
        enum: ["png", "svg", "pdf"],
        description: "Export format. Default: png",
      },
      output_path: {
        type: "string",
        description:
          "Output file path. Default: a new file in the system temp directory. " +
          "Parent directories are created; an existing file is overwritten.",
      },
      page_index: {
        type: "integer",
        minimum: 0,
        description:
          "0-based page to export (0 = first page). Default: the first page. " +
          "Converted to the CLI's own numbering (1-based since draw.io v27.0.2).",
      },
      scale: {
        type: "number",
        exclusiveMinimum: 0,
        description: "Scale factor for the diagram size (e.g. 2 for a sharper PNG).",
      },
      border: {
        type: "integer",
        minimum: 0,
        description: "Border width around the diagram in pixels. Default: 10",
      },
      width: {
        type: "integer",
        minimum: 1,
        description: "Fit the output into this width in pixels, keeping the aspect ratio.",
      },
      height: {
        type: "integer",
        minimum: 1,
        description: "Fit the output into this height in pixels, keeping the aspect ratio.",
      },
      transparent: {
        type: "boolean",
        description: "Transparent background (png and svg only).",
      },
      crop: {
        type: "boolean",
        description: "Crop the PDF to the diagram size (pdf only).",
      },
    },
  },
  isExporter: true,

  /**
   * Export a diagram to a file.
   * @param {object} args - Tool arguments
   * @param {object} [deps] - Injection points for tests.
   * @param {() => string|null} [deps.findCli]
   * @param {typeof runDrawioExport} [deps.runExport]
   * @returns {Promise<object>} Result with file path, renderer and size
   */
  async export(args, deps = {}) {
    const opts = validateExportArgs(args);
    const findCli = deps.findCli || findDrawioCli;
    const runExport = deps.runExport || runDrawioExport;

    const outFile = opts.outputPath || defaultOutputPath(opts.format);
    const cliPath = findCli();

    if (cliPath) {
      return exportWithCli(opts, outFile, cliPath, runExport);
    }

    const xml = opts.content ?? readFileSync(opts.filePath, "utf-8");
    if (opts.format === "svg") {
      return exportPlaceholderSvg(xml, outFile);
    }
    if (opts.format === "png") {
      return exportPngWithPuppeteer(xml, outFile, opts);
    }
    throw new Error(`Exporting ${opts.format.toUpperCase()} requires the draw.io desktop CLI. ${INSTALL_HINT}`);
  },
};

/**
 * Validate and normalise tool arguments.
 * @param {object} args
 * @returns {object} Normalised options
 */
export function validateExportArgs(args = {}) {
  const hasFile = typeof args.file_path === "string" && args.file_path.trim() !== "";
  const hasContent = typeof args.content === "string" && args.content.trim() !== "";
  if (hasFile === hasContent) {
    throw new Error(
      hasFile
        ? "Give either file_path or content, not both."
        : "Give either file_path (an existing .drawio / .xml file) or content (diagram XML)."
    );
  }

  const format = args.format ?? "png";
  if (!EXPORT_FORMATS.includes(format)) {
    throw new Error(`Unsupported format "${format}". Use one of: ${EXPORT_FORMATS.join(", ")}.`);
  }

  let filePath;
  let content;
  if (hasFile) {
    filePath = resolve(args.file_path);
    let st;
    try {
      st = statSync(filePath);
    } catch {
      throw new Error(`file_path does not exist: ${filePath}`);
    }
    if (!st.isFile()) throw new Error(`file_path is not a file: ${filePath}`);
  } else {
    content = wrapDiagramXml(args.content);
  }

  let outputPath;
  if (args.output_path !== undefined && args.output_path !== null && args.output_path !== "") {
    outputPath = resolve(args.output_path);
    const extFormat = FORMAT_EXTENSIONS[extname(outputPath).toLowerCase()];
    if (extFormat && extFormat !== format) {
      throw new Error(
        `output_path "${basename(outputPath)}" has a .${extFormat} extension but format is "${format}".`
      );
    }
  }

  const pageIndex = optionalNumber(args, "page_index", { integer: true, min: 0 });
  if (pageIndex !== undefined) {
    const xml = content ?? readTextIfSmall(filePath);
    const pages = xml === null ? null : countPages(xml);
    if (pages !== null && pageIndex >= pages) {
      throw new Error(
        `page_index ${pageIndex} is out of range: the diagram has ${pages} page(s) (0-based).`
      );
    }
  }

  const transparent = optionalBoolean(args, "transparent");
  if (transparent && format === "pdf") {
    throw new Error("transparent applies to png and svg only.");
  }
  const crop = optionalBoolean(args, "crop");
  if (crop && format !== "pdf") {
    throw new Error("crop applies to pdf only.");
  }

  return {
    filePath,
    content,
    format,
    outputPath,
    pageIndex,
    scale: optionalNumber(args, "scale", { min: 0, exclusiveMin: true }),
    border: optionalNumber(args, "border", { integer: true, min: 0 }) ?? 10,
    width: optionalNumber(args, "width", { integer: true, min: 1 }),
    height: optionalNumber(args, "height", { integer: true, min: 1 }),
    transparent,
    crop,
  };
}

/**
 * Turn diagram XML into a complete draw.io file. A bare <mxGraphModel> is
 * wrapped in a one-page <mxfile>; an <mxfile> is returned unchanged.
 * @param {string} xml
 * @returns {string}
 */
export function wrapDiagramXml(xml) {
  const body = String(xml)
    .replace(/^﻿/, "")
    .replace(/^\s*<\?xml[^>]*\?>\s*/, "")
    .trim();
  if (/^<mxfile[\s>]/.test(body)) return body;
  if (/^<mxGraphModel[\s>/]/.test(body)) {
    return `<mxfile><diagram name="Page-1" id="page-1">${body}</diagram></mxfile>`;
  }
  throw new Error("content must be draw.io XML starting with <mxGraphModel> or <mxfile>.");
}

/**
 * Count the pages of a draw.io file (number of <diagram> elements; a bare
 * <mxGraphModel> is one page).
 * @param {string} xml
 * @returns {number|null} null when the text is not draw.io XML
 */
export function countPages(xml) {
  const diagrams = (xml.match(/<diagram[\s>]/g) || []).length;
  if (diagrams > 0) return diagrams;
  return /<mxGraphModel[\s>]/.test(xml) ? 1 : null;
}

function readTextIfSmall(filePath) {
  try {
    if (statSync(filePath).size > 50 * 1024 * 1024) return null;
    return readFileSync(filePath, "utf-8");
  } catch {
    return null;
  }
}

function optionalNumber(args, key, { integer = false, min, exclusiveMin = false } = {}) {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  const ok =
    typeof value === "number" &&
    Number.isFinite(value) &&
    (!integer || Number.isInteger(value)) &&
    (min === undefined || (exclusiveMin ? value > min : value >= min));
  if (!ok) {
    const kind = integer ? "an integer" : "a number";
    const bound = min === undefined ? "" : exclusiveMin ? ` > ${min}` : ` >= ${min}`;
    throw new Error(`${key} must be ${kind}${bound}, got ${JSON.stringify(value)}.`);
  }
  return value;
}

function optionalBoolean(args, key) {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") {
    throw new Error(`${key} must be a boolean, got ${JSON.stringify(value)}.`);
  }
  return value;
}

function defaultOutputPath(format) {
  return join(tmpdir(), `drawio-export-${Date.now()}-${randomBytes(4).toString("hex")}.${format}`);
}

/**
 * Export through the draw.io CLI. The CLI writes into a private temp
 * directory; the result is copied to the requested path only after it is
 * verified, so a failed export never clobbers an existing output file.
 */
async function exportWithCli(opts, outFile, cliPath, runExport) {
  const workDir = mkdtempSync(join(tmpdir(), "drawio-export-"));
  try {
    let inputPath = opts.filePath;
    if (opts.content !== undefined) {
      inputPath = join(workDir, "diagram.drawio");
      writeFileSync(inputPath, opts.content, "utf-8");
    }
    const tmpOut = join(workDir, `export.${opts.format}`);

    const run = await runExport({
      cliPath,
      inputPath,
      outputPath: tmpOut,
      format: opts.format,
      pageIndex: opts.pageIndex,
      scale: opts.scale,
      border: opts.border,
      width: opts.width,
      height: opts.height,
      transparent: opts.transparent,
      crop: opts.crop,
    });

    mkdirSync(dirname(outFile), { recursive: true });
    copyFileSync(tmpOut, outFile);

    const result = {
      file_path: outFile,
      format: opts.format,
      rendered: true,
      renderer: "drawio-cli",
      cli_path: cliPath,
    };
    if (opts.pageIndex !== undefined) result.page_index = opts.pageIndex;
    result.bytes = statSync(outFile).size || run.bytes;
    return result;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * Fallback without the CLI: an SVG that embeds the diagram XML but does
 * not render it.
 */
function exportPlaceholderSvg(xmlContent, outFile) {
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
     version="1.1" width="800" height="600" viewBox="0 0 800 600">
  <defs/>
  <foreignObject width="100%" height="100%">
    <div xmlns="http://www.w3.org/1999/xhtml">
      <!-- draw.io diagram embedded as XML data -->
      <pre style="display:none">${escapeHtml(xmlContent)}</pre>
      <p style="font-family:sans-serif;color:#666;text-align:center;padding-top:280px;">
        draw.io diagram (open in draw.io for full rendering)
      </p>
    </div>
  </foreignObject>
  <!-- Raw XML stored for re-import -->
  <desc>${escapeHtml(xmlContent)}</desc>
</svg>`;

  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, svg, "utf-8");

  return {
    file_path: outFile,
    format: "svg",
    rendered: false,
    renderer: "placeholder",
    bytes: statSync(outFile).size,
    note:
      "The draw.io desktop CLI was not found, so this SVG only embeds the diagram XML " +
      `and shows a placeholder instead of the drawing. ${INSTALL_HINT}`,
  };
}

/**
 * Fallback without the CLI: PNG screenshot of the draw.io web viewer via
 * puppeteer-core (optional dependency).
 */
async function exportPngWithPuppeteer(xmlContent, outFile, opts) {
  let puppeteer;
  try {
    puppeteer = await import("puppeteer-core");
  } catch {
    throw new Error(
      "PNG export needs the draw.io desktop CLI or puppeteer-core, and neither was found. " +
        `${INSTALL_HINT} Alternatively install puppeteer-core (npm install puppeteer-core) ` +
        "with a Chromium browser (npx puppeteer browsers install chrome)."
    );
  }

  const width = opts.width ?? 800;
  const height = opts.height ?? 600;
  const url = generateDrawioUrl(xmlContent, "xml", {
    lightbox: true,
    dark: false,
    extraParams: {},
  });

  const browser = await puppeteer.default.launch({
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width, height });
    await page.goto(url, { waitUntil: "networkidle0", timeout: 30000 });

    // Wait for draw.io to render
    await new Promise((r) => setTimeout(r, 2000));

    mkdirSync(dirname(outFile), { recursive: true });
    await page.screenshot({ path: outFile, fullPage: false });
  } finally {
    await browser.close();
  }

  return {
    file_path: outFile,
    format: "png",
    rendered: true,
    renderer: "puppeteer",
    bytes: statSync(outFile).size,
  };
}

function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
