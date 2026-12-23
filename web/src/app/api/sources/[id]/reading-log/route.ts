import { json, readBody, signedIn } from "@/lib/api";
import { addLog, listLog, logEntry } from "@/lib/data";

export const GET = signedIn(async (db, _request, id) => json({ items: await listLog(db, id) }));

export const POST = signedIn(async (db, request, id) => json(await addLog(db, id, await readBody(request, logEntry)), 201));
