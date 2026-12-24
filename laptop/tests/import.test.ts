// Runs the real commands against a stand-in website. Uses its own Keychain entry and removes it afterwards.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const ID = `test-${process.pid}`;
const long = "x".repeat(5000); // real sessions are long enough to need several Keychain entries
let session = "";
let signedOut = false;
const sent: { method: string; path: string; body: { items?: Record<string, unknown>[]; origin?: unknown } }[] = [];
const sources: { id: string; title: string; url: string | null; version: string | null }[] = [];
let refuse = false;

const site = createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : {};
  const path = req.url!;
  if (path !== "/api/session" && (signedOut || req.headers.cookie !== `s=${session}`)) return res.writeHead(401).end("{}");
  sent.push({ method: req.method!, path, body });
  session = `${long}${sent.length}`; // a new session every time, as when Supabase renews it
  res.setHeader("set-cookie", `s=${session}; HttpOnly`);
  if (path === "/api/session") return res.writeHead(204).end();
  if (req.method === "PUT") return res.writeHead(refuse ? 500 : 204).end();
  if (req.method === "POST") sources.push({ id: ID, title: body.title, url: null, version: null });
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(req.method === "GET" ? { items: sources } : sources[0]));
});
await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
process.env.READING_COMPANION_URL = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
const { forget } = await import("../src/site.ts");
const stored = new URL(`../../Text/Library/${ID}.json`, import.meta.url);
after(() => { site.close(); forget(); rmSync(stored, { force: true }); });

// A small two-page PDF with a table of contents. It includes a blank bookmark, a dangling one, and one that uses a page number.
function pdf(more = "more", unlisted = ""): string {
  const stream = (s: string) => { const b = `BT /F 12 Tf 14 TL 50 700 Td ${s} ET`; return `<</Length ${b.length}>>stream\n${b}\nendstream`; };
  const text = (s: string) => stream(s.split("\n").map((l) => `(${l}) Tj T*`).join(" "));
  const objects = [
    `<</Type/Catalog/Pages 2 0 R${unlisted ? "" : "/Outlines 8 0 R"}>>`, "<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>",
    ...[5, 6].map((c) => `<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents ${c} 0 R/Resources<</Font<</F 7 0 R/B 13 0 R>>>>>>`),
    unlisted ? stream(unlisted) : text("Alpha\nSECRET BOOK TEXT"), text(`Beta\n${more}`), "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    "<</First 9 0 R/Last 12 0 R/Count 4>>", "<</Title(Alpha)/Parent 8 0 R/Next 10 0 R/Dest[3 0 R/Fit]>>", "<</Title(Beta)/Parent 8 0 R/Prev 9 0 R/Next 11 0 R/Dest[1/Fit]>>",
    "<</Title( )/Parent 8 0 R/Prev 10 0 R/Next 12 0 R/Dest[4 0 R/Fit]>>", "<</Title(Gone)/Parent 8 0 R/Prev 11 0 R/Dest[99 0 R/Fit]>>",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>",
  ];
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return n; });
  const xref = out.length;
  out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size ${at.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  const file = join(mkdtempSync(join(tmpdir(), "rc-")), "tiny.pdf");
  writeFileSync(file, out, "latin1");
  return file;
}

const run = (script: string, args: string[], answers: string[] = []) =>
  new Promise<{ code: number | null; out: string }>((done) => {
    const p = spawn(process.execPath, ["--import", "tsx", `src/${script}.ts`, ...args], { env: process.env });
    let out = "";
    const next = (d: Buffer) => { out += d; if (/: $/.test(out) && answers.length) p.stdin.write(`${answers.shift()}\n`); };
    p.stdout.on("data", next);
    p.stderr.on("data", next);
    p.on("close", (code) => done({ code, out }));
  });

test("sign in, import, and import again", async () => {
  const file = pdf();
  assert.match((await run("import", [file])).out, /not signed in/);

  const login = await run("login", [], ["me@example.com", "pass word"]);
  assert.equal(login.code, 0, login.out);
  assert.ok(!login.out.includes("pass word"));

  // The first try fails halfway. The next one must continue with the same reading.
  refuse = true;
  assert.equal((await run("import", [file], ["Tiny"])).code, 1);
  refuse = false;
  sent.splice(sent.findIndex((s) => s.method === "PUT"), 1);
  const first = await run("import", [file]);
  assert.equal(first.code, 0, first.out);
  const again = await run("import", [file]); // recognised, so no questions
  assert.equal(again.code, 0, again.out);

  assert.equal(sent.filter((s) => s.path === "/api/sources" && s.method === "POST").length, 1);
  const puts = sent.filter((s) => s.method === "PUT");
  assert.equal(puts.length, 2);
  assert.deepEqual(puts[0]!.body, puts[1]!.body);
  assert.deepEqual(puts[0]!.body.items!.map((s) => [s.key, s.start_page, s.end_page]), [["alpha", 1, 1], ["beta", 2, 2]]);
  assert.ok(!JSON.stringify(sent).includes("SECRET BOOK TEXT"), "book text must never leave the laptop");
  assert.match(readFileSync(stored, "utf8"), /SECRET BOOK TEXT/);
});

test("a different file only keeps the reading's link if you say it's the same version", async () => {
  Object.assign(sources[0]!, { url: "https://arxiv.org/abs/1", version: "v7" });
  const origins = [];
  for (const [text, answer] of [["other", "n"], ["another", "y"]]) {
    const { code, out } = await run("import", [pdf(text)], ["1", answer!]);
    assert.equal(code, 0, out);
    origins.push(sent.at(-1)!.body.origin);
  }
  assert.deepEqual(origins, [{ url: null, version: null }, { url: "https://arxiv.org/abs/1", version: "v7" }]);
});

test("without a table of contents, nothing is imported until you approve the headings", async () => {
  const body = "plain words for the body of the page ".repeat(8);
  const file = pdf(body, `${["1 One", "2 Two", "3 Three", "4 Not real"].map((h) => `/B 14 Tf (${h}) Tj T* /F 10 Tf (${body}) Tj T*`).join(" ")}`);
  const before = sent.length;
  const no = await run("import", [file], ["n"]);
  assert.equal(no.code, 1);
  assert.match(no.out, /3\. Three/);
  assert.ok(sent.slice(before).every((s) => s.method === "GET"));

  const yes = await run("import", [file], ["4", "y", "0", "Plain"]);
  assert.equal(yes.code, 0, yes.out);
  assert.deepEqual(sent.at(-1)!.body.items!.map((s) => s.title), ["One", "Two", "Three"]);
});

test("an ended session says what to do and changes nothing", async () => {
  signedOut = true;
  const { code, out } = await run("import", [pdf()]);
  assert.equal(code, 1);
  assert.match(out, /npm run login/);
  assert.ok(existsSync(stored));
});
