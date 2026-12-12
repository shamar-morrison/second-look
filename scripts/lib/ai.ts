// Workers AI calls for build-time scripts: through the local proxy (pnpm proxy), with a response cache
// and a daily Neuron ledger that refuses to start a call that could cross the budget.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { READER, SECOND, unwrap, withStreamOff, type AiCall, type AiRunner } from "../../src/pipeline/ai.ts";

export const MD = SECOND;
export const SCOUT = READER;
// Per UTC day. The free allowance is 10,000 Neurons on both Workers plans and nothing else on the account
// uses Workers AI; 9,000 leaves a margin, so build runs stay at $0.
export const BUDGET_NEURONS = Number(process.env.NEURON_BUDGET ?? 9000);

const ROOT = join(import.meta.dirname, "..", "..");
const CACHE = join(ROOT, ".cache", "ai");
const LEDGER = join(CACHE, "ledger.json");
const PROXY = process.env.AI_PROXY ?? "http://127.0.0.1:8799";

export interface CallRecord { model: string; label: string; ms: number; inTok: number; outTok: number; neurons: number; result: any; error?: string }
interface Ledger { date: string; neurons: number; calls: number; note?: string }

const today = () => new Date().toISOString().slice(0, 10);
let ledger: Ledger | null = null;
const seen: CallRecord[] = [];

async function loadLedger(): Promise<Ledger> {
  if (ledger && ledger.date === today()) return ledger;
  await mkdir(CACHE, { recursive: true });
  const spikeLedger = join(ROOT, "spike", ".cache", "ledger.json");
  if (!existsSync(LEDGER) && existsSync(spikeLedger)) await copyFile(spikeLedger, LEDGER); // carry over day-1 spend
  const l: Ledger = existsSync(LEDGER) ? JSON.parse(await readFile(LEDGER, "utf8")) : { date: today(), neurons: 0, calls: 0 };
  ledger = l.date === today() ? l : { date: today(), neurons: 0, calls: 0 };
  return ledger;
}
export async function spentToday() { return (await loadLedger()).neurons; }

const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex").slice(0, 24);
export async function dataUri(path: string) {
  const buf = await readFile(path);
  return { uri: `data:image/jpeg;base64,${buf.toString("base64")}`, hash: sha(buf) };
}

export async function callAI(model: string, input: Record<string, unknown>, image: { uri: string; hash: string }, label: string): Promise<CallRecord> {
  const keyInput = JSON.stringify(input).replaceAll(image.uri, `img:${image.hash}`);
  const file = join(CACHE, `${sha(model + keyInput)}.json`);
  if (existsSync(file)) return JSON.parse(await readFile(file, "utf8"));

  const l = await loadLedger();
  const same = seen.filter((c) => c.model === model).map((c) => c.neurons);
  const estimate = same.length ? Math.max(...same) * 1.5 : 150;
  if (l.neurons + estimate > BUDGET_NEURONS) {
    throw new Error(`budget stop: ${l.neurons.toFixed(0)} Neurons used today, next call ~${estimate.toFixed(0)}, budget ${BUDGET_NEURONS}`);
  }
  const res = await fetch(PROXY, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, input: withStreamOff(model, input) }) });
  const body: any = await res.json();
  const u = unwrap(model, body.result);
  const rec: CallRecord = { model, label, ms: body.ms ?? 0, inTok: u.inTok, outTok: u.outTok, neurons: u.neurons, result: body.ok ? u.result : null, error: body.ok ? undefined : body.error };
  // A failed call may still have been billed: count the estimate if nothing was reported.
  l.neurons += rec.neurons || (body.ok ? 0 : estimate);
  l.calls += 1;
  await writeFile(LEDGER, JSON.stringify(l));
  seen.push(rec);
  if (body.ok) await writeFile(file, JSON.stringify(rec));
  return rec;
}

/** A pipeline runner for one document image (the image is what the cache key leaves out). */
export function buildRunner(image: { uri: string; hash: string }): AiRunner {
  return {
    async run(model, input, label): Promise<AiCall> {
      const c = await callAI(model, input, image, label);
      if (c.error) throw new Error(`${label}: ${c.error}`);
      return { result: c.result, neurons: c.neurons, ms: c.ms };
    },
  };
}
