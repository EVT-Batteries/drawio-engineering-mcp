// Absolute geometry of draw.io cells: vertex bounds, edge polylines, and the
// intersection tests used by the diagram checks.
//
// Coordinates in a .drawio file are relative to the cell's parent: a child of a
// container or group is placed from the container's top-left corner, a layer
// adds no offset, and a vertex with relative geometry (a port) is placed at a
// fraction of its parent's size plus an offset. Edge waypoints and free end
// points are in the coordinate system of the edge's parent.
//
// Edge routes are approximate: draw.io computes the real route when it renders.
// Orthogonal edges are approximated with axis-aligned segments (see
// `edgePolyline`); other edges are the straight polyline through their ends
// and waypoints.

import { cellIndex } from "./drawio-file.js";

const EPS = 1e-9;

// ---------------------------------------------------------------------------
// Boxes, points and segments
// ---------------------------------------------------------------------------

/** Centre of a box {x, y, width, height}. */
export function centre(box) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Box grown by `d` on every side (shrunk for negative `d`). */
export function inflate(box, d) {
  return { x: box.x - d, y: box.y - d, width: box.width + 2 * d, height: box.height + 2 * d };
}

/** Area of the intersection of two boxes (0 when they only touch or are apart). */
export function overlapArea(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** True when `inner` lies inside `outer` (edges may touch). */
export function boxContains(outer, inner) {
  return (
    inner.x >= outer.x - EPS &&
    inner.y >= outer.y - EPS &&
    inner.x + inner.width <= outer.x + outer.width + EPS &&
    inner.y + inner.height <= outer.y + outer.height + EPS
  );
}

/** True when point `p` lies inside `box` or on its border. */
export function pointInBox(p, box) {
  return (
    p.x >= box.x - EPS && p.x <= box.x + box.width + EPS && p.y >= box.y - EPS && p.y <= box.y + box.height + EPS
  );
}

/** Bounding box of a list of points. */
export function pointsBounds(points) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function cross(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/**
 * Point where segments a-b and c-d cross, or null. Only a proper crossing
 * counts: segments that touch at an end, end on the other segment, or run
 * along each other (collinear) do not cross.
 */
export function segmentCrossing(a, b, c, d) {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  const len1 = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
  const len2 = Math.abs(d.x - c.x) + Math.abs(d.y - c.y);
  const scale = Math.max(1, len1) * Math.max(1, len2);
  const tol = 1e-9 * scale;
  if (!(((d1 > tol && d2 < -tol) || (d1 < -tol && d2 > tol)) && ((d3 > tol && d4 < -tol) || (d3 < -tol && d4 > tol)))) {
    return null;
  }
  const t = d1 / (d1 - d2);
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

/**
 * True when segment a-b passes through the interior of `box` (Liang-Barsky
 * clipping; a segment along the border or touching a corner does not count).
 */
export function segmentHitsBox(a, b, box) {
  if (!(box.width > 0 && box.height > 0)) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p, q) => {
    if (Math.abs(p) < EPS) return q > EPS; // parallel: inside the open slab?
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (
    clip(-dx, a.x - box.x) &&
    clip(dx, box.x + box.width - a.x) &&
    clip(-dy, a.y - box.y) &&
    clip(dy, box.y + box.height - a.y)
  ) {
    const len = Math.hypot(dx, dy);
    return (t1 - t0) * len > EPS;
  }
  return false;
}

/** Point `p` turned by `deg` degrees (clockwise on screen) about `c`. */
export function rotatePoint(p, c, deg) {
  if (!deg) return p;
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

/** Axis-aligned box around `box` turned by `deg` degrees about its centre. */
export function rotateBox(box, deg) {
  if (!deg || deg % 180 === 0) return box;
  const c = centre(box);
  const corners = [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x, y: box.y + box.height },
    { x: box.x + box.width, y: box.y + box.height },
  ].map((p) => rotatePoint(p, c, deg));
  const b = pointsBounds(corners);
  // Snap the float noise of quarter turns.
  for (const k of ["x", "y", "width", "height"]) b[k] = Math.round(b[k] * 1e6) / 1e6;
  return b;
}

/** A cell's style rotation in degrees (0 when absent). */
export function rotationOf(cell) {
  const r = Number(cell?.styleMap?.rotation);
  return Number.isFinite(r) ? r : 0;
}

/** Consecutive point pairs of a polyline. */
export function segmentsOf(points) {
  const out = [];
  for (let i = 1; i < points.length; i++) out.push([points[i - 1], points[i]]);
  return out;
}

// ---------------------------------------------------------------------------
// Cell geometry
// ---------------------------------------------------------------------------

const ORTHOGONAL_STYLES = new Set(["orthogonalEdgeStyle", "elbowEdgeStyle"]);

/**
 * Geometry lookups for one page's cells (results are cached).
 *
 * Returns {index, boundsOf(cell), rawBoundsOf(cell), originOf(cell),
 * polylineOf(edge), ancestorsOf(cell)}:
 * - boundsOf: absolute box {x, y, width, height} of a vertex as drawn (turned
 *   by its style `rotation`), or null (edge label, unknown parent, missing
 *   geometry).
 * - rawBoundsOf: the same before rotation (what children are placed from).
 * - originOf: absolute origin of the coordinate system the cell's own
 *   geometry is written in (its parent's top-left corner; {0, 0} in a layer),
 *   or null.
 * - polylineOf: {points, approximate} for an edge, or null when an end cannot
 *   be placed (attached to an edge or an unresolvable cell, or missing).
 * - ancestorsOf: Set of the ids of a cell's parents up to the root.
 */
export function geometryIndex(cells, index = cellIndex(cells)) {
  const bounds = new Map();
  const visual = new Map();
  const polylines = new Map();
  const ancestors = new Map();

  const isLayerOrRoot = (id) => id === undefined || id === index.rootId || index.layerIds.has(id);

  function ancestorsOf(cell) {
    if (ancestors.has(cell.id)) return ancestors.get(cell.id);
    const out = new Set();
    let c = cell;
    while (c && c.parent !== undefined && !out.has(c.parent) && c.parent !== cell.id) {
      out.add(c.parent);
      c = index.byId.get(c.parent);
    }
    ancestors.set(cell.id, out);
    return out;
  }

  function originOf(cell, seen = new Set()) {
    if (isLayerOrRoot(cell.parent)) return { x: 0, y: 0 };
    const parent = index.byId.get(cell.parent);
    if (!parent || !parent.vertex) return null;
    const b = rawBoundsOf(parent, seen);
    return b ? { x: b.x, y: b.y } : null;
  }

  // Visual box: the unrotated box turned by the style's `rotation` about its
  // centre (children are placed from the unrotated box).
  function boundsOf(cell) {
    if (!cell || !cell.vertex) return null;
    if (visual.has(cell.id)) return visual.get(cell.id);
    const raw = rawBoundsOf(cell);
    const result = raw ? rotateBox(raw, rotationOf(cell)) : null;
    visual.set(cell.id, result);
    return result;
  }

  function rawBoundsOf(cell, seen = new Set()) {
    if (!cell || !cell.vertex || !cell.geometry) return null;
    if (bounds.has(cell.id)) return bounds.get(cell.id);
    if (seen.has(cell.id)) return null; // parent cycle
    seen.add(cell.id);
    const g = cell.geometry;
    const width = Number.isFinite(g.width) ? g.width : 0;
    const height = Number.isFinite(g.height) ? g.height : 0;
    let result = null;
    if (g.relative) {
      // Port-like child: fraction of the parent vertex's size plus offset.
      const parent = index.byId.get(cell.parent);
      const pb = parent && parent.vertex ? rawBoundsOf(parent, seen) : null;
      if (pb) {
        const off = g.offset ?? { x: 0, y: 0 };
        result = { x: pb.x + g.x * pb.width + off.x, y: pb.y + g.y * pb.height + off.y, width, height };
      }
    } else {
      const o = originOf(cell, seen);
      if (o) result = { x: o.x + g.x, y: o.y + g.y, width, height };
    }
    if (result && ![result.x, result.y, result.width, result.height].every(Number.isFinite)) result = null;
    bounds.set(cell.id, result);
    return result;
  }

  function polylineOf(edge) {
    if (polylines.has(edge.id)) return polylines.get(edge.id);
    const result = computePolyline(edge);
    polylines.set(edge.id, result);
    return result;
  }

  function terminal(edge, end, origin) {
    const ref = edge[end];
    if (ref !== undefined) {
      const cell = index.byId.get(ref);
      const box = boundsOf(cell);
      if (!box) return null;
      const s = edge.styleMap;
      const fx = Number(s[end === "source" ? "exitX" : "entryX"]);
      const fy = Number(s[end === "source" ? "exitY" : "entryY"]);
      if (Number.isFinite(fx) && Number.isFinite(fy)) {
        // The connection point turns with the shape.
        const raw = rawBoundsOf(cell);
        const dx = Number(s[end === "source" ? "exitDx" : "entryDx"]) || 0;
        const dy = Number(s[end === "source" ? "exitDy" : "entryDy"]) || 0;
        const deg = rotationOf(cell);
        const p = rotatePoint({ x: raw.x + fx * raw.width + dx, y: raw.y + fy * raw.height + dy }, centre(raw), deg);
        // Leaving a left / right side runs horizontally, top / bottom vertically.
        let side = fx <= 0 || fx >= 1 ? "h" : fy <= 0 || fy >= 1 ? "v" : null;
        if (side && Math.round(deg / 90) % 2 !== 0) side = side === "h" ? "v" : "h";
        return { box, point: p, fixed: true, side };
      }
      return { box, point: centre(box), fixed: false, side: null };
    }
    const p = edge[`${end}Point`];
    if (!p) return null;
    const point = { x: origin.x + p.x, y: origin.y + p.y };
    return { box: null, point, fixed: true, side: null };
  }

  function computePolyline(edge) {
    const origin = originOf(edge);
    if (!origin) return null;
    const src = terminal(edge, "source", origin);
    const tgt = terminal(edge, "target", origin);
    if (!src || !tgt) return null;
    const waypoints = (edge.points ?? []).map((p) => ({ x: origin.x + p.x, y: origin.y + p.y }));
    if (!ORTHOGONAL_STYLES.has(edge.styleMap.edgeStyle)) {
      return { points: [src.point, ...waypoints, tgt.point], approximate: false };
    }
    return orthogonalRoute(src, tgt, waypoints, edge.styleMap.elbow === "vertical" ? "v" : "h");
  }

  return {
    index,
    boundsOf,
    rawBoundsOf: (c) => rawBoundsOf(c),
    originOf: (c) => originOf(c),
    polylineOf,
    ancestorsOf,
  };
}

/**
 * Axis-aligned approximation of an orthogonal edge's route.
 *
 * A floating end (attached to a shape without a fixed connection point) is
 * moved to the shape's side facing its neighbour when the neighbour lies
 * within the shape's horizontal or vertical span, as draw.io does. Two
 * floating ends without waypoints whose shapes share a horizontal (vertical)
 * span are joined by one straight line through the middle of that span.
 * Remaining diagonal steps become an elbow (L between points, Z between the
 * two ends), horizontal first unless the end leaves a top / bottom side or
 * the style says `elbow=vertical`.
 */
function orthogonalRoute(src, tgt, waypoints, prefer) {
  let approximate = false;
  let start = src.point;
  let end = tgt.point;
  if (waypoints.length === 0 && !src.fixed && !tgt.fixed && src.box && tgt.box) {
    const a = src.box;
    const b = tgt.box;
    const y0 = Math.max(a.y, b.y);
    const y1 = Math.min(a.y + a.height, b.y + b.height);
    const x0 = Math.max(a.x, b.x);
    const x1 = Math.min(a.x + a.width, b.x + b.width);
    if (y1 >= y0) {
      const y = (y0 + y1) / 2;
      start = { x: start.x, y };
      end = { x: end.x, y };
      approximate = true;
    } else if (x1 >= x0) {
      const x = (x0 + x1) / 2;
      start = { x, y: start.y };
      end = { x, y: end.y };
      approximate = true;
    }
  } else {
    if (!src.fixed && src.box) {
      const next = waypoints[0] ?? tgt.point;
      const moved = faceTowards(src.box, start, next);
      approximate ||= moved !== start;
      start = moved;
    }
    if (!tgt.fixed && tgt.box) {
      const prev = waypoints[waypoints.length - 1] ?? start;
      const moved = faceTowards(tgt.box, end, prev);
      approximate ||= moved !== end;
      end = moved;
    }
  }

  const route = [start, ...waypoints, end];
  const out = [route[0]];
  let dir = src.side ?? prefer;
  for (let i = 1; i < route.length; i++) {
    const a = out[out.length - 1];
    const b = route[i];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    if (dx < 0.5 || dy < 0.5) {
      out.push(b);
      dir = dx < 0.5 ? "v" : "h";
      continue;
    }
    approximate = true;
    const lastStep = i === route.length - 1;
    const enterSide = lastStep ? tgt.side : null;
    if (waypoints.length === 0 && lastStep) {
      // End to end: Z through the middle.
      if (dir === "v") {
        const my = (a.y + b.y) / 2;
        out.push({ x: a.x, y: my }, { x: b.x, y: my }, b);
        dir = "v";
      } else {
        const mx = (a.x + b.x) / 2;
        out.push({ x: mx, y: a.y }, { x: mx, y: b.y }, b);
        dir = "h";
      }
      continue;
    }
    // L: keep alternating direction; the last step enters along its side.
    let first = dir === "h" ? "v" : "h";
    if (i === 1) first = dir;
    if (enterSide) first = enterSide === "h" ? "v" : "h";
    if (first === "h") out.push({ x: b.x, y: a.y }, b);
    else out.push({ x: a.x, y: b.y }, b);
    dir = first === "h" ? "v" : "h";
  }
  return { points: out, approximate };
}

/**
 * Where an orthogonal edge leaves `box` towards `next`: on the horizontal line
 * through `next` when `next` lies within the box's vertical span, on the
 * vertical line when within the horizontal span; otherwise `point` unchanged.
 */
function faceTowards(box, point, next) {
  if (next.y >= box.y && next.y <= box.y + box.height && (next.x < box.x || next.x > box.x + box.width)) {
    return { x: point.x, y: next.y };
  }
  if (next.x >= box.x && next.x <= box.x + box.width && (next.y < box.y || next.y > box.y + box.height)) {
    return { x: next.x, y: point.y };
  }
  return point;
}
