import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// One client per request. It acts as the signed-in user, so row-level security always applies.
export async function supabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in web/.env.local");

  const store = await cookies();
  return createServerClient(url, key, {
    // The browser only talks to our API, so its scripts never need to read the session.
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (all) => all.forEach(({ name, value, options }) => store.set(name, value, options)),
    },
  });
}
