# Decision Log

Every significant decision, in order, with its reasons. Replaced decisions stay, with a **Status** line pointing to
what replaced them. An entry without one is current. For how the system fits together today, read
[architecture.md](architecture.md).

"HLD" is the original project plan, a local command-line tool. It was removed in D41 and is still in git history.

Legend: **[C]** confirmed by user · **[R]** my recommendation, accepted · **[A]** working assumption.

---

### D1 — Design for multiple sources now, implement incrementally **[C]**
**Status:** Partly replaced by D20 (which file types come first).  
Introduce the `Source` / `Locator` / `LearningSession` abstractions from day one, but build
only the physical-book (scanned PDF) and Markdown/text adapters in the MVP. PDFs-from-file,
web articles, and docs come later.
**Why:** The user wants to extend the project later (system-design material, docs, other books)
without a schema/interface rewrite. Low added cost now; avoids a painful migration.
**Supersedes:** The HLD's single-`books`-table model (HLD §4). Adopts the HLD appendix's
generalized `sources` direction.

### D2 — Ingest the full book text **[C]**
**Status:** Current, except that the book is not a scan (D19).  
The system will ingest the book's text, mapped to page numbers, rather than relying only on
manually typed excerpts.
**Why:** The user wants the tool to "already know the concepts up to page N" and to produce
page-cited explanations. That is impossible from manual notes alone.
**Supersedes:** The HLD's founding premise of a text-free, physical-only workflow (HLD §3, line 49).

### D3 — Legitimate copy only; user supplies the file **[C]**
**Status:** Current, except that the book is not a scan (D19).  
The book is the user's own legally-owned copy (physical 2nd edition, which they scanned to PDF).
The tool ingests a file the user provides; it never downloads or fetches book text from the internet.
**Why:** Copyright. We will not source pirated text. BYO-copy also fits the adapter model cleanly.

### D4 — Source is a scanned PDF; OCR quality is a known risk **[C/A]**
**Status:** Replaced by D19.  
The user scanned their physical copy, so the input is images requiring OCR.
**Why / caveat:** OCR text and page mapping will have errors that bound citation accuracy.
Treated as a known risk to mitigate, not a blocker. **[A]** that the scan is one PDF covering the book with recoverable page boundaries.

### D5 — Retrieval starts simple (Option A), embeddings deferred **[C]**
**Status:** Current. See also D29.  
MVP uses structured text chunks + per-chapter concept lists queried with ordinary SQL and
page-range filters. Semantic/embedding retrieval is deferred to a later phase and added only
if `explain` demonstrably fails to find the right passages.
**Why:** Learning outcomes come from the workflow (recall, review), not retrieval sophistication.
Start cheap and simple; keep the chunk/locator model embedding-ready.

### D6 — Eager parse, lazy concept surfacing, user edits win **[C]**
**Status:** To be revisited in milestone 3.  
Parse and chunk the whole PDF once at import (cheap, no model). Extract/surface *concepts* only
up to the user's current page, extracting further on demand if they jump ahead. User edits to a
concept always override regenerated values.
**Why:** Avoids spoilers from unread chapters; spreads model cost over the reading habit;
keeps the user in control (HLD principle: user-controlled).

### D7 — Two review streams **[C]**
**Status:** Partly replaced by D28. To be settled in milestone 4.  
Review supports a **cumulative** stream (everything read so far) and a **chapter-scoped** stream.

### D8 — Explanations must cite page/section **[C]**
Every AI explanation cites the page(s)/section(s) its claims are grounded in. Ungrounded output
is flagged. This is both an evidence-based UX requirement and the ground truth for evaluation.

### D9 — AI is optional; the core works offline **[C, from HLD]**
**Status:** Replaced by D25, except that saving progress must never depend on AI.  
Progress tracking, saving, resuming, notes, and review scheduling must work with no API key and
no network. Only explain/recap/quiz/concept-extraction call a model.

### D10 — AI adapter logs outbound context **[R]**
**Status:** To be revisited in milestone 3.  
"Local-first" means data is stored locally; it does not mean processing is local. Every model call
logs exactly what context (book passages, notes) was sent, so the user can see what left their machine.

### D11 — Design for a later hosted migration **[C]**
**Status:** Replaced by D25.  
The MVP is local-first (single user, single machine). The architecture must not foreclose a later
move to a hosted deployment (e.g. Vercel + a managed Postgres-class DB). Persistence and config are
kept behind interfaces so the storage backend can change without rewriting features.

