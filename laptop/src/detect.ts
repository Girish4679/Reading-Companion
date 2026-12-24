// Finds headings by their style and numbering, for PDFs without a built-in table of contents (D47).
import type { Entry, Line, Page } from "./split.ts";

/**
 * One printed line that might be a heading, with any lines it wraps onto. `at` is its place among all candidates.
 * `number` is its place in the numbering, such as [3, 2] for "3.2". `loose` marks "A Title", which may not be a number.
 */
type Candidate = {
  at: number; page: number; line: number; end: number; y: number | null; size: number; style: string;
  text: string; title: string; number: number[] | null; loose: boolean;
};
type Numbering = "decimal" | "roman" | "none";
type Found = Candidate & { depth: number };
type Result = { found: Found[]; warnings: string[] };

const LONGEST = 150; // characters
const letterCount = (s: string) => s.match(/\p{L}/gu)?.length ?? 0;
const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10 };
const roman = (s: string) => [...s].reduce((sum, c, i, all) => sum + (ROMAN[c]! < (ROMAN[all[i + 1] ?? ""] ?? 0) ? -1 : 1) * ROMAN[c]!, 0);
const letter = (c: string) => c.charCodeAt(0) - 64;
const APPENDIX = 1000; // appendix A comes after every numbered section
const pagesOf = (list: Candidate[]) => new Set(list.map((c) => c.page)).size;

