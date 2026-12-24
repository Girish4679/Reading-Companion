// Cuts a document's pages into its own headed sections (D43). No PDF or network code here, so it's easy to test.

/** `printed` is the number on the page itself, or null for pages without one, such as a book's front matter. */
export type Page = { printed: number | null; pdf: number; text: string };
/** One line of the document's built-in table of contents. `page` is a position in the page list. */
export type Entry = { title: string; depth: number; page: number };
export type Section = {
  key: string;
  parent: string | null;
  title: string;
  start_page: number;
  end_page: number;
  pages: Page[];
};

const NOT_FOR_LESSONS =
  /^(cover|copyright|table of contents|contents|preface|foreword|dedication|glossary|index|about the authors?|colophon|references|bibliography|acknowledge?ments?)$/i;
const ENDS_THE_TEXT = /^(references|bibliography|acknowledge?ments?)$/;

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
// "3.2 Attention" and "Chapter 9. Attention" both have the heading "Attention".
const bare = (s: string) => s.trim().replace(/^(chapter\s+\d+[.:]?|part\s+[ivx\d]+[.:]?|\d+(\.\d+)*\.?|[A-Z](\.\d+)*\.?(?=\s+[A-Z]))\s+/i, "");
const slug = (title: string) =>
  title.match(/^chapter \d+/i)?.[0].toLowerCase().replace(" ", "-") ||
  title.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 80) ||
  "section";

/** Where a heading sits on the page. Headings can wrap over up to four lines. Returns -1 if it isn't there. */
function headingAt(text: string, title: string, from: number): number {
  const wanted = squash(bare(title));
  const lines = text.split("\n");
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    if (offset >= from && lines[i]!.trim())
      for (let n = 1; n <= 4; n++) {
        const candidate = lines.slice(i, i + n).join(" ");
        if (squash(bare(candidate)) === wanted || squash(candidate) === squash(title)) return offset;
      }
    offset += lines[i]!.length + 1;
  }
  return -1;
}

/** Removes everything from a "References" heading onward. */
function beforeReferences(pages: Page[]): Page[] {
  for (const [i, page] of pages.entries()) {
    let offset = 0;
    for (const line of page.text.split("\n")) {
      if (ENDS_THE_TEXT.test(squash(bare(line))))
        return [...pages.slice(0, i), { ...page, text: page.text.slice(0, offset) }];
      offset += line.length + 1;
    }
  }
  return pages;
}

export function split(pages: Page[], outline: Entry[]): { sections: Section[]; warnings: string[] } {
  const warnings: string[] = [];
  const first = outline[0];
  if (!first) throw new Error("This PDF has no built-in table of contents, so its sections can't be found. That isn't supported yet.");

  // Papers often leave the abstract out of their table of contents.
  const abstract = pages.slice(0, first.page + 1).findIndex((p) => headingAt(p.text, "Abstract", 0) >= 0);
  const entries = abstract >= 0 && squash(first.title) !== "abstract" ? [{ title: "Abstract", depth: 0, page: abstract }, ...outline] : outline;

  let last = { page: -1, offset: 0 };
  const starts = entries.map(({ title, page }) => {
    const from = page === last.page ? last.offset : 0;
    const found = headingAt(pages[page]!.text, title, from);
    if (found < 0 && pages[page]!.printed && !NOT_FOR_LESSONS.test(bare(title)))
      warnings.push(`Heading not found on page ${pages[page]!.printed}, so its start is approximate: ${title}`);
    return (last = { page, offset: found < 0 ? from : found });
  });

  const sections: Section[] = [];
  const keys = new Set<string>();
  // The section each depth is currently inside. `null` means that branch is skipped.
  const path: (Section | null)[] = [];
  for (const [i, { title, depth }] of entries.entries()) {
    const start = starts[i]!;
    const end = starts[i + 1] ?? { page: pages.length - 1, offset: Infinity };
    path.length = depth;
    const parent = depth ? path[depth - 1] : undefined;
    const printed = pages[start.page]!.printed;
    if (parent === null || printed === null || NOT_FOR_LESSONS.test(bare(title))) {
      path[depth] = null;
      continue;
    }
    const own = pages.slice(start.page, end.page + 1).map((p, n, all) => ({
      ...p,
      text: p.text.slice(n === 0 ? start.offset : 0, n === all.length - 1 ? end.offset : undefined),
    }));
    const text = beforeReferences(own).map((p) => ({ ...p, text: p.text.trim() })).filter((p) => p.text && p.printed);

    const base = (parent ? `${parent.key}/` : "") + slug(title);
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
  return { sections, warnings };
}
