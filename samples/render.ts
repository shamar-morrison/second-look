// Sample generator: checks each document's arithmetic, renders it with Playwright, and records the
// ground truth (field values plus where each value sits on the image, as 0..1 boxes).
//
//   pnpm samples            render all
//   pnpm samples d07 d12    render only ids starting with these prefixes
//
// Outputs: public/samples/<id>.jpg, samples/truth/<id>.json, samples/manifest.json
// Fonts come from macOS (Courier New, Noteworthy, Bradley Hand, Andale Mono, Copperplate), so
// re-render on a Mac to get identical images; the committed images are the reference.
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { docs, type DocSpec, type SummaryLine } from "./docs.ts";

const ROOT = join(import.meta.dirname, "..");
const IMG_DIR = join(ROOT, "public", "samples");
const TRUTH_DIR = join(import.meta.dirname, "truth");

export type Box = { x_min: number; y_min: number; x_max: number; y_max: number };
export const FIELDS = ["merchant", "date", "subtotal", "tax", "total"] as const;
export type FieldName = (typeof FIELDS)[number];

// ---------- arithmetic ----------
const r2 = (x: number) => Math.round(x * 100 + 1e-6) / 100;
const near = (a: number, b: number) => Math.abs(a - b) < 0.005;

interface Resolved extends SummaryLine { value: number }
interface Computed {
  lines: Resolved[];
  itemsSum: number;
  subtotal: number | null;
  tax: number | null;
  total: number;
  tip: number;
  fees: number;
  discount: number;
  problems: string[];
}

export function compute(d: DocSpec): Computed {
  const problems: string[] = [];
  const itemsSum = r2(d.items.reduce((a, i) => a + i.amount, 0));
  const get = (role: string) => d.summary.filter((l) => l.role === role);
  const need = (l: SummaryLine) => {
    if (l.amount === undefined) throw new Error(`${d.id}: "${l.label}" (${l.role}) needs an explicit amount`);
    return l.amount;
  };
  const subLine = get("subtotal")[0];
  const subtotal = subLine ? (subLine.amount ?? itemsSum) : null;
  if (subtotal !== null && !near(subtotal, itemsSum)) problems.push("items don't sum to subtotal");
  const base0 = subtotal ?? itemsSum;
  const discount = r2(get("discount").reduce((a, l) => a + need(l), 0));
  const fees = r2(get("fee").reduce((a, l) => a + need(l), 0));
  const tip = r2(get("tip").reduce((a, l) => a + need(l), 0));
  const taxAdded = get("tax").map((l) => l.amount ?? r2((l.base ?? base0 - discount) * (l.rate ?? NaN)));
  const expectedTotal = r2(base0 - discount + fees + taxAdded.reduce((a, b) => a + b, 0) + tip);
  const totals = get("total");
  if (totals.length !== 1) throw new Error(`${d.id}: needs exactly one total line`);
  const total = totals[0].amount ?? expectedTotal;
  if (!near(total, expectedTotal)) problems.push("totals don't add up");

  let paid = 0;
  let taxIdx = 0;
  const lines: Resolved[] = d.summary.map((l) => {
    let value: number;
    switch (l.role) {
      case "subtotal": value = subtotal!; break;
      case "tax": value = taxAdded[taxIdx++]; break;
      case "tax_included": value = l.amount ?? r2((l.base ?? total) * (l.rate! / (1 + l.rate!))); break;
      case "total": value = total; break;
      case "payment": value = need(l); paid = r2(paid + value); break;
      case "balance": value = need(l); if (!near(value, total - paid)) problems.push(`balance ${value} should be ${r2(total - paid)}`); break;
      case "change": value = need(l); if (!near(value, paid - total)) problems.push(`change ${value} should be ${r2(paid - total)}`); break;
      default: value = need(l);
    }
    return { ...l, value };
  });
  const taxLines = lines.filter((l) => l.role === "tax" || l.role === "tax_included");
  const tax = taxLines.length ? r2(taxLines.reduce((a, l) => a + l.value, 0)) : null;
  return { lines, itemsSum, subtotal, tax, total, tip, fees, discount, problems };
}

function validate(d: DocSpec, c: Computed) {
  const isoDates = d.dates.filter((x) => x.iso);
  if (isoDates.length !== 1) throw new Error(`${d.id}: exactly one date must carry iso`);
  const structural = c.problems.filter((p) => p.startsWith("balance") || p.startsWith("change"));
  if (structural.length) throw new Error(`${d.id}: ${structural.join("; ")}`);
  if (c.problems.length && !d.expectFlag) throw new Error(`${d.id}: unexpected problems: ${c.problems.join("; ")}`);
  if (!c.problems.length && d.expectFlag) throw new Error(`${d.id}: expectFlag "${d.expectFlag}" but the document is consistent`);
}