### D12 — No sync in the MVP **[A]**
**Status:** Replaced by D25.  
Single machine, no multi-device sync, until the hosted migration. Correct me if you expect sync sooner.

---

*The following resolve the discovery open questions (OQ1–OQ6).*

### D13 — No-key behavior: skip gracefully **[C]** (OQ1)
**Status:** Replaced by D30: the website makes no AI calls.  
When no API key is configured, AI commands skip the AI step with a clear message and exit 0, still
performing their non-AI part. Core commands are unaffected. Common response shape = `AIResult`.

### D14 — OCR: Tesseract, lightest config **[C]** (OQ2)
**Status:** Replaced by D19. No image-to-text is needed.  
Use Tesseract in its lightest viable configuration. Known caveat: the input is a scanned (image) PDF,
so OCR error depends on scan quality — not error-free. Keep confidence-flagging + printed-page display
so text can be verified against paper. Calibrate on a sample page if scans prove noisy.

### D15 — Canonical locator = printed page number **[C]** (OQ3)
**Status:** Current, except the offset detection (D19).  
Trust the book's printed page numbers. Printed page is canonical for display and citation; PDF page
index is internal, with a stored offset.

### D16 — Concept granularity: section-level default **[C]** (OQ4)
Section-level concepts by default; users may add finer-grained concepts.

### D17 — Quiz grading: self-grade in MVP **[C]** (OQ5)
User self-grades recall (correct/partial/incorrect) after seeing the cited passage. Model-assisted
grading deferred to Next.

### D18 — Hosted target: multi-user, Vercel + Supabase **[C]** (OQ6)
**Status:** Partly replaced by D23 and D25: hosting came first. Multiple users remain a later goal.  
Plan the hosted deployment for multiple users on Vercel + Supabase (Postgres), which adds auth and
per-user data partitioning. Remains a stretch deliverable; MVP only keeps the interfaces open for it.
Raises two later questions: which login provider to use (settled in D36), and whether book text can be stored on a
shared server for copyright reasons (milestone 2).

---

*Added 2026-12-22, after inspecting the actual book file.*

### D19 — The DDIA source is a purchased ebook with real text **[C]**
The file is a typeset PDF the user bought, not a scan. It has extractable text, printed page labels,
and a chapter outline.
**Why it matters:** Ingestion reads text, page numbers, and chapters directly instead of guessing them.
**Supersedes:** The "scanned copy" premise in D2–D4, and the offset detection in D15. Printed page
stays canonical. The rest of D3 stands: the user supplies legitimate files, and the tool never fetches book text.

### D20 — Expected inputs are text PDFs and `.txt` files **[C]**
Books, research papers, and articles from X, none of which should need OCR.
**Supersedes:** The deferral of text PDFs to post-MVP in D1.

### D21 — Handwritten notes are P1, after the core milestones **[C]**
The user has handwritten notes as scanned PDF images to upload later. This is the only use case for
image-to-text. The tool choice is open: D14 chose Tesseract for printed pages, not handwriting.

### D22 — The daily lesson is the heart of the product **[C]**
A short daily lesson built from what the user has already read: mostly multiple choice, plus one or
two open-ended questions. Bookmarking and notes support it.
**Why:** The goal is to make what was read stick. Modeled on Devmaxx's loop, but personalized to the
user's own reading, with spaced review.

### D23 — Web interface hosted on Vercel, not a CLI **[C]**
**Why:** Easier to read, more intuitive, and more enjoyable to learn with than terminal commands.
**Supersedes:** The CLI as the interface, and the "no web dashboard" non-goal. It also brings hosting
forward from a stretch goal (D11, D18). Storage and language were settled in D25 and D26.

### D24 — Choose the lesson model by field test: Haiku 5.5 vs. a local Qwen 3 **[C]**
**Status:** Replaced by D33 and D34.  
Run the same passages through both and compare question quality before committing.
**Why:** The product depends on the questions being strong and useful.

### D25 — Hosted Postgres on Supabase from the start **[C]**
**Why:** Vercel does not persist files written by the app, so a SQLite file would not survive. Starting
on SQLite would mean building storage twice.
**Cost accepted:** No offline use, a login is required, and data sits with a third party.
**Supersedes:** Local-first storage and the offline guarantee (D9, D11, D12). Saving progress must
still never depend on an AI call.

