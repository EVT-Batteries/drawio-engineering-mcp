// Absolute geometry: boxes, rotation, edge polylines, intersection tests.

import { test } from "node:test";
import assert from "node:assert/strict";

import { parseModel } from "../src/core/drawio-file.js";
import {
  geometryIndex,
  segmentCrossing,
  segmentHitsBox,
  overlapArea,
  boxContains,
  rotateBox,
  inflate,
  segmentsOf,
} from "../src/core/geometry.js";

const model = (cells) =>
  `<mxGraphModel><root><mxCell id="0" /><mxCell id="1" parent="0" />${cells}</root></mxGraphModel>`;

function geo(cells) {
  const parsed = parseModel(model(cells)).cells;
  const g = geometryIndex(parsed);
  return { g, cell: (id) => parsed.find((c) => c.id === id) };
}

test("segmentCrossing: proper crossings only", () => {
  const p = (x, y) => ({ x, y });
  assert.deepEqual(segmentCrossing(p(0, 0), p(10, 10), p(0, 10), p(10, 0)), p(5, 5));
  // Touching at an end, T-junction and collinear overlap are not crossings.
  assert.equal(segmentCrossing(p(0, 0), p(10, 0), p(10, 0), p(10, 10)), null);
  assert.equal(segmentCrossing(p(0, 0), p(10, 0), p(5, 0), p(5, 10)), null);
  assert.equal(segmentCrossing(p(0, 0), p(10, 0), p(5, 0), p(15, 0)), null);
  assert.equal(segmentCrossing(p(0, 0), p(10, 0), p(0, 5), p(10, 5)), null);
});

test("segmentHitsBox: interior only", () => {
  const box = { x: 10, y: 10, width: 20, height: 10 };
  const p = (x, y) => ({ x, y });
  assert.equal(segmentHitsBox(p(0, 15), p(40, 15), box), true);
  assert.equal(segmentHitsBox(p(15, 0), p(15, 12), box), true); // ends inside
  assert.equal(segmentHitsBox(p(0, 10), p(40, 10), box), false); // along the border
  assert.equal(segmentHitsBox(p(0, 0), p(40, 0), box), false);
  assert.equal(segmentHitsBox(p(0, 0), p(10, 10), box), false); // touches a corner
  assert.equal(segmentHitsBox(p(0, 15), p(9, 15), box), false);
});

test("boxes: overlap area, containment, inflate, rotation", () => {
  const a = { x: 0, y: 0, width: 10, height: 10 };
  assert.equal(overlapArea(a, { x: 5, y: 5, width: 10, height: 10 }), 25);
  assert.equal(overlapArea(a, { x: 10, y: 0, width: 10, height: 10 }), 0);
  assert.equal(boxContains(a, { x: 1, y: 1, width: 2, height: 2 }), true);
  assert.equal(boxContains(a, { x: 5, y: 5, width: 10, height: 10 }), false);
  assert.deepEqual(inflate(a, -1), { x: 1, y: 1, width: 8, height: 8 });
  assert.deepEqual(rotateBox({ x: 0, y: 0, width: 40, height: 20 }, -90), { x: 10, y: -10, width: 20, height: 40 });
  assert.deepEqual(rotateBox(a, 180), a);
});

