import '@fontsource/archivo-black/400.css';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import '@fontsource/fraunces/500.css';
import '@fontsource/fraunces/500-italic.css';
import '@fontsource/fraunces/600-italic.css';
import '@fontsource/fraunces/700-italic.css';
import '@fontsource/caveat/600.css';
import './leaderboard.css';
import { anonLogoSvg } from './logos';

type View = 'today' | 'all' | 'streaks';

type Entry = {
  rank: number;
  handle: string;
  anonymous?: boolean;
  ml: number;
  prompts: number;
  updatedAt: string;
  streak?: number;
  longest?: number;
  lastActiveDay?: string;
};

type SeriesPoint = {
  day: string;
  median: number | null;
  count: number;
  top: { handle: string; anonymous: boolean; ml: number } | null;
};

type Board = {
  period?: string;
  day?: string;
  entries: Entry[];
  you: Entry | null;
  total: number;
  top?: Entry | null;
  median?: number | null;
  series?: SeriesPoint[];
  streak?: { current: number; longest: number; lastActiveDay: string } | null;
};

const podiumEl = document.querySelector<HTMLElement>('#podium')!;
const listEl = document.querySelector<HTMLOListElement>('#board-list')!;
const restEl = document.querySelector<HTMLDetailsElement>('#board-rest')!;
const restListEl = document.querySelector<HTMLOListElement>('#board-rest-list')!;
const restCountEl = document.querySelector<HTMLElement>('#board-rest-count')!;
const errorEl = document.querySelector<HTMLElement>('#board-error')!;
const emptyEl = document.querySelector<HTMLElement>('#board-empty')!;
const findForm = document.querySelector<HTMLFormElement>('#board-find')!;
const findInput = document.querySelector<HTMLInputElement>('#board-handle')!;
const youResultEl = document.querySelector<HTMLElement>('#board-you-result')!;
const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.board-tab'));
const chartCard = document.querySelector<HTMLElement>('#daily-chart-card')!;
const chartEl = document.querySelector<HTMLElement>('#daily-chart')!;
const chartStatEl = document.querySelector<HTMLElement>('#daily-chart-stat')!;

const HANDLE_RE = /^[A-Za-z0-9_]{2,15}$/;

function formatMl(ml: number): string {
  if (ml === 0) return '0.00';
  if (ml < 0.1) return ml.toFixed(3);
  return ml.toFixed(2);
}

