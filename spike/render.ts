// Renders spike samples to JPEG and records ground-truth boxes (normalised 0..1) for each field.
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { samples, type SampleDoc } from "./samples.ts";

const OUT = join(import.meta.dirname, "out");

const fmt = (d: SampleDoc, n: number) =>
  `${d.currency}${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function receiptHtml(d: SampleDoc): string {
  const row = (label: string, value: string, field?: string, strong = false) =>
    `<div class="row${strong ? " strong" : ""}"><span>${esc(label)}</span><span${field ? ` data-field="${field}"` : ""}>${esc(value)}</span></div>`;
  return `
  <div class="doc receipt">
    <div class="center merchant" data-field="merchant">${esc(d.merchant)}</div>
    ${d.address.map((a) => `<div class="center small">${esc(a)}</div>`).join("")}
    <div class="center small" style="margin-top:6px"><span data-field="date">${esc(d.date)}</span></div>
    <hr>
    ${d.items.map((i) => row(`${i.qty > 1 ? `${i.qty} x ` : ""}${i.description}`, fmt(d, i.amount))).join("")}
    <hr>
    ${d.discount ? row("Member Discount", `-${fmt(d, d.discount)}`) : ""}
    ${row("Subtotal", fmt(d, d.subtotal), "subtotal")}
    ${row(d.taxLabel, fmt(d, d.tax), "tax")}
    ${d.tip !== undefined ? row("Tip", fmt(d, d.tip)) : ""}
    ${row("TOTAL", fmt(d, d.total), "total", true)}
    <hr>
    ${d.footer.map((f) => `<div class="center small">${esc(f)}</div>`).join("")}
  </div>`;
}

function invoiceHtml(d: SampleDoc): string {
  return `
  <div class="doc invoice">
    <div class="inv-head">
      <div>
        <div class="merchant" data-field="merchant">${esc(d.merchant)}</div>
        ${d.address.map((a) => `<div class="small">${esc(a)}</div>`).join("")}
      </div>
      <div class="right">
        <div class="inv-title">INVOICE</div>
        <div class="small">No. ${esc(d.invoiceNumber ?? "")}</div>
        <div class="small">Date: <span data-field="date">${esc(d.date)}</span></div>
      </div>
    </div>
    <div class="small billto">Bill to: Harper &amp; Vine Events, 3 Elm Court, Halworth</div>
    <table>
      <tr><th>Description</th><th>Qty</th><th class="num">Amount</th></tr>
      ${d.items.map((i) => `<tr><td>${esc(i.description)}</td><td>${i.qty}</td><td class="num">${fmt(d, i.amount)}</td></tr>`).join("")}
    </table>
    <div class="totals">
      <div class="row"><span>Subtotal</span><span data-field="subtotal">${fmt(d, d.subtotal)}</span></div>
      <div class="row"><span>${esc(d.taxLabel)}</span><span data-field="tax">${fmt(d, d.tax)}</span></div>
      <div class="row strong"><span>Total due</span><span data-field="total">${fmt(d, d.total)}</span></div>
    </div>
    ${d.footer.map((f) => `<div class="small">${esc(f)}</div>`).join("")}
  </div>`;
}

function page(d: SampleDoc): string {
  const w = d.wear;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body { margin:0; background:#d9d6cf; }
    #stage { display:inline-block; padding:28px; background:#d9d6cf; }
    .doc { background:#fbfaf6; color:#1d1d1b; transform: rotate(${w.rotateDeg}deg);
           filter: blur(${w.blurPx}px) contrast(${w.contrast}) brightness(${w.brightness}); }
    .receipt { width:340px; padding:22px 20px; font: 14px/1.45 "Courier New", monospace; }
    .invoice { width:620px; padding:36px 40px; font: 14px/1.5 Georgia, serif; }
    .center { text-align:center; } .small { font-size:12.5px; } .right { text-align:right; }
    .merchant { font-size:19px; font-weight:bold; }
    .row { display:flex; justify-content:space-between; gap:12px; } .strong { font-weight:bold; font-size:16px; }
    hr { border:none; border-top:1px dashed #555; margin:8px 0; }
    .inv-head { display:flex; justify-content:space-between; } .inv-title { font-size:24px; letter-spacing:2px; }
    .billto { margin:18px 0 12px; }
    table { width:100%; border-collapse:collapse; margin-bottom:12px; }
    th, td { text-align:left; padding:5px 4px; border-bottom:1px solid #ccc; } .num { text-align:right; }
    .totals { width:260px; margin-left:auto; margin-bottom:18px; }
  </style></head><body><div id="stage">${d.kind === "invoice" ? invoiceHtml(d) : receiptHtml(d)}</div></body></html>`;
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  for (const d of samples) {
    await p.setContent(page(d));
    const stage = p.locator("#stage");
    const sb = (await stage.boundingBox())!;
    const boxes = await p.$$eval(
      "[data-field]",
      (els, s) =>
        Object.fromEntries(
          els.map((e) => {
            const r = e.getBoundingClientRect();
            return [
              e.getAttribute("data-field"),
              { x_min: (r.left - s.x) / s.width, y_min: (r.top - s.y) / s.height, x_max: (r.right - s.x) / s.width, y_max: (r.bottom - s.y) / s.height },
            ];
          }),
        ),
      sb,
    );
    const img = join(OUT, `${d.id}.jpg`);
    await stage.screenshot({ path: img, type: "jpeg", quality: 85 });
    await writeFile(
      join(OUT, `${d.id}.truth.json`),
      JSON.stringify({ id: d.id, widthPx: Math.round(sb.width * 2), heightPx: Math.round(sb.height * 2), boxes }, null, 2),
    );
    console.log(`rendered ${d.id} (${Math.round(sb.width * 2)}x${Math.round(sb.height * 2)})`);
  }
} finally {
  await browser.close();
}
