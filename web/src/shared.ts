// Plain helpers with no browser or Vite-only imports, so the build (vite.config.ts) can use them too.

export const MODEL_NAMES: Record<string, string> = {
  "@cf/meta/llama-4-scout-17b-16e-instruct": "Llama 4 Scout",
  "@cf/moondream/moondream3.1-9B-A2B": "Moondream 3.1",
};

export const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
