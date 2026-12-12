// The reading pipeline: two readers, field locations, and doubt checks. Runtime-agnostic: the build
// script runs it with a cached runner, the Worker with env.AI.
import { READER, SECOND, detectInput, readerInput, secondInput, type AiCall, type AiRunner } from "./ai.ts";
import { normText, parseDate, parseJsonObject, parseMoney } from "./normalise.ts";
import { formatDate, formatMoney } from "./format.ts";
import { FIELDS, type Box, type FieldName, type FieldResult, type Flag, type LineItem, type OcrWord, type ReadResult } from "./types.ts";

export interface PipelineInput {
  id: string;
  kind: "receipt" | "invoice";
  readerImage: string; // data URI (Scout accepts nothing else)
  secondImage: string; // data URI or public HTTPS URL
  ocr: OcrWord[]; // precomputed at build time
  live: boolean;
}

const MONEY: FieldName[] = ["subtotal", "tax", "tip", "total"];
const near = (a: number, b: number, tol = 0.015) => Math.abs(a - b) <= tol;

/** The currency printed most often on the page, read by OCR (defaults to $). */
export function detectCurrency(ocr: OcrWord[]): string {
  const counts: Record<string, number> = { $: 0, "£": 0, "€": 0 };
  for (const w of ocr) for (const ch of w.t) if (ch in counts) counts[ch]++;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : "$";
}

// ---------- reading values ----------
function fieldValue(f: FieldName, read: Record<string, any>, dayFirst: boolean): string | number | null {
  if (f === "merchant") return typeof read.merchant === "string" && read.merchant.trim() ? read.merchant.trim() : null;
  if (f === "date") return parseDate(read.date, dayFirst) ?? parseDate(read.date_iso);
  const n = parseMoney(read[f]);
  return n === 0 && f !== "total" ? null : n; // a 0 tax, tip or subtotal means "not printed"
}

function sameValue(f: FieldName, a: unknown, b: unknown): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a === "number" && typeof b === "number") return near(a, b, 0.005);
  if (f === "merchant") {
    const x = normText(a), y = normText(b);
    return x.length > 0 && y.length > 0 && (x.includes(y) || y.includes(x)); // "Blue Heron" vs "Blue Heron Kitchen & Bar"
  }
  return a === b;
}

// ---------- confirming values on the page ----------
const centre = (b: Box): [number, number] => [(b.x_min + b.x_max) / 2, (b.y_min + b.y_max) / 2];
const union = (bs: Box[]): Box => ({
  x_min: Math.min(...bs.map((b) => b.x_min)), y_min: Math.min(...bs.map((b) => b.y_min)),
  x_max: Math.max(...bs.map((b) => b.x_max)), y_max: Math.max(...bs.map((b) => b.y_max)),
});
function contains(outer: Box, inner: Box): boolean {
  // Moondream's boxes are often a little off, so pad them before asking whether a word sits inside.
  const pw = (outer.x_max - outer.x_min) * 0.25 + 0.01, ph = (outer.y_max - outer.y_min) * 0.6 + 0.01;
  const [x, y] = centre(inner);
  return x >= outer.x_min - pw && x <= outer.x_max + pw && y >= outer.y_min - ph && y <= outer.y_max + ph;
}

/** Boxes of the places where OCR read this value. */
function ocrMatches(f: FieldName, value: string | number, printed: string | null, ocr: OcrWord[]): Box[] {
  if (typeof value === "number") {
    const amounts = ocr.filter((w) => /\d[.,]\d{2}/.test(w.t)).map((w) => ({ n: Math.abs(parseMoney(w.t) ?? NaN), b: w.b }));
    const direct = amounts.filter((a) => near(a.n, Math.abs(value), 0.005)).map((a) => a.b);
    if (direct.length || f !== "tax") return direct;
    // Several tax lines (GST + PST): the total tax isn't printed, but two stacked amounts add up to it.
    const pairs: Box[] = [];
    for (const a of amounts) for (const b of amounts) {
      if (a !== b && a.b.y_min < b.b.y_min && b.b.y_min - a.b.y_max < 0.06 && Math.abs(a.b.x_max - b.b.x_max) < 0.05 && near(a.n + b.n, value, 0.005)) pairs.push(union([a.b, b.b]));
    }
    return pairs;
  }
  // Text: consecutive OCR words whose letters and digits spell the target (e.g. "Halfmoon" "Coffee" "Co.").
  const targets = [normText(f === "date" ? printed ?? value : value)].filter((t) => t.length >= 4);
  const out: Box[] = [];
  for (const target of targets) {
    for (let i = 0; i < ocr.length; i++) {
      let acc = "";
      for (let j = i; j < ocr.length && acc.length < target.length; j++) {
        acc += normText(ocr[j].t);
        if (!target.startsWith(acc)) break;
        if (acc === target) out.push(union(ocr.slice(i, j + 1).map((w) => w.b)));
      }
    }
    // A logo name may be read as a shorter run of words ("BLUE HERON" for "Blue Heron Kitchen & Bar"):
    // take the longest run of words that starts the name, if it is at least 6 letters long.
    if (!out.length && f === "merchant") {
      for (let i = 0; i < ocr.length && !out.length; i++) {
        let acc = "", end = -1;
        for (let j = i; j < ocr.length; j++) {
          const next = acc + normText(ocr[j].t);
          if (!target.startsWith(next)) break;
          acc = next;
          end = j;
        }
        if (end >= 0 && acc.length >= 6) out.push(union(ocr.slice(i, end + 1).map((w) => w.b)));
      }
    }
  }
  return out;
}

