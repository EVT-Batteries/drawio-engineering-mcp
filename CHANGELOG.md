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
  compressed pages.
- `src/core/drawio-file.js`: shared `.drawio` handling: pages, page
  (de)compression, cells with their source offsets (so a tool can change one
  cell and keep every other byte), structural validation, serialization.

### Changed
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
