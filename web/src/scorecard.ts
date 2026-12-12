import { chrome, getJson, icon } from "./common.ts";
import { renderScorecard, type Scorecard } from "./scorecard-view.ts";

chrome();

// The build writes the scorecard into the HTML. Render here only if it didn't (e.g. the data was missing).
if (!document.getElementById("stats")?.children.length) {
  try {
    const parts = renderScorecard(await getJson<Scorecard>("/data/scorecard.json"), icon);
    for (const [id, html] of Object.entries(parts)) document.getElementById(id)!.innerHTML = html;
  } catch {
    document.getElementById("stats")!.innerHTML = `<div class="empty-state">The scorecard couldn't be loaded. Please refresh the page.</div>`;
  }
}
