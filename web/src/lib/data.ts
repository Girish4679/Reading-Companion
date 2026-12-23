import "server-only";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ApiError } from "./api";
import type { LogEntry, Note, Source } from "./types";

// The only module that queries the database.

const page = z.int().min(1).max(100_000);
const notEmpty = (o: object) => Object.keys(o).length > 0;

export const newSource = z.object({
  title: z.string().trim().min(1).max(300),
  author: z.string().trim().max(300).nullish(),
  type: z.enum(["book", "paper", "article"]).optional(),
});
export const sourceChanges = newSource.partial().refine(notEmpty, "Nothing to change");
export const logEntry = z.object({ page });
export const newNote = z.object({
  body: z.string().trim().min(1).max(20_000),
  page: page.nullish(),
  confusing: z.boolean().optional(),
});
export const noteChanges = newNote.partial().refine(notEmpty, "Nothing to change");

const LOG = "id, source_id, page, created_at";
const NOTE = "id, source_id, page, body, confusing, created_at, updated_at";
const SOURCE = "id, title, author, type, created_at, reading_log(page)";

function check<T>({ data, error }: { data: T; error: PostgrestError | null }): T {
  if (error) throw error;
  return data;
}

// Rows that don't exist and rows that belong to someone else look the same: not found.
function found<T>(row: T | null): T {
  if (!row) throw new ApiError(404, "Not found");
  return row;
}

// A failed foreign key on insert means the book isn't there, or isn't yours.
function inserted<T>(result: { data: T; error: PostgrestError | null }): T {
  if (result.error?.code === "23503") throw new ApiError(404, "Not found");
  return check(result);
}

const sources = (db: SupabaseClient) =>
  db
    .from("sources")
    .select(SOURCE)
    .order("created_at", { referencedTable: "reading_log", ascending: false })
    .limit(1, { referencedTable: "reading_log" });

type SourceRow = Omit<Source, "current_page"> & { reading_log: { page: number }[] };
const toSource = ({ reading_log, ...rest }: SourceRow): Source => ({ ...rest, current_page: reading_log[0]?.page ?? null });

export const listSources = async (db: SupabaseClient) =>
  (check(await sources(db).order("created_at")) as SourceRow[]).map(toSource);

export const getSource = async (db: SupabaseClient, id: string) =>
  toSource(found(check(await sources(db).eq("id", id).maybeSingle())) as SourceRow);

export async function addSource(db: SupabaseClient, values: z.infer<typeof newSource>) {
  // One query, so a saved book is never reported as failed.
  const row = check(await db.from("sources").insert(values).select("id, title, author, type, created_at").single());
  return { ...row, current_page: null } as Source;
}

export async function updateSource(db: SupabaseClient, id: string, values: z.infer<typeof sourceChanges>) {
  found(check(await db.from("sources").update(values).eq("id", id).select("id").maybeSingle()));
  return getSource(db, id);
}

export async function deleteSource(db: SupabaseClient, id: string) {
  const result = await db.from("sources").delete().eq("id", id).select("id").maybeSingle();
  if (result.error?.code === "23503")
    throw new ApiError(409, "Delete this book's notes and reading history first");
  found(check(result));
}

export async function listLog(db: SupabaseClient, sourceId: string) {
  await getSource(db, sourceId);
  return check(
    await db.from("reading_log").select(LOG).eq("source_id", sourceId).order("created_at", { ascending: false }),
  ) as LogEntry[];
}

export const addLog = async (db: SupabaseClient, sourceId: string, values: z.infer<typeof logEntry>) =>
  inserted(await db.from("reading_log").insert({ ...values, source_id: sourceId }).select(LOG).single()) as LogEntry;

export const updateLog = async (db: SupabaseClient, id: string, values: z.infer<typeof logEntry>) =>
  found(check(await db.from("reading_log").update(values).eq("id", id).select(LOG).maybeSingle())) as LogEntry;

export async function listNotes(db: SupabaseClient, sourceId: string) {
  await getSource(db, sourceId);
  return check(
    await db.from("notes").select(NOTE).eq("source_id", sourceId).order("created_at", { ascending: false }),
  ) as Note[];
}

export const addNote = async (db: SupabaseClient, sourceId: string, values: z.infer<typeof newNote>) =>
  inserted(await db.from("notes").insert({ ...values, source_id: sourceId }).select(NOTE).single()) as Note;

export const updateNote = async (db: SupabaseClient, id: string, values: z.infer<typeof noteChanges>) =>
  found(check(await db.from("notes").update(values).eq("id", id).select(NOTE).maybeSingle())) as Note;

export async function deleteRow(db: SupabaseClient, table: "reading_log" | "notes", id: string) {
  found(check(await db.from(table).delete().eq("id", id).select("id").maybeSingle()));
}
