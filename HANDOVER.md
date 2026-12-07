# Handover: file writing, editing, checking and rendering tools

Live snapshot as of 2026-12-07. Overwrite it in place: delete finished items, don't mark them done.

## Current State

- Fork `EVT-Batteries/drawio-engineering-mcp`. Read `README.md`, `docs/architecture.md` and `docs/tools.md` first. 13 tools; `node --test tests/*.test.js` passes (81 tests on Node 26, Windows; Node 18 / 20 / 22 not run locally).
- Agents can now change and verify diagrams without a person: `write_drawio` (new file), `edit_drawio` (cells in place, every other byte kept), `check_drawio` (structure + opt-in drawing rules), `export_drawio` (PNG / SVG / PDF through the draw.io desktop CLI), `read_drawio` (multi-page, compressed, plain-text labels, context, `sha256`).
- Shared code: `src/core/drawio-file.js` (pages, compression, cells with source offsets, structural validation, serialization), `src/core/file-io.js` (sha check, backup, atomic replace), `src/core/geometry.js` (absolute bounds, approximate edge routes, intersections), `src/core/drawio-cli.js` (find and run draw.io desktop).
- Branches (none pushed, no pull requests yet). Base: `fix/read-drawio-edge-endpoints` (`38a5de7`), itself not merged into `main`.

  | Branch | Based on | Content |
  |---|---|---|
  | `feat/export-drawio-cli` | base | `export_drawio` through the draw.io desktop CLI |
  | `feat/drawio-file-core` | base | shared core, `read_drawio` pages / compression / labels / context |
  | `feat/check-drawio` | `feat/drawio-file-core` | `check_drawio`, `src/core/geometry.js` |
  | `feat/write-edit-drawio` | `feat/drawio-file-core` | `write_drawio`, `edit_drawio`, `src/core/file-io.js` |

- `edit_drawio` `rename_page` (2026-12-07): on `dev` (`src/core/drawio-file.js` `renamePageText`, `src/tools/edit-drawio.js`, 3 tests, docs). Move it to `feat/write-edit-drawio` before its pull request.
  | `dev` | base | all of the above merged (doc and tool-count conflicts resolved there); consumers check out `dev` |

## Next Steps

1. Push the branches and open the pull requests into `main` in order: `fix/read-drawio-edge-endpoints`, then `feat/drawio-file-core` and `feat/export-drawio-cli`, then `feat/check-drawio` and `feat/write-edit-drawio` (retarget them to `main` after the core one merges). Each changes the tool counts in `README.md`, `docs/*.md` and `package.json` and adds `CHANGELOG.md` entries: expect the same conflicts `dev` resolved (13 tools in total).
2. Watch the CI matrix (Node 18 / 20 / 22, ubuntu): the export integration test skips without draw.io desktop.
3. `check_drawio`: labels outside their shape (from the original plan) is not implemented. Routes are approximations (centre to centre, L / Z elbows, no obstacle avoidance), so `edge_crossing` and `edge_through_vertex` are hints; edges attached to edges are skipped.
4. `edit_drawio` validates structure only. Drawing rules are a separate `check_drawio` call; consider an optional `check` argument that runs it on the result.

## Active Watchouts

- **Keep the tools generic:** no project names, paths or colour conventions in code, defaults, tests or commit messages; projects pass their rules as parameters.
- **`edit_drawio` keeps the file byte-identical outside the edited cells** (attribute order, indentation, LF / CRLF, envelope). It replaces or inserts only each cell's source span; never switch to a whole-document parse and rebuild. Tests in `tests/edit-drawio.test.js` guard this.
- Writes are atomic and all-or-nothing, back up to `DRAWIO_BACKUP_DIR` (default: a folder in the system temp directory, never beside the file), refuse read-only files, and fail when the file changed since it was read (`base_sha256`).
- draw.io desktop's `--page-index` is 1-based from v27.0.2 (0-based before); `export_drawio` keeps `page_index` 0-based and converts by the CLI version. The output file extension overrides `--format`, so the tool exports to a temp file and checks the extension.
- `open_drawio_xml` stays the way to show a proposal in the web editor when a person wants to edit by hand.
