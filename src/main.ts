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
  ANCHOR,
  CACHE_READ_FACTOR,
  DROP_ML,
  compareWater,
  effortLabel,
  estimatePrompt,
  formatCo2,
  formatMl,
  formatWh,
  tokensToEstimate,
  type Estimate,
} from './estimate';
import { GRID_ML_PER_TOKEN, ONSITE_ML_PER_TOKEN } from './water';
import {
  MAX_PROMPT_CHARS,
  condenseEvents,
  parseSessionFile,
  sumEvents,
  type ParsedSession,
} from './session-parse';
import { anonLogoSvg, modelLogoSvg, providerLogoSvg } from './logos';
import {
  DEFAULT_MODEL_ID,
  MODELS,
  contextLabel,
  getModel,
  priceLabel,
  type Effort,
} from './models';
import { bellyFullness, setBelly } from './belly';
import { nozzleFor, renderPipes } from './pipe';
import { launchFlight, type FlightController } from './flight';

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
  big: boolean;
  parts: { vx: number; vy: number; r: number }[];
};

type SlipRefs = {
  root: HTMLElement;
  slip: HTMLElement;
  water: HTMLElement;
  sub: HTMLElement;
};

type SessionItem = { id: number; prompt: string; estimate: Estimate };

const $ = <T extends HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return el;
};

const canvas = $<HTMLCanvasElement>('#drops');
const ctx = canvas.getContext('2d')!;
const chatScroll = $<HTMLElement>('#chat-scroll');
const messagesEl = $<HTMLElement>('#messages');
const chatTitle = $<HTMLElement>('#chat-title');
const scoreboard = $<HTMLElement>('#scoreboard');
const scoreMlEl = $<HTMLElement>('#score-ml');
const scoreDropsEl = $<HTMLElement>('#score-drops');
const scorePromptsEl = $<HTMLElement>('#score-prompts');
const scorePromptWord = $<HTMLElement>('#score-prompt-word');
const finishBtn = $<HTMLButtonElement>('#finish-btn');
const infoBtn = $<HTMLButtonElement>('#info-btn');
const form = $<HTMLFormElement>('#prompt-form');
const input = $<HTMLTextAreaElement>('#prompt');
const DEFAULT_PLACEHOLDER = input.placeholder;
const sendBtn = $<HTMLButtonElement>('#send-btn');
const sendLabel = $<HTMLElement>('.send-label');
const modelBtn = $<HTMLButtonElement>('#model-btn');
const modelBtnText = $<HTMLElement>('#model-btn-text');
const modelMenu = $<HTMLElement>('#model-menu');
const effortBtn = $<HTMLButtonElement>('#effort-btn');
const effortBtnText = $<HTMLElement>('#effort-btn-text');
const effortMenu = $<HTMLElement>('#effort-menu');
const soundBtn = $<HTMLButtonElement>('#sound');
const resetBtn = $<HTMLButtonElement>('#reset');
const faucet = $<HTMLElement>('#faucet');
const spoutEl = $<HTMLElement>('#spout');
const pipesEl = (() => {
  const el = document.querySelector<SVGSVGElement>('#pipes');
  if (!el) throw new Error('Missing element: #pipes');
  return el;
})();
const crittersEl = $<HTMLElement>('.critters');

const billModal = $<HTMLElement>('#bill-modal');
const billClose = $<HTMLButtonElement>('#bill-close');
const keepGoingBtn = $<HTMLButtonElement>('#keep-going');
const newSessionBtn = $<HTMLButtonElement>('#new-session');
const billTotalEl = $<HTMLElement>('#bill-total');
const billCompareEl = $<HTMLElement>('#bill-compare');
const billWhEl = $<HTMLElement>('#bill-wh');
const billCo2El = $<HTMLElement>('#bill-co2');
const billOnsiteEl = $<HTMLElement>('#bill-onsite');
const billDropsEl = $<HTMLElement>('#bill-drops');
const billPromptsEl = $<HTMLElement>('#bill-prompts');
const billTokensEl = $<HTMLElement>('#bill-tokens');
const billItemsEl = $<HTMLOListElement>('#bill-items');
const glassCountEl = $<HTMLElement>('#glass-count');
const glassUnitEl = $<HTMLElement>('#glass-unit');
const glassSubEl = $<HTMLElement>('#glass-sub');
const glassWallEl = $<HTMLElement>('#glass-wall');
const billShareX = $<HTMLButtonElement>('#bill-share-x');
const billCopyLink = $<HTMLButtonElement>('#bill-copy-link');
const billShareNative = $<HTMLButtonElement>('#bill-share-native');
const billShareMsg = $<HTMLElement>('#bill-share-msg');
const billDetailsToggle = $<HTMLButtonElement>('#bill-details-toggle');
const billDetails = $<HTMLElement>('#bill-details');
const handleModal = $<HTMLElement>('#handle-modal');
const handleForm = $<HTMLFormElement>('#handle-form');
const handleInput = $<HTMLInputElement>('#handle-input');
const handleError = $<HTMLElement>('#handle-error');
const handleSkip = $<HTMLButtonElement>('#handle-skip');
const handleClose = $<HTMLButtonElement>('#handle-close');
const headerWall = $<HTMLElement>('#header-wall');
const wallYou = $<HTMLButtonElement>('#wall-you');
const wallDay = $<HTMLAnchorElement>('#wall-day');
const wallStreak = $<HTMLAnchorElement>('#wall-streak');
const wallSep = $<HTMLElement>('#wall-sep');
const wallTop = $<HTMLElement>('#wall-top');
const replayBar = $<HTMLElement>('#replay-bar');
const replayProvider = $<HTMLElement>('#replay-provider');
const replayText = $<HTMLElement>('#replay-text');
const replayProgress = $<HTMLElement>('#replay-progress');
const replayStartBtn = $<HTMLButtonElement>('#replay-start');
const replaySpeedBtn = $<HTMLButtonElement>('#replay-speed');
const replayFinishBtn = $<HTMLButtonElement>('#replay-finish');
const replayReceiptBtn = $<HTMLButtonElement>('#replay-receipt');
const leagueMsg = $<HTMLElement>('#league-msg');
const leagueChips = $<HTMLElement>('#league-chips');
const leagueToday = $<HTMLElement>('#league-today');
const leagueStreak = $<HTMLElement>('#league-streak');
const leagueChangeBtn = $<HTMLButtonElement>('#league-change');

type ReplayEvent = {
  freshInput: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  thinking: number;
  prompt?: string;
  ml: number;
};

type ReplayData = {
  id: string;
  provider: string;
  providerLabel: string;
  model: string;
  prompts: number;
  cacheFactor: number;
  totals: { waterMl: number; activeTokens: number };
  events: ReplayEvent[];
};

let replayMode = false;
let replayData: ReplayData | null = null;
let replayIndex = 0;
let replayTimer = 0;
let replayRunning = false;
let replayStarting = false;
let replaySpeed = 1;

const state = {
  soundOn: true,
  session: { prompts: 0, ml: 0, drops: 0, wh: 0, co2: 0, onsite: 0, tokens: 0 },
  modelId: DEFAULT_MODEL_ID,
  effort: 'auto' as 'auto' | Effort,
  pouring: false,
  flying: false,
};
const sessionItems: SessionItem[] = [];

const isCompact = () =>
  window.matchMedia('(max-width: 899px), (max-height: 620px)').matches;
const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

let dpr = 1;
function resizeCanvas() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', () => {
  resizeCanvas();
  requestAnimationFrame(() => renderPipes(pipesEl));
});
resizeCanvas();

/* keyboard on phones: lift the composer above the soft keyboard */
function trackKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
  const open = kb > 80;
  document.documentElement.style.setProperty('--kb', `${Math.round(kb)}px`);
  document.body.classList.toggle('kb-open', open);
  if (open) resizeCanvas();
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', trackKeyboard);
  window.visualViewport.addEventListener('scroll', trackKeyboard);
}
trackKeyboard();

let runId = 0;
let activeDrops: Drop[] = [];
let splashes: Splash[] = [];
let currentEstimate: Estimate | null = null;
let currentSlip: SlipRefs | null = null;
let totalDrops = 0;
let landed = 0;
let liveMl = 0;
let pendingFly = 0;
let lastFlyAt = 0;
let billNo = 0;

/* ---------- belly balloon ---------- */

let bellyMl = 0;
let flight: FlightController | null = null;

function updateBelly() {
  setBelly(crittersEl, bellyMl);
}

function bellyCenter(who: Who): Point {
  const el = document.querySelector<HTMLElement>(`#${who} .critter-art`);
  if (!el) return getMouthPoint(who);
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height * 0.62 };
}

function showBoing(x: number, y: number, word: string) {
  const span = document.createElement('span');
  span.className = 'boing';
  span.textContent = word;
  span.style.left = `${x}px`;
  span.style.top = `${y}px`;
  document.body.append(span);
  window.setTimeout(() => span.remove(), 920);
}

function blastBurst(who: Who) {
  const { x, y } = bellyCenter(who);
  for (let i = 0; i < 10; i += 1) {
    spawnSplash(x + (Math.random() - 0.5) * 46, y + (Math.random() - 0.5) * 34, i >= 6);
  }
  showBoing(x, y - 28, 'BLAST OFF!');
  playBoing('blast');
}

