// Locate and run the draw.io desktop command-line exporter.
//
// The draw.io desktop app (Electron) exports diagrams headless:
//   draw.io --export --format png --output out.png input.drawio
// This module finds the executable and runs it without a shell, so paths
// with spaces or shell metacharacters are passed through unchanged.

import { execFile } from "child_process";
import { accessSync, constants, statSync } from "fs";
import path from "path";

/** Default export timeout in milliseconds (overridable per call or by env). */
export const DEFAULT_TIMEOUT_MS = 120000;

/** Export formats this module accepts. */
export const EXPORT_FORMATS = ["png", "svg", "pdf"];

/**
 * draw.io's --page-index became 1-based in v27.0.2 (0-based before).
 */
const ONE_BASED_PAGE_INDEX_SINCE = [27, 0, 2];

function defaultIsFile(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function defaultIsExecutable(p) {
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Candidate executable paths for a platform, in search order (excluding
 * DRAWIO_CLI, which findDrawioCli checks first).
 * @param {object} [opts]
 * @param {Record<string, string|undefined>} [opts.env]
 * @param {string} [opts.platform]
 * @returns {string[]}
 */
export function drawioCliCandidates({ env = process.env, platform = process.platform } = {}) {
  const p = platform === "win32" ? path.win32 : path.posix;
  const candidates = [];
  const pathDirs = (env.PATH || env.Path || "")
    .split(platform === "win32" ? ";" : ":")
    .filter(Boolean);

  if (platform === "win32") {
    for (const base of [env.ProgramFiles, env["ProgramFiles(x86)"], env.ProgramW6432]) {
      if (base) candidates.push(p.join(base, "draw.io", "draw.io.exe"));
    }
    if (env.LOCALAPPDATA) {
      candidates.push(p.join(env.LOCALAPPDATA, "Programs", "draw.io", "draw.io.exe"));
    }
    for (const dir of pathDirs) {
      candidates.push(p.join(dir, "draw.io.exe"), p.join(dir, "drawio.exe"));
    }
  } else if (platform === "darwin") {
    candidates.push("/Applications/draw.io.app/Contents/MacOS/draw.io");
    if (env.HOME) {
      candidates.push(p.join(env.HOME, "Applications", "draw.io.app", "Contents", "MacOS", "draw.io"));
    }
    for (const dir of pathDirs) {
      candidates.push(p.join(dir, "drawio"), p.join(dir, "draw.io"));
    }
  } else {
    for (const dir of pathDirs) {
      candidates.push(p.join(dir, "drawio"), p.join(dir, "draw.io"));
    }
    candidates.push("/opt/drawio/drawio", "/usr/bin/drawio", "/usr/local/bin/drawio", "/snap/bin/drawio");
  }

  return [...new Set(candidates)];
}

/**
 * Find the draw.io desktop executable.
 *
 * Order: the DRAWIO_CLI environment variable, then the standard install
 * locations for the platform and the PATH.
 *
 * @param {object} [opts] - Injection points for tests.
 * @param {Record<string, string|undefined>} [opts.env]
 * @param {string} [opts.platform]
 * @param {(p: string) => boolean} [opts.isFile]
 * @param {(p: string) => boolean} [opts.isExecutable] - Checked on non-Windows platforms only.
 * @returns {string|null} The executable path, or null when none is found.
 * @throws {Error} When DRAWIO_CLI is set but does not point to a file.
 */
export function findDrawioCli({
  env = process.env,
  platform = process.platform,
  isFile = defaultIsFile,
  isExecutable = defaultIsExecutable,
} = {}) {
  const usable = (p) => isFile(p) && (platform === "win32" || isExecutable(p));

  const override = env.DRAWIO_CLI?.trim();
  if (override) {
    if (!isFile(override)) {
      throw new Error(
        `DRAWIO_CLI is set to "${override}", but no file exists there. ` +
          "Point it at the draw.io desktop executable or unset it."
      );
    }
    return override;
  }

  for (const candidate of drawioCliCandidates({ env, platform })) {
    if (usable(candidate)) return candidate;
  }
  return null;
}

/**
 * Parse a "major.minor.patch" version string.
 * @param {string|null|undefined} version
 * @returns {number[]|null}
 */
export function parseVersion(version) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(version || "");
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/**
 * The base draw.io's --page-index uses for a CLI version: 1 from v27.0.2,
 * 0 before. An unknown version is assumed current (1-based).
 * @param {string|null|undefined} version
 * @returns {0|1}
 */
export function cliPageIndexBase(version) {
  const v = parseVersion(version);
  if (!v) return 1;
  for (let i = 0; i < 3; i++) {
    if (v[i] !== ONE_BASED_PAGE_INDEX_SINCE[i]) {
      return v[i] > ONE_BASED_PAGE_INDEX_SINCE[i] ? 1 : 0;
    }
  }
  return 1;
}

/**
 * Build the draw.io CLI argument array for one export. Pure function.
 *
 * Only options that are set (not undefined / null / false) produce flags.
 *
 * @param {object} o
 * @param {string} o.inputPath - Diagram file to export.
 * @param {string} o.outputPath - File to write.
 * @param {string} o.format - "png" | "svg" | "pdf".
 * @param {number} [o.pageIndex] - 0-based page index.
 * @param {0|1} [o.pageIndexBase=1] - Base the CLI expects for --page-index.
 * @param {number} [o.scale]
 * @param {number} [o.border]
 * @param {number} [o.width]
 * @param {number} [o.height]
 * @param {boolean} [o.transparent]
 * @param {boolean} [o.crop]
 * @param {boolean} [o.noSandbox] - Prepend --no-sandbox (Linux containers / root).
 * @returns {string[]}
 */
export function buildDrawioExportArgs({
  inputPath,
  outputPath,
  format,
  pageIndex,
  pageIndexBase = 1,
  scale,
  border,
  width,
  height,
  transparent,
  crop,
  noSandbox,
}) {
  if (!inputPath) throw new Error("inputPath is required");
  if (!outputPath) throw new Error("outputPath is required");
  if (!EXPORT_FORMATS.includes(format)) {
    throw new Error(`Unsupported format "${format}". Use one of: ${EXPORT_FORMATS.join(", ")}.`);
  }

  const args = [];
  if (noSandbox) args.push("--no-sandbox");
  args.push("--export", "--format", format);
  if (pageIndex !== undefined && pageIndex !== null) {
    args.push("--page-index", String(pageIndex + pageIndexBase));
  }
  if (scale !== undefined && scale !== null) args.push("--scale", String(scale));
  if (border !== undefined && border !== null) args.push("--border", String(border));
  if (width !== undefined && width !== null) args.push("--width", String(width));
  if (height !== undefined && height !== null) args.push("--height", String(height));
  if (transparent) args.push("--transparent");
  if (crop) args.push("--crop");
  args.push("--output", outputPath, inputPath);
  return args;
}

function execFileAsync(file, args, { timeoutMs }) {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const out = { stdout: String(stdout ?? ""), stderr: String(stderr ?? "") };
        if (error) {
          error.stdout = out.stdout;
          error.stderr = out.stderr;
          reject(error);
        } else {
          resolve(out);
        }
      }
    );
  });
}

