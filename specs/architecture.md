# Architecture

How the system fits together today. The reasons are in the [decision log](decision-log.md) (D-numbers). Updated with
each milestone; last updated 2026-12-23, with Milestone 2b.

## Today

```mermaid
flowchart LR
  B[Browser] -->|REST| F[Vercel firewall]
  F --> A[Next.js REST API]
  A -->|as the signed-in user| S[(Supabase: login and Postgres)]
  P[PDF or arXiv link] --> I[Importer on the laptop]
  I -->|section list only| F
  I --> T[(Full text on the laptop)]
```

### What happens on a request
1. The browser calls an endpoint under `/api`. It never talks to Supabase directly (D39).
2. For sign-in, the firewall blocks an address after 10 attempts in 5 minutes. Supabase would otherwise count
   everyone's attempts against the server's address.
3. The API checks the session, which is kept in a cookie that page scripts can't read.
4. It checks the input, then queries the database as the signed-in user, never with an administrator key.
5. Postgres row-level security returns only that user's rows, even if our code forgets a filter (D36).

### Data

| Table | Holds | Worth knowing |
|---|---|---|
| `sources` | Books, papers and articles, with an optional link and version | Can't be deleted while it has notes or reading history |
| `reading_log` | One row per saved page | The latest row is the current page. Ranges come from the difference between rows (D37) |
| `notes` | Text, optional page, "I don't understand this yet" | The marker will steer later lessons (D38) |
| `sections` | Title, parent, order and printed pages of each section | No text. Replaced as a whole on each import (D43) |

Every row has a `user_id`. A note or log entry can only point to a book with the same owner. The tables and rules are
in [the migrations](../web/supabase/migrations/).

### What happens on an import
1. The importer in [`laptop/`](../laptop/) reads the PDF's text, page numbers and table of contents. For an arXiv
   link, it downloads the PDF first and keeps that version (D44).
2. If the PDF has no table of contents, it detects headings from their style and numbering, and the owner approves the
   list (D47).
3. It cuts the text at each heading, using the height the table of contents points to when there is one. It drops page
   headers, reference lists, and front and back matter, and says what it left out or couldn't place.
4. It sends the section list to the REST API, signed in as the user (D46). Postgres replaces the old list, link and
   version in one transaction, so a failed import leaves the old ones in place.
5. It saves the full text in `Text/Library/`, which git ignores. Importing again updates the same reading.

A section counts as read once the saved page is past its last page (D45).

### When something fails
- An unexpected error shows a short reference on screen that matches one JSON line in the server log. Logs never
  contain emails, passwords, titles or note text.
- If Supabase is unreachable, the API says so instead of treating the user as signed out.
- A failed save keeps the typed text on screen.

## Planned: lessons

```mermaid
flowchart LR
  T[Section text on the laptop] --> W[Haiku writes] --> C[Code checks] --> R[Sonnet checks] --> S[(Supabase)] --> V[Website shows the lesson]
```

A job on the owner's laptop does everything before Supabase, a few days ahead (D30, D34). The checks exist and were
tested in [the question quality test](../experiments/question-quality/). The job itself isn't built.
