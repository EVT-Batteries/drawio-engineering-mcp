// Safe writing of diagram files: concurrent-change check, backup, atomic
// replace.

import {
  accessSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { sha256 } from "./drawio-file.js";

/** Folder for backups: DRAWIO_BACKUP_DIR, else a folder in the temp dir. */
export function backupDir() {
  return process.env.DRAWIO_BACKUP_DIR || join(tmpdir(), "drawio-engineering-mcp-backups");
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

/**
 * Write `text` to `filePath`.
 *
 * - `expectSha`: the sha256 of the file as the caller read it; the write
 *   fails if the file on disk differs (changed in between).
 * - An existing file is copied to the backup folder first; the path is
 *   returned as `backup_path`.
 * - The new content goes to a temporary file beside the target, which then
 *   replaces it, so a failed write never leaves a half-written diagram.
 */
export function writeDiagramFile(filePath, text, { expectSha, createDirs = true } = {}) {
  let backupPath = null;
  const exists = existsSync(filePath);
  if (exists) {
    try {
      accessSync(filePath, constants.W_OK);
    } catch {
      throw new Error(`File is read-only: ${filePath}`);
    }
    const current = readFileSync(filePath, "utf-8");
    if (expectSha && sha256(current) !== expectSha) {
      throw new Error(
        `File changed on disk since it was read (sha256 differs): ${filePath}. Read it again and retry.`
      );
    }
    mkdirSync(backupDir(), { recursive: true });
    backupPath = join(backupDir(), `${basename(filePath)}.${timestamp()}.bak`);
    copyFileSync(filePath, backupPath);
  } else if (createDirs) {
    mkdirSync(dirname(filePath), { recursive: true });
  }
  const tmp = join(dirname(filePath), `.${basename(filePath)}.${process.pid}.tmp`);
  try {
    writeFileSync(tmp, text, "utf-8");
    renameSync(tmp, filePath);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
  return { created: !exists, backup_path: backupPath, sha256: sha256(text) };
}
