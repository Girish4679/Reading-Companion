import { json, readBody, signedIn } from "@/lib/api";
import { addSource, listSources, newSource } from "@/lib/data";

export const GET = signedIn(async (db) => json({ items: await listSources(db) }));

export const POST = signedIn(async (db, request) => json(await addSource(db, await readBody(request, newSource)), 201));
