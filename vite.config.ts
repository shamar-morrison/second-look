import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import type { SampleInfo } from "./src/pipeline/types.ts";
import { railCount, renderRail } from "./web/src/rail-view.ts";
import { renderScorecard, type IconFn, type Scorecard } from "./web/src/scorecard-view.ts";

const root = resolve(import.meta.dirname, "web");

// ---------- shared header and footer, written into the HTML at build time ----------
// Rendering them in the HTML (not from JavaScript after load) means every page paints with its header
// already in place, so moving between pages doesn't shift the layout.
const svg = (name: string) =>
  readFileSync(resolve(import.meta.dirname, "node_modules/@phosphor-icons/core/assets/regular", `${name}.svg`), "utf8");
const icon = (name: string) => `<span class="icon" aria-hidden="true">${svg(name)}</span>`;

const THEMES = [
  { value: "system", label: "Match system", icon: "desktop" },
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
];

function header(page: "reader" | "scorecard" | null): string {
  const current = (p: string) => (page === p ? ' aria-current="page"' : "");
  // aria-checked starts on "system"; theme.ts corrects it on load. The highlighted button itself is
  // styled from <html data-theme>, which the inline <head> script sets before first paint.
  const switcher = THEMES.map(
    (t) => `<button type="button" role="radio" data-theme-value="${t.value}" aria-checked="${t.value === "system"}" tabindex="${t.value === "system" ? 0 : -1}" aria-label="${t.label}" title="${t.label}">${icon(t.icon)}</button>`,
  ).join("");
  return `<header class="site-header"><div class="wrap">
      <a class="brand" href="/"><span class="mark">${icon("receipt")}</span>Second Look</a>
      <div class="site-actions">
        <nav class="site-nav" aria-label="Main">
          <a href="/"${current("reader")}>Reader</a>
          <a href="/scorecard.html"${current("scorecard")}>Scorecard</a>
        </nav>
        <div class="theme-switch" role="radiogroup" aria-label="Colour theme">${switcher}</div>
      </div>
    </div></header>`;
}

const footer = `<footer class="site-footer"><div class="wrap">
      <span>Every document here is made up. No real receipts, names or payments.</span>
      <span>Runs on Cloudflare Workers AI with Llama 4 Scout and Moondream 3.1.</span>
    </div></footer>`;

function siteChrome(): Plugin {
  return {
    name: "site-chrome",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        const file = basename(ctx.filename);
        const page = file === "index.html" ? "reader" : file === "scorecard.html" ? "scorecard" : null;
        return html.replace('<header class="site-header"></header>', header(page)).replace('<footer class="site-footer"></footer>', footer);
      },
    },
  };
}

/** Writes the scorecard into scorecard.html from public/data/scorecard.json, so it paints complete. */
function prerenderScorecard(): Plugin {
  const names: Record<Parameters<IconFn>[0], string> = {
    checkCircle: "check-circle", xCircle: "x-circle", flag: "flag", info: "info",
    scan: "scan", arrowClockwise: "arrow-clockwise", eye: "eye", equals: "equals",
  };
  return {
    name: "prerender-scorecard",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (basename(ctx.filename) !== "scorecard.html") return html;
        const data: Scorecard = JSON.parse(readFileSync(resolve(import.meta.dirname, "public/data/scorecard.json"), "utf8"));
        const parts = renderScorecard(data, (n) => icon(names[n]));
        for (const [id, content] of Object.entries(parts)) {
          const re = new RegExp(`(<(\\w+)[^>]*\\bid="${id}"[^>]*>)[\\s\\S]*?(</\\2>)`);
          if (!re.test(html)) throw new Error(`scorecard.html has no element with id="${id}"`);
          html = html.replace(re, (_m, open, _tag, close) => open + content + close);
        }
        return html;
      },
    },
  };
}

/** Writes the sample picker into index.html from public/data/samples.json. */
function prerenderRail(): Plugin {
  return {
    name: "prerender-rail",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (basename(ctx.filename) !== "index.html") return html;
        const samples: SampleInfo[] = JSON.parse(readFileSync(resolve(import.meta.dirname, "public/data/samples.json"), "utf8"));
        const out = html
          .replace(/(<div class="rail" id="rail"[^>]*>)(<\/div>)/, (_m, open, close) => open + renderRail(samples, null) + close)
          .replace('<span class="muted" id="rail-count"></span>', `<span class="muted" id="rail-count">${railCount(samples)}</span>`);
        if (out === html) throw new Error("index.html: rail placeholders not found");
        return out;
      },
    },
  };
}

/** Preload the two Latin font files so text doesn't reflow when the web fonts arrive. */
function preloadFonts(): Plugin {
  return {
    name: "preload-fonts",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        if (!ctx.bundle) return []; // dev server: nothing to preload
        return Object.keys(ctx.bundle)
          .filter((f) => /geist(-mono)?-latin-wght-normal-.*\.woff2$/.test(f))
          .map((f) => ({ tag: "link", attrs: { rel: "preload", href: `/${f}`, as: "font", type: "font/woff2", crossorigin: "" }, injectTo: "head" as const }));
      },
    },
  };
}

export default defineConfig({
  root,
  publicDir: resolve(import.meta.dirname, "public"), // sample images and stored results
  plugins: [siteChrome(), prerenderRail(), prerenderScorecard(), preloadFonts()],
  input: {
    reader: resolve(root, "index.html"),
    scorecard: resolve(root, "scorecard.html"),
    notFound: resolve(root, "404.html"),
  },
  build: { outDir: resolve(import.meta.dirname, "dist"), emptyOutDir: true },
  server: { proxy: { "/api": "http://127.0.0.1:8787" } }, // pnpm dev:worker serves the API
});
