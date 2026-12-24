import "server-only";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ApiError } from "./api";
import type { LogEntry, Note, Section, Source } from "./types";

// The only module that queries the database.

const page = z.int().min(1).max(100_000);
const notEmpty = (o: object) => Object.keys(o).length > 0;

const link = z.url({ protocol: /^https$/ }).max(500);
const version = z.string().trim().min(1).max(50);

export const newSource = z.object({
  title: z.string().trim().min(1).max(300),
  author: z.string().trim().max(300).nullish(),
  type: z.enum(["book", "paper", "article"]).optional(),
  // Shown as a link, so only https is allowed.
  url: link.nullish(),
  version: version.nullish(),
});
export const sourceChanges = newSource.partial().refine(notEmpty, "Nothing to change");
export const logEntry = z.object({ page });
export const newNote = z.object({
  body: z.string().trim().min(1).max(20_000),
  page: page.nullish(),
  confusing: z.boolean().optional(),
});
export const noteChanges = newNote.partial().refine(notEmpty, "Nothing to change");

const section = z
  .object({
    key: z.string().min(1).max(500),
    parent: z.string().nullish(),
    title: z.string().trim().min(1).max(300),
    start_page: page.nullish(),
    end_page: page.nullish(),
  })
  .refine((s) => (s.start_page ?? 0) <= (s.end_page ?? 0) && !s.start_page === !s.end_page, "Pages are out of order");
export const sectionList = z.object({
  // Supabase returns at most 1,000 rows per query.
  items: z.array(section).min(1).max(1000).refine((items) => {
    const seen = new Set<string>();
    return items.every((s) => !seen.has(s.key) && (!s.parent || seen.has(s.parent)) && seen.add(s.key));
  }, "Each key must be unique, and a parent must come before its children"),
  // Where these sections came from. Left out, the reading keeps its current link and version.
  origin: z.object({ url: link.nullable(), version: version.nullable() }).optional(),
});

const LOG = "id, source_id, page, created_at";
const NOTE = "id, source_id, page, body, confusing, created_at, updated_at";
const SOURCE = "id, title, author, type, url, version, created_at, reading_log(page)";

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

// A link can only be used once per user.
function added<T>(result: { data: T; error: PostgrestError | null }): T {
  if (result.error?.code === "23505") throw new ApiError(409, "You already have a reading with this link");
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
  const result = await db.from("sources").insert(values).select("id, title, author, type, url, version, created_at").single();
  return { ...added(result), current_page: null } as Source;
}

export async function updateSource(db: SupabaseClient, id: string, values: z.infer<typeof sourceChanges>) {
  found(added(await db.from("sources").update(values).eq("id", id).select("id").maybeSingle()));
  return getSource(db, id);
}

export async function deleteSource(db: SupabaseClient, id: string) {
  const result = await db.from("sources").delete().eq("id", id).select("id").maybeSingle();
  if (result.error?.code === "23503")
    throw new ApiError(409, "Delete this book's notes and reading history first");
  found(check(result));
}

export async function listSections(db: SupabaseClient, sourceId: string): Promise<Section[]> {
  const { current_page } = await getSource(db, sourceId);
  const rows = check(
    await db.from("sections").select("key, parent, title, start_page, end_page").eq("source_id", sourceId).order("position"),
  ) as Omit<Section, "read">[];
  const last = Math.max(...rows.map((s) => s.end_page ?? 0));
  // A section is read once you're past its last page (D45). Nothing follows the final page, so reaching it is enough.
  const read = (end: number | null) => !!current_page && !!end && (current_page > end || (end === last && current_page === last));
  return rows.map((s) => ({ ...s, read: read(s.end_page) }));
}

export async function replaceSections(db: SupabaseClient, sourceId: string, { items, origin }: z.infer<typeof sectionList>) {
  const result = await db.rpc("replace_sections", {
    source: sourceId,
    items: items.map((s, position) => ({ ...s, position })),
    ...(origin && { origin }),
  });
  if (result.error?.code === "P0002") throw new ApiError(404, "Not found");
  added(result);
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
