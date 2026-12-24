# Laptop importer

Splits a PDF or arXiv paper into its own sections. Section names and page numbers go to the website, and the text stays
in `Text/`, which git ignores. Design: decisions D42–D47 in [the decision log](../specs/decision-log.md).

Needs macOS, because the session is kept in the Keychain.

## Use
```
npm install
npm run login                                          # once; your password isn't saved
npm run import -- https://arxiv.org/abs/1706.03762
npm run import -- "../Text/Books/my-book.pdf"
```
Add `--check` to see the sections without saving anything to the website. Importing the same thing again updates it.

If a PDF has no built-in table of contents, its headings are detected and you're asked to approve them. Scans aren't
supported. Set `READING_COMPANION_URL` to use another site, such as
http://localhost:3000.

## Checks
`npm test` and `npm run typecheck`. The tests run the real commands against a stand-in website.
