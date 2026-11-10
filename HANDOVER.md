# Handover: file editing and checking tools for draw.io diagrams

Status: **planned, not started** (2026-11-10). Fork `EVT-Batteries/drawio-engineering-mcp`,
branch `fix/read-drawio-edge-endpoints` (`975675f`). Read `README.md`, `docs/architecture.md`
and `docs/tools.md` first.

## Why

The server can read a `.drawio` file (`read_drawio`), open XML in the draw.io web editor
(`open_drawio_*`, the user has to save by hand) and export SVG / PNG (`export_drawio`). Nothing
writes a `.drawio` file. Agents that are only allowed to change diagrams through this server
(no XML edits with file tools or scripts) therefore cannot change a diagram on disk at all: every
change becomes a request to the user. Agents also have no way to check a diagram against drawing
rules, so the rules stay prose that each agent applies by eye.

This handover covers two new tools and four `read_drawio` improvements, most useful first. The
tools stay generic: no project names, paths or colour conventions in code or defaults (project
rules are passed in as parameters).

## 1. New tool `edit_drawio`: change a diagram file in place

Targeted operations on cells of an existing `.drawio` / `.xml` file, written back to the same
file.

**Input** (sketch):
```json
{
  "file_path": "C:/.../diagram.drawio",
  "page": "CAN",
  "dry_run": true,
  "operations": [
    {"op": "add_vertex", "id": "fuse_f12", "parent": "1", "value": "F12 10 A",
     "style": {"rounded": 1, "whiteSpace": "wrap"}, "geometry": {"x": 400, "y": 120, "width": 80, "height": 30}},
    {"op": "add_edge", "id": "w_f12", "source": "fuse_f12", "target": "relay_k1",
     "style": {"edgeStyle": "orthogonalEdgeStyle", "jumpStyle": "arc"}, "points": [[440, 200]]},
    {"op": "update", "id": "relay_k1", "value": "K1 (NO)", "style": {"strokeColor": "#CC0000"},
     "geometry": {"x": 520}},
    {"op": "update", "id": "w_old", "source": "fuse_f12", "target_point": null},
    {"op": "delete", "id": "note_3", "cascade_edges": false}
  ]
}
```
- `update` merges: style keys given are set (`null` removes one), the others stay; geometry
  keys given are set. Edge ends: `source` / `target` attach, `source_point` / `target_point`
  set a free end (the same names `read_drawio` reports).
- `delete` refuses when other cells reference the cell (children, edges attached), unless
  `cascade_edges` / `cascade_children` say what to do; report what else was removed.
- IDs: `add_*` without `id` generates a unique one; a given `id` that exists fails.
- Labels: plain text by default, escaped for XML; `html: true` passes HTML for `html=1` cells.

**Output**: per operation `applied` / `failed` with a reason, the cells added / changed /
removed (before and after values), `written: false` on `dry_run`, the backup path, and the
result of `check_drawio` on the edited diagram (section 2), so every edit ends with a check.

**Requirements**
- **Keep the file as it is outside the edited cells.** Diagrams live in git: untouched cells,
  attribute order, indentation and the `mxfile` / `diagram` / `mxGraphModel` envelope
  (attributes such as `dx`, `pageWidth`, `host`) must come out byte-identical, so a diff shows
  only the change. A parse-and-rebuild of the whole document (fast-xml-parser `XMLBuilder`)
  reorders and re-escapes; prefer locating each cell's element span in the source text and
  replacing / inserting only that span (or `preserveOrder: true` with a round-trip test).
- **Pages**: a multi-page file needs `page` (name or index); without it, fail and list the
  pages. A compressed page (section 3a) is edited decompressed and written back in the form it
  had, or uncompressed when `decompress: true` is passed (say which in the output).
- **Atomic**: all operations or none; on any failure nothing is written.
- **Backup** before writing (next to the file in a `.drawio-backups/` folder, or a temp folder;
  path in the output). Refuse a read-only file, and fail clearly when the file changed on disk
  between reading and writing (compare mtime / hash).
- Never open a browser.

