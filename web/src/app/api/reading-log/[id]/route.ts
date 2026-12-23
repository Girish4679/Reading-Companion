import { json, noContent, readBody, signedIn } from "@/lib/api";
import { deleteRow, logEntry, updateLog } from "@/lib/data";

export const PATCH = signedIn(async (db, request, id) => json(await updateLog(db, id, await readBody(request, logEntry))));

export const DELETE = signedIn(async (db, _request, id) => {
  await deleteRow(db, "reading_log", id);
  return noContent();
});
