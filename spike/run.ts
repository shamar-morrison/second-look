// Day-1 go/no-go spike. Calls Workers AI through the local proxy (pnpm proxy), caches every response,
// keeps a Neuron ledger with a hard daily budget, and scores extraction, locations and doubt signals.
//
// Usage: tsx spike/run.ts <phase...>   phases: extract locate scoutboxes reasoning report   (default: all)
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { samples, FIELDS, type FieldName, type SampleDoc } from "./samples.ts";

const DIR = import.meta.dirname;
const OUT = join(DIR, "out");
const CACHE = join(DIR, ".cache");
const PROXY = "http://127.0.0.1:8799";
const BUDGET_NEURONS = 5000; // hard stop for today: half the free 10,000, so $0 on either Workers plan

const MD = "@cf/moondream/moondream3.1-9B-A2B";
const SCOUT = "@cf/meta/llama-4-scout-17b-16e-instruct";
// Neurons per token, from https://developers.cloudflare.com/workers-ai/platform/pricing/ (checked 2026-12-12)
const RATES: Record<string, { in: number; out: number }> = {
  [MD]: { in: 27273 / 1e6, out: 90909 / 1e6 },
  [SCOUT]: { in: 24545 / 1e6, out: 77273 / 1e6 },
};

type Box = { x_min: number; y_min: number; x_max: number; y_max: number };
interface Truth { id: string; widthPx: number; heightPx: number; boxes: Record<FieldName, Box> }
interface CallRecord { model: string; label: string; ms: number; inTok: number; outTok: number; neurons: number; result: any; error?: string }

// ---------- ledger + cached calls ----------
const today = new Date().toISOString().slice(0, 10);
const ledgerPath = join(CACHE, "ledger.json");
async function loadLedger(): Promise<{ date: string; neurons: number; calls: number }> {
  if (!existsSync(ledgerPath)) return { date: today, neurons: 0, calls: 0 };
  const l = JSON.parse(await readFile(ledgerPath, "utf8"));
  return l.date === today ? l : { date: today, neurons: 0, calls: 0 };
}
let ledger = { date: today, neurons: 0, calls: 0 };
const costLog: CallRecord[] = [];

const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex").slice(0, 24);
const images = new Map<string, { dataUri: string; hash: string }>();
async function image(id: string) {
  if (!images.has(id)) {
    const buf = await readFile(join(OUT, `${id}.jpg`));
    images.set(id, { dataUri: `data:image/jpeg;base64,${buf.toString("base64")}`, hash: sha(buf) });
  }
  return images.get(id)!;
}

async function call(model: string, input: Record<string, unknown>, imgId: string, label: string): Promise<CallRecord> {
  const img = await image(imgId);
  const keyInput = JSON.stringify(input).replaceAll(img.dataUri, `img:${img.hash}`);
  const file = join(CACHE, `${sha(model + keyInput)}.json`);
  if (existsSync(file)) return JSON.parse(await readFile(file, "utf8"));

  const avg = costLog.filter((c) => c.model === model).map((c) => c.neurons);
  const estimate = avg.length ? Math.max(...avg) * 1.5 : 400;
  if (ledger.neurons + estimate > BUDGET_NEURONS) {
    throw new Error(`budget stop: ${ledger.neurons.toFixed(0)} used today, next call est. ${estimate.toFixed(0)}, budget ${BUDGET_NEURONS}`);
  }
  // Moondream through the binding streams unless stream:false is sent, and detect/point refuse to stream.
  const sent = model === MD ? { ...input, stream: false } : input;
  const res = await fetch(PROXY, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, input: sent }) });
  const body: any = await res.json();
  // Moondream (stream:false) wraps its output as { result, usage: { neurons } }; Scout returns { response, usage }.
  const outer = body.result ?? {};
  const r = model === MD && outer.result ? outer.result : outer;
  const inTok = r.metrics?.input_tokens ?? outer.usage?.prompt_tokens ?? 0;
  const outTok = r.metrics?.output_tokens ?? outer.usage?.completion_tokens ?? 0;
  const billed = typeof outer.usage?.neurons === "number" ? outer.usage.neurons : null;
  const rec: CallRecord = {
    model, label, ms: body.ms ?? 0, inTok, outTok,
    neurons: billed ?? inTok * RATES[model].in + outTok * RATES[model].out,
    result: body.ok ? r : null, error: body.ok ? undefined : body.error,
  };
  ledger.neurons += rec.neurons;
  ledger.calls += 1;
  await writeFile(ledgerPath, JSON.stringify(ledger));
  costLog.push(rec);
  if (body.ok) await writeFile(file, JSON.stringify(rec));
  else console.warn(`  ! ${label}: ${body.error}`);
  return rec;
}

