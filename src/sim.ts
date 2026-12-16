import '@fontsource/archivo-black/400.css';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import '@fontsource/fraunces/500.css';
import '@fontsource/fraunces/500-italic.css';
import '@fontsource/fraunces/600-italic.css';
import '@fontsource/fraunces/700-italic.css';
import '@fontsource/caveat/600.css';
import './sim.css';
import { bellyFullness, stageOpacities } from './belly';

type SimEvent = {
  freshInput: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  thinking: number;
  ml: number;
};

type SimTotals = {
  freshInput: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  thinking: number;
  activeTokens: number;
  waterMl: number;
  wh: number;
  co2G: number;
  blasts: number;
};

type SimData = {
  id: string;
  provider: string;
  providerLabel: string;
  model: string;
  prompts: number;
  cacheFactor: number;
  totals: SimTotals;
  events: SimEvent[];
  createdAt: string;
};

const $ = <T extends HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return el;
};

const loadingEl = $<HTMLElement>('#sim-loading');
const errorEl = $<HTMLElement>('#sim-error');
const contentEl = $<HTMLElement>('#sim-content');
const badgeEl = $<HTMLElement>('#sim-provider-badge');
const metaEl = $<HTMLElement>('#sim-meta');
const waterEl = $<HTMLElement>('#sim-water');
const glassesEl = $<HTMLElement>('#sim-glasses');
const blastCountEl = $<HTMLElement>('#sim-blast-count');
const tokensEl = $<HTMLElement>('#sim-tokens');
const whEl = $<HTMLElement>('#sim-wh');
const co2El = $<HTMLElement>('#sim-co2');
const stageEl = $<HTMLElement>('#sim-stage');
const crittersEl = $<HTMLElement>('#sim-critters');
const blastWordEl = $<HTMLElement>('#sim-blast-word');
const progressEl = $<HTMLElement>('#sim-progress');
const scoreMlEl = $<HTMLElement>('#sim-score-ml');
const toggleBtn = $<HTMLButtonElement>('#sim-toggle');
const speedBtn = $<HTMLButtonElement>('#sim-speed');
const skipBtn = $<HTMLButtonElement>('#sim-skip');
const feedEl = $<HTMLOListElement>('#sim-feed');
const finalEl = $<HTMLElement>('#sim-final');
const tokenGridEl = $<HTMLElement>('#sim-token-grid');
const finalNoteEl = $<HTMLElement>('#sim-final-note');
const replayBtn = $<HTMLButtonElement>('#sim-replay');
const copyLinkBtn = $<HTMLButtonElement>('#sim-copylink');

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let data: SimData | null = null;
let index = 0;
let totalMl = 0;
let bellyMl = 0;
let blastTotal = 0;
let playing = false;
let speed = 1;
let timer = 0;
let blastTimer = 0;
let finished = false;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function fmtMl(ml: number): string {
  if (ml === 0) return '0.00';
  if (ml < 0.1) return ml.toFixed(3);
  return ml.toFixed(2);
}

function fmtWh(wh: number): string {
  return wh < 1 ? wh.toFixed(2) : wh.toFixed(1);
}