**Tests** (`tests/edit-drawio.test.js`, `node --test`): each operation; a no-op edit leaves the
file byte-identical; untouched cells byte-identical after an edit; multi-page and compressed
pages; duplicate id, missing parent, dangling edge reference and delete-with-references fail
with nothing written; `dry_run` writes nothing; label escaping (`&`, `<`, `>`, quotes).

## 2. New tool `check_drawio`: read-only diagram checks

Checks a file (or XML `content`) and reports `errors` and `warnings`, each with the cell id,
its label and the rule, plus a `clean` flag.

**Structure (always on, errors)**
- unique cell ids; every `parent` exists; layer cells (`parent="0"`) present;
- every edge `source` / `target` exists; an edge with neither a `source` nor a `source_point`
  (or target) has a missing end;
- labels and attribute values are well-formed XML (no raw `&`, `<`, `>`);
- XML comments contain no `--` (breaks the draw.io parser, see `open_drawio_xml`).

**Drawing rules (opt-in, warnings, parameters)**
- `orthogonal_edges: true`: every edge style has `edgeStyle=orthogonalEdgeStyle`;
- `line_jumps: true`: edges carry `jumpStyle` (e.g. `arc`) so crossings read as crossings, not
  junctions; optionally report crossings between edges without one;
- `colour_rules`: a list of `{match: <regex on the label or a style key>, strokeColor: [...],
  strokeWidth: [min, max]}`, so a project passes its own convention, e.g. HV lines orange and
  2-3 px, CAN High yellow / CAN Low green. No defaults in code;
- `single_page: true`: the file holds exactly one page;
- overlapping vertices, labels outside their shape, edges routed through a vertex they do not
  connect to (geometry based, warnings only).

**Tests**: one fixture per rule, clean and failing.

## 3. `read_drawio` improvements

a. **Compressed pages.** draw.io can save a page compressed (base64 + deflate). Today the tool
   returns `raw_content` and "Decompress with pako to parse further". Decompress it
   (`pako.inflateRaw` of the base64, then `decodeURIComponent`, the reverse of
   `src/core/compression.js`) and parse it like an uncompressed page; report
   `compressed: true`.

b. **Multi-page files.** With several `<diagram>` elements, `parsed.mxfile.diagram` is an array,
   the lookup of `mxGraphModel` fails and the tool throws "Could not find mxGraphModel root"
   (which is why users split multi-page diagrams into one file per page). Add `page` (name or
   index; default: all pages) and report `pages: [{index, id, name, summary, shapes, edges,
   layers}]`, plus `page_names` always.

c. **Plain-text labels.** Labels of `html=1` cells hold HTML (`<b>`, `<br>`, `&nbsp;`, entity
   escapes). Keep `value` as stored and add `text`: tags removed, `<br>` / `<div>` as newlines,
   entities decoded, whitespace trimmed. Reading net names and part numbers from labels becomes
   reliable.

d. **Context per cell.** Add the layer (or container) name each cell sits in, and for an edge
   the `source_label` / `target_label`, so a connection reads "F12 10 A -> K1 (NO)" without a
   second lookup. Option `include_context` (default true).

## Order of work

1. `read_drawio` 3a + 3b (pages and compression are needed by `edit_drawio` anyway); move the
   parsing into `src/core/` (e.g. `drawio-file.js`: load file, list pages, decompress, locate
   cells and their source spans) shared by the three tools.
2. `check_drawio` (read-only, low risk), structure checks first.
3. `edit_drawio` on top of both, ending each edit with `check_drawio`.
4. 3c, 3d.

Per tool: register in `src/index.js` (`allTools`; `isReader` for `check_drawio`, a new kind,
e.g. `isEditor`, for `edit_drawio`), document it in `README.md` and `docs/tools.md`, update the
tool count in `package.json` `description`, add a `CHANGELOG.md` entry, tests in `tests/` (CI
runs `node --test tests/*.test.js`).

## Notes

- Consumers that allow diagram changes only through this server (EVT workspaces) tell the user
  when a change is impossible with the tools; `edit_drawio` removes most of those cases.
- `open_drawio_xml` stays the way to show a proposal to the user before writing it.