// ---------- normalisers ----------
const money = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  const m = String(v).replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const isoDate = (v: unknown): string | null => {
  if (!v) return null;
  const s = String(v).toLowerCase();
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); // US month/day/year
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  m = s.match(/(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{4})/); // 18 September 2026
  if (m && MONTHS.includes(m[2])) return `${m[3]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = s.match(/([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})/); // Aug 22 2026
  if (m && MONTHS.includes(m[1])) return `${m[3]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return null;
};
const text = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

function normField(f: FieldName, v: unknown): string | number | null {
  if (f === "merchant") return v ? text(v) : null;
  if (f === "date") return isoDate(v);
  return money(v);
}
function truthValue(d: SampleDoc, f: FieldName): string | number {
  if (f === "merchant") return text(d.merchant);
  if (f === "date") return d.isoDate;
  return d[f];
}
const same = (a: unknown, b: unknown) =>
  a !== null && b !== null && (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 0.005 : a === b);

function parseJson(s: unknown): any {
  if (s && typeof s === "object") return s;
  if (typeof s !== "string") return null;
  const m = s.match(/\{[\s\S]*\}/);
  try { return m ? JSON.parse(m[0]) : null; } catch { return null; }
}

// ---------- geometry ----------
const iou = (a: Box, b: Box) => {
  const ix = Math.max(0, Math.min(a.x_max, b.x_max) - Math.max(a.x_min, b.x_min));
  const iy = Math.max(0, Math.min(a.y_max, b.y_max) - Math.max(a.y_min, b.y_min));
  const inter = ix * iy;
  const area = (r: Box) => (r.x_max - r.x_min) * (r.y_max - r.y_min);
  return inter / (area(a) + area(b) - inter || 1);
};
const inside = (x: number, y: number, b: Box, pad = 0.01) => x >= b.x_min - pad && x <= b.x_max + pad && y >= b.y_min - pad && y <= b.y_max + pad;
const centre = (b: Box) => [(b.x_min + b.x_max) / 2, (b.y_min + b.y_max) / 2] as const;
function toUnit(b: Box, t: Truth): Box {
  // Moondream's coordinate space is not documented: if any value is > 1, treat as pixels.
  if (Math.max(b.x_max, b.y_max) <= 1.0001) return b;
  return { x_min: b.x_min / t.widthPx, x_max: b.x_max / t.widthPx, y_min: b.y_min / t.heightPx, y_max: b.y_max / t.heightPx };
}

// ---------- prompts ----------
const EXTRACT_PROMPT = (kind: string) =>
  `Read this ${kind}. Return only a JSON object with these keys: merchant, date, items (an array of {"description","amount"}), discount, subtotal, tax, tip, total. ` +
  `Copy every value exactly as printed, including currency symbols. Use null for anything that is not printed.`;
const EXTRACT_SCHEMA = {
  type: "object",
  properties: {
    merchant: { type: ["string", "null"] }, date: { type: ["string", "null"] },
    items: { type: "array", items: { type: "object", properties: { description: { type: "string" }, amount: { type: "string" } }, required: ["description", "amount"] } },
    discount: { type: ["string", "null"] }, subtotal: { type: ["string", "null"] }, tax: { type: ["string", "null"] },
    tip: { type: ["string", "null"] }, total: { type: ["string", "null"] },
  },
  required: ["merchant", "date", "items", "subtotal", "tax", "total"],
};
const LABEL_TARGET: Record<FieldName, string> = {
  merchant: "business name at the top", date: "date", subtotal: "subtotal amount", tax: "tax amount", total: "total amount",
};

