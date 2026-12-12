# Second Look

A receipt and invoice reader that knows when it's unsure. Pick one of 20 made-up documents and see it turned into
structured fields, with each value highlighted on the original and anything doubtful flagged for a person. A scorecard
shows how often it's right, and whether the flags catch its mistakes.

**Live: [receipt-reader.shamar-webdev.workers.dev](https://receipt-reader.shamar-webdev.workers.dev)** ·
[Scorecard](https://receipt-reader.shamar-webdev.workers.dev/scorecard.html)

Runs on Cloudflare Workers (Free plan) and Workers AI, at $0. TypeScript, Vite, no framework.

![The reader: a receipt whose printed total is $1.00 too high, with subtotal, tax and total flagged](docs/reader-light.png)

| A missed tip, caught (dark theme) | The scorecard |
|---|---|
| ![A sideways receipt where the main reader missed the tip; the second reader and the sums flag it](docs/reader-dark.png) | ![Scorecard with accuracy, flag results and a field-by-field grid](docs/scorecard.png) |

## How a document is read

1. **Read:** Llama 4 Scout (`@cf/meta/llama-4-scout-17b-16e-instruct`) reads the document into fields, using a JSON
   schema with plain definitions (the total is the purchase total, not a payment, balance or change line).
2. **Read again:** Moondream 3.1 (`@cf/moondream/moondream3.1-9B-A2B`) reads it separately.
3. **Find on the page:** Moondream's `detect` boxes each value. Tesseract OCR, run at build time, confirms that the box
   really contains it and tightens the highlight. A box alone proves nothing: Moondream draws one even for values that
   aren't on the page.
4. **Check:** code adds up subtotal, discount, fees, tax and tip against the total, and works dates out from the printed
   text (£ and € mean day first).

A field is **flagged** when the two readers disagree and neither the page nor the sums settle it, when the sums don't add
up (blaming the fields the readers disagree on), or when no total was read. No model is asked how confident it is:
neither model offers logprobs or confidence scores on Workers AI.

## Results (20 documents, 120 fields)

| | |
|---|---|
| Main reader correct | 119 / 120 |
| Second reader alone | 112 / 120 |
| Wrong fields flagged | 1 of 1 |
| Fields flagged in all | 5 (3 on the receipt whose total is wrong on purpose) |
| Highlights on the right value | 97 / 97 |
| Cost per document | about 205 Neurons, 7.7 s of model time |

The documents are synthetic, and the flags were tuned on them, so treat these numbers as a demonstration, not a
benchmark. The full breakdown is on the scorecard page.

## Staying at $0

- Visitors see stored results, served as static files (free and unlimited on Workers).
- **Run it live** re-reads a sample with Workers AI. A Durable Object holds an exact per-day counter, capped at 20 runs
  (about 4,100 of the 10,000 free Neurons a day). When the cap or the free allowance runs out, the page falls back to the
  stored result. The Workers Free plan stops at its limits rather than billing.
- Visitors can't upload anything, so nothing they send reaches the models.

## Layout

```
samples/          the 20 made-up documents (docs.ts) and their generator (render.ts)
src/pipeline/     the reading pipeline, shared by the build scripts and the Worker
scripts/          build-results.ts (stored results + scorecard), check-difficulty.ts, lib/ (AI cache, OCR, scoring)
worker/           the Worker: static assets, /api/live, /api/rerun/:id, the DailyBudget Durable Object
web/              the two pages (Vite + plain TypeScript; light, dark or system theme)
public/           sample images and generated data the site serves
spike/            the day-1 go/no-go test and its findings (FINDINGS.md)
reports/          day-2 notes
```

## Commands

```sh
pnpm install
pnpm preview          # build and serve the whole app with wrangler dev (live runs use real Workers AI)
pnpm typecheck
pnpm deploy:check     # build + wrangler deploy --dry-run
pnpm deploy           # build + deploy to workers.dev
```

Regenerating the data (needs macOS fonts, `brew install tesseract imagemagick`, and `wrangler login`):

```sh
pnpm samples          # render documents + ground truth
pnpm proxy            # in another terminal: local proxy to Workers AI
pnpm results          # read every sample, write stored results + scorecard (responses are cached in .cache/)
```

Build scripts keep a daily Neuron ledger and stop before 9,000 Neurons, under the free 10,000.

## Things learned about the models

- Through the Workers AI binding, Moondream streams unless you send `stream: false`, and `detect` / `point` fail with
  "does not support stream=True" otherwise.
- Scout accepts images only as base64 data URIs, not URLs.
- Moondream marks plain receipts as "tax included" and ignores "copy values exactly as printed", so the code doesn't
  rely on either.
