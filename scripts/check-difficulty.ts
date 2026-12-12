// Day 2: are the samples hard enough? Runs extraction only (Moondream + Scout) on every sample and
// reports which fields each model gets wrong, and whether the simple doubt signals catch those errors.
// Needs the local proxy: pnpm proxy
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { MD, SCOUT, callAI, dataUri, spentToday, type CallRecord } from "./lib/ai.ts";
import { normText, parseDate, parseJsonObject, parseMoney } from "../src/pipeline/normalise.ts";
import { readerInput, secondInput } from "../src/pipeline/ai.ts";

const ROOT = join(import.meta.dirname, "..");
const FIELDS = ["merchant", "date", "subtotal", "tax", "total"] as const;
type Field = (typeof FIELDS)[number];

interface Truth {
  id: string; kind: string; title: string; difficulty: string; currency: string; image: string; expectFlag: string | null;
  fields: Record<Field, { value: any; accept?: string[] }>;
  extras: { itemsSum: number };
}

function value(f: Field, read: Record<string, any>, dayFirst: boolean) {
  if (f === "merchant") return read.merchant ? normText(read.merchant) : null;
  if (f === "date") return parseDate(read.date_iso) ?? parseDate(read.date, dayFirst);
  const n = parseMoney(read[f]);
  return n === 0 && f !== "total" ? null : n; // "0" tax or subtotal means "not printed"
}
function correct(f: Field, v: any, t: Truth["fields"][Field], itemsSum: number) {
  if (f === "merchant") return v !== null && (t.accept ?? [t.value]).some((a) => normText(a) === v);
  // No subtotal printed: the items' sum is a fair reading of "subtotal", so accept it as well as null.
  if (f === "subtotal" && t.value === null) return v === null || (typeof v === "number" && Math.abs(v - itemsSum) < 0.005);
  if (t.value === null) return v === null;
  if (f === "date") return v === t.value;
  return typeof v === "number" && Math.abs(v - t.value) < 0.005;
}
const sameRead = (f: Field, a: any, b: any) =>
  a === null || b === null ? a === b
  : typeof a === "number" ? Math.abs(a - b) < 0.005
  : f === "merchant" ? a.includes(b) || b.includes(a) // "blueheron" vs "blueheronkitchenandbar"
  : a === b;

/**
 * Arithmetic on one model's read. Items not adding up casts doubt on the line items (not a scored
 * field). Totals not adding up casts doubt on the money fields where the two models disagree; if
 * they agree on all of them, on all three.
 */
function arithmetic(r: Record<string, any>, disagree: Set<Field>): { field: Field | "items"; why: string }[] {
  const m = (k: string) => parseMoney(r[k]) ?? 0;
  const out: { field: Field | "items"; why: string }[] = [];
  const items = Array.isArray(r.items) ? r.items.reduce((a: number, i: any) => a + (parseMoney(i?.amount) ?? 0), 0) : null;
  const sub = parseMoney(r.subtotal);
  const total = parseMoney(r.total);
  if (total === null) return [{ field: "total", why: "no total read" }];
  if (items !== null && sub !== null && Math.abs(items - sub) > 0.015) out.push({ field: "items", why: "items don't sum to subtotal" });
  const base = sub ?? items ?? 0;
  // Don't trust the model's tax_included flag (Moondream sets it wrongly): accept either reading.
  const beforeTax = base - m("discount") + m("fees") + m("tip");
  const addsUp = [beforeTax + m("tax"), beforeTax].some((e) => Math.abs(e - total) <= 0.015);
  if (!addsUp) {
    const money: Field[] = ["subtotal", "tax", "total"];
    const suspects = money.filter((f) => disagree.has(f));
    for (const f of suspects.length ? suspects : money) out.push({ field: f, why: "totals don't add up" });
  }
  return out;
}