function launchBellyFlight() {
  state.flying = true;
  sendBtn.disabled = true;
  sendBtn.classList.add('busy');
  sendLabel.textContent = 'hold on…';

  blastBurst('sam');
  window.setTimeout(() => blastBurst('dario'), replayMode ? 240 / replaySpeed : 240);

  flight = launchFlight(
    {
      onCollision: (x, y, kind) => {
        spawnSplash(x, y, true);
        showBoing(
          x,
          y,
          kind === 'pair' ? 'BONK!' : kind === 'kick' ? 'WHEE!' : 'BOING!',
        );
        playBoing(kind);
      },
      onDone: () => {
        flight = null;
        state.flying = false;
        for (const who of ['sam', 'dario'] as const) {
          const { x, y } = bellyCenter(who);
          spawnSplash(x, y + 80, true);
        }
        bellyMl = 0;
        updateBelly();
        sendBtn.disabled = false;
        sendBtn.classList.remove('busy');
        sendLabel.textContent = 'drop it';
        renderScore();
        if (replayMode) {
          input.blur();
          if (replayRunning) scheduleReplayNext(320);
          return;
        }
        if (!isCompact()) input.focus();
      },
    },
    { maxSeconds: 8, maxBounces: 14, returnMs: 820, speed: replayMode ? replaySpeed : 1 },
  );
}

/* ---------- score ---------- */

function renderScore() {
  const total = state.session.ml + liveMl;
  scoreMlEl.textContent = formatMl(total);
  scoreDropsEl.textContent = String(state.session.drops + landed);
  scorePromptsEl.textContent = String(state.session.prompts);
  scorePromptWord.textContent = state.session.prompts === 1 ? 'prompt' : 'prompts';
  finishBtn.disabled = state.pouring || state.session.prompts === 0;
}

function pulseScore() {
  scoreboard.classList.remove('pulse');
  void scoreboard.offsetWidth;
  scoreboard.classList.add('pulse');
}

function flyScore(amount: number, fromX: number, fromY: number) {
  const scoreRect = scoreboard.getBoundingClientRect();
  const span = document.createElement('span');
  span.className = 'score-fly';
  span.textContent = `+${formatMl(amount)} mL`;
  span.style.left = `${fromX}px`;
  span.style.top = `${fromY}px`;
  span.style.opacity = '1';
  document.body.append(span);

  const dx = scoreRect.left + scoreRect.width / 2 - fromX;
  const dy = scoreRect.top + scoreRect.height / 2 - fromY;
  window.requestAnimationFrame(() => {
    span.style.transform = `translate(${dx}px, ${dy}px) scale(0.72)`;
    span.style.opacity = '0';
  });
  window.setTimeout(() => span.remove(), 760);
  pulseScore();
}

/* ---------- layout ---------- */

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

function spawnSplash(x: number, y: number, big = false) {
  const parts = Array.from({ length: big ? 11 : 6 }, () => ({
    vx: (Math.random() - 0.5) * (big ? 190 : 130),
    vy: big ? -70 - Math.random() * 190 : -35 - Math.random() * 105,
    r: (big ? 1.6 : 1.2) + Math.random() * (big ? 2.8 : 2.1),
  }));
  splashes.push({ x, y, t0: performance.now(), big, parts });
}

function drawSplash(s: Splash, st: number, elapsed: number) {
  const fade = 1 - st;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(s.x, s.y, 5 + st * 30, 2.5 + st * 11, 0, 0, Math.PI * 2);
  ctx.strokeStyle = s.big ? `rgba(111,181,214,${0.82 * fade})` : `rgba(47,127,168,${0.72 * fade})`;
  ctx.lineWidth = (s.big ? 3 : 2.2) * fade + 0.6;
  ctx.stroke();
  for (const p of s.parts) {
    const px = s.x + p.vx * elapsed;
    const py = s.y + p.vy * elapsed + 420 * elapsed * elapsed;
    ctx.beginPath();
    ctx.arc(px, py, p.r * (0.6 + 0.4 * fade), 0, Math.PI * 2);
    ctx.fillStyle = s.big
      ? p.r > 2.6
        ? `rgba(152,212,234,${0.9 * fade})`
        : `rgba(47,127,168,${0.86 * fade})`
      : `rgba(47,127,168,${0.86 * fade})`;
    ctx.fill();
  }
  ctx.restore();
}

/* ---------- sound ---------- */

let audio: AudioContext | null = null;
let lastGulpAt = -1;

function audioIsRunning(): boolean {
  return Boolean(audio && audio.state === 'running');
}

function syncSoundButton() {
  const locked = state.soundOn && !audioIsRunning();
  soundBtn.setAttribute('aria-pressed', String(state.soundOn));
  soundBtn.textContent = state.soundOn ? (locked ? 'sound: tap' : 'sound: on') : 'sound: off';
  soundBtn.title = !state.soundOn
    ? 'Turn sound on'
    : locked
      ? 'Tap to enable sound'
      : 'Turn sound off';
}

function ensureAudio(): Promise<void> {
  if (!audio) {
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctor) {
        audio = new Ctor();
        audio.addEventListener('statechange', syncSoundButton);
      }
    } catch {
      audio = null;
    }
  }
  if (!audio) {
    syncSoundButton();
    return Promise.resolve();
  }
  if (audio.state !== 'running') {
    return audio
      .resume()
      .catch(() => {})
      .then(() => syncSoundButton());
  }
  syncSoundButton();
  return Promise.resolve();
}

// Browsers block autoplay until the first tap or key press. Unlock audio on
// any gesture so normal play gets sound without extra clicks. The sound button
// handles its own gesture so the first click can unlock sound instead of muting.
function unlockAudioOnGesture(event: Event) {
  if (event.target instanceof Element && event.target.closest('#sound')) return;
  void ensureAudio();
}
document.addEventListener('pointerdown', unlockAudioOnGesture, { capture: true });
document.addEventListener(
  'keydown',
  (event) => {
    if (event.target === soundBtn && (event.key === 'Enter' || event.key === ' ')) return;
    void ensureAudio();
  },
  { capture: true },
);

function playSoundChime() {
  if (!audio || !state.soundOn) return;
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

type CollisionKind = 'wall' | 'pair' | 'kick' | 'blast';

let lastBoingAt = -1;

function playBoing(kind: CollisionKind) {
  if (!state.soundOn || !audio) return;
  const t = audio.currentTime;
  if (kind !== 'blast' && t - lastBoingAt < 0.045) return;
  lastBoingAt = t;

  const osc = audio.createOscillator();
  const gain = audio.createGain();
  const profile =
    kind === 'blast'
      ? { type: 'sawtooth' as OscillatorType, from: 180, to: 42, dur: 0.5, peak: 0.09 }
      : kind === 'pair'
        ? { type: 'square' as OscillatorType, from: 520, to: 300, dur: 0.16, peak: 0.06 }
        : kind === 'kick'
          ? { type: 'triangle' as OscillatorType, from: 340, to: 720, dur: 0.16, peak: 0.055 }
          : { type: 'sine' as OscillatorType, from: 220, to: 96, dur: 0.2, peak: 0.075 };

  osc.type = profile.type;
  osc.frequency.setValueAtTime(profile.from, t);
  osc.frequency.exponentialRampToValueAtTime(profile.to, t + profile.dur);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(profile.peak, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + profile.dur);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + profile.dur + 0.02);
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
  const small = isCompact();
  const spoutRect = spoutEl.getBoundingClientRect();
  const p0 = small
    ? {
        x: spoutRect.left + spoutRect.width / 2,
        y: spoutRect.top + spoutRect.height / 2 + 4,
      }
    : nozzleFor(who);
  const target = getMouthPoint(who);
  const p1: Point = {
    x: target.x + (Math.random() - 0.5) * 6,
    y: target.y + (Math.random() - 0.5) * 4,
  };

  let c: Point;
  let dur: number;
  if (small) {
    const dir = p1.x < p0.x ? -1 : 1;
    const spread = 40;
    c = {
      x: (p0.x + p1.x) / 2 + dir * (spread * 0.4 + Math.random() * spread),
      y: p0.y + (p1.y - p0.y) * (0.08 + Math.random() * 0.18),
    };
    dur = 460 + Math.random() * 120;
  } else {
    const fall = Math.max(40, p1.y - p0.y);
    c = {
      x: p0.x + (Math.random() - 0.5) * 8,
      y: p0.y + fall * (0.5 + Math.random() * 0.12),
    };
    dur = clamp(fall * 1.35, 240, 430) + Math.random() * 80;
  }

  activeDrops.push({
    p0: { x: p0.x + (Math.random() - 0.5) * 5, y: p0.y + 2 },
    c,
    p1,
    t0: performance.now(),
    dur: replayMode ? (140 + Math.random() * 60) / replaySpeed : prefersReducedMotion() ? 300 : dur,
    size: (small ? 6.5 : 8.5) + Math.random() * 2.6,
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
  pendingFly += d.value;
  if (currentSlip) {
    currentSlip.water.textContent = formatMl(liveMl);
    currentSlip.sub.textContent = `water swallowed · ${landed} / ${totalDrops} drops`;
  }
  renderScore();

  const now = performance.now();
  if (now - lastFlyAt > 300 || landed >= totalDrops) {
    flyScore(pendingFly, d.p1.x, d.p1.y);
    pendingFly = 0;
    lastFlyAt = now;
  }

  spawnSplash(d.p1.x, d.p1.y);
  triggerGulp(d.who);
  bellyMl += d.value;
  updateBelly();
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
    const elapsed = Math.max(0, (now - s.t0) / 1000);
    const st = Math.min(1, elapsed / 0.55);
    if (st >= 1) return false;
    drawSplash(s, st, elapsed);
    return true;
  });

  window.requestAnimationFrame(tick);
}
window.requestAnimationFrame(tick);

