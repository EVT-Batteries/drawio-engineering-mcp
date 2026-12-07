# Changelog

All notable changes to **drawio-engineering-mcp** are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `write_drawio`: write a complete diagram to a `.drawio` file without a
  browser, after validating its structure; no overwrite unless asked, backup,
  atomic replace.
- `edit_drawio`: add, update, delete or bulk-insert cells of an existing
  file in place, keeping every other byte; all-or-nothing, validated, backed
  up, `dry_run`, concurrent-change check (`base_sha256`), multi-page and
  compressed pages. `rename_page` renames the selected page (only its
  `<diagram name>` attribute changes; names stay unique).
- `src/core/drawio-file.js`: shared `.drawio` handling: pages, page
  (de)compression, cells with their source offsets (so a tool can change one
  cell and keep every other byte), structural validation, serialization.
- `check_drawio`: read-only check of a diagram (`file_path` or `content`)
  for agents after writing or editing it. Structure errors always (ids,
  parents, root / layers, edge ends, escaping, comments; unparseable XML
  as `parse_error`); opt-in warnings `single_page`, `orthogonal_edges`,
  `line_jumps`, `report_crossings`, `colour_rules` (stroke colour / width
  of cells matched by label, end label, style or id) and `geometry`
  (overlapping vertices, edges through vertices they don't connect). Each
  issue gives rule, page, cell id and plain-text label; `clean` is true
  without errors and warnings.
- `src/core/geometry.js`: absolute vertex bounds (containers, ports,
  rotation), approximate edge polylines (axis-aligned for orthogonal
  edges), segment crossing and segment-through-box tests.

### Changed
- **`export_drawio` renders through the draw.io desktop CLI.** PNG, SVG
  and PDF are drawn by `draw.io --export`, so an agent can look at the
  result without a manual step. The CLI is found through `DRAWIO_CLI` or
  the standard install locations and runs without a shell, with a
  timeout (`DRAWIO_CLI_TIMEOUT_MS`).
- `export_drawio` takes `file_path` or `content` (exactly one; bare
  `<mxGraphModel>` content is wrapped as a one-page file), `format`
  `png` (new default) / `svg` / `pdf`, and the optional `page_index`
  (0-based), `scale`, `border` (default 10), `width`, `height`,
  `transparent` and `crop`.
- The result reports `rendered`, `renderer` (`drawio-cli`,
  `puppeteer` or `placeholder`), `cli_path`, `page_index` and `bytes`.
  Without the CLI, SVG still falls back to the unrendered placeholder
  (`rendered: false`) and PNG to `puppeteer-core`; PDF needs the CLI.
- `read_drawio` reads multi-page files (`page`: name or 0-based index;
  default all pages, returned as `pages`) and compressed pages instead of
  failing or returning `raw_content`. It reports `sha256` and `page_names`,
  a plain-text `text` for HTML labels, `<UserObject>` cells with their
  `properties`, and (option `include_context`) each cell's `layer` /
  `container` and an edge's `source_label` / `target_label`. Root and layer
  cells are found by structure, not by the ids `0` / `1`.

### Fixed
- `read_drawio` reports an edge end that is not attached to a cell as
  `source_point` / `target_point`, and defaults omitted `x` / `y` to 0.

## [1.1.0]: 2026-05-13

### Changed
- **License: Apache-2.0 → AGPL-3.0-or-later.** Aligns with the
  eng-mcp-suite toolkit-wide AGPL move. The upstream draw.io MCP
  foundation remains Apache-2.0; this server's engineering extensions
  are AGPL-3.0-or-later. See the
  [LICENSE_SUMMARY](https://github.com/RFingAdam/eng-mcp-suite/blob/main/LICENSE_SUMMARY.md)
  for the toolkit-wide rationale.

## [1.0.0]

Initial public release. Draw.io MCP server for RF, electrical, PCB, and
EMC engineering diagrams: 10 tools, 269 stencil symbols.
