"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { api, useAction, useApi } from "@/lib/client";
import type { LogEntry, Note, Section, Source } from "@/lib/types";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Entries are newest first, so the page before this session is on the next entry (D37).
function pagesRead(entry: LogEntry, previous?: LogEntry) {
  if (!previous) return `Page ${entry.page} · starting point`;
  if (entry.page === previous.page) return `Page ${entry.page} · no new pages`;
  if (entry.page < previous.page) return `Page ${entry.page} · moved back`;
  return entry.page === previous.page + 1 ? `Page ${entry.page}` : `Pages ${previous.page + 1}–${entry.page}`;
}

export default function Reading() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const source = useApi<Source>(`/sources/${id}`);
  const log = useApi<{ items: LogEntry[] }>(`/sources/${id}/reading-log`);
  const notes = useApi<{ items: Note[] }>(`/sources/${id}/notes`);
  const sections = useApi<{ items: Section[] }>(`/sources/${id}/sections`);
  const { busy, error, run } = useAction();
  const reloadPages = () => Promise.all([source.reload(), log.reload(), sections.reload()]);
  const entries = log.data?.items ?? [];

  if (source.error && !source.data) return <><Link href="/">← All reading</Link><p className="error" role="alert">{source.error}</p></>;
  if (!source.data) return <p className="muted">Loading…</p>;
  const { title, author, url, version, current_page } = source.data;

  return (
    <>
      <Link href="/">← All reading</Link>
      <div>
        <h1>{title}</h1>
        <p className="muted">{[author, current_page ? `You're on page ${current_page}` : null].filter(Boolean).join(" · ")}</p>
        {url && <a href={url} target="_blank" rel="noreferrer">Open the original{version && ` (${version})`}</a>}
      </div>

      <section>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const page = Number(new FormData(form).get("page"));
            void run(async () => {
              await api(`/sources/${id}/reading-log`, "POST", { page });
              form.reset();
              await reloadPages();
            });
          }}
        >
          <label>{current_page ? "Page you reached" : "Page you're on now"}
            <input name="page" type="number" inputMode="numeric" min={1} max={100000} required />
          </label>
          <button disabled={busy}>Save page</button>
        </form>
        {(error || source.error || log.error) && <p className="error" role="alert">{error || source.error || log.error}</p>}
        {entries.length > 0 && (
          <details>
            <summary>Reading history ({entries.length})</summary>
            <ul>
              {entries.map((entry, i) => (
                <LogRow key={entry.id} entry={entry} label={pagesRead(entry, entries[i + 1])} changed={reloadPages} />
              ))}
            </ul>
          </details>
        )}
      </section>

      {sections.error && <p className="error" role="alert">{sections.error}</p>}
      {!!sections.data?.items.length && (
        <details>
          <summary>Sections ({sections.data.items.filter((s) => s.read).length} of {sections.data.items.length} read)</summary>
          <SectionTree all={sections.data.items} parent={null} />
        </details>
      )}

      <section>
        <h2>Notes</h2>
        <NoteForm
          submit="Add note"
          save={async (values) => { await api(`/sources/${id}/notes`, "POST", values); await notes.reload(); }}
        />
        {notes.error && <p className="error" role="alert">{notes.error}</p>}
        <ul>{notes.data?.items.map((note) => <NoteRow key={note.id} note={note} changed={notes.reload} />)}</ul>
      </section>

      <div>
        <button
          className="quiet"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`Delete "${title}"?`))
              void run(async () => { await api(`/sources/${id}`, "DELETE"); router.push("/"); });
          }}
        >
          Delete this {source.data.type}
        </button>
      </div>
    </>
  );
}

function SectionTree({ all, parent }: { all: Section[]; parent: string | null }) {
  return (
    <ul className="tree">
      {all.filter((s) => s.parent === parent).map((s) => {
        const inside = all.filter((x) => x.key.startsWith(`${s.key}/`));
        const row = <>{s.title} <span className="muted">{s.start_page && `p. ${s.start_page}`}{s.read && " · read"}</span></>;
        if (!inside.length) return <li key={s.key}>{row}</li>;
        const whole = [s, ...inside];
        const read = whole.filter((x) => x.read).length;
        return (
          <li key={s.key}>
            <details>
              <summary>
                {s.title} <span className="muted">{s.start_page && `p. ${s.start_page} · `}{read === whole.length ? "read" : `${read} of ${whole.length} read`}</span>
              </summary>
              <SectionTree all={all} parent={s.key} />
            </details>
          </li>
        );
      })}
    </ul>
  );
}

function LogRow({ entry, label, changed }: { entry: LogEntry; label: string; changed: () => Promise<unknown> }) {
  const [editing, setEditing] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <li>
      {editing ? (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const page = Number(new FormData(e.currentTarget).get("page"));
            void run(async () => { await api(`/reading-log/${entry.id}`, "PATCH", { page }); await changed(); setEditing(false); });
          }}
        >
          <label>Page reached<input name="page" type="number" min={1} max={100000} defaultValue={entry.page} required /></label>
          <button disabled={busy}>Save</button>
          <button type="button" className="quiet" onClick={() => setEditing(false)}>Cancel</button>
        </form>
      ) : (
        <div className="between">
          <div>{label}<p className="muted">{when(entry.created_at)}</p></div>
          <div>
            <button className="quiet" onClick={() => setEditing(true)}>Fix</button>
            <button
              className="quiet"
              disabled={busy}
              onClick={() => {
                if (window.confirm("Remove this entry?"))
                  void run(async () => { await api(`/reading-log/${entry.id}`, "DELETE"); await changed(); });
              }}
            >
              Remove
            </button>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}

function NoteRow({ note, changed }: { note: Note; changed: () => Promise<unknown> }) {
  const [editing, setEditing] = useState(false);
  const { busy, error, run } = useAction();
  if (editing)
    return (
      <li>
        <NoteForm
          note={note}
          submit="Save"
          cancel={() => setEditing(false)}
          save={async (values) => { await api(`/notes/${note.id}`, "PATCH", values); await changed(); setEditing(false); }}
        />
      </li>
    );
  return (
    <li>
      <p className="note">{note.body}</p>
      <div className="between">
        <p className="muted">
          {note.page ? `Page ${note.page} · ` : ""}{when(note.created_at)}
          {note.confusing && <span className="confusing"> · Don&apos;t understand yet</span>}
        </p>
        <div>
          <button className="quiet" onClick={() => setEditing(true)}>Edit</button>
          <button
            className="quiet"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Delete this note?"))
                void run(async () => { await api(`/notes/${note.id}`, "DELETE"); await changed(); });
            }}
          >
            Delete
          </button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}

type NoteValues = { body: string; page: number | null; confusing: boolean };

function NoteForm({ note, submit, save, cancel }: {
  note?: Note; submit: string; save: (values: NoteValues) => Promise<void>; cancel?: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        const values = { body: String(f.get("body")), page: Number(f.get("page")) || null, confusing: f.has("confusing") };
        void run(async () => { await save(values); form.reset(); });
      }}
    >
      <label>Note<textarea name="body" defaultValue={note?.body} maxLength={20000} required /></label>
      <div className="row">
        <label>Page (optional)<input name="page" type="number" inputMode="numeric" min={1} max={100000} defaultValue={note?.page ?? ""} /></label>
        <button disabled={busy}>{submit}</button>
        {cancel && <button type="button" className="quiet" onClick={cancel}>Cancel</button>}
      </div>
      <label className="inline"><input name="confusing" type="checkbox" defaultChecked={note?.confusing} />I don&apos;t understand this yet</label>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