/* ---------- chat ---------- */

function truncate(text: string, max = 46): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function nearBottom(): boolean {
  return chatScroll.scrollHeight - chatScroll.scrollTop - chatScroll.clientHeight < 140;
}

function scrollToBottom(behavior: ScrollBehavior = 'smooth') {
  chatScroll.scrollTo({ top: chatScroll.scrollHeight, behavior });
}

function autoGrow() {
  input.style.height = 'auto';
  const max = isCompact() ? 96 : 132;
  const next = Math.min(input.scrollHeight, max);
  input.style.height = `${next}px`;
  input.style.overflowY = input.scrollHeight > max ? 'auto' : 'hidden';
}

function addUserMessage(text: string, id: number) {
  const row = document.createElement('div');
  row.className = 'msg user';
  row.dataset.id = String(id);
  const bubble = document.createElement('div');
  bubble.className = 'user-bubble';
  bubble.textContent = text;
  bubble.title = text;
  row.append(bubble);
  messagesEl.append(row);
}

function addSlipMessage(est: Estimate, id: number): SlipRefs {
  const row = document.createElement('div');
  row.className = 'msg assistant';
  row.dataset.id = String(id);

  const avatar = document.createElement('div');
  avatar.className = 'assistant-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = 'G';

  const addonTags = est.addOns
    .map((a) => `<span class="slip-tag addon">+ ${escapeHtml(a.label)}</span>`)
    .join('');
  const slip = document.createElement('div');
  slip.className = 'water-slip';
  slip.innerHTML = `
    <div class="slip-head"><span>gulp</span><span>no. ${String(id).padStart(3, '0')}</span></div>
    <div class="slip-main"><span class="slip-est">≈</span><span class="slip-ml">0.00</span><span class="slip-unit">mL</span></div>
    <p class="slip-sub">water swallowed · 0 / ${est.drops} drops</p>
    <div class="slip-tags">
      <span class="slip-tag">${escapeHtml(est.taskLabel)}</span>
      <span class="slip-tag">${
        est.importedLabel
          ? `${escapeHtml(est.activeTokens.toLocaleString('en-US'))} tokens`
          : `effort ${escapeHtml(effortLabel(est.effortChoice, est.effortUsed))}`
      }</span>
      <span class="slip-tag tag-model">${modelLogoSvg(est.model.name)}<span>${escapeHtml(est.model.name)}</span></span>
      ${addonTags}
    </div>
  `;

  row.append(avatar, slip);
  messagesEl.append(row);

  return {
    root: row,
    slip,
    water: slip.querySelector<HTMLElement>('.slip-ml')!,
    sub: slip.querySelector<HTMLElement>('.slip-sub')!,
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function finishRun(run: number) {
  if (run !== runId || !currentEstimate || !currentSlip) return;
  const est = currentEstimate;
  const slip = currentSlip;
  const wasNearBottom = nearBottom();

  faucet.classList.remove('pouring');
  pipesEl.classList.remove('pouring');
  slip.water.textContent = formatMl(est.waterMl);
  slip.sub.textContent = `water swallowed · ${est.drops} drops`;
  slip.slip.classList.add('done');

  state.session.prompts += 1;
  state.session.ml += est.waterMl;
  state.session.drops += est.drops;
  state.session.wh += est.wh;
  state.session.co2 += est.co2G;
  state.session.onsite += est.onsiteMl;
  state.session.tokens += est.activeTokens;

  liveMl = 0;
  landed = 0;
  pendingFly = 0;
  state.pouring = false;
  sendBtn.disabled = false;
  sendBtn.classList.remove('busy');
  sendLabel.textContent = 'drop it';
  renderScore();

  if (wasNearBottom) scrollToBottom('smooth');

  if (bellyFullness(bellyMl) >= 0.995) {
    if (prefersReducedMotion()) {
      blastBurst('sam');
      bellyMl = 0;
      updateBelly();
    } else {
      launchBellyFlight();
      return;
    }
  }

  if (replayMode) {
    if (replayRunning) scheduleReplayNext(430);
    return;
  }

  if (!isCompact()) input.focus();
}

function startPour(est: Estimate, slip: SlipRefs) {
  const run = ++runId;
  activeDrops = [];
  splashes = [];
  landed = 0;
  totalDrops = est.drops;
  liveMl = 0;
  pendingFly = 0;
  lastFlyAt = 0;
  currentEstimate = est;
  currentSlip = slip;

  state.pouring = true;
  sendBtn.disabled = true;
  sendBtn.classList.add('busy');
  sendLabel.textContent = 'pouring…';
  faucet.classList.add('pouring');
  pipesEl.classList.add('pouring');
  renderPipes(pipesEl);
  renderScore();

  const stagger = replayMode
    ? Math.min(10, Math.max(3, 380 / est.drops)) / replaySpeed
    : prefersReducedMotion()
      ? 55
      : Math.min(130, Math.max(38, 2800 / est.drops));

  for (let i = 0; i < est.drops; i += 1) {
    window.setTimeout(() => {
      if (run !== runId) return;
      const who: Who = i % 2 === 0 ? 'sam' : 'dario';
      spawnDrop(who, est, run);
      if (i === est.drops - 1) {
        window.setTimeout(() => {
                  if (run === runId) {
            faucet.classList.remove('pouring');
            pipesEl.classList.remove('pouring');
          }
        }, 520);
      }
    }, i * stagger);
  }
}

/* ---------- menus ---------- */

let openMenu: 'model' | 'effort' | null = null;

function renderModelMenu() {
  modelMenu.replaceChildren();
  const top = document.createElement('div');
  top.className = 'menu-label';
  top.textContent = 'model';
  modelMenu.append(top);

  for (const m of MODELS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `menu-item${m.id === state.modelId ? ' selected' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(m.id === state.modelId));
    btn.dataset.model = m.id;

    const main = document.createElement('span');
    main.className = 'menu-item-main';
    const name = document.createElement('strong');
    name.textContent = m.name;
    const sub = document.createElement('small');
    sub.textContent = `${m.lab} · ${contextLabel(m)}`;
    main.append(name, sub);

    const price = document.createElement('span');
    price.className = 'menu-item-price';
    price.textContent = priceLabel(m);
    btn.append(main, price);

    btn.addEventListener('click', () => {
      state.modelId = m.id;
      if (state.effort !== 'auto' && !m.efforts?.includes(state.effort)) {
        state.effort = 'auto';
      }
      updateControlLabels();
      renderModelMenu();
      renderEffortMenu();
      setMenu(null);
    });
    modelMenu.append(btn);
  }

  const foot = document.createElement('div');
  foot.className = 'menu-foot';
  foot.textContent = 'Model data: models.dev (MIT) · prices USD / 1M tokens';
  modelMenu.append(foot);
}

function renderEffortMenu() {
  effortMenu.replaceChildren();
  const model = getModel(state.modelId);
  const top = document.createElement('div');
  top.className = 'menu-label';
  top.textContent = 'reasoning effort';
  effortMenu.append(top);

  const auto = document.createElement('button');
  auto.type = 'button';
  auto.className = `menu-item${state.effort === 'auto' ? ' selected' : ''}`;
  auto.setAttribute('role', 'option');
  auto.setAttribute('aria-selected', String(state.effort === 'auto'));
  const autoMain = document.createElement('span');
  autoMain.className = 'menu-item-main';
  const autoName = document.createElement('strong');
  autoName.textContent = 'auto';
  const autoSub = document.createElement('small');
  autoSub.textContent = 'picks effort from task size';
  autoMain.append(autoName, autoSub);
  auto.append(autoMain);
  auto.addEventListener('click', () => {
    state.effort = 'auto';
    updateControlLabels();
    renderEffortMenu();
    setMenu(null);
  });
  effortMenu.append(auto);

  const desc: Record<Effort, string> = {
    none: 'no thinking tokens',
    low: 'light thinking',
    medium: 'balanced',
    high: 'more thinking',
    xhigh: 'heavy thinking',
    max: 'longest thinking',
  };

  for (const effort of model.efforts ?? []) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `menu-item${state.effort === effort ? ' selected' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(state.effort === effort));
    const main = document.createElement('span');
    main.className = 'menu-item-main';
    const strong = document.createElement('strong');
    strong.textContent = effort;
    const small = document.createElement('small');
    small.textContent = desc[effort];
    main.append(strong, small);
    btn.append(main);
    btn.addEventListener('click', () => {
      state.effort = effort;
      updateControlLabels();
      renderEffortMenu();
      setMenu(null);
    });
    effortMenu.append(btn);
  }

  const foot = document.createElement('div');
  foot.className = 'menu-foot';
  foot.textContent = 'Thinking tokens count as output tokens.';
  effortMenu.append(foot);
}

function updateControlLabels() {
  modelBtnText.textContent = getModel(state.modelId).shortName;
  effortBtnText.textContent = state.effort;
}

function setMenu(which: 'model' | 'effort' | null) {
  openMenu = which;
  modelMenu.hidden = which !== 'model';
  effortMenu.hidden = which !== 'effort';
  modelBtn.setAttribute('aria-expanded', String(which === 'model'));
  effortBtn.setAttribute('aria-expanded', String(which === 'effort'));
}

modelBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  setMenu(openMenu === 'model' ? null : 'model');
});
effortBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  setMenu(openMenu === 'effort' ? null : 'effort');
});
document.addEventListener('click', (event) => {
  const target = event.target as Element | null;
  if (openMenu && !target?.closest('.menu-wrap')) setMenu(null);
});

