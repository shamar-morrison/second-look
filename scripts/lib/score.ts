// Scoring a read against the ground truth, and the scorecard summary.
import { normText } from "../../src/pipeline/normalise.ts";
import { SCORED_FIELDS, type Box, type ReadResult } from "../../src/pipeline/types.ts";

type Scored = (typeof SCORED_FIELDS)[number];
export interface Truth {
  id: string; title: string; kind: string; difficulty: "easy" | "medium" | "hard"; tests: string; image: string;
  widthPx: number; heightPx: number; currency: string; expectFlag: string | null;
  fields: Record<Exclude<Scored, "tip">, { value: any; accept?: string[]; printed?: string; boxes: Box[] }>;
  extras: { itemsSum: number; tip: number };
}

const truthOf = (f: Scored, truth: Truth) =>
  f === "tip" ? { value: truth.extras.tip || null, boxes: [] as Box[] } : truth.fields[f];

export function isCorrect(f: Scored, v: unknown, truth: Truth): boolean {
  const t = truthOf(f, truth) as Truth["fields"]["total"];
  if (f === "merchant") return typeof v === "string" && (t.accept ?? [t.value]).some((a) => normText(a) === normText(v));
  // No subtotal printed: the items' sum is a fair reading of "subtotal", so accept it as well as null.
  if (f === "subtotal" && t.value === null) return v === null || (typeof v === "number" && Math.abs(v - truth.extras.itemsSum) < 0.005);
  if (t.value === null) return v === null;
  if (f === "date") return v === t.value;
  return typeof v === "number" && Math.abs(v - t.value) < 0.005;
}

const hit = (b: Box | null, truths: Box[]) => {
  if (!b) return false;
  const x = (b.x_min + b.x_max) / 2, y = (b.y_min + b.y_max) / 2;
  return truths.some((t) => x >= t.x_min - 0.01 && x <= t.x_max + 0.01 && y >= t.y_min - 0.01 && y <= t.y_max + 0.01);
};

export interface FieldScore { field: Scored; truth: unknown; read: unknown; second: unknown; correct: boolean; secondCorrect: boolean; flagged: boolean; flags: string[]; boxHit: boolean | null }
export interface DocScore { id: string; title: string; currency: string; difficulty: string; tests: string; expectFlag: string | null; flaggedCount: number; neurons: number; ms: number; fields: FieldScore[] }

export function scoreDoc(r: ReadResult, t: Truth): DocScore {
  return {
    id: t.id, title: t.title, currency: t.currency, difficulty: t.difficulty, tests: t.tests, expectFlag: t.expectFlag,
    flaggedCount: r.flaggedCount, neurons: r.cost.neurons, ms: r.cost.ms,
    fields: SCORED_FIELDS.map((f) => {
      const fr = r.fields[f];
      const correct = isCorrect(f, fr.value, t);
      const tf = truthOf(f, t);
      return {
        field: f, truth: tf.value, read: fr.value, second: fr.second,
        correct, secondCorrect: isCorrect(f, fr.second, t), flagged: fr.flags.length > 0, flags: fr.flags,
        // Box accuracy is only meaningful for values that are right and printed.
        boxHit: correct && tf.boxes.length ? hit(fr.box, tf.boxes) : null,
      };
    }),
  };
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

export function summarise(docs: DocScore[]) {
  const all = docs.flatMap((d) => d.fields.map((f) => ({ ...f, difficulty: d.difficulty, expectFlag: d.expectFlag })));
  const wrong = all.filter((f) => !f.correct);
  const flagged = all.filter((f) => f.flagged);
  const unflagged = all.filter((f) => !f.flagged);
  const boxes = all.filter((f) => f.boxHit !== null);
  // On a document that really doesn't add up, a flag on a correct money field is wanted, not a false alarm.
  const falseAlarms = flagged.filter((f) => f.correct && !f.expectFlag);
  return {
    documents: docs.length,
    fields: all.length,
    reader: { correct: all.filter((f) => f.correct).length, accuracy: pct(all.filter((f) => f.correct).length, all.length) },
    second: { correct: all.filter((f) => f.secondCorrect).length, accuracy: pct(all.filter((f) => f.secondCorrect).length, all.length) },
    byDifficulty: Object.fromEntries((["easy", "medium", "hard"] as const).map((d) => {
      const rs = all.filter((f) => f.difficulty === d);
      return [d, { fields: rs.length, correct: rs.filter((f) => f.correct).length, accuracy: pct(rs.filter((f) => f.correct).length, rs.length) }];
    })),
    flags: {
      wrong: wrong.length,
      wrongFlagged: wrong.filter((f) => f.flagged).length,
      catchRate: pct(wrong.filter((f) => f.flagged).length, wrong.length),
      flagged: flagged.length,
      falseAlarms: falseAlarms.length,
      unflagged: unflagged.length,
      unflaggedCorrect: unflagged.filter((f) => f.correct).length,
      unflaggedAccuracy: pct(unflagged.filter((f) => f.correct).length, unflagged.length),
      byReason: Object.fromEntries(
        ["models disagree", "totals don't add up", "not read"].map((why) => {
          const fs = all.filter((f) => f.flags.includes(why));
          return [why, { raised: fs.length, onWrong: fs.filter((f) => !f.correct).length }];
        }),
      ),
    },
    boxes: { scored: boxes.length, hits: boxes.filter((f) => f.boxHit).length, hitRate: pct(boxes.filter((f) => f.boxHit).length, boxes.length) },
    cost: {
      neuronsPerDoc: Math.round(docs.reduce((a, d) => a + d.neurons, 0) / (docs.length || 1)),
      secondsPerDoc: Math.round(docs.reduce((a, d) => a + d.ms, 0) / (docs.length || 1) / 100) / 10,
    },
  };
}
