// Core .drawio handling: pages, compression, cells, validation, splicing.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  loadDocument,
  selectPages,
  parseModel,
  validateCells,
  labelText,
  compressPage,
  decompressPage,
  replacePageModel,
  serializeElement,
  encodeAttr,
  detectIndentUnit,
  formatStyle,
  parseStyle,
} from "../src/core/drawio-file.js";
import { readDrawioTool } from "../src/tools/read-drawio.js";

const MODEL_A = `<mxGraphModel dx="10" dy="20">
      <root>
        <mxCell id="r0" />
        <mxCell id="r1" parent="r0" />
        <mxCell id="a" value="A &amp;amp; B" style="rounded=1;html=1;" vertex="1" parent="r1">
          <mxGeometry x="10" y="20" width="80" height="40" as="geometry" />
        </mxCell>
        <UserObject label="&lt;b&gt;K1&lt;/b&gt;&lt;br&gt;250&amp;nbsp;A" part="ECK250B" id="k1">
          <mxCell style="html=1;" vertex="1" parent="r1">
            <mxGeometry x="200" y="20" width="80" height="40" as="geometry" />
          </mxCell>
        </UserObject>
        <mxCell id="e1" value="" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="r1" source="a" target="k1">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>`;

const MODEL_B = `<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" /><mxCell id="x" value="X" vertex="1" parent="1"><mxGeometry width="10" height="10" as="geometry" /></mxCell></root></mxGraphModel>`;

const MULTI = `<mxfile host="test">
  <diagram id="p1" name="Power">
    ${MODEL_A}
  </diagram>
  <diagram id="p2" name="CAN">${compressPage(MODEL_B)}</diagram>
</mxfile>
`;

test("multi-page file: pages, names, compressed page decoded", () => {
  const doc = loadDocument(MULTI);
  assert.equal(doc.format, "mxfile");
  assert.equal(doc.pages.length, 2);
  assert.deepEqual(doc.pages.map((p) => p.name), ["Power", "CAN"]);
  assert.equal(doc.pages[0].compressed, false);
  assert.equal(doc.pages[1].compressed, true);
  assert.equal(doc.pages[1].modelXml, MODEL_B);
  assert.equal(MULTI.slice(doc.pages[0].modelStart, doc.pages[0].modelStart + doc.pages[0].modelXml.length), MODEL_A);
});

test("selectPages by name and index; unknown page lists the pages", () => {
  const doc = loadDocument(MULTI);
  assert.equal(selectPages(doc, "CAN")[0].index, 1);
  assert.equal(selectPages(doc, 0)[0].name, "Power");
  assert.equal(selectPages(doc, "1")[0].name, "CAN");
  assert.equal(selectPages(doc).length, 2);
  assert.throws(() => selectPages(doc, "Grounding"), /0: Power, 1: CAN/);
});

test("bare mxGraphModel file is one page", () => {
  const doc = loadDocument(MODEL_B);
  assert.equal(doc.format, "mxGraphModel");
  assert.equal(doc.pages.length, 1);
  assert.equal(doc.pages[0].compressed, false);
});

test("compress / decompress round trip", () => {
  const xml = '<mxGraphModel><root><mxCell id="0" value="ü &amp; Ω" /></root></mxGraphModel>';
  assert.equal(decompressPage(compressPage(xml)), xml);
});

test("cells: spans, arbitrary root ids, UserObject, geometry", () => {
  const { cells } = parseModel(MODEL_A);
  assert.deepEqual(cells.map((c) => c.id), ["r0", "r1", "a", "k1", "e1"]);
  for (const c of cells) {
    const src = MODEL_A.slice(c.start, c.end);
    assert.ok(src.startsWith(`<${c.tag}`) && src.endsWith(">"), c.id);
  }
  const a = cells.find((c) => c.id === "a");
  assert.equal(a.value, "A &amp; B");
  assert.equal(a.indent, "        ");
  assert.deepEqual(a.geometry, { x: 10, y: 20, width: 80, height: 40, relative: false });
  const k1 = cells.find((c) => c.id === "k1");
  assert.equal(k1.wrapper, true);
  assert.equal(k1.parent, "r1");
  assert.deepEqual(k1.properties, { part: "ECK250B" });
  assert.equal(labelText(k1.value), "K1\n250 A");
  assert.equal(detectIndentUnit(cells, MODEL_A), "  ");
});

test("validateCells: clean model has no errors", () => {
  assert.deepEqual(validateCells(parseModel(MODEL_A).cells, MODEL_A), []);
});

