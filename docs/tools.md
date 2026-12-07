# Tools

`drawio-engineering-mcp` exposes 11 MCP tools. Tools are registered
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
| [`export_drawio`](#export_drawio)                   | Analysis        | Export to SVG / PNG                                |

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

Export a `.drawio` file to SVG (or PNG with puppeteer installed).

**Arguments**

| Name        | Type   | Default | Description                          |
| ----------- | ------ | ------- | ------------------------------------ |
| `file_path` | string | n/a | Path to `.drawio` file               |
| `format`    | string | `"svg"` | `"svg"` or `"png"`                   |
| `output`    | string | input.{ext} | Output path                      |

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