### D26 — TypeScript with Next.js for frontend and backend **[C]**
**Why:** The app is mostly interface plus waiting on the database and AI, so one language and one
deployment matter more than raw speed. A browser interface needs JavaScript or TypeScript anyway.
**Considered:** Python (best PDF and AI tools, but usually a second codebase), Java (most setup, no
benefit at one user), Rust (speed that would not be noticeable here).
**Fallback:** A small Python import script writing to the same database, if papers extract badly or
handwriting must be processed locally.
**Supersedes:** Python, Typer, Pydantic, and pytest as the core stack.

### D27 — Question quality pipeline **[C]**
Find the key idea → write the question with an explanation and page citation → a second AI call answers
from the passage alone, and disagreement discards the question → the user can flag bad questions, which
become test cases.
**Why:** Nobody edits the generated lessons, so quality needs its own checks.

### D28 — Daily concept selection is weighted, not random **[C]**
Mostly weak or overdue concepts, plus one random pick, all from material already read.
**Why:** Pure randomness ignores what is being forgotten.

### D29 — Vector search is postponed until open-ended questions about the book **[C]**
**Why:** Lessons already know which pages were read, so they need no search. Compare it with keyword
search when milestone 5 is reached.

### D30 — No paid AI: the laptop writes lessons, the website displays them **[C]**
**Status:** Current, except the local-model option (D34).  
Lessons are generated on the user's laptop and saved to Supabase. The Vercel site only reads them, so
it needs no AI key. The laptop uses the user's Claude plan through Claude Code, or a local model.
**Why:** The user will not pay for an API, and a Pro plan includes no API credits. Lessons are written
ahead of time, so nothing has to be generated while the user is on the site.
**Cost accepted:** New lessons need the laptop to be on. Open-ended answers are self-graded first.
**Limit:** Serving other users would require an API key under Anthropic's terms.

### D31 — Question style and quality bar **[C]**
Mostly scenario and tradeoff questions aimed at system design interviews, with one or two open-ended
questions ending each lesson. At least 95% must be factually accurate, and every answer carries an exact
quote and page number. Proving 95% takes about 60 questions with no errors, not 20.

### D32 — Three separate feedback signals **[C]**
Thumbs up or down (useful?), "this is wrong" (accuracy), and a comment at the end of each lesson.
**Why:** Each needs a different response. Feedback never rewrites the instructions automatically.

### D33 — The field test compares Haiku 5.5 with Qwen 3.5 9B **[C]**
**Status:** Replaced by D34.  
**Supersedes:** Qwen 3 in D24. Claude Sonnet 5.6 checks both, and the user's blind ratings decide.

---

*Added 2026-12-23, after the question quality test.*

### D34 — Haiku 5.5 writes the lessons, Sonnet 5.6 checks them **[C]**
Both run on the laptop through the user's Claude plan, behind one small interface so either can be swapped.
**Evidence:** Haiku got an accepted question for 23 of 25 sections. Qwen 3.5 9B, with thinking on, got 4 of
15 before we stopped it. That is about 2 drafts per accepted question against 10, or roughly 7 hours of
laptop time for a day's 8 questions. Qwen also could not run reliably with the laptop lid closed.
**Why Sonnet checks:** Haiku and Sonnet both caught 10 of 10 planted mistakes, but those are easier than
natural ones, and a model may miss its own kind of error.
**Cost accepted:** Lessons depend on the Claude plan, its limits, and its terms. A buffer of about 3 days of
lessons covers short interruptions.
**Still open:** The user's ratings must confirm at least 95% correct and 70% wanted in a lesson (D31).
**Supersedes:** The local-model option in D30, and the user's ratings as the way to pick the writer in D33.

---

*Added 2026-12-23, Milestone 1 design.*

### D36 — Email and password login through Supabase Auth, no public signups **[C/R]**
**[C]** Email login, and row-level security so Postgres only returns the signed-in user's rows.
**[R]** Only the user has an account. Others could be added by hand later.
**Why:** Supabase already handles password hashing and sessions. Database rules protect the data even if our
code forgets a filter.

### D37 — Reading progress is a log, not one overwritten number **[C]**
Each save adds a row with the page reached and the time. The current page is the latest row, and pages read in a
period come from the difference between rows. The first row is a starting point, not pages read that day.
**Why:** Lessons need to know what was read recently, which one overwritten number can't show.
**Relies on:** The user reads straight through and never skips. Skipping would require page ranges.
**Supersedes:** The `progress` and `reading_sessions` tables in the old data model.

### D38 — Notes are text with an optional page and a "don't understand" marker **[C]**
**Why:** The marker lets later lessons target confusing topics, for one extra field.