// ---------- tesseract ----------
const run = promisify(execFile);
interface OcrWord { text: string; conf: number; box: Box; line: string }
async function ocr(id: string, t: Truth): Promise<OcrWord[]> {
  const { stdout } = await run("tesseract", [join(OUT, `${id}.jpg`), "stdout", "--psm", "4", "tsv"], { maxBuffer: 1 << 24 });
  return stdout.split("\n").slice(1).map((l) => l.split("\t")).filter((c) => c.length >= 12 && c[0] === "5" && c[11].trim())
    .map((c) => {
      const [left, top, w, h] = [6, 7, 8, 9].map((i) => Number(c[i]));
      return { text: c[11], conf: Number(c[10]), line: `${c[2]}.${c[3]}.${c[4]}`,
        box: { x_min: left / t.widthPx, y_min: top / t.heightPx, x_max: (left + w) / t.widthPx, y_max: (top + h) / t.heightPx } };
    });
}
const tok = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9.]/g, "");
function findInOcr(words: OcrWord[], value: string, numeric = false): { box: Box; conf: number } | null {
  if (numeric) {
    // Models return amounts as bare numbers (15.1) while the page shows "$15.10": compare as money.
    const want = money(value);
    const hit = want === null ? undefined : words.find((w) => /\d\.\d{2}/.test(w.text) && Math.abs((money(w.text) ?? NaN) - Math.abs(want)) < 0.005);
    return hit ? { box: hit.box, conf: hit.conf } : null;
  }
  const target = tok(value);
  if (!target) return null;
  const lines = new Map<string, OcrWord[]>();
  for (const w of words) lines.set(w.line, [...(lines.get(w.line) ?? []), w]);
  for (const ws of lines.values()) {
    for (let i = 0; i < ws.length; i++) {
      let acc = "";
      for (let j = i; j < ws.length && acc.length < target.length + 2; j++) {
        acc += tok(ws[j].text);
        if (acc === target || acc.replace(/\.$/, "") === target) {
          const span = ws.slice(i, j + 1);
          return {
            box: { x_min: Math.min(...span.map((w) => w.box.x_min)), y_min: Math.min(...span.map((w) => w.box.y_min)),
                   x_max: Math.max(...span.map((w) => w.box.x_max)), y_max: Math.max(...span.map((w) => w.box.y_max)) },
            conf: Math.min(...span.map((w) => w.conf)),
          };
        }
      }
    }
  }
  return null;
}

// ---------- phases ----------
const phases = new Set(process.argv.slice(2).length ? process.argv.slice(2) : ["extract", "locate", "scoutboxes", "reasoning", "report"]);
await mkdir(CACHE, { recursive: true });
ledger = await loadLedger();
const truths = new Map<string, Truth>();
for (const d of samples) truths.set(d.id, JSON.parse(await readFile(join(OUT, `${d.id}.truth.json`), "utf8")));

const results: Record<string, any> = {};
const pick = (r: CallRecord | undefined) => r?.result;

