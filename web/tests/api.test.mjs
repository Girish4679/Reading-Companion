// Runs the built site against a stand-in Supabase. Covers signed-in requests, outages, and what reaches the log.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { after, before, test } from "node:test";

const ID = "11111111-1111-4111-8111-111111111111";
const SECRET_NOTE = "my private note text";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 3600;
const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: ID, exp, role: "authenticated" })}.c2ln`;
const SECTIONS = { items: [{ key: "a", parent: null, title: "A", start_page: 1, end_page: 4 }, { key: "a/b", parent: "a", title: "B", start_page: 4, end_page: 5 }, { key: "c", title: "C", start_page: 5, end_page: 9 }] };
const row = { id: ID, title: "T", page: 5, body: "n", reading_log: [{ page: 5 }] };
let authDown = false;
let dbError = null;
let lastRpc;
let logs = "";
let cookie = "";
let base, app;

const fake = createServer((req, res) => {
  const send = (status, body) => res.writeHead(status, { "content-type": "application/json" }).end(body && JSON.stringify(body));
  const { pathname } = new URL(req.url, "http://x");
  if (pathname.startsWith("/auth/") && authDown) return send(503, { message: "down" });
  if (pathname === "/auth/v1/token") return send(200, { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "r", user: { id: ID } });
  if (pathname === "/auth/v1/user") return send(200, { id: ID });
  if (pathname === "/auth/v1/logout") return send(204);
  if (req.headers.authorization !== `Bearer ${token}`) return send(401, { message: "not acting as the user" });
  if (dbError) return send(dbError.status, dbError.body);
  if (pathname === "/rest/v1/rpc/replace_sections") {
    let raw = "";
    req.on("data", (d) => (raw += d)).on("end", () => { lastRpc = JSON.parse(raw); send(204); });
    return;
  }
  if (pathname === "/rest/v1/sections") return send(200, SECTIONS.items);
  send(req.method === "POST" ? 201 : 200, req.headers.accept?.includes("pgrst.object") ? row : [row]);
});

const call = (method, path, body, headers = {}) =>
  fetch(base + path, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body && JSON.stringify(body) });

before(async () => {
  await new Promise((r) => fake.listen(0, "127.0.0.1", r));
  const port = 3900 + (process.pid % 90);
  base = `http://127.0.0.1:${port}/api`;
  app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", port, "-H", "127.0.0.1"], {
    env: { ...process.env, SUPABASE_URL: `http://127.0.0.1:${fake.address().port}`, SUPABASE_PUBLISHABLE_KEY: "test" },
  });
  for (const s of [app.stdout, app.stderr]) s.on("data", (d) => (logs += d));
  for (let i = 0; i < 100 && !logs.includes("Ready"); i++) await new Promise((r) => setTimeout(r, 100));
  const res = await call("POST", "/session", { email: "someone@example.com", password: "hunter2-secret" });
  assert.equal(res.status, 204);
  const set = res.headers.getSetCookie();
  assert.ok(set.length && set.every((c) => /httponly/i.test(c) && /samesite=lax/i.test(c)));
  cookie = set.map((c) => c.split(";")[0]).join("; ");
});
after(() => { app?.kill(); fake.close(); });

const endpoints = [
  ["GET", "/sources", 200], ["POST", "/sources", 201, { title: "T" }],
  ["GET", `/sources/${ID}`, 200], ["PATCH", `/sources/${ID}`, 200, { title: "U" }], ["DELETE", `/sources/${ID}`, 204],
  ["GET", `/sources/${ID}/reading-log`, 200], ["POST", `/sources/${ID}/reading-log`, 201, { page: 352 }],
  ["GET", `/sources/${ID}/notes`, 200], ["POST", `/sources/${ID}/notes`, 201, { body: "n", page: null, confusing: true }],
  ["GET", `/sources/${ID}/sections`, 200], ["PUT", `/sources/${ID}/sections`, 204, SECTIONS],
  ["PATCH", `/reading-log/${ID}`, 200, { page: 3 }], ["DELETE", `/reading-log/${ID}`, 204],
  ["PATCH", `/notes/${ID}`, 200, { confusing: false }], ["DELETE", `/notes/${ID}`, 204],
];
for (const [method, path, status, body] of endpoints) {
  test(`${method} ${path.replace(ID, ":id")}`, async () => {
    const res = await call(method, path, body);
    assert.equal(res.status, status);
    assert.match(res.headers.get("cache-control"), /no-store/);
    assert.equal((await call(method, path, body, { cookie: "" })).status, 401);
  });
}