function formatDay(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return day;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function whoLabel(entry: Entry, cls: string): HTMLElement {
  if (entry.anonymous) {
    const span = document.createElement('span');
    span.className = `${cls} is-anon`;
    span.innerHTML = `${anonLogoSvg()}<span>Anonymous</span>`;
    return span;
  }
  return xLink(entry.handle, cls);
}

function xLink(handle: string, cls: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.className = cls;
  a.href = `https://x.com/${encodeURIComponent(handle)}`;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = `@${handle}`;
  return a;
}

function streakDays(days: number): string {
  return `${days} day${days === 1 ? '' : 's'}`;
}

function podiumCard(entry: Entry, view: View): HTMLElement {
  const card = document.createElement('article');
  card.className = `podium-card podium-${entry.rank}`;

  const badge = document.createElement('div');
  badge.className = 'podium-rank';
  badge.textContent = `#${entry.rank}`;

  const handle = whoLabel(entry, 'podium-handle');
  const ml = document.createElement('div');
  ml.className = 'podium-ml';
  const sub = document.createElement('div');
  sub.className = 'podium-sub';

  if (view === 'streaks') {
    const current = entry.streak ?? 0;
    const longest = entry.longest ?? current;
    ml.textContent = `${streakDays(current)} strong`;
    sub.textContent = `best ${streakDays(longest)}${entry.lastActiveDay ? ` · ${formatDay(entry.lastActiveDay)}` : ''}`;
  } else {
    ml.textContent = `${formatMl(entry.ml)} mL`;
    if (view === 'today') {
      sub.textContent = `${entry.prompts} prompt${entry.prompts === 1 ? '' : 's'} · ${streakDays(entry.streak ?? 0)} streak`;
    } else {
      sub.textContent = `${entry.prompts} prompt${entry.prompts === 1 ? '' : 's'} · shout-out`;
    }
  }

  card.append(badge, handle, ml, sub);
  return card;
}

function rowItem(entry: Entry, compact = false, view: View = 'all'): HTMLLIElement {
  const li = document.createElement('li');
  li.className = compact ? 'board-row is-compact' : 'board-row';

  const rank = document.createElement('span');
  rank.className = 'board-rank';
  rank.textContent = `#${entry.rank}`;

  const who = document.createElement('span');
  who.className = 'board-who';
  who.append(whoLabel(entry, 'board-handle'));
  if (!compact && entry.rank <= 10) {
    const tag = document.createElement('span');
    tag.className = 'board-shout';
    tag.textContent = view === 'streaks' ? 'on a streak' : 'shout-out';
    who.append(tag);
  }

  const score = document.createElement('span');
  score.className = 'board-score';
  score.textContent = view === 'streaks' ? `${entry.streak ?? 0}d` : `${formatMl(entry.ml)} mL`;

  const prompts = document.createElement('span');
  prompts.className = 'board-prompts';
  if (view === 'streaks') {
    prompts.textContent = `best ${entry.longest ?? entry.streak ?? 0}d`;
  } else {
    prompts.textContent = `${entry.prompts} prompt${entry.prompts === 1 ? '' : 's'}`;
  }

  li.append(rank, who, score, prompts);
  return li;
}

function renderDailyChart(board: Board) {
  const series = board.series ?? [];
  const median = board.median ?? null;
  const total = board.total ?? 0;
  chartStatEl.textContent =
    median === null
      ? 'No scores today'
      : `${formatMl(median)} mL median · ${total} player${total === 1 ? '' : 's'}`;

  const hasData = series.some((point) => point.median !== null);
  if (!hasData) {
    chartEl.innerHTML =
      '<p class="daily-chart-empty">No daily scores yet. Finish a session to put the first mark on the graph.</p>';
    return;
  }

  const today = board.day ?? series[series.length - 1]?.day ?? '';
  const you = board.you;
  const todayPoint = series.find((point) => point.day === today) ?? series[series.length - 1];
  const values: number[] = [];
  for (const point of series) {
    if (point.median !== null) values.push(point.median);
  }
  if (todayPoint?.top) values.push(todayPoint.top.ml);
  if (you && board.period === 'day') values.push(you.ml);
  const max = Math.max(1, ...values);

  const width = 720;
  const height = 236;
  const margin = { left: 48, right: 18, top: 22, bottom: 34 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const n = series.length;
  const step = n > 1 ? innerW / (n - 1) : innerW;
  const x = (index: number) => margin.left + (n > 1 ? (index / (n - 1)) * innerW : innerW / 2);
  const y = (value: number) => margin.top + innerH - (Math.max(0, value) / max) * innerH;
  const todayIndex = Math.max(0, series.findIndex((point) => point.day === today));
  const bandX = x(todayIndex) - Math.min(step * 0.55, 24);

  const fmt = (value: number) => escapeAttr(formatMl(value));
  const parts: string[] = [];
  parts.push(
    `<rect class="chart-today-band" x="${bandX.toFixed(1)}" y="${margin.top}" width="${Math.max(18, Math.min(step, 48)).toFixed(1)}" height="${innerH}" rx="6" />`,
  );
  for (const ratio of [0, 0.5, 1]) {
    const gy = margin.top + innerH * (1 - ratio);
    parts.push(
      `<line class="chart-grid" x1="${margin.left}" x2="${width - margin.right}" y1="${gy.toFixed(1)}" y2="${gy.toFixed(1)}" />`,
      `<text class="chart-axis-label" x="${margin.left - 7}" y="${(gy + 3).toFixed(1)}" text-anchor="end">${fmt(max * ratio)}</text>`,
    );
  }

  let segment = '';
  series.forEach((point, index) => {
    if (point.median === null) {
      if (segment) parts.push(`<path class="chart-median-line" d="${segment}" />`);
      segment = '';
      return;
    }
    const px = x(index);
    const py = y(point.median);
    segment += `${segment ? ' L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`;
    parts.push(
      `<circle class="chart-point-median" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${index === todayIndex ? 5 : 3.4}"><title>${escapeAttr(formatDay(point.day))}: ${escapeAttr(formatMl(point.median))} mL median</title></circle>`,
    );
  });
  if (segment) parts.push(`<path class="chart-median-line" d="${segment}" />`);

  if (todayPoint?.top) {
    const tx = x(todayIndex);
    const ty = y(todayPoint.top.ml);
    parts.push(
      `<path class="chart-top-marker" d="M${tx.toFixed(1)} ${(ty - 6).toFixed(1)} L${(tx + 6).toFixed(1)} ${ty.toFixed(1)} L${tx.toFixed(1)} ${(ty + 6).toFixed(1)} L${(tx - 6).toFixed(1)} ${ty.toFixed(1)} Z"><title>#1 today: ${escapeAttr(formatMl(todayPoint.top.ml))} mL</title></path>`,
      `<text class="chart-marker-label top" x="${tx.toFixed(1)}" y="${Math.max(11, ty - 11).toFixed(1)}" text-anchor="middle">#1</text>`,
    );
  }
  if (you && board.period === 'day') {
    const ux = x(todayIndex);
    const uy = y(you.ml);
    parts.push(
      `<circle class="chart-you-marker" cx="${ux.toFixed(1)}" cy="${uy.toFixed(1)}" r="4.8"><title>you: ${escapeAttr(formatMl(you.ml))} mL</title></circle>`,
      `<text class="chart-marker-label you" x="${ux.toFixed(1)}" y="${Math.min(height - margin.bottom + 13, uy + 16).toFixed(1)}" text-anchor="middle">you</text>`,
    );
  }

  const labelIndexes = Array.from(new Set([0, Math.floor((n - 1) / 2), n - 1]));
  for (const index of labelIndexes) {
    const point = series[index];
    if (!point) continue;
    parts.push(
      `<text class="chart-axis-label x" x="${x(index).toFixed(1)}" y="${height - 10}" text-anchor="${index === 0 ? 'start' : index === n - 1 ? 'end' : 'middle'}">${escapeAttr(index === n - 1 ? 'today' : formatDay(point.day))}</text>`,
    );
  }

  chartEl.innerHTML = `<svg class="daily-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Median daily water per player over the last 14 days, with today's number one and your score">${parts.join('')}</svg>`;
}

function escapeAttr(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderBoard(board: Board, view: View) {
  podiumEl.replaceChildren();
  listEl.replaceChildren();
  restListEl.replaceChildren();
  errorEl.hidden = true;
  chartCard.hidden = view !== 'today';
  if (view === 'today') renderDailyChart(board);

  const entries = board.entries;
  emptyEl.hidden = entries.length > 0;
  if (entries.length === 0) {
    emptyEl.innerHTML =
      view === 'streaks'
        ? 'Nobody has a streak yet. <a href="/">Start one →</a>'
        : view === 'today'
          ? 'Nobody has drunk today yet. <a href="/">Be the first →</a>'
          : 'Nobody has drunk yet. <a href="/">Be the first →</a>';
  }

  const top3 = entries.filter((e) => e.rank <= 3);
  podiumEl.hidden = top3.length === 0;
  for (const entry of top3) podiumEl.append(podiumCard(entry, view));

  const next = entries.filter((e) => e.rank >= 4 && e.rank <= 10);
  listEl.hidden = next.length === 0;
  for (const entry of next) listEl.append(rowItem(entry, false, view));

  const rest = entries.filter((e) => e.rank > 10);
  restEl.hidden = rest.length === 0;
  restEl.open = false;
  restCountEl.textContent = rest.length ? ` · ranks 11–${entries[entries.length - 1].rank}` : '';
  for (const entry of rest) restListEl.append(rowItem(entry, true, view));
}

function showYou(you: Entry | null, handle: string, view: View) {
  youResultEl.replaceChildren();
  if (!handle) {
    youResultEl.textContent = '';
    return;
  }
  if (!HANDLE_RE.test(handle)) {
    youResultEl.textContent = 'Use 2–15 letters, numbers or _ for your X username.';
    youResultEl.dataset.tone = 'err';
    return;
  }
  if (!you) {
    youResultEl.textContent =
      view === 'today'
        ? `@${handle} has not posted today. Go drink something.`
        : view === 'streaks'
          ? `@${handle} has no streak yet. Go drink something.`
          : `@${handle} is not on the wall yet. Go drink something.`;
    youResultEl.dataset.tone = 'idle';
    return;
  }
  if (view === 'streaks') {
    youResultEl.textContent = `@${you.handle} is #${you.rank} with a ${streakDays(you.streak ?? 0)} streak (best ${streakDays(you.longest ?? 0)}).`;
  } else if (view === 'today') {
    youResultEl.textContent = `@${you.handle} is #${you.rank} today with ${formatMl(you.ml)} mL over ${you.prompts} prompt${you.prompts === 1 ? '' : 's'} · ${streakDays(you.streak ?? 0)} streak.`;
  } else {
    youResultEl.textContent = `@${you.handle} is #${you.rank} with ${formatMl(you.ml)} mL over ${you.prompts} prompt${you.prompts === 1 ? '' : 's'}.`;
  }
  youResultEl.dataset.tone = you.rank <= 10 ? 'ok' : 'idle';
}

async function load(view: View, handle?: string, date = ''): Promise<Board | null> {
  const params = new URLSearchParams();
  if (view === 'today') {
    params.set('period', 'day');
    if (date) params.set('date', date);
  } else if (view === 'streaks') {
    params.set('period', 'streaks');
  }
  if (handle && HANDLE_RE.test(handle)) params.set('handle', handle);
  const query = params.toString();
  const res = await fetch(`/api/leaderboard${query ? `?${query}` : ''}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`http ${res.status}`);
  return (await res.json()) as Board;
}

let activeView: View = 'today';
let activeDate = '';
let activeHandle = '';

function renderTabs() {
  for (const button of tabButtons) {
    const pressed = button.dataset.view === activeView;
    button.setAttribute('aria-pressed', String(pressed));
  }
}

async function refresh(handle?: string) {
  activeHandle = handle ?? activeHandle;
  try {
    const board = await load(activeView, activeHandle || undefined, activeDate);
    if (!board) return;
    renderTabs();
    renderBoard(board, activeView);
    if (activeHandle) {
      showYou(board.you, activeHandle, activeView);
      findInput.value = board.you?.handle ?? activeHandle;
    } else {
      youResultEl.textContent = '';
    }
  } catch {
    errorEl.textContent = 'The leaderboard is asleep right now. Try again in a moment.';
    errorEl.hidden = false;
  }
}

for (const button of tabButtons) {
  button.addEventListener('click', () => {
    const next = button.dataset.view;
    if (next !== 'today' && next !== 'all' && next !== 'streaks') return;
    if (activeView === next) return;
    activeView = next;
    activeDate = '';
    const url = new URL(window.location.href);
    url.searchParams.set('view', activeView);
    url.searchParams.delete('date');
    window.history.replaceState(null, '', url);
    youResultEl.textContent = '';
    void refresh();
  });
}

findForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const handle = findInput.value.trim().replace(/^@+/, '');
  youResultEl.dataset.tone = 'idle';
  if (!HANDLE_RE.test(handle)) {
    youResultEl.textContent = 'Use 2–15 letters, numbers or _ for your X username.';
    youResultEl.dataset.tone = 'err';
    findInput.focus();
    return;
  }
  youResultEl.textContent = 'Looking…';
  activeHandle = handle;
  try {
    const board = await load(activeView, handle, activeDate);
    if (!board) return;
    showYou(board.you, handle, activeView);
    const url = new URL(window.location.href);
    url.searchParams.set('handle', handle);
    window.history.replaceState(null, '', url);
  } catch {
    youResultEl.textContent = 'Could not reach the wall. Try again.';
    youResultEl.dataset.tone = 'err';
  }
});

const query = new URLSearchParams(window.location.search);
const requestedView = query.get('view');
if (requestedView === 'all' || requestedView === 'streaks' || requestedView === 'today') {
  activeView = requestedView;
} else if (query.get('period') === 'streaks') {
  activeView = 'streaks';
} else if (query.get('period') === 'day') {
  activeView = 'today';
}
activeDate = /^\d{4}-\d{2}-\d{2}$/.test(query.get('date') ?? '') ? (query.get('date') ?? '') : '';
activeHandle = query.get('handle')?.replace(/^@+/, '') ?? '';
if (activeHandle && HANDLE_RE.test(activeHandle)) findInput.value = activeHandle;
void refresh(activeHandle || undefined);
