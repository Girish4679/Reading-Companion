import assert from "node:assert/strict";
import { test } from "node:test";
import { arxivId, newestKept, parseEntry } from "../src/arxiv.ts";
import { withoutHeaders } from "../src/headers.ts";
import { printedNumbers } from "../src/pdf.ts";
import { split, type Page } from "../src/split.ts";
import { withCookies } from "../src/site.ts";

// Each line is 20 lower than the one before it, starting at 700.
const page = (pdf: number, text: string, printed: number | null = pdf): Page => ({
  pdf, printed, lines: text.split("\n").map((t, i) => ({ text: t, y: 700 - 20 * i })),
});

test("cuts mid-page, keeps parents, and drops references and back matter", () => {
  const pages = [
    page(1, "Preface\nhello", null),
    page(2, "CHAPTER 1\nBig\nIdeas\nintro\nFirst Part\none", 1),
    page(3, "more one\nSummary\nthe end\nReferences\n[1] someone", 2),
    page(4, "[2] someone else", 3),
    page(5, "Glossary\nterm", 4),
  ];
  const { sections, warnings } = split(pages, [
    { title: "Preface", depth: 0, page: 0, top: null },
    { title: "Chapter 1. Big Ideas", depth: 0, page: 1, top: null },
    { title: "First Part", depth: 1, page: 1, top: null },
    { title: "Summary", depth: 1, page: 2, top: null },
    { title: "Glossary", depth: 0, page: 4, top: null },
  ]);
  assert.deepEqual(warnings, ["Left out, because they aren't lesson material: Glossary"]);
  assert.deepEqual(sections.map((s) => [s.key, s.parent, s.start_page, s.end_page]), [
    ["chapter-1", null, 1, 1], ["chapter-1/first-part", "chapter-1", 1, 2], ["chapter-1/summary", "chapter-1", 2, 2],
  ]);
  assert.equal(sections[1]!.pages.map((p) => p.text).join("|"), "First Part\none|more one");
  assert.equal(sections[2]!.pages[0]!.text, "Summary\nthe end");
});

test("adds a paper's abstract, matches numbered headings, and separates repeated titles", () => {
  const { sections } = split([page(1, "Title\nAbstract\nwe did\n1 Intro\nhi\n2 Intro\nagain")], [
    { title: "Intro", depth: 0, page: 0, top: null }, { title: "Intro", depth: 0, page: 0, top: null },
  ]);
  assert.deepEqual(sections.map((s) => [s.key, s.pages[0]?.text]), [["abstract", "Abstract\nwe did"], ["intro", "1 Intro\nhi"], ["intro-2", "2 Intro\nagain"]]);
});

const texts = (pages: Page[], outline: [string, number, number, number?][]) => {
  const { sections, warnings } = split(pages, outline.map(([title, depth, p, top]) => ({ title, depth, page: p, top: top ?? null })));
  return { warnings, got: Object.fromEntries(sections.map((s) => [s.key, s.pages.map((p) => p.text).join("|")])) };
};

test("an unnumbered page only skips its own entry", () => {
  const pages = [page(1, "My Book", null), page(2, "One\na", 1), page(3, "Part II", null), page(4, "Two\nb", 2)];
  const { got, warnings } = texts(pages, [["My Book", 0, 0], ["One", 1, 1], ["Part II", 1, 2], ["Two", 2, 3]]);
  assert.deepEqual(got, { one: "One\na", two: "Two\nb" });
  assert.match(warnings.join(), /no number: Part II/);
});

test("a sentence ending in 'references.' doesn't end the section", () => {
  const got = (line: string, after: string) => texts([page(1, `A\nsee the\n${line}\n${after}`)], [["A", 0, 0]]).got.a;
  assert.match(got("references.", "[1] kept")!, /kept/);
  assert.match(got("References", "point to rows in another table")!, /another table/);
  assert.doesNotMatch(got("7 References", "[1] Someone, 2019")!, /Someone/);
  assert.doesNotMatch(got("R EFERENCES".toUpperCase(), "[1] Someone")!, /Someone/);
});

test("a real heading wins over an ordinary line with the same words", () =>
  assert.deepEqual(texts([page(1, "Data\ntalk about\nstorage\nmore\nStorage\nreal")], [["Data", 0, 0], ["Storage", 0, 0]]).got, {
    data: "Data\ntalk about\nstorage\nmore", storage: "Storage\nreal",
  }));

test("a table of contents in another order still gives each section its own text", () =>
  assert.deepEqual(texts([page(1, "A1\na"), page(2, "B1\nb"), page(3, "C1\nc")], [["C1", 0, 2], ["A1", 0, 0], ["B1", 0, 1]]).got, {
    c1: "C1\nc", a1: "A1\na", b1: "B1\nb",
  }));

test("an outline that starts with the paper's title gets one abstract", () => {
  const pages = [page(1, "My Paper\nme\nAbstract\nwe did\n1 Introduction\nhi")];
  const listed = texts(pages, [["My Paper", 0, 0], ["Abstract", 1, 0], ["Introduction", 1, 0]]);
  const unlisted = texts(pages, [["My Paper", 0, 0], ["Introduction", 1, 0]]);
  assert.deepEqual(listed, unlisted);
  assert.deepEqual(listed.warnings, []);
  assert.deepEqual(listed.got, { "my-paper": "My Paper\nme", "my-paper/abstract": "Abstract\nwe did", "my-paper/introduction": "1 Introduction\nhi" });
});

