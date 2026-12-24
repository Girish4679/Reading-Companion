import { json, noContent, readBody, signedIn } from "@/lib/api";
import { listSections, replaceSections, sectionList } from "@/lib/data";

export const GET = signedIn(async (db, _request, id) => json({ items: await listSections(db, id) }));

// Sends the whole list, so importing twice gives the same result as importing once.
export const PUT = signedIn(async (db, request, id) => {
  await replaceSections(db, id, await readBody(request, sectionList));
  return noContent();
});
