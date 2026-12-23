import { json, noContent, readBody, signedIn } from "@/lib/api";
import { deleteSource, getSource, sourceChanges, updateSource } from "@/lib/data";

export const GET = signedIn(async (db, _request, id) => json(await getSource(db, id)));

export const PATCH = signedIn(async (db, request, id) =>
  json(await updateSource(db, id, await readBody(request, sourceChanges))),
);

export const DELETE = signedIn(async (db, _request, id) => {
  await deleteSource(db, id);
  return noContent();
});
