// The Worker: serves the built site from static assets, plus two small API routes for live re-runs.
//   GET  /api/live            how many live runs are left today
//   POST /api/rerun/:id       read one sample again with Workers AI (counts against the daily cap)
// Visitors only ever pick the made-up samples, so nothing they send reaches the models.
import { DurableObject } from "cloudflare:workers";
import { unwrap, withStreamOff, type AiRunner } from "../src/pipeline/ai.ts";
import { readDocument } from "../src/pipeline/pipeline.ts";
import type { OcrWord, SampleInfo } from "../src/pipeline/types.ts";

const today = () => new Date().toISOString().slice(0, 10);
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** One counter per UTC day. A single Durable Object instance makes the count exact under concurrency. */
export class DailyBudget extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS runs (day TEXT PRIMARY KEY, used INTEGER NOT NULL)");
    });
  }

  private used(day: string): number {
    const row = this.ctx.storage.sql.exec<{ used: number }>("SELECT used FROM runs WHERE day = ?", day).toArray()[0];
    return row?.used ?? 0;
  }

  status(day: string, cap: number) {
    const used = this.used(day);
    return { used, cap, left: Math.max(0, cap - used) };
  }

  /** Takes one run if any are left. */
  reserve(day: string, cap: number) {
    const used = this.used(day);
    if (used >= cap) return { ok: false, used, cap, left: 0 };
    this.ctx.storage.sql.exec(
      "INSERT INTO runs (day, used) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET used = used + 1",
      day,
    );
    this.ctx.storage.sql.exec("DELETE FROM runs WHERE day < ?", day); // keep only today
    return { ok: true, used: used + 1, cap, left: cap - used - 1 };
  }
}

function aiRunner(env: Env): AiRunner {
  return {
    async run(model, input) {
      const started = Date.now();
      const raw = await env.AI.run(model as keyof AiModels, withStreamOff(model, input) as never);
      const u = unwrap(model, raw);
      return { result: u.result, neurons: u.neurons, ms: Date.now() - started };
    },
  };
}

async function asset<T>(env: Env, request: Request, path: string, as: "json" | "text"): Promise<T | null> {
  const res = await env.ASSETS.fetch(new URL(path, request.url));
  if (!res.ok) return null;
  return (as === "json" ? await res.json() : await res.text()) as T;
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const cap = Number(env.LIVE_RUNS_PER_DAY) || 0;
    const budget = env.BUDGET.get(env.BUDGET.idFromName("live-runs"));

    if (url.pathname === "/api/live" && request.method === "GET") {
      return json(await budget.status(today(), cap));
    }

    const m = url.pathname.match(/^\/api\/rerun\/([a-z0-9-]+)$/);
    if (m && request.method === "POST") {
      const samples = await asset<SampleInfo[]>(env, request, "/data/samples.json", "json");
      const sample = samples?.find((s) => s.id === m[1]);
      if (!sample) return json({ error: "unknown-sample" }, 404);

      // Load what the run needs before taking a slot, so a missing file doesn't use one up.
      const [image, ocr] = await Promise.all([
        asset<string>(env, request, `/data/b64/${sample.id}.txt`, "text"),
        asset<OcrWord[]>(env, request, `/data/ocr/${sample.id}.json`, "json"),
      ]);
      if (!image || !ocr) return json({ error: "sample-files-missing" }, 500);

      const slot = await budget.reserve(today(), cap);
      if (!slot.ok) return json({ error: "daily-limit", ...slot }, 429);
      try {
        const result = await readDocument(aiRunner(env), {
          id: sample.id, kind: sample.kind, readerImage: image, secondImage: image, ocr, live: true,
        });
        return json({ result, live: { left: slot.left, cap } });
      } catch (e) {
        // Most likely the account's free daily Workers AI allowance is used up: the page falls back to the stored result.
        console.error("live run failed", String(e));
        return json({ error: "ai-unavailable", live: { left: slot.left, cap } }, 503);
      }
    }

    if (url.pathname.startsWith("/api/")) return json({ error: "not-found" }, 404);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
