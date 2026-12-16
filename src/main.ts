import '@fontsource/archivo-black/400.css';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import '@fontsource/fraunces/500.css';
import '@fontsource/fraunces/500-italic.css';
import '@fontsource/fraunces/600-italic.css';
import '@fontsource/fraunces/700-italic.css';
import '@fontsource/caveat/600.css';
import './style.css';

import {
  estimatePrompt,
  formatCo2,
  formatMl,
  formatWh,
  type Estimate,
} from './estimate';
import { waterMeterMarkup } from './meter';

type Point = { x: number; y: number };
type Who = 'sam' | 'dario';

type Drop = {
  p0: Point;
  c: Point;
  p1: Point;
  t0: number;
  dur: number;
  size: number;
  value: number;
  who: Who;
  run: number;
  seed: number;
};

type Splash = {
  x: number;
  y: number;
  t0: number;
  parts: { vx: number; vy: number; r: number }[];
};

const $ = <T extends HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return el;
};

const canvas = $<HTMLCanvasElement>('#drops');
const ctx = canvas.getContext('2d')!;
const waterMeter = $<HTMLElement>('#water-meter');
const waterMeterArt = $<HTMLElement>('#wm-art');
const infoBtn = $<HTMLButtonElement>('#info-btn');
waterMeterArt.innerHTML = waterMeterMarkup();
const wmReadout = document.getElementById('wm-readout');
const wmNeedle = document.getElementById('wm-needle');
const GAUGE = { cx: 110, cy: 70 };

function updateMeter(ml: number, total: number) {
  const progress = total > 0 ? Math.min(Math.max(ml / total, 0), 1) : 0;
  if (wmReadout) wmReadout.textContent = `${formatMl(ml)} mL`;
  if (wmNeedle) {
    wmNeedle.setAttribute(
      'transform',
      `rotate(${(-70 + progress * 140).toFixed(1)} ${GAUGE.cx} ${GAUGE.cy})`,
    );
  }
}
const form = $<HTMLFormElement>('#prompt-form');
const input = $<HTMLInputElement>('#prompt');
const DEFAULT_PLACEHOLDER = input.placeholder;
const promptWrap = $<HTMLDivElement>('.prompt-wrap');
const receipt = $<HTMLElement>('#receipt');
const faucet = $<HTMLElement>('#faucet');
const spout = $<HTMLElement>('#spout');
const soundBtn = $<HTMLButtonElement>('#sound');
const resetBtn = $<HTMLButtonElement>('#reset');
const historyEl = $<HTMLElement>('#history');
const historyList = $<HTMLUListElement>('#history-list');
const nextBtn = $<HTMLButtonElement>('#next-btn');

const billNoEl = $<HTMLElement>('#bill-no');
const billPromptEl = $<HTMLElement>('#bill-prompt');
const billWaterEl = $<HTMLElement>('#bill-water');
const billMultEl = $<HTMLElement>('#bill-mult');
const billWhEl = $<HTMLElement>('#bill-wh');
const billCo2El = $<HTMLElement>('#bill-co2');
const billOnsiteEl = $<HTMLElement>('#bill-onsite');
const billDropsEl = $<HTMLElement>('#bill-drops');
const billCompareEl = $<HTMLElement>('#bill-compare');

const sessPromptsEl = $<HTMLElement>('#sess-prompts');
const sessMlEl = $<HTMLElement>('#sess-ml');
const sessDropsEl = $<HTMLElement>('#sess-drops');
const sessCompareEl = $<HTMLElement>('#sess-compare');

const state = {
  soundOn: true,
  session: { prompts: 0, ml: 0, drops: 0, billNo: 0 },
};

let dpr = 1;
function resizeCanvas() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

let runId = 0;
let activeDrops: Drop[] = [];
let splashes: Splash[] = [];
let currentEstimate: Estimate | null = null;
let totalDrops = 0;
let totalMl = 0;
let landed = 0;
let liveMl = 0;

const isSmallScreen = () =>
  window.matchMedia('(max-width: 899px), (max-height: 619px)').matches;
const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function getSpawnPoint(): Point {
  const style = window.getComputedStyle(faucet);
  const rect = spout.getBoundingClientRect();
  if (style.display !== 'none' && rect.width > 0 && rect.bottom > 0) {
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 + 4 };
  }
  return { x: window.innerWidth / 2, y: -24 };
}

