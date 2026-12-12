import { formatValue } from "../../src/pipeline/format.ts";
import type { FieldName, FieldResult, ReadResult, SampleInfo } from "../../src/pipeline/types.ts";
import { MODEL_NAMES, chrome, esc, getJson, icon } from "./common.ts";

chrome("reader");

const LABELS: Record<FieldName, string> = { merchant: "Merchant", date: "Date", subtotal: "Subtotal", tax: "Tax", tip: "Tip", total: "Total" };
const ORDER: FieldName[] = ["merchant", "date", "subtotal", "tax", "tip", "total"];
const DIFFICULTY = { easy: 1, medium: 2, hard: 3 } as const;

type LiveStatus = { left: number; cap: number } | null;
const state = {
  samples: [] as SampleInfo[],
  current: "",
  stored: new Map<string, ReadResult>(),
  live: new Map<string, ReadResult>(),
  showing: "stored" as "stored" | "live",
  liveStatus: undefined as LiveStatus | undefined, // undefined: not asked yet; null: unavailable
  running: false,
  message: null as { text: string; warn: boolean } | null,
};

const rail = document.getElementById("rail")!;
const workspace = document.getElementById("workspace")!;

// ---------- rail ----------
function renderRail() {
  rail.innerHTML = state.samples
    .map((s) => {
      const level = DIFFICULTY[s.difficulty];
      return `<button class="thumb" type="button" data-id="${s.id}" aria-pressed="${s.id === state.current}">
        <img src="/${esc(s.image)}" alt="" loading="lazy" width="${s.widthPx}" height="${s.heightPx}" />
        <span class="t">${esc(s.title)}</span>
        <span class="difficulty"><span class="pips" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="${i <= level ? "on" : ""}"></i>`).join("")}</span>${s.difficulty}</span>
      </button>`;
    })
    .join("");
  document.getElementById("rail-count")!.textContent = `${state.samples.length} samples`;
}
rail.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".thumb");
  if (btn?.dataset.id) void select(btn.dataset.id);
});

// ---------- selection ----------
async function select(id: string) {
  state.current = id;
  state.showing = state.live.has(id) ? "live" : "stored";
  state.message = null;
  for (const b of rail.querySelectorAll<HTMLButtonElement>(".thumb")) b.setAttribute("aria-pressed", String(b.dataset.id === id));
  const url = new URL(location.href);
  url.searchParams.set("doc", id);
  history.replaceState(null, "", url);
  if (!state.stored.has(id)) {
    try {
      state.stored.set(id, await getJson<ReadResult>(`/data/results/${id}.json`));
    } catch {
      workspace.innerHTML = `<div class="empty-state">Couldn't load the stored result for this document. Try another one.</div>`;
      return;
    }
  }
  if (state.current === id) render();
}

// ---------- rendering ----------
function why(f: FieldResult, name: FieldName, currency: string): string {
  const items: string[] = [];
  for (const flag of f.flags) {
    if (flag === "models disagree") items.push(`<li class="flag">${icon("flag")}The second reader read ${esc(formatValue(name, f.second, currency) ?? "nothing")}, and the page and sums don't settle it.</li>`);
    if (flag === "totals don't add up") items.push(`<li class="flag">${icon("flag")}${f.value === null ? "The sums don't work without it." : "The sums don't work with this value."}</li>`);
    if (flag === "not read") items.push(`<li class="flag">${icon("flag")}No total was found on the document.</li>`);
  }
  for (const note of f.notes) items.push(`<li class="note">${icon("info")}${esc(note)}</li>`);
  return items.length ? `<ul class="why">${items.join("")}</ul>` : "";
}

