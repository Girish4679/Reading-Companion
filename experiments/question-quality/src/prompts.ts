import { z } from "zod";
import type { Kind, Passage, Question } from "./types.ts";

export const PROMPT_VERSION = "v2";

export const passageText = (p: Passage) =>
  `<passage chapter="${p.chapter}" section="${p.section}">\n` +
  p.pages.map((x) => `<page number="${x.page}">\n${x.text}\n</page>`).join("\n") +
  `\n</passage>`;

const obj = (properties: Record<string, object>) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
const str = { type: "string" }, bool = { type: "boolean" };
const citationJson = obj({ quote: str, page: str });
const Citation = z.object({ quote: z.string().min(1), page: z.string().min(1) });

const WRITER = `You write study questions for a software engineer who has read the passage once and is preparing for system design interviews. Good questions make them reason about tradeoffs and apply an idea, not recall wording.

Rules:
- First pick the one idea in the passage most worth remembering in an interview. Avoid trivia, names, dates, and details of figures.
- Everything you write must be supported by the passage. Do not add outside facts, invented numbers, or product claims the passage doesn't make.
- The question must make sense to someone who can't see the passage. Never write "according to the passage" or refer to a figure.
- citation.quote is one or two consecutive sentences copied word for word from the passage that justify the answer. citation.page is the number on the <page> tag containing that quote.
- explanation is two to four plain sentences: why the answer is right, and the tradeoff behind it.`;

const MC = `
- Give exactly 4 options, exactly 1 correct. Wrong options must be tempting: real techniques or common misunderstandings that fail for a specific reason in this situation. No option may be partly right in a way a careful expert could defend.
- Keep all options similar in length, detail and tone, so the right one doesn't stand out. The correct option must not be the longest: put the reasoning in "why", not in the option.
- For each option, "why" says in one sentence why it is right or wrong. Never refer to options by number, letter or position; they will be shuffled.`;

const KIND: Record<Kind, string> = {
  scenario: `${MC}\n- Write a scenario question: two to four sentences describing a concrete system and the problem or requirement it faces, then ask for the best choice, the likely cause, or the consequence.`,
  recall: `${MC}\n- Write a direct question that checks whether the reader understands the core concept itself, in one or two sentences, without a scenario.`,
  open: `
- Write an open-ended interview question: a short concrete situation, then ask what they would choose and what they give up. It should take three to five minutes to answer in a paragraph.
- key_points lists the 3 to 5 distinct points a strong answer covers, each one sentence and each supported by the passage. Include the main tradeoff.`,
};

const mcJson = obj({
  key_idea: str, question: str,
  options: { type: "array", minItems: 4, maxItems: 4, items: obj({ text: str, correct: bool, why: str }) },
  explanation: str, citation: citationJson,
});
const openJson = obj({
  key_idea: str, question: str,
  key_points: { type: "array", minItems: 3, maxItems: 5, items: str },
  explanation: str, citation: citationJson,
});
const base = { key_idea: z.string().min(1), question: z.string().min(1), explanation: z.string().min(1), citation: Citation };
const Mc = z.object({ ...base,
  options: z.array(z.object({ text: z.string().min(1), correct: z.boolean(), why: z.string().min(1) })).length(4)
    .refine((o) => o.filter((x) => x.correct).length === 1, "needs exactly one correct option"),
});
const Open = z.object({ ...base, key_points: z.array(z.string().min(1)).min(3).max(5) });

/** On a retry the writer sees why its last draft was rejected. */
export const writePrompt = (p: Passage, last?: { draft: Question; problem: string }) => ({
  system: WRITER + KIND[p.kind],
  user: `${passageText(p)}\n\nWrite one ${p.kind === "open" ? "open-ended" : `${p.kind} multiple-choice`} question about this passage.` +
    (last ? `\n\nYour previous draft was rejected.\n<draft>${JSON.stringify(last.draft)}</draft>\n<problem>${last.problem}</problem>\nFix the problem, or write a different question.` : ""),
  schema: (p.kind === "open" ? Open : Mc) as z.ZodType<Question>,
  jsonSchema: withPages(p.kind === "open" ? openJson : mcJson, p),
});

/** Only lets the model cite pages that are in the passage. */
function withPages(schema: typeof mcJson, p: Passage): object {
  const citation = obj({ quote: str, page: { type: "string", enum: p.pages.map((x) => x.page) } });
  return { ...schema, properties: { ...schema.properties, citation } };
}

/** Blind: the checker answers without seeing which option the writer marked correct. */
export const solvePrompt = (p: Passage, q: Question) => ({
  system: `Answer a multiple-choice question using only the passage. Judge each option on its own. If the passage doesn't settle the question, or more than one option could be defended by a careful expert, say so instead of guessing.`,
  user: `${passageText(p)}\n\n<question>${q.question}</question>\n${q.options!.map((o, i) => `<option number="${i + 1}">${o.text}</option>`).join("\n")}`,
  schema: z.object({ reasoning: z.string(), verdict: z.enum(["one_answer", "several_defensible", "not_settled_by_passage"]), answer: z.number().int().min(1).max(4) }),
  jsonSchema: obj({ reasoning: str, verdict: { type: "string", enum: ["one_answer", "several_defensible", "not_settled_by_passage"] }, answer: { type: "integer", enum: [1, 2, 3, 4] } }),
});

export const auditPrompt = (p: Passage, q: Question) => ({
  system: `You are fact-checking a study question before a student sees it. Compare every statement in it with the passage: the question's premise, the marked answer, each reason, the explanation, and any key points. Report a problem only if something is factually wrong, contradicts the passage, states something important the passage doesn't support, or the quote doesn't support the answer. Don't report style, difficulty or wording preferences.`,
  user: `${passageText(p)}\n\n<item>${JSON.stringify(q, null, 1)}</item>`,
  schema: z.object({ reasoning: z.string(), accurate: z.boolean(), problem: z.string() }),
  jsonSchema: obj({ reasoning: str, accurate: bool, problem: { type: "string", description: "One sentence, or empty if accurate" } }),
});
