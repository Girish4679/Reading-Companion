import { json, noContent, readBody, signedIn } from "@/lib/api";
import { deleteRow, noteChanges, updateNote } from "@/lib/data";

export const PATCH = signedIn(async (db, request, id) => json(await updateNote(db, id, await readBody(request, noteChanges))));

export const DELETE = signedIn(async (db, _request, id) => {
  await deleteRow(db, "notes", id);
  return noContent();
});