function readNumber(text: string, kind: Numbering): Pick<Candidate, "title" | "number" | "loose"> | null {
  if (kind === "none") return null;
  if (kind === "roman") {
    const m = text.match(/^([IVX]+)\.\s*(.+)$/);
    if (m) return { number: [roman(m[1]!)], title: m[2]!, loose: false };
    // "A. Background" doesn't repeat the number of the section it's in.
    const sub = text.match(/^([A-H])\.\s+(.+)$/);
    return sub && { number: [0, letter(sub[1]!)], title: sub[2]!, loose: false };
  }
  const m = text.match(/^appendix\s+([A-Z])[.:]?\s+(\S.*)$/i) ?? text.match(/^(\d{1,2}(?:\.\d{1,2})*)\.?\s+(\S.*)$/) ?? text.match(/^([A-Z](?:\.\d{1,2})+)\.?\s+(\S.*)$/) ?? text.match(/^([A-Z])[.:]?\s+(\S.*)$/);
  if (!m || !/^[\p{L}“"‘'(\d]/u.test(m[2]!)) return null;
  const number = m[1]!.split(".").map((p, i) => (i === 0 && /[A-Z]/i.test(p) ? APPENDIX + letter(p.toUpperCase()) : Number(p)));
  return { number, title: m[2]!, loose: /^[A-Z]\s/.test(text) };
}

// Rows of a printed contents page, and a "CHAPTER 1" label above the real title.
const NOT_A_HEADING = /(\.\s?){4}|^(chapter|part)\s+[\divx]+$/i;
// Ordinary text in capitals, such as labels in a figure, isn't a heading.
const USUAL = /^(abstract|references|bibliography|acknowledge?ments?|appendix|appendices|conclusions?)\b/i;
const CAPITALS = "^";
/** All capitals in the body font are a style of their own. That's how some papers print headings. */
const styleOf = (line: Line, body: string) =>
  line.style !== body ? line.style : letterCount(line.text) > 1 && line.text === line.text.toUpperCase() ? body + CAPITALS : undefined;

function collect(pages: Page[], kind: Numbering, body: string, smallest: number): Candidate[] {
  const all: Candidate[] = [];
  for (const [page, { lines }] of pages.entries()) {
    // Lines that a longer heading has already used.
    let used = 0;
    for (const [i, line] of lines.entries()) {
      const style = styleOf(line, body);
      const text = line.text.trim();
      if (i < used || !style || line.size! < smallest || text.length > LONGEST || NOT_A_HEADING.test(text)) continue;
      const read = readNumber(text, kind);
      if (letterCount(read?.title ?? text) < 2) continue;
      let rest = "";
      let end = i + 1;
      // A long heading continues on the next lines, in the same style and close together.
      for (; end < i + 4; end++) {
        const next = lines[end];
        const above = lines[end - 1]!;
        if (!next || styleOf(next, body) !== style || readNumber(next.text.trim(), kind)) break;
        if (next.y === null || above.y === null || above.y - next.y <= 0 || above.y - next.y > line.size! * 1.6) break;
        rest += ` ${next.text.trim()}`;
      }
      used = end;
      if (text.length + rest.length > LONGEST) continue;
      all.push({
        at: all.length, page, line: i, end, y: line.y, size: line.size!, style,
        text: text + rest, title: (read?.title ?? text) + rest, number: read?.number ?? null, loose: read?.loose ?? false,
      });
    }
  }
  return all;
}

function byStyle(list: Candidate[]): Candidate[][] {
  const groups = new Map<string, Candidate[]>();
  for (const c of list) groups.set(c.style, [...(groups.get(c.style) ?? []), c]);
  return [...groups.values()];
}

const SKIPPED = 0.9; // a missing number costs almost as much as finding a heading gains

/** How many numbers are missing between two headings of one level, or null if `b` can't come after `a`. */
function missing(a: number[], b: number[]): number | null {
  const last = b.at(-1)!;
  const [up, from] = [b.at(-2), a.at(-2)];
  if (up !== from) return up! > from! ? last : null; // the parent itself is missing too
  if (last > APPENDIX && a.at(-1)! < APPENDIX) return last - APPENDIX - 1;
  return last > a.at(-1)! ? last - a.at(-1)! - 1 : null;
}

/**
 * The best sequence that counts up, looking at the whole list at once. One stray number can't end it early.
 * On a tie the later line wins, because a printed contents page comes before the real headings.
 */
function chain(list: Candidate[], before: number[]): { picked: Candidate[]; score: number } {
  const best: { score: number; from: number }[] = [];
  for (const [i, c] of list.entries()) {
    const start = missing(before, c.number!);
    let score = start === null ? -Infinity : 1 - SKIPPED * start;
    let from = -1;
    for (let j = 0; j < i; j++) {
      const gap = missing(list[j]!.number!, c.number!);
      if (gap === null) continue;
      const next = best[j]!.score + 1 - SKIPPED * gap;
      if (next >= score) [score, from] = [next, j];
    }
    best.push({ score, from });
  }
  const score = Math.max(0, ...best.map((b) => b.score));
  const picked: Candidate[] = [];
  if (score > 0) for (let i = best.findLastIndex((b) => b.score === score); i >= 0; i = best[i]!.from) picked.unshift(list[i]!);
  return { picked, score };
}

function byNumber(pages: Page[], kind: Numbering, body: string, bodySize: number): Result {
  // Footnotes count up through the whole document, but headings are never smaller than the body text.
  const all = collect(pages, kind, body, bodySize);
  // The top level is the style that counts up over the most pages. The lines of a code listing are all on one page.
  const [top] = byStyle(all.filter((c) => c.number?.length === 1))
    .map((group) => chain(group, [0]).picked)
    .filter((picked) => picked.length >= 3)
    .sort((a, b) => pagesOf(b) - pagesOf(a) || b[0]!.size - a[0]!.size || b.length - a.length);
  if (!top) return { found: [], warnings: [] };
  const { style } = top[0]!;
  const main = top.at(-1)!;
  if (main.number![0]! < APPENDIX && kind === "decimal") {
    // Some papers print their appendix headings in the style of subsections. One "A" could be a word, so it takes A and B.
    const subsections = new Set(all.filter((c) => c.number?.length === 2).map((c) => c.style));
    const [appendix] = byStyle(all.filter((c) => c.at > main.at && c.number?.length === 1 && c.number[0]! > APPENDIX && subsections.has(c.style)))
      .map((group) => chain(group, [APPENDIX]).picked)
      .sort((a, b) => b.length - a.length);
    if (appendix && appendix.length >= 2) top.push(...appendix);
  }

  const found: Found[] = top.map((c) => ({ ...c, depth: 0 }));
  for (const depth of [1, 2]) {
    // Subsections must sit between their own section and the next one.
    const above = found.filter((c) => c.number).sort((a, b) => a.at - b.at);
    const level = all.filter((c) => c.number?.length === depth + 1);
    const filled = byStyle(level).map((group) => {
      const parts = above.map((parent, i) => {
        const until = above[i + 1];
        const inside = group.filter((c) => c.at > parent.at && c.at < (until?.at ?? Infinity));
        if (kind === "roman") return chain(inside.map((c) => ({ ...c, number: [parent.number![0]!, c.number![1]!] })), [parent.number![0]!, 0]);
        // If a section heading was missed, its subsections still have a place before the next section.
        const own = inside.filter(({ number }) => {
          const up = number!.slice(0, -1);
          const same = up.every((n, k) => n === (parent.number![k] ?? 0));
          return same || (depth === 1 && up[0]! > parent.number![0]! && up[0]! < (until?.number![0] ?? parent.number![0]! + 2));
        });
        return parent.number!.length === depth ? chain(own, [...parent.number!, 0]) : { picked: [], score: 0 };
      });
      return { picked: parts.flatMap((p) => p.picked), score: parts.reduce((sum, p) => sum + p.score, 0) };
    });
    const [best] = filled.sort((a, b) => b.score - a.score);
    found.push(...(best?.picked ?? []).map((c) => ({ ...c, depth })));
  }

  // Unnumbered headings in the same style, such as "References". "A Note on Data" may have looked like appendix A.
  const taken = new Set(found.map((c) => c.at));
  for (const c of all)
    if (!taken.has(c.at) && (!c.number || c.loose) && c.style === style && c.at > top[0]!.at && letterCount(c.text) > 3)
      if (!style.endsWith(CAPITALS) || USUAL.test(c.text)) found.push({ ...c, title: c.text, number: null, depth: 0 });
  found.sort((a, b) => a.at - b.at);

  // With only one lettered heading, it isn't clear that the letter is a number, so keep it in the title.
  const lettered = top.filter((c) => c.number![0]! > APPENDIX);
  if (lettered.length === 1 && lettered[0]!.loose) found.find((c) => c.at === lettered[0]!.at)!.title = lettered[0]!.text;

  const gaps: string[] = [];
  const last: number[][] = [[0]];
  for (const { number, title } of found) {
    if (!number) continue;
    const level = number.length - 1;
    if (missing(last[level] ?? [...number.slice(0, -1), 0], number)) gaps.push(title);
    last.length = level;
    last[level] = number;
    last[level + 1] = [...number, 0];
  }
  return { found, warnings: gaps.length ? [`Numbers were skipped before these, so a heading may be missing: ${gaps.join(", ")}`] : [] };
}

/** Without numbers, headings are the short lines in type larger than the body text. The largest size is the top level. */
function bySize(pages: Page[], body: string, bodySize: number): Result {
  const large = collect(pages, "none", body, bodySize * 1.1);
  // Grouped by size alone, because one heading can mix fonts. Sizes on only a page or two belong to the cover.
  const enough = Math.min(3, Math.ceil(pages.length / 2));
  const sizes = [...new Set(large.map((c) => c.size))].sort((a, b) => b - a);
  const levels = sizes.filter((size) => {
    const group = large.filter((c) => c.size === size);
    return group.length > 1 && pagesOf(group) >= enough;
  }).slice(0, 3);
  const found = large.filter((c) => levels.includes(c.size)).map((c) => ({ ...c, depth: levels.indexOf(c.size) }));
  const rare = large.filter((c) => c.at > (found[0]?.at ?? Infinity) && c.size > levels.at(-1)! && !levels.includes(c.size));
  const warnings = rare.length ? [`Large text that wasn't treated as a heading: ${rare.slice(0, 5).map((c) => c.text).join(", ")}${rare.length > 5 ? `, and ${rare.length - 5} more` : ""}`] : [];
  return { found, warnings };
}

/** Keeps levels in step, so a subsection is never more than one level below the heading before it. */
export function inStep(entries: Entry[]): Entry[] {
  const open: number[] = [];
  return entries.map((e) => {
    while (open.length && open.at(-1)! >= e.depth) open.pop();
    open.push(e.depth);
    return { ...e, depth: open.length - 1 };
  });
}

export function detect(pages: Page[]): { outline: Entry[]; warnings: string[] } {
  const amount = new Map<string, { chars: number; size: number }>();
  for (const { style, size, text } of pages.flatMap((p) => p.lines))
    if (style) amount.set(style, { chars: (amount.get(style)?.chars ?? 0) + text.length, size: size! });
  const [body, about] = [...amount].sort((a, b) => b[1].chars - a[1].chars)[0] ?? [];
  if (!body || !about || about.chars < 200) throw new Error("This PDF has almost no readable text. It may be a scan, which isn't supported yet.");

  const decimal = byNumber(pages, "decimal", body, about.size);
  const romans = byNumber(pages, "roman", body, about.size);
  const numbered = romans.found.length > decimal.found.length ? romans : decimal;
  const sized = bySize(pages, body, about.size);
  // A numbered list inside a chapter covers few pages, and is smaller than the chapter headings.
  const justAList = pagesOf(sized.found) > 2 * pagesOf(numbered.found) && (sized.found[0]?.size ?? 0) > (numbered.found[0]?.size ?? 0);
  const { found, warnings } = numbered.found.length && !justAList ? numbered : sized;
  if (found.length < 2) throw new Error("This PDF has no built-in table of contents, and its headings couldn't be recognised.");
  return { outline: inStep(found.map(({ title, depth, page, y }) => ({ title, depth, page, top: y }))), warnings };
}
