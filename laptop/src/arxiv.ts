// Fetches a paper from arXiv once and keeps that exact version (D44).
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

export type Paper = { title: string; author: string; url: string; version: string; file: string };

/** Accepts arxiv.org links to the abstract or PDF. Returns null for anything else. */
export function arxivId(input: string): { id: string; version?: string } | null {
  const m = input.match(/^https?:\/\/(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf|html)\/((?:\d{4}\.\d{4,5})|(?:[a-z-]+(?:\.[A-Z]{2})?\/\d{7}))(v\d+)?(?:\.pdf)?\/?(?:[?#].*)?$/);
  return m ? { id: m[1]!, version: m[2] } : null;
}

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

export function parseEntry(xml: string): { title: string; author: string; version: string } {
  const entry = xml.match(/<entry>([\s\S]*?)<\/entry>/)?.[1] ?? "";
  const title = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1];
  const version = entry.match(/<id>[^<]*(v\d+)<\/id>/)?.[1];
  if (!title || !version) throw new Error("arXiv has no paper with that link");
  const names = [...entry.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => decode(m[1]!));
  return { title: decode(title), author: names.length > 3 ? `${names[0]} et al.` : names.join(", "), version };
}

async function get(url: string): Promise<Response> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`arXiv answered ${res.status}. Try again in a few minutes.`);
  return res;
}

export async function fetchPaper(input: { id: string; version?: string }, folder: string): Promise<Paper> {
  mkdirSync(folder, { recursive: true });
  const name = input.id.replace("/", "-");
  // Without a version in the link, keep the copy we already have, so page citations stay correct.
  const kept = readdirSync(folder).map((f) => f.match(/^(.+)(v\d+)\.pdf$/)).find((m) => m?.[1] === name)?.[2];
  const wanted = input.version ?? kept ?? "";
  const about = parseEntry(await (await get(`https://export.arxiv.org/api/query?id_list=${input.id}${wanted}`)).text());
  const file = join(folder, `${name}${about.version}.pdf`);
  if (!existsSync(file)) {
    await wait(3000); // arXiv asks for at most one request every three seconds
    const data = new Uint8Array(await (await get(`https://arxiv.org/pdf/${input.id}${about.version}`)).arrayBuffer());
    if (new TextDecoder().decode(data.slice(0, 5)) !== "%PDF-") throw new Error("arXiv didn't return a PDF for this paper");
    writeFileSync(file, data);
  }
  return { ...about, url: `https://arxiv.org/abs/${input.id}`, file };
}
