"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, useAction, useApi } from "@/lib/client";
import type { Source } from "@/lib/types";

export default function Books() {
  const router = useRouter();
  const { data, error, reload } = useApi<{ items: Source[] }>("/sources");
  const action = useAction();
  return (
    <>
      <div className="between">
        <h1>Your reading</h1>
        <button
          className="quiet"
          disabled={action.busy}
          onClick={() => action.run(async () => { await api("/session", "DELETE"); router.push("/login"); })}
        >
          Sign out
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data?.items.length === 0 && <p className="muted">Nothing here yet. Add what you&apos;re reading below.</p>}
      <ul>
        {data?.items.map((s) => (
          <li key={s.id}>
            <Link href={`/sources/${s.id}`}>{s.title}</Link>
            <p className="muted">
              {[s.author, s.current_page ? `Page ${s.current_page}` : "No page saved yet"].filter(Boolean).join(" · ")}
            </p>
          </li>
        ))}
      </ul>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          void action.run(async () => {
            await api("/sources", "POST", { title: f.get("title"), author: f.get("author") || null, type: f.get("type") });
            form.reset();
            await reload();
          });
        }}
      >
        <h2>Add something to read</h2>
        <label>Title<input name="title" required maxLength={300} /></label>
        <div className="row">
          <label>Author (optional)<input name="author" maxLength={300} /></label>
          <label>Type
            <select name="type"><option value="book">Book</option><option value="paper">Paper</option><option value="article">Article</option></select>
          </label>
          <button disabled={action.busy}>Add</button>
        </div>
        {action.error && <p className="error" role="alert">{action.error}</p>}
      </form>
    </>
  );
}
