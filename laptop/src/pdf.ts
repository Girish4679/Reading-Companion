// Reads a PDF's text, printed page numbers and table of contents.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Entry, Page } from "./split.ts";

// Running headers and footers, such as "352 | Chapter 9" or "Unreliable Networks | 353".
const RUNNING = /\|\s*\d+\s*$|^\s*\d+\s*\|/;

export async function readPdf(data: Uint8Array): Promise<{ title: string; pages: Page[]; outline: Entry[]; labelled: boolean }> {
  const doc = await getDocument({ data, verbosity: 0, isEvalSupported: false }).promise;
  try {
    const labels = await doc.getPageLabels();
    const numbers = (labels ?? []).filter((l) => /^\d+$/.test(l));
    // Some PDFs carry unusable labels, such as every page being "1". Then the PDF page is the better number.
    const labelled = numbers.length > 0 && new Set(numbers).size === numbers.length;

    const pages: Page[] = [];
    for (let i = 0; i < doc.numPages; i++) {
      const label = labels?.[i] ?? "";
      const printed = !labelled ? i + 1 : /^[1-9]\d*$/.test(label) ? Number(label) : null;
      const { items } = await (await doc.getPage(i + 1)).getTextContent();
      const lines = items.map((x) => ("str" in x ? x.str + (x.hasEOL ? "\n" : "") : "")).join("").split("\n").filter((l) => !RUNNING.test(l));
      while (lines.length && [String(printed), ""].includes(lines.at(-1)!.trim())) lines.pop();
      pages.push({ printed, pdf: i + 1, text: lines.join("\n").replace(/\u2010\n/g, "") }); // words split across lines
    }

    const outline: Entry[] = [];
    type Node = Awaited<ReturnType<typeof doc.getOutline>>[number];
    const walk = async (nodes: Node[], depth: number): Promise<void> => {
      for (const node of nodes) {
        const dest = typeof node.dest === "string" ? await doc.getDestination(node.dest) : node.dest;
        // Without a target page the entry can't be placed, so its children move up a level.
        if (dest) outline.push({ title: node.title, depth, page: await doc.getPageIndex(dest[0]) });
        await walk(node.items, dest ? depth + 1 : depth);
      }
    };
    await walk((await doc.getOutline()) ?? [], 0);
    const info = (await doc.getMetadata()).info as { Title?: string };
    return { title: info.Title?.trim() ?? "", pages, outline, labelled };
  } finally {
    await doc.destroy();
  }
}
