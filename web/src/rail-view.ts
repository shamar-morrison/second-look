// The sample picker's buttons as HTML. Used at build time (vite.config.ts writes them into index.html,
// so the picker doesn't push the page down when it appears) and by reader.ts.
import type { SampleInfo } from "../../src/pipeline/types.ts";
import { esc } from "./shared.ts";

const LEVEL = { easy: 1, medium: 2, hard: 3 } as const;

export function renderRail(samples: SampleInfo[], current: string | null): string {
  return samples
    .map((s) => {
      const level = LEVEL[s.difficulty];
      return `<button class="thumb" type="button" data-id="${s.id}" aria-pressed="${s.id === current}">
        <img src="/${esc(s.image)}" alt="" loading="lazy" width="${s.widthPx}" height="${s.heightPx}" />
        <span class="t">${esc(s.title)}</span>
        <span class="difficulty"><span class="pips" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="${i <= level ? "on" : ""}"></i>`).join("")}</span>${s.difficulty}</span>
      </button>`;
    })
    .join("");
}

export const railCount = (samples: SampleInfo[]) => `${samples.length} samples`;
