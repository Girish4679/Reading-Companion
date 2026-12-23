import "server-only";

type Fields = Record<string, string | number | undefined>;

// One JSON line per event, searchable in Vercel's logs. Never pass emails, passwords, tokens, titles or note text.
export const log = (level: "info" | "warn" | "error", event: string, fields: Fields) =>
  console[level](JSON.stringify({ level, event, ...fields }));

// Keeps only the safe parts of an error. Postgres puts the rejected row, such as a note's text, in `details`.
export function errorFields(e: unknown): Fields {
  const { name, code, status, message, stack } = (typeof e === "object" && e ? e : { message: String(e) }) as Record<string, unknown>;
  const text = (v: unknown) => (v === undefined || v === null ? undefined : String(v).slice(0, 2000));
  return { error_name: text(name), error_code: text(code), error_status: text(status), error_message: text(message), stack: text(stack) };
}
