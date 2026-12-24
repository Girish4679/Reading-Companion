import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

export async function ask(question: string, hidden = false): Promise<string> {
  process.stdout.write(question);
  // When hidden, readline has nowhere to print, so a password never appears on screen.
  const output = hidden ? new Writable({ write: (_c, _e, done) => done() }) : process.stdout;
  const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
  try {
    return await new Promise<string>((resolve, reject) => {
      rl.once("close", () => reject(new Error("Cancelled")));
      rl.once("line", resolve);
    });
  } finally {
    rl.close();
    if (hidden) process.stdout.write("\n");
  }
}

export const main = (work: () => Promise<void>) =>
  work().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    if (e instanceof Error && e.cause) console.error("Cause:", e.cause instanceof Error ? e.cause.message : e.cause);
    process.exitCode = 1;
  });