function getMouthPoint(who: Who): Point {
  const anchor = document.querySelector<HTMLElement>(`#${who} .mouth-anchor`);
  if (!anchor) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  const r = anchor.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function bezierPoint(p0: Point, c: Point, p1: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x,
    y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y,
  };
}

function bezierVelocity(p0: Point, c: Point, p1: Point, t: number): Point {
  return {
    x: 2 * (1 - t) * (c.x - p0.x) + 2 * t * (p1.x - c.x),
    y: 2 * (1 - t) * (c.y - p0.y) + 2 * t * (p1.y - c.y),
  };
}

function drawDrop(x: number, y: number, angle: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, -size * 1.9);
  ctx.bezierCurveTo(size * 0.35, -size * 0.95, size, -size * 0.25, size, size * 0.35);
  ctx.arc(0, size * 0.35, size, 0, Math.PI, false);
  ctx.closePath();
  ctx.fillStyle = '#2f7fa8';
  ctx.fill();
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = '#151515';
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(-size * 0.34, size * 0.3, size * 0.17, size * 0.3, -0.45, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.fill();
  ctx.restore();
}

function spawnSplash(x: number, y: number) {
  const parts = Array.from({ length: 6 }, () => ({
    vx: (Math.random() - 0.5) * 130,
    vy: -35 - Math.random() * 105,
    r: 1.2 + Math.random() * 2.1,
  }));
  splashes.push({ x, y, t0: performance.now(), parts });
}

function drawSplash(s: Splash, st: number, elapsed: number) {
  const fade = 1 - st;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(s.x, s.y, 5 + st * 30, 2.5 + st * 11, 0, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(47,127,168,${0.72 * fade})`;
  ctx.lineWidth = 2.2 * fade + 0.6;
  ctx.stroke();
  for (const p of s.parts) {
    const px = s.x + p.vx * elapsed;
    const py = s.y + p.vy * elapsed + 420 * elapsed * elapsed;
    ctx.beginPath();
    ctx.arc(px, py, p.r * (0.6 + 0.4 * fade), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(47,127,168,${0.86 * fade})`;
    ctx.fill();
  }
  ctx.restore();
}

/* ---------- sound ---------- */

let audio: AudioContext | null = null;
let lastGulpAt = -1;

function ensureAudio() {
  if (!audio) {
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctor) audio = new Ctor();
    } catch {
      audio = null;
    }
  }
  if (audio && audio.state === 'suspended') void audio.resume();
}

function playGulp(who: Who) {
  if (!state.soundOn || !audio) return;
  const t = audio.currentTime;
  if (t - lastGulpAt < 0.065) return;
  lastGulpAt = t;

  const osc = audio.createOscillator();
  const gain = audio.createGain();
  const base = who === 'sam' ? 290 : 345;
  const f = base * (0.94 + Math.random() * 0.12);
  osc.type = 'sine';
  osc.frequency.setValueAtTime(f, t);
  osc.frequency.exponentialRampToValueAtTime(f * 0.42, t + 0.15);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.07, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + 0.19);
}

/* ---------- animation ---------- */

const gulpTimeouts = new Map<Who, number>();
const bubbleTimeouts = new Map<Who, number>();

function triggerGulp(who: Who) {
  const el = document.getElementById(who);
  if (!el) return;
  el.classList.remove('gulp');
  void el.offsetWidth;
  el.classList.add('gulp');
  const prev = gulpTimeouts.get(who);
  if (prev) window.clearTimeout(prev);
  gulpTimeouts.set(
    who,
    window.setTimeout(() => el.classList.remove('gulp'), 430),
  );
  if (!el.classList.contains('bubbling')) {
    el.classList.add('bubbling');
    const prevBubble = bubbleTimeouts.get(who);
    if (prevBubble) window.clearTimeout(prevBubble);
    bubbleTimeouts.set(
      who,
      window.setTimeout(() => el.classList.remove('bubbling'), 720),
    );
  }
  playGulp(who);
}

function spawnDrop(who: Who, est: Estimate, run: number) {
  const p0 = getSpawnPoint();
  const target = getMouthPoint(who);
  const p1: Point = {
    x: target.x + (Math.random() - 0.5) * 8,
    y: target.y + (Math.random() - 0.5) * 6,
  };
  const dir = p1.x < p0.x ? -1 : 1;
  const spread = isSmallScreen() ? 38 : 78;
  const c: Point = {
    x: (p0.x + p1.x) / 2 + dir * (spread * 0.4 + Math.random() * spread),
    y: p0.y + (p1.y - p0.y) * (0.08 + Math.random() * 0.18),
  };
  activeDrops.push({
    p0: { x: p0.x + (Math.random() - 0.5) * 10, y: p0.y + Math.random() * 6 },
    c,
    p1,
    t0: performance.now(),
    dur: prefersReducedMotion() ? 380 : 620 + Math.random() * 210,
    size: 8.5 + Math.random() * 3,
    value: est.dropMl,
    who,
    run,
    seed: Math.random() * 10,
  });
}

