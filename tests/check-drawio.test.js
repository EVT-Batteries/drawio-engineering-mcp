// check_drawio: structure errors and opt-in drawing rules.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { compressPage } from "../src/core/drawio-file.js";
import { checkDrawioTool } from "../src/tools/check-drawio.js";

const model = (cells) =>
  `<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />${cells}</root></mxGraphModel>`;

const vertex = (id, x, y, { w = 40, h = 20, style = "", parent = "1", value = id.toUpperCase() } = {}) =>
  `<mxCell id="${id}" value="${value}" style="${style}" vertex="1" parent="${parent}">` +
  `<mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry" /></mxCell>`;

const ORTHO = "edgeStyle=orthogonalEdgeStyle;jumpStyle=arc;";

const edge = (id, source, target, { style = ORTHO, value = "", points = [] } = {}) => {
  const pts = points.length
    ? `<Array as="points">${points.map(([x, y]) => `<mxPoint x="${x}" y="${y}" />`).join("")}</Array>`
    : "";
  return (
    `<mxCell id="${id}" value="${value}" style="${style}" edge="1" parent="1" source="${source}" target="${target}">` +
    `<mxGeometry relative="1" as="geometry">${pts}</mxGeometry></mxCell>`
  );
};

const file = (...pages) =>
  `<mxfile>${pages.map(([name, xml]) => `<diagram id="${name}" name="${name}">${xml}</diagram>`).join("")}</mxfile>`;

const ALL = {
  single_page: true,
  orthogonal_edges: true,
  line_jumps: true,
  report_crossings: true,
  geometry: true,
};

// a -- b on one row, c below; e1 a->b is orthogonal with a line jump.
const CLEAN = model(vertex("a", 0, 0) + vertex("b", 200, 0) + vertex("c", 100, 100) + edge("e1", "a", "b"));

const check = (content, opts = {}) => checkDrawioTool.read({ content, ...opts });
const rules = (r) => [...r.errors, ...r.warnings].map((i) => `${i.rule}:${i.id}`).sort();

test("clean diagram with every rule on", () => {
  const r = check(CLEAN, {
    ...ALL,
    colour_rules: [{ match: { id: "^e" }, stroke_color: ["default"], stroke_width: [1, 1] }],
  });
  assert.equal(r.clean, true, JSON.stringify(r, null, 2));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.summary.pages_checked, 1);
  assert.deepEqual(r.summary.colour_rules, [{ name: "rule 0", matched: 1, failed: 0 }]);
  assert.match(r.sha256, /^[0-9a-f]{64}$/);
  assert.equal(r.file_path, undefined);
});

test("single_page: warns on a multi-page file only", () => {
  const two = file(["A", CLEAN], ["B", CLEAN]);
  const r = check(two, { single_page: true });
  assert.deepEqual(rules(r), ["single_page:null"]);
  assert.match(r.warnings[0].message, /2 pages \(A, B\)/);
  assert.equal(r.clean, false);
  assert.equal(check(file(["A", CLEAN]), { single_page: true }).clean, true);
  assert.equal(check(two).clean, true); // rule off
});

test("orthogonal_edges", () => {
  const bad = model(vertex("a", 0, 0) + vertex("b", 200, 0) + edge("e1", "a", "b", { style: "jumpStyle=arc;" }));
  const r = check(bad, { orthogonal_edges: true });
  assert.deepEqual(rules(r), ["orthogonal_edges:e1"]);
  assert.match(r.warnings[0].message, /no edgeStyle/);
  assert.equal(check(CLEAN, { orthogonal_edges: true }).clean, true);
});

test("line_jumps: missing or none", () => {
  const bad = model(
    vertex("a", 0, 0) +
      vertex("b", 200, 0) +
      edge("e1", "a", "b", { style: "edgeStyle=orthogonalEdgeStyle;" }) +
      edge("e2", "a", "b", { style: "edgeStyle=orthogonalEdgeStyle;jumpStyle=none;" })
  );
  assert.deepEqual(rules(check(bad, { line_jumps: true })), ["line_jumps:e1", "line_jumps:e2"]);
  assert.equal(check(CLEAN, { line_jumps: true }).clean, true);
});

test("report_crossings: crossing edges without line jumps, each pair once", () => {
  const plain = "edgeStyle=none;";
  const cells = (jump) =>
    model(
      vertex("l", 0, 100) +
        vertex("r", 300, 100) +
        vertex("t", 150, 0) +
        vertex("bt", 150, 300) +
        edge("h", "l", "r", { style: plain }) +
        edge("v", "t", "bt", { style: jump ? "edgeStyle=none;jumpStyle=arc;" : plain })
    );
  const r = check(cells(false), { report_crossings: true });
  assert.deepEqual(rules(r), ["edge_crossing:h"]);
  assert.match(r.warnings[0].message, /"v"/);
  assert.equal(r.summary.crossings, 1);
  assert.equal(check(cells(true), { report_crossings: true }).clean, true);
  // Edges meeting at a shared shape do not cross.
  const fan = model(
    vertex("a", 0, 0) + vertex("b", 200, 0) + vertex("c", 200, 200) + edge("x", "a", "b", { style: plain }) +
      edge("y", "a", "c", { style: plain })
  );
  assert.equal(check(fan, { report_crossings: true }).clean, true);
});

