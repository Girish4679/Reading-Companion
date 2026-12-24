// Fetches a paper from arXiv once and keeps that exact version (D44).
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { save } from "./files.ts";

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

/** The newest version of a paper already in the folder. */
export const newestKept = (files: string[], name: string): string | undefined =>
  files.map((f) => f.match(/^(.+)v(\d+)\.pdf$/)).filter((m) => m?.[1] === name).map((m) => Number(m![2])).sort((a, b) => b - a).map((n) => `v${n}`)[0];

export const paperUrl = (id: string) => `https://arxiv.org/abs/${id}`;

/** `pinned` is the version already imported. Without a version in the link it is kept, so page citations stay correct. */
export async function fetchPaper(input: { id: string; version?: string }, folder: string, pinned?: string | null): Promise<Paper> {
  mkdirSync(folder, { recursive: true });
  const name = input.id.replace("/", "-");
  const wanted = input.version ?? pinned ?? newestKept(readdirSync(folder), name) ?? "";
  const about = parseEntry(await (await get(`https://export.arxiv.org/api/query?id_list=${input.id}${wanted}`)).text());
  const file = join(folder, `${name}${about.version}.pdf`);
  if (!existsSync(file)) {
    await wait(3000); // arXiv asks for at most one request every three seconds
    const data = new Uint8Array(await (await get(`https://arxiv.org/pdf/${input.id}${about.version}`)).arrayBuffer());
    if (new TextDecoder().decode(data.slice(0, 5)) !== "%PDF-") throw new Error("arXiv didn't return a PDF for this paper");
    save(file, data);
  }
  return { ...about, url: paperUrl(input.id), file };
}
