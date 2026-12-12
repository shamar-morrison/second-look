// Workers AI models, their prompts, and how to read their outputs. Runtime-agnostic.

export const READER = "@cf/meta/llama-4-scout-17b-16e-instruct"; // main reader (94/95 fields in the day-2 check)
export const SECOND = "@cf/moondream/moondream3.1-9B-A2B"; // second reader and locator (detect)

// Neurons per token, from https://developers.cloudflare.com/workers-ai/platform/pricing/ (checked 2026-12-12).
// Only used when a response doesn't report its own Neuron count.
const RATES: Record<string, { in: number; out: number }> = {
  [SECOND]: { in: 27273 / 1e6, out: 90909 / 1e6 },
  [READER]: { in: 24545 / 1e6, out: 77273 / 1e6 },
};

export interface AiCall { result: any; neurons: number; ms: number; error?: string }
/** Runs one model call. The build scripts cache and budget; the Worker calls env.AI directly. */
export interface AiRunner { run(model: string, input: Record<string, unknown>, label: string): Promise<AiCall> }

/** Moondream through the binding streams unless stream:false is sent, and detect/point refuse to stream. */
export const withStreamOff = (model: string, input: Record<string, unknown>) =>
  model === SECOND ? { ...input, stream: false } : input;

/** Moondream wraps its output as { result, usage: { neurons } }; Scout returns { response, usage }. */
export function unwrap(model: string, raw: any): { result: any; neurons: number; inTok: number; outTok: number } {
  const outer = raw ?? {};
  const result = model === SECOND && outer.result ? outer.result : outer;
  const inTok = result.metrics?.input_tokens ?? outer.usage?.prompt_tokens ?? 0;
  const outTok = result.metrics?.output_tokens ?? outer.usage?.completion_tokens ?? 0;
  const billed = typeof outer.usage?.neurons === "number" ? outer.usage.neurons : null;
  return { result, inTok, outTok, neurons: billed ?? inTok * (RATES[model]?.in ?? 0) + outTok * (RATES[model]?.out ?? 0) };
}

// The extraction contract. Definitions are part of the spec: "total" is the purchase total, not a
// payment, balance or change line; "tax" is all tax charged, added up.
// Keep this text byte-for-byte stable: build-time responses are cached by their exact input.
export const EXTRACT_PROMPT = (kind: string) =>
  `Read this ${kind} and return only a JSON object with these keys:\n` +
  `merchant: the business name as printed at the top\n` +
  `date: the transaction or invoice date as printed; date_iso: the same date as YYYY-MM-DD\n` +
  `items: array of {"description","amount"}\n` +
  `subtotal: the printed subtotal, or null if none is printed\n` +
  `discount: any discount after the subtotal, or null\n` +
  `fees: shipping, delivery or service charges, or null\n` +
  `tax: the total tax charged (add up multiple tax lines; include tax shown as "included"), or null if none\n` +
  `tax_included: true if the prices already include the tax\n` +
  `tip: or null\n` +
  `total: the final amount of the purchase including tax and tip, before any payment, change or balance lines\n` +
  `Use plain numbers for amounts.`;

export const EXTRACT_SCHEMA = {
  type: "object",
  properties: {
    merchant: { type: ["string", "null"] }, date: { type: ["string", "null"] }, date_iso: { type: ["string", "null"] },
    items: { type: "array", items: { type: "object", properties: { description: { type: "string" }, amount: { type: "number" } }, required: ["description", "amount"] } },
    subtotal: { type: ["number", "null"] }, discount: { type: ["number", "null"] }, fees: { type: ["number", "null"] },
    tax: { type: ["number", "null"] }, tax_included: { type: "boolean" }, tip: { type: ["number", "null"] }, total: { type: ["number", "null"] },
  },
  required: ["merchant", "date", "date_iso", "items", "subtotal", "tax", "tax_included", "total"],
};

export const readerInput = (kind: string, imageDataUri: string) => ({
  messages: [
    { role: "system", content: "You extract data from receipts and invoices. Reply with JSON only." },
    { role: "user", content: [{ type: "text", text: EXTRACT_PROMPT(kind) }, { type: "image_url", image_url: { url: imageDataUri } }] },
  ],
  response_format: { type: "json_schema", json_schema: EXTRACT_SCHEMA },
  temperature: 0,
  max_tokens: 1200,
});

export const secondInput = (kind: string, image: string) => ({
  task: "query", image, question: EXTRACT_PROMPT(kind), reasoning: false, temperature: 0, max_tokens: 1200,
});

export const detectInput = (image: string, text: string) => ({
  task: "detect", image, target: `the text "${text}"`, max_objects: 5,
});