function render() {
  const sample = state.samples.find((s) => s.id === state.current)!;
  const result = state.showing === "live" ? state.live.get(sample.id)! : state.stored.get(sample.id)!;
  const shown = ORDER.filter((f) => f !== "tip" || result.fields.tip.value !== null || result.fields.tip.flags.length);
  const flagged = shown.filter((f) => result.fields[f].flags.length);

  const boxes = shown
    .map((f) => {
      const fr = result.fields[f];
      if (!fr.box) return "";
      const b = fr.box;
      const cls = [fr.flags.length ? "review" : "", fr.confirmed ? "" : "unconfirmed"].join(" ");
      return `<button type="button" class="box ${cls}" data-field="${f}" aria-label="${LABELS[f]} on the document"
        style="left:${(b.x_min * 100).toFixed(2)}%;top:${(b.y_min * 100).toFixed(2)}%;width:${((b.x_max - b.x_min) * 100).toFixed(2)}%;height:${((b.y_max - b.y_min) * 100).toFixed(2)}%">
        <span class="tag">${LABELS[f]}</span></button>`;
    })
    .join("");

  const badge = `<span class="badge ${state.showing === "live" ? "live" : ""}">${state.showing === "live" ? "Live result" : "Stored result"}</span>`;
  const verdict = flagged.length
    ? `<div class="verdict review">${icon("warning")}<div><h2>${flagged.length} field${flagged.length > 1 ? "s need" : " needs"} a second look</h2>
        <p>${flagged.map((f) => LABELS[f]).join(", ")}. Everything else agrees and adds up.</p></div>${badge}</div>`
    : `<div class="verdict">${icon("sealCheck")}<div><h2>Looks right</h2><p>Both readers agree where it matters and the sums work.</p></div>${badge}</div>`;

  const fields = shown
    .map((f) => {
      const fr = result.fields[f];
      const review = fr.flags.length > 0;
      return `<li class="field ${review ? "review" : ""}" data-field="${f}" tabindex="0">
        <span class="label">${LABELS[f]}</span>
        <span class="value ${fr.display ? "" : "empty"}">${esc(fr.display ?? (review ? "Not read" : "Not printed"))}</span>
        <span class="state">${review ? `${icon("warning")}Check` : fr.value === null ? "" : `${icon("checkCircle")}OK`}</span>
        ${why(fr, f, result.currency)}
      </li>`;
    })
    .join("");

  const sums = `<div class="card sums ${result.checks.totalsAddUp ? "" : "bad"}"><h3>The sums</h3><p>${esc(result.checks.explanation)}</p></div>`;
  const items = result.items.length
    ? `<details class="card items"><summary>Line items (${result.items.length})</summary><table>${result.items
        .map((i) => `<tr><td>${esc(i.description)}</td><td>${esc(formatValue("amount", i.amount, result.currency))}</td></tr>`)
        .join("")}</table></details>`
    : "";

  const hasLive = state.live.has(sample.id);
  const ls = state.liveStatus;
  let liveText = "Checking how many live runs are left today…";
  if (ls === null) liveText = "Live runs are unavailable right now. The stored result is shown.";
  else if (ls) liveText = ls.left > 0 ? `${ls.left} of ${ls.cap} live runs left today. Each one reads the document again with Workers AI.` : `Today's live runs (${ls.cap} a day) are used up. They reset at midnight UTC.`;
  const canRun = !!ls && ls.left > 0 && !state.running;
  const live = `<div class="card live">
      <button class="btn" type="button" id="run" ${canRun ? "" : "disabled"}>${state.running ? `${icon("circleNotch", "spin")}Reading…` : `${icon("lightning")}Run it live`}</button>
      <p>${esc(liveText)}</p>
      ${hasLive ? `<button class="btn ghost" type="button" id="toggle">${icon("eye")}${state.showing === "live" ? "Show stored result" : "Show live result"}</button><p></p>` : ""}
      ${state.message ? `<p class="msg ${state.message.warn ? "warn" : ""}">${esc(state.message.text)}</p>` : ""}
    </div>`;

  const secs = (result.cost.ms / 1000).toFixed(1);
  const meta = `<p class="meta">${esc(MODEL_NAMES[result.models.reader] ?? result.models.reader)} reads, ${esc(MODEL_NAMES[result.models.second] ?? result.models.second)} reads again and finds each value. About ${Math.round(result.cost.neurons)} Neurons and ${secs} s of model time across ${result.cost.calls} calls.</p>`;

  workspace.innerHTML = `
    <figure class="doc">
      <div class="stage"><div class="frame"><img src="/${esc(sample.image)}" alt="${esc(sample.title)}" width="${sample.widthPx}" height="${sample.heightPx}" />
        <div class="boxes">${boxes}</div></div></div>
      <figcaption><strong>${esc(sample.title)}.</strong> Designed to test: ${esc(sample.tests)}.</figcaption>
    </figure>
    <div class="panel ${state.running ? "loading" : ""}">
      ${verdict}
      <ul class="fields" aria-label="Extracted fields">${fields}</ul>
      ${sums}
      ${items}
      ${live}
      ${meta}
    </div>`;
  wire();
}

