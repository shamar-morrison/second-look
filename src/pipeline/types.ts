// Shared types: used by the build scripts, the Worker and the web pages.

export type Box = { x_min: number; y_min: number; x_max: number; y_max: number };

/** The fields the reader extracts, highlights and checks. The scorecard scores the first five. */
export const FIELDS = ["merchant", "date", "subtotal", "tax", "tip", "total"] as const;
export type FieldName = (typeof FIELDS)[number];
export const SCORED_FIELDS = ["merchant", "date", "subtotal", "tax", "tip", "total"] as const satisfies readonly FieldName[];

/** Reasons a field needs a person to look at it. */
export type Flag =
  | "models disagree" // the two readers disagree and the page and sums don't settle it
  | "totals don't add up"
  | "not read";

export interface FieldResult {
  value: string | number | null; // merchant text, ISO date, or amount
  display: string | null; // as shown in the UI
  printed: string | null; // the reader's raw text, when it differs from the display
  second: string | number | null; // what the second reader (Moondream) read
  box: Box | null; // where the value is on the image (0..1)
  boxFrom: "both" | "moondream" | "ocr" | null; // OCR word inside Moondream's box, Moondream alone, or OCR alone
  confirmed: boolean; // the value was read back from the page by OCR
  flags: Flag[]; // needs review
  notes: string[]; // context that doesn't need review
}

export interface LineItem { description: string; amount: number }

export interface ReadResult {
  id: string;
  generatedAt: string;
  live: boolean;
  models: { reader: string; second: string };
  currency: string;
  fields: Record<FieldName, FieldResult>;
  items: LineItem[];
  extras: { discount: number | null; fees: number | null };
  checks: {
    totalsAddUp: boolean;
    itemsAddUp: boolean | null; // null when no subtotal or items were read
    explanation: string;
  };
  status: "ok" | "review";
  flaggedCount: number;
  cost: { neurons: number; calls: number; ms: number };
}

/** A word Tesseract read at build time, used to confirm values on the page. */
export interface OcrWord { t: string; b: Box; c: number }

export interface SampleInfo {
  id: string;
  title: string;
  kind: "receipt" | "invoice";
  difficulty: "easy" | "medium" | "hard";
  tests: string;
  image: string;
  widthPx: number;
  heightPx: number;
}
