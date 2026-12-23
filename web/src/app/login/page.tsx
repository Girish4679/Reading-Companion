"use client";
import { useRouter } from "next/navigation";
import { api, useAction } from "@/lib/client";

export default function Login() {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <form
      className="stack narrow"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void run(async () => {
          await api("/session", "POST", { email: f.get("email"), password: f.get("password") });
          router.push("/");
        });
      }}
    >
      <h1>Reading Companion</h1>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button disabled={busy}>Sign in</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