### D39 — The website uses a REST API **[C]**
The user chose REST endpoints over Next.js Server Actions, which were recommended.
**Why:** Other callers are expected later (Muse, possibly other clients), so the API is built once, now.
**Cost accepted:** More code while the website is the only caller. Every endpoint must check the login.

### D40 — No pagination yet, but lists return `{ "items": [...] }` **[C/R]**
**[C]** Pagination can come later. **[R]** The wrapper lets a `nextCursor` be added without breaking callers.
**Why:** One user has a few books, about one reading entry a day, and perhaps a few hundred notes.

---

*Added 2026-12-23, before Milestone 2.*

### D41 — Three short design documents instead of a full set of specs **[C]**
Keep this log (why), [architecture.md](architecture.md) (how it fits together today), and [roadmap.md](roadmap.md)
(what's next). The other 19 documents were deleted.
**Why:** They described a Python command-line tool that was never built, and readers trust documents even when they
are out of date. The code, migrations and tests now show what the system does.
**Considered:** Rewriting them. Much of that would describe features that aren't designed yet.
**Cost accepted:** Less detail in one place, so architecture.md must be updated with each milestone.

---

*Added 2026-12-23, Milestone 2 design.*

### D42 — Source text stays on the laptop; Supabase holds pointers **[C]**
Supabase stores titles, section names, page numbers, links and reading position, plus typed notes and finished
lessons. The text of books, papers and articles is kept only in `Text/`, which git ignores.
**Why:** Most sources are copyrighted, and being free to read doesn't allow re-hosting. arXiv's terms say the same.
**Considered:** Storing openly licensed text in Supabase, which means checking a license per document.
**Cost accepted:** The website can't show the full text, only a link to the original. The laptop is needed to write lessons.
**Not decided:** Where handwritten pieces of writing will live. They are a future kind of source, not to be confused
with typed notes.

### D43 — Split by the document's own sections **[C]**
The smallest headed section is the unit that is chosen, taught, cited and reviewed. Each one keeps its parent and
printed pages. Its key is a readable path, such as `chapter-9/unreliable-networks`, so importing again keeps its identity.
**Why:** Sections hold one idea and have names. DDIA gives 230, usually about 2 pages long.
**Considered:** Equal chunks of about 500 words. They fit any document but cut ideas in half. Sections can still be
split further for search in milestone 5.
**Pages:** A PDF without its own page numbers uses PDF pages. Reference lists and front and back matter are left out.
**Cost accepted:** It depends on finding the headings. D47 covers PDFs without a built-in table of contents.

### D44 — Papers are fetched once and pinned to a version **[C]**
An arXiv link downloads the PDF once. Supabase stores the link and version.
**Why:** A new version could break page citations, and fetching every time adds a way to fail.

### D45 — A section is read once the saved page is past its last page **[C]**
**Why:** Lessons should never ask about something half-read.
**Cost accepted:** It can lag by a page. For the final page, reaching it is enough, because nothing follows it.

### D46 — The laptop uses the REST API, signed in as the user **[C]**
The user signs in once per laptop, and the session is kept in the macOS Keychain.
**Why:** One set of checks for every caller, and a leaked session exposes one account instead of all of them.
**Considered:** Calling Supabase directly as the user, and a Supabase secret key, which bypasses every access rule.
**Cost accepted:** If the session ends, unattended jobs stop until the user signs in again.
**May change:** Switch to the secret key if sign-ins interrupt the milestone 3 lesson job too often.

---

*Added 2026-12-23, Milestone 2b.*

### D47 — Without a table of contents, detect headings by style and numbering, then ask **[C]**
Section numbers must count up in one consistent style. The detector weighs the whole document and keeps the best
sequence, so one stray number can't hide the sections after it. Without numbers, type larger than the body
text marks the headings. The owner sees the list and can remove wrong entries before anything is imported.
**Why:** Well-known papers such as ResNet and BERT have no built-in table of contents. This is free, repeatable and quick.
**Considered:** Asking an AI model, which uses the Claude plan and can invent headings. Splitting by page, which cuts ideas
in half and gives sections no names.
**Evidence:** PDFs that have a table of contents were used as the answer key. Batches of unseen papers exposed what tuning
hid: numbered lines of code, numbered footnotes, and appendices in another style. All three are fixed, and none of the 38
documents tried now fails.
**Cost accepted:** It's still a guess, which is why it asks. A missed heading can't be added by hand, though a gap in the
numbers is reported. Scans are refused because they contain no text.