function setActive(field: string | null) {
  const boxes = workspace.querySelector(".boxes");
  boxes?.classList.toggle("focused", !!field);
  for (const el of workspace.querySelectorAll<HTMLElement>("[data-field]")) el.classList.toggle("active", el.dataset.field === field);
}

function wire() {
  for (const el of workspace.querySelectorAll<HTMLElement>("[data-field]")) {
    el.addEventListener("mouseenter", () => setActive(el.dataset.field!));
    el.addEventListener("mouseleave", () => setActive(null));
    el.addEventListener("focus", () => setActive(el.dataset.field!));
    el.addEventListener("blur", () => setActive(null));
  }
  for (const box of workspace.querySelectorAll<HTMLElement>(".box")) {
    box.addEventListener("click", () => workspace.querySelector<HTMLElement>(`.field[data-field="${box.dataset.field}"]`)?.focus());
  }
  workspace.querySelector("#run")?.addEventListener("click", () => void runLive());
  workspace.querySelector("#toggle")?.addEventListener("click", () => {
    state.showing = state.showing === "live" ? "stored" : "live";
    state.message = null;
    render();
  });
}

// ---------- live runs ----------
async function loadLiveStatus() {
  try {
    const res = await fetch("/api/live");
    state.liveStatus = res.ok && res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  } catch {
    state.liveStatus = null;
  }
  if (state.current) render();
}

async function runLive() {
  const id = state.current;
  state.running = true;
  state.message = null;
  render();
  try {
    const res = await fetch(`/api/rerun/${id}`, { method: "POST" });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.result) {
      state.live.set(id, body.result);
      state.liveStatus = body.live;
      if (state.current === id) state.showing = "live";
      state.message = { text: "Read again just now. Small differences from the stored result are normal for AI models.", warn: false };
    } else if (res.status === 429) {
      state.liveStatus = { left: 0, cap: body.cap ?? state.liveStatus?.cap ?? 0 };
      state.message = { text: "Today's live runs are used up. Showing the stored result.", warn: true };
    } else {
      if (body.live) state.liveStatus = body.live;
      state.message = { text: "Workers AI couldn't run this just now (the free daily allowance may be used up). Showing the stored result.", warn: true };
    }
  } catch {
    state.message = { text: "The live run didn't reach the server. Showing the stored result.", warn: true };
  } finally {
    state.running = false;
    if (state.current === id) render();
  }
}

// ---------- start ----------
try {
  state.samples = await getJson<SampleInfo[]>("/data/samples.json");
  renderRail();
  const wanted = new URL(location.href).searchParams.get("doc");
  await select(state.samples.some((s) => s.id === wanted) ? wanted! : state.samples[0].id);
  rail.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  void loadLiveStatus();
} catch {
  workspace.innerHTML = `<div class="empty-state">The samples couldn't be loaded. Please refresh the page.</div>`;
}
