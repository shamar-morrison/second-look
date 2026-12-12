import "./styles.css";
import arrowClockwise from "@phosphor-icons/core/assets/regular/arrow-clockwise.svg?raw";
import checkCircle from "@phosphor-icons/core/assets/regular/check-circle.svg?raw";
import circleNotch from "@phosphor-icons/core/assets/regular/circle-notch.svg?raw";
import eye from "@phosphor-icons/core/assets/regular/eye.svg?raw";
import flag from "@phosphor-icons/core/assets/regular/flag.svg?raw";
import info from "@phosphor-icons/core/assets/regular/info.svg?raw";
import lightning from "@phosphor-icons/core/assets/regular/lightning.svg?raw";
import receipt from "@phosphor-icons/core/assets/regular/receipt.svg?raw";
import scan from "@phosphor-icons/core/assets/regular/scan.svg?raw";
import sealCheck from "@phosphor-icons/core/assets/regular/seal-check.svg?raw";
import warning from "@phosphor-icons/core/assets/regular/warning.svg?raw";
import xCircle from "@phosphor-icons/core/assets/regular/x-circle.svg?raw";
import equals from "@phosphor-icons/core/assets/regular/equals.svg?raw";
import sun from "@phosphor-icons/core/assets/regular/sun.svg?raw";
import moon from "@phosphor-icons/core/assets/regular/moon.svg?raw";
import desktop from "@phosphor-icons/core/assets/regular/desktop.svg?raw";

const ICONS = { arrowClockwise, checkCircle, circleNotch, eye, flag, info, lightning, receipt, scan, sealCheck, warning, xCircle, equals, sun, moon, desktop };
export type IconName = keyof typeof ICONS;
export const icon = (name: IconName, cls = "") => `<span class="icon ${cls}" aria-hidden="true">${ICONS[name]}</span>`;

export const MODEL_NAMES: Record<string, string> = {
  "@cf/meta/llama-4-scout-17b-16e-instruct": "Llama 4 Scout",
  "@cf/moondream/moondream3.1-9B-A2B": "Moondream 3.1",
};

export const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json() as Promise<T>;
}

/** Shared header and footer, so both pages stay in step. */
export function chrome(current: "reader" | "scorecard") {
  const header = document.querySelector<HTMLElement>(".site-header");
  if (header) {
    header.innerHTML = `<div class="wrap">
      <a class="brand" href="/"><span class="mark">${icon("receipt")}</span>Second Look</a>
      <div class="site-actions">
        <nav class="site-nav" aria-label="Main">
          <a href="/" ${current === "reader" ? 'aria-current="page"' : ""}>Reader</a>
          <a href="/scorecard.html" ${current === "scorecard" ? 'aria-current="page"' : ""}>Scorecard</a>
        </nav>
        ${themeSwitch()}
      </div>
    </div>`;
    wireThemeSwitch(header);
  }
  const footer = document.querySelector<HTMLElement>(".site-footer");
  if (footer) {
    footer.innerHTML = `<div class="wrap">
      <span>Every document here is made up. No real receipts, names or payments.</span>
      <span>Runs on Cloudflare Workers AI with ${MODEL_NAMES["@cf/meta/llama-4-scout-17b-16e-instruct"]} and ${MODEL_NAMES["@cf/moondream/moondream3.1-9B-A2B"]}.</span>
    </div>`;
  }
}

// ---------- theme ----------
// "system" follows prefers-color-scheme; "light" and "dark" are stored and set as data-theme on <html>.
// Each page's <head> applies a stored choice before first paint, so there is no flash.
type Theme = "system" | "light" | "dark";
const THEMES: { value: Theme; label: string; icon: IconName }[] = [
  { value: "system", label: "Match system", icon: "desktop" },
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
];

function storedTheme(): Theme {
  try {
    const t = localStorage.getItem("theme");
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

function applyTheme(t: Theme) {
  if (t === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  try {
    if (t === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", t);
  } catch {
    /* private mode: the choice just won't persist */
  }
}

function themeSwitch(): string {
  const current = storedTheme();
  return `<div class="theme-switch" role="radiogroup" aria-label="Colour theme">${THEMES.map(
    (t) => `<button type="button" role="radio" data-theme-value="${t.value}" aria-checked="${t.value === current}"
      tabindex="${t.value === current ? 0 : -1}" aria-label="${t.label}" title="${t.label}">${icon(t.icon)}</button>`,
  ).join("")}</div>`;
}

function wireThemeSwitch(root: HTMLElement) {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-theme-value]")];
  const select = (b: HTMLButtonElement, focus = false) => {
    applyTheme(b.dataset.themeValue as Theme);
    for (const x of buttons) {
      x.setAttribute("aria-checked", String(x === b));
      x.tabIndex = x === b ? 0 : -1;
    }
    if (focus) b.focus();
  };
  for (const [i, b] of buttons.entries()) {
    b.addEventListener("click", () => select(b));
    b.addEventListener("keydown", (e) => {
      // Arrow keys move between the options, as in any radio group.
      const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      select(buttons[(i + step + buttons.length) % buttons.length], true);
    });
  }
}
