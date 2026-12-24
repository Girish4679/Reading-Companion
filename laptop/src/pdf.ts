// Reads a PDF's text, printed page numbers and table of contents.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { withoutHeaders } from "./headers.ts";
import type { Entry, Line, Page } from "./split.ts";

/** Page labels are only useful if their numbers go up. Some PDFs call every page "1". */
export function printedNumbers(labels: string[] | null, count: number): { printed: (number | null)[]; labelled: boolean } {
  const printed = Array.from({ length: count }, (_, i) => (/^[1-9]\d{0,4}$/.test(labels?.[i] ?? "") ? Number(labels![i]) : null));
  const numbers = printed.filter((n) => n !== null);
  const labelled = numbers.length > 0 && numbers.every((n, i) => !i || n > numbers[i - 1]!);
  return { printed: labelled ? printed : printed.map((_, i) => i + 1), labelled };
}

/** Joins words that were split across two lines. */
const joined = (lines: Line[]): Line[] =>
  lines.reduce<Line[]>((all, line) => {
    const before = all.at(-1);
    if (before?.text.endsWith("\u2010")) before.text = before.text.slice(0, -1) + line.text;
    else all.push({ ...line });
    return all;
  }, []);

type Loaded = Awaited<ReturnType<Awaited<ReturnType<typeof getDocument>["promise"]>["getPage"]>>;

/** Real font names, such as "Times-Bold". PDF.js's own ids differ on each page if every page embeds its own fonts. */
async function fontNames(page: Loaded): Promise<(id: string) => string> {
  await page.getOperatorList(); // loads the fonts
  return (id) => {
    const name = page.commonObjs.has(id) ? (page.commonObjs.get(id) as { name?: string }).name : undefined;
    return name?.replace(/^[A-Z]{6}\+/, "") || id;
  };
}

/** Loading fonts is slow, so by default it's only done when the headings have to be detected. */
export async function readPdf(data: Uint8Array, fonts?: boolean): Promise<{ title: string; pages: Page[]; outline: Entry[]; labelled: boolean }> {
  const doc = await getDocument({ data, verbosity: 0, isEvalSupported: false }).promise;
  try {
    const outline: Entry[] = [];
    type Node = Awaited<ReturnType<typeof doc.getOutline>>[number];
    // One broken bookmark shouldn't stop the import, so an unusable target counts as no target.
    const target = async (node: Node): Promise<{ page: number; top: number | null } | null> => {
      try {
        const dest = typeof node.dest === "string" ? await doc.getDestination(node.dest) : node.dest;
        if (!dest) return null;
        const page: unknown = Number.isInteger(dest[0]) ? dest[0] : await doc.getPageIndex(dest[0]);
        if (typeof page !== "number" || page < 0 || page >= doc.numPages) return null;
        const kind = (dest[1] as { name?: string } | undefined)?.name;
        const top: unknown = kind === "XYZ" ? dest[3] : kind === "FitH" || kind === "FitBH" ? dest[2] : null;
        return { page, top: typeof top === "number" ? top : null };
      } catch {
        return null;
      }
    };
    const walk = async (nodes: Node[], depth: number): Promise<void> => {
      for (const node of nodes) {
        // An entry without a name or a page can't become a section, so its children move up a level.
        const at = /[\p{L}\p{N}]/u.test(node.title) ? await target(node) : null;
        if (at) outline.push({ title: node.title, depth, ...at });
        await walk(node.items, at ? depth + 1 : depth);
      }
    };
    await walk((await doc.getOutline()) ?? [], 0);

    const { printed, labelled } = printedNumbers(await doc.getPageLabels(), doc.numPages);
    const sheets: { printed: number | null; lines: Line[] }[] = [];
    for (let i = 0; i < doc.numPages; i++) {
      const sheet = await doc.getPage(i + 1);
      const { items } = await sheet.getTextContent();
      const fontName = (fonts ?? !outline.length) ? await fontNames(sheet) : (id: string) => id;
      const lines: Line[] = [{ text: "", y: null }];
      for (const x of items) {
        if (!("str" in x)) continue;
        const line = lines.at(-1)!;
        line.text += x.str;
        if (x.str.trim()) {
          line.y ??= x.transform[5] as number;
          // Small capitals mix two sizes, so a line counts as its first font at its largest size.
          line.size = Math.max(line.size ?? 0, Math.round(x.height * 10) / 10);
          line.style = `${line.style?.split("@")[0] ?? fontName(x.fontName)}@${line.size}`;
        }
        if (x.hasEOL) lines.push({ text: "", y: null });
      }
      sheets.push({ printed: printed[i]!, lines });
    }
    const pages = withoutHeaders(sheets).map((lines, i) => ({ printed: printed[i]!, pdf: i + 1, lines: joined(lines) }));
    const info = (await doc.getMetadata()).info as { Title?: string };
    return { title: info.Title?.trim() ?? "", pages, outline, labelled };
  } finally {
    await doc.destroy();
  }
}
