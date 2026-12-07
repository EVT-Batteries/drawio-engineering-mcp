# Changelog

All notable changes to **drawio-engineering-mcp** are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