// ---------- HTML ----------
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
function money(d: DocSpec, n: number): string {
  const [int, dec] = Math.abs(n).toFixed(2).split(".");
  const sep = d.decimal === "," ? "." : ",";
  const body = `${int.replace(/\B(?=(\d{3})+(?!\d))/g, sep)}${d.decimal ?? "."}${dec}`;
  const sign = n < 0 ? "-" : "";
  return d.currencyAfter ? `${sign}${body} ${d.currency}` : `${sign}${d.currency}${body}`;
}
const FIELD_OF: Partial<Record<string, FieldName>> = { subtotal: "subtotal", tax: "tax", tax_included: "tax", total: "total" };

function valueSpan(d: DocSpec, l: Resolved): string {
  const field = FIELD_OF[l.role];
  const stain = field && d.look?.stainOn === field ? '<i class="stain"></i>' : "";
  const shown = l.role === "discount" ? -l.value : l.value;
  return `<span class="val${l.hand ? " hand" : ""}"${field ? ` data-field="${field}"` : ""}>${esc(money(d, shown))}${stain}</span>`;
}

function datesHtml(d: DocSpec, cls: string) {
  return d.dates
    .map((x) => `<div class="${cls}">${x.label ? `${esc(x.label)}: ` : ""}<span${x.iso ? ' data-field="date"' : ""}>${esc(x.text)}</span></div>`)
    .join("");
}

function receiptHtml(d: DocSpec, c: Computed): string {
  const merchant =
    d.merchantStyle === "logo"
      ? `<div class="center logo"><span data-field="merchant">${esc(d.merchant)}</span></div>${d.merchantSub ? `<div class="center logo-sub">${esc(d.merchantSub)}</div>` : ""}`
      : `<div class="center merchant"><span data-field="merchant">${esc(d.merchant)}</span></div>`;
  const rows = c.lines
    .map((l) => `<div class="row${l.bold ? " strong" : ""}${l.hand ? " handrow" : ""}"><span>${esc(l.label)}</span>${valueSpan(d, l)}</div>`)
    .join("");
  return `<div class="doc receipt">
    ${merchant}
    ${(d.header ?? []).map((h) => `<div class="center small">${esc(h)}</div>`).join("")}
    <div class="dates">${datesHtml(d, "center small")}</div>
    <hr>
    ${d.items.map((i) => `<div class="row"><span>${i.qty && i.qty > 1 ? `${i.qty} x ` : ""}${esc(i.description)}</span><span>${esc(money(d, i.amount))}</span></div>`).join("")}
    <hr>
    ${rows}
    ${d.footer?.length ? `<hr>${d.footer.map((f) => `<div class="center small">${esc(f)}</div>`).join("")}` : ""}
    ${overlays(d)}
  </div>`;
}

function invoiceHtml(d: DocSpec, c: Computed): string {
  return `<div class="doc invoice">
    <div class="inv-head">
      <div>
        <div class="merchant"><span data-field="merchant">${esc(d.merchant)}</span></div>
        ${(d.header ?? []).map((h) => `<div class="small">${esc(h)}</div>`).join("")}
      </div>
      <div class="right">
        <div class="inv-title">INVOICE</div>
        ${d.invoiceNumber ? `<div class="small">No. ${esc(d.invoiceNumber)}</div>` : ""}
        ${datesHtml(d, "small")}
      </div>
    </div>
    ${d.billTo ? `<div class="small billto">Bill to: ${esc(d.billTo)}</div>` : ""}
    <table>
      <tr><th>Description</th><th>Qty</th><th class="num">Amount</th></tr>
      ${d.items.map((i) => `<tr><td>${esc(i.description)}</td><td>${i.qty ?? 1}</td><td class="num">${esc(money(d, i.amount))}</td></tr>`).join("")}
    </table>
    <div class="totals">
      ${c.lines.map((l) => `<div class="row${l.bold ? " strong" : ""}"><span>${esc(l.label)}</span>${valueSpan(d, l)}</div>`).join("")}
    </div>
    ${(d.footer ?? []).map((f) => `<div class="small">${esc(f)}</div>`).join("")}
    ${overlays(d)}
  </div>`;
}

