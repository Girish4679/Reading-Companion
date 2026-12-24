// Runs the real migration in an in-memory Postgres and checks the privacy rules as two different users.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test, before } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const db = new PGlite();
let book;

// Same role switch Supabase makes for each request.
const as = (user, sql, params = []) =>
  db.transaction(async (tx) => {
    await tx.query("select set_config('test.uid', $1, true)", [user ?? ""]);
    await tx.exec(`set local role ${user ? "authenticated" : "anon"}`);
    return (await tx.query(sql, params)).rows;
  });

const CHAPTER = { key: "ch-1", parent: null, position: 0, title: "One", start_page: 1, end_page: 2 };
const child = (key, position) => ({ key: `ch-1/${key}`, parent: "ch-1", position, title: key, start_page: 2, end_page: 4 });
const replace = (user, items, origin) =>
  as(user, "select public.replace_sections($1, $2, $3)", [book.id, JSON.stringify(items), origin ? JSON.stringify(origin) : null]);
const keys = async () => (await as(A, "select key from sections order by position")).map((r) => r.key);

before(async () => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    -- Some Supabase projects open new tables to everyone by default. The migration must close them.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    insert into auth.users values ('${A}'), ('${B}');`);
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const f of readdirSync(migrations).sort()) await db.exec(readFileSync(new URL(f, migrations), "utf8"));
  [book] = await as(A, "insert into sources (title) values ('DDIA') returning *");
  await as(A, "insert into reading_log (source_id, page) values ($1, 352)", [book.id]);
  await as(A, "insert into notes (source_id, body) values ($1, 'mine')", [book.id]);
  await replace(A, [CHAPTER]);
});

test("new rows belong to the signed-in user", () => assert.equal(book.user_id, A));

for (const table of ["sources", "reading_log", "notes", "sections"]) {
  test(`${table}: another user can't read, change or delete`, async () => {
    assert.equal((await as(A, `select * from ${table}`)).length, 1);
    assert.equal((await as(B, `select * from ${table}`)).length, 0);
    assert.equal((await as(B, `update ${table} set user_id = user_id returning 1`)).length, 0);
    assert.equal((await as(B, `delete from ${table} returning 1`)).length, 0);
  });
  test(`${table}: signed-out visitors are refused`, () =>
    assert.rejects(as(null, `select * from ${table}`), /permission denied/));
}

test("can't create rows as someone else", () =>
  assert.rejects(as(B, "insert into sources (title, user_id) values ('x', $1)", [A]), /row-level security/));

test("can't attach a note to someone else's book", () =>
  assert.rejects(as(B, "insert into notes (source_id, body) values ($1, 'x')", [book.id]), /foreign key/));

test("a book with notes or history can't be deleted", () =>
  assert.rejects(as(A, "delete from sources where id = $1", [book.id]), /foreign key/));

test("pages must be positive", () =>
  assert.rejects(as(A, "insert into reading_log (source_id, page) values ($1, 0)", [book.id]), /check constraint/));

test("importing again updates, adds and removes sections without duplicates", async () => {
  await replace(A, [CHAPTER, child("a", 1), child("b", 2)]);
  await replace(A, [{ ...CHAPTER, title: "Renamed" }, child("new", 1), child("b", 2)]);
  assert.deepEqual(await keys(), ["ch-1", "ch-1/new", "ch-1/b"]);
  assert.equal((await as(A, "select title from sections where key = 'ch-1'"))[0].title, "Renamed");
});

test("a failed import leaves the old list untouched", async () => {
  const before = await keys();
  await assert.rejects(replace(A, [CHAPTER, { ...child("x", 1), end_page: 1 }]), /check constraint/);
  await assert.rejects(replace(A, [{ ...child("x", 1), parent: "missing" }]), /foreign key/);
  assert.deepEqual(await keys(), before);
});

test("the link and version change together with the sections, or not at all", async () => {
  const origin = async () => (await as(A, "select url, version from sources where id = $1", [book.id]))[0];
  const v1 = { url: "https://example.com/book", version: "v1" };
  await replace(A, [CHAPTER], v1);
  await replace(A, [CHAPTER]);
  assert.deepEqual(await origin(), v1);
  await assert.rejects(replace(A, [{ ...CHAPTER, end_page: 0 }], { ...v1, version: "v2" }), /check constraint/);
  assert.deepEqual(await origin(), v1);
  await replace(A, [CHAPTER], { url: null, version: null });
  assert.deepEqual(await origin(), { url: null, version: null });
});

test("only the owner can replace sections", async () => {
  await assert.rejects(replace(B, [CHAPTER]), /source not found/);
  await assert.rejects(replace(null, [CHAPTER]), /permission denied/);
});

test("a link is https and used once per user", async () => {
  const add = (user, url) => as(user, "insert into sources (title, url) values ('P', $1) returning id", [url]);
  const [paper] = await add(A, "https://example.com/p");
  await add(B, "https://example.com/p");
  await assert.rejects(add(A, "https://example.com/p"), /unique/);
  await assert.rejects(add(A, "javascript:alert(1)"), /check constraint/);
  await as(A, "insert into sections (source_id, key, position, title) values ($1, 'k', 0, 't')", [paper.id]);
  await as(A, "delete from sources where id = $1", [paper.id]);
  assert.equal((await as(A, "select 1 from sections where source_id = $1", [paper.id])).length, 0);
});

test("editing a note updates its time", async () => {
  const [n] = await as(A, "update notes set body = 'edited' returning updated_at > created_at as newer");
  assert.equal(n.newer, true);
});

test("deleting the user removes everything", async () => {
  await db.query("delete from auth.users where id = $1", [A]);
  assert.equal((await db.query("select 1 from sources where user_id = '" + A + "' union all select 1 from notes union all select 1 from reading_log union all select 1 from sections")).rows.length, 0);
});
