import { renameSync, writeFileSync } from "node:fs";

/** Writes under a temporary name first, so an interrupted write never leaves half a file. */
export function save(file: string, data: string | Uint8Array) {
  writeFileSync(`${file}.tmp`, data);
  renameSync(`${file}.tmp`, file);
}