const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1.2 -0.35'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

function overlays(d: DocSpec): string {
  const L = d.look ?? {};
  const paper = L.paper ?? "#fbfaf6";
  const rgba = (hex: string, a: number) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  const layers: string[] = [];
  if (L.fadeBottom)
    layers.push(`<div class="ov" style="background:linear-gradient(to bottom, transparent 30%, ${rgba(paper, L.fadeBottom * 0.75)} 62%, ${rgba(paper, L.fadeBottom)} 100%)"></div>`);
  if (L.noise) layers.push(`<div class="ov grain" style="opacity:${L.noise}"></div>`);
  if (L.creases)
    layers.push(`<div class="ov" style="background:
      linear-gradient(98deg, transparent 31%, rgba(0,0,0,.10) 31.6%, rgba(255,255,255,.35) 32.4%, transparent 33.5%),
      linear-gradient(12deg, transparent 54%, rgba(0,0,0,.09) 54.5%, rgba(255,255,255,.3) 55.3%, transparent 56.5%),
      linear-gradient(176deg, transparent 70%, rgba(0,0,0,.08) 70.4%, rgba(255,255,255,.3) 71%, transparent 72%)"></div>`);
  if (L.shadow) layers.push(`<div class="ov" style="background:radial-gradient(ellipse at 100% 0%, rgba(0,0,0,.42), transparent 55%)"></div>`);
  return layers.join("");
}