const manifest: { id: string }[] = JSON.parse(await readFile(join(ROOT, "samples", "manifest.json"), "utf8"));
const rows: any[] = [];
let stopped: string | null = null;
const itemFlags: string[] = [];
for (const { id } of manifest) {
  const t: Truth = JSON.parse(await readFile(join(ROOT, "samples", "truth", `${id}.json`), "utf8"));
  const img = await dataUri(join(ROOT, "public", t.image));
  let md: CallRecord, sc: CallRecord;
  try {
    md = await callAI(MD, secondInput(t.kind, img.uri), img, `${id} md`);
    sc = await callAI(SCOUT, readerInput(t.kind, img.uri), img, `${id} scout`);
  } catch (e) {
    stopped = String(e);
    break;
  }
  const mdRead = parseJsonObject(md.result?.answer) ?? {};
  const scRead = parseJsonObject(sc.result?.response) ?? {};
  const dayFirst = t.currency === "£" || t.currency === "€";
  const disagree = new Set(FIELDS.filter((f) => !sameRead(f, value(f, mdRead, dayFirst), value(f, scRead, dayFirst))));
  const arith = arithmetic(mdRead, disagree);
  if (arith.some((a) => a.field === "items")) itemFlags.push(id);
  for (const f of FIELDS) {
    const mv = value(f, mdRead, dayFirst), sv = value(f, scRead, dayFirst);
    const flags = [...(disagree.has(f) ? ["models disagree"] : []), ...arith.filter((a) => a.field === f).map((a) => a.why)];
    rows.push({
      id, difficulty: t.difficulty, field: f, truth: t.fields[f].value,
      moondream: mdRead[f === "date" ? "date_iso" : f] ?? null, mdOk: correct(f, mv, t.fields[f], t.extras.itemsSum),
      scout: scRead[f === "date" ? "date_iso" : f] ?? null, scOk: correct(f, sv, t.fields[f], t.extras.itemsSum),
      flags: [...new Set(flags)], expectFlag: t.expectFlag,
    });
  }
}

const docs = [...new Set(rows.map((r) => r.id))];
const n = rows.length;
const mdWrong = rows.filter((r) => !r.mdOk);
const summary = {
  neuronsUsedToday: Math.round(await spentToday()),
  documents: docs.length,
  fields: n,
  moondreamCorrect: n - mdWrong.length,
  scoutCorrect: rows.filter((r) => r.scOk).length,
  bothWrong: rows.filter((r) => !r.mdOk && !r.scOk).length,
  moondreamWrongFlagged: mdWrong.filter((r) => r.flags.length).length,
  moondreamWrong: mdWrong.length,
  // A flag on a correct field of a document that really is inconsistent (expectFlag) is wanted, not a false alarm.
  falseAlarms: rows.filter((r) => r.mdOk && r.flags.length && !r.expectFlag).length,
  lineItemFlags: itemFlags,
  expectedFlagsRaised: docs.filter((id) => rows.some((r) => r.id === id && r.expectFlag && r.flags.length)).length,
  byDifficulty: Object.fromEntries(["easy", "medium", "hard"].map((d) => {
    const rs = rows.filter((r) => r.difficulty === d);
    return [d, { fields: rs.length, moondream: rs.filter((r) => r.mdOk).length, scout: rs.filter((r) => r.scOk).length }];
  })),
  stopped,
};
await mkdir(join(ROOT, "reports"), { recursive: true });
await writeFile(join(ROOT, "reports", "day2-difficulty.json"), JSON.stringify({ summary, rows }, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
console.log("\nfields either model got wrong:");
for (const r of rows.filter((r) => !r.mdOk || !r.scOk)) {
  console.log(`${r.id.padEnd(28)} ${r.field.padEnd(9)} truth=${JSON.stringify(r.truth)} md=${JSON.stringify(r.moondream)}${r.mdOk ? "✓" : "✗"} scout=${JSON.stringify(r.scout)}${r.scOk ? "✓" : "✗"} flags=[${r.flags.join("; ")}]`);
}
console.log("\nfalse alarms (Moondream right but flagged):");
for (const r of rows.filter((r) => r.mdOk && r.flags.length && !r.expectFlag)) console.log(`${r.id.padEnd(28)} ${r.field.padEnd(9)} ${r.flags.join("; ")}`);
