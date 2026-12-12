// Reads every sample through the pipeline and writes what the site serves:
//   public/data/samples.json            the picker list
//   public/data/results/<id>.json       stored results
//   public/data/scorecard.json          accuracy and flag quality against the ground truth
//   public/data/ocr/<id>.json           OCR words (the Worker uses them to confirm live re-runs)
//   public/data/b64/<id>.txt            the image as a data URI (Scout only accepts data URIs)
//
//   pnpm results            full run (needs pnpm proxy; AI responses are cached)
//   pnpm results --ocr-only OCR and data files only; no AI calls
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { READER, SECOND } from "../src/pipeline/ai.ts";
import { readDocument } from "../src/pipeline/pipeline.ts";
import type { ReadResult, SampleInfo } from "../src/pipeline/types.ts";
import { buildRunner, dataUri, spentToday } from "./lib/ai.ts";
import { ocrImage } from "./lib/ocr.ts";
import { isCorrect, scoreDoc, summarise, type DocScore, type Truth } from "./lib/score.ts";

const ROOT = join(import.meta.dirname, "..");
const PUB = join(ROOT, "public");
const ocrOnly = process.argv.includes("--ocr-only");

for (const d of ["results", "ocr", "b64"]) await mkdir(join(PUB, "data", d), { recursive: true });
const manifest: { id: string }[] = JSON.parse(await readFile(join(ROOT, "samples", "manifest.json"), "utf8"));

const samples: SampleInfo[] = [];
const scores: DocScore[] = [];
let stopped: string | null = null;
for (const { id } of manifest) {
  const t: Truth = JSON.parse(await readFile(join(ROOT, "samples", "truth", `${id}.json`), "utf8"));
  const imgPath = join(PUB, t.image);
  samples.push({ id, title: t.title, kind: t.kind as SampleInfo["kind"], difficulty: t.difficulty, tests: t.tests, image: t.image, widthPx: t.widthPx, heightPx: t.heightPx });

  const ocr = await ocrImage(imgPath);
  await writeFile(join(PUB, "data", "ocr", `${id}.json`), JSON.stringify(ocr));
  const img = await dataUri(imgPath);
  await writeFile(join(PUB, "data", "b64", `${id}.txt`), img.uri);
  if (ocrOnly) {
    // Free check: how many true values can OCR find on the page at all?
    const text = ocr.map((w) => w.t).join(" ");
    const found = (["subtotal", "tax", "total"] as const).filter((f) => {
      const v = t.fields[f].value;
      return v === null || ocr.some((w) => /\d[.,]\d{2}/.test(w.t) && isCorrect(f, Math.abs(Number(w.t.replace(/[^\d.,]/g, "").replace(/\.(?=\d{3})/g, "").replace(",", "."))), t));
    });
    console.log(`${id.padEnd(28)} ${ocr.length} words, money fields on page: ${found.length}/3  ${text.slice(0, 60).replace(/\s+/g, " ")}`);
    continue;
  }

  const resultPath = join(PUB, "data", "results", `${id}.json`);
  let result: ReadResult;
  try {
    result = await readDocument(buildRunner(img), { id, kind: t.kind as SampleInfo["kind"], readerImage: img.uri, secondImage: img.uri, ocr, live: false });
    await writeFile(resultPath, JSON.stringify(result, null, 2) + "\n");
  } catch (e) {
    stopped = String(e);
    console.error(`${id}: ${stopped}`);
    if (!existsSync(resultPath)) break;
    result = JSON.parse(await readFile(resultPath, "utf8")); // keep the last good result
  }
  const s = scoreDoc(result, t);
  scores.push(s);
  const marks = s.fields.map((f) => `${f.field}:${f.correct ? "✓" : "✗"}${f.flagged ? "⚑" : ""}${f.boxHit === false ? "□" : ""}`).join(" ");
  console.log(`${id.padEnd(28)} ${marks}`);
}

await writeFile(join(PUB, "data", "samples.json"), JSON.stringify(samples, null, 2) + "\n");
if (!ocrOnly) {
  const summary = summarise(scores);
  await writeFile(
    join(PUB, "data", "scorecard.json"),
    JSON.stringify({ generatedAt: new Date().toISOString(), models: { reader: READER, second: SECOND }, summary, docs: scores }, null, 2) + "\n",
  );
  console.log(JSON.stringify(summary, null, 2));
  console.log(`Neurons used today: ${Math.round(await spentToday())}${stopped ? `\nSTOPPED: ${stopped}` : ""}`);
}
