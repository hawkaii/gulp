import {
  CACHE_READ_FACTOR,
  tokensToEstimate,
  type TokenTotals,
} from '../src/water';
import {
  MAX_PROMPT_CHARS,
  condenseEvents,
  newEvent,
  sumEvents,
  type SessionEvent,
} from '../src/session-parse';

type D1Result<T> = { results?: T[] };

interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  all<T>(): Promise<D1Result<T>>;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}

interface D1Database {
  prepare(query: string): D1Statement;
}

interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

const HANDLE_RE = /^[A-Za-z0-9_]{2,15}$/;
const ANON_ID_RE = /^[a-z0-9]{8,24}$/;
const MAX_ML = 200_000;
const MAX_PROMPTS = 500;
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const LIST_LIMIT = 50;
const SIM_PROVIDERS = new Set(['claude-code', 'codex', 'opencode', 'gulp']);
const MAX_TOKENS = 2_000_000_000;
const MAX_SIM_PROMPTS = 10_000;
const MAX_EVENTS = 400;
const TOKEN_FIELDS: Array<keyof TokenTotals> = [
  'freshInput',
  'cacheRead',
  'cacheWrite',
  'output',
  'thinking',
];

type SimulationRow = {
  id: string;
  provider: string;
  model: string | null;
  prompts: number;
  fresh_input: number;
  cache_read: number;
  cache_write: number;
  output: number;
  thinking: number;
  cache_factor: number;
  active_tokens: number;
  water_ml: number;
  wh: number;
  co2_g: number;
  events_json: string;
  created_at: string;
};

type ScoreRow = {
  handle: string;
  display: string;
  ml: number;
  prompts: number;
  updated_at: string;
};