test("geometryIndex: nested containers, ports, rotation, edge labels", () => {
  const { g, cell } = geo(`
    <mxCell id="c" vertex="1" parent="1" style="swimlane;"><mxGeometry x="100" y="50" width="200" height="100" as="geometry" /></mxCell>
    <mxCell id="g" vertex="1" parent="c" style="group;"><mxGeometry x="10" y="20" width="50" height="50" as="geometry" /></mxCell>
    <mxCell id="k" vertex="1" parent="g"><mxGeometry x="5" y="5" width="10" height="10" as="geometry" /></mxCell>
    <mxCell id="port" vertex="1" parent="k"><mxGeometry x="1" y="0.5" width="4" height="4" relative="1" as="geometry"><mxPoint x="-2" y="-2" as="offset" /></mxGeometry></mxCell>
    <mxCell id="r" vertex="1" parent="1" style="rotation=90;"><mxGeometry x="0" y="0" width="40" height="20" as="geometry" /></mxCell>
    <mxCell id="rc" vertex="1" parent="r"><mxGeometry x="0" y="0" width="5" height="5" as="geometry" /></mxCell>
    <mxCell id="e" edge="1" parent="1" source="k" target="r"><mxGeometry relative="1" as="geometry" /></mxCell>
    <mxCell id="lbl" vertex="1" parent="e"><mxGeometry x="-0.5" relative="1" as="geometry" /></mxCell>`);
  assert.deepEqual(g.boundsOf(cell("k")), { x: 115, y: 75, width: 10, height: 10 });
  assert.deepEqual(g.boundsOf(cell("port")), { x: 123, y: 78, width: 4, height: 4 });
  assert.deepEqual(g.boundsOf(cell("r")), { x: 10, y: -10, width: 20, height: 40 });
  assert.deepEqual(g.rawBoundsOf(cell("r")), { x: 0, y: 0, width: 40, height: 20 });
  assert.deepEqual(g.boundsOf(cell("rc")), { x: 0, y: 0, width: 5, height: 5 });
  assert.equal(g.boundsOf(cell("lbl")), null);
  assert.deepEqual([...g.ancestorsOf(cell("k"))], ["g", "c", "1", "0"]);
  assert.deepEqual(g.originOf(cell("k")), { x: 110, y: 70 });
});

test("polylineOf: straight edge in a container with waypoints and a free end", () => {
  const { g, cell } = geo(`
    <mxCell id="c" vertex="1" parent="1"><mxGeometry x="100" y="100" width="300" height="300" as="geometry" /></mxCell>
    <mxCell id="a" vertex="1" parent="c"><mxGeometry x="0" y="0" width="20" height="20" as="geometry" /></mxCell>
    <mxCell id="e" edge="1" parent="c" source="a"><mxGeometry relative="1" as="geometry">
      <Array as="points"><mxPoint x="50" y="10" /></Array>
      <mxPoint x="50" y="80" as="targetPoint" /></mxGeometry></mxCell>`);
  assert.deepEqual(g.polylineOf(cell("e")), {
    points: [
      { x: 110, y: 110 },
      { x: 150, y: 110 },
      { x: 150, y: 180 },
    ],
    approximate: false,
  });
});

test("polylineOf: orthogonal routes are axis-aligned", () => {
  const { g, cell } = geo(`
    <mxCell id="a" vertex="1" parent="1"><mxGeometry x="0" y="0" width="40" height="40" as="geometry" /></mxCell>
    <mxCell id="b" vertex="1" parent="1"><mxGeometry x="200" y="20" width="40" height="40" as="geometry" /></mxCell>
    <mxCell id="d" vertex="1" parent="1"><mxGeometry x="200" y="200" width="40" height="40" as="geometry" /></mxCell>
    <mxCell id="ab" edge="1" parent="1" source="a" target="b" style="edgeStyle=orthogonalEdgeStyle;"><mxGeometry relative="1" as="geometry" /></mxCell>
    <mxCell id="ad" edge="1" parent="1" source="a" target="d" style="edgeStyle=orthogonalEdgeStyle;"><mxGeometry relative="1" as="geometry" /></mxCell>
    <mxCell id="adx" edge="1" parent="1" source="a" target="d" style="edgeStyle=orthogonalEdgeStyle;exitX=0.5;exitY=1;exitDx=0;exitDy=0;"><mxGeometry relative="1" as="geometry" /></mxCell>
    <mxCell id="bad" edge="1" parent="1" source="ab" target="d"><mxGeometry relative="1" as="geometry" /></mxCell>`);
  // Shared vertical span 20..40: one horizontal line through y = 30.
  assert.deepEqual(g.polylineOf(cell("ab")).points, [
    { x: 20, y: 30 },
    { x: 220, y: 30 },
  ]);
  const straight = (pts) => segmentsOf(pts).every(([p, q]) => p.x === q.x || p.y === q.y);
  const ad = g.polylineOf(cell("ad"));
  assert.equal(ad.approximate, true);
  assert.ok(straight(ad.points));
  assert.deepEqual(ad.points[0], { x: 20, y: 20 });
  assert.deepEqual(ad.points.at(-1), { x: 220, y: 220 });
  // Leaving the bottom side: vertical first.
  const adx = g.polylineOf(cell("adx"));
  assert.ok(straight(adx.points));
  assert.equal(adx.points[0].x, adx.points[1].x);
  // An end on an edge cannot be placed.
  assert.equal(g.polylineOf(cell("bad")), null);
});
