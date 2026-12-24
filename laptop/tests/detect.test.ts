import assert from "node:assert/strict";
import { test } from "node:test";
import { readNumbers } from "../src/approve.ts";
import { detect } from "../src/detect.ts";
import type { Page } from "../src/split.ts";

const BODY = "ordinary words that fill the page and make this the most common style by far, ".repeat(4);
/** Each line is [text] for body text, or [text, style]. A style is a font and size, such as "bold@12". */
const doc = (...pages: [string, string?][][]): Page[] =>
  pages.map((lines, i) => ({
    printed: i + 1, pdf: i + 1,
    lines: lines.map(([text, style = "body@10"], n) => ({ text, style, size: Number(style.split("@")[1]), y: 700 - 14 * n })),
  }));
const titles = (pages: Page[]) => detect(pages).outline.map((e) => "  ".repeat(e.depth) + e.title);

test("numbered headings must count up, so table rows and lists are ignored", () => {
  const { outline, warnings } = detect(doc(
    [["My Paper", "bold@16"], ["Abstract", "bold@12"], [BODY], ["1. Introduction", "bold@12"], [BODY], ["34 layers 28.54", "body@8"], ["2. A Long Heading That", "bold@12"], ["Wraps", "bold@12"], [BODY]],
    [["2.1. First", "bold@11"], [BODY], ["2.2. Second", "bold@11"], [BODY], ["1. a list item", "bold@11"], ["3. Results", "bold@12"], [BODY], ["References", "bold@12"], ["A. Proofs", "bold@12"], [BODY]],
  ));
  assert.deepEqual(outline.map((e) => [e.title, e.depth, e.page]), [
    ["Introduction", 0, 0], ["A Long Heading That Wraps", 0, 0], ["First", 1, 1], ["Second", 1, 1], ["Results", 0, 1], ["References", 0, 1], ["Proofs", 0, 1],
  ]);
  assert.deepEqual(warnings, []);
});

test("numbered lines of code don't replace the section numbers", () => {
  const code: [string, string?][] = ["1 Input", "2 for each", "3 update", "4 end", "5 return"].map((t) => [t, "math@11"]);
  const pages = doc([["1 One", "bold@12"], [BODY]], [["2 Two", "bold@12"], [BODY], ...code, [BODY]], [["3 Three", "bold@12"], [BODY]]);
  assert.deepEqual(titles(pages), ["One", "Two", "Three"]);
});

test("footnotes don't replace the section numbers", () => {
  const notes = [1, 2, 3, 4].map((n): [string, string?][] => [[`${n} Heading ${n}`, "bold@12"], [BODY], [`${n * 2 - 1} see one site`, "body@8"], [`${n * 2} see another`, "body@8"]]);
  assert.deepEqual(titles(doc(...notes.slice(0, 3), [[BODY], ["7 see more", "body@8"]])), ["Heading 1", "Heading 2", "Heading 3"]);
});

test("a skipped number is reported", () => {
  const pages = doc([["1 One", "bold@12"], [BODY], ["2 Two", "bold@12"], [BODY], ["3 Three", "bold@12"], ["3.2 Late", "bold@11"], [BODY]]);
  assert.match(detect(pages).warnings.join(), /missing: Late/);
});

const bold = (...lines: string[]) => lines.flatMap((t): [string, string?][] => [[t, "bold@12"], [BODY]]);

test("one stray number doesn't lose the sections after it", () => {
  const want = ["One", "Two", "Three", "Four"];
  for (const stray of ["28.5 top error", "12 Layers", "0.1 dropout"]) {
    assert.deepEqual(titles(doc(bold("1 One", "2 Two", stray), bold("3 Three", "4 Four"))), want, stray);
  }
  assert.deepEqual(titles(doc(bold("1 One", "2 Two", "A Note on Data"), bold("3 Three", "4 Four"))), ["One", "Two", "A Note on Data", "Three", "Four"]);
  assert.deepEqual(titles(doc(bold("1 One", "2 Two"), bold("3 Three", "A Proofs", "B Data"))), ["One", "Two", "Three", "Proofs", "Data"]);
});

test("appendices in the style of subsections are top-level sections", () => {
  const small = (...lines: string[]) => lines.flatMap((t): [string, string?][] => [[t, "bold@11"], [BODY]]);
  assert.deepEqual(titles(doc([...bold("1 One", "2 Two"), ...small("2.1 Sub")], [...bold("3 Three"), ...small("A First", "A.1 Inner", "B Second")])),
    ["One", "Two", "  Sub", "Three", "First", "  Inner", "Second"]);
});