type Entry = {
  rank: number;
  handle: string;
  anonymous: boolean;
  ml: number;
  prompts: number;
  updatedAt: string;
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function cleanHandle(raw: unknown): { key: string; display: string } | null {
  if (typeof raw !== 'string') return null;
  const display = raw.trim().replace(/^@+/, '');
  if (!HANDLE_RE.test(display)) return null;
  return { key: display.toLowerCase(), display };
}

async function ipHash(request: Request): Promise<string> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const data = new TextEncoder().encode(`gulp:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest).slice(0, 8);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function providerLabel(provider: string): string {
  if (provider === 'claude-code') return 'Claude Code';
  if (provider === 'codex') return 'Codex';
  if (provider === 'opencode') return 'OpenCode';
  if (provider === 'gulp') return 'Gulp';
  return provider;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMl(ml: number): string {
  if (ml <= 0) return '0.00';
  if (ml < 0.1) return ml.toFixed(3);
  return ml.toFixed(2);
}

function formatGlasses(ml: number): string {
  const glasses = ml / 250;
  if (glasses < 0.1) return glasses.toFixed(3);
  return glasses.toFixed(2);
}

function tokenInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 0 || value > MAX_TOKENS) return null;
  return Math.round(value);
}

function parseTokenFields(raw: unknown): TokenTotals | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const out: Partial<TokenTotals> = {};
  for (const field of TOKEN_FIELDS) {
    const value = tokenInt(obj[field]);
    if (value === null) return null;
    out[field] = value;
  }
  return out as TokenTotals;
}

function parseEventList(raw: unknown): SessionEvent[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 2000) return null;
  const out: SessionEvent[] = [];
  for (const item of raw) {
    const totals = parseTokenFields(item);
    if (!totals) return null;
    const event: SessionEvent = { ...totals };
    if (item && typeof item === 'object') {
      const rawPrompt = (item as Record<string, unknown>).prompt;
      if (typeof rawPrompt === 'string') {
        const prompt = rawPrompt.replace(/\r/g, '').trim().slice(0, MAX_PROMPT_CHARS);
        if (prompt) event.prompt = prompt;
      }
    }
    out.push(event);
  }
  return out;
}

function fallbackEvents(totals: TokenTotals, prompts: number): SessionEvent[] {
  const count = Math.min(MAX_EVENTS, Math.max(1, Math.round(prompts) || 1));
  const events: SessionEvent[] = Array.from({ length: count }, newEvent);
  for (const field of TOKEN_FIELDS) {
    const total = Math.max(0, totals[field]);
    const base = Math.floor(total / count);
    const rest = total - base * count;
    for (let i = 0; i < count; i += 1) {
      events[i][field] = base + (i < rest ? 1 : 0);
    }
  }
  return events.filter((e) => e.freshInput + e.cacheRead + e.cacheWrite + e.output + e.thinking > 0);
}

function makeSimId(): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function eventsWithMl(events: SessionEvent[], cacheFactor: number) {
  return events.map((event) => ({
    ...event,
    ml: tokensToEstimate(event, cacheFactor).waterMl,
  }));
}

function simulationPayload(row: SimulationRow) {
  let events: SessionEvent[] = [];
  try {
    const parsed = JSON.parse(row.events_json ?? '[]') as SessionEvent[];
    if (Array.isArray(parsed)) events = parsed;
  } catch {
    events = [];
  }
  const cacheFactor = row.cache_factor;
  return {
    id: row.id,
    provider: row.provider,
    providerLabel: providerLabel(row.provider),
    model: row.model ?? '',
    prompts: row.prompts,
    cacheFactor,
    totals: {
      freshInput: row.fresh_input,
      cacheRead: row.cache_read,
      cacheWrite: row.cache_write,
      output: row.output,
      thinking: row.thinking,
      activeTokens: row.active_tokens,
      waterMl: row.water_ml,
      wh: row.wh,
      co2G: row.co2_g,
      blasts: Math.floor(row.water_ml / 20),
    },
    events: eventsWithMl(events, cacheFactor),
    createdAt: row.created_at,
  };
}

async function handleSimulatePost(request: Request, env: Env, url: URL): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    const raw = (await request.json()) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return json({ error: 'bad json' }, 400);
    body = raw as Record<string, unknown>;
  } catch {
    return json({ error: 'bad json' }, 400);
  }

  const provider = typeof body.provider === 'string' ? body.provider : '';
  if (!SIM_PROVIDERS.has(provider)) {
    return json({ error: 'provider must be claude-code, codex or opencode' }, 400);
  }

  const totals = parseTokenFields(body);
  if (!totals) return json({ error: 'token totals must be non-negative numbers' }, 400);
  const rawTotal = TOKEN_FIELDS.reduce((sum, field) => sum + totals[field], 0);
  if (rawTotal <= 0) return json({ error: 'no token usage' }, 400);

  let prompts = 0;
  if (body.prompts !== undefined) {
    if (
      typeof body.prompts !== 'number' ||
      !Number.isFinite(body.prompts) ||
      body.prompts < 0 ||
      body.prompts > MAX_SIM_PROMPTS
    ) {
      return json({ error: 'prompt count is out of range' }, 400);
    }
    prompts = Math.round(body.prompts);
  }

  let cacheFactor = CACHE_READ_FACTOR;
  if (body.cacheFactor !== undefined) {
    if (
      typeof body.cacheFactor !== 'number' ||
      !Number.isFinite(body.cacheFactor) ||
      body.cacheFactor < 0 ||
      body.cacheFactor > 1
    ) {
      return json({ error: 'cacheFactor must be between 0 and 1' }, 400);
    }
    cacheFactor = body.cacheFactor;
  }

  const rawEvents = parseEventList(body.events);
  if (rawEvents === null) return json({ error: 'bad events list' }, 400);

  let events: SessionEvent[];
  if (rawEvents.length > 0) {
    const sums = sumEvents(rawEvents);
    if (TOKEN_FIELDS.some((field) => sums[field] !== totals[field])) {
      return json({ error: 'events do not match totals' }, 400);
    }
    events = condenseEvents(rawEvents, MAX_EVENTS);
  } else {
    if (prompts === 0) prompts = 1;
    events = fallbackEvents(totals, prompts);
  }
  if (events.length === 0) return json({ error: 'no token usage' }, 400);
  if (prompts === 0) prompts = events.length;

  const model = typeof body.model === 'string' ? body.model.trim().slice(0, 120) : '';
  const water = tokensToEstimate(totals, cacheFactor);
  if (water.activeTokens <= 0) return json({ error: 'no active tokens' }, 400);

  const now = Date.now();
  const ip = await ipHash(request);
  const recent = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM writes WHERE ip_hash = ?1 AND ts > ?2',
  )
    .bind(ip, now - RATE_WINDOW_MS)
    .first<{ n: number }>();
  if (Number(recent?.n ?? 0) >= RATE_LIMIT) {
    return json({ error: 'Too many uploads. Try again later.' }, 429);
  }
  await env.DB.prepare('INSERT INTO writes (ip_hash, ts) VALUES (?1, ?2)')
    .bind(ip, now)
    .run();
  if (Math.random() < 0.05) {
    await env.DB.prepare('DELETE FROM writes WHERE ts < ?1').bind(now - RATE_WINDOW_MS).run();
  }

  let id = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = makeSimId();
    const existing = await env.DB.prepare('SELECT id FROM simulations WHERE id = ?1')
      .bind(candidate)
      .first<{ id: string }>();
    if (!existing) {
      id = candidate;
      break;
    }
  }
  if (!id) return json({ error: 'Could not make a link. Try again.' }, 500);

  const stamp = new Date(now).toISOString();
  await env.DB.prepare(
    `INSERT INTO simulations (
      id, provider, model, prompts, fresh_input, cache_read, cache_write, output, thinking,
      cache_factor, active_tokens, water_ml, wh, co2_g, events_json, created_at
    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)`,
  )
    .bind(
      id,
      provider,
      model || null,
      prompts,
      totals.freshInput,
      totals.cacheRead,
      totals.cacheWrite,
      totals.output,
      totals.thinking,
      cacheFactor,
      water.activeTokens,
      water.waterMl,
      water.wh,
      water.co2G,
      JSON.stringify(events),
      stamp,
    )
    .run();

  return json({
    id,
    url: `${url.origin}/s/${id}`,
    provider,
    providerLabel: providerLabel(provider),
    model,
    prompts,
    cacheFactor,
    totals: {
      ...totals,
      activeTokens: water.activeTokens,
      waterMl: water.waterMl,
      wh: water.wh,
      co2G: water.co2G,
      blasts: Math.floor(water.waterMl / 20),
    },
    events: eventsWithMl(events, cacheFactor),
    createdAt: stamp,
  });
}

async function handleSimulateGet(env: Env, id: string): Promise<Response> {
  const row = await env.DB.prepare(
    `SELECT id, provider, model, prompts, fresh_input, cache_read, cache_write, output, thinking,
            cache_factor, active_tokens, water_ml, wh, co2_g, events_json, created_at
     FROM simulations WHERE id = ?1`,
  )
    .bind(id)
    .first<SimulationRow>();
  if (!row) return json({ error: 'not found' }, 404);
  return json(simulationPayload(row));
}

async function rankOf(env: Env, row: ScoreRow): Promise<number> {
  const better = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM scores WHERE ml > ?1 OR (ml = ?1 AND updated_at < ?2)',
  )
    .bind(row.ml, row.updated_at)
    .first<{ n: number }>();
  return Number(better?.n ?? 0) + 1;
}

async function handleSimPage(request: Request, env: Env, url: URL): Promise<Response> {
  const assetUrl = new URL('/', url);
  const assetRes = await env.ASSETS.fetch(new Request(assetUrl.toString(), { headers: request.headers }));
  const match = url.pathname.match(/^\/s\/([a-z0-9]{6,16})\/?$/);
  if (!match || !assetRes.ok) return assetRes;
  const row = await env.DB.prepare(
    `SELECT id, provider, model, prompts, fresh_input, cache_read, cache_write, output, thinking,
            cache_factor, active_tokens, water_ml, wh, co2_g, events_json, created_at
     FROM simulations WHERE id = ?1`,
  )
    .bind(match[1])
    .first<SimulationRow>();
  if (!row) return assetRes;

  const html = await assetRes.text();
  const ml = formatMl(row.water_ml);
  const glasses = formatGlasses(row.water_ml);
  const label = providerLabel(row.provider);
  const title = `GULP — ${ml} mL · ${glasses} glasses`;
  const description = `${label} session: Ram Altman and Dario Amodei drank ${ml} mL of water — ${glasses} × 250 mL glasses.`;
  const escTitle = escapeHtml(title);
  const escDesc = escapeHtml(description);
  const escUrl = escapeHtml(url.toString());
  const meta = [
    `<meta name="description" content="${escDesc}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${escTitle}" />`,
    `<meta property="og:description" content="${escDesc}" />`,
    `<meta property="og:url" content="${escUrl}" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${escTitle}" />`,
    `<meta name="twitter:description" content="${escDesc}" />`,
  ].join('\n    ');
  let out = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escTitle}</title>`);
  out = out.replace(/<meta\s+name="description"[\s\S]*?\/?>(?:\s*)/, '');
  if (out.includes('</head>')) out = out.replace('</head>', `    ${meta}\n  </head>`);
  else out = meta + out;

  const headers = new Headers(assetRes.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  headers.delete('etag');
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'public, max-age=300');
  return new Response(out, { status: 200, headers });
}

async function handleGet(request: Request, env: Env, url: URL): Promise<Response> {
  const { results } = await env.DB.prepare(
    'SELECT handle, display, ml, prompts, updated_at FROM scores ORDER BY ml DESC, updated_at ASC LIMIT ?1',
  )
    .bind(LIST_LIMIT)
    .all<ScoreRow>();

  const entries: Entry[] = (results ?? []).map((row, index) => ({
    rank: index + 1,
    handle: row.display,
    anonymous: row.handle.startsWith('anon_'),
    ml: row.ml,
    prompts: row.prompts,
    updatedAt: row.updated_at,
  }));

  let you: Entry | null = null;
  const wanted = url.searchParams.get('handle');
  if (wanted) {
    const cleaned = cleanHandle(wanted);
    if (cleaned) {
      const row = await env.DB.prepare(
        'SELECT handle, display, ml, prompts, updated_at FROM scores WHERE handle = ?1',
      )
        .bind(cleaned.key)
        .first<ScoreRow>();
      if (row) {
        const rank = await rankOf(env, row);
        you = {
          rank,
          handle: row.display,
          anonymous: row.handle.startsWith('anon_'),
          ml: row.ml,
          prompts: row.prompts,
          updatedAt: row.updated_at,
        };
      }
    }
  }

  const totalRow = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores').first<{ n: number }>();
  return json({ entries, you, total: Number(totalRow?.n ?? 0) });
}

async function handlePost(request: Request, env: Env): Promise<Response> {
  let body: { handle?: unknown; anonymous?: unknown; anonId?: unknown; ml?: unknown; prompts?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: 'bad json' }, 400);
  }

  let key = '';
  let display = '';
  let anonymous = false;
  if (body.anonymous === true) {
    const anonId = typeof body.anonId === 'string' ? body.anonId.trim() : '';
    if (!ANON_ID_RE.test(anonId)) {
      return json({ error: 'Invalid anonymous id.' }, 400);
    }
    key = `anon_${anonId}`;
    display = 'Anonymous';
    anonymous = true;
  } else {
    const cleaned = cleanHandle(body.handle);
    if (!cleaned) {
      return json({ error: 'Use 2-15 letters, numbers or _ for your X username.' }, 400);
    }
    key = cleaned.key;
    display = cleaned.display;
  }

  const ml = typeof body.ml === 'number' ? Math.round(body.ml * 100) / 100 : NaN;
  const prompts = typeof body.prompts === 'number' ? Math.round(body.prompts) : NaN;
  if (!Number.isFinite(ml) || ml < 0.1 || ml > MAX_ML) {
    return json({ error: 'Score is out of range.' }, 400);
  }
  if (!Number.isFinite(prompts) || prompts < 1 || prompts > MAX_PROMPTS) {
    return json({ error: 'Prompt count is out of range.' }, 400);
  }

  const now = Date.now();
  const ip = await ipHash(request);
  const recent = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM writes WHERE ip_hash = ?1 AND ts > ?2',
  )
    .bind(ip, now - RATE_WINDOW_MS)
    .first<{ n: number }>();
  if (Number(recent?.n ?? 0) >= RATE_LIMIT) {
    return json({ error: 'Too many posts. Try again later.' }, 429);
  }

  const stamp = new Date(now).toISOString();
  await env.DB.prepare('INSERT INTO writes (ip_hash, ts) VALUES (?1, ?2)')
    .bind(ip, now)
    .run();
  if (Math.random() < 0.05) {
    await env.DB.prepare('DELETE FROM writes WHERE ts < ?1').bind(now - RATE_WINDOW_MS).run();
  }

  await env.DB.prepare(
    `INSERT INTO scores (handle, display, ml, prompts, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?5)
     ON CONFLICT(handle) DO UPDATE SET
       display = excluded.display,
       ml = excluded.ml,
       prompts = excluded.prompts,
       updated_at = excluded.updated_at
     WHERE excluded.ml > scores.ml`,
  )
    .bind(key, display, ml, prompts, stamp)
    .run();

  const row = await env.DB.prepare(
    'SELECT handle, display, ml, prompts, updated_at FROM scores WHERE handle = ?1',
  )
    .bind(key)
    .first<ScoreRow>();
  if (!row) return json({ error: 'Score not saved.' }, 500);

  const rank = await rankOf(env, row);
  return json({
    rank,
    top10: rank <= 10,
    entry: {
      rank,
      handle: row.display,
      anonymous,
      ml: row.ml,
      prompts: row.prompts,
      updatedAt: row.updated_at,
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/leaderboard') {
      if (request.method === 'GET') return handleGet(request, env, url);
      if (request.method === 'POST') return handlePost(request, env);
      return json({ error: 'method not allowed' }, 405);
    }

    if (url.pathname === '/api/simulate') {
      if (request.method === 'POST') return handleSimulatePost(request, env, url);
      return json({ error: 'method not allowed' }, 405);
    }

    const simulateMatch = url.pathname.match(/^\/api\/simulate\/([a-z0-9]{6,16})$/);
    if (simulateMatch) {
      if (request.method === 'GET') return handleSimulateGet(env, simulateMatch[1]);
      return json({ error: 'method not allowed' }, 405);
    }

    if (url.pathname.startsWith('/s/') && request.method === 'GET') {
      return handleSimPage(request, env, url);
    }

    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
  },
};
