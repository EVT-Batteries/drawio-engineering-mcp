// Tests for export_drawio and the draw.io CLI helpers.
//
// Unit tests run everywhere. The integration test renders through the
// draw.io desktop CLI and is skipped when no CLI is found (e.g. CI).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  buildDrawioExportArgs,
  cliPageIndexBase,
  drawioCliCandidates,
  findDrawioCli,
} from "../src/core/drawio-cli.js";
import {
  countPages,
  exportDrawioTool,
  validateExportArgs,
  wrapDiagramXml,
} from "../src/tools/export-drawio.js";

const MODEL =
  '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
  '<mxCell id="2" value="Hello" style="rounded=1;" vertex="1" parent="1">' +
  '<mxGeometry x="20" y="20" width="120" height="60" as="geometry"/></mxCell>' +
  "</root></mxGraphModel>";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function scratchDir() {
  return mkdtempSync(join(tmpdir(), "drawio-export-test-"));
}

// ---------------------------------------------------------------- arguments

test("buildDrawioExportArgs: minimal options give format, output and input only", () => {
  const args = buildDrawioExportArgs({ inputPath: "in.drawio", outputPath: "out.png", format: "png" });
  assert.deepEqual(args, ["--export", "--format", "png", "--output", "out.png", "in.drawio"]);
});

test("buildDrawioExportArgs: every option maps to its flag, page index converted", () => {
  const args = buildDrawioExportArgs({
    inputPath: "C:/a b/in & out.drawio",
    outputPath: "C:/a b/out.pdf",
    format: "pdf",
    pageIndex: 0,
    pageIndexBase: 1,
    scale: 2,
    border: 10,
    width: 800,
    height: 600,
    crop: true,
  });
  assert.deepEqual(args, [
    "--export", "--format", "pdf",
    "--page-index", "1",
    "--scale", "2",
    "--border", "10",
    "--width", "800",
    "--height", "600",
    "--crop",
    "--output", "C:/a b/out.pdf",
    "C:/a b/in & out.drawio",
  ]);
});

test("buildDrawioExportArgs: 0-based CLI keeps the page index; flags off when false", () => {
  const args = buildDrawioExportArgs({
    inputPath: "i", outputPath: "o", format: "svg",
    pageIndex: 2, pageIndexBase: 0, transparent: false, crop: false, noSandbox: true,
  });
  assert.deepEqual(args, ["--no-sandbox", "--export", "--format", "svg", "--page-index", "2", "--output", "o", "i"]);
  const t = buildDrawioExportArgs({ inputPath: "i", outputPath: "o", format: "png", transparent: true, border: 0 });
  assert.ok(t.includes("--transparent"));
  assert.deepEqual(t.slice(t.indexOf("--border"), t.indexOf("--border") + 2), ["--border", "0"]);
});

test("buildDrawioExportArgs: rejects unknown formats", () => {
  assert.throws(() => buildDrawioExportArgs({ inputPath: "i", outputPath: "o", format: "gif" }), /Unsupported format/);
});

test("cliPageIndexBase: 1-based from v27.0.2, 0-based before, 1 when unknown", () => {
  assert.equal(cliPageIndexBase("32.7.4"), 1);
  assert.equal(cliPageIndexBase("27.0.2"), 1);
  assert.equal(cliPageIndexBase("27.0.1"), 0);
  assert.equal(cliPageIndexBase("24.7.17"), 0);
  assert.equal(cliPageIndexBase(null), 1);
});

// ---------------------------------------------------------------- discovery

test("findDrawioCli: DRAWIO_CLI pointing at a missing file is a clear error", () => {
  const missing = join(tmpdir(), "no-such-dir", "draw.io-missing.exe");
  assert.throws(
    () => findDrawioCli({ env: { DRAWIO_CLI: missing }, platform: "linux" }),
    (err) => err.message.includes("DRAWIO_CLI") && err.message.includes(missing)
  );
});

test("findDrawioCli: DRAWIO_CLI wins over standard locations", () => {
  const found = findDrawioCli({
    env: { DRAWIO_CLI: process.execPath, PATH: "/usr/bin" },
    platform: "linux",
  });
  assert.equal(found, process.execPath);
});

