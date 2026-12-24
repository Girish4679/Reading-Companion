import assert from "node:assert/strict";
import { test } from "node:test";
import { arxivId, parseEntry } from "../src/arxiv.ts";
import { split, type Page } from "../src/split.ts";
import { withCookies } from "../src/site.ts";

const page = (pdf: number, text: string, printed: number | null = pdf) => ({ pdf, printed, text }) satisfies Page;

test("cuts mid-page, keeps parents, and drops references and back matter", () => {
  const pages = [
    page(1, "Preface\nhello", null),
    page(2, "CHAPTER 1\nBig\nIdeas\nintro\nFirst Part\none", 1),
    page(3, "more one\nSummary\nthe end\nReferences\n[1] someone", 2),
    page(4, "[2] someone else", 3),
    page(5, "Glossary\nterm", 4),
  ];
  const { sections, warnings } = split(pages, [
    { title: "Preface", depth: 0, page: 0 },
    { title: "Chapter 1. Big Ideas", depth: 0, page: 1 },
    { title: "First Part", depth: 1, page: 1 },
    { title: "Summary", depth: 1, page: 2 },
    { title: "Glossary", depth: 0, page: 4 },
  ]);
  assert.deepEqual(warnings, []);
  assert.deepEqual(sections.map((s) => [s.key, s.parent, s.start_page, s.end_page]), [
    ["chapter-1", null, 1, 1], ["chapter-1/first-part", "chapter-1", 1, 2], ["chapter-1/summary", "chapter-1", 2, 2],
  ]);
  assert.equal(sections[1]!.pages.map((p) => p.text).join("|"), "First Part\none|more one");
  assert.equal(sections[2]!.pages[0]!.text, "Summary\nthe end");
});

test("adds a paper's abstract, matches numbered headings, and separates repeated titles", () => {
  const { sections } = split([page(1, "Title\nAbstract\nwe did\n1 Intro\nhi\n2 Intro\nagain")], [
    { title: "Intro", depth: 0, page: 0 }, { title: "Intro", depth: 0, page: 0 },
  ]);
  assert.deepEqual(sections.map((s) => s.key), ["abstract", "intro", "intro-2"]);
});

test("a missing heading is reported, and no table of contents is refused", () => {
  assert.equal(split([page(1, "text")], [{ title: "Gone", depth: 0, page: 0 }]).warnings.length, 1);
  assert.throws(() => split([page(1, "text")], []), /no built-in table of contents/);
});

test("reads arXiv links and answers", () => {
  assert.deepEqual(arxivId("https://arxiv.org/abs/1706.03762"), { id: "1706.03762", version: undefined });
  assert.deepEqual(arxivId("https://arxiv.org/pdf/1706.03762v7.pdf"), { id: "1706.03762", version: "v7" });
  assert.equal(arxivId("https://arxiv.org.evil.com/abs/1706.03762"), null);
  assert.equal(arxivId("https://example.com/1706.03762"), null);
  const names = ["A", "B", "C", "D"].map((n) => `<author><name>${n}</name></author>`).join("");
  assert.deepEqual(parseEntry(`<title>feed</title><entry><id>http://arxiv.org/abs/1v3</id><title>X &amp;\n Y</title>${names}</entry>`), { title: "X & Y", author: "A et al.", version: "v3" });
  assert.throws(() => parseEntry("<feed></feed>"), /no paper/);
});

test("keeps renewed cookies and drops cleared ones", () =>
  assert.deepEqual(withCookies({ a: "1", b: "2" }, ["a=3; Path=/; HttpOnly", "b=; Max-Age=0"]), { a: "3" }));