const versionCache = new Map();

/**
 * Read the CLI version (`--version`), cached per executable path.
 * @param {string} cliPath
 * @returns {Promise<string|null>}
 */
export async function getDrawioCliVersion(cliPath) {
  if (versionCache.has(cliPath)) return versionCache.get(cliPath);
  let version = null;
  try {
    const args = needsNoSandbox() ? ["--no-sandbox", "--version"] : ["--version"];
    const { stdout } = await execFileAsync(cliPath, args, { timeoutMs: 30000 });
    const v = parseVersion(stdout);
    version = v ? v.join(".") : null;
  } catch {
    version = null;
  }
  versionCache.set(cliPath, version);
  return version;
}

/**
 * Whether to pass --no-sandbox: on Linux when running as root (where
 * Electron refuses to start sandboxed) or when DRAWIO_NO_SANDBOX is set.
 */
function needsNoSandbox(env = process.env, platform = process.platform) {
  if (platform !== "linux") return false;
  if (env.DRAWIO_NO_SANDBOX && env.DRAWIO_NO_SANDBOX !== "0") return true;
  return typeof process.getuid === "function" && process.getuid() === 0;
}

function resolveTimeoutMs(timeoutMs) {
  if (timeoutMs !== undefined && timeoutMs !== null) return timeoutMs;
  const fromEnv = Number(process.env.DRAWIO_CLI_TIMEOUT_MS);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_TIMEOUT_MS;
}

/**
 * Run one draw.io CLI export and verify the output file.
 *
 * @param {object} options - Everything buildDrawioExportArgs takes, plus:
 * @param {string} [options.cliPath] - Executable; default findDrawioCli().
 * @param {number} [options.timeoutMs] - Default DRAWIO_CLI_TIMEOUT_MS or 120 s.
 * @returns {Promise<{cliPath: string, args: string[], stdout: string, stderr: string, bytes: number}>}
 */
export async function runDrawioExport(options) {
  const cliPath = options.cliPath || findDrawioCli();
  if (!cliPath) {
    throw new Error(
      "draw.io desktop CLI not found. Install draw.io desktop " +
        "(https://github.com/jgraph/drawio-desktop/releases) or set DRAWIO_CLI " +
        "to the path of its executable."
    );
  }

  let pageIndexBase = options.pageIndexBase;
  if (pageIndexBase === undefined && options.pageIndex !== undefined && options.pageIndex !== null) {
    pageIndexBase = cliPageIndexBase(await getDrawioCliVersion(cliPath));
  }

  const args = buildDrawioExportArgs({
    ...options,
    pageIndexBase,
    noSandbox: options.noSandbox ?? needsNoSandbox(),
  });
  const timeoutMs = resolveTimeoutMs(options.timeoutMs);

  let result;
  try {
    result = await execFileAsync(cliPath, args, { timeoutMs });
  } catch (error) {
    const reason = error.killed
      ? `timed out after ${timeoutMs} ms`
      : error.code !== undefined
        ? `exited with code ${error.code}`
        : error.message;
    const detail = (error.stderr || error.stdout || "").trim();
    throw new Error(
      `draw.io CLI export failed (${reason}): ${cliPath}` + (detail ? `\n${detail}` : "")
    );
  }

  let bytes = 0;
  try {
    bytes = statSync(options.outputPath).size;
  } catch {
    bytes = 0;
  }
  if (bytes === 0) {
    const detail = (result.stderr || result.stdout || "").trim();
    throw new Error(
      `draw.io CLI exited without writing ${options.outputPath}` + (detail ? `\n${detail}` : "")
    );
  }

  return { cliPath, args, stdout: result.stdout, stderr: result.stderr, bytes };
}
