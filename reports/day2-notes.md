# Day 2: harder samples (2026-12-12)

## What was built

- `samples/docs.ts`: 20 made-up documents (2 easy, 5 medium, 13 hard). Each one targets a specific failure mode: low
  resolution, handwriting, a coffee stain over the total, a thermal fade, perspective and creases, a sideways photo, euro
  formatting with VAT included, two tax lines, gift card and balance due, cash and change, multiple invoice dates, a
  discount plus shipping, 22 items in tiny print, faint carbon-copy ink, a logo name vs a legal name, and a total that doesn't add up.
- `samples/render.ts` (`pnpm samples`): works out subtotals, taxes and totals itself (round half-up), refuses a document
  whose sums don't match unless it's declared as a deliberate trap, renders with Playwright, and records boxes for every
  field from the page layout, after tilt and rotation. Boxes were checked by eye on the tilted, sideways and two-tax samples.
- Outputs: `public/samples/*.jpg`, `samples/truth/*.json`, `samples/manifest.json`.
- `scripts/lib/ai.ts` (cache and Neuron ledger), `scripts/lib/normalise.ts` (money, dates, names; 17 parser cases pass),
  `scripts/check-difficulty.ts` (`pnpm check:difficulty`).

## Difficulty check: extraction only, 19 of 20 documents

The daily budget guard stopped the run before `d20-auto-carbon`. Running the same command tomorrow finishes it; the other 38 calls are cached.

| | Moondream | Scout |
|---|---|---|
| Fields correct (of 95) | 86 | **93** |
| Easy / medium / hard | 10/10 · 23/25 · 53/60 | 10/10 · 25/25 · 58/60 |

The samples now cause realistic errors: picking the order date instead of the invoice date, misreading digits (259.44 for
229.86, a 2024 year), a missed second tax line, euro amounts, a handwritten total, and a gift-card payment read as a tip.

Doubt signals, judged against Moondream's read:
- 8 of its 9 wrong fields were flagged. The miss was `d10` subtotal: no subtotal is printed, and both models answered 15.90
  (the items total), so they agreed and the sums were consistent.
- 3 false alarms (`d07`). They come from Moondream reading the $30 gift card as a tip, a real error in a field that isn't scored.
- The deliberately wrong total (`d05`) was flagged.

Changes made to the checks along the way:
- Moondream marks plain receipts `tax_included: true`, so the arithmetic accepts either reading instead of trusting that flag.
- When the sums fail, the check blames the fields the two models disagree on; it blames all three only if they agree.
- Items not adding up points at the line items, not the subtotal.

## Decisions for day 3

1. **Scout becomes the main reader** (93/95 vs 86/95). Moondream stays as the second reader and the locator. Cost per
   receipt is unchanged, because both calls run anyway.
2. **Work out dates in code, not from the model's `date_iso`.** Scout read `11/03/26` as 11 March. Parse the printed
   date with a locale hint (£/€ means day first), and flag slashed dates where both day and month are 12 or under as "ambiguous date format".
3. **Scoring rule (decided):** when no subtotal is printed, a subtotal equal to the sum of the items counts as correct.
   Rescored from the cache: Moondream 88/95, Scout 94/95; all 7 of Moondream's wrong fields flagged, 4 false alarms.
4. Disagreement between the models is the main signal; the arithmetic mostly helps say which field is wrong.

Neurons used today: 4,871 of the 5,000 self-imposed cap (10,000 free).