function pageHtml(d: DocSpec, c: Computed): string {
  const L = d.look ?? {};
  const transform = `perspective(1100px) rotateX(${L.tiltX ?? 0}deg) rotateY(${L.tiltY ?? 0}deg) rotate(${L.rotate ?? 0}deg)`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html, body { margin:0; background:${L.backdrop ?? "#d9d6cf"}; }
    #stage { width:1500px; height:1500px; display:flex; align-items:center; justify-content:center; }
    .doc { position:relative; overflow:hidden; background:${L.paper ?? "#fbfaf6"}; color:${L.ink ?? "#1d1d1b"};
           font-family:${L.font ?? "Georgia, serif"}; font-size:${L.fontSize ?? 14}px; line-height:1.45;
           letter-spacing:${L.letterSpacing ?? 0}px; width:${L.width ?? 330}px; transform:${transform};
           filter: blur(${L.blur ?? 0}px) contrast(${L.contrast ?? 1}) brightness(${L.brightness ?? 1});
           box-shadow: 0 6px 22px rgba(0,0,0,.22); }
    .receipt { padding:22px 20px; } .invoice { padding:36px 40px; line-height:1.5; }
    .center { text-align:center; } .small { font-size:0.88em; } .right { text-align:right; }
    .merchant { font-size:1.35em; font-weight:bold; }
    .logo { font-family: Copperplate, "Copperplate Gothic", serif; font-size:2.1em; letter-spacing:6px; font-weight:bold; line-height:1.1; }
    .logo-sub { font-style:italic; letter-spacing:3px; margin-bottom:4px; }
    .dates { margin-top:6px; }
    .row { display:flex; justify-content:space-between; gap:12px; } .strong { font-weight:bold; font-size:1.12em; }
    .val { position:relative; white-space:nowrap; }
    .hand { font-family:"Bradley Hand", "Noteworthy", cursive; font-size:1.45em; color:#1f3d99; display:inline-block; transform:rotate(-3deg); }
    .handrow { align-items:flex-end; border-bottom:1px solid #999; margin:4px 0 6px; }
    .stain { position:absolute; left:-30%; top:-55%; width:150%; height:210%; border-radius:48% 52% 45% 55%;
             background: radial-gradient(circle at 45% 50%, rgba(120,72,30,.55), rgba(120,72,30,.38) 45%, rgba(120,72,30,.12) 68%, transparent 72%); }
    hr { border:none; border-top:1px dashed currentColor; opacity:.6; margin:8px 0; }
    .inv-head { display:flex; justify-content:space-between; gap:24px; } .inv-title { font-size:1.7em; letter-spacing:2px; }
    .billto { margin:18px 0 12px; }
    table { width:100%; border-collapse:collapse; margin-bottom:12px; }
    th, td { text-align:left; padding:5px 4px; border-bottom:1px solid #ccc; } .num { text-align:right; }
    .totals { width:300px; margin-left:auto; margin-bottom:18px; }
    .ov { position:absolute; inset:0; pointer-events:none; }
    .grain { background-image:${GRAIN}; mix-blend-mode:multiply; }
  </style></head><body><div id="stage">${d.kind === "invoice" ? invoiceHtml(d, c) : receiptHtml(d, c)}</div></body></html>`;
}

// ---------- render ----------
const prefixes = process.argv.slice(2);
const selected = prefixes.length ? docs.filter((d) => prefixes.some((p) => d.id.startsWith(p))) : docs;
const computed = new Map(docs.map((d) => [d.id, compute(d)]));
for (const d of docs) validate(d, computed.get(d.id)!);
if (new Set(docs.map((d) => d.id)).size !== docs.length) throw new Error("duplicate ids");

await mkdir(IMG_DIR, { recursive: true });
await mkdir(TRUTH_DIR, { recursive: true });
const browser = await chromium.launch();
const manifest: unknown[] = [];
try {
  for (const d of docs) {
    const c = computed.get(d.id)!;
    const scale = d.look?.scale ?? 2;
    let size = { widthPx: 0, heightPx: 0 };
    if (selected.includes(d)) {
      const ctx = await browser.newContext({ deviceScaleFactor: scale, viewport: { width: 1500, height: 1500 } });
      const page = await ctx.newPage();
      await page.setContent(pageHtml(d, c));
      await page.evaluate(() => document.fonts.ready);
      const margin = 36;
      const r = await page.locator(".doc").evaluate((el) => {
        const b = el.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      });
      const clip = {
        x: Math.max(0, Math.floor(r.x - margin)), y: Math.max(0, Math.floor(r.y - margin)),
        width: Math.ceil(r.w + 2 * margin), height: Math.ceil(r.h + 2 * margin),
      };
      const boxes = await page.$$eval(
        "[data-field]",
        (els, cl) => els.map((e) => {
          const b = e.getBoundingClientRect();
          return { field: e.getAttribute("data-field")!, box: {
            x_min: (b.left - cl.x) / cl.width, y_min: (b.top - cl.y) / cl.height,
            x_max: (b.right - cl.x) / cl.width, y_max: (b.bottom - cl.y) / cl.height } };
        }),
        clip,
      );
      await page.screenshot({ path: join(IMG_DIR, `${d.id}.jpg`), type: "jpeg", quality: d.look?.quality ?? 85, clip });
      await ctx.close();
      size = { widthPx: Math.round(clip.width * scale), heightPx: Math.round(clip.height * scale) };
      const boxesOf = (f: FieldName) => boxes.filter((b) => b.field === f).map((b) => b.box);
      const dateLine = d.dates.find((x) => x.iso)!;
      const truth = {
        id: d.id, title: d.title, kind: d.kind, difficulty: d.difficulty, tests: d.tests,
        image: `samples/${d.id}.jpg`, ...size, currency: d.currency,
        fields: {
          merchant: { value: d.merchantSub ? `${d.merchant} ${d.merchantSub}` : d.merchant, accept: [d.merchant, ...(d.merchantAccept ?? [])], boxes: boxesOf("merchant") },
          date: { value: dateLine.iso, printed: dateLine.text, boxes: boxesOf("date") },
          subtotal: { value: c.subtotal, boxes: boxesOf("subtotal") },
          tax: { value: c.tax, boxes: boxesOf("tax") },
          total: { value: c.total, boxes: boxesOf("total") },
        },
        extras: { itemsSum: c.itemsSum, itemCount: d.items.length, tip: c.tip, fees: c.fees, discount: c.discount },
        consistent: c.problems.length === 0,
        problems: c.problems,
        expectFlag: d.expectFlag ?? null,
      };
      for (const f of FIELDS) {
        const expected = truth.fields[f].value === null ? 0 : f === "tax" ? c.lines.filter((l) => FIELD_OF[l.role] === "tax").length : 1;
        if (truth.fields[f].boxes.length !== expected) throw new Error(`${d.id}: ${f} has ${truth.fields[f].boxes.length} boxes, expected ${expected}`);
      }
      await writeFile(join(TRUTH_DIR, `${d.id}.json`), JSON.stringify(truth, null, 2) + "\n");
      console.log(`rendered ${d.id.padEnd(28)} ${size.widthPx}x${size.heightPx}  ${d.difficulty}`);
    }
    manifest.push({ id: d.id, title: d.title, kind: d.kind, difficulty: d.difficulty, tests: d.tests, image: `samples/${d.id}.jpg` });
  }
} finally {
  await browser.close();
}
await writeFile(join(import.meta.dirname, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`${selected.length} rendered, manifest lists ${manifest.length}`);
