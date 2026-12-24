// Calls the website's REST API as the signed-in user (D46). The session is kept in the macOS Keychain, never in a file.
import { spawnSync } from "node:child_process";

export const SITE = new URL(process.env.READING_COMPANION_URL ?? "https://reading-lessons-companion.vercel.app").origin;
if (!SITE.startsWith("https://") && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(SITE)) throw new Error("READING_COMPANION_URL must use https");

type Jar = Record<string, string>;
const SERVICE = `reading-companion ${SITE}`; // one session per site, so a test site never gets the real one
const security = (args: string[], input?: string) => spawnSync("/usr/bin/security", args, { input, encoding: "utf8" });

function load(): Jar {
  let all = "";
  for (let i = 0; ; i++) {
    const r = security(["find-generic-password", "-s", SERVICE, "-a", String(i), "-w"]);
    if (r.status !== 0) break;
    all += r.stdout.trim();
  }
  if (!all) return {};
  try { return JSON.parse(Buffer.from(all, "base64url").toString()) as Jar; } catch { return {}; }
}

export function forget() {
  for (let i = 0; security(["delete-generic-password", "-s", SERVICE, "-a", String(i)]).status === 0; i++);
}

function store(jar: Jar) {
  forget();
  // Sent through stdin, because other programs can see command arguments. Split up, because `security` limits line length.
  const parts = Buffer.from(JSON.stringify(jar)).toString("base64url").match(/.{1,2000}/g) ?? [];
  security(["-i"], parts.map((p, i) => `add-generic-password -U -s "${SERVICE}" -a ${i} -w ${p}\n`).join(""));
  if (JSON.stringify(load()) !== JSON.stringify(jar)) throw new Error("Couldn't save your session in the macOS Keychain");
}

/** Applies a response's cookies. Supabase replaces the session about once an hour, so each new one must be kept. */
export function withCookies(jar: Jar, setCookies: string[]): Jar {
  const next = { ...jar };
  for (const c of setCookies) {
    const [pair = "", ...attributes] = c.split(";");
    const at = pair.indexOf("=");
    const name = pair.slice(0, at).trim();
    if (attributes.some((a) => /^\s*max-age=0\s*$/i.test(a)) || at === pair.length - 1) delete next[name];
    else next[name] = pair.slice(at + 1);
  }
  return next;
}

export async function call<T = void>(method: string, path: string, body?: unknown): Promise<T> {
  const signingIn = path === "/session";
  const jar = signingIn ? {} : load();
  if (!signingIn && !Object.keys(jar).length) throw new Error("You're not signed in. Run: npm run login");
  let res: Response;
  try {
    res = await fetch(`${SITE}/api${path}`, {
      method,
      redirect: "error", // never carry the session to another address
      signal: AbortSignal.timeout(30_000),
      headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; "), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new Error(`Couldn't reach ${SITE}`, { cause: e });
  }
  const set = res.headers.getSetCookie();
  if (set.length) store(withCookies(jar, set));
  if (res.status === 401 && !signingIn) throw new Error("Your sign-in has ended. Run: npm run login");
  if (!res.ok) {
    const error = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
    throw new Error(typeof error === "string" ? error : `${SITE} answered ${res.status}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}