const nearestTo = (ref: [number, number], boxes: Box[]) =>
  [...boxes].sort((a, b) => {
    const [ax, ay] = centre(a), [bx, by] = centre(b);
    return Math.hypot(ax - ref[0], ay - ref[1]) - Math.hypot(bx - ref[0], by - ref[1]);
  })[0];

function placeBox(detected: Box[], matches: Box[]): { box: Box | null; boxFrom: FieldResult["boxFrom"]; confirmed: boolean } {
  // Moondream's boxes are often loose or a line off: when OCR read the value inside one, highlight the OCR word.
  for (const d of detected) {
    const inside = matches.filter((m) => contains(d, m));
    if (inside.length) return { box: nearestTo(centre(d), inside), boxFrom: "both", confirmed: true };
  }
  // Moondream pointed elsewhere, but OCR found the value: highlight where OCR found it (nearest to Moondream's guess).
  if (matches.length) return { box: nearestTo(detected[0] ? centre(detected[0]) : [0.5, 0.5], matches), boxFrom: "ocr", confirmed: true };
  return { box: detected[0] ?? null, boxFrom: detected[0] ? "moondream" : null, confirmed: false };
}

// ---------- arithmetic ----------
function totalsCheck(read: Record<string, any>, currency: string, disagree: Set<FieldName>) {
  const m = (k: string) => parseMoney(read[k]) ?? 0;
  const items: LineItem[] = Array.isArray(read.items)
    ? read.items.filter((i: any) => i && typeof i.description === "string").map((i: any) => ({ description: i.description, amount: parseMoney(i.amount) ?? 0 }))
    : [];
  const itemsSum = items.reduce((a, i) => a + i.amount, 0);
  const sub = parseMoney(read.subtotal) || null;
  const total = parseMoney(read.total);
  const itemsAddUp = sub !== null && items.length ? near(itemsSum, sub) : null;
  const fmt = (n: number) => formatMoney(n, currency);
  if (total === null) return { items, itemsAddUp, totalsAddUp: false, suspects: ["total"] as FieldName[], explanation: "No total was read." };

  const base = sub ?? itemsSum;
  const parts: string[] = [`${sub !== null ? "subtotal" : "items"} ${fmt(base)}`];
  if (m("discount")) parts.push(`− discount ${fmt(m("discount"))}`);
  if (m("fees")) parts.push(`+ fees ${fmt(m("fees"))}`);
  const beforeTax = base - m("discount") + m("fees") + m("tip");
  // Don't trust the model's tax_included flag (Moondream sets it wrongly): accept either reading.
  const added = near(beforeTax + m("tax"), total);
  const included = m("tax") > 0 && near(beforeTax, total);
  if (m("tax") && !included) parts.push(`+ tax ${fmt(m("tax"))}`);
  if (m("tip")) parts.push(`+ tip ${fmt(m("tip"))}`);
  const totalsAddUp = added || included || (!m("tax") && near(beforeTax, total));
  const expected = included ? beforeTax : beforeTax + m("tax");
  let explanation = totalsAddUp
    ? `${parts.join(" ")} = ${fmt(total)}${included ? ` (tax ${fmt(m("tax"))} already included)` : ""}.`
    : `${parts.join(" ")} = ${fmt(expected)}, but the total reads ${fmt(total)}.`;
  explanation = explanation.charAt(0).toUpperCase() + explanation.slice(1);
  if (itemsAddUp === false) explanation += ` The line items add up to ${fmt(itemsSum)}, not ${fmt(sub!)}.`;

  // Blame the money fields the readers disagree on (a missed tip, say); if they agree on all of them, the three main ones.
  const blamed = (["subtotal", "tax", "tip", "total"] as FieldName[]).filter((f) => disagree.has(f));
  const fallback: FieldName[] = ["subtotal", "tax", "total"];
  return { items, itemsAddUp, totalsAddUp, suspects: totalsAddUp ? [] : blamed.length ? blamed : fallback, explanation };
}

