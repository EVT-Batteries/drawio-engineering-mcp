# Tools

`drawio-engineering-mcp` exposes 13 MCP tools. Tools are registered
under the `drawio-engineering` namespace when the server is loaded by an
MCP client. Tool source lives in
[`src/tools/`](https://github.com/RFingAdam/drawio-engineering-mcp/tree/main/src/tools).

## Tool index

| Tool                       | Category          | Purpose                                                                 |
| -------------------------- | ----------------- | ----------------------------------------------------------------------- |
| [`open_drawio_xml`](#open_drawio_xml)               | Viewer / editor | Open draw.io with raw XML content                  |
| [`open_drawio_csv`](#open_drawio_csv)               | Viewer / editor | Open draw.io with CSV data                         |
| [`open_drawio_mermaid`](#open_drawio_mermaid)       | Viewer / editor | Open draw.io with Mermaid syntax                   |
| [`open_drawio_engineering`](#open_drawio_engineering) | Viewer / editor | Open draw.io with engineering stencils sidebar |
| [`create_rf_block_diagram`](#create_rf_block_diagram) | Generator   | RF signal chain with Friis cascade                 |
| [`create_emc_test_setup`](#create_emc_test_setup)   | Generator       | CISPR / ISO EMC test setup                         |
| [`create_pcb_stackup`](#create_pcb_stackup)         | Generator       | PCB cross-section stackup                          |
| [`markup_schematic`](#markup_schematic)             | Generator       | Annotate schematic screenshots                     |
| [`read_drawio`](#read_drawio)                       | Analysis        | Parse `.drawio` to structured JSON                 |
| [`check_drawio`](#check_drawio)                     | Analysis        | Check `.drawio` against structure / drawing rules  |
| [`export_drawio`](#export_drawio)                   | Analysis        | Render to PNG / SVG / PDF                          |
| [`write_drawio`](#write_drawio)                     | File editing    | Write a complete diagram to a `.drawio` file       |
| [`edit_drawio`](#edit_drawio)                       | File editing    | Change cells of a `.drawio` file in place          |

---

## `open_drawio_xml`

Open draw.io with raw mxGraph XML content.

**Arguments**

| Name   | Type   | Default | Description                          |
| ------ | ------ | ------- | ------------------------------------ |
| `xml`  | string | n/a | mxGraphModel XML to render           |

---

## `open_drawio_csv`

Open draw.io with CSV node data.

**Arguments**

| Name    | Type   | Default | Description                                  |
| ------- | ------ | ------- | -------------------------------------------- |
| `csv`   | string | n/a | CSV body with header row                     |
| `style` | string | `"default"` | Built-in style profile to apply         |

---

## `open_drawio_mermaid`

Open draw.io with Mermaid diagram syntax.

**Arguments**

| Name      | Type   | Default | Description                                  |
| --------- | ------ | ------- | -------------------------------------------- |
| `mermaid` | string | n/a | Mermaid diagram source                       |

---

## `open_drawio_engineering`

Open draw.io with one or more engineering stencil libraries loaded in
the sidebar.

**Arguments**

| Name       | Type             | Default          | Description                                            |
| ---------- | ---------------- | ---------------- | ------------------------------------------------------ |
| `stencils` | `string[]`       | all 13 libraries | Library IDs to load (e.g. `"rf-blocks"`)               |

See the [stencils list](#stencil-libraries) below.

---

## `create_rf_block_diagram`

Generate an RF signal chain diagram with auto-layout and Friis cascade
annotations (gain, NF, P1dB cascade).

**Arguments**

| Name              | Type        | Default | Description                                              |
| ----------------- | ----------- | ------- | -------------------------------------------------------- |
| `blocks`          | `Block[]`   | n/a | Array of `{ type, name, gain_db, nf_db, p1db_dbm }` rows |
| `frequency_ghz`   | number      | n/a | Operating frequency for label                            |
| `show_cascade`    | boolean     | `true`  | Annotate cumulative gain / NF                            |

---

## `create_emc_test_setup`

Generate a CISPR / ISO EMC test setup diagram from a template.

**Arguments**

| Name        | Type   | Default | Description                                                 |
| ----------- | ------ | ------- | ----------------------------------------------------------- |
| `template`  | string | n/a | `"cispr25_re"`, `"cispr25_ce"`, `"iso11452_2_ri"`, `"iso11452_4_ci"` |
| `dut_name`  | string | `"DUT"` | Device-under-test label                                     |
| `distance_m`| number | template default | Antenna distance in meters                          |

---

## `create_pcb_stackup`

Generate a PCB cross-section stackup with material properties and
impedance annotations.

**Arguments**

| Name        | Type        | Default | Description                                       |
| ----------- | ----------- | ------- | ------------------------------------------------- |
| `layers`    | `Layer[]`   | n/a | Array of `{ name, type, thickness_um, material }` |
| `materials` | `Material[]` | from layers | Material definitions (Dk, Df, Tg)            |

Built-in 4-layer, 6-layer, 8-layer templates. Materials supported out of
the box: FR-4, Rogers 4003C / 4350B, Megtron 6, Isola I-Tera.

---

## `markup_schematic`

Overlay annotations (redlines, revision clouds, callouts) on a schematic
screenshot. The image is placed as a locked background layer in draw.io.

**Arguments**

| Name           | Type             | Default | Description                                        |
| -------------- | ---------------- | ------- | -------------------------------------------------- |
| `image_path`   | string           | n/a | Path to schematic image (PNG / JPG / SVG)          |
| `annotations`  | `Annotation[]`   | n/a | Array of `{ type, x, y, text, color }` rows        |

---

## `read_drawio`

Parse a `.drawio` file into structured JSON (shapes, edges, styles).
Multi-page files and compressed pages are read; cells wrapped in
`<UserObject>` / `<object>` (custom properties) are included. Root and layer
cells are found by structure, so any cell ids work.

**Arguments**

| Name                    | Type              | Default   | Description                                                            |
| ----------------------- | ----------------- | --------- | ---------------------------------------------------------------------- |
| `file_path`             | string            | n/a       | Path to `.drawio` / `.xml` file                                        |
| `page`                  | string \| number  | all pages | Page name or 0-based index                                             |
| `include_style_details` | boolean           | `true`    | Parsed style of each shape / edge                                      |
| `include_geometry`      | boolean           | `true`    | Shape geometry; edge waypoints and free end points                     |
| `include_context`       | boolean           | `true`    | `layer` / `container` of each cell; `source_label` / `target_label`    |

**Returns**

| Field        | Type       | Description                                                                 |
| ------------ | ---------- | --------------------------------------------------------------------------- |
| `sha256`     | string     | Hash of the file as read (pass it to editing tools to detect concurrent changes) |
| `page_names` | string[]   | Names of all pages in the file                                              |
| `page`       | object     | `{index, id, name, compressed}` when one page is returned                   |
| `shapes`     | `Shape[]`  | `id`, `parent`, `value` (as stored), `text` (plain text, when it differs), `style`, `geometry`, `properties` (UserObject), `layer`, `container` |
| `edges`      | `Edge[]`   | `source` / `target` (or `source_point` / `target_point` for a free end), `points`, `style`, `source_label` / `target_label` |
| `layers`     | `Layer[]`  | Layer cells                                                                 |
| `pages`      | `Page[]`   | Instead of the fields above when several pages are returned: per page `index`, `name`, `compressed`, `summary`, `shapes`, `edges`, `layers` |

---

## `check_drawio`

Check a diagram against structure rules and opt-in drawing rules without
changing it, e.g. after writing or editing it. Structure checks always run
and report errors: duplicate or missing ids, missing parents, no root or
layer, dangling or missing edge ends, unescaped `&` / `<` in attributes,
`--` in XML comments. XML that cannot be parsed is reported as one
`parse_error` instead of failing the call. Drawing rules are off unless
given and report warnings. Nothing project-specific is built in: colour
rules come only from the arguments.

**Arguments**

| Name               | Type              | Default   | Description                                                            |
| ------------------ | ----------------- | --------- | ---------------------------------------------------------------------- |
| `file_path`        | string            | n/a       | Path to `.drawio` / `.xml` file (or `content`; give exactly one)        |
| `content`          | string            | n/a       | Diagram XML: `<mxfile>` or a bare `<mxGraphModel>`                     |
| `page`             | string \| number  | all pages | Page name or 0-based index                                             |
| `single_page`      | boolean           | `false`   | Warn when the file holds more than one page                            |
| `orthogonal_edges` | boolean           | `false`   | Warn on every edge without `edgeStyle=orthogonalEdgeStyle`             |
| `line_jumps`       | boolean           | `false`   | Warn on every edge without a `jumpStyle` (or with `jumpStyle=none`)    |
| `report_crossings` | boolean           | `false`   | Warn once per pair of crossing edges where neither has a `jumpStyle`   |
| `colour_rules`     | `ColourRule[]`    | none      | Stroke colour / width rules for matching cells (below)                 |
| `geometry`         | boolean           | `false`   | Warn on overlapping sibling vertices and on edges through vertices they don't connect |

A `ColourRule` is `{name?, match, stroke_color?, stroke_width?, applies_to?}`
(at least one of `stroke_color` / `stroke_width`):

| Field                  | Description                                                                       |
| ---------------------- | --------------------------------------------------------------------------------- |
| `match.label`          | Regex on the cell's plain-text label                                              |
| `match.endpoint_label` | Regex on the plain-text label of an edge's source or target (edges only)          |
| `match.style`          | `{key: regex}` on style values; the key must be present (a bare key has value `""`) |
| `match.id`             | Regex on the cell id                                                              |
| `stroke_color`         | Allowed `strokeColor` values, case-insensitive; `"default"` allows a missing one  |
| `stroke_width`         | `[min, max]` for `strokeWidth` (missing = 1); `null` for an open bound            |
| `applies_to`           | `"edges"` (default), `"vertices"` or `"all"`                                      |

A cell matches when every given matcher matches. Regexes are JavaScript
regular expressions; write `"/CAN.?H/i"` for flags. An invalid rule fails
the call.

Edge routes for `report_crossings` and `geometry` are approximate: an end
attached to a shape starts at the shape's centre (or its `exitX` / `exitY`
/ `entryX` / `entryY` point), and waypoints are joined by straight lines.
Orthogonal edges are approximated with axis-aligned segments (an L between
points that are not aligned, a Z between two ends without waypoints), which
is close to but not always what draw.io draws. Warnings on such routes say
`(approximate route)`. Crossings inside an end shape, ends touching another
edge (T-junctions) and edges running along each other don't count. Edges
whose ends can't be placed (attached to another edge, missing geometry) are
skipped and counted in `summary.edges_unresolved`.

`geometry` compares vertices with the same parent (by their drawn box,
including `rotation`); a box strictly inside a sibling's box (a frame drawn
behind shapes) is not an overlap, two identical boxes are. For edges, the
end shapes, their containers and children, the edge's own containers,
boxes enclosing an end, groups and edge labels are ignored; boxes are
shrunk by 1 px so a route along a border doesn't count, and a container is
reported instead of each of its children the route also crosses.

**Returns**

| Field       | Type      | Description                                                                 |
| ----------- | --------- | --------------------------------------------------------------------------- |
| `file_path` | string    | As given (absent for `content`)                                             |
| `sha256`    | string    | Hash of the text checked (`null` on a parse error)                          |
| `clean`     | boolean   | No errors and no warnings                                                   |
| `errors`    | `Issue[]` | Structure errors and `parse_error`                                          |
| `warnings`  | `Issue[]` | Drawing-rule warnings                                                       |
| `summary`   | object    | `errors`, `warnings`, `pages_checked`; with `geometry` / `report_crossings` also `edges_resolved`, `edges_unresolved`, `edges_approximated` (and `crossings`); with `colour_rules` per rule `{name, matched, failed}` (a rule matching nothing may have a wrong matcher) |

Each `Issue` is `{severity, rule, page, id, label, message}`: `page` is the
page name (`null` for file-level issues), `label` the cell's plain-text
label (up to 80 characters). Warning rules: `single_page`,
`orthogonal_edges`, `line_jumps`, `edge_crossing`, `colour_rules`,
`vertex_overlap`, `edge_through_vertex`.

---

## `export_drawio`

Render a diagram to a PNG, SVG or PDF file through the draw.io desktop
command-line exporter (`draw.io --export`), so an agent can open the image
and check the drawing without a manual step. Give exactly one of
`file_path` and `content`.

**Arguments**

| Name          | Type    | Default | Description |
| ------------- | ------- | ------- | ----------- |
| `file_path`   | string  | n/a     | Existing `.drawio` / `.xml` file. Give this or `content`. |
| `content`     | string  | n/a     | Diagram XML: a bare `<mxGraphModel>` (wrapped as a one-page file) or a full `<mxfile>`. Give this or `file_path`. |
| `format`      | string  | `"png"` | `"png"`, `"svg"` or `"pdf"` |
| `output_path` | string  | temp file | Output file. Default: a new file in the system temp directory. Parent directories are created; an existing file is overwritten only after a successful export. Its extension must match `format`. |
| `page_index`  | integer | first page | **0-based** page to export. The tool converts it to the CLI's `--page-index`, which is 1-based since draw.io v27.0.2 (0-based before; the tool checks the CLI version). Out-of-range values are rejected. |
| `scale`       | number  | n/a     | Scale factor (`--scale`), e.g. `2` for a sharper PNG |
| `border`      | integer | `10`    | Border around the diagram in pixels (`--border`) |
| `width`       | integer | n/a     | Fit into this width, keeping the aspect ratio (`--width`) |
| `height`      | integer | n/a     | Fit into this height, keeping the aspect ratio (`--height`) |
| `transparent` | boolean | n/a     | Transparent background, png and svg only (`--transparent`) |
| `crop`        | boolean | n/a     | Crop the PDF to the diagram (`--crop`), pdf only |

Only the options you give are passed to the CLI (plus `--border 10` by default).

**Result**

```json
{
  "file_path": "/tmp/drawio-export-1733560000000-1a2b3c4d.png",
  "format": "png",
  "rendered": true,
  "renderer": "drawio-cli",
  "cli_path": "/usr/bin/drawio",
  "page_index": 1,
  "bytes": 11476
}
```

`renderer` is `"drawio-cli"`, `"puppeteer"` or `"placeholder"`; `cli_path`
appears with the CLI, `page_index` when given, and `note` with the placeholder.

**draw.io desktop CLI**

Install [draw.io desktop](https://github.com/jgraph/drawio-desktop/releases).
The tool looks for the executable in this order:

1. `DRAWIO_CLI` environment variable (an error if it points to a missing file).
2. Windows: `%ProgramFiles%\draw.io\draw.io.exe`, `%LOCALAPPDATA%\Programs\draw.io\draw.io.exe`, then `draw.io.exe` / `drawio.exe` on `PATH`.
3. macOS: `/Applications/draw.io.app/Contents/MacOS/draw.io`, `~/Applications/…`, then `PATH`.
4. Linux: `drawio` / `draw.io` on `PATH`, `/opt/drawio/drawio`, `/usr/bin/drawio`, `/usr/local/bin/drawio`, `/snap/bin/drawio`.

The CLI runs without a shell and times out after 120 s
(`DRAWIO_CLI_TIMEOUT_MS` overrides). On a Linux server without a display,
run the MCP server under `xvfb-run`; as root, or with `DRAWIO_NO_SANDBOX=1`,
the tool adds `--no-sandbox`.

**Without the CLI**

- `svg`: writes the old placeholder SVG that embeds the XML but doesn't
  draw it (`rendered: false`, `renderer: "placeholder"`, with a `note`).
- `png`: screenshots the draw.io web viewer through `puppeteer-core` if it
  is installed (`renderer: "puppeteer"`; `width` / `height` set the
  viewport, default 800 × 600), otherwise an error naming both options.
- `pdf`: an error.

---

## `write_drawio`

Write a complete diagram to a `.drawio` file. A bare `<mxGraphModel>` is
wrapped in an `<mxfile>` with one page; a full `<mxfile>` is written as given.
The structure is validated first (unique ids, every parent exists, one root
and at least one layer, edge ends attached or given as points, escaped
attributes); with any error nothing is written. An existing file is replaced
only with `overwrite: true`, after a backup. The write is atomic (temporary
file, then rename).

**Arguments**

| Name          | Type    | Default  | Description                                                    |
| ------------- | ------- | -------- | -------------------------------------------------------------- |
| `file_path`   | string  | n/a      | Absolute path; parent folders are created                       |
| `content`     | string  | n/a      | `<mxGraphModel>` or `<mxfile>` XML                              |
| `page_name`   | string  | `Page-1` | Page name when `content` is a bare `<mxGraphModel>`             |
| `overwrite`   | boolean | `false`  | Replace an existing file                                        |
| `base_sha256` | string  | none     | With `overwrite`: fail if the file changed since it was read    |
| `dry_run`     | boolean | `false`  | Validate only                                                   |

**Returns** `{ok, written, file_path, created, backup_path, sha256, pages, errors}`.
`ok: false` (an MCP error result) carries `error` and, for structure errors,
`errors: [{rule, page, id, label, message}]`.

---

## `edit_drawio`

Change cells of an existing `.drawio` file in place. Only the edited cells'
lines change; attribute order, indentation, line endings (LF / CRLF) and the
`mxfile` / `diagram` / `mxGraphModel` envelope are kept, so a diff shows only
the edit. Operations are applied in order and are all-or-nothing. The edited
page is validated; an edit that introduces a structure error writes nothing
(errors already in the file don't block an edit). A compressed page is written
back compressed unless `decompress: true`. The file is backed up before
writing (`DRAWIO_BACKUP_DIR`, default a folder in the system temp directory).

**Arguments**

| Name          | Type             | Default | Description                                                  |
| ------------- | ---------------- | ------- | ------------------------------------------------------------ |
| `file_path`   | string           | n/a     | Absolute path of the file                                    |
| `page`        | string \| number | n/a     | Page name or 0-based index; required for multi-page files    |
| `operations`  | object[]         | n/a     | See below                                                    |
| `base_sha256` | string           | none    | `sha256` from `read_drawio`; fail if the file changed since  |
| `dry_run`     | boolean          | `false` | Apply and report without writing                             |
| `decompress`  | boolean          | `false` | Write a compressed page back uncompressed                    |

**Operations**

| `op`         | Fields                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------ |
| `add_vertex` | `id?`, `parent?` (default: first layer), `value`, `style` (string or object), `geometry {x, y, width, height}`, `properties?` (makes a `<UserObject>`), `html?` |
| `add_edge`   | `id?`, `parent?`, `value?`, `style`, `source` or `source_point [x, y]`, `target` or `target_point`, `points [[x, y], ...]` |
| `insert_xml` | `xml`: one or more `<mxCell>` / `<UserObject>` elements with ids (bulk insert)                  |
| `update`     | `id`; any of `value`, `style` (object merges, `null` removes a key; string replaces; `replace_style: true` replaces with the object), `geometry` (merges), `parent`, `source` / `target` (`null` detaches), `source_point` / `target_point` (`null` removes), `points` (`null` removes), `properties` (UserObject cells) |
| `delete`     | `id`, `cascade_edges?` (delete attached edges), `cascade_children?` (delete child cells). Without them a referenced cell is not deleted. An edge's label cells always go with it. |
| `rename_page` | `name`: new name of the selected page (only the `<diagram name>` attribute changes; a compressed page stays byte-identical). Refused for an empty name, a name another page has, or a bare `<mxGraphModel>` file. Page links (`data:page/id,...`) use page ids and keep working. |

`value` is plain text: for `html=1` cells it is escaped as HTML (`&`, `<`,
`>`, newlines as `<br>`) unless `html: true` passes HTML through. Ids of
added cells are generated when not given; a given id that exists fails.

**Returns** `{ok, written, file_path, backup_path, sha256_before, sha256, page,
results: [{index, op, status, ids}], added, changed: [{id, before, after}],
removed, remaining_errors}`. After `rename_page`, `page.name` is the new name and
`page.renamed_from` the old one. A failed operation returns `ok: false` with the
failing operation's `reason`; nothing is written.

---

## Stencil libraries

| Library ID                | Symbols | One-line                                                                  |
| ------------------------- | ------- | ------------------------------------------------------------------------- |
| `rf-blocks`               | 30      | Core RF blocks                                                            |
| `rf-amplifiers-mixers`    | 16      | Amplifier variants + mixers                                               |
| `rf-filters-attenuators`  | 17      | BPF / LPF / HPF / notch + DSA / step / variable atten                     |
| `rf-passive-components`   | 14      | Circulators, isolators, couplers, hybrids, baluns                         |
| `rf-sources-oscillators`  | 10      | Crystal, TCXO, OCXO, VCO, PLL, DDS, synthesizer                           |
| `rf-switches-detectors`   | 15      | SPxT switches, T/R, power detector, ADC, DAC                              |
| `rf-antennas-txlines`     | 20      | Dipole, patch, horn, array, MIMO, coax, microstrip, waveguide             |
| `ee-power-ics`            | 20      | LDO, buck, boost, flyback, SoC, FPGA, MCU, packaging                      |
| `ee-connectors`           | 14      | SMA, U.FL, N-type, BNC, USB-C, RJ45, headers                              |
| `ee-test-equipment-emc`   | 18      | Spectrum analyzer, VNA, scope, LISN, CDN, chamber                         |
| `pcb-stackup-vias`        | 30      | Copper / prepreg / core, vias (through / blind / buried / micro), impedance traces |
| `wireless-telecom`        | 27      | Wi-Fi, BLE, LTE, NR, LoRa, Zigbee, Thread, protocol badges, modulation    |
| `general-engineering`     | 38      | System blocks, rack diagrams, cables, thermal, R/L/C/transformer          |

Total: **269 symbols across 13 libraries**.
