import "server-only";
import { isAuthRetryableFetchError, type AuthError, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { errorFields, log } from "./log";
import { supabase } from "./supabase";

export class ApiError extends Error {
  constructor(public status: number, message: string, cause?: unknown) {
    super(message, { cause });
  }
}

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export const noContent = () => new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });

// Turns anything thrown into a JSON error. The caller gets a reference; the details stay in the log.
export async function respond(request: Request, work: () => Promise<Response>): Promise<Response> {
  const started = Date.now();
  try {
    return await work();
  } catch (e) {
    const ref = crypto.randomUUID().slice(0, 8);
    const status = e instanceof ApiError ? e.status : 500;
    const where = { ref, method: request.method, path: new URL(request.url).pathname, status, ms: Date.now() - started };
    if (e instanceof ApiError && status < 500) {
      log("warn", "request_refused", { ...where, reason: e.message });
      return json({ error: e.message }, status);
    }
    log("error", "request_failed", { ...where, ...errorFields(e instanceof ApiError ? (e.cause ?? e) : e) });
    return json({ error: `${e instanceof ApiError ? e.message : "Something went wrong"} (ref ${ref})` }, status);
  }
}

// Supabase being down is not the same as being signed out.
export const isOutage = (e: AuthError) => isAuthRetryableFetchError(e) || (e.status ?? 0) >= 500;
export const outage = (e: AuthError) => new ApiError(503, "Sign-in service is unavailable. Try again shortly.", e);

// Next.js passes no params to routes without a dynamic segment, such as /api/sources.
type Context = { params?: Promise<Record<string, string>> };

// Wraps every data endpoint: no valid login, no access.
export const signedIn =
  (work: (db: SupabaseClient, request: Request, id: string) => Promise<Response>) =>
  (request: Request, context: Context) =>
    respond(request, async () => {
      const db = await supabase();
      const { data, error } = await db.auth.getClaims();
      if (error && isOutage(error)) throw outage(error);
      if (error) log("warn", "session_rejected", { ...errorFields(error), stack: undefined });
      if (!data) throw new ApiError(401, "Please sign in");
      const id = (await context.params)?.id ?? "";
      if (id && !z.uuid().safeParse(id).success) throw new ApiError(404, "Not found");
      return work(db, request, id);
    });

export async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  // Requiring JSON stops other sites from submitting plain forms with your cookies.
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new ApiError(415, "Send JSON");
  const parsed = schema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ApiError(400, [issue.path.join("."), issue.message].filter(Boolean).join(": "));
  }
  return parsed.data;
}
