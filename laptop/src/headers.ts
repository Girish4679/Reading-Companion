// Removes page headers, footers and page numbers, which would otherwise end up in the middle of sentences.
import type { Line } from "./split.ts";

type Sheet = { printed: number | null; lines: Line[] };

const NUMBER = /^(\d+)(?=\s|\||$)|(?:^|\s|\|)(\d+)$/;
const parts = (text: string) => {
  const t = text.trim().replace(/\s+/g, " ");
  const m = t.match(NUMBER);
  return { t, n: m ? Number(m[1] ?? m[2]) : null, rest: t.replace(NUMBER, "").replace(/^[\s|]+|[\s|]+$/g, ""), bar: /^\d+ ?\||\| ?\d+$/.test(t) };
};

function isRunning(sheets: Sheet[], i: number, line: Line, edge: "top" | "bottom"): boolean {
  const { t, n, rest, bar } = parts(line.text);
  const { printed, lines } = sheets[i]!;
  if (n !== null && n === printed && (bar || !rest)) return true;

  // Left and right pages often differ, so compare with up to two pages away.
  const near = (d: number) => {
    const filled = sheets[i + d]?.lines.filter((l) => l.text.trim()) ?? [];
    const other = edge === "top" ? filled[0] : filled.at(-1);
    return other && parts(other.text);
  };
  // A page number goes up by one per page, whatever the numbering starts at.
  if (n !== null && [-2, -1, 1, 2].some((d) => {
    const o = near(d);
    return o && o.n === n + d && ((bar && o.bar) || (!rest && !o.rest) || (rest.length > 3 && rest === o.rest));
  })) return true;

  // A repeated line is a header. Its first appearance may be the real heading, unless the heading is also further down.
  if (!/\p{L}{3}/u.test(t)) return false;
  if ([-2, -1].some((d) => near(d)?.t === t)) return true;
  return [1, 2].some((d) => near(d)?.t === t) && lines.filter((l) => l.text.trim().replace(/\s+/g, " ") === t).length > 1;
}

export function withoutHeaders(sheets: Sheet[]): Line[][] {
  return sheets.map(({ lines }, i) => {
    const filled = lines.filter((l) => l.text.trim());
    const drop = new Set<Line>();
    if (filled[0] && isRunning(sheets, i, filled[0], "top")) drop.add(filled[0]);
    if (filled.length > 1 && isRunning(sheets, i, filled.at(-1)!, "bottom")) drop.add(filled.at(-1)!);
    return lines.filter((l) => !drop.has(l));
  });
}
