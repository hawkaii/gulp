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

type Entry = {
  rank: number;
  handle: string;
  anonymous?: boolean;
  ml: number;
  prompts: number;
  updatedAt: string;
};

type Board = {
  entries: Entry[];
  you: Entry | null;
  total: number;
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

const HANDLE_RE = /^[A-Za-z0-9_]{2,15}$/;

function formatMl(ml: number): string {
  if (ml === 0) return '0.00';
  if (ml < 0.1) return ml.toFixed(3);
  return ml.toFixed(2);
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

function podiumCard(entry: Entry): HTMLElement {
  const card = document.createElement('article');
  card.className = `podium-card podium-${entry.rank}`;

  const badge = document.createElement('div');
  badge.className = 'podium-rank';
  badge.textContent = `#${entry.rank}`;

  const handle = whoLabel(entry, 'podium-handle');
  const ml = document.createElement('div');
  ml.className = 'podium-ml';
  ml.textContent = `${formatMl(entry.ml)} mL`;
  const sub = document.createElement('div');
  sub.className = 'podium-sub';
  sub.textContent = `${entry.prompts} prompt${entry.prompts === 1 ? '' : 's'} · shout-out`;

  card.append(badge, handle, ml, sub);
  return card;
}

function rowItem(entry: Entry, compact = false): HTMLLIElement {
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
    tag.textContent = 'shout-out';
    who.append(tag);
  }

  const score = document.createElement('span');
  score.className = 'board-score';
  score.textContent = `${formatMl(entry.ml)} mL`;

  const prompts = document.createElement('span');
  prompts.className = 'board-prompts';
  prompts.textContent = `${entry.prompts} prompt${entry.prompts === 1 ? '' : 's'}`;

  li.append(rank, who, score, prompts);
  return li;
}

function renderBoard(board: Board) {
  podiumEl.replaceChildren();
  listEl.replaceChildren();
  restListEl.replaceChildren();

  const entries = board.entries;
  emptyEl.hidden = entries.length > 0;
  errorEl.hidden = true;

  const top3 = entries.filter((e) => e.rank <= 3);
  podiumEl.hidden = top3.length === 0;
  for (const entry of top3) podiumEl.append(podiumCard(entry));

  const next = entries.filter((e) => e.rank >= 4 && e.rank <= 10);
  listEl.hidden = next.length === 0;
  for (const entry of next) listEl.append(rowItem(entry));

  const rest = entries.filter((e) => e.rank > 10);
  restEl.hidden = rest.length === 0;
  restCountEl.textContent = rest.length ? `· ranks 11–${entries[entries.length - 1].rank}` : '';
  for (const entry of rest) restListEl.append(rowItem(entry, true));
}

function showYou(you: Entry | null, handle: string) {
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
    youResultEl.textContent = `@${handle} is not on the wall yet. Go drink something.`;
    youResultEl.dataset.tone = 'idle';
    return;
  }
  youResultEl.textContent = `@${you.handle} is #${you.rank} with ${formatMl(you.ml)} mL over ${you.prompts} prompt${you.prompts === 1 ? '' : 's'}.`;
  youResultEl.dataset.tone = you.rank <= 10 ? 'ok' : 'idle';
}

async function load(handle?: string): Promise<Board | null> {
  const params = new URLSearchParams();
  if (handle && HANDLE_RE.test(handle)) params.set('handle', handle);
  const query = params.toString();
  const res = await fetch(`/api/leaderboard${query ? `?${query}` : ''}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`http ${res.status}`);
  return (await res.json()) as Board;
}

async function refresh(handle?: string) {
  try {
    const board = await load(handle);
    if (!board) return;
    renderBoard(board);
    if (handle) {
      showYou(board.you, handle);
      findInput.value = board.you?.handle ?? handle;
    }
  } catch {
    errorEl.textContent = 'The leaderboard is asleep right now. Try again in a moment.';
    errorEl.hidden = false;
  }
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
  try {
    const board = await load(handle);
    if (!board) return;
    showYou(board.you, handle);
    const url = new URL(window.location.href);
    url.searchParams.set('handle', handle);
    window.history.replaceState(null, '', url);
  } catch {
    youResultEl.textContent = 'Could not reach the wall. Try again.';
    youResultEl.dataset.tone = 'err';
  }
});

const initialHandle = new URLSearchParams(window.location.search).get('handle')?.replace(/^@+/, '');
if (initialHandle && HANDLE_RE.test(initialHandle)) findInput.value = initialHandle;
void refresh(initialHandle ?? undefined);