test("findDrawioCli: null when nothing is installed", () => {
  const found = findDrawioCli({
    env: { PATH: "/nowhere" },
    platform: "linux",
    isFile: () => false,
  });
  assert.equal(found, null);
});

test("findDrawioCli: Windows standard install locations", () => {
  const env = { ProgramFiles: "C:\\Program Files", LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" };
  const programFiles = "C:\\Program Files\\draw.io\\draw.io.exe";
  const perUser = "C:\\Users\\u\\AppData\\Local\\Programs\\draw.io\\draw.io.exe";
  assert.deepEqual(drawioCliCandidates({ env, platform: "win32" }).slice(0, 2), [programFiles, perUser]);
  assert.equal(findDrawioCli({ env, platform: "win32", isFile: (p) => p === perUser }), perUser);
});

test("findDrawioCli: macOS and Linux candidates", () => {
  assert.ok(
    drawioCliCandidates({ env: {}, platform: "darwin" }).includes("/Applications/draw.io.app/Contents/MacOS/draw.io")
  );
  const linux = drawioCliCandidates({ env: { PATH: "/usr/local/bin:/home/u/bin" }, platform: "linux" });
  for (const p of ["/usr/local/bin/drawio", "/home/u/bin/draw.io", "/opt/drawio/drawio", "/usr/bin/drawio", "/snap/bin/drawio"]) {
    assert.ok(linux.includes(p), `missing ${p}`);
  }
  const found = findDrawioCli({
    env: { PATH: "/home/u/bin" },
    platform: "linux",
    isFile: (p) => p === "/opt/drawio/drawio" || p === "/home/u/bin/drawio",
    isExecutable: (p) => p === "/opt/drawio/drawio",
  });
  assert.equal(found, "/opt/drawio/drawio");
});

// ---------------------------------------------------------------- content

test("wrapDiagramXml: wraps a bare mxGraphModel in a one-page mxfile", () => {
  const wrapped = wrapDiagramXml(`<?xml version="1.0"?>\n${MODEL}\n`);
  assert.equal(wrapped, `<mxfile><diagram name="Page-1" id="page-1">${MODEL}</diagram></mxfile>`);
  assert.equal(countPages(wrapped), 1);
});

test("wrapDiagramXml: leaves an mxfile unchanged and rejects other text", () => {
  const file = `<mxfile host="x"><diagram id="a" name="A">${MODEL}</diagram><diagram id="b" name="B">${MODEL}</diagram></mxfile>`;
  assert.equal(wrapDiagramXml(file), file);
  assert.equal(countPages(file), 2);
  assert.throws(() => wrapDiagramXml("<svg/>"), /mxGraphModel/);
});

// ---------------------------------------------------------------- validation

test("export_drawio: requires exactly one of file_path and content", async () => {
  await assert.rejects(exportDrawioTool.export({}), /either file_path .* or content/);
  await assert.rejects(exportDrawioTool.export({ format: "png" }), /either file_path/);
  await assert.rejects(exportDrawioTool.export({ file_path: "a.drawio", content: MODEL }), /not both/);
});

test("export_drawio: schema no longer requires content", () => {
  assert.equal(exportDrawioTool.inputSchema.required, undefined);
  assert.deepEqual(exportDrawioTool.inputSchema.properties.format.enum, ["png", "svg", "pdf"]);
});

test("validateExportArgs: defaults, ranges and format-specific options", () => {
  const opts = validateExportArgs({ content: MODEL });
  assert.equal(opts.format, "png");
  assert.equal(opts.border, 10);
  assert.equal(opts.pageIndex, undefined);
  assert.equal(opts.scale, undefined);
  assert.throws(() => validateExportArgs({ file_path: join(tmpdir(), "no-such-file.drawio") }), /does not exist/);
  assert.throws(() => validateExportArgs({ content: MODEL, format: "gif" }), /Unsupported format/);
  assert.throws(() => validateExportArgs({ content: MODEL, page_index: 1 }), /out of range/);
  assert.throws(() => validateExportArgs({ content: MODEL, page_index: -1 }), /page_index/);
  assert.throws(() => validateExportArgs({ content: MODEL, scale: 0 }), /scale/);
  assert.throws(() => validateExportArgs({ content: MODEL, format: "pdf", transparent: true }), /transparent/);
  assert.throws(() => validateExportArgs({ content: MODEL, crop: true }), /crop/);
  assert.throws(() => validateExportArgs({ content: MODEL, output_path: "x.svg" }), /extension/);
});

test("export_drawio: passes only given options to the CLI and cleans up the temp input", async () => {
  const dir = scratchDir();
  try {
    let seen;
    const out = join(dir, "sub dir", "out.png");
    const result = await exportDrawioTool.export(
      { content: MODEL, output_path: out, scale: 2 },
      {
        findCli: () => "/fake/drawio",
        runExport: async (o) => {
          seen = o;
          assert.equal(readFileSync(o.inputPath, "utf-8"), wrapDiagramXml(MODEL));
          writeFileSync(o.outputPath, PNG_SIGNATURE);
          return { bytes: PNG_SIGNATURE.length };
        },
      }
    );
    assert.equal(seen.scale, 2);
    assert.equal(seen.border, 10);
    assert.equal(seen.width, undefined);
    assert.equal(seen.pageIndex, undefined);
    assert.equal(existsSync(seen.inputPath), false, "temp input not deleted");
    assert.deepEqual(result, {
      file_path: out,
      format: "png",
      rendered: true,
      renderer: "drawio-cli",
      cli_path: "/fake/drawio",
      bytes: PNG_SIGNATURE.length,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("export_drawio: without a CLI, svg falls back to an unrendered placeholder", async () => {
  const dir = scratchDir();
  try {
    const out = join(dir, "out.svg");
    const result = await exportDrawioTool.export(
      { content: MODEL, format: "svg", output_path: out },
      { findCli: () => null }
    );
    assert.equal(result.rendered, false);
    assert.equal(result.renderer, "placeholder");
    assert.match(result.note, /DRAWIO_CLI/);
    assert.ok(result.bytes > 0);
    assert.match(readFileSync(out, "utf-8"), /<svg/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("export_drawio: without a CLI, pdf is an error naming the options", async () => {
  await assert.rejects(
    exportDrawioTool.export({ content: MODEL, format: "pdf" }, { findCli: () => null }),
    /draw\.io desktop CLI.*DRAWIO_CLI/s
  );
});

// ---------------------------------------------------------------- integration

let cliPath = null;
try {
  cliPath = findDrawioCli();
} catch {
  cliPath = null;
}

test(
  "integration: renders a diagram to PNG through the draw.io CLI",
  { skip: cliPath ? false : "draw.io desktop CLI not found", timeout: 180000 },
  async () => {
    const dir = scratchDir();
    try {
      const src = join(dir, "in & out dir", "two pages.drawio");
      mkdirSync(join(dir, "in & out dir"));
      // Page B's shape is wider than page A's, so the page shows in the width.
      const wideModel = MODEL.replace('width="120"', 'width="400"');
      writeFileSync(
        src,
        `<mxfile><diagram id="a" name="A">${MODEL}</diagram><diagram id="b" name="B">${wideModel}</diagram></mxfile>`,
        "utf-8"
      );
      const out = join(dir, "in & out dir", "page 2.png");
      const result = await exportDrawioTool.export({ file_path: src, output_path: out, page_index: 1 });
      assert.equal(result.renderer, "drawio-cli");
      assert.equal(result.rendered, true);
      assert.equal(result.page_index, 1);
      assert.equal(result.file_path, out);
      const bytes = readFileSync(out);
      assert.equal(result.bytes, bytes.length);
      assert.ok(bytes.subarray(0, 8).equals(PNG_SIGNATURE), "not a PNG");

      // Bare mxGraphModel content (page A only) to the default temp output.
      const fromContent = await exportDrawioTool.export({ content: MODEL });
      try {
        const first = readFileSync(fromContent.file_path);
        assert.ok(first.subarray(0, 8).equals(PNG_SIGNATURE), "not a PNG");
        // PNG IHDR width is the big-endian uint32 at byte 16.
        assert.ok(bytes.readUInt32BE(16) > first.readUInt32BE(16), "page_index 1 did not select page B");
      } finally {
        rmSync(fromContent.file_path, { force: true });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
);