test("colour_rules: label, endpoint_label, style, width, applies_to, flags", () => {
  const xml = model(
    vertex("h1", 0, 0, { value: "CAN H" }) +
      vertex("h2", 200, 0, { value: "CAN_H" }) +
      vertex("p", 0, 100, { value: "PWR", style: "strokeColor=#FF0000;" }) +
      vertex("q", 200, 100, { value: "LOAD" }) +
      edge("can", "h1", "h2", { style: "strokeColor=#ffcc00;strokeWidth=2;" }) +
      edge("can_bad", "h1", "h2", { style: "strokeColor=#0000FF;" }) +
      edge("pwr", "p", "q", { value: "48 V", style: "strokeWidth=4;dashed=1;" })
  );
  const r = check(xml, {
    colour_rules: [
      { name: "CAN high", match: { endpoint_label: "CAN.?H" }, stroke_color: ["#FFCC00"] },
      { name: "power", match: { label: "/\\d+ v/i" }, stroke_color: ["#FF0000", "default"], stroke_width: [1, 3] },
      { name: "dashed thin", match: { style: { dashed: "^1$" } }, stroke_width: [null, 2] },
      { name: "red shapes", applies_to: "vertices", match: { label: "PWR" }, stroke_color: ["#00FF00"] },
      { name: "unused", match: { id: "^nothing$" }, stroke_color: ["#000000"] },
    ],
  });
  const msgs = r.warnings.map((w) => `${w.id}: ${w.message}`);
  assert.deepEqual(msgs, [
    'can_bad: Colour rule "CAN high": strokeColor #0000FF is not one of #FFCC00',
    'pwr: Colour rule "power": strokeWidth 4 is outside 1..3',
    'pwr: Colour rule "dashed thin": strokeWidth 4 is outside -..2',
    'p: Colour rule "red shapes": strokeColor #FF0000 is not one of #00FF00',
  ]);
  assert.equal(r.warnings[1].label, "48 V");
  assert.deepEqual(
    r.summary.colour_rules.map((c) => [c.name, c.matched, c.failed]),
    [
      ["CAN high", 2, 1],
      ["power", 1, 1],
      ["dashed thin", 1, 1],
      ["red shapes", 1, 1],
      ["unused", 0, 0],
    ]
  );
  // A missing strokeColor is "default".
  const d = check(xml, { colour_rules: [{ match: { id: "^pwr$" }, stroke_color: ["#000000"] }] });
  assert.match(d.warnings[0].message, /strokeColor default is not one of #000000/);
});

test("colour_rules: invalid rules are argument errors", () => {
  assert.throws(() => check(CLEAN, { colour_rules: [{ match: { label: "(" }, stroke_color: ["#000"] }] }), /invalid regular expression/);
  assert.throws(() => check(CLEAN, { colour_rules: [{ match: {}, stroke_color: ["#000"] }] }), /at least one matcher/);
  assert.throws(() => check(CLEAN, { colour_rules: [{ match: { label: "x" } }] }), /stroke_color and\/or stroke_width/);
  assert.throws(() => check(CLEAN, { colour_rules: [{ match: { colour: "x" }, stroke_color: [] }] }), /not a matcher/);
});

test("geometry: overlapping sibling vertices", () => {
  const bad = model(vertex("a", 0, 0) + vertex("b", 30, 10) + vertex("d1", 300, 0) + vertex("d2", 300, 0));
  const r = check(bad, { geometry: true });
  assert.deepEqual(rules(r), ["vertex_overlap:a", "vertex_overlap:d1"]);
  assert.match(r.warnings.find((w) => w.id === "d1").message, /exactly on top/);

  // Container and its children, a frame drawn behind shapes, groups, edge
  // labels and vertices that only touch are not overlaps.
  const ok = model(
    vertex("box", 0, 0, { w: 200, h: 100, style: "swimlane;" }) +
      vertex("in1", 10, 30, { parent: "box" }) +
      vertex("frame", 300, 0, { w: 200, h: 100, style: "fillColor=none;" }) +
      vertex("onframe", 320, 30) +
      vertex("grp", 0, 200, { w: 100, h: 100, style: "group;" }) +
      vertex("gin", 0, 0, { parent: "grp" }) +
      vertex("t1", 600, 0) +
      vertex("t2", 640, 0) +
      edge("e", "t1", "t2") +
      `<mxCell id="lbl" value="L" vertex="1" parent="e"><mxGeometry x="-0.5" relative="1" as="geometry" /></mxCell>`
  );
  assert.equal(check(ok, { geometry: true }).clean, true, JSON.stringify(check(ok, { geometry: true }).warnings));
});

test("geometry: edge through a vertex it does not connect", () => {
  const plain = "edgeStyle=none;";
  const bad = model(vertex("a", 0, 0) + vertex("mid", 100, 0) + vertex("b", 200, 0) + edge("e", "a", "b", { style: plain }));
  const r = check(bad, { geometry: true });
  assert.deepEqual(rules(r), ["edge_through_vertex:e"]);
  assert.match(r.warnings[0].message, /"mid"/);

  // Routed around with waypoints; inside a frame around both ends; along a border.
  const ok = model(
    vertex("a", 0, 0) +
      vertex("mid", 100, 0) +
      vertex("b", 200, 0) +
      edge("e", "a", "b", { style: plain, points: [[20, 60], [220, 60]] }) +
      vertex("frame", 400, 0, { w: 300, h: 100, style: "fillColor=none;" }) +
      vertex("c", 420, 40) +
      vertex("d", 620, 40) +
      edge("f", "c", "d", { style: plain }) +
      vertex("under", 820, 20, { w: 60, h: 20 }) +
      vertex("g1", 800, 0, { w: 10, h: 10 }) +
      vertex("g2", 900, 0, { w: 10, h: 10 }) +
      `<mxCell id="along" style="edgeStyle=none;" edge="1" parent="1"><mxGeometry relative="1" as="geometry">` +
      `<mxPoint x="800" y="20" as="sourcePoint" /><mxPoint x="900" y="20" as="targetPoint" /></mxGeometry></mxCell>`
  );
  assert.equal(check(ok, { geometry: true }).clean, true, JSON.stringify(check(ok, { geometry: true }).warnings));
});

test("structure errors carry the page name; warnings too", () => {
  const broken = model(
    vertex("a", 0, 0) + vertex("a", 100, 0) + edge("e", "a", "ghost") + edge("nj", "a", "a", { style: "" })
  );
  const r = check(file(["Good", CLEAN], ["Broken", broken]), { line_jumps: true });
  assert.deepEqual(
    r.errors.map((e) => [e.page, e.rule, e.id]),
    [
      ["Broken", "duplicate_id", "a"],
      ["Broken", "dangling_target", "e"],
    ]
  );
  assert.equal(r.errors[0].label, "A");
  assert.deepEqual(
    r.warnings.map((w) => [w.page, w.rule, w.id]),
    [["Broken", "line_jumps", "nj"]]
  );
  assert.equal(r.summary.errors, 2);
  assert.equal(r.summary.pages_checked, 2);
  assert.equal(r.clean, false);
});

test("parse_error instead of an exception", () => {
  const r = check("<mxGraphModel><root><mxCell id=\"0\"></root></mxGraphModel>");
  assert.equal(r.clean, false);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].rule, "parse_error");
  assert.equal(r.sha256, null);
  assert.equal(r.summary.pages_checked, 0);
  assert.equal(check("not a diagram").errors[0].rule, "parse_error");
});

