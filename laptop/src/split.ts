// Cuts a document's pages into its own headed sections (D43). No PDF or network code here, so it's easy to test.

/** `y` is the height on the page, if known. PDF heights count up from the bottom. `style` is the font and size. */
export type Line = { text: string; y: number | null; style?: string; size?: number };
/** `printed` is the number on the page itself, or null for pages without one, such as a book's front matter. */
export type Page = { printed: number | null; pdf: number; lines: Line[] };
/** One entry of the document's built-in table of contents: its position in the page list, and its height on that page. */
export type Entry = { title: string; depth: number; page: number; top: number | null };
export type Section = {
  key: string;
  parent: string | null;
  title: string;
  start_page: number;
  end_page: number;
  pages: { printed: number; pdf: number; text: string }[];
};

const NOT_FOR_LESSONS =
  /^(cover|copyright|table of contents|contents|preface|foreword|dedication|glossary|index|about the authors?|colophon|references|bibliography|acknowledge?ments?)$/i;

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const letters = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "");
// "3.2 Attention", "A.1 Attention", "IV. Attention" and "Chapter 9. Attention" all have the heading "Attention".
const bare = (s: string) =>
  s.trim().replace(/^(chapter\s+\d+[.:]?|part\s+[ivx\d]+[.:]?|appendix\s+[a-z][.:]?|\d+(\.\d+)*\.?|[a-z]((\.\d+)+\.?|\.)|[ivx]+\.)\s+/i, "");
const slug = (title: string) =>
  title.match(/^chapter \d+/i)?.[0].toLowerCase().replace(" ", "-") ||
  title.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 80) ||
  "section";

/** A line that could be a heading. `exact` means its capitals match too, so it's unlikely to be ordinary text. */
type Match = { line: number; end: number; exact: boolean; numbered: boolean; y: number | null };

/** Headings can wrap over up to four lines. */
function headings(lines: Line[], title: string): Match[] {
  const wanted = letters(bare(title));
  return lines.flatMap((first, line) => {
    if (!first.text.trim()) return [];
    for (let n = 1; n <= 4 && line + n <= lines.length; n++) {
      const text = lines.slice(line, line + n).map((l) => l.text).join(" ").trim();
      const name = letters(bare(text));
      // LaTeX prints appendix headings as "A Proofs", with no dot after the letter.
      const appendix = letters(text.replace(/^[A-Z]\s+/, "")) === wanted;
      if (name.toLowerCase() !== wanted.toLowerCase() && squash(text) !== squash(title) && !appendix) continue;
      const exact = appendix || name === wanted || name === name.toUpperCase() || letters(text) === letters(title);
      return [{ line, end: line + n, exact, numbered: bare(text) !== text && letters(text) !== letters(title), y: first.y }];
    }
    return [];
  });
}

const CLOSE = 60; // about four lines of text

/** Picks the match at the height the table of contents points to. Without a height, it goes by capitals and order. */
function pick(matches: Match[], top: number | null, after: number, taken: Set<number>): Match | undefined {
  const free = matches.filter((m) => !taken.has(m.line));
  if (top !== null) {
    const distance = (m: Match) => (m.y === null ? Infinity : Math.abs(m.y - top));
    const [nearest] = [...free].sort((a, b) => distance(a) - distance(b));
    if (nearest && distance(nearest) <= CLOSE) return { ...nearest, exact: true };
  }
  // "1. Reliability" may be a list item, so a line without the extra number comes first.
  const ranked = free.sort((a, b) => Number(b.exact) - Number(a.exact) || Number(a.numbered) - Number(b.numbered) || a.line - b.line);
  return ranked.find((m) => m.exact && m.line >= after) ?? ranked[0];
}

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/** Finds a "References" or "Acknowledgments" heading. A wrapped sentence can leave either word alone on a line. */
function endOfText(lines: Line[], nextPage: Line[]): number {
  return lines.findIndex(({ text }, i) => {
    const name = bare(text).replace(/\s/g, "");
    const rest = [...lines.slice(i + 1), ...nextPage].map((l) => l.text).filter((t) => t.trim());
    if (/^(References|REFERENCES|Bibliography|BIBLIOGRAPHY)$/.test(name)) {
      const following = rest.join("\n").slice(0, 1500);
      return !following || /^\s*\[[\w+-]+\]/m.test(following) || count(following, /\b(19|20)\d\d[a-z]?\b/g) >= 3;
    }
    if (/^(Acknowledge?ments?|ACKNOWLEDGE?MENTS?)$/.test(name)) {
      const before = lines.slice(0, i).findLast((l) => l.text.trim())?.text.trim() ?? "";
      return (!before || /[.!?:)\]”"]$/.test(before)) && /^\s*[\p{Lu}[]/u.test(rest[0] ?? "A");
    }
    return false;
  });
}

type Place = { page: number; line: number };
const order = (a: Place, b: Place) => a.page - b.page || a.line - b.line;

