# Handover: file editing and checking tools for draw.io diagrams

Live snapshot as of 2026-12-01. Overwrite it in place: delete finished items, don't mark them done.

## Current State

- Fork `EVT-Batteries/drawio-engineering-mcp`, branch `fix/read-drawio-edge-endpoints` at `334c74f` (pushed to `origin`), three commits ahead of `main` (`8599aeb`): the `read_drawio` free edge ends fix (`975675f`, with tests), this handover, and the package-lock name/licence fix. Used as a submodule of `electrical-p100c` (see its [HANDOVER.md](../HANDOVER.md)).
- Read `README.md`, `docs/architecture.md` and `docs/tools.md` first.
- The server reads a `.drawio` file (`read_drawio`), opens XML in the draw.io web editor (`open_drawio_*`; the user saves by hand) and renders PNG / SVG / PDF through the draw.io desktop CLI (`export_drawio`; `file_path` or `content`). Nothing writes a `.drawio` file, and nothing checks a diagram against drawing rules. Agents allowed to change diagrams only through this server therefore turn every change into a request to the user.
- `read_drawio` returns `raw_content` for a compressed page and throws "Could not find mxGraphModel root" on a multi-page file (`src/tools/read-drawio.js:29`, `:32`), which is why users split diagrams into one file per page.
- The tools below are planned, not started. The full design (input sketch, output, test lists) is in `git show 7086a89:HANDOVER.md`.

## Active / Blocked

- `fix/read-drawio-edge-endpoints` isn't merged into `main`. Whether a pull request is open wasn't checked.

## Next Steps

1. **`read_drawio`: compressed and multi-page files.** Decompress a compressed page (base64, `pako.inflateRaw`, `decodeURIComponent`: the reverse of `src/core/compression.js`) and report `compressed: true`. Add `page` (name or index; default all) and report `pages: [{index, id, name, summary, shapes, edges, layers}]` and always `page_names`. Move the parsing into `src/core/` (e.g. `drawio-file.js`: load, list pages, decompress, locate cells and their source spans), shared by the three tools.
2. **New tool `check_drawio`** (read-only; structure checks first). Reports `errors` and `warnings` with cell id, label and rule, and a `clean` flag.
   - Structure (always on, errors): unique ids; every `parent` exists; layer cells present; every edge `source` / `target` exists, and an edge without a `source` or `source_point` (or target) has a missing end; well-formed labels and attributes (no raw `&`, `<`, `>`); no `--` in XML comments.
   - Drawing rules (opt-in parameters, warnings): `orthogonal_edges`, `line_jumps` (optionally crossings without a jump), `colour_rules` (`{match, strokeColor, strokeWidth}`, no defaults in code), `single_page`, and geometry checks (overlapping vertices, labels outside their shape, edges through a vertex they don't connect).
   - Tests: one fixture per rule, clean and failing.
3. **New tool `edit_drawio`** on top of both, ending each edit with `check_drawio`. Operations `add_vertex`, `add_edge`, `update` (merges style and geometry; `null` removes a style key; `source` / `target` attach, `source_point` / `target_point` set a free end), `delete` (refuses while referenced unless `cascade_edges` / `cascade_children`). `add_*` without `id` generates one; an existing `id` fails. Labels plain text, escaped, unless `html: true`. Output per operation `applied` / `failed`, cells added / changed / removed with before and after, `written: false` on `dry_run`, the backup path and the check result. Tests (`tests/edit-drawio.test.js`): each operation; no-op edit byte-identical; untouched cells byte-identical; multi-page and compressed pages; every failure writes nothing; `dry_run`; label escaping.
4. **`read_drawio`: plain-text labels and context.** Add `text` beside `value` for `html=1` labels (tags removed, `<br>` / `<div>` as newlines, entities decoded, trimmed). Add each cell's layer or container name, and `source_label` / `target_label` for edges (option `include_context`, default true).

Per tool: register in `src/index.js` (`allTools`; `isReader` for `check_drawio`, a new kind such as `isEditor` for `edit_drawio`), document it in `README.md` and `docs/tools.md`, update the tool count in `package.json` `description` (10 tools now), add a `CHANGELOG.md` entry, and add tests in `tests/` (CI runs `node --test tests/*.test.js`). The free edge ends fix (`975675f`) isn't in `CHANGELOG.md` or `docs/tools.md` yet.

## Active Watchouts

- **Keep the tools generic:** no project names, paths or colour conventions in code or defaults; projects pass their rules as parameters.
- **`edit_drawio` must keep the file byte-identical outside the edited cells** (attribute order, indentation, the `mxfile` / `diagram` / `mxGraphModel` envelope). A whole-document parse and rebuild (fast-xml-parser `XMLBuilder`) reorders and re-escapes; replace or insert only each cell's source span, or use `preserveOrder: true` with a round-trip test.
- **`edit_drawio` is atomic:** all operations or none. Back up before writing (`.drawio-backups/` beside the file, or a temp folder), refuse a read-only file, and fail when the file changed on disk between read and write (mtime / hash).
- A multi-page file needs `page`; without it, fail and list the pages. Write a compressed page back compressed unless `decompress: true` (say which in the output).
- `edit_drawio` never opens a browser. `open_drawio_xml` stays the way to show a proposal to the user before writing it.
- Consumers that allow diagram changes only through this server (EVT workspaces) tell the user when a change is impossible with the tools; `edit_drawio` removes most of those cases.
