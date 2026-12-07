# Tools

`drawio-engineering-mcp` exposes 10 MCP tools. Tools are registered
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
| [`export_drawio`](#export_drawio)                   | Analysis        | Render to PNG / SVG / PDF                          |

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

**Arguments**

| Name        | Type   | Default | Description                          |
| ----------- | ------ | ------- | ------------------------------------ |
| `file_path` | string | n/a | Path to `.drawio` file               |

**Returns**

| Field    | Type         | Description                                          |
| -------- | ------------ | ---------------------------------------------------- |
| `shapes` | `Shape[]`    | Each shape with `id`, `style`, `geometry`, `value`   |
| `edges`  | `Edge[]`     | Each edge with `source`, `target`, `style`           |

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
