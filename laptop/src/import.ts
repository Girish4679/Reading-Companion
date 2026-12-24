// Imports a PDF or arXiv link: the text stays in Text/Library, and only the section list goes to the website (D42).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { arxivId, fetchPaper, paperUrl } from "./arxiv.ts";
import { ask, main } from "./ask.ts";
import { save } from "./files.ts";
import { readPdf } from "./pdf.ts";
import { call } from "./site.ts";
import { approve } from "./approve.ts";
import { detect } from "./detect.ts";
import { split, type Section } from "./split.ts";

type Origin = { url: string | null; version: string | null };
type Source = Origin & { id: string; title: string };
type Stored = Origin & { source_id: string; title: string; file: string; sha256: string; sections: Section[] };

const TEXT = fileURLToPath(new URL("../../Text/", import.meta.url)); // ignored by git
const LIBRARY = join(TEXT, "Library");
const MOST_SECTIONS = 1000; // the website's limit

function library(): Stored[] {
  mkdirSync(LIBRARY, { recursive: true });
  return readdirSync(LIBRARY).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(LIBRARY, f), "utf8")) as Stored);
}

const keep = (stored: Stored) => save(join(LIBRARY, `${stored.source_id}.json`), JSON.stringify(stored));

async function choose(sources: Source[]): Promise<Source | undefined> {
  if (!sources.length) return undefined;
  console.log("\nWhich reading is this?");
  sources.forEach((s, i) => console.log(`  ${i + 1}. ${s.title}`));
  console.log("  0. Add it as a new one");
  const answer = (await ask("Number: ")).trim();
  if (!/^\d+$/.test(answer) || Number(answer) > sources.length) throw new Error("That isn't one of the numbers. Nothing was imported.");
  return sources[Number(answer) - 1];
}

await main(async () => {
  const check = process.argv.includes("--check");
  const input = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!input) throw new Error("Usage: npm run import -- <file.pdf or arXiv link> [--check]\n--check shows the sections without saving anything to the website.");
  const link = arxivId(input);
  if (!link && /^https?:/.test(input)) throw new Error("Only arXiv links are supported. Download the PDF and import the file instead.");

  const before = library();
  const sources = check ? [] : (await call<{ items: Source[] }>("GET", "/sources")).items;
  const linked = link && (sources.find((s) => s.url === paperUrl(link.id)) ?? before.find((b) => b.url === paperUrl(link.id)));
  const paper = link ? await fetchPaper(link, join(TEXT, "Papers"), linked?.version) : null;
  // npm runs this inside laptop/, so a relative path is taken from where you typed the command.
  const file = paper?.file ?? resolve(process.env.INIT_CWD ?? ".", input);
  const data = readFileSync(file);
  const sha256 = createHash("sha256").update(data).digest("hex");

  const { title: found, pages, outline: builtIn, labelled } = await readPdf(new Uint8Array(data));
  // Detected headings are a guess, so nothing is imported until you've looked at them.
  let outline = builtIn;
  if (!builtIn.length) {
    const detected = detect(pages);
    detected.warnings.forEach((w) => console.log(w));
    outline = check ? detected.outline : await approve(detected.outline, pages);
  }
  const { sections, warnings } = split(pages, outline);
  if (check && !builtIn.length) console.log("No built-in table of contents. These headings were detected:");
  if (check) {
    for (const s of sections) {
      const words = s.pages.reduce((n, p) => n + p.text.split(/\s+/).length, 0);
      console.log(`${String(s.start_page).padStart(4)}-${String(s.end_page).padEnd(4)} ${String(words).padStart(5)} words  ${"  ".repeat(s.key.split("/").length - 1)}${s.title}`);
    }
  }
  if (!labelled) console.log("This PDF has no page numbers of its own, so PDF pages are used.");
  warnings.forEach((w) => console.log(w));
  // Checked before anything is saved, so a PDF the website would refuse changes nothing.
  if (!sections.some((s) => s.pages.length)) throw new Error("No sections with readable text were found in this PDF.");
  if (sections.length > MOST_SECTIONS) throw new Error(`This PDF has ${sections.length} sections. The most the website accepts is ${MOST_SECTIONS}.`);
  console.log(`${sections.length} sections, pages ${sections[0]!.start_page}-${Math.max(...sections.map((s) => s.end_page))}`);
  if (check) return;

  const same = before.filter((b) => b.sha256 === sha256);
  let source = sources.find((s) => (paper ? s.url === paper.url : same.some((b) => b.source_id === s.id))) ?? (await choose(sources));
  let origin: Origin = { url: paper?.url ?? null, version: paper?.version ?? null };
  const record = (id: string, title: string) => keep({ source_id: id, title, ...origin, file, sha256, sections });

  if (!source) {
    const fallback = (found || basename(file, ".pdf")).slice(0, 300);
    const title = paper?.title ?? ((await ask(`Title [${fallback}]: `)).trim() || fallback);
    source = await call<Source>("POST", "/sources", { title, ...origin, type: paper ? "paper" : "book", ...(paper && { author: paper.author }) });
    record(source.id, title); // if the next step fails, running this again finds the same reading
  } else if (!paper && source.url) {
    // The page numbers must belong to the version that the reading links to.
    const { id, url, version } = source;
    const known = same.some((b) => b.source_id === id && b.url === url && b.version === version);
    if (known || /^y(es)?$/i.test((await ask(`"${source.title}" links to ${url}${version ? ` (${version})` : ""}. Is this file exactly that? If not, the link is removed. [y/N]: `)).trim()))
      origin = { url, version };
  }
  await call("PUT", `/sources/${source.id}/sections`, { items: sections.map(({ pages: _text, ...pointer }) => pointer), origin });
  record(source.id, source.title);
  console.log("Imported. The text is only on this laptop.");
});
