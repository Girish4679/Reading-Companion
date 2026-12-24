// Imports a PDF or arXiv link: the text stays in Text/Library, and only the section list goes to the website (D42).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { arxivId, fetchPaper, type Paper } from "./arxiv.ts";
import { ask, main } from "./ask.ts";
import { readPdf } from "./pdf.ts";
import { call } from "./site.ts";
import { split, type Section } from "./split.ts";

type Source = { id: string; title: string; url: string | null };
type Stored = { source_id: string; title: string; url: string | null; version: string | null; file: string; sha256: string; sections: Section[] };

const TEXT = fileURLToPath(new URL("../../Text/", import.meta.url)); // ignored by git
const LIBRARY = join(TEXT, "Library");

async function chooseSource(title: string, sha256: string, paper: Paper | null): Promise<string> {
  const { items } = await call<{ items: Source[] }>("GET", "/sources");
  const before = readdirSync(LIBRARY).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(LIBRARY, f), "utf8")) as Stored);
  const known = items.find((s) => (paper && s.url === paper.url) || before.some((b) => b.sha256 === sha256 && b.source_id === s.id));
  if (known) return known.id;

  if (items.length) {
    console.log("\nWhich reading is this?");
    items.forEach((s, i) => console.log(`  ${i + 1}. ${s.title}`));
    console.log("  0. Add it as a new one");
    const n = Number((await ask("Number: ")).trim() || NaN);
    if (!Number.isInteger(n) || n < 0 || n > items.length) throw new Error("That isn't one of the numbers. Nothing was imported.");
    if (n > 0) return items[n - 1]!.id;
  }
  const name = paper?.title ?? ((await ask(`Title [${title}]: `)).trim() || title);
  const about = paper ? { author: paper.author, url: paper.url, version: paper.version, type: "paper" } : { type: "book" };
  return (await call<Source>("POST", "/sources", { title: name, ...about })).id;
}

await main(async () => {
  const check = process.argv.includes("--check");
  const input = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!input) throw new Error("Usage: npm run import -- <file.pdf or arXiv link> [--check]\n--check shows the sections without saving anything to the website.");

  const link = arxivId(input);
  if (!link && /^https?:/.test(input)) throw new Error("Only arXiv links are supported. Download the PDF and import the file instead.");
  const paper = link ? await fetchPaper(link, join(TEXT, "Papers")) : null;
  // npm runs this inside laptop/, so a relative path is taken from where you typed the command.
  const file = paper?.file ?? resolve(process.env.INIT_CWD ?? ".", input);
  const data = readFileSync(file);
  const sha256 = createHash("sha256").update(data).digest("hex");

  const { title, pages, outline, labelled } = await readPdf(new Uint8Array(data));
  const { sections, warnings } = split(pages, outline);
  if (!sections.length) throw new Error("No sections with readable text were found in this PDF.");
  if (check) {
    for (const s of sections) {
      const words = s.pages.reduce((n, p) => n + p.text.split(/\s+/).length, 0);
      console.log(`${String(s.start_page).padStart(4)}-${String(s.end_page).padEnd(4)} ${String(words).padStart(5)} words  ${"  ".repeat(s.key.split("/").length - 1)}${s.title}`);
    }
  }
  if (!labelled) console.log("This PDF has no page numbers of its own, so PDF pages are used.");
  warnings.forEach((w) => console.log(w));
  console.log(`${sections.length} sections, pages ${sections[0]!.start_page}-${Math.max(...sections.map((s) => s.end_page))}`);
  if (check) return;

  mkdirSync(LIBRARY, { recursive: true });
  const source_id = await chooseSource(title || basename(file, ".pdf"), sha256, paper);
  if (paper) await call("PATCH", `/sources/${source_id}`, { url: paper.url, version: paper.version });
  await call("PUT", `/sources/${source_id}/sections`, { items: sections.map(({ pages: _text, ...pointer }) => pointer) });

  const stored: Stored = { source_id, title: paper?.title ?? title, url: paper?.url ?? null, version: paper?.version ?? null, file, sha256, sections };
  const target = join(LIBRARY, `${source_id}.json`);
  writeFileSync(`${target}.tmp`, JSON.stringify(stored));
  renameSync(`${target}.tmp`, target); // never leaves a half-written file
  console.log("Imported. The text is only on this laptop.");
});
