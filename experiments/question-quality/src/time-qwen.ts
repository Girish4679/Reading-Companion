// Times one Qwen question without running the checks.
import { askQwen } from "./models.ts";
import { writePrompt } from "./prompts.ts";
import { load, type Passage } from "./types.ts";
const p = load<Passage[]>("passages.json", []).find((x) => x.id === (process.argv[2] ?? "p01"))!;
const t = Date.now();
const q = await askQwen(writePrompt(p));
console.log(JSON.stringify(q, null, 1), `${Math.round((Date.now() - t) / 1000)}s`);