test("appendices spelled out keep their subsections", () =>
  assert.deepEqual(titles(doc(bold("1 One", "2 Two"), [...bold("3 Three", "Appendix A. Data"), ["A.1 First", "bold@11"], [BODY]], bold("Appendix B. More"))),
    ["One", "Two", "Three", "Data", "  First", "More"]));

test("a printed contents page doesn't replace the real headings", () => {
  const contents: [string, string?][] = ["1 One 2", "2 Two 3", "3 Three 4"].map((t) => [t, "bold@12"]);
  const { outline } = detect(doc(contents, bold("1 One"), bold("2 Two"), bold("3 Three")));
  assert.deepEqual(outline.map((e) => [e.title, e.page]), [["One", 1], ["Two", 2], ["Three", 3]]);
});

test("a numbered list doesn't replace large unnumbered headings", () => {
  const chapters = ["Red", "Green", "Blue", "Pink", "Gray"].map((c): [string, string?][] => [[c, "bold@20"], [BODY]]);
  chapters[0]!.push(...bold("1. step one", "2. step two", "3. step three"));
  assert.deepEqual(titles(doc(...chapters)), ["Red", "Green", "Blue", "Pink", "Gray"]);
});

test("the wrapped line of a rejected list item isn't a heading", () =>
  assert.deepEqual(titles(doc(bold("1 One", "2 Two"), [...bold("3 Three"), ["1. a repeated item", "bold@12"], ["that wraps on", "bold@12"], [BODY]])), ["One", "Two", "Three"]));

test("short documents and wrapped headings that start with A", () =>
  assert.deepEqual(titles(doc(
    [["What Makes X", "bold@16"], ["A Good Model", "bold@16"], [BODY], ["Second", "bold@16"], [BODY]], [["Third", "bold@16"], [BODY]],
  )), ["What Makes X A Good Model", "Second", "Third"]));

test("a missed section heading keeps its subsections, with a warning", () => {
  const sub = (t: string): [string, string?][] => [[t, "bold@11"], [BODY]];
  const { outline, warnings } = detect(doc([...bold("1 One", "2 Two"), ...sub("2.1 Aa"), ...sub("3.1 Bb"), ...sub("3.2 Cc")], bold("4 Four")));
  assert.deepEqual(outline.map((e) => e.title), ["One", "Two", "Aa", "Bb", "Cc", "Four"]);
  assert.match(warnings.join(), /Bb, Four/);
});

test("capitals in the body font, with Roman numerals and lettered subsections", () =>
  assert.deepEqual(titles(doc([
    ["I. INTRODUCTION"], [BODY], ["II. METHODS"], [BODY], ["A. Data", "italic@10"], [BODY], ["B. Model", "italic@10"], [BODY],
    ["III. RESULTS"], [BODY], ["CNN RNN MLP"], [BODY], ["A. Speed", "italic@10"], [BODY], ["REFERENCES"], [BODY],
  ])), ["INTRODUCTION", "METHODS", "  Data", "  Model", "RESULTS", "  Speed", "REFERENCES"]));

test("without numbers, larger type makes the levels, and covers and contents pages don't count", () => {
  const chapter = (name: string): [string, string?][] => [["CHAPTER 1", "bold@17"], [name, "bold@25"], [BODY], ["Part of it", "bold@18"], [BODY]];
  assert.deepEqual(titles(doc(
    [["The Book", "bold@60"]], [["One. . . . . . . 1", "bold@25"]], chapter("One"), chapter("A Second"), chapter("Three"),
  )), ["One", "  Part of it", "A Second", "  Part of it", "Three", "  Part of it"]);
});

test("scans and plain text are refused", () => {
  assert.throws(() => detect(doc([["", "body@10"]])), /may be a scan/);
  assert.throws(() => detect(doc([[BODY], [BODY]])), /couldn't be recognised/);
});

test("reads which headings to remove", () => {
  assert.deepEqual([...readNumbers("3, 7-9", 9)!], [3, 7, 8, 9]);
  for (const bad of ["", "x", "0", "10", "9-7", "3,,4"]) assert.equal(readNumbers(bad, 9), null);
});