test("page selection and compressed pages", () => {
  const broken = model(vertex("a", 0, 0) + `<mxCell id="o" vertex="1" parent="nope" />`);
  const xml = `<mxfile><diagram id="p1" name="A">${CLEAN}</diagram><diagram id="p2" name="B">${compressPage(broken)}</diagram></mxfile>`;
  const all = check(xml);
  assert.deepEqual(all.errors.map((e) => `${e.page}:${e.rule}:${e.id}`), ["B:missing_parent:o"]);
  assert.equal(check(xml, { page: "A" }).clean, true);
  assert.equal(check(xml, { page: 1 }).errors.length, 1);
  assert.equal(check(xml, { page: "A" }).summary.pages_checked, 1);
  assert.throws(() => check(xml, { page: "C" }), /0: A, 1: B/);
});

test("file_path input; exactly one of file_path and content", () => {
  const dir = mkdtempSync(join(tmpdir(), "check-drawio-"));
  try {
    const f = join(dir, "d.drawio");
    writeFileSync(f, file(["A", CLEAN]), "utf-8");
    const r = checkDrawioTool.read({ file_path: f, ...ALL });
    assert.equal(r.file_path, f);
    assert.equal(r.clean, true);
    assert.throws(() => checkDrawioTool.read({ file_path: f, content: CLEAN }), /exactly one/);
    assert.throws(() => checkDrawioTool.read({}), /exactly one/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
