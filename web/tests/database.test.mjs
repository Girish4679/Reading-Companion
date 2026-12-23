// Runs the real migration in an in-memory Postgres and checks the privacy rules as two different users.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

before(async () => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    -- Some Supabase projects open new tables to everyone by default. The migration must close them.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    insert into auth.users values ('${A}'), ('${B}');`);
  await db.exec(readFileSync(new URL("../supabase/migrations/0001_books_progress_notes.sql", import.meta.url), "utf8"));
  [book] = await as(A, "insert into sources (title) values ('DDIA') returning *");
  await as(A, "insert into reading_log (source_id, page) values ($1, 352)", [book.id]);
  await as(A, "insert into notes (source_id, body) values ($1, 'mine')", [book.id]);
});

test("new rows belong to the signed-in user", () => assert.equal(book.user_id, A));

for (const table of ["sources", "reading_log", "notes"]) {
  test(`${table}: another user can't read, change or delete`, async () => {
    assert.equal((await as(A, `select * from ${table}`)).length, 1);
    assert.equal((await as(B, `select * from ${table}`)).length, 0);
    assert.equal((await as(B, `update ${table} set created_at = now() returning id`)).length, 0);
    assert.equal((await as(B, `delete from ${table} returning id`)).length, 0);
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

test("editing a note updates its time", async () => {
  const [n] = await as(A, "update notes set body = 'edited' returning updated_at > created_at as newer");
  assert.equal(n.newer, true);
});

test("deleting the user removes everything", async () => {
  await db.query("delete from auth.users where id = $1", [A]);
  assert.equal((await db.query("select 1 from sources union all select 1 from notes union all select 1 from reading_log")).rows.length, 0);
});
