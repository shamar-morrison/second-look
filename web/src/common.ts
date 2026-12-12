import "./styles.css";
import arrowClockwise from "@phosphor-icons/core/assets/regular/arrow-clockwise.svg?raw";
import checkCircle from "@phosphor-icons/core/assets/regular/check-circle.svg?raw";
import circleNotch from "@phosphor-icons/core/assets/regular/circle-notch.svg?raw";
import eye from "@phosphor-icons/core/assets/regular/eye.svg?raw";
import flag from "@phosphor-icons/core/assets/regular/flag.svg?raw";
import info from "@phosphor-icons/core/assets/regular/info.svg?raw";
import lightning from "@phosphor-icons/core/assets/regular/lightning.svg?raw";
import scan from "@phosphor-icons/core/assets/regular/scan.svg?raw";
import sealCheck from "@phosphor-icons/core/assets/regular/seal-check.svg?raw";
import warning from "@phosphor-icons/core/assets/regular/warning.svg?raw";
import xCircle from "@phosphor-icons/core/assets/regular/x-circle.svg?raw";
import equals from "@phosphor-icons/core/assets/regular/equals.svg?raw";

const ICONS = { arrowClockwise, checkCircle, circleNotch, eye, flag, info, lightning, scan, sealCheck, warning, xCircle, equals };
export type IconName = keyof typeof ICONS;
export const icon = (name: IconName, cls = "") => `<span class="icon ${cls}" aria-hidden="true">${ICONS[name]}</span>`;

export { MODEL_NAMES, esc } from "./shared.ts";

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json() as Promise<T>;
}

/** The header and footer are written into each page's HTML at build time (see vite.config.ts); this wires them up. */
export function chrome() {
  const header = document.querySelector<HTMLElement>(".site-header");
  if (header) wireThemeSwitch(header);
}

// ---------- theme ----------
// "system" follows prefers-color-scheme; "light" and "dark" are stored and set as data-theme on <html>.
// Each page's <head> applies a stored choice before first paint, so there is no flash.
type Theme = "system" | "light" | "dark";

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

function wireThemeSwitch(root: HTMLElement) {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-theme-value]")];
  const mark = (b: HTMLButtonElement) => {
    for (const x of buttons) {
      x.setAttribute("aria-checked", String(x === b));
      x.tabIndex = x === b ? 0 : -1;
    }
  };
  const select = (b: HTMLButtonElement, focus = false) => {
    applyTheme(b.dataset.themeValue as Theme);
    mark(b);
    if (focus) b.focus();
  };
  const initial = buttons.find((b) => b.dataset.themeValue === storedTheme());
  if (initial) mark(initial);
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