try {
  for (const d of samples) {
    const img = await image(d.id);
    const R: any = (results[d.id] = { calls: {} as Record<string, CallRecord> });
    if (phases.has("extract") || phases.has("locate") || phases.has("report")) {
      R.calls.md_query = await call(MD, { task: "query", image: img.dataUri, question: EXTRACT_PROMPT(d.kind), reasoning: false, temperature: 0, max_tokens: 900 }, d.id, `${d.id} md query`);
      R.calls.scout_extract = await call(SCOUT, {
        messages: [
          { role: "system", content: "You extract data from receipts and invoices. Reply with JSON only." },
          { role: "user", content: [{ type: "text", text: EXTRACT_PROMPT(d.kind) }, { type: "image_url", image_url: { url: img.dataUri } }] },
        ],
        response_format: { type: "json_schema", json_schema: EXTRACT_SCHEMA }, temperature: 0, max_tokens: 900,
      }, d.id, `${d.id} scout extract`);
    }
  }
  if (phases.has("locate") || phases.has("report")) {
    for (const d of samples) {
      const img = await image(d.id);
      const R = results[d.id];
      const md = parseJson(pick(R.calls.md_query)?.answer) ?? {};
      for (const f of FIELDS) {
        R.calls[`detect_label_${f}`] = await call(MD, { task: "detect", image: img.dataUri, target: LABEL_TARGET[f], max_objects: 5 }, d.id, `${d.id} detect label ${f}`);
        if (md[f]) {
          R.calls[`detect_value_${f}`] = await call(MD, { task: "detect", image: img.dataUri, target: `the text "${md[f]}"`, max_objects: 5 }, d.id, `${d.id} detect value ${f}`);
          R.calls[`point_value_${f}`] = await call(MD, { task: "point", image: img.dataUri, target: `the text "${md[f]}"`, max_objects: 5 }, d.id, `${d.id} point value ${f}`);
        }
      }
    }
  }
  if (phases.has("scoutboxes") || phases.has("report")) {
    for (const d of samples) {
      const img = await image(d.id);
      const boxSchema = { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4 };
      results[d.id].calls.scout_boxes = await call(SCOUT, {
        messages: [{ role: "user", content: [
          { type: "text", text: `For each of merchant, date, subtotal, tax and total, give the bounding box of the printed value on this ${d.kind} as [x_min, y_min, x_max, y_max], in fractions of the image width and height (0 to 1). Return JSON only.` },
          { type: "image_url", image_url: { url: img.dataUri } }] }],
        response_format: { type: "json_schema", json_schema: { type: "object", properties: Object.fromEntries(FIELDS.map((f) => [f, boxSchema])), required: [...FIELDS] } },
        temperature: 0, max_tokens: 300,
      }, d.id, `${d.id} scout boxes`);
    }
  }
  if (phases.has("reasoning") || phases.has("report")) {
    const d = samples.find((s) => s.id === "r5-total-mismatch")!;
    const img = await image(d.id);
    results[d.id].calls.md_query_reasoning = await call(MD, { task: "query", image: img.dataUri, question: EXTRACT_PROMPT(d.kind), reasoning: true, temperature: 0, max_tokens: 4000 }, d.id, `${d.id} md query (reasoning on)`);
  }
} catch (e) {
  console.error(String(e));
}

