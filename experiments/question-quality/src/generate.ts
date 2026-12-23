// Each writer gets the same passages, instructions and checks, and up to 3 tries per question.
import { createHash } from "node:crypto";
import { audit, BadReply, solve, write } from "./models.ts";
import { PROMPT_VERSION, writePrompt } from "./prompts.ts";
import { load, save, WRITERS, type Attempt, type Passage, type Question, type Result, type Writer } from "./types.ts";

const MAX_TRIES = 3;
const letters = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/** Is the quote really in the book, on the page it claims? Ignores spacing, punctuation and line breaks. */
export function quoteProblem(p: Passage, { quote, page }: Question["citation"]): string | null {
  const wanted = letters(quote);
  if (wanted.length < 25) return "quote too short to verify";
  const found = p.pages.findIndex((x, i) => {
    const here = letters(x.text);
    const at = (here + letters(p.pages[i + 1]?.text ?? "")).indexOf(wanted);
    return at >= 0 && at < here.length; // may run onto the next page, but must start here
  });
  if (found < 0) return "quote is not in the book";
  const claimed = page.replace(/\D/g, "");
  return p.pages[found]!.page === claimed ? null : `quote is on page ${p.pages[found]!.page}, not ${page}`;
}

/** Models tend to put the right answer in the same place, so the order comes from a hash instead. */
function shuffle(q: Question): Question {
  if (!q.options) return q;
  return { ...q, options: [...q.options].sort((a, b) => hash(q.question + a.text).localeCompare(hash(q.question + b.text))) };
}

async function review(p: Passage, q: Question): Promise<string | null> {
  const quote = quoteProblem(p, q.citation);
  if (quote) return `citation: ${quote}`;
  if (q.options) {
    const longestWrong = Math.max(...q.options.filter((o) => !o.correct).map((o) => o.text.length));
    const right = q.options.find((o) => o.correct)!.text.length;
    if (right > longestWrong) return `giveaway: the correct option is the longest (${right} characters; the longest wrong option has ${longestWrong})`;
    const solved = await solve(p, q);
    if (solved.verdict !== "one_answer") return `checker: ${solved.verdict} - ${solved.reasoning}`;
    if (!q.options[solved.answer - 1]!.correct) return `checker: chose a different answer - ${solved.reasoning}`;
  }
  const facts = await audit(p, q);
  return facts.accurate ? null : `audit: ${facts.problem}`;
}

/** Lets one Qwen draft run at a time, while Claude checks the previous one. */
let gpu: Promise<unknown> = Promise.resolve();
function timedWrite(writer: Writer, p: Passage, last?: { draft: Question; problem: string }) {
  const go = async () => {
    const started = Date.now();
    const seconds = () => Math.round((Date.now() - started) / 1000);
    try {
      return { draft: await write(writer, writePrompt(p, last)), seconds: seconds() };
    } catch (e) {
      if (e instanceof BadReply) return { problem: e.message, seconds: seconds() };
      throw e;
    }
  };
  if (writer === "haiku") return go();
  const turn = gpu.then(go);
  gpu = turn.catch(() => {});
  return turn;
}

async function run(writer: Writer, p: Passage): Promise<Result> {
  const attempts: Attempt[] = [];
  let question: Question | null = null;
  let last: { draft: Question; problem: string } | undefined;
  while (!question && attempts.length < MAX_TRIES) {
    const wrote = await timedWrite(writer, p, last);
    if ("problem" in wrote) {
      attempts.push({ rejected: `format: ${wrote.problem}`, seconds: wrote.seconds });
      continue;
    }
    const draft = shuffle(wrote.draft);
    const rejected = await review(p, draft);
    attempts.push({ rejected, seconds: wrote.seconds, question: draft });
    if (rejected) last = { draft, problem: rejected };
    else question = draft;
  }
  return { id: hash(`${writer}:${p.id}:${PROMPT_VERSION}`).slice(0, 10), writer, passageId: p.id, kind: p.kind, promptVersion: PROMPT_VERSION, attempts, question };
}

const passages = load<Passage[]>("passages.json", []);
const [only, limit] = [process.argv[2], Number(process.argv[3] ?? 99)];
for (const writer of WRITERS.filter((w) => !only || w === only)) {
  const file = `results-${writer}.json`; // one file per writer, so both can run at once
  const results = load<Result[]>(file, []);
  const todo = passages.slice(0, limit).filter((p) => !results.some((r) => r.passageId === p.id && r.promptVersion === PROMPT_VERSION)); // resumable
  const worker = async () => {
    for (let p = todo.shift(); p; p = todo.shift()) {
      let r: Result;
      try {
        r = await run(writer, p);
      } catch (e) {
        // Skip this section and keep going. Nothing is saved for it, so the next run tries it again.
        console.error(writer, p.id, "SKIPPED:", e instanceof Error ? e.message : e);
        process.exitCode = 1;
        continue;
      }
      results.push(r);
      save(file, results);
      console.log(writer, p.id, r.question ? "kept" : "FAILED", `after ${r.attempts.length}`, r.attempts.map((a) => `${a.seconds}s ${a.rejected?.slice(0, 90) ?? "ok"}`).join(" | "));
    }
  };
  await Promise.all(Array.from({ length: writer === "haiku" ? 4 : 2 }, worker));
}