function fmtCo2(g: number): string {
  return g < 1 ? g.toFixed(2) : g.toFixed(1);
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function simId(): string {
  const path = window.location.pathname.match(/^\/s\/([a-z0-9]{6,16})\/?$/);
  if (path) return path[1];
  return new URLSearchParams(window.location.search).get('id') ?? '';
}

function showError() {
  loadingEl.hidden = true;
  contentEl.hidden = true;
  errorEl.hidden = false;
}

function renderSummary() {
  if (!data) return;
  const t = data.totals;
  badgeEl.textContent = data.providerLabel;
  badgeEl.dataset.provider = data.provider;
  metaEl.textContent = [
    data.model,
    `${data.prompts} prompt${data.prompts === 1 ? '' : 's'}`,
    new Date(data.createdAt).toISOString().slice(0, 10),
  ]
    .filter(Boolean)
    .join(' · ');
  waterEl.textContent = `${fmtMl(t.waterMl)} mL`;
  glassesEl.textContent = `${(t.waterMl / 250).toFixed(2)} × 250 mL`;
  blastCountEl.textContent = String(t.blasts);
  tokensEl.textContent = fmtInt(t.activeTokens);
  whEl.textContent = `${fmtWh(t.wh)} Wh`;
  co2El.textContent = `${fmtCo2(t.co2G)} g`;

  const rows: Array<[string, string]> = [
    ['fresh input', fmtInt(t.freshInput)],
    [
      'cached input',
      `${fmtInt(t.cacheRead)} (${data.cacheFactor === 1 ? '1×' : `${data.cacheFactor}×`})`,
    ],
  ];
  if (t.cacheWrite > 0) rows.push(['cache write', fmtInt(t.cacheWrite)]);
  rows.push(['output', fmtInt(t.output)]);
  if (t.thinking > 0) rows.push(['thinking', fmtInt(t.thinking)]);
  rows.push(['active tokens', fmtInt(t.activeTokens)]);
  rows.push(['electricity', `${fmtWh(t.wh)} Wh`]);
  rows.push(['CO₂', `${fmtCo2(t.co2G)} g`]);
  rows.push(['glass', `${(t.waterMl / 250).toFixed(2)} × 250 mL`]);

  tokenGridEl.replaceChildren();
  for (const [label, value] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    tokenGridEl.append(dt, dd);
  }
  finalNoteEl.textContent = `Session water is estimated from the token totals at the OpenAI July 2026 anchor. Imported sessions do not post to the leaderboard.`;
  document.title = `GULP — ${data.providerLabel} session · ${fmtMl(t.waterMl)} mL`;
}

function updateBellyVisual() {
  const fullness = bellyFullness(bellyMl);
  const [mid, huge] = stageOpacities(fullness);
  crittersEl.style.setProperty('--belly', fullness.toFixed(3));
  crittersEl.style.setProperty('--stage-1', String(mid));
  crittersEl.style.setProperty('--stage-2', String(huge));
  crittersEl.classList.toggle('belly-full', fullness >= 0.995);
}

function updateHud() {
  scoreMlEl.textContent = `${fmtMl(totalMl)} mL`;
  progressEl.textContent = finished
    ? `${data?.events.length ?? 0} / ${data?.events.length ?? 0} prompts · ${blastTotal} blast${blastTotal === 1 ? '' : 's'}`
    : `prompt ${index} / ${data?.events.length ?? 0} · ${blastTotal} blast${blastTotal === 1 ? '' : 's'}`;
}

function triggerBlast(count: number) {
  if (reducedMotion) return;
  window.clearTimeout(blastTimer);
  blastWordEl.textContent = count > 1 ? `BLAST ×${count}!` : 'BLAST OFF!';
  stageEl.classList.remove('is-blasting');
  void stageEl.offsetWidth;
  stageEl.classList.add('is-blasting');
  blastTimer = window.setTimeout(() => {
    stageEl.classList.remove('is-blasting');
    blastWordEl.textContent = 'BLAST OFF!';
  }, 1150);
}

function addSlip(ml: number, number: number, flash = true) {
  const li = document.createElement('li');
  li.className = flash ? 'sim-slip is-new' : 'sim-slip';
  const left = document.createElement('span');
  left.className = 'sim-slip-label';
  left.textContent = `prompt #${number}`;
  const right = document.createElement('strong');
  right.className = 'sim-slip-ml';
  right.textContent = `${fmtMl(ml)} mL`;
  li.append(left, right);
  feedEl.append(li);
  if (flash) feedEl.scrollTop = feedEl.scrollHeight;
}

function scheduleNext(delayMs: number) {
  window.clearTimeout(timer);
  if (!playing || finished) return;
  timer = window.setTimeout(step, delayMs);
}

function stepInterval(): number {
  if (!data) return 450;
  return clamp(16000 / Math.max(1, data.events.length), 110, 520) / speed;
}

function step() {
  if (!data || finished || !playing) return;
  const event = data.events[index];
  if (!event) {
    finishPlayback();
    return;
  }
  index += 1;
  totalMl += event.ml;
  bellyMl += event.ml;
  addSlip(event.ml, index);

  if (bellyMl >= 20) {
    const count = Math.floor(bellyMl / 20);
    blastTotal += count;
    bellyMl -= count * 20;
    triggerBlast(count);
  }
  updateBellyVisual();
  updateHud();
  scheduleNext(stepInterval());
}

function finishPlayback() {
  if (!data) return;
  finished = true;
  playing = false;
  window.clearTimeout(timer);
  index = data.events.length;
  totalMl = data.totals.waterMl;
  blastTotal = data.totals.blasts;
  bellyMl = data.totals.waterMl % 20;
  updateBellyVisual();
  updateHud();
  finalEl.hidden = false;
  toggleBtn.disabled = true;
  skipBtn.disabled = true;
  speedBtn.disabled = true;
  window.setTimeout(() => finalEl.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest' }), 120);
}

function skipToEnd() {
  if (!data || finished) return;
  window.clearTimeout(timer);
  while (index < data.events.length) {
    const event = data.events[index];
    index += 1;
    totalMl += event.ml;
    addSlip(event.ml, index, false);
  }
  blastTotal = data.totals.blasts;
  bellyMl = data.totals.waterMl % 20;
  finishPlayback();
}

function replay() {
  if (!data) return;
  window.clearTimeout(timer);
  window.clearTimeout(blastTimer);
  stageEl.classList.remove('is-blasting');
  index = 0;
  totalMl = 0;
  bellyMl = 0;
  blastTotal = 0;
  finished = false;
  feedEl.replaceChildren();
  finalEl.hidden = true;
  toggleBtn.disabled = false;
  skipBtn.disabled = false;
  speedBtn.disabled = false;
  updateBellyVisual();
  updateHud();
  toggleBtn.textContent = 'pause';
  playing = true;
  scheduleNext(stepInterval());
}

toggleBtn.addEventListener('click', () => {
  if (!data || finished) return;
  if (playing) {
    playing = false;
    window.clearTimeout(timer);
    toggleBtn.textContent = 'play';
  } else {
    playing = true;
    toggleBtn.textContent = 'pause';
    scheduleNext(stepInterval());
  }
});

speedBtn.addEventListener('click', () => {
  speed = speed === 1 ? 2 : 1;
  speedBtn.textContent = `speed ${speed}×`;
  if (playing && !finished) scheduleNext(stepInterval());
});

skipBtn.addEventListener('click', () => {
  if (playing) playing = false;
  skipToEnd();
});

replayBtn.addEventListener('click', replay);

copyLinkBtn.addEventListener('click', async () => {
  const link = `${window.location.origin}/s/${data?.id ?? simId()}`;
  try {
    await navigator.clipboard.writeText(link);
    copyLinkBtn.textContent = 'copied';
    window.setTimeout(() => (copyLinkBtn.textContent = 'copy link'), 1600);
  } catch {
    copyLinkBtn.textContent = 'copy failed';
    window.setTimeout(() => (copyLinkBtn.textContent = 'copy link'), 1600);
  }
});

async function load() {
  const id = simId();
  if (!id) {
    showError();
    return;
  }
  try {
    const res = await fetch(`/api/simulate/${encodeURIComponent(id)}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`http ${res.status}`);
    data = (await res.json()) as SimData;
  } catch {
    showError();
    return;
  }

  loadingEl.hidden = true;
  contentEl.hidden = false;
  renderSummary();
  replay();
  if (reducedMotion) {
    skipToEnd();
  }
}

void load();