// ---------- report ----------
if (phases.has("report")) {
  const rows: any[] = [];
  const agg = { mdRight: 0, scRight: 0, n: 0, labelIou: [] as number[], labelHit: 0, valueIou: [] as number[], valueHit: 0, pointHit: 0, scoutHit: 0, ocrHit: 0, ocrFound: 0, nLoc: 0,
    wrongFields: 0, wrongFlagged: 0, flags: 0 };
  for (const d of samples) {
    const t = truths.get(d.id)!;
    const R = results[d.id];
    const md = parseJson(pick(R.calls.md_query)?.answer) ?? {};
    const sc = parseJson(pick(R.calls.scout_extract)?.response) ?? {};
    const sb = parseJson(pick(R.calls.scout_boxes)?.response) ?? {};
    const words = await ocr(d.id, t);

    // arithmetic on Moondream's read
    const items = Array.isArray(md.items) ? md.items.map((i: any) => money(i.amount) ?? 0) : [];
    const itemsSum = items.reduce((a: number, b: number) => a + b, 0);
    const [sub, tax, tot, tip, disc] = ["subtotal", "tax", "total", "tip", "discount"].map((k) => money(md[k]));
    const itemsOk = sub !== null && (Math.abs(itemsSum - sub) < 0.015 || Math.abs(itemsSum - Math.abs(disc ?? 0) - sub) < 0.015);
    const totalOk = sub !== null && tax !== null && tot !== null && Math.abs(sub + tax + (tip ?? 0) - tot) < 0.015;

    for (const f of FIELDS) {
      const truth = truthValue(d, f);
      const mdV = normField(f, md[f]);
      const scV = normField(f, sc[f]);
      const mdRight = same(mdV, truth), scRight = same(scV, truth);
      const tb = t.boxes[f];
      const lab = pick(R.calls[`detect_label_${f}`])?.objects?.[0];
      const val = pick(R.calls[`detect_value_${f}`])?.objects?.[0];
      const pt = pick(R.calls[`point_value_${f}`])?.points?.[0];
      const sbox = Array.isArray(sb[f]) && sb[f].length === 4 ? { x_min: sb[f][0], y_min: sb[f][1], x_max: sb[f][2], y_max: sb[f][3] } : null;
      const found = md[f] ? findInOcr(words, String(md[f]), f !== "merchant" && f !== "date") : null;
      const labB = lab ? toUnit(lab, t) : null, valB = val ? toUnit(val, t) : null;
      const ptU = pt ? (Math.max(pt.x, pt.y) > 1.0001 ? { x: pt.x / t.widthPx, y: pt.y / t.heightPx } : pt) : null;
      const loc = {
        labelIou: labB ? iou(labB, tb) : 0, labelHit: labB ? inside(...centre(labB), tb) : false,
        valueIou: valB ? iou(valB, tb) : 0, valueHit: valB ? inside(...centre(valB), tb) : false,
        pointHit: ptU ? inside(ptU.x, ptU.y, tb) : false,
        scoutHit: sbox ? inside(...centre(sbox), tb) : false, scoutIou: sbox ? iou(sbox, tb) : 0,
        ocrFound: !!found, ocrIou: found ? iou(found.box, tb) : 0, ocrHit: found ? inside(...centre(found.box), tb) : false, ocrConf: found?.conf ?? null,
      };
      const flags: string[] = [];
      if (!same(mdV, scV)) flags.push("models disagree");
      if (!found) flags.push("not found on page");
      if (!totalOk && (f === "total" || f === "subtotal" || f === "tax")) flags.push("totals don't add up");
      if (!itemsOk && f === "subtotal") flags.push("items don't sum to subtotal");
      agg.n++; agg.mdRight += +mdRight; agg.scRight += +scRight;
      agg.labelIou.push(loc.labelIou); agg.labelHit += +loc.labelHit; agg.valueIou.push(loc.valueIou); agg.valueHit += +loc.valueHit;
      agg.pointHit += +loc.pointHit; agg.scoutHit += +loc.scoutHit; agg.ocrFound += +loc.ocrFound; agg.ocrHit += +loc.ocrHit;
      const wrong = !mdRight;
      agg.wrongFields += +wrong; agg.flags += +(flags.length > 0); agg.wrongFlagged += +(wrong && flags.length > 0);
      rows.push({ doc: d.id, field: f, truth, moondream: md[f] ?? null, mdRight, scout: sc[f] ?? null, scRight, ...loc, flags });
    }
    rows.push({ doc: d.id, field: "_arith", itemsSum: +itemsSum.toFixed(2), itemsOk, totalOk });
  }
  const cost = Object.values(results).flatMap((r: any) => Object.entries(r.calls as Record<string, CallRecord>));
  const byKind = (re: RegExp) => {
    const cs = cost.filter(([k]) => re.test(k)).map(([, c]) => c);
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
    return { n: cs.length, avgIn: Math.round(avg(cs.map((c) => c.inTok))), avgOut: Math.round(avg(cs.map((c) => c.outTok))),
      avgNeurons: +avg(cs.map((c) => c.neurons)).toFixed(1), avgMs: Math.round(avg(cs.map((c) => c.ms))) };
  };
  const mean = (xs: number[]) => +(xs.reduce((a, b) => a + b, 0) / (xs.length || 1)).toFixed(2);
  const summary = {
    ledger,
    cost: { md_query: byKind(/^md_query$/), md_query_reasoning: byKind(/^md_query_reasoning$/), scout_extract: byKind(/^scout_extract$/),
      md_detect: byKind(/^detect_/), md_point: byKind(/^point_/), scout_boxes: byKind(/^scout_boxes$/) },
    extraction: { fields: agg.n, moondreamCorrect: agg.mdRight, scoutCorrect: agg.scRight },
    location: { fields: agg.n, mdDetectLabel: { centreHits: agg.labelHit, meanIou: mean(agg.labelIou) }, mdDetectValue: { centreHits: agg.valueHit, meanIou: mean(agg.valueIou) },
      mdPointValue: { hits: agg.pointHit }, scoutBoxes: { centreHits: agg.scoutHit }, tesseract: { found: agg.ocrFound, centreHits: agg.ocrHit } },
    doubt: { wrongFields: agg.wrongFields, wrongAndFlagged: agg.wrongFlagged, fieldsFlagged: agg.flags },
  };
  await writeFile(join(OUT, "report.json"), JSON.stringify({ summary, rows, raw: Object.fromEntries(Object.entries(results).map(([k, v]: any) => [k, Object.fromEntries(Object.entries(v.calls).map(([n, c]: any) => [n, { ...c }]))])) }, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}
