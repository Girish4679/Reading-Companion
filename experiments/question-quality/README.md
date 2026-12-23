# Question quality test (Milestone 0)

Can AI write study questions good enough to build the app around? Claude Haiku 5.5 and a local Qwen 3.5 9B
get the same 25 DDIA sections, instructions and checks. Claude Sonnet 5.6 checks both.

```
npm install
npm run extract     # cut the sections out of the PDF in Text/Books
npm run generate    # both writers; add "haiku" or "qwen" for one. Resumes where it stopped
npm run rate        # rate the questions blind at http://localhost:4321
npm run report      # results; names the writers once everything is rated
```

Needs Claude Code signed in to a Claude plan (usage counts toward the plan's limits) and Ollama with
`qwen3.5:9b`. No API key. Qwen thinks before answering, about 5 minutes per draft; `QWEN_THINK=0` takes about
35 seconds, but the few questions tried that way were weaker.

## How a question gets accepted
A writer has 3 tries per section, and sees why a draft was rejected.

1. **Quote:** code confirms it is in the book, on the page cited.
2. **Giveaway:** the correct option can't be the longest one.
3. **Blind answer:** the checker answers without the key and must agree. (Multiple choice only.)
4. **Fact check:** the checker compares every statement with the section.

Everything in `data/` is gitignored because it contains text from the book.

## Can a cheaper reviewer be trusted?
`npm run review-test` gives each reviewer 10 accepted questions and 10 copies with a planted mistake
(`src/review-cases.ts`), then counts missed mistakes and good questions wrongly rejected. The good questions
were already accepted by Sonnet once, so that column favors Sonnet.