export function split(pages: Page[], outline: Entry[]): { sections: Section[]; warnings: string[] } {
  const warnings: string[] = [];
  if (!outline.length) throw new Error("There are no headings to split this PDF by.");

  let last: Place = { page: -1, line: 0 };
  const taken = new Map<number, Set<number>>();
  const placed = outline.map((entry) => {
    const { title, page, top } = entry;
    const { lines, printed } = pages[page]!;
    const used = taken.get(page) ?? new Set();
    taken.set(page, used);
    const after = page === last.page ? last.line : 0;
    const match = pick(headings(lines, title), top, after, used);
    if (match) used.add(match.line);
    // With no matching words, the height alone still gives a good place to cut.
    const below = top === null ? -1 : lines.findIndex((l) => l.y !== null && l.y <= top);
    const line = match?.line ?? Math.max(after, below);
    if (!match?.exact && printed && !NOT_FOR_LESSONS.test(bare(title)))
      warnings.push(`Heading not clearly found on page ${printed}, so its start is approximate: ${title}`);
    last = { page, line: match?.end ?? line };
    return { title, depth: entry.depth, page, line };
  });

  // Papers often leave the abstract out of their table of contents.
  if (!placed.some((e) => squash(bare(e.title)) === "abstract")) {
    const until = Math.max(placed[0]!.page, placed[1]?.page ?? 0);
    for (let page = 0; page <= until; page++) {
      // Some papers start the text on the same line: "Abstract—We propose".
      const line = pages[page]!.lines.findIndex((l) => /^\s*(A\s?bstract|A\s?BSTRACT)\s*([—–:.-].*)?$/.test(l.text));
      if (line < 0) continue;
      const at = placed.findIndex((e) => order(e, { page, line }) > 0);
      if (at >= 0) placed.splice(at, 0, { title: "Abstract", depth: placed[at]!.depth, page, line });
      break;
    }
  }

  // A section ends at the next heading in the text, even if the table of contents is in another order.
  const inText = [...placed].sort(order);
  const ends = new Map(inText.map((e, i) => [e, inText[i + 1] ?? { page: pages.length - 1, line: Infinity }]));

  const numbered = pages.findIndex((p) => p.printed);
  const isExtra = (e: { title: string }) => NOT_FOR_LESSONS.test(bare(e.title));
  const sections: Section[] = [];
  const leftOut: string[] = [];
  const keys = new Set<string>();
  // The section each depth is inside: undefined at the top level, null when that whole branch is skipped.
  const path: (Section | null | undefined)[] = [];
  for (const [i, entry] of placed.entries()) {
    const { title, depth } = entry;
    const end = ends.get(entry)!;
    path.length = depth;
    const parent = depth ? path[depth - 1] : undefined;
    const { printed } = pages[entry.page]!;
    if (parent === null) {
      path[depth] = null;
      continue;
    }
    if (isExtra(entry)) {
      // A chapter in the middle of a book can be called "References" too. It has subsections, and chapters on both sides.
      const hasChildren = (placed[i + 1]?.depth ?? 0) > depth;
      const isChapter = hasChildren && sections.length > 0 && placed.slice(i + 1).some((e) => e.depth <= depth && !isExtra(e));
      if (!isChapter) {
        path[depth] = null;
        if (printed) leftOut.push(title.trim());
        continue;
      }
    }
    if (printed === null) {
      // Only this entry can't be cited. Its children may still be on numbered pages.
      path[depth] = parent;
      if (entry.page > numbered) warnings.push(`Skipped, because its page has no number: ${title}`);
      continue;
    }

    const own = pages.slice(entry.page, end.page + 1).map((p, n, all) => ({
      ...p,
      lines: p.lines.slice(n === 0 ? entry.line : 0, n === all.length - 1 ? end.line : undefined),
    }));
    const text: Section["pages"] = [];
    for (const [n, p] of own.entries()) {
      // The section's own first line is its heading, even if it's called "References".
      const skip = n === 0 ? 1 : 0;
      const stop = endOfText(p.lines.slice(skip), own[n + 1]?.lines ?? []);
      const lines = stop < 0 ? p.lines : p.lines.slice(0, stop + skip);
      const joined = lines.map((l) => l.text).join("\n").trim();
      if (joined && p.printed) text.push({ printed: p.printed, pdf: p.pdf, text: joined });
      if (stop >= 0) break;
    }

    // The website accepts keys of up to 500 characters.
    const base = `${parent ? `${parent.key}/` : ""}${slug(title)}`.slice(0, 490);
    let key = base;
    for (let n = 2; keys.has(key); n++) key = `${base}-${n}`;
    keys.add(key);
    const section: Section = {
      key,
      parent: parent?.key ?? null,
      title: title.trim().replace(/\s+/g, " ").slice(0, 300),
      start_page: printed,
      end_page: text.at(-1)?.printed ?? printed,
      pages: text,
    };
    path[depth] = section;
    sections.push(section);
  }
  if (leftOut.length) warnings.push(`Left out, because they aren't lesson material: ${leftOut.join(", ")}`);
  return { sections, warnings };
}
