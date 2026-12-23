import { load, WRITERS, type Passage, type Rating, type Result } from "./types.ts";

const passages = new Map(load<Passage[]>("passages.json", []).map((p) => [p.id, p]));
const ratings = load<Record<string, Rating>>("ratings.json", {});
const all = WRITERS.flatMap((w) => load<Result[]>(`results-${w}.json`, []));
const pct = (n: number, of: number) => (of ? `${n}/${of} (${Math.round((100 * n) / of)}%)` : "-");
const table: Record<string, Record<string, string>> = {};

for (const w of WRITERS) {
  const results = all.filter((r) => r.writer === w);
  const attempts = results.flatMap((r) => r.attempts);
  const kept = results.filter((r) => r.question);
  const mc = kept.filter((r) => r.question!.options);
  const rejectedFor = (kind: string) => attempts.filter((a) => a.rejected?.startsWith(kind)).length;
  const rated = kept.filter((r) => ratings[r.id]).map((r) => ratings[r.id]!);
  table[w] = {
    "Passages that got a question": pct(kept.length, results.length),
    "Passed on first try": pct(results.filter((r) => !r.attempts[0]!.rejected).length, results.length),
    "Drafts passing checks": pct(kept.length, attempts.length),
    "Rejected: bad format": String(rejectedFor("format")),
    "Rejected: bad quote or page": String(rejectedFor("citation")),
    "Rejected: length giveaway": String(rejectedFor("giveaway")),
    "Rejected: checker disagreed": String(rejectedFor("checker")),
    "Rejected: factual problem": String(rejectedFor("audit")),
    "Right answer is the longest": pct(mc.filter((r) => { const o = r.question!.options!; return o.every((x) => x.correct || x.text.length < o.find((y) => y.correct)!.text.length); }).length, mc.length),
    "Median seconds per draft": String(attempts.map((a) => a.seconds).sort((a, b) => a - b)[Math.floor(attempts.length / 2)] ?? "-"),
    "Rated by you": pct(rated.length, kept.length),
    "You said correct": pct(rated.filter((r) => r.correct === "yes").length, rated.length),
    "You'd want in a lesson": pct(rated.filter((r) => r.useful).length, rated.length),
  };
}
const rows = Object.keys(table[WRITERS[0]]!);
console.log(["".padEnd(30), ...WRITERS.map((w) => w.padEnd(14))].join(""));
for (const row of rows) console.log([row.padEnd(30), ...WRITERS.map((w) => table[w]![row]!.padEnd(14))].join(""));

// Which model wrote which question stays hidden until everything is rated.
const kept = all.filter((r) => r.question);
if (kept.length && kept.every((r) => ratings[r.id])) {
  console.log("\nQuestions you marked wrong, unsure, or not useful:");
  for (const r of kept) {
    const x = ratings[r.id]!;
    if (x.correct !== "yes" || !x.useful) console.log(`- [${r.writer}] ${passages.get(r.passageId)!.section}: correct=${x.correct}, useful=${x.useful}${x.comment ? `, "${x.comment}"` : ""}`);
  }
}