// ---------- the pipeline ----------
export async function readDocument(ai: AiRunner, input: PipelineInput): Promise<ReadResult> {
  const calls: AiCall[] = [];
  const track = async (p: Promise<AiCall>) => { const c = await p; calls.push(c); return c; };

  const [r, s] = await Promise.all([
    track(ai.run(READER, readerInput(input.kind, input.readerImage), `${input.id} read`)),
    track(ai.run(SECOND, secondInput(input.kind, input.secondImage), `${input.id} second`)),
  ]);
  if (r.error && s.error) throw new Error(`both readers failed: ${r.error}`);
  const main = parseJsonObject(r.result?.response) ?? {};
  const other = parseJsonObject(s.result?.answer) ?? {};

  const currency = detectCurrency(input.ocr);
  const dayFirst = currency !== "$";
  const values = Object.fromEntries(FIELDS.map((f) => [f, fieldValue(f, main, dayFirst)])) as Record<FieldName, string | number | null>;
  const seconds = Object.fromEntries(FIELDS.map((f) => [f, fieldValue(f, other, dayFirst)])) as Record<FieldName, string | number | null>;
  const disagree = new Set(FIELDS.filter((f) => !sameValue(f, values[f], seconds[f])));
  const sums = totalsCheck(main, currency, disagree);

  // Locate every value the main reader found, in parallel.
  const printedDate = typeof main.date === "string" ? main.date : null;
  const targetText = (f: FieldName, v: string | number) =>
    typeof v === "number" ? (currency === "€" ? v.toFixed(2).replace(".", ",") : v.toFixed(2)) : f === "date" ? printedDate ?? String(v) : String(v);
  const readMs = Math.max(r.ms, s.ms);
  const detectMs: number[] = [];
  const located = await Promise.all(
    FIELDS.map(async (f) => {
      const v = values[f];
      if (v === null) return [];
      const c = await track(ai.run(SECOND, detectInput(input.secondImage, targetText(f, v)), `${input.id} detect ${f}`));
      detectMs.push(c.ms);
      return (c.result?.objects ?? []) as Box[];
    }),
  );

  const fields = {} as Record<FieldName, FieldResult>;
  const show = (f: FieldName, v: string | number | null) =>
    v === null ? null : typeof v === "number" ? formatMoney(v, currency) : f === "date" ? formatDate(v) : v;
  FIELDS.forEach((f, i) => {
    const v = values[f];
    const isMoney = MONEY.includes(f);
    const flags: Flag[] = [];
    const notes: string[] = [];
    let placed: ReturnType<typeof placeBox> = { box: null, boxFrom: null, confirmed: false };
    if (v !== null) {
      placed = placeBox(located[i], ocrMatches(f, v, printedDate, input.ocr));
      if (!placed.confirmed) notes.push("Couldn't read this back from the page.");
    } else if (f === "total") {
      flags.push("not read");
    }
    if (disagree.has(f)) {
      // The readers disagree. Settle it with evidence: the main reading is on the page (or, for a missing
      // amount, nothing is), and the sums work with it. Otherwise a person should look.
      const settled = (v !== null ? placed.confirmed : isMoney) && (!isMoney || sums.totalsAddUp);
      if (settled) notes.push(`The second reader read ${show(f, seconds[f]) ?? "nothing"}; the page and the sums support the main reading.`);
      else flags.push("models disagree");
    }
    if (sums.suspects.includes(f) && !flags.includes("not read")) flags.push("totals don't add up");
    fields[f] = { value: v, display: show(f, v), printed: f === "date" ? printedDate : null, second: seconds[f], ...placed, flags, notes };
  });

  const flaggedCount = FIELDS.filter((f) => fields[f].flags.length).length;
  return {
    id: input.id,
    generatedAt: new Date().toISOString(),
    live: input.live,
    models: { reader: READER, second: SECOND },
    currency,
    fields,
    items: sums.items,
    extras: { discount: parseMoney(main.discount) || null, fees: parseMoney(main.fees) || null },
    checks: { totalsAddUp: sums.totalsAddUp, itemsAddUp: sums.itemsAddUp, explanation: sums.explanation },
    status: flaggedCount ? "review" : "ok",
    flaggedCount,
    cost: { neurons: Math.round(calls.reduce((a, c) => a + c.neurons, 0) * 10) / 10, calls: calls.length, ms: Math.round(readMs + Math.max(0, ...detectMs)) },
  };
}
