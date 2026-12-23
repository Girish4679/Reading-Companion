# Reading Companion website

Next.js site and REST API, with Supabase for login and data. Design: decisions D36–D40 in
[the decision log](../specs/decisions/decision-log.md).

## Set up
1. Run `npm install`, `npx supabase login`, and `npx supabase link --project-ref <ref>`. Preview the tables with
   `npx supabase db push --dry-run --remote`, then run it without `--dry-run`.
2. Under Authentication, turn off new signups, then add your own user with a password, marked as confirmed.
3. Copy `.env.example` to `.env.local` and fill in the project URL and **publishable** key.
4. Run `npm run dev` and open http://localhost:3000.

On Vercel, set the project's root directory to `web` and add the same two environment variables. Add a Vercel
firewall rate limit on `POST /api/session` too: Supabase limits sign-in attempts by server address, so without it a
stranger could use up your attempts.

Errors are logged as JSON lines. A `ref` shown on screen matches the `ref` in the log.

## Checks
`npm test` runs the real migration in an in-memory Postgres and tests the privacy rules. `npm run test:api` builds the
site and calls every endpoint against a stand-in Supabase. Also `npm run typecheck`,
`npm run lint`, and `npm run build`.

## Where things are
- `src/app/api/`: REST endpoints. Every data endpoint goes through `signedIn` in `src/lib/api.ts`.
- `src/lib/data.ts`: the only module that queries the database.
- `src/app/`: pages, which use the REST API like any other caller.
