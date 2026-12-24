# Roadmap

Revised 2026-12-23. Replaces the original three-week CLI plan. Rationale is in the
[decision log](decision-log.md), from D19 onward.

**Product in one line:** a personal web app that turns what you just read into a short daily lesson, and
brings weak concepts back before you forget them.

Each milestone starts with a design discussion. Building starts once its decisions are logged.

| # | Milestone | Done when |
|---|---|---|
| 0 | **Question quality test:** Haiku 5.5 vs. a local Qwen 3.5 9B on the same DDIA passages, rated blind | A model and prompt are chosen on evidence. Models chosen (D34); ratings still to confirm quality |
| 1 | **Small hosted app:** login, save your page, take notes | You can save on one device and resume on another. Built and live |
| 2 | **Import:** PDFs and arXiv papers into sections | DDIA and one paper are imported with correct sections and pages. Done |
| 2b | **Heading detection** for PDFs without a table of contents (D47) | A paper such as ResNet imports with the right sections. Built |
| 3 | **Daily lesson:** multiple choice plus one or two open-ended questions, with page citations | You can finish a lesson on pages you just read |
| 3b | **Handwritten pieces of writing (D21):** photographed pages, transcribed by AI and checked by the owner | Lessons can be made from them, starting with 39 lectures of notes on Vizuara's "Building an LLM from scratch" course |
| 4 | **Spaced review and streaks** | Weak concepts return on schedule |
| 5 | **Ask the book:** open-ended questions, keyword vs. vector search | Answers cite the right pages |

## Carried into later milestones
- **Daily lesson (3):** never ask about pages that haven't been read yet.
- **Handwritten pieces (3b):** a separate source, unrelated to the books and papers. One lecture is one section. Test
  transcription on about five pages first, and flag likely mistakes in the writing instead of quizzing on them.
- **Spaced review (4):** track how well each concept is known, and bring back notes marked "I don't understand this
  yet" first.

## How we'll know it works
Three reading sessions a week for four weeks, then check whether more is remembered than from reading alone.

## Later
- Visual polish of the website, once the MVP proves useful
- Web articles and `.txt` files
- A "today's lesson" link for other tools, including Muse
- Multiple users

## Not planned
Autonomous agents, native mobile apps, and fetching copyrighted books from the internet.