function landDrop(d: Drop) {
  if (d.run !== runId) return;
  landed += 1;
  liveMl += d.value;
  updateMeter(liveMl, totalMl);
  billWaterEl.textContent = formatMl(liveMl);
  billDropsEl.textContent = `${landed} / ${totalDrops}`;
  receipt.classList.remove('bump');
  void receipt.offsetWidth;
  receipt.classList.add('bump');
  spawnSplash(d.p1.x, d.p1.y);
  triggerGulp(d.who);
  if (landed >= totalDrops) finishRun(d.run);
}

function tick(now: number) {
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

  const landedNow: Drop[] = [];
  for (const d of activeDrops) {
    const t = (now - d.t0) / d.dur;
    if (t >= 1) {
      landedNow.push(d);
      continue;
    }
    const tt = Math.max(0, t);
    const pos = bezierPoint(d.p0, d.c, d.p1, tt);
    const vel = bezierVelocity(d.p0, d.c, d.p1, tt);
    const angle = Math.atan2(vel.y, vel.x) - Math.PI / 2 + Math.sin(tt * 11 + d.seed) * 0.06;
    const stretch = 1 + Math.min(Math.hypot(vel.x, vel.y) / 4200, 0.32);
    drawDrop(pos.x, pos.y, angle, d.size * stretch);
  }

  if (landedNow.length > 0) {
    activeDrops = activeDrops.filter((d) => !landedNow.includes(d));
    for (const d of landedNow) landDrop(d);
  }

  splashes = splashes.filter((s) => {
    const elapsed = (now - s.t0) / 1000;
    const st = elapsed / 0.55;
    if (st >= 1) return false;
    drawSplash(s, st, elapsed);
    return true;
  });

  window.requestAnimationFrame(tick);
}
window.requestAnimationFrame(tick);

/* ---------- receipt + session ---------- */

function renderSession() {
  sessPromptsEl.textContent = String(state.session.prompts);
  sessMlEl.textContent = formatMl(state.session.ml);
  sessDropsEl.textContent = String(state.session.drops);
  const tsp = state.session.ml / 4.93;
  const shown = state.session.ml === 0 ? '0' : tsp < 0.01 ? '<0.01' : tsp.toFixed(2);
  sessCompareEl.textContent = `≈ ${shown} teaspoons gulped`;
}

function resetReceipt() {
  receipt.classList.add('idle');
  receipt.classList.remove('done', 'bump');
  billNoEl.textContent = 'no. 000';
  billPromptEl.textContent = 'your prompt goes here';
  billWaterEl.textContent = '0.00';
  billMultEl.textContent = '—';
  billWhEl.textContent = '— Wh';
  billCo2El.textContent = '— g';
  billOnsiteEl.textContent = '— mL';
  billDropsEl.textContent = '—';
  billCompareEl.textContent = 'waiting for a prompt…';
}

function addHistoryChip(text: string, ml: number) {
  const li = document.createElement('li');
  li.className = 'history-chip';
  const prompt = document.createElement('span');
  prompt.className = 'chip-text';
  prompt.textContent = `“${text}”`;
  prompt.title = text;
  const drop = document.createElement('span');
  drop.className = 'chip-drop';
  drop.innerHTML =
    '<svg viewBox="0 0 24 28" aria-hidden="true"><path d="M12 1.5C12 1.5 3.5 12 3.5 17.5a8.5 8.5 0 0 0 17 0C20.5 12 12 1.5 12 1.5Z"/></svg>';
  const amount = document.createElement('strong');
  amount.className = 'chip-ml';
  amount.textContent = `${formatMl(ml)} mL`;
  li.append(prompt, drop, amount);
  historyList.append(li);
  historyEl.hidden = false;
  historyList.scrollLeft = historyList.scrollWidth;
}

function clearHistory() {
  historyList.replaceChildren();
  historyEl.hidden = true;
}