test("headers and page numbers are removed, not table rows", () => {
  const rows = [" 1 | alice", "widgets | 42", " 2 | bob"];
  const strip = (...sheets: [number | null, string[]][]) =>
    withoutHeaders(sheets.map(([printed, lines]) => ({ printed, lines: lines.map((text) => ({ text, y: null })) }))).map((p) => p.map((l) => l.text));
  assert.deepEqual(strip([352, ["352 | Chapter 9", ...rows]], [353, [...rows, "Networks | 353"]]), [rows, rows]);
  assert.deepEqual(strip([9, rows]), [rows]);
  // Without page labels, the printed number is recognised because it goes up with each page.
  assert.deepEqual(strip([374, ["352 | Chapter 9", "a"]], [375, ["b", "c", "353"]], [376, ["354 | Chapter 9", "d"]], [377, ["e", "f", "355"]]), [["a"], ["b", "c"], ["d"], ["e", "f"]]);
  // A repeated title is a header, but a chapter's first page keeps its heading.
  assert.deepEqual(strip([1, ["Beta", "x"]], [2, ["Beta", "y"]], [3, ["Beta", "z"]]), [["Beta", "x"], ["y"], ["z"]]);
  assert.deepEqual(strip([1, ["Beta", "old", "Beta", "x"]], [2, ["Beta", "y"]]), [["old", "Beta", "x"], ["y"]]);
});

test("page labels that don't go up are ignored", () => {
  assert.deepEqual(printedNumbers(["i", "1", "2"], 3), { printed: [null, 1, 2], labelled: true });
  for (const labels of [null, ["1", "1", "1"], ["50", "3", "4"], ["i", "ii", "iii"]]) assert.deepEqual(printedNumbers(labels, 3), { printed: [1, 2, 3], labelled: false });
});

test("the height in the table of contents decides between lines with the same words", () => {
  const p = page(1, "Goals\nThree goals:\n1. Reliability\n2. Scalability\nintro\nReliability\nreal");
  for (const top of [undefined, 612]) {
    const { got, warnings } = texts([p], [["Goals", 0, 0, top && 712], ["Reliability", 0, 0, top]]);
    assert.equal(got.reliability, "Reliability\nreal");
    assert.deepEqual(warnings, []);
  }
  const twice = page(1, "Storage\nold\nStorage\nnew");
  assert.equal(texts([twice], [["Storage", 0, 0, 672]]).got.storage, "Storage\nnew");
  // No matching words: cut at the height instead, and say so.
  const other = texts([page(1, "A\na\nB (cont.)\nb")], [["A", 0, 0, 712], ["Something", 0, 0, 672]]);
  assert.equal(other.got.a, "A\na");
  assert.equal(other.warnings.length, 1);
});

test("finds appendix headings and abstracts that share a line with the text", () => {
  assert.deepEqual(texts([page(1, "5 Conclusion\nwe conclude\nA Proofs\nproof")], [["Conclusion", 0, 0], ["Proofs", 0, 0]]), {
    warnings: [], got: { conclusion: "5 Conclusion\nwe conclude", proofs: "A Proofs\nproof" },
  });
  assert.equal(texts([page(1, "T\nAbstract—We propose x\nI. INTRODUCTION\nhi")], [["Introduction", 0, 0]]).got.abstract, "Abstract—We propose x");
});

test("a chapter called References is kept, and what's left out is listed", () => {
  const pages = [page(1, "Basics\na\nReferences\nb\nInit\nc\nClasses\nd\nIndex\ne")];
  const { got, warnings } = texts(pages, [["Basics", 0, 0], ["References", 0, 0], ["Init", 1, 0], ["Classes", 0, 0], ["Index", 0, 0]]);
  assert.deepEqual(Object.keys(got), ["basics", "references", "references/init", "classes"]);
  assert.match(warnings.join(), /Left out.*: Index$/);
});

test("ordinary lines that say only References or Acknowledgments don't end the section", () => {
  const got = (text: string) => texts([page(1, text)], [["A", 0, 0]]).got.a!;
  assert.match(got("A\nthe server sends\nAcknowledgments\nto the client\nmore"), /more/);
  assert.match(got("A\nsee\nReferences\nare pointers. In 1995 Java kept them\nmore"), /more/);
  assert.equal(got("A\nDone.\nAcknowledgments\nWe thank B."), "A\nDone.");
});

test("keeps the newest version of a paper", () =>
  assert.equal(newestKept(["1.2v5.pdf", "1.2v10.pdf", "1.2v9.pdf", "1.23v11.pdf"], "1.2"), "v10"));

test("a missing heading is reported, and no table of contents is refused", () => {
  assert.equal(split([page(1, "text")], [{ title: "Gone", depth: 0, page: 0, top: null }]).warnings.length, 1);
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