/* ---------- info note ---------- */

function setInfoOpen(open: boolean) {
  scoreboard.classList.toggle('info-open', open);
  infoBtn.setAttribute('aria-expanded', String(open));
}

infoBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  setInfoOpen(!scoreboard.classList.contains('info-open'));
});

document.addEventListener('click', (event) => {
  const target = event.target as Node | null;
  if (target && !scoreboard.contains(target)) setInfoOpen(false);
});

/* ---------- session bill ---------- */

function closeBill() {
  billModal.hidden = true;
}

/* ---------- leaderboard ---------- */

const HANDLE_RE = /^[A-Za-z0-9_]{2,15}$/;
const HANDLE_STORE_KEY = 'gulp.handle';
const HANDLE_SKIPPED_KEY = 'gulp.handleSkipped';
let lastHandle = '';

function loadStoredHandle(): string {
  try {
    const raw = window.localStorage.getItem(HANDLE_STORE_KEY) ?? '';
    const clean = raw.trim().replace(/^@+/, '');
    return HANDLE_RE.test(clean) ? clean : '';
  } catch {
    return '';
  }
}

function storageSkipped(): boolean {
  try {
    return window.localStorage.getItem(HANDLE_SKIPPED_KEY) === '1';
  } catch {
    return false;
  }
}

function storeHandle(handle: string) {
  try {
    window.localStorage.setItem(HANDLE_STORE_KEY, handle);
    window.localStorage.removeItem(HANDLE_SKIPPED_KEY);
  } catch {
    // private mode or storage blocked: keep it in memory only
  }
}

function storeSkipped() {
  try {
    window.localStorage.setItem(HANDLE_SKIPPED_KEY, '1');
  } catch {
    // ignore
  }
}

lastHandle = loadStoredHandle();

let topEntry: { handle: string; ml: number; anonymous: boolean } | null = null;
let headerDailyRank: number | null = null;
let headerStreakCurrent = 0;
let headerStreakLongest = 0;

function wallMl(ml: number): string {
  if (ml < 0.1) return `${ml.toFixed(3)} mL`;
  if (ml < 100) return `${ml.toFixed(2)} mL`;
  return `${ml.toFixed(1)} mL`;
}

const AGENT_UPLOAD_VERSION = '1.0.0';

function buildAgentPrompt(): string {
  const origin = window.location.origin;
  return [
    'Run this command now and show me the link and water line it prints:',
    '',
    `npx -y --package=${origin}/agent/gulp-upload-${AGENT_UPLOAD_VERSION}.tgz gulp-upload --endpoint ${origin}`,
    '',
    'If it needs permission or the sandbox blocks it, ask me first. Do not change repo files. If it fails, show me the error and stop. Do not guess the link or numbers.',
  ].join('\n');
}

function renderHeaderWall() {
  const hasYou = Boolean(lastHandle);
  wallYou.hidden = false;
  wallYou.classList.toggle('is-anon', !hasYou);
  if (hasYou) {
    wallYou.textContent = `@${lastHandle}`;
    wallYou.title = 'Change your X username';
  } else {
    wallYou.innerHTML = `${anonLogoSvg()}<span>anonymous</span>`;
    wallYou.title = 'Add your X username';
  }
  wallDay.textContent = headerDailyRank ? `today #${headerDailyRank}` : 'today —';
  wallDay.title = headerDailyRank ? `Today's daily challenge rank: #${headerDailyRank}` : 'Daily challenge';
  wallStreak.hidden = headerStreakCurrent <= 0;
  if (headerStreakCurrent > 0) {
    wallStreak.textContent = `${headerStreakCurrent}-day streak`;
    wallStreak.title = `Current streak: ${headerStreakCurrent} day${headerStreakCurrent === 1 ? '' : 's'} · best ${headerStreakLongest} day${headerStreakLongest === 1 ? '' : 's'}`;
  }
  wallSep.hidden = !topEntry;
  if (topEntry) {
    const score = wallMl(topEntry.ml);
    wallTop.innerHTML = topEntry.anonymous
      ? `${anonLogoSvg()}<span>#1 Anonymous · ${escapeHtml(score)}</span>`
      : `#1 @${escapeHtml(topEntry.handle)} · ${escapeHtml(score)}`;
  } else {
    wallTop.textContent = 'wall of thirst';
  }
  headerWall.hidden = false;
}

async function refreshHeaderTop() {
  try {
    const res = await fetch('/api/leaderboard', { cache: 'no-store' });
    if (!res.ok) throw new Error('bad response');
    const data = (await res.json()) as {
      entries?: Array<{ handle: string; ml: number; anonymous?: boolean }>;
    };
    const first = data.entries?.[0];
    topEntry = first ? { handle: first.handle, ml: first.ml, anonymous: Boolean(first.anonymous) } : null;
  } catch {
    topEntry = null;
  }
  renderHeaderWall();
}

async function refreshHeaderStats() {
  try {
    const params = new URLSearchParams({ period: 'day' });
    if (lastHandle) {
      params.set('handle', lastHandle);
    } else {
      params.set('anonymous', '1');
      params.set('anonId', getAnonId());
    }
    const res = await fetch(`/api/leaderboard?${params}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('bad response');
    const data = (await res.json()) as {
      you?: { rank?: number } | null;
      streak?: { current?: number; longest?: number } | null;
    };
    headerDailyRank = typeof data.you?.rank === 'number' ? data.you.rank : null;
    headerStreakCurrent = Number(data.streak?.current ?? 0);
    headerStreakLongest = Number(data.streak?.longest ?? 0);
  } catch {
    headerDailyRank = null;
    headerStreakCurrent = 0;
    headerStreakLongest = 0;
  }
  renderHeaderWall();
}

function openHandleModal() {
  handleError.textContent = '';
  handleInput.value = lastHandle;
  handleModal.hidden = false;
  window.setTimeout(() => handleInput.focus(), 40);
}

function closeHandleModal() {
  if (handleModal.hidden) return;
  handleModal.hidden = true;
}

function saveHandleFromModal() {
  const handle = handleInput.value.trim().replace(/^@+/, '');
  if (!HANDLE_RE.test(handle)) {
    handleError.textContent = 'Use 2–15 letters, numbers or _ for your X username.';
    handleInput.focus();
    return;
  }
  lastHandle = handle;
  storeHandle(handle);
  headerDailyRank = null;
  headerStreakCurrent = 0;
  headerStreakLongest = 0;
  renderHeaderWall();
  closeHandleModal();
  void refreshHeaderStats();
  if (!billModal.hidden && state.session.prompts > 0 && !state.pouring) {
    lastPostedKey = '';
    if (postingScoreKey) postingScoreKey = '';
    leagueChangeBtn.textContent = 'change username';
    void autoPostScore();
  }
}

function skipHandleModal() {
  if (!lastHandle) storeSkipped();
  closeHandleModal();
}

handleForm.addEventListener('submit', (event) => {
  event.preventDefault();
  saveHandleFromModal();
});
handleSkip.addEventListener('click', skipHandleModal);
handleClose.addEventListener('click', skipHandleModal);
handleModal.addEventListener('click', (event) => {
  if (event.target === handleModal) skipHandleModal();
});
wallYou.addEventListener('click', openHandleModal);

const ANON_ID_KEY = 'gulp.anonId';
let memoryAnonId = '';
let lastPostedKey = '';
let postingScoreKey = '';

function setLeagueMsg(text: string, tone: 'idle' | 'ok' | 'err' = 'idle', anonymous = false) {
  if (anonymous && text) {
    leagueMsg.innerHTML = `${anonLogoSvg()}<span>${escapeHtml(text)}</span>`;
  } else {
    leagueMsg.textContent = text;
  }
  leagueMsg.dataset.tone = tone;
}

function getAnonId(): string {
  try {
    let id = window.localStorage.getItem(ANON_ID_KEY) ?? '';
    if (!/^[a-z0-9]{8,24}$/.test(id)) {
      const bytes = new Uint8Array(7);
      if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
      else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
      id = Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      window.localStorage.setItem(ANON_ID_KEY, id);
    }
    return id;
  } catch {
    if (!memoryAnonId) {
      memoryAnonId = Math.random().toString(16).slice(2, 16).padEnd(8, '0').slice(0, 14);
    }
    return memoryAnonId;
  }
}

async function autoPostScore() {
  if (state.session.prompts === 0) return;
  const anonymous = !lastHandle;
  const ml = Math.round(state.session.ml * 100) / 100;
  const sig = `${anonymous ? 'anon' : lastHandle}|${ml}|${state.session.prompts}`;
  if (sig === lastPostedKey || sig === postingScoreKey) return;
  postingScoreKey = sig;
  setLeagueMsg(anonymous ? 'Posting your score anonymously…' : `Posting your score as @${lastHandle}…`, 'idle', anonymous);

  try {
    const payload = anonymous
      ? { anonymous: true, anonId: getAnonId(), ml, prompts: state.session.prompts }
      : { handle: lastHandle, ml, prompts: state.session.prompts };
    const res = await fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => null)) as
      | {
          rank?: number;
          top10?: boolean;
          error?: string;
          daily?: { rank?: number; day?: string; ml?: number };
          streak?: { current?: number; longest?: number; lastActiveDay?: string };
        }
      | null;
    if (!res.ok || !data || typeof data.rank !== 'number') {
      lastPostedKey = '';
      setLeagueMsg(data?.error ?? 'Could not reach the wall. Try again.', 'err', anonymous);
      return;
    }
    lastPostedKey = sig;
    if (typeof data.daily?.rank === 'number') headerDailyRank = data.daily.rank;
    if (typeof data.streak?.current === 'number') headerStreakCurrent = data.streak.current;
    if (typeof data.streak?.longest === 'number') headerStreakLongest = data.streak.longest;
    renderHeaderWall();
    void refreshHeaderTop();
    void refreshHeaderStats();
    if (typeof data.daily?.rank === 'number' || typeof data.streak?.current === 'number') {
      leagueChips.hidden = false;
      leagueToday.textContent =
        typeof data.daily?.rank === 'number' ? `today #${data.daily.rank}` : 'today —';
      leagueStreak.textContent =
        typeof data.streak?.current === 'number'
          ? `${data.streak.current}-day streak`
          : 'streak —';
    }
    const text = anonymous
      ? `#${data.rank} on the wall as anonymous.${data.top10 ? ' Top 10!' : ' Drink more to climb.'}`
      : `#${data.rank} on the wall as @${lastHandle}.${data.top10 ? ' Top 10 shout-out!' : ' Drink more to climb.'}`;
    setLeagueMsg(text, 'ok', anonymous);
  } catch {
    lastPostedKey = '';
    setLeagueMsg('Could not reach the wall. Check your connection.', 'err', anonymous);
  } finally {
    if (postingScoreKey === sig) postingScoreKey = '';
  }
}

