// Day-1 spike: local-only proxy so Node scripts can call Workers AI through the binding (uses Wrangler's login).
const ALLOWED = new Set(["@cf/moondream/moondream3.1-9B-A2B", "@cf/meta/llama-4-scout-17b-16e-instruct"]);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST") return new Response("POST only", { status: 405 });
    const { model, input } = (await request.json()) as { model: string; input: Record<string, unknown> };
    if (!ALLOWED.has(model)) return Response.json({ ok: false, error: `model not allowed: ${model}` }, { status: 400 });
    const started = Date.now();
    try {
      let result: unknown = await env.AI.run(model as keyof AiModels, input as never);
      const kind = result?.constructor?.name ?? typeof result;
      // Some models come back as a stream or Response rather than a plain object: read them as text, then JSON if possible.
      if (result instanceof ReadableStream) result = await new Response(result).text();
      else if (result instanceof Response) result = await result.text();
      if (typeof result === "string") { try { result = JSON.parse(result); } catch { /* keep text */ } }
      return Response.json({ ok: true, ms: Date.now() - started, kind, result });
    } catch (e) {
      return Response.json({ ok: false, ms: Date.now() - started, error: String(e) }, { status: 502 });
    }
  },
};