test("validateCells: duplicate id, missing parent, dangling and missing edge ends", () => {
  const xml = `<mxGraphModel><root>
    <mxCell id="0" /><mxCell id="1" parent="0" />
    <mxCell id="v" vertex="1" parent="1" />
    <mxCell id="v" vertex="1" parent="1" />
    <mxCell id="orphan" vertex="1" parent="nope" />
    <mxCell id="e" edge="1" parent="1" source="v" target="ghost"><mxGeometry relative="1" as="geometry" /></mxCell>
    <mxCell id="f" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="1" y="2" as="sourcePoint" /></mxGeometry></mxCell>
  </root></mxGraphModel>`;
  const rules = validateCells(parseModel(xml).cells, xml).map((e) => `${e.rule}:${e.id}`);
  assert.deepEqual(rules.sort(), [
    "dangling_target:e",
    "duplicate_id:v",
    "missing_parent:orphan",
    "missing_target:f",
  ]);
});

test("validateCells: unescaped ampersand and no layer", () => {
  const xml = `<mxGraphModel><root><mxCell id="0" /><mxCell id="v" value="A & B" vertex="1" parent="0" /></root></mxGraphModel>`;
  const rules = validateCells(parseModel(xml).cells, xml).map((e) => e.rule).sort();
  assert.ok(rules.includes("unescaped_attribute"));
});

test("labelText: html to plain text", () => {
  assert.equal(labelText("<div>F1&nbsp;<b>400 A</b></div><div>gG</div>"), "F1 400 A\ngG");
  assert.equal(labelText("plain"), "plain");
  assert.equal(labelText("a&lt;b"), "a<b");
  assert.equal(labelText("120&#937;"), "120Ω");
});

test("replacePageModel: identity is byte-identical, compressed page stays compressed", () => {
  const doc = loadDocument(MULTI);
  assert.equal(replacePageModel(doc, doc.pages[0], doc.pages[0].modelXml), MULTI);
  const out = replacePageModel(doc, doc.pages[1], MODEL_B.replace('value="X"', 'value="Y"'));
  const again = loadDocument(out);
  assert.equal(again.pages[1].compressed, true);
  assert.match(again.pages[1].modelXml, /value="Y"/);
  assert.equal(again.pages[0].modelXml, MODEL_A);
  const plain = loadDocument(replacePageModel(doc, doc.pages[1], MODEL_B, { decompress: true }));
  assert.equal(plain.pages[1].compressed, false);
});

test("serializeElement and encodeAttr follow draw.io's form", () => {
  const el = {
    name: "mxCell",
    attrs: [
      { name: "id", value: "n1" },
      { name: "value", value: 'a & <b> "c"\nd' },
    ],
    children: [{ name: "mxGeometry", attrs: [{ name: "as", value: "geometry" }], children: [] }],
  };
  assert.equal(
    serializeElement(el, "  "),
    '  <mxCell id="n1" value="a &amp; &lt;b&gt; &quot;c&quot;&#xa;d">\n    <mxGeometry as="geometry" />\n  </mxCell>'
  );
  assert.equal(encodeAttr("x"), "x");
});

test("parseStyle / formatStyle round trip; null drops a key", () => {
  const m = parseStyle("rounded=1;html=1;ellipse;");
  assert.deepEqual(m, { rounded: "1", html: "1", ellipse: true });
  assert.equal(formatStyle({ ...m, html: null }), "rounded=1;ellipse;");
});

test("read_drawio: multi-page, single page selection, context", () => {
  const dir = mkdtempSync(join(tmpdir(), "drawio-file-"));
  try {
    const file = join(dir, "multi.drawio");
    writeFileSync(file, MULTI, "utf-8");
    const all = readDrawioTool.read({ file_path: file });
    assert.deepEqual(all.page_names, ["Power", "CAN"]);
    assert.equal(all.pages.length, 2);
    assert.equal(all.pages[1].compressed, true);
    assert.equal(all.pages[1].shapes[0].value, "X");

    const power = readDrawioTool.read({ file_path: file, page: "Power" });
    assert.equal(power.page.name, "Power");
    assert.equal(power.summary.shapes, 2);
    const e1 = power.edges[0];
    assert.equal(e1.source_label, "A & B");
    assert.equal(e1.target_label, "K1\n250 A");
    assert.equal(e1.layer, "r1");
    const k1 = power.shapes.find((s) => s.id === "k1");
    assert.equal(k1.text, "K1\n250 A");
    assert.deepEqual(k1.properties, { part: "ECK250B" });
    assert.match(all.sha256, /^[0-9a-f]{64}$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
