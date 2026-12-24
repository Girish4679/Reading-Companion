import assert from "node:assert/strict";
import { test } from "node:test";
import { detect } from "../src/detect.ts";
import { readPdf } from "../src/pdf.ts";

test("headings are recognised when every page embeds its own copy of the fonts", async () => {
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R 7 0 R 11 0 R]/Count 3>>"];
  for (const [i, title] of ["1 One", "2 Two", "3 Three"].entries()) {
    const n = 3 + i * 4;
    const text = `BT 14 TL 50 700 Td /B 14 Tf (${title}) Tj T* /F 10 Tf (${`plain words for page ${title} `.repeat(4)}) Tj ET`;
    objects.push(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Contents ${n + 1} 0 R/Resources<</Font<</F ${n + 2} 0 R/B ${n + 3} 0 R>>>>>>`,
      `<</Length ${text.length}>>stream\n${text}\nendstream`,
      `<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Name/F${i}>>`, `<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Name/B${i}>>`,
    );
  }
  // PDF.js rebuilds the missing index of objects by itself.
  const file = `%PDF-1.4\n${objects.map((o, i) => `${i + 1} 0 obj${o}endobj\n`).join("")}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\n%%EOF`;
  const { pages, outline } = await readPdf(new TextEncoder().encode(file));
  assert.deepEqual(outline, []);
  assert.deepEqual(new Set(pages.map((p) => p.lines[0]!.style)), new Set(["Helvetica-Bold@14"]));
  assert.deepEqual(detect(pages).outline.map((e) => e.title), ["One", "Two", "Three"]);
});
