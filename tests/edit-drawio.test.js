// write_drawio and edit_drawio: byte preservation, operations, atomicity.

import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { writeDrawioTool } from "../src/tools/write-drawio.js";
import { editDrawioTool } from "../src/tools/edit-drawio.js";
import { readDrawioTool } from "../src/tools/read-drawio.js";
import { loadDocument, parseModel, compressPage, sha256 } from "../src/core/drawio-file.js";

const FILE = `<mxfile host="Electron" modified="x">
  <diagram id="d1" name="Power">
    <mxGraphModel dx="100" dy="200" grid="1">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <mxCell id="bat" value="Battery" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1">
          <mxGeometry x="40" y="40" width="120" height="60" as="geometry" />
        </mxCell>
        <mxCell id="fuse" value="F1" style="rounded=0;html=1;" vertex="1" parent="1">
          <mxGeometry x="240" y="40" width="80" height="40" as="geometry" />
        </mxCell>
        <mxCell id="w1" style="edgeStyle=orthogonalEdgeStyle;html=1;" edge="1" parent="1" source="bat" target="fuse">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="w1lbl" value="HV+" style="edgeLabel;html=1;" vertex="1" connectable="0" parent="w1">
          <mxGeometry x="-0.2" relative="1" as="geometry">
            <mxPoint as="offset" />
          </mxGeometry>
        </mxCell>
        <mxCell id="note" value="note" style="text;" vertex="1" parent="1">
          <mxGeometry x="40" y="200" width="60" height="20" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;

let dir;
let file;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "edit-drawio-"));
  file = join(dir, "d.drawio");
  writeFileSync(file, FILE, "utf-8");
  process.env.DRAWIO_BACKUP_DIR = join(dir, "backups");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.DRAWIO_BACKUP_DIR;
});

const edit = (operations, extra = {}) => editDrawioTool.write({ file_path: file, operations, ...extra });
const read = () => readFileSync(file, "utf-8");

test("update one cell: only its lines change", () => {
  const r = edit([{ op: "update", id: "fuse", value: "F1 400 A", style: { strokeColor: "#FF6600" } }]);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.written, true);
  assert.ok(existsSync(r.backup_path));
  const out = read();
  const diff = FILE.split("\n").filter((l, i) => out.split("\n")[i] !== l);
  assert.deepEqual(diff, ['        <mxCell id="fuse" value="F1" style="rounded=0;html=1;" vertex="1" parent="1">']);
  assert.match(out, /<mxCell id="fuse" value="F1 400 A" style="rounded=0;html=1;strokeColor=#FF6600;" vertex="1" parent="1">/);
  assert.deepEqual(r.changed[0].before.value, "F1");
  assert.deepEqual(r.changed[0].after.value, "F1 400 A");
});

test("update geometry merges, style null removes a key", () => {
  const r = edit([{ op: "update", id: "bat", geometry: { x: 60, width: 140 }, style: { rounded: null } }]);
  assert.equal(r.ok, true);
  const out = read();
  assert.match(out, /style="whiteSpace=wrap;html=1;"/);
  assert.match(out, /<mxGeometry x="60" y="40" width="140" height="60" as="geometry" \/>/);
});

test("add_vertex and add_edge are inserted before </root> with file indentation", () => {
  const r = edit([
    { op: "add_vertex", id: "k1", value: "K1 & K2 <NO>", style: { rounded: 0, html: 1 }, geometry: { x: 400, y: 40, width: 80, height: 40 } },
    { op: "add_edge", id: "w2", source: "fuse", target: "k1", style: "edgeStyle=orthogonalEdgeStyle;", points: [[360, 60]] },
  ]);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.added, ["k1", "w2"]);
  const out = read();
  assert.ok(out.startsWith(FILE.slice(0, FILE.indexOf("      </root>"))));
  assert.match(out, /\n        <mxCell id="k1" value="K1 &amp;amp; K2 &amp;lt;NO&amp;gt;" style="rounded=0;html=1;" vertex="1" parent="1">\n          <mxGeometry x="400" y="40" width="80" height="40" as="geometry" \/>\n        <\/mxCell>\n/);
  const parsed = readDrawioTool.read({ file_path: file });
  const k1 = parsed.shapes.find((s) => s.id === "k1");
  assert.equal(k1.text, "K1 & K2 <NO>");
  const w2 = parsed.edges.find((e) => e.id === "w2");
  assert.equal(w2.source_label, "F1");
  assert.deepEqual(w2.points, [{ x: 360, y: 60 }]);
});

test("generated ids are unique; parent defaults to the first layer", () => {
  const r = edit([{ op: "add_vertex", value: "x" }]);
  assert.equal(r.ok, true);
  const id = r.added[0];
  const cell = parseModel(loadDocument(read()).pages[0].modelXml).cells.find((c) => c.id === id);
  assert.equal(cell.parent, "1");
});

test("insert_xml adds raw cells", () => {
  const r = edit([{ op: "insert_xml", xml: '<mxCell id="t1" value="T" vertex="1" parent="1"><mxGeometry width="10" height="10" as="geometry" /></mxCell>' }]);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.added, ["t1"]);
});

test("delete refuses attached edges unless cascade_edges; edge labels go with the edge", () => {
  const before = read();
  const r1 = edit([{ op: "delete", id: "fuse" }]);
  assert.equal(r1.ok, false);
  assert.match(r1.error, /cascade_edges/);
  assert.equal(read(), before);
  const r2 = edit([{ op: "delete", id: "fuse", cascade_edges: true }]);
  assert.equal(r2.ok, true, JSON.stringify(r2));
  assert.deepEqual(r2.removed.sort(), ["fuse", "w1", "w1lbl"]);
  const out = read();
  assert.ok(!out.includes('id="w1lbl"'));
  assert.ok(out.includes('        <mxCell id="note"'));
  assert.ok(!/\n\s*\n/.test(out.slice(out.indexOf("<root>"), out.indexOf("</root>"))), "no blank lines left");
});

test("delete a plain cell removes its lines only", () => {
  const r = edit([{ op: "delete", id: "note" }]);
  assert.equal(r.ok, true);
  const expected = FILE.replace(/        <mxCell id="note"[\s\S]*?<\/mxCell>\n/, "");
  assert.equal(read(), expected);
});

test("atomic: a failing operation writes nothing", () => {
  const r = edit([
    { op: "update", id: "fuse", value: "changed" },
    { op: "add_edge", source: "fuse", target: "ghost" },
  ]);
  assert.equal(r.ok, false);
  assert.equal(r.results[1].status, "failed");
  assert.equal(read(), FILE);
});

test("duplicate id, missing parent and unknown cell fail", () => {
  assert.equal(edit([{ op: "add_vertex", id: "bat" }]).ok, false);
  assert.equal(edit([{ op: "add_vertex", parent: "nope" }]).ok, false);
  assert.equal(edit([{ op: "update", id: "nope", value: "x" }]).ok, false);
  assert.equal(edit([{ op: "frobnicate" }]).ok, false);
  assert.equal(read(), FILE);
});

test("insert_xml that would dangle is refused by validation", () => {
  const r = edit([{ op: "insert_xml", xml: '<mxCell id="e9" edge="1" parent="1" source="bat" target="ghost"><mxGeometry relative="1" as="geometry" /></mxCell>' }]);
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].rule, "dangling_target");
  assert.equal(read(), FILE);
});

test("dry_run writes nothing; no-op edit leaves the file byte-identical", () => {
  const r = edit([{ op: "update", id: "fuse", value: "zzz" }], { dry_run: true });
  assert.equal(r.ok, true);
  assert.equal(r.written, false);
  assert.equal(read(), FILE);
  const r2 = edit([{ op: "update", id: "fuse", value: "F1" }]);
  assert.equal(r2.ok, true);
  assert.equal(r2.unchanged, true);
  assert.equal(read(), FILE);
});

test("base_sha256 mismatch refuses", () => {
  const r = edit([{ op: "update", id: "fuse", value: "x" }], { base_sha256: "0".repeat(64) });
  assert.equal(r.ok, false);
  assert.equal(read(), FILE);
  const r2 = edit([{ op: "update", id: "fuse", value: "x" }], { base_sha256: sha256(FILE) });
  assert.equal(r2.ok, true);
});

test("multi-page needs page; compressed page stays compressed", () => {
  const model = '<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" /><mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry width="10" height="10" as="geometry" /></mxCell></root></mxGraphModel>';
  const multi = `<mxfile><diagram id="p1" name="One">${compressPage(model)}</diagram><diagram id="p2" name="Two">${model}</diagram></mxfile>`;
  writeFileSync(file, multi, "utf-8");
  const r0 = edit([{ op: "update", id: "a", value: "B" }]);
  assert.equal(r0.ok, false);
  assert.match(r0.error, /0: One, 1: Two/);
  const r1 = edit([{ op: "update", id: "a", value: "B" }], { page: "One" });
  assert.equal(r1.ok, true, JSON.stringify(r1));
  assert.equal(r1.page.compressed, true);
  const doc = loadDocument(read());
  assert.equal(doc.pages[0].compressed, true);
  assert.match(doc.pages[0].modelXml, /value="B"/);
  assert.equal(doc.pages[1].modelXml, model, "other page untouched");
  // compact page edited compactly
  const r2 = edit([{ op: "add_vertex", id: "c", value: "C" }], { page: 1 });
  assert.equal(r2.ok, true);
  assert.ok(!loadDocument(read()).pages[1].modelXml.includes("\n"));
});

test("rename_page: only the name attribute changes", () => {
  const r = edit([{ op: "rename_page", name: "Power & <HV>" }]);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.page.name, "Power & <HV>");
  assert.equal(r.page.renamed_from, "Power");
  assert.equal(read(), FILE.replace('name="Power"', 'name="Power &amp; &lt;HV&gt;"'));
  assert.equal(loadDocument(read()).pages[0].name, "Power & <HV>");
});

test("rename_page with cell edits, on a compressed page of a multi-page file", () => {
  const model = '<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" /><mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry width="10" height="10" as="geometry" /></mxCell></root></mxGraphModel>';
  const compressed = compressPage(model);
  const multi = `<mxfile><diagram name="One" id="p1">${compressed}</diagram><diagram id="p2">${model}</diagram></mxfile>`;
  writeFileSync(file, multi, "utf-8");

  // Rename alone leaves the compressed content byte-identical.
  const r0 = edit([{ op: "rename_page", name: "Top Level" }], { page: "One" });
  assert.equal(r0.ok, true, JSON.stringify(r0));
  assert.equal(read(), multi.replace('name="One"', 'name="Top Level"'));

  // A page without a name gets one; cell edits in the same call apply too.
  const r1 = edit([{ op: "update", id: "a", value: "B" }, { op: "rename_page", name: "CAN" }], { page: 1 });
  assert.equal(r1.ok, true, JSON.stringify(r1));
  const doc = loadDocument(read());
  assert.deepEqual(doc.pages.map((p) => p.name), ["Top Level", "CAN"]);
  assert.match(doc.pages[1].modelXml, /value="B"/);
  assert.match(read(), /<diagram name="CAN" id="p2">/);

  // Duplicate and empty names are refused; nothing is written.
  const before = read();
  const dup = edit([{ op: "rename_page", name: "CAN" }], { page: 0 });
  assert.equal(dup.ok, false);
  assert.match(dup.error, /already named "CAN"/);
  const empty = edit([{ op: "rename_page", name: " " }], { page: 0 });
  assert.equal(empty.ok, false);
  assert.equal(read(), before);
});

test("rename_page: refused for a bare mxGraphModel file", () => {
  writeFileSync(file, '<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" /></root></mxGraphModel>', "utf-8");
  const r = edit([{ op: "rename_page", name: "X" }]);
  assert.equal(r.ok, false);
  assert.match(r.error, /without pages/);
});

test("UserObject properties: add and update", () => {
  const r = edit([{ op: "add_vertex", id: "u1", value: "K1", properties: { part: "ECK250B" } }]);
  assert.equal(r.ok, true, JSON.stringify(r));
  const r2 = edit([{ op: "update", id: "u1", properties: { part: "EV200" }, value: "K2" }]);
  assert.equal(r2.ok, true, JSON.stringify(r2));
  const s = readDrawioTool.read({ file_path: file }).shapes.find((x) => x.id === "u1");
  assert.deepEqual(s.properties, { part: "EV200" });
  assert.equal(s.value, "K2");
});

test("free edge ends: detach and set a point", () => {
  const r = edit([{ op: "update", id: "w1", target: null, target_point: [500, 70] }]);
  assert.equal(r.ok, true, JSON.stringify(r));
  const w1 = readDrawioTool.read({ file_path: file }).edges.find((e) => e.id === "w1");
  assert.equal(w1.target, undefined);
  assert.deepEqual(w1.target_point, { x: 500, y: 70 });
  const r2 = edit([{ op: "update", id: "w1", target_point: null }]);
  assert.equal(r2.ok, false, "edge without target end is refused");
});

test("CRLF files keep CRLF", () => {
  writeFileSync(file, FILE.replace(/\n/g, "\r\n"), "utf-8");
  const r = edit([{ op: "add_vertex", id: "n", value: "N" }, { op: "update", id: "fuse", geometry: { y: 50 } }]);
  assert.equal(r.ok, true);
  const out = read();
  assert.ok(!/[^\r]\n/.test(out), "every newline is CRLF");
});

test("write_drawio: wraps a model, validates, refuses overwrite, backs up", () => {
  const target = join(dir, "sub", "new.drawio");
  const model = '<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" /><mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry width="10" height="10" as="geometry" /></mxCell></root></mxGraphModel>';
  const w = writeDrawioTool.write({ file_path: target, content: model, page_name: "CAN" });
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(w.created, true);
  const doc = loadDocument(readFileSync(target, "utf-8"));
  assert.equal(doc.pages[0].name, "CAN");
  assert.equal(readDrawioTool.read({ file_path: target }).shapes[0].value, "A");

  const again = writeDrawioTool.write({ file_path: target, content: model });
  assert.equal(again.ok, false);
  const over = writeDrawioTool.write({ file_path: target, content: model.replace('"A"', '"B"'), overwrite: true });
  assert.equal(over.ok, true);
  assert.ok(existsSync(over.backup_path));

  const bad = writeDrawioTool.write({ file_path: join(dir, "bad.drawio"), content: model.replace('parent="1">', 'parent="9">') });
  assert.equal(bad.ok, false);
  assert.equal(bad.errors[0].rule, "missing_parent");
  assert.equal(existsSync(join(dir, "bad.drawio")), false);

  const rel = writeDrawioTool.write({ file_path: "rel.drawio", content: model });
  assert.equal(rel.ok, false);
});

test("write_drawio: full mxfile content is written as given", () => {
  const target = join(dir, "full.drawio");
  const w = writeDrawioTool.write({ file_path: target, content: FILE });
  assert.equal(w.ok, true);
  assert.equal(readFileSync(target, "utf-8"), FILE);
});

test("read-only file is refused", { skip: process.platform !== "win32" && process.getuid?.() === 0 }, () => {
  chmodSync(file, 0o444);
  try {
    const r = edit([{ op: "update", id: "fuse", value: "x" }]);
    assert.equal(r.ok, false);
    assert.equal(read(), FILE);
  } finally {
    chmodSync(file, 0o644);
  }
});
