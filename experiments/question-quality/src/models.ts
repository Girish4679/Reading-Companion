import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { z } from "zod";
import { auditPrompt, solvePrompt } from "./prompts.ts";
import { logUsage, type Passage, type Question, type Writer } from "./types.ts";

export type Ask = { system: string; user: string; schema: z.ZodType; jsonSchema: object };

/** Sleep, a dropped connection or a usage limit isn't the model's fault, so ask again instead of losing the section. */
async function patiently<T>(job: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await job();
    } catch (e) {
      if (e instanceof BadReply || tries === 6) throw e;
      console.log(`asking again in 30s: ${(e as Error).message.slice(0, 160)}`);
      await new Promise((r) => setTimeout(r, 30_000));
    }
  }
}

export const askClaude = (model: string, ask: Ask) => patiently(() => claudeOnce(model, ask));
export const askQwen = (ask: Ask) => patiently(() => qwenOnce(ask));

/** Runs Claude Code headlessly on this laptop, signed in with the user's own plan. */
function claudeOnce(model: string, ask: Ask): Promise<unknown> {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY; // never bill an API account by accident
  delete env.ANTHROPIC_AUTH_TOKEN;
  const args = ["-p", "--model", model, "--effort", "medium", "--tools", "", "--strict-mcp-config",
    "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence",
    "--system-prompt", ask.system, "--output-format", "json", "--json-schema", JSON.stringify(ask.jsonSchema)];
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: tmpdir(), timeout: 300_000 });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => {
      try {
        const reply = JSON.parse(out);
        if (reply.is_error || !reply.structured_output) throw new Error(String(reply.result ?? reply.subtype));
        logUsage({ model, costUsd: reply.total_cost_usd, input: reply.usage.input_tokens + reply.usage.cache_creation_input_tokens + reply.usage.cache_read_input_tokens, output: reply.usage.output_tokens });
        resolve(reply.structured_output);
      } catch (e) {
        reject(new Error(`claude exited ${code}: ${(e as Error).message} ${err}`.slice(0, 500)));
      }
    });
    child.stdin.end(ask.user);
  });
}

/** Runs Qwen locally through Ollama. */
async function qwenOnce(ask: Ask): Promise<unknown> {
  const res = await fetch("http://127.0.0.1:11434/api/chat", {
    method: "POST",
    signal: AbortSignal.timeout(900_000),
    body: JSON.stringify({
      model: "qwen3.5:9b",
      stream: true, // keeps the connection alive through long thinking
      think: process.env.QWEN_THINK !== "0", // about 5 minutes per draft on a 16 GB M1 Pro, but lessons are written overnight
      format: ask.jsonSchema,
      options: { num_ctx: 16384, num_predict: 12000 },
      messages: [{ role: "system", content: ask.system }, { role: "user", content: ask.user }],
    }),
  });
  if (!res.ok || !res.body) throw new Error(`ollama ${res.status}: ${await res.text()}`);
  let text = "", buffer = "", done = "", thinking = 0;
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk as Uint8Array, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines.filter(Boolean)) {
      const part = JSON.parse(line);
      if (part.error) throw new Error(`ollama: ${part.error}`);
      thinking += part.message?.thinking ? 1 : 0;
      text += part.message?.content ?? "";
      // Ollama's runner can keep generating after the JSON is complete, so stop as soon as it parses.
      if (part.message?.content?.includes("}")) {
        const whole = tryJson(text);
        if (whole) {
          if (process.env.DEBUG) console.log({ thinking });
          return whole; // leaving the loop closes the connection, which stops the model
        }
      }
      if (part.done) done = `${part.done_reason}, ${part.eval_count} tokens`;
    }
  }
  throw new BadReply(`unreadable reply (${done})`);
}

function tryJson(text: string): object | null {
  try {
    return JSON.parse(text) as object;
  } catch {
    return null;
  }
}

/** The model answered, but badly. Counts against the writer; other errors stop the run. */
export class BadReply extends Error {}

export async function write<T>(writer: Writer, ask: Ask & { schema: z.ZodType<T> }): Promise<T> {
  const reply = writer === "haiku" ? await askClaude("claude-haiku-5-5", ask) : await askQwen(ask);
  const parsed = ask.schema.safeParse(reply);
  if (!parsed.success) throw new BadReply(`wrong shape: ${parsed.error.issues[0]?.message}`);
  return parsed.data;
}

export const REVIEWERS = ["sonnet", "haiku", "qwen"] as const;
export type Reviewer = (typeof REVIEWERS)[number];

/** Every check is a fresh conversation, so a reviewer never sees the writer's reasoning. */
async function check<T>(ask: Ask & { schema: z.ZodType<T> }, reviewer: Reviewer = "sonnet"): Promise<T> {
  const reply = reviewer === "qwen" ? await askQwen(ask) : await askClaude(reviewer === "haiku" ? "claude-haiku-5-5" : "claude-sonnet-5-6", ask);
  const parsed = ask.schema.safeParse(reply);
  if (!parsed.success) throw new BadReply(`wrong shape: ${parsed.error.issues[0]?.message}`);
  return parsed.data;
}

const didNotCheck = (problem: string) => /^\W*not verified|no fact-check|fact-check (was )?not completed/i.test(problem);

/** A malformed or skipped check is the checker's failure, not the writer's, so ask again before giving up. */
async function dependable<T>(job: () => Promise<T>, skipped: (reply: T) => boolean = () => false): Promise<T> {
  let why = "";
  for (let i = 0; i < 3; i++) {
    try {
      const reply = await job();
      if (!skipped(reply)) return reply;
      why = "returned without checking";
    } catch (e) {
      if (!(e instanceof BadReply)) throw e;
      why = e.message;
    }
  }
  throw new Error(`checker failed 3 times: ${why}`);
}

export const solve = (p: Passage, q: Question, reviewer?: Reviewer) => dependable(() => check(solvePrompt(p, q), reviewer));
export const audit = (p: Passage, q: Question, reviewer?: Reviewer) =>
  dependable(() => check(auditPrompt(p, q), reviewer), (reply) => didNotCheck(reply.problem));
