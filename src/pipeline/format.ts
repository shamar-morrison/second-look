// Display formatting, shared by the pipeline and the web pages.

export function formatMoney(n: number, currency: string): string {
  const s = Math.abs(n).toFixed(2);
  const sign = n < 0 ? "-" : "";
  if (currency === "€") return `${sign}${s.replace(".", ",")} €`;
  return `${sign}${currency}${s.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

export function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Shows a field value the way the UI does: money with its currency, dates in words, text as is. */
export function formatValue(field: string, v: string | number | null, currency: string): string | null {
  if (v === null) return null;
  if (typeof v === "number") return formatMoney(v, currency);
  return field === "date" ? formatDate(v) : v;
}
