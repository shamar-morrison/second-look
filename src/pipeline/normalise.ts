// Turning model output into comparable values.

/** Parses "$1,234.56", "1.234,56 €", "15,90", 15.9 → number. Returns null for empty or unreadable values. */
export function parseMoney(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).trim();
  const negative = s.includes("-") || /^\(.*\)$/.test(s);
  s = s.replace(/[^\d.,]/g, "");
  if (!s) return null;
  const lastSep = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  // The last separator is the decimal point if one or two digits follow it ("15.9", "15,90");
  // with three digits it is a thousands separator ("1.234").
  const after = s.length - lastSep - 1;
  if (lastSep >= 0 && (after === 1 || after === 2)) {
    s = s.slice(0, lastSep).replace(/[.,]/g, "") + "." + s.slice(lastSep + 1);
  } else {
    s = s.replace(/[.,]/g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? (negative ? -n : n) : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: string | number) => String(n).padStart(2, "0");
const valid = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 1990 && y < 2100;

/**
 * Parses a printed date to YYYY-MM-DD. Slashed dates are read month-first unless `dayFirst`
 * (e.g. for £/€ documents); dotted dates (03.04.2026) are always day-first.
 */
export function parseDate(v: unknown, dayFirst = false): string | null {
  if (!v) return null;
  const s = String(v).toLowerCase();
  let m = s.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m && valid(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})\b/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (valid(y, +m[2], +m[1])) return `${y}-${pad(m[2])}-${pad(m[1])}`;
  }
  m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const [mo, d] = dayFirst ? [+m[2], +m[1]] : [+m[1], +m[2]];
    if (valid(y, mo, d)) return `${y}-${pad(mo)}-${pad(d)}`;
  }
  m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})\b/);
  if (m && MONTHS.includes(m[2])) return `${m[3]}-${pad(MONTHS.indexOf(m[2]) + 1)}-${pad(m[1])}`;
  m = s.match(/\b([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (m && MONTHS.includes(m[1])) return `${m[3]}-${pad(MONTHS.indexOf(m[1]) + 1)}-${pad(m[2])}`;
  return null;
}

/** Lower-cases, strips accents and everything but letters and digits; "&" counts as "and". */
export function normText(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
}

/** Pulls the first JSON object out of model text (which may wrap it in prose or code fences). */
export function parseJsonObject(s: unknown): Record<string, any> | null {
  if (s && typeof s === "object") return s as Record<string, any>;
  if (typeof s !== "string") return null;
  const m = s.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}