leagueChangeBtn.addEventListener('click', openHandleModal);

type BillShare = { link: string; text: string };

let billShare: BillShare | null = null;
let billSharePromise: Promise<BillShare | null> | null = null;

const ML_PER_ACTIVE_TOKEN = GRID_ML_PER_TOKEN + ONSITE_ML_PER_TOKEN;
const MAX_GLASS_ICONS = 600;

function invalidateBillShare() {
  billShare = null;
  billSharePromise = null;
  lastPostedKey = '';
}

function formatGlassesCount(glasses: number): string {
  if (glasses > 0 && glasses < 0.1) return glasses.toFixed(3);
  return glasses.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function setBillShareMsg(text: string, tone: 'ok' | 'err' | 'idle' = 'idle') {
  billShareMsg.textContent = text;
  billShareMsg.dataset.tone = tone;
}

function setBillShareBusy(busy: boolean) {
  billShareX.disabled = busy;
  billCopyLink.disabled = busy;
  billShareNative.disabled = busy;
}

function billShareText(ml: number): string {
  const glasses = formatGlassesCount(ml / 250);
  const who = lastHandle ? `@${lastHandle}'s AI prompts` : 'My AI prompts';
  return `${who} made Ram Altman and Dario Amodei gulp ${formatMl(ml)} mL of water — ${glasses} × 250 mL glasses.`;
}

function buildSharePayload() {
  const rawEvents = sessionItems.map(({ prompt, estimate }) => {
    const thinking = estimate.thinkingTokens;
    const output = estimate.answerTokens;
    const targetActive = Math.max(1, Math.round(estimate.waterMl / ML_PER_ACTIVE_TOKEN));
    const freshInput = Math.max(0, targetActive - thinking - output);
    const cleanPrompt = prompt.replace(/\r/g, '').trim().slice(0, MAX_PROMPT_CHARS);
    return {
      freshInput,
      cacheRead: 0,
      cacheWrite: 0,
      output,
      thinking,
      ...(cleanPrompt ? { prompt: cleanPrompt } : {}),
    };
  });
  const events = condenseEvents(rawEvents, 400);
  const totals = sumEvents(events);
  const models = new Set(sessionItems.map((item) => item.estimate.model.name));
  const model = models.size === 1 ? [...models][0] : models.size > 1 ? 'mixed models' : 'gulp';
  return {
    provider: 'gulp',
    model,
    prompts: sessionItems.length,
    cacheFactor: CACHE_READ_FACTOR,
    ...totals,
    events,
  };
}

async function ensureBillShare(): Promise<BillShare | null> {
  if (replayMode && replayData) {
    return {
      link: `${window.location.origin}/s/${replayData.id}`,
      text: billShareText(state.session.ml),
    };
  }
  if (billShare) return billShare;
  if (billSharePromise) return billSharePromise;

  setBillShareMsg('making share link…');
  setBillShareBusy(true);
  billSharePromise = (async () => {
    try {
      const res = await fetch('/api/simulate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildSharePayload()),
      });
      if (!res.ok) {
        let message = 'Could not make a share link.';
        try {
          const data = (await res.json()) as { error?: string };
          if (data?.error) message = data.error;
        } catch {
          // keep generic message
        }
        setBillShareMsg(message, 'err');
        return null;
      }
      const data = (await res.json()) as { id: string };
      const link = `${window.location.origin}/s/${data.id}`;
      billShare = { link, text: billShareText(state.session.ml) };
      setBillShareMsg('share link ready.', 'ok');
      return billShare;
    } catch {
      setBillShareMsg('Could not reach Gulp. Check your connection.', 'err');
      return null;
    } finally {
      setBillShareBusy(false);
    }
  })();
  const result = await billSharePromise;
  billSharePromise = null;
  return result;
}

function setBillDetails(open: boolean) {
  billDetails.hidden = !open;
  billDetailsToggle.setAttribute('aria-expanded', String(open));
  billDetailsToggle.textContent = open ? 'hide full details' : 'show full details';
}

function renderGlassWall(ml: number) {
  const glasses = ml / 250;
  const full = Math.floor(glasses);
  const frac = glasses - full;
  const hasPartial = frac > 0.001;
  const totalIcons = full + (hasPartial ? 1 : 0);
  const shown = Math.min(totalIcons, MAX_GLASS_ICONS);
  const path = 'M1.2 1 H10.8 L9.9 16 Q9.4 17 6 17 Q2.6 17 2.1 16 Z';
  const parts: string[] = [];
  for (let i = 0; i < shown; i += 1) {
    const isPartial = hasPartial && i === totalIcons - 1;
    const fillFrac = isPartial ? Math.max(0.09, frac) : 1;
    const waterY = 17 - 16 * fillFrac;
    const waterH = 16 * fillFrac + 1;
    parts.push(
      `<svg class="mini-glass${isPartial ? ' is-partial' : ''}" viewBox="0 0 12 18" aria-hidden="true"><rect class="mini-water" x="0" y="${waterY.toFixed(2)}" width="12" height="${waterH.toFixed(2)}" clip-path="url(#mini-glass-clip)"/><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`,
    );
  }
  if (totalIcons > MAX_GLASS_ICONS) {
    const extra = (totalIcons - MAX_GLASS_ICONS).toLocaleString('en-US');
    parts.push(`<span class="glass-more">+${extra} more glasses</span>`);
  }
  glassWallEl.className = `glass-wall${totalIcons <= 20 ? ' is-few' : totalIcons <= 80 ? ' is-medium' : ''}`;
  glassWallEl.innerHTML = parts.join('');
}