test("a section counts as read once you're past its last page", async () => {
  // The stand-in's current page is 5.
  const { items } = await (await call("GET", `/sources/${ID}/sections`)).json();
  assert.deepEqual(items.map((s) => s.read), [true, false, false]);
});

test("a link that's already used gets a clear message", async () => {
  dbError = { status: 409, body: { code: "23505", message: "duplicate key", details: null, hint: null } };
  const res = await call("POST", "/sources", { title: "T", url: "https://arxiv.org/abs/1" });
  dbError = null;
  assert.equal(res.status, 409);
});

test("sections can be saved with their link and version", async () => {
  const put = (origin) => call("PUT", `/sources/${ID}/sections`, { ...SECTIONS, origin });
  assert.equal((await put({ url: "https://arxiv.org/abs/1", version: "v7" })).status, 204);
  assert.deepEqual(lastRpc.origin, { url: "https://arxiv.org/abs/1", version: "v7" });
  assert.equal((await put({ url: null, version: null })).status, 204);
  assert.equal((await put(undefined)).status, 204);
  assert.ok(!("origin" in lastRpc));
  assert.equal((await put({ url: "http://arxiv.org/abs/1", version: "v7" })).status, 400);
});

test("bad input is refused", async () => {
  const [a, b] = SECTIONS.items;
  for (const items of [[], [a, a], [b, a], [{ ...a, end_page: null }], [{ ...a, start_page: 9 }]])
    assert.equal((await call("PUT", `/sources/${ID}/sections`, { items })).status, 400);
  assert.equal((await call("POST", "/sources", { title: "T", url: "javascript:alert(1)" })).status, 400);
  assert.equal((await call("POST", `/sources/${ID}/reading-log`, { page: 0 })).status, 400);
  assert.equal((await call("PATCH", `/notes/${ID}`, {})).status, 400);
  assert.equal((await call("GET", "/sources/nope")).status, 404);
  assert.equal((await fetch(`${base}/sources`, { method: "POST", headers: { cookie }, body: new URLSearchParams({ title: "x" }) })).status, 415);
});

test("database errors are logged with a reference, without the row's contents", async () => {
  dbError = { status: 400, body: { code: "23514", message: "violates check constraint", details: `Failing row contains (${SECRET_NOTE})`, hint: null } };
  const res = await call("POST", `/sources/${ID}/notes`, { body: SECRET_NOTE });
  dbError = null;
  const { error } = await res.json();
  assert.equal(res.status, 500);
  assert.ok(!error.includes("constraint"));
  const ref = error.match(/ref (\w+)/)[1];
  const line = logs.split("\n").find((l) => l.includes(ref));
  assert.match(line, /23514/);
  assert.match(line, /violates check constraint/);
});

test("an auth outage is not treated as signed out, and signing out still clears the browser", async () => {
  authDown = true;
  assert.equal((await call("GET", "/sources")).status, 503);
  const out = await call("DELETE", "/session");
  authDown = false;
  assert.equal(out.status, 204);
  assert.ok(out.headers.getSetCookie().some((c) => c.startsWith("sb-") && /expires=Thu, 01 Jan 1970|max-age=0/i.test(c)));
  assert.match(logs, /sign_out_not_revoked/);
});

test("nothing private reaches the log", () => {
  for (const secret of [SECRET_NOTE, "someone@example.com", "hunter2-secret", token]) assert.ok(!logs.includes(secret));
});
