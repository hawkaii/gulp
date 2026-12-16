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
const MAX_ML = 200_000;
const MAX_PROMPTS = 500;
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const LIST_LIMIT = 50;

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

async function rankOf(env: Env, row: ScoreRow): Promise<number> {
  const better = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM scores WHERE ml > ?1 OR (ml = ?1 AND updated_at < ?2)',
  )
    .bind(row.ml, row.updated_at)
    .first<{ n: number }>();
  return Number(better?.n ?? 0) + 1;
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
  let body: { handle?: unknown; ml?: unknown; prompts?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: 'bad json' }, 400);
  }

  const cleaned = cleanHandle(body.handle);
  if (!cleaned) {
    return json({ error: 'Use 2-15 letters, numbers or _ for your X username.' }, 400);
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
    .bind(cleaned.key, cleaned.display, ml, prompts, stamp)
    .run();

  const row = await env.DB.prepare(
    'SELECT handle, display, ml, prompts, updated_at FROM scores WHERE handle = ?1',
  )
    .bind(cleaned.key)
    .first<ScoreRow>();
  if (!row) return json({ error: 'Score not saved.' }, 500);

  const rank = await rankOf(env, row);
  return json({
    rank,
    top10: rank <= 10,
    entry: {
      rank,
      handle: row.display,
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
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
  },
};
