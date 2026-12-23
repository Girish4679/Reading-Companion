import { cookies } from "next/headers";
import { z } from "zod";
import { ApiError, isOutage, noContent, outage, readBody, respond } from "@/lib/api";
import { errorFields, log } from "@/lib/log";
import { supabase } from "@/lib/supabase";

const login = z.object({ email: z.email(), password: z.string().min(1).max(200) });

export const POST = (request: Request) =>
  respond(request, async () => {
    const values = await readBody(request, login);
    const { error } = await (await supabase()).auth.signInWithPassword(values);
    if (error?.status === 429) throw new ApiError(429, "Too many attempts. Wait a few minutes and try again.");
    if (error?.code === "invalid_credentials") throw new ApiError(401, "Wrong email or password");
    if (error && isOutage(error)) throw outage(error);
    if (error) throw error;
    log("info", "signed_in", {});
    return noContent();
  });

// Signs out this browser only.
export const DELETE = (request: Request) =>
  respond(request, async () => {
    const { error } = await (await supabase()).auth.signOut({ scope: "local" });
    if (error) {
      // Supabase keeps the cookies when it can't be reached, so remove them here.
      log("error", "sign_out_not_revoked", errorFields(error));
      const store = await cookies();
      for (const { name } of store.getAll()) if (name.startsWith("sb-")) store.delete(name);
    }
    return noContent();
  });
