// Cuts the chosen sections out of the book PDF, keeping the printed page number of every page.
import { readFileSync, readdirSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { save, type Kind, type Page, type Passage } from "./types.ts";

// Sections from chapters 1-8 only: the reader is on page 352, and can't judge unread material.
const CHOSEN: [Kind, string][] = [
  ["scenario", "Systems of Record and Derived Data"],
  ["scenario", "Cloud Native System Architecture"],
  ["scenario", "Materializing and Updating Timelines"],
  ["recall", "Average, Median, and Percentiles"],
  ["scenario", "Fault Tolerance"],
  ["scenario", "When to Use Which Model"],
  ["scenario", "Event Sourcing and CQRS"],
  ["recall", "Comparing B-Trees and LSM-Trees"],
  ["scenario", "Column-Oriented Storage"],
  ["scenario", "Avro"],
  ["scenario", "Durable Execution and Workflows"],
  ["recall", "Synchronous Versus Asynchronous Replication"],
  ["scenario", "Problems with Replication Lag"],
  ["scenario", "Geographically Distributed Operation"],
  ["scenario", "Detecting Concurrent Writes"],
  ["recall", "Sharding by Hash of Key"],
  ["scenario", "Global Secondary Indexes"],
  ["scenario", "Snapshot Isolation and Repeatable Read"],
  ["scenario", "Write Skew and Phantoms"],
  ["recall", "Two-Phase Commit"],
  ["open", "Normalization, Denormalization, and Joins"],
  ["open", "Handling Node Outages"],
  ["open", "Single-Leader Versus Leaderless Replication Performance"],
  ["open", "Skewed Workloads and Relieving Hot Spots"],
  ["open", "Serializable Snapshot Isolation"],
];

const books = new URL("../../../Text/Books/", import.meta.url);
const file = readdirSync(books).find((f) => f.endsWith(".pdf"));
if (!file) throw new Error("No PDF found in Text/Books");
const doc = await getDocument({ data: new Uint8Array(readFileSync(new URL(file, books))), verbosity: 0 }).promise;
const labels = (await doc.getPageLabels()) ?? [];

type Entry = { title: string; chapter: string; index: number };
const outline: Entry[] = [];
type Node = Awaited<ReturnType<typeof doc.getOutline>>[number];
async function walk(nodes: Node[], chapter: string): Promise<void> {
  for (const node of nodes) {
    const dest = typeof node.dest === "string" ? await doc.getDestination(node.dest) : node.dest;
    const own = chapter || node.title;
    if (dest) outline.push({ title: node.title, chapter: own, index: await doc.getPageIndex(dest[0]) });
    await walk(node.items, own);
  }
}
await walk(await doc.getOutline(), "");

async function pageText(index: number): Promise<string> {
  const content = await (await doc.getPage(index + 1)).getTextContent();
  const raw = content.items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("");
  return raw
    .split("\n")
    .filter((l) => !/\|\s*\d+\s*$/.test(l) && !/^\s*\d+\s*\|/.test(l)) // running headers and footers
    .join("\n")
    .replace(/\u2010\n/g, ""); // words hyphenated across lines
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Offset of the line (or wrapped pair of lines) that is exactly this heading, or -1. */
function headingAt(text: string, title: string): number {
  const lines = text.split("\n");
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const one = squash(lines[i]!);
    if (one && (one === squash(title) || one + squash(lines[i + 1] ?? "") === squash(title))) return offset;
    offset += lines[i]!.length + 1;
  }
  return -1;
}

const passages: Passage[] = [];
for (const [n, [kind, title]] of CHOSEN.entries()) {
  const at = outline.findIndex((e) => e.title === title);
  const start = outline[at];
  const next = outline[at + 1];
  if (!start || !next) throw new Error(`Section not in outline: ${title}`);
  const pages: Page[] = [];
  for (let i = start.index; i <= next.index; i++) {
    let text = await pageText(i);
    if (i === next.index) {
      const end = headingAt(text, next.title);
      if (end < 0) throw new Error(`Cannot find where "${title}" ends`);
      text = text.slice(0, end);
    }
    if (i === start.index) {
      const begin = headingAt(text, title);
      if (begin < 0) throw new Error(`Cannot find where "${title}" starts`);
      text = text.slice(begin);
    }
    if (text.trim()) pages.push({ page: labels[i] ?? String(i + 1), text: text.trim() });
  }
  passages.push({ id: `p${String(n + 1).padStart(2, "0")}`, chapter: start.chapter, section: title, kind, pages });
}
save("passages.json", passages);
for (const p of passages)
  console.log(p.id, p.kind.padEnd(8), `pp. ${p.pages[0]!.page}-${p.pages.at(-1)!.page}`.padEnd(13), String(p.pages.reduce((n, x) => n + x.text.length, 0)).padStart(6), "chars ", p.section);
