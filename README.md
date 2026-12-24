# Reading Companion

A personal web app that turns the technical book you're reading into a short daily lesson, and brings weak
concepts back before you forget them. It starts with *Designing Data-Intensive Applications, 2nd ed.*

## Status

| Milestone | State |
|---|---|
| 0. Question quality test: which AI model writes good enough questions? | Models chosen; human ratings in progress |
| 1. Web app: sign in, save your page, take notes | Built and live |
| 2. Import books and papers | Built, not yet live |
| 3. Daily lesson | Planned |
| 4. Spaced review and streaks | Planned |
| 5. Ask questions about the book | Planned |

Details are in the [roadmap](specs/roadmap.md).

## How it works

**Today:** browser → REST API (Next.js on Vercel) → Supabase (login and Postgres)

- The browser only calls the REST API. It never talks to Supabase directly.
- Every data endpoint checks the login, and Postgres row-level security limits each user to their own rows.
- Each saved page is added to a reading log. The current page is the latest entry.

**Importing:** a command on the owner's laptop splits a PDF or arXiv paper into its own sections. Only section names and
page numbers go to Supabase. The text stays on the laptop.

**Planned for lessons:** a job on the owner's laptop writes and checks lessons ahead of time, then saves them to
Supabase. The website only displays them, so it needs no AI key.

## Tech stack

| Part | Choice |
|---|---|
| Website and API | Next.js 16, React 19, TypeScript |
| Database and login | Supabase (Postgres and Supabase Auth) |
| Input validation | Zod |
| Reading PDFs | PDF.js |
| Hosting | Vercel, deployed from `master` |
| Tests | Node's test runner, with PGlite as an in-memory Postgres |
| Writing questions | Claude Haiku 5.5 |
| Checking questions | Claude Sonnet 5.6 |

The reasons, and the alternatives considered, are in the [decision log](specs/decision-log.md).

## Code structure

```
web/                            The website and REST API
  src/app/                      Pages: sign in, reading list, one book
  src/app/api/                  REST endpoints
  src/lib/api.ts                Login check, request parsing and error responses
  src/lib/data.ts               The only module that queries the database
  src/lib/log.ts                Structured logs without personal data
  src/lib/client.ts             How pages call the API
  supabase/migrations/          Database tables and privacy rules
  tests/                        Database and API tests
laptop/                         Imports PDFs and arXiv papers
experiments/question-quality/   Milestone 0: compares AI models at writing questions
specs/                          Design documents
```

## Run it

You need Node.js 22 or later and a free Supabase project. Follow the setup steps in [web/README.md](web/README.md),
then:

```
cd web
npm run dev
```

To import a book or paper, see [laptop/README.md](laptop/README.md). The question test has [its own README](experiments/question-quality/README.md). Book text is never committed: you
supply your own copy.

## Design documents

- [Architecture](specs/architecture.md): how it fits together today
- [Decision log](specs/decision-log.md): why it is built this way
- [Roadmap](specs/roadmap.md): what comes next