function openBill() {
  if (state.session.prompts === 0 || state.pouring) return;

  leagueChangeBtn.textContent = lastHandle ? 'change username' : 'add username';
  leagueChips.hidden = true;
  leagueToday.textContent = 'today —';
  leagueStreak.textContent = 'streak —';
  setLeagueMsg('Posting your score…');

  billTotalEl.textContent = formatMl(state.session.ml);
  billCompareEl.textContent = compareWater(state.session.ml);
  billWhEl.textContent = `${formatWh(state.session.wh)} Wh`;
  billCo2El.textContent = `${formatCo2(state.session.co2)} g`;
  billOnsiteEl.textContent = `${formatMl(state.session.onsite)} mL`;
  billDropsEl.textContent = String(state.session.drops);
  billPromptsEl.textContent = String(state.session.prompts);
  billTokensEl.textContent = state.session.tokens.toLocaleString('en-US');

  billItemsEl.replaceChildren();
  for (const item of sessionItems) {
    const li = document.createElement('li');
    const prompt = document.createElement('span');
    prompt.className = 'bill-item-prompt';
    prompt.textContent = item.prompt;
    prompt.title = item.prompt;

    const meta = document.createElement('span');
    meta.className = 'bill-item-meta';
    const metaText = item.estimate.importedLabel
      ? `${item.estimate.taskLabel} · ${item.estimate.model.shortName}`
      : `${item.estimate.taskLabel} · ${item.estimate.model.shortName} · ${effortLabel(
          item.estimate.effortChoice,
          item.estimate.effortUsed,
        )}`;
    meta.innerHTML = `${modelLogoSvg(item.estimate.model.name)}<span>${escapeHtml(metaText)}</span>`;

    const ml = document.createElement('span');
    ml.className = 'bill-item-ml';
    ml.textContent = `${formatMl(item.estimate.waterMl)} mL`;

    li.append(prompt, meta, ml);
    billItemsEl.append(li);
  }

  const glasses = state.session.ml / 250;
  const full = Math.floor(glasses);
  const frac = glasses - full;
  const pct = frac * 100;
  const pctText = pct >= 10 ? String(Math.round(pct)) : pct.toFixed(1).replace(/\.0$/, '');
  glassCountEl.textContent = formatGlassesCount(glasses);
  glassUnitEl.textContent = glasses === 1 ? 'glass' : 'glasses';
  const fullText = full.toLocaleString('en-US');
  glassSubEl.textContent =
    full > 0
      ? frac > 0.001
        ? `${fullText} full glass${full === 1 ? '' : 'es'} + ${pctText}% of one · 250 mL each`
        : `${fullText} full glass${full === 1 ? '' : 'es'} · 250 mL each`
      : `${pctText}% of a 250 mL glass`;
  renderGlassWall(state.session.ml);

  setBillShareMsg('');
  setBillShareBusy(false);
  billShareNative.hidden = typeof (navigator as Navigator & { share?: unknown }).share !== 'function';
  setBillDetails(false);

  billModal.hidden = false;
  billClose.focus();
  void autoPostScore();
}

billDetailsToggle.addEventListener('click', () => {
  setBillDetails(Boolean(billDetails.hidden));
});

billCopyLink.addEventListener('click', async () => {
  const share = await ensureBillShare();
  if (!share) return;
  let copied = false;
  try {
    await navigator.clipboard.writeText(share.link);
    copied = true;
  } catch {
    const area = document.createElement('textarea');
    area.value = share.link;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    area.remove();
  }
  if (copied) {
    setBillShareMsg('Link copied to clipboard.', 'ok');
  } else {
    setBillShareMsg(`Copy this link: ${share.link}`, 'ok');
  }
});

billShareNative.addEventListener('click', async () => {
  const share = await ensureBillShare();
  if (!share) return;
  const nav = navigator as Navigator & {
    share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
  };
  if (typeof nav.share !== 'function') return;
  try {
    await nav.share({ title: 'GULP water bill', text: share.text, url: share.link });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    setBillShareMsg('Could not open the share sheet.', 'err');
  }
});

billShareX.addEventListener('click', async () => {
  const popup = window.open('', '_blank');
  if (popup) popup.opener = null;
  const share = await ensureBillShare();
  if (!share) {
    popup?.close();
    return;
  }
  const intent = `https://x.com/intent/tweet?text=${encodeURIComponent(share.text)}&url=${encodeURIComponent(share.link)}`;
  if (popup) popup.location.href = intent;
  else window.open(intent, '_blank', 'noopener,noreferrer');
});

billClose.addEventListener('click', closeBill);
keepGoingBtn.addEventListener('click', closeBill);
newSessionBtn.addEventListener('click', () => {
  closeBill();
  resetSession();
});
billModal.addEventListener('click', (event) => {
  if (event.target === billModal) closeBill();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!importModal.hidden) closeImportModal();
    if (!handleModal.hidden) closeHandleModal();
    if (!billModal.hidden) closeBill();
    setInfoOpen(false);
    setMenu(null);
  }
});

/* ---------- submit + reset ---------- */

function shakeComposer() {
  form.classList.remove('shake');
  void form.offsetWidth;
  form.classList.add('shake');
}

function submitPrompt(raw: string) {
  const text = raw.trim();
  if (!text || state.pouring || replayRunning) return;

  const model = getModel(state.modelId);
  const estimate = estimatePrompt(text, model, state.effort);
  billNo += 1;
  invalidateBillShare();

  input.value = '';
  input.placeholder = 'Message Gulp…';
  autoGrow();

  document.body.classList.add('has-chat');
  renderPipes(pipesEl);
  window.requestAnimationFrame(() => renderPipes(pipesEl));
  window.setTimeout(() => renderPipes(pipesEl), 420);
  chatTitle.textContent = truncate(text, 46);
  addUserMessage(text, billNo);
  const slip = addSlipMessage(estimate, billNo);
  sessionItems.push({ id: billNo, prompt: text, estimate });

  startPour(estimate, slip);
  window.requestAnimationFrame(() => scrollToBottom('smooth'));

  if (isCompact()) input.blur();
  else if (handleModal.hidden) input.focus();
}

function resetSession() {
  flight?.cancel();
  flight = null;
  state.flying = false;
  bellyMl = 0;
  updateBelly();
  runId += 1;
  activeDrops = [];
  splashes = [];
  currentEstimate = null;
  currentSlip = null;
  totalDrops = 0;
  landed = 0;
  liveMl = 0;
  pendingFly = 0;
  billNo = 0;
  sessionItems.length = 0;
  invalidateBillShare();
  state.pouring = false;
  state.session = { prompts: 0, ml: 0, drops: 0, wh: 0, co2: 0, onsite: 0, tokens: 0 };

  faucet.classList.remove('pouring');
  pipesEl.classList.remove('pouring');
  document.body.classList.remove('has-chat');
  messagesEl.replaceChildren();
  chatTitle.textContent = 'New chat';
  chatScroll.scrollTo({ top: 0 });
  closeBill();
  closeHandleModal();
  setMenu(null);
  setInfoOpen(false);

  sendBtn.disabled = false;
  sendBtn.classList.remove('busy');
  sendLabel.textContent = 'drop it';
  input.value = '';
  input.placeholder = DEFAULT_PLACEHOLDER;
  autoGrow();
  renderScore();
  renderPipes(pipesEl);
  if (!isCompact()) input.focus();
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) {
    shakeComposer();
    input.focus();
    return;
  }
  if (state.pouring || state.flying) return;
  ensureAudio();
  submitPrompt(text);
});

input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!state.pouring && !state.flying) form.requestSubmit();
  }
});
input.addEventListener('input', () => {
  form.classList.remove('shake');
  autoGrow();
});

document.querySelectorAll<HTMLButtonElement>('.suggestion').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (state.pouring || state.flying) return;
    const text = btn.dataset.prompt ?? btn.textContent ?? '';
    ensureAudio();
    submitPrompt(text);
  });
});

finishBtn.addEventListener('click', openBill);
soundBtn.addEventListener('click', () => {
  if (state.soundOn && !audioIsRunning()) {
    void ensureAudio().then(() => {
      if (!audio) {
        state.soundOn = false;
        syncSoundButton();
        return;
      }
      syncSoundButton();
      if (state.soundOn) playSoundChime();
    });
    return;
  }
  state.soundOn = !state.soundOn;
  syncSoundButton();
  if (state.soundOn) {
    void ensureAudio().then(() => {
      syncSoundButton();
      if (state.soundOn) playSoundChime();
    });
  }
});

/* ---------- session replay on the main page ---------- */

function getReplayId(): string {
  const match = window.location.pathname.match(/^\/s\/([a-z0-9]{6,16})\/?$/);
  if (match) return match[1];
  return new URLSearchParams(window.location.search).get('sim') ?? '';
}

function replayEstimate(data: ReplayData, event: ReplayEvent, number: number): Estimate {
  const water = tokensToEstimate(event, data.cacheFactor);
  const drops = clamp(Math.round(water.waterMl / DROP_ML), 6, 72);
  const dropMl = water.waterMl / drops;
  const baseModel = getModel(state.modelId);
  const modelName = data.model || data.providerLabel;
  const model = { ...baseModel, name: modelName, shortName: modelName };
  const factor = water.activeTokens / ANCHOR.tokens;
  const promptText = event.prompt?.trim();
  return {
    prompt: promptText || `Imported ${data.providerLabel} prompt #${number}`,
    model,
    task: 'research',
    taskLabel: 'imported session',
    effortChoice: 'auto',
    effortUsed: 'medium',
    typedTokens: 0,
    hiddenTokens: 0,
    inputTokens: event.freshInput + event.cacheRead + event.cacheWrite,
    thinkingTokens: event.thinking,
    answerTokens: event.output,
    stepCount: 1,
    activeTokens: water.activeTokens,
    wh: water.wh,
    gridMl: water.gridMl,
    onsiteMl: water.onsiteMl,
    addonMl: 0,
    waterMl: water.waterMl,
    co2G: water.co2G,
    drops,
    dropMl,
    factor,
    multLabel: factor < 1.08 ? '1× median query' : `${factor.toFixed(1)}× median query`,
    compare: compareWater(water.waterMl),
    rangeLowMl: water.waterMl * 0.7,
    rangeHighMl: water.waterMl * 1.4,
    apiUsd: 0,
    addOns: [],
    importedLabel: data.providerLabel,
  };
}

