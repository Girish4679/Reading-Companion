// Which reviewer can be trusted? Each gets the same 10 good questions and 10 with a planted mistake.
import { audit, REVIEWERS, solve, type Reviewer } from "./models.ts";
import { BREAKS } from "./review-cases.ts";
import { load, save, type Passage, type Question, type Result } from "./types.ts";

type Verdict = { passageId: string; broken: boolean; mistake: string; caughtBy: "blind answer" | "fact check" | null; reason: string; seconds: number };

const passages = new Map(load<Passage[]>("passages.json", []).map((p) => [p.id, p]));
const accepted = new Map(load<Result[]>("results-haiku.json", []).map((r) => [r.passageId, r.question]));

async function reviewPair(reviewer: Reviewer, { passageId, mistake, apply }: (typeof BREAKS)[number]): Promise<Verdict[]> {
  const p = passages.get(passageId)!;
  const good = accepted.get(passageId)!;
  const bad = apply(good);
  const timed = async <T>(job: () => Promise<T>) => {
    const started = Date.now();
    const value = await job();
    return { value, seconds: Math.round((Date.now() - started) / 1000) };
  };
  // Both copies have the same question and options, so one blind answer serves both.
  const solved = good.options ? await timed(() => solve(p, good, reviewer)) : null;
  const judge = async (q: Question, broken: boolean): Promise<Verdict> => {
    const facts = await timed(() => audit(p, q, reviewer));
    const base = { passageId, broken, mistake: broken ? mistake : "", seconds: facts.seconds + (solved?.seconds ?? 0) };
    if (solved) {
      const s = solved.value;
      if (s.verdict !== "one_answer" || !q.options![s.answer - 1]!.correct) return { ...base, caughtBy: "blind answer", reason: `${s.verdict}, chose option ${s.answer}: ${s.reasoning}` };
    }
    const a = facts.value;
    return { ...base, caughtBy: a.accurate ? null : "fact check", reason: a.problem };
  };
  return [await judge(good, false), await judge(bad, true)];
}

const only = process.argv[2];
for (const reviewer of REVIEWERS.filter((r) => !only || r === only)) {
  const file = `review-${reviewer}.json`;
  const verdicts = load<Verdict[]>(file, []);
  const todo = BREAKS.filter((b) => !verdicts.some((v) => v.passageId === b.passageId)); // resumable
  const worker = async () => {
    for (let b = todo.shift(); b; b = todo.shift()) {
      try {
        verdicts.push(...(await reviewPair(reviewer, b)));
        save(file, verdicts);
      } catch (e) {
        // A reviewer that didn't do its job gets no credit. Nothing is saved, so the next run tries again.
        console.error(reviewer, b.passageId, "NOT REVIEWED:", e instanceof Error ? e.message : e);
        process.exitCode = 1;
      }
    }
  };
  await Promise.all(Array.from({ length: reviewer === "qwen" ? 1 : 4 }, worker));
}

console.log("reviewer  mistakes caught  good ones wrongly rejected  median seconds");
for (const reviewer of REVIEWERS) {
  const v = load<Verdict[]>(`review-${reviewer}.json`, []);
  if (!v.length) continue;
  const bad = v.filter((x) => x.broken), good = v.filter((x) => !x.broken);
  const times = v.map((x) => x.seconds).sort((a, b) => a - b);
  console.log(reviewer.padEnd(10) + `${bad.filter((x) => x.caughtBy).length}/${bad.length}`.padEnd(17) + `${good.filter((x) => x.caughtBy).length}/${good.length}`.padEnd(28) + times[Math.floor(times.length / 2)]);
  for (const x of bad.filter((y) => !y.caughtBy)) console.log(`   missed ${x.passageId}: ${x.mistake}`);
  for (const x of good.filter((y) => y.caughtBy)) console.log(`   rejected good ${x.passageId}: ${x.reason.slice(0, 220)}`);
}
