# Day-1 go/no-go findings (2026-12-12)

Five made-up documents (`spike/samples.ts`, rendered by `spike/render.ts`): a clean café receipt, a skewed and blurred grocery
receipt, a faded restaurant receipt with a tip, a UK invoice, and a receipt whose printed total is deliberately $1.00 too high.
Fields scored: merchant, date, subtotal, tax, total (25 in all). Raw results: `spike/out/report.json`.

## Cost (measured, not estimated)

| Call | Input tokens | Output tokens | Neurons | Latency |
|---|---|---|---|---|
| Moondream `query` (extract all fields) | ~784 | ~195 | **39** | ~2.5 s |
| Moondream `detect` or `point` (one field) | ~740 | ~5 | **20.6** | ~0.35 s |
| Scout extraction | ~1,713 | ~157 | **54** | ~4.7 s |
| Scout "give me boxes" | ~1,693 | ~136 | 52 | ~4.4 s |

- My Neuron figures matched Cloudflare's analytics to 0.01 Neurons (Scout: 270.96 calculated vs 270.97 reported).
- Moondream's `reasoning: true` added almost nothing here (184 output tokens), so cost isn't a reason to turn it off, but it didn't help either.
- **Full pipeline per receipt** (Moondream read + 5 boxes + Scout cross-read) ≈ **196 Neurons → about 50 receipts per 10,000**.
  Without Scout ≈ 142 → about 70. The original "100+ a day" only holds for a single extraction call.
- Used today: about 2,900 Neurons in total, under the 5,000 self-imposed cap.

## Can the models locate fields?

| Method | Box centre lands on the right value | Mean overlap (IoU) |
|---|---|---|
| Moondream `detect`, target = the extracted value (`the text "16.31"`) | **24/25** | 0.58 |
| Moondream `point`, target = the extracted value | **25/25** | (points) |
| Moondream `detect`, target = a label (`total amount`) | 23/25 | 0.51 |
| Scout asked for box coordinates | 7/25 | — |
| Tesseract full page, matched to the value | 22/25 (misses bold or faded totals) | 0.50 |

**GO on Moondream for highlights**, targeting the value it just read. Scout can't locate fields. Tesseract isn't reliable enough to be the highlighter.

## Can we judge when a field is doubtful?

- **No model confidence exists.** Neither model returns logprobs, and Moondream's boxes and points carry no score (checked in the API schemas).
- **Moondream always returns a box, even for values that aren't on the page** (10/10 calls). Asked for `$82.61` it boxed the
  real `$82.16`; asked for `$27.09` it boxed the printed `$28.09`. **A box is not evidence that a value exists.**
- **Crop-and-read check works:** crop Moondream's box (padded 25% wide, 50% tall), read it with Tesseract (`--psm 6`), and compare as money.
  It caught **5/5** absent values. Combined with a full-page Tesseract match, it verified **14/15** real values (one false alarm).
- **Maths check works:** it flagged the deliberately wrong total, and raised no false alarms on the 4 correct documents.
- **Model agreement:** Moondream and Scout agreed on all 25 fields, and both were right on all 25. So this run raised no false
  alarms, but couldn't show whether disagreement catches real errors.

## The big caveat

Both models read **every field correctly**, so these samples were too easy to measure how many real errors the flags catch.
Day 2's samples must make the models fail sometimes: heavier blur, low resolution, a crumpled-paper texture, "Balance due" next to
"Total", cash and change lines, missing tax, totals near other numbers. Five documents is also too few to draw firm conclusions.

## Platform quirks to design around

- Moondream through the Workers AI binding **streams unless `stream: false` is sent**, and `detect`/`point` then fail with
  "task=detect does not support stream=True". With `stream: false` the output is wrapped as `{ result, usage: { neurons } }`.
- Moondream ignores "copy values exactly as printed" and returns bare numbers (`15.1` for `$15.10`): normalise in code.
- **Scout accepts images only as base64 data URIs ("HTTP URL will not be accepted").** For live re-runs, store each sample's
  base64 text as a static file. Moondream accepts an HTTPS URL.
- Workers AI analytics lag by several minutes; the script's own ledger is the live guard.
- The account's plan (Free vs Paid) couldn't be read: the Cloudflare connection has no billing permission.

## Decisions for the build

1. Highlights: Moondream `detect` on the extracted value; fall back to `point` (draw a marker) if `detect` returns nothing.
2. Doubt flags: maths check + "read back from the box" (crop and Tesseract, or the full-page match) + Moondream/Scout disagreement.
   Tesseract runs at build time only. The sample images never change, so live re-runs check new boxes against precomputed OCR data:
   no OCR in the Worker.
3. Live re-run cap: about 20 a day (~4,000 Neurons) while developing; it can be raised once development stops using the allowance.
4. Day 2: harder samples, so the scorecard can measure how many real errors the flags catch.