function finishRun(run: number) {
  if (run !== runId || !currentEstimate) return;
  const est = currentEstimate;
  faucet.classList.remove('pouring');
  waterMeter.classList.remove('pouring');
  updateMeter(est.waterMl, est.waterMl);
  billWaterEl.textContent = formatMl(est.waterMl);
  billWhEl.textContent = `${formatWh(est.wh)} Wh`;
  billCo2El.textContent = `${formatCo2(est.co2G)} g`;
  billOnsiteEl.textContent = `${formatMl(est.onsiteMl)} mL`;
  billDropsEl.textContent = `${est.drops}`;
  billCompareEl.textContent = est.compare;
  receipt.classList.remove('bump');
  receipt.classList.add('done');

  state.session.prompts += 1;
  state.session.ml += est.waterMl;
  state.session.drops += est.drops;
  renderSession();
  addHistoryChip(est.text, est.waterMl);
}

function startPour(text: string) {
  const est = estimatePrompt(text);
  currentEstimate = est;
  const run = ++runId;

  activeDrops = [];
  splashes = [];
  landed = 0;
  totalDrops = est.drops;
  totalMl = est.waterMl;
  liveMl = 0;
  updateMeter(0, totalMl);
  waterMeter.classList.add('pouring');

  state.session.billNo += 1;
  receipt.classList.remove('idle', 'done', 'bump');
  void receipt.offsetWidth;
  billNoEl.textContent = `no. ${String(state.session.billNo).padStart(3, '0')}`;
  billPromptEl.textContent = `“${text}”`;
  billWaterEl.textContent = '0.00';
  billMultEl.textContent = est.multLabel;
  billWhEl.textContent = '— Wh';
  billCo2El.textContent = '— g';
  billOnsiteEl.textContent = '— mL';
  billDropsEl.textContent = `0 / ${est.drops}`;
  billCompareEl.textContent = `${est.label} · pouring…`;
  faucet.classList.add('pouring');
  document.body.classList.add('has-bill');

  if (isSmallScreen()) {
    window.setTimeout(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 60);
  }

  const stagger = prefersReducedMotion()
    ? 55
    : Math.min(130, Math.max(38, 2800 / est.drops));

  for (let i = 0; i < est.drops; i += 1) {
    window.setTimeout(() => {
      if (run !== runId) return;
      const who: Who = i % 2 === 0 ? 'sam' : 'dario';
      spawnDrop(who, est, run);
      if (i === est.drops - 1) {
        window.setTimeout(() => {
          if (run === runId) faucet.classList.remove('pouring');
        }, 520);
      }
    }, i * stagger);
  }
}

/* ---------- events ---------- */

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) {
    promptWrap.classList.remove('shake');
    void promptWrap.offsetWidth;
    promptWrap.classList.add('shake');
    input.focus();
    return;
  }
  ensureAudio();
  startPour(text);
  input.value = '';
  input.placeholder = 'ask another prompt…';
  if (isSmallScreen()) {
    input.blur();
  } else {
    input.focus();
  }
});

input.addEventListener('input', () => promptWrap.classList.remove('shake'));

soundBtn.addEventListener('click', () => {
  state.soundOn = !state.soundOn;
  soundBtn.setAttribute('aria-pressed', String(state.soundOn));
  soundBtn.textContent = `sound: ${state.soundOn ? 'on' : 'off'}`;
  if (state.soundOn) {
    ensureAudio();
    if (audio) {
      const t = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.setValueAtTime(420, t);
      osc.frequency.exponentialRampToValueAtTime(600, t + 0.08);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.05, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.14);
    }
  }
});

resetBtn.addEventListener('click', () => {
  runId += 1;
  activeDrops = [];
  splashes = [];
  currentEstimate = null;
  totalMl = 0;
  faucet.classList.remove('pouring');
  waterMeter.classList.remove('pouring');
  updateMeter(0, 1);
  state.session = { prompts: 0, ml: 0, drops: 0, billNo: 0 };
  document.body.classList.remove('has-bill');
  resetReceipt();
  clearHistory();
  renderSession();
  input.value = '';
  input.placeholder = DEFAULT_PLACEHOLDER;
  input.focus();
});

nextBtn.addEventListener('click', () => {
  receipt.classList.remove('done');
  input.focus();
});

function setInfoOpen(open: boolean) {
  waterMeter.classList.toggle('info-open', open);
  infoBtn.setAttribute('aria-expanded', String(open));
}

infoBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  setInfoOpen(!waterMeter.classList.contains('info-open'));
});

document.addEventListener('click', (event) => {
  const target = event.target as Node | null;
  if (target && !waterMeter.contains(target)) setInfoOpen(false);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setInfoOpen(false);
});
