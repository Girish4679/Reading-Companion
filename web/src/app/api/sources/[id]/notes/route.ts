import { json, readBody, signedIn } from "@/lib/api";
import { addNote, listNotes, newNote } from "@/lib/data";

export const GET = signedIn(async (db, _request, id) => json({ items: await listNotes(db, id) }));

export const POST = signedIn(async (db, request, id) => json(await addNote(db, id, await readBody(request, newNote)), 201));
