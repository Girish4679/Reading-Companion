import { appendFileSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";

export type Page = { page: string; text: string };
export type Kind = "scenario" | "recall" | "open";
export type Passage = { id: string; chapter: string; section: string; kind: Kind; pages: Page[] };

export type Option = { text: string; correct: boolean; why: string };
export type Citation = { quote: string; page: string };
export type Question = {
  key_idea: string;
  question: string;
  options?: Option[]; // multiple choice
  key_points?: string[]; // open-ended
  explanation: string;
  citation: Citation;
};

export const WRITERS = ["haiku", "qwen"] as const;
export type Writer = (typeof WRITERS)[number];

export type Attempt = { rejected: string | null; seconds: number; question?: Question };
export type Result = {
  id: string; // opaque, so the rating page can't reveal the writer
  writer: Writer;
  passageId: string;
  kind: Kind;
  promptVersion: string;
  attempts: Attempt[];
  question: Question | null; // null when every attempt was rejected
};

export type Rating = { correct: "yes" | "no" | "unsure"; useful: boolean; picked: number | null; comment: string };

const dir = process.env.DATA_DIR ? new URL(`file://${process.env.DATA_DIR}/`) : new URL("../data/", import.meta.url);
export function load<T>(name: string, fallback: T): T {
  const file = new URL(name, dir);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : fallback;
}
export function save(name: string, value: unknown): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL(name, dir), JSON.stringify(value, null, 2));
}
/** What each Claude call would cost at API list prices. On a Claude plan it uses plan limits instead. */
export function logUsage(entry: { model: string; costUsd: number; input: number; output: number }): void {
  mkdirSync(dir, { recursive: true });
  appendFileSync(new URL("usage.jsonl", dir), JSON.stringify(entry) + "\n");
}
