// Build-time OCR with the Tesseract and ImageMagick CLIs (brew install tesseract imagemagick).
// Reads each sample upright and turned 90° both ways (for sideways photos), upscaled and in grey,
// and returns words with boxes in the original image's 0..1 coordinates. Cached by image hash.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Box, OcrWord } from "../../src/pipeline/types.ts";

const run = promisify(execFile);
const CACHE = join(import.meta.dirname, "..", "..", ".cache", "ocr");
const VERSION = 3; // bump to invalidate the cache when the passes change

type Rotation = 0 | 90 | 270;
/** Map a box from a rotated copy back to the original (magick -rotate is clockwise). */
function unrotate(b: Box, rot: Rotation): Box {
  if (rot === 90) return { x_min: b.y_min, x_max: b.y_max, y_min: 1 - b.x_max, y_max: 1 - b.x_min };
  if (rot === 270) return { x_min: 1 - b.y_max, x_max: 1 - b.y_min, y_min: b.x_min, y_max: b.x_max };
  return b;
}

interface Raw { text: string; conf: number; left: number; top: number; w: number; h: number; line: string }

/**
 * Tesseract often splits "$11.20" into "$11" and "20": rejoin neighbouring pieces that sit side by side.
 * (Sparse mode gives every fragment its own line number, so compare positions, not line ids.)
 */
function joinSplitAmounts(rows: Raw[]): Raw[] {
  const sideBySide = (a: Raw, b: Raw) => {
    const overlap = Math.min(a.top + a.h, b.top + b.h) - Math.max(a.top, b.top);
    const gap = b.left - (a.left + a.w);
    return overlap > 0.5 * Math.min(a.h, b.h) && gap > -a.h * 0.2 && gap < a.h * 1.2;
  };
  const out: Raw[] = [];
  for (const r of rows) {
    const prev = out[out.length - 1];
    if (prev && /^[$£€]?\d{1,6}[.,]?$/.test(prev.text) && /^\d{2}$/.test(r.text) && sideBySide(prev, r)) {
      out[out.length - 1] = {
        text: `${prev.text.replace(/[.,]$/, "")}.${r.text}`, conf: Math.min(prev.conf, r.conf), line: r.line,
        left: prev.left, top: Math.min(prev.top, r.top), w: r.left + r.w - prev.left, h: Math.max(prev.top + prev.h, r.top + r.h) - Math.min(prev.top, r.top),
      };
    } else out.push(r);
  }
  return out;
}

async function pass(src: string, dir: string, rot: Rotation, psm: 4 | 6 | 11, upscale = true): Promise<OcrWord[]> {
  const prepared = join(dir, `r${rot}${upscale ? "x2" : ""}.png`);
  if (!existsSync(prepared)) {
    await run("magick", [src, "-rotate", String(rot), ...(upscale ? ["-resize", "200%"] : []), "-colorspace", "Gray", "-normalize", prepared]);
  }
  const { stdout } = await run("tesseract", [prepared, "stdout", "--psm", String(psm), "tsv"], { maxBuffer: 1 << 26 });
  const rows = stdout.split("\n").slice(1).map((l) => l.split("\t")).filter((c) => c.length >= 12 && c[0] === "5" && c[11].trim());
  const { stdout: size } = await run("magick", ["identify", "-format", "%w %h", prepared]);
  const [W, H] = size.split(" ").map(Number);
  const minConf = rot === 0 ? 40 : 60; // rotated passes over upright text produce low-confidence noise
  const raw: Raw[] = rows.map((c) => ({
    text: c[11].trim(), conf: Number(c[10]), line: `${c[2]}.${c[3]}.${c[4]}`,
    left: Number(c[6]), top: Number(c[7]), w: Number(c[8]), h: Number(c[9]),
  }));
  const r4 = (n: number) => Math.round(n * 10000) / 10000;
  return joinSplitAmounts(raw)
    .filter((r) => r.conf >= minConf)
    .map((r) => {
      const b = unrotate({ x_min: r.left / W, y_min: r.top / H, x_max: (r.left + r.w) / W, y_max: (r.top + r.h) / H }, rot);
      return { t: r.text, c: Math.round(r.conf), b: { x_min: r4(b.x_min), y_min: r4(b.y_min), x_max: r4(b.x_max), y_max: r4(b.y_max) } };
    });
}

export async function ocrImage(path: string): Promise<OcrWord[]> {
  const buf = await readFile(path);
  const key = createHash("sha256").update(buf).update(String(VERSION)).digest("hex").slice(0, 24);
  const cached = join(CACHE, `${key}.json`);
  if (existsSync(cached)) return JSON.parse(await readFile(cached, "utf8"));

  const dir = await mkdtemp(join(tmpdir(), "ocr-"));
  try {
    const words: OcrWord[] = [];
    for (const rot of [0, 90, 270] as Rotation[]) for (const psm of [4, 11] as const) words.push(...(await pass(path, dir, rot, psm)));
    words.push(...(await pass(path, dir, 0, 6, false))); // original scale: keeps some decimal points the upscaled passes lose
    // Drop repeats of the same word found by more than one pass.
    const out: OcrWord[] = [];
    for (const w of words) {
      const cx = (w.b.x_min + w.b.x_max) / 2, cy = (w.b.y_min + w.b.y_max) / 2;
      const dup = out.find((o) => o.t === w.t && Math.abs((o.b.x_min + o.b.x_max) / 2 - cx) < 0.01 && Math.abs((o.b.y_min + o.b.y_max) / 2 - cy) < 0.01);
      if (!dup) out.push(w);
      else if (w.c > dup.c) Object.assign(dup, w);
    }
    await mkdir(CACHE, { recursive: true });
    await writeFile(cached, JSON.stringify(out));
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