function scheduleReplayNext(delayMs: number) {
  if (!replayMode || !replayRunning) return;
  window.clearTimeout(replayTimer);
  replayTimer = window.setTimeout(injectNextReplayEvent, delayMs / Math.max(1, replaySpeed));
}

function updateReplayControls() {
  const active = replayRunning;
  replaySpeedBtn.setAttribute('aria-pressed', String(replaySpeed === 2));
  replaySpeedBtn.disabled = !active;
  replayFinishBtn.disabled = !active;
  replayReceiptBtn.disabled = !replayMode || !replayData;
}

function renderReplayModelText(text: string) {
  const logo = modelLogoSvg(replayData?.model ?? '');
  replayText.innerHTML = `${logo}<span>${escapeHtml(text)}</span>`;
}

function finishReplay() {
  if (!replayMode) return;
  replayRunning = false;
  window.clearTimeout(replayTimer);
  input.disabled = false;
  input.placeholder = 'Session replayed — try your own prompt…';
  autoGrow();
  if (replayData) {
    renderReplayModelText(`${replayData.model || replayData.providerLabel} · replay finished`);
  }
  renderScore();
  updateReplayControls();
  if (!isCompact()) input.focus();
}

function finalizeReplayState() {
  if (!replayMode || !replayData) return;
  window.clearTimeout(replayTimer);
  if (flight) {
    flight.cancel();
    flight = null;
  }
  state.flying = false;
  runId += 1;
  activeDrops = [];
  splashes = [];
  faucet.classList.remove('pouring');
  pipesEl.classList.remove('pouring');
  state.pouring = false;
  liveMl = 0;
  landed = 0;
  pendingFly = 0;
  totalDrops = 0;
  bellyMl = 0;
  updateBelly();
  if (currentSlip && currentEstimate) {
    currentSlip.water.textContent = formatMl(currentEstimate.waterMl);
    currentSlip.sub.textContent = `water swallowed · ${currentEstimate.drops} drops`;
    currentSlip.slip.classList.add('done');
  }
  currentEstimate = null;
  currentSlip = null;
  sendBtn.disabled = false;
  sendBtn.classList.remove('busy');
  sendLabel.textContent = 'drop it';

  while (replayIndex < replayData.events.length) {
    const number = replayIndex + 1;
    const event = replayData.events[replayIndex];
    const est = replayEstimate(replayData, event, number);
    const promptText = event.prompt?.trim() || `prompt #${number} · ${replayData.providerLabel}`;
    billNo += 1;
    document.body.classList.add('has-chat');
    addUserMessage(promptText, billNo);
    const slip = addSlipMessage(est, billNo);
    slip.water.textContent = formatMl(est.waterMl);
    slip.sub.textContent = `water swallowed · ${est.drops} drops`;
    slip.slip.classList.add('done');
    sessionItems.push({ id: billNo, prompt: promptText, estimate: est });
    replayIndex += 1;
  }
  replayProgress.textContent = `${replayData.events.length} / ${replayData.events.length}`;
  state.session = { prompts: 0, ml: 0, drops: 0, wh: 0, co2: 0, onsite: 0, tokens: 0 };
  for (const item of sessionItems) {
    const e = item.estimate;
    state.session.prompts += 1;
    state.session.ml += e.waterMl;
    state.session.drops += e.drops;
    state.session.wh += e.wh;
    state.session.co2 += e.co2G;
    state.session.onsite += e.onsiteMl;
    state.session.tokens += e.activeTokens;
  }
  renderScore();
  finishReplay();
  scrollToBottom('smooth');
}

function injectNextReplayEvent() {
  if (!replayMode || !replayData || !replayRunning) return;
  if (replayIndex >= replayData.events.length) {
    finishReplay();
    return;
  }
  const event = replayData.events[replayIndex];
  const number = replayIndex + 1;
  replayIndex += 1;
  replayProgress.textContent = `${number} / ${replayData.events.length}`;
  const est = replayEstimate(replayData, event, number);
  const promptText = event.prompt?.trim() || `prompt #${number} · ${replayData.providerLabel}`;

  billNo += 1;
  document.body.classList.add('has-chat');
  renderPipes(pipesEl);
  window.requestAnimationFrame(() => renderPipes(pipesEl));
  window.setTimeout(() => renderPipes(pipesEl), 420);
  chatTitle.textContent = `${replayData.providerLabel} session`;
  addUserMessage(promptText, billNo);
  const slip = addSlipMessage(est, billNo);
  sessionItems.push({ id: billNo, prompt: promptText, estimate: est });
  invalidateBillShare();
  updateReplayControls();
  startPour(est, slip);
  window.requestAnimationFrame(() => scrollToBottom(prefersReducedMotion() ? 'auto' : 'smooth'));
  input.blur();
}

