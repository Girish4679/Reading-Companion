// Local rating page. It never sends the browser anything that identifies the writer.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { load, save, WRITERS, type Passage, type Rating, type Result } from "./types.ts";

const PORT = Number(process.env.PORT ?? 4321);
const passages = new Map(load<Passage[]>("passages.json", []).map((p) => [p.id, p]));

// Sorted by opaque id, which mixes writers and chapters in a fixed order.
const items = WRITERS.flatMap((w) => load<Result[]>(`results-${w}.json`, []))
  .filter((r) => r.question)
  .sort((a, b) => a.id.localeCompare(b.id))
  .map((r) => {
    const p = passages.get(r.passageId)!;
    return { id: r.id, chapter: p.chapter, section: p.section, pages: p.pages, ...r.question! };
  });
const ids = new Set(items.map((i) => i.id));

function parseRating(body: string): { id: string; rating: Rating } | null {
  try {
    const { id, correct, useful, picked, comment } = JSON.parse(body);
    if (!ids.has(id) || !["yes", "no", "unsure"].includes(correct) || typeof useful !== "boolean") return null;
    return { id, rating: { correct, useful, picked: Number.isInteger(picked) ? picked : null, comment: String(comment ?? "").slice(0, 2000) } };
  } catch {
    return null;
  }
}

createServer(async (req, res) => {
  const send = (status: number, type: string, body: string) => res.writeHead(status, { "content-type": type }).end(body);
  // Stops another website from reaching this server through a domain that points at 127.0.0.1.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host ?? "")) return send(403, "text/plain", "Forbidden");
  if (req.method === "GET" && req.url === "/")
    return send(200, "text/html; charset=utf-8", readFileSync(new URL("rate.html", import.meta.url), "utf8"));
  if (req.method === "GET" && req.url === "/items")
    return send(200, "application/json", JSON.stringify({ items, ratings: load("ratings.json", {}) }));
  if (req.method === "POST" && req.url === "/rate" && req.headers["content-type"] === "application/json") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const parsed = parseRating(body);
    if (!parsed) return send(400, "text/plain", "Invalid rating");
    save("ratings.json", { ...load("ratings.json", {}), [parsed.id]: parsed.rating });
    return send(200, "application/json", "{}");
  }
  send(404, "text/plain", "Not found");
}).listen(PORT, "127.0.0.1", () => console.log(`Rate ${items.length} questions at http://localhost:${PORT}`));
