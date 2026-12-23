"use client";
import { useCallback, useEffect, useRef, useState } from "react";

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function explain(res: Response, path: string) {
  if (res.status === 401 && path !== "/session") return "You've been signed out. Sign in again in another tab, then retry here.";
  // Vercel's firewall blocks repeated sign-ins before our API runs.
  if (res.status === 403 && path === "/session") return "Too many sign-in attempts. Wait 5 minutes and try again.";
  // Our API sends `error` as text. Vercel's own errors send an object.
  const error = (await res.json().catch(() => null))?.error;
  return typeof error === "string" ? error : `Something went wrong (${res.status})`;
}

// The website uses the same REST API as any other caller (D39).
export async function api<T = void>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    throw new HttpError(res.status, await explain(res, path));
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

export function useApi<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const loaded = useRef(false);
  const reload = useCallback(
    () =>
      api<T>(path).then(
        (d) => { loaded.current = true; setData(d); setError(""); },
        (e) => {
          // Only leave the page if nothing has loaded yet, so a half-written note is never lost.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          if (e instanceof HttpError && e.status === 401 && !loaded.current) window.location.assign("/login");
          setError(message(e));
        },
      ),
    [path],
  );
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, reload };
}

// Runs a change, blocks double clicks, and keeps the error so typed text is never lost.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await work(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  return { busy, error, run };
}