async function initReplay() {
  const id = getReplayId();
  if (!id) return;
  try {
    const res = await fetch(`/api/simulate/${encodeURIComponent(id)}`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = (await res.json()) as ReplayData;
    if (!data || !Array.isArray(data.events) || data.events.length === 0) return;
    replayMode = true;
    replayData = data;
    replayIndex = 0;
    document.body.classList.add('is-replay');
    handleModal.hidden = true;
    replayBar.hidden = false;
    replayProvider.innerHTML = `${providerLogoSvg(data.provider)}<span>${escapeHtml(data.providerLabel)}</span>`;
    renderReplayModelText(data.model || 'imported session');
    replayProgress.textContent = `0 / ${data.events.length}`;
    input.disabled = true;
    input.placeholder = 'Simulating imported session…';
    autoGrow();
    replayRunning = false;
    replayStartBtn.disabled = false;
    updateReplayControls();
    if (audioIsRunning()) {
      replayStartBtn.hidden = true;
      replayRunning = true;
      updateReplayControls();
      scheduleReplayNext(650);
    } else {
      replayStartBtn.hidden = false;
    }
  } catch {
    // not a valid simulation link: stay on the normal page
  }
}

replayStartBtn.addEventListener('click', async () => {
  if (!replayMode || !replayData || replayRunning || replayStarting) return;
  replayStarting = true;
  replayStartBtn.disabled = true;
  await ensureAudio();
  replayStarting = false;
  replayStartBtn.disabled = false;
  if (!replayMode || !replayData || replayRunning) return;
  replayStartBtn.hidden = true;
  replayRunning = true;
  updateReplayControls();
  scheduleReplayNext(300);
});

replaySpeedBtn.addEventListener('click', () => {
  replaySpeed = replaySpeed === 2 ? 1 : 2;
  updateReplayControls();
});

replayFinishBtn.addEventListener('click', () => {
  if (replayRunning) finalizeReplayState();
});

replayReceiptBtn.addEventListener('click', () => {
  if (!replayMode || !replayData) return;
  if (replayRunning) finalizeReplayState();
  openBill();
});

/* ---------- session import ---------- */

const importModal = $<HTMLElement>('#import-modal');
const importOpenBtn = $<HTMLButtonElement>('#import-open');
const importCloseBtn = $<HTMLButtonElement>('#import-close');
const importDoneBtn = $<HTMLButtonElement>('#import-done');
const importDrop = $<HTMLElement>('#import-drop');
const importFiles = $<HTMLInputElement>('#import-files');
const importChoose = $<HTMLButtonElement>('#import-choose');
const importPaste = $<HTMLTextAreaElement>('#import-paste');
const importPasteBtn = $<HTMLButtonElement>('#import-paste-btn');
const importCacheFull = $<HTMLInputElement>('#import-cache-full');
const importStatus = $<HTMLElement>('#import-status');
const importResults = $<HTMLElement>('#import-results');
const importTotals = $<HTMLElement>('#import-totals');
const importList = $<HTMLElement>('#import-list');
const importCopy = $<HTMLButtonElement>('#import-copy');
const importAgentPrompt = $<HTMLElement>('#import-agent-prompt');
const importCopyPrompt = $<HTMLButtonElement>('#import-copy-prompt');
const importProviders = $<HTMLElement>('#import-providers');

let importedSessions: ParsedSession[] = [];
let importErrors: string[] = [];

function setImportStatus(text: string, tone: 'idle' | 'ok' | 'err' = 'idle') {
  importStatus.textContent = text;
  importStatus.dataset.tone = tone;
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function importFactor(): number {
  return importCacheFull.checked ? 1 : CACHE_READ_FACTOR;
}

function glassText(ml: number): string {
  const glasses = ml / 250;
  const value = glasses < 0.1 ? glasses.toFixed(3) : glasses.toFixed(2);
  return `${value} × 250 mL glass`;
}

function addImportText(fileName: string, text: string) {
  try {
    importedSessions.push(parseSessionFile(fileName, text));
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'could not read';
    importErrors.push(`${fileName}: ${reason}`);
  }
}

async function readImportFiles(fileList: FileList | File[]) {
  const files = Array.from(fileList);
  if (files.length === 0) return;
  setImportStatus(`Reading ${files.length} file${files.length === 1 ? '' : 's'}…`);
  for (const file of files) {
    try {
      addImportText(file.name, await file.text());
    } catch {
      importErrors.push(`${file.name}: could not read file`);
    }
  }
  importFiles.value = '';
  renderImportResults();
}

function statCard(label: string, value: string, main = false): HTMLElement {
  const node = document.createElement('div');
  node.className = main ? 'import-stat is-main' : 'import-stat';
  const l = document.createElement('span');
  l.textContent = label;
  const v = document.createElement('strong');
  v.textContent = value;
  node.append(l, v);
  return node;
}

function tokenRow(dl: HTMLElement, label: string, value: string, total = false) {
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  dd.textContent = value;
  if (total) {
    dt.className = 'is-total';
    dd.className = 'is-total';
  }
  dl.append(dt, dd);
}

function renderImportResults() {
  const factor = importFactor();
  importTotals.replaceChildren();
  importList.replaceChildren();

  if (importedSessions.length === 0) {
    importResults.hidden = true;
    importCopy.disabled = true;
    if (importErrors.length > 0) setImportStatus(importErrors.join(' · '), 'err');
    return;
  }

  importResults.hidden = false;
  importCopy.disabled = false;

  const reports = importedSessions.map((session) => ({
    session,
    water: tokensToEstimate(session.usage, factor),
  }));
  reports.sort((a, b) => b.water.waterMl - a.water.waterMl);

  const totals = reports.reduce(
    (acc, r) => {
      acc.ml += r.water.waterMl;
      acc.wh += r.water.wh;
      acc.co2 += r.water.co2G;
      acc.tokens += r.water.activeTokens;
      return acc;
    },
    { ml: 0, wh: 0, co2: 0, tokens: 0 },
  );

  importTotals.append(
    statCard('water', `${formatMl(totals.ml)} mL`, true),
    statCard('active tokens', fmtInt(totals.tokens)),
    statCard('glasses', (totals.ml / 250).toFixed(2)),
    statCard('electricity', `${formatWh(totals.wh)} Wh`),
    statCard('CO₂', `${formatCo2(totals.co2)} g`),
    statCard('balloon blasts', String(Math.floor(totals.ml / 20))),
  );

  for (const { session, water } of reports) {
    const details = document.createElement('details');
    details.className = 'import-session';

    const summary = document.createElement('summary');
    const badge = document.createElement('span');
    badge.className = 'import-badge';
    badge.dataset.provider = session.provider;
    badge.innerHTML = `${providerLogoSvg(session.provider)}<span>${escapeHtml(session.providerLabel)}</span>`;
    const name = document.createElement('span');
    name.className = 'import-session-name';
    name.textContent = session.name;
    const ml = document.createElement('span');
    ml.className = 'import-session-ml';
    ml.textContent = `${formatMl(water.waterMl)} mL`;
    summary.append(badge, name, ml);

    const body = document.createElement('div');
    body.className = 'import-session-body';

    const meta = document.createElement('p');
    meta.className = 'import-session-meta';
    meta.innerHTML = `${modelLogoSvg(session.model)}<span>${escapeHtml(
      [
        session.model,
        session.date,
        `${session.prompts} prompt${session.prompts === 1 ? '' : 's'}`,
      ]
        .filter(Boolean)
        .join(' · '),
    )}</span>`;

    const dl = document.createElement('dl');
    dl.className = 'import-token-grid';
    tokenRow(dl, 'fresh input', fmtInt(session.usage.freshInput));
    tokenRow(
      dl,
      'cached input',
      `${fmtInt(session.usage.cacheRead)} (${factor === 1 ? '1×' : `${factor}×`})`,
    );
    if (session.usage.cacheWrite > 0) {
      tokenRow(dl, 'cache write', fmtInt(session.usage.cacheWrite));
    }
    tokenRow(dl, 'output', fmtInt(session.usage.output));
    if (session.usage.thinking > 0) {
      tokenRow(dl, 'thinking', fmtInt(session.usage.thinking));
    } else if (session.usage.reasoningIncluded) {
      tokenRow(dl, 'thinking (in output)', fmtInt(session.usage.reasoningIncluded));
    }
    tokenRow(dl, 'active tokens', fmtInt(water.activeTokens), true);
    tokenRow(dl, 'electricity', `${formatWh(water.wh)} Wh`);
    tokenRow(dl, 'CO₂', `${formatCo2(water.co2G)} g`);
    tokenRow(dl, 'glass', glassText(water.waterMl));

    body.append(meta, dl);
    details.append(summary, body);
    importList.append(details);
  }

  const parts = [`${importedSessions.length} session${importedSessions.length === 1 ? '' : 's'} read`];
  if (importErrors.length > 0) parts.push(`${importErrors.length} skipped: ${importErrors.join(' · ')}`);
  setImportStatus(parts.join(' · '), importErrors.length > 0 ? 'err' : 'ok');
}

function importSummaryText(): string {
  const factor = importFactor();
  const reports = importedSessions.map((session) => ({
    session,
    water: tokensToEstimate(session.usage, factor),
  }));
  const ml = reports.reduce((sum, r) => sum + r.water.waterMl, 0);
  const lines = [
    'GULP — imported AI sessions',
    `${reports.length} session${reports.length === 1 ? '' : 's'} · ${formatMl(ml)} mL · ${(ml / 250).toFixed(2)} × 250 mL glass`,
    '',
  ];
  for (const { session, water } of reports) {
    lines.push(
      `${session.providerLabel} · ${session.name} · ${session.model} · ${formatMl(water.waterMl)} mL · ${fmtInt(water.activeTokens)} active tokens`,
    );
  }
  lines.push('', `Estimates from the OpenAI July 2026 anchor; cached input at ${factor === 1 ? '1×' : `${factor}×`}.`);
  return lines.join('\n');
}

function openImportModal() {
  importModal.hidden = false;
  setImportStatus(
    importedSessions.length > 0
      ? `${importedSessions.length} session${importedSessions.length === 1 ? '' : 's'} loaded.`
      : '',
    importedSessions.length > 0 ? 'ok' : 'idle',
  );
  importCloseBtn.focus();
}

function closeImportModal() {
  importModal.hidden = true;
}

importOpenBtn.addEventListener('click', openImportModal);
importCloseBtn.addEventListener('click', closeImportModal);
importDoneBtn.addEventListener('click', closeImportModal);
importModal.addEventListener('click', (event) => {
  if (event.target === importModal) closeImportModal();
});
importChoose.addEventListener('click', () => importFiles.click());
importFiles.addEventListener('change', () => {
  if (importFiles.files) void readImportFiles(importFiles.files);
});
importDrop.addEventListener('dragover', (event) => {
  event.preventDefault();
  importDrop.classList.add('is-dragover');
});
importDrop.addEventListener('dragleave', () => importDrop.classList.remove('is-dragover'));
importDrop.addEventListener('drop', (event) => {
  event.preventDefault();
  importDrop.classList.remove('is-dragover');
  const files = event.dataTransfer?.files;
  if (files && files.length > 0) void readImportFiles(files);
});
importPasteBtn.addEventListener('click', () => {
  const text = importPaste.value.trim();
  if (!text) {
    setImportStatus('Paste an export first.', 'err');
    importPaste.focus();
    return;
  }
  addImportText('pasted-session', text);
  importPaste.value = '';
  renderImportResults();
});
importCacheFull.addEventListener('change', () => {
  if (importedSessions.length > 0) renderImportResults();
});
importCopyPrompt.addEventListener('click', async () => {
  try {
    const text = buildAgentPrompt();
    importAgentPrompt.textContent = text;
    await navigator.clipboard.writeText(text);
    importCopyPrompt.textContent = 'copied';
    window.setTimeout(() => (importCopyPrompt.textContent = 'copy prompt'), 1600);
  } catch {
    setImportStatus('Could not copy the prompt. Select the text and copy it.', 'err');
  }
});
importCopy.addEventListener('click', async () => {
  if (importedSessions.length === 0) return;
  try {
    await navigator.clipboard.writeText(importSummaryText());
    setImportStatus('Summary copied to clipboard.', 'ok');
  } catch {
    setImportStatus('Could not copy to the clipboard.', 'err');
  }
});

resetBtn.addEventListener('click', resetSession);

renderModelMenu();
renderEffortMenu();
updateControlLabels();
renderScore();
syncSoundButton();
autoGrow();
importAgentPrompt.textContent = buildAgentPrompt();
importProviders.innerHTML = (
  [
    ['claude-code', 'Claude Code'],
    ['codex', 'Codex'],
    ['opencode', 'OpenCode'],
  ] as const
)
  .map(
    ([provider, label]) =>
      `<span class="import-provider-pill" data-provider="${provider}">${providerLogoSvg(provider)}<span>${label}</span></span>`,
  )
  .join('');
renderPipes(pipesEl);
renderHeaderWall();
void refreshHeaderTop();
void refreshHeaderStats();
if (!getReplayId() && !lastHandle && !storageSkipped()) {
  window.setTimeout(() => {
    if (handleModal.hidden) openHandleModal();
  }, 350);
}
void initReplay();
if (document.fonts) void document.fonts.ready.then(() => renderPipes(pipesEl));
