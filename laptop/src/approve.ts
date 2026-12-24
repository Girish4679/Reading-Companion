// Shows detected headings and lets you remove wrong ones before anything is imported.
import { ask } from "./ask.ts";
import { inStep } from "./detect.ts";
import type { Entry, Page } from "./split.ts";

/** Reads "3, 7-9" as 3, 7, 8, 9. Returns null if any part isn't a number on the list. */
export function readNumbers(answer: string, most: number): Set<number> | null {
  const numbers = new Set<number>();
  for (const part of answer.split(",")) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) return null;
    const from = Number(m[1]);
    const to = Number(m[2] ?? m[1]);
    if (from < 1 || to > most || from > to) return null;
    for (let n = from; n <= to; n++) numbers.add(n);
  }
  return numbers;
}

export async function approve(detected: Entry[], pages: Page[]): Promise<Entry[]> {
  console.log("\nThis PDF has no built-in table of contents, so these headings were detected from their style:");
  for (let outline = detected; ; ) {
    outline.forEach((e, i) => console.log(`${String(i + 1).padStart(4)}. ${"  ".repeat(e.depth)}${e.title}  (p. ${pages[e.page]!.printed ?? "-"})`));
    const answer = (await ask("\nType y to use these, n to cancel, or the numbers of any that aren't headings (like 3, 7-9): ")).trim().toLowerCase();
    if (answer === "y" || answer === "yes") return outline;
    if (answer === "n" || answer === "no") throw new Error("Cancelled. Nothing was imported.");
    const wrong = readNumbers(answer, outline.length);
    if (!wrong) console.log("That wasn't y, n or numbers from the list.\n");
    else if (wrong.size === outline.length) throw new Error("That removes every heading. Nothing was imported.");
    // The text under a removed heading joins the section before it.
    else {
      outline = inStep(outline.filter((_, i) => !wrong.has(i + 1)));
      if (wrong.has(1)) console.log(`\nNote: text before "${outline[0]!.title}" will be left out, because no section comes before it.\n`);
    }
  }
}
