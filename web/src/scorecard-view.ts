// The scorecard's sections as HTML. Used at build time (vite.config.ts writes them into scorecard.html,
// so the page paints complete with no layout shift) and by scorecard.ts as a fallback.
import { formatValue } from "../../src/pipeline/format.ts";
import { MODEL_NAMES, esc } from "./shared.ts";

export type IconFn = (name: "checkCircle" | "xCircle" | "flag" | "info" | "scan" | "arrowClockwise" | "eye" | "equals") => string;

export interface FieldScore { field: string; truth: unknown; read: unknown; second: unknown; correct: boolean; secondCorrect: boolean; flagged: boolean; flags: string[]; boxHit: boolean | null }
interface DocScore { id: string; title: string; currency: string; difficulty: string; tests: string; expectFlag: string | null; fields: FieldScore[] }
export interface Scorecard {
  generatedAt: string;
  models: { reader: string; second: string };
  summary: {
    documents: number; fields: number;
    reader: { correct: number; accuracy: number };
    second: { correct: number; accuracy: number };
    byDifficulty: Record<string, { fields: number; correct: number }>;
    flags: { wrong: number; wrongFlagged: number; flagged: number; falseAlarms: number; unflagged: number; unflaggedCorrect: number; byReason: Record<string, { raised: number; onWrong: number }> };
    boxes: { scored: number; hits: number };
    cost: { neuronsPerDoc: number; secondsPerDoc: number };
  };
  docs: DocScore[];
}

const FIELD_LABELS: Record<string, string> = { merchant: "Merchant", date: "Date", subtotal: "Subtotal", tax: "Tax", tip: "Tip", total: "Total" };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const show = (field: string, v: unknown, currency: string) => (v === null || v === undefined ? "not printed" : formatValue(field, v as string | number, currency) ?? "");


export function renderScorecard(sc: Scorecard, icon: IconFn): Record<string, string> {
  const s = sc.summary;
  const reader = MODEL_NAMES[sc.models.reader] ?? sc.models.reader;
  const second = MODEL_NAMES[sc.models.second] ?? sc.models.second;
  const trapDocs = sc.docs.filter((d) => d.expectFlag);
  const trapFlags = trapDocs.flatMap((d) => d.fields.filter((f) => f.flagged)).length;
  const other = s.flags.flagged - trapFlags;

  const ledeSub = esc(`${s.documents} made-up receipts and invoices, ${s.fields} fields, answers known exactly. Run on ${new Date(sc.generatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.`);

  const stats = `
    <div class="stat hero">
      <span class="num">${s.reader.correct}<span style="opacity:.55">/${s.fields}</span></span>
      <p>fields read correctly by ${esc(reader)}, the main reader.</p>
    </div>
    <div class="stat">
      <span class="num">${s.flags.wrongFlagged} of ${s.flags.wrong}</span>
      <p>${s.flags.wrong === 1 ? "wrong field was" : "wrong fields were"} flagged for review.</p>
    </div>
    <div class="stat">
      <span class="num">${s.boxes.hits}/${s.boxes.scored}</span>
      <p>highlights land on the right value.</p>
    </div>
    <div class="stat">
      <span class="num">${s.flags.flagged}</span>
      <p>fields flagged in all. ${trapFlags} are on the receipt whose total is wrong on purpose; ${plural(other, "other")}.</p>
    </div>
    <div class="stat">
      <span class="num">${s.cost.neuronsPerDoc}</span>
      <p>Neurons per document, about ${s.cost.secondsPerDoc} s of model time. The free tier allows 10,000 a day.</p>
    </div>`;

  const caveat = `${icon("info")}<div>
    <h2>Read these numbers with care</h2>
    <ul>
      <li>The documents are synthetic: I wrote and rendered them, then added blur, fading, stains, tilt and handwriting. Real scans are messier.</li>
      <li>With ${plural(s.flags.wrong, "real error")} to catch, the catch rate says very little. The flags were tuned on these same documents.</li>
      <li>${esc(second)}, the second reader, gets ${s.second.correct} of ${s.fields} right on its own. Its mistakes are why the two readers are compared.</li>
    </ul></div>`;

  const fields = Object.keys(FIELD_LABELS);
  const mark = (f: FieldScore | undefined, currency: string) => {
    if (!f) return `<span class="mark na">-</span>`;
    const label = `${FIELD_LABELS[f.field]}: read ${show(f.field, f.read, currency)}${f.correct ? "" : `, should be ${show(f.field, f.truth, currency)}`}${f.flagged ? `. Flagged: ${f.flags.join(", ")}` : ""}`;
    return `<span class="mark ${f.correct ? "" : "wrong"} ${f.flagged ? "flagged" : ""}" title="${esc(label)}" aria-label="${esc(label)}">${icon(f.correct ? "checkCircle" : "xCircle")}${f.flagged ? icon("flag") : ""}</span>`;
  };
  const matrix = `
    <thead><tr><th>Document</th><th>Difficulty</th>${fields.map((f) => `<th class="c">${FIELD_LABELS[f]}</th>`).join("")}</tr></thead>
    <tbody>${sc.docs
      .map((d) => `<tr>
        <td><a href="/?doc=${encodeURIComponent(d.id)}">${esc(d.title)}</a></td>
        <td class="muted">${esc(d.difficulty)}</td>
        ${fields.map((f) => `<td class="c">${mark(d.fields.find((x) => x.field === f), d.currency)}</td>`).join("")}
      </tr>`)
      .join("")}</tbody>`;
  const legend = `
    <span><span class="mark">${icon("checkCircle")}</span>Correct</span>
    <span><span class="mark wrong">${icon("xCircle")}</span>Wrong</span>
    <span><span class="mark flagged">${icon("checkCircle")}${icon("flag")}</span>Flagged for review</span>
    <span>By difficulty: ${["easy", "medium", "hard"].map((k) => `${k} ${s.byDifficulty[k].correct}/${s.byDifficulty[k].fields}`).join(", ")}</span>`;

  const how = `
    <div><h3>${icon("scan")}Read</h3><p>${esc(reader)} reads the whole document into fields, with plain definitions: the total is the purchase total, not a payment or change line.</p></div>
    <div><h3>${icon("arrowClockwise")}Read again</h3><p>${esc(second)} reads it separately. Where the two disagree, the page and the sums decide, or a person does.</p></div>
    <div><h3>${icon("eye")}Find on the page</h3><p>${esc(second)} boxes each value, and OCR read at build time confirms the box really contains it. A box alone proves nothing: the model draws one even for values that aren't there.</p></div>
    <div><h3>${icon("equals")}Check the sums</h3><p>Code adds up the subtotal, discounts, fees, tax and tip and compares the result with the total. Dates are worked out from the printed text, not taken from the model.</p></div>`;
  const reasons = Object.entries(s.flags.byReason)
    .filter(([, v]) => v.raised)
    .map(([why, v]) => `<span>${esc(why.charAt(0).toUpperCase() + why.slice(1))}: raised ${v.raised}, on wrong fields ${v.onWrong}</span>`)
    .join("");
  return { "lede-sub": ledeSub, stats, caveat, matrix, legend, how, reasons };
}
