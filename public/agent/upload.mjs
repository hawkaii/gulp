#!/usr/bin/env node
/**
 * Gulp agent uploader.
 *
 * Finds the newest Claude Code, Codex or OpenCode session on this machine,
 * sums tokens locally, posts token totals, per-prompt counts and prompt text
 * to Gulp, and prints the share link.
 *
 * No Python needed. OpenCode sessions read their local SQLite database
 * directly on Node 22.5+ and fall back to `opencode session export`.
 */
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline';

const VERSION = '1.0.0';
const DEFAULT_ENDPOINT = 'https://gulp.gradientdescent.wiki';
const PROVIDERS = ['claude-code', 'codex', 'opencode'];
const MAX_PROMPT_CHARS = 1000;
const MAX_EVENTS = 400;
const MAX_TOKENS = 2_000_000_000;
const TOKEN_FIELDS = ['freshInput', 'cacheRead', 'cacheWrite', 'output', 'thinking'];

const HELP = `gulp-upload ${VERSION}

Upload a local coding-agent session to Gulp and print a share link.

Usage:
  npx -y gulp-upload [options]

Options:
  --provider <name>      auto, claude-code, codex or opencode (default: auto)
  --path <path>          session file, OpenCode export, or OpenCode storage folder
  --session <id>         OpenCode session id
  --endpoint <url>       Gulp origin (default: ${DEFAULT_ENDPOINT})
  --cache-factor <0-1>   cached input multiplier (default: 0.25)
  --dry-run              print the JSON payload and do not upload
  --help                 show this help
  --version              print the version
`;

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const num = (value) => {
  if (typeof value === 'boolean' || value === null || value === undefined) return 0;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.trunc(n);
};

function newEvent() {
  return { freshInput: 0, cacheRead: 0, cacheWrite: 0, output: 0, thinking: 0 };
}

function eventTotal(event) {
  return TOKEN_FIELDS.reduce((sum, key) => sum + num(event[key]), 0);
}

function addEvent(target, delta) {
  for (const key of TOKEN_FIELDS) target[key] = num(target[key]) + num(delta[key]);
}

function pickModel(counts, lastModel) {
  let best = '';
  let bestCount = 0;
  for (const [name, count] of counts) {
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  }
  return best || lastModel;
}

function extractPromptText(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === 'string') return part;
        if (isObject(part)) {
          if (typeof part.text === 'string' && part.type !== 'tool_result') return part.text;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (isObject(value)) {
    if (typeof value.text === 'string') return value.text;
    if (typeof value.message === 'string') return value.message;
    if (value.content !== undefined) return extractPromptText(value.content);
  }
  return '';
}

function cleanPrompt(text) {
  const cleaned = String(text ?? '').replace(/\r/g, '').trim();
  if (cleaned.length > MAX_PROMPT_CHARS) return `${cleaned.slice(0, MAX_PROMPT_CHARS - 1)}…`;
  return cleaned;
}

function condense(events, max = MAX_EVENTS) {
  const kept = events.filter((event) => eventTotal(event) > 0);
  if (kept.length <= max) return kept;
  const merged = Array.from({ length: max }, newEvent);
  kept.forEach((event, index) => {
    const bucket = Math.min(max - 1, Math.floor((index / kept.length) * max));
    addEvent(merged[bucket], event);
    if (event.prompt) {
      const combined = merged[bucket].prompt
        ? `${merged[bucket].prompt}\n${event.prompt}`
        : event.prompt;
      merged[bucket].prompt = cleanPrompt(combined);
    }
  });
  return merged.filter((event) => eventTotal(event) > 0);
}

function sumEvents(events) {
  const totals = { freshInput: 0, cacheRead: 0, cacheWrite: 0, output: 0, thinking: 0 };
  for (const event of events) addEvent(totals, event);
  return totals;
}

function parseClaudeLine(entry, state, index) {
  if (!isObject(entry)) return;
  if (entry.type === 'user' && entry.message?.role === 'user') {
    const content = entry.message.content;
    const isToolResult =
      Array.isArray(content) &&
      content.length > 0 &&
      content.every((part) => isObject(part) && part.type === 'tool_result');
    if (entry.isMeta !== true && !isToolResult) {
      const key = String(entry.uuid ?? entry.parentUuid ?? index);
      if (!state.seenPrompts.has(key)) {
        state.seenPrompts.add(key);
        state.prompts += 1;
        state.flush();
        const prompt = cleanPrompt(extractPromptText(content));
        if (prompt) state.current.prompt = prompt;
      }
    }
  }
  if (entry.type === 'assistant' && entry.message) {
    const usage = entry.message.usage;
    if (!isObject(usage)) return;
    const key = String(entry.message.id ?? entry.requestId ?? entry.uuid ?? index);
    if (state.seenAssistant.has(key)) return;
    state.seenAssistant.add(key);
    if (entry.message.model) {
      state.model = String(entry.message.model);
      state.modelCounts.set(state.model, (state.modelCounts.get(state.model) ?? 0) + 1);
    }
    state.current.freshInput += num(usage.input_tokens);
    state.current.cacheRead += num(usage.cache_read_input_tokens);
    state.current.cacheWrite += num(usage.cache_creation_input_tokens);
    state.current.output += num(usage.output_tokens);
  }
}

function parseCodexLine(entry, state, index) {
  if (!isObject(entry)) return;
  const type = entry.type;
  const payload = isObject(entry.payload) ? entry.payload : {};
  if (payload.model && (type === 'turn_context' || type === 'session_meta')) {
    state.model = String(payload.model);
    if (type === 'turn_context') {
      state.modelCounts.set(state.model, (state.modelCounts.get(state.model) ?? 0) + 1);
    }
  }
  if (type !== 'event_msg') return;
  if (payload.type === 'user_message') {
    const key = String(payload.client_id ?? payload.id ?? index);
    if (!state.seenPrompts.has(key)) {
      state.seenPrompts.add(key);
      state.prompts += 1;
      state.flush();
      const prompt = cleanPrompt(
        extractPromptText(payload.message ?? payload.text ?? payload.prompt),
      );
      if (prompt) state.current.prompt = prompt;
    }
    return;
  }
  if (payload.type !== 'token_count') return;
  const info = payload.info;
  if (!isObject(info)) return;
  const total = info.total_token_usage;
  if (isObject(total)) {
    const prev = isObject(state.previousTotal) ? state.previousTotal : {};
    const input = num(total.input_tokens);
    const cached = num(total.cached_input_tokens);
    const output = num(total.output_tokens);
    const dIn = Math.max(0, input - num(prev.input_tokens));
    const dCached = Math.max(0, cached - num(prev.cached_input_tokens));
    const dOut = Math.max(0, output - num(prev.output_tokens));
    state.current.freshInput += Math.max(0, dIn - dCached);
    state.current.cacheRead += dCached;
    state.current.output += dOut;
    state.previousTotal = total;
    state.lastReasoningTotal = num(total.reasoning_output_tokens);
    state.sawUsage = true;
  } else if (isObject(info.last_token_usage)) {
    const last = info.last_token_usage;
    const input = num(last.input_tokens);
    const cached = num(last.cached_input_tokens);
    state.current.freshInput += Math.max(0, input - cached);
    state.current.cacheRead += cached;
    state.current.output += num(last.output_tokens);
    state.lastReasoningTotal = Math.max(state.lastReasoningTotal, num(last.reasoning_output_tokens));
    state.sawUsage = true;
  }
}

async function parseJsonLinesFile(filePath, lineHandler) {
  const state = {
    events: [],
    current: newEvent(),
    model: '',
    lastModel: '',
    modelCounts: new Map(),
    prompts: 0,
    seenPrompts: new Set(),
    seenAssistant: new Set(),
    previousTotal: null,
    lastReasoningTotal: 0,
    sawUsage: false,
  };
  state.flush = () => {
    if (eventTotal(state.current) > 0) state.events.push(state.current);
    state.current = newEvent();
  };
  const input = createReadStream(filePath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  let index = 0;
  for await (const raw of rl) {
    const line = raw.trim();
    if (!line) continue;
    try {
      lineHandler(JSON.parse(line), state, index);
    } catch {
      // skip broken lines
    }
    index += 1;
  }
  state.flush();
  return state;
}

async function parseClaudeFile(filePath) {
  const state = await parseJsonLinesFile(filePath, parseClaudeLine);
  if (state.prompts === 0 && state.events.length > 0) state.prompts = 1;
  return {
    provider: 'claude-code',
    model: pickModel(state.modelCounts, state.model) || 'Claude Code',
    prompts: state.prompts,
    events: condense(state.events),
  };
}

async function parseCodexFile(filePath) {
  const state = await parseJsonLinesFile(filePath, parseCodexLine);
  if (state.prompts === 0 && state.sawUsage) state.prompts = 1;
  return {
    provider: 'codex',
    model: pickModel(state.modelCounts, state.model) || 'Codex',
    prompts: state.prompts,
    events: condense(state.events),
  };
}

function parseOpenCodeMessages(messages) {
  const events = [];
  let current = newEvent();
  const seen = new Set();
  const modelCounts = new Map();
  let model = '';
  let prompts = 0;
  const flush = () => {
    if (eventTotal(current) > 0) events.push(current);
    current = newEvent();
  };
  messages.forEach((msg, index) => {
    if (!isObject(msg)) return;
    const mi = isObject(msg.info) ? msg.info : msg;
    if (!isObject(mi)) return;
    const role = mi.role ?? (mi.type === 'assistant' || mi.type === 'user' ? mi.type : '');
    if (role === 'user') {
      prompts += 1;
      flush();
      const prompt = cleanPrompt(
        extractPromptText(
          mi.text !== undefined
            ? mi.text
            : mi.content !== undefined
              ? mi.content
              : msg.parts !== undefined
                ? msg.parts
                : mi.parts,
        ),
      );
      if (prompt) current.prompt = prompt;
      return;
    }
    if (role !== 'assistant') return;
    const key = String(mi.id ?? index);
    if (seen.has(key)) return;
    seen.add(key);
    if (isObject(mi.tokens)) {
      const tokens = mi.tokens;
      const cache = isObject(tokens.cache) ? tokens.cache : {};
      current.freshInput += num(tokens.input);
      current.output += num(tokens.output);
      current.thinking += num(tokens.reasoning);
      current.cacheRead += num(cache.read);
      current.cacheWrite += num(cache.write);
    }
    const modelObj = isObject(mi.model) ? mi.model : {};
    const provider = mi.providerID ?? modelObj.providerID;
    const id = mi.modelID ?? modelObj.id;
    const nextModel = [provider, id].filter(Boolean).join('/');
    if (nextModel) {
      model = nextModel;
      modelCounts.set(model, (modelCounts.get(model) ?? 0) + 1);
    }
  });
  flush();
  if (prompts === 0 && messages.length > 0) prompts = 1;
  return {
    provider: 'opencode',
    model: pickModel(modelCounts, model) || 'OpenCode',
    prompts,
    events: condense(events),
  };
}

function parseOpenCodeExportText(text) {
  let root;
  try {
    root = JSON.parse(text);
  } catch {
    throw new Error('not valid OpenCode export JSON');
  }
  if (!isObject(root) || !Array.isArray(root.messages)) {
    throw new Error('missing messages list in OpenCode export');
  }
  return parseOpenCodeMessages(root.messages);
}

function parseOpenCodeStorageFolder(folder) {
  const files = readdirSync(folder).filter((name) => name.endsWith('.json'));
  const messages = [];
  for (const name of files) {
    try {
      const data = JSON.parse(readFileSync(join(folder, name), 'utf8'));
      if (isObject(data)) messages.push(data);
    } catch {
      // skip unreadable rows
    }
  }
  messages.sort((a, b) => num(a.time?.created) - num(b.time?.created));
  if (messages.length === 0) throw new Error('no message files in OpenCode storage folder');
  return parseOpenCodeMessages(messages);
}

function opencodeNewestFromDbSync() {
  // The async direct reader normally handles this. This helper is only for
  // locating a session id before the CLI fallback.
  const dbPath = join(homedir(), '.local', 'share', 'opencode', 'opencode.db');
  if (!existsSync(dbPath)) return '';
  try {
    const result = spawnSync(
      'node',
      [
        '--input-type=module',
        '-e',
        `import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(${JSON.stringify(dbPath)}, { readOnly: true }); const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name)); let row; if (tables.has('session_v2')) row = db.prepare("SELECT id FROM session_v2 WHERE parent_id IS NULL ORDER BY time_updated DESC LIMIT 1").get(); else if (tables.has('session')) row = db.prepare("SELECT id FROM session ORDER BY time_updated DESC LIMIT 1").get(); db.close(); if (row) process.stdout.write(String(row.id));`,
      ],
      { encoding: 'utf8', timeout: 10000 },
    );
    if (result.status === 0) return result.stdout.trim();
  } catch {
    // fall through
  }
  return '';
}

function runOpencode(args, timeoutMs = 60000) {
  const result = spawnSync('opencode', args, {
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    timeout: timeoutMs,
    shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error((result.stderr || '').trim() || `opencode ${args[0]} failed`);
  }
  return result.stdout || '';
}

function opencodeExportFromCli(sessionId) {
  let sid = sessionId || process.env.OPENCODE_SESSION_ID || '';
  if (!sid) {
    try {
      const listed = runOpencode(['session', 'list', '--format', 'json', '-n', '1'], 30000);
      const sessions = JSON.parse(listed);
      if (Array.isArray(sessions) && sessions[0]?.id) sid = String(sessions[0].id);
    } catch {
      // fall through to direct DB id lookup
    }
  }
  if (!sid) sid = opencodeNewestFromDbSync();
  if (!sid) throw new Error('no OpenCode sessions found');
  const exported = runOpencode(['session', 'export', sid], 90000);
  if (!exported.trim()) throw new Error('opencode session export returned no data');
  return parseOpenCodeExportText(exported);
}

async function readOpenCodeDatabase(sessionId) {
  const dbPath = join(homedir(), '.local', 'share', 'opencode', 'opencode.db');
  if (!existsSync(dbPath)) return null;
  let DatabaseSync;
  const originalEmit = process.emitWarning;
  process.emitWarning = function filteredWarning(warning, ...args) {
    if (String(warning).includes('SQLite is an experimental')) return;
    return originalEmit.call(process, warning, ...args);
  };
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    return null;
  } finally {
    process.emitWarning = originalEmit;
  }
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      db.exec('PRAGMA busy_timeout = 2000');
    } catch {
      // ignore pragma failure
    }
    const tableRows = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all();
    const tables = new Set(tableRows.map((row) => String(row.name)));
    let sid = sessionId || process.env.OPENCODE_SESSION_ID || '';
    if (!sid) {
      let row = null;
      if (tables.has('session_v2')) {
        row = db
          .prepare('SELECT id FROM session_v2 WHERE parent_id IS NULL ORDER BY time_updated DESC LIMIT 1')
          .get();
      }
      if (!row && tables.has('session')) {
        row = db.prepare('SELECT id FROM session ORDER BY time_updated DESC LIMIT 1').get();
      }
      if (!row) return null;
      sid = String(row.id);
    }

    if (tables.has('session_message')) {
      const rows = db
        .prepare('SELECT id, type, seq, data FROM session_message WHERE session_id = ? ORDER BY seq')
        .all(sid);
      if (rows.length > 0) {
        const events = [];
        let current = newEvent();
        const seen = new Set();
        const modelCounts = new Map();
        let model = '';
        let prompts = 0;
        const flush = () => {
          if (eventTotal(current) > 0) events.push(current);
          current = newEvent();
        };
        for (const row of rows) {
          let data;
          try {
            data = JSON.parse(String(row.data));
          } catch {
            continue;
          }
          if (!isObject(data)) continue;
          const type = String(row.type ?? '');
          if (type === 'user') {
            prompts += 1;
            flush();
            const prompt = cleanPrompt(extractPromptText(data.text ?? data.content ?? data.message));
            if (prompt) current.prompt = prompt;
            continue;
          }
          if (type !== 'assistant') continue;
          const key = String(row.id ?? '');
          if (key && seen.has(key)) continue;
          if (key) seen.add(key);
          if (isObject(data.model)) {
            const nextModel = [data.model.providerID, data.model.id].filter(Boolean).join('/');
            if (nextModel) {
              model = nextModel;
              modelCounts.set(model, (modelCounts.get(model) ?? 0) + 1);
            }
          }
          if (isObject(data.tokens)) {
            const tokens = data.tokens;
            const cache = isObject(tokens.cache) ? tokens.cache : {};
            current.freshInput += num(tokens.input);
            current.output += num(tokens.output);
            current.thinking += num(tokens.reasoning);
            current.cacheRead += num(cache.read);
            current.cacheWrite += num(cache.write);
          }
        }
        flush();
        if (prompts === 0 && events.length > 0) prompts = 1;
        return {
          provider: 'opencode',
          model: pickModel(modelCounts, model) || 'OpenCode',
          prompts,
          events: condense(events),
        };
      }
    }

    if (tables.has('message') && tables.has('part')) {
      const messageRows = db
        .prepare('SELECT id, data FROM message WHERE session_id = ? ORDER BY time_created')
        .all(sid);
      if (messageRows.length > 0) {
        const partsByMessage = new Map();
        const partRows = db
          .prepare('SELECT message_id, data FROM part WHERE session_id = ? ORDER BY time_created')
          .all(sid);
        for (const row of partRows) {
          try {
            const part = JSON.parse(String(row.data));
            const list = partsByMessage.get(String(row.message_id)) ?? [];
            list.push(part);
            partsByMessage.set(String(row.message_id), list);
          } catch {
            // skip bad part
          }
        }
        const messages = [];
        for (const row of messageRows) {
          try {
            const data = JSON.parse(String(row.data));
            if (!isObject(data)) continue;
            messages.push({ ...data, id: String(row.id), parts: partsByMessage.get(String(row.id)) ?? [] });
          } catch {
            // skip bad message
          }
        }
        return parseOpenCodeMessages(messages);
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

function walkFiles(root, accept) {
  const out = [];
  if (!root || !existsSync(root)) return out;
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop();
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && accept(entry.name)) out.push(full);
    }
  }
  return out;
}

function newestFile(files) {
  let best = '';
  let bestTime = -1;
  for (const file of files) {
    try {
      const mtime = statSync(file).mtimeMs;
      if (mtime > bestTime) {
        best = file;
        bestTime = mtime;
      }
    } catch {
      // skip
    }
  }
  return best;
}

function discoverClaudePath() {
  const files = walkFiles(join(homedir(), '.claude', 'projects'), (name) => name.endsWith('.jsonl'));
  const main = files.filter((file) => !basename(file).startsWith('agent-'));
  const found = newestFile(main) || newestFile(files);
  if (!found) throw new Error('no Claude Code transcript found in ~/.claude/projects');
  return found;
}

function discoverCodexPath() {
  const files = walkFiles(
    join(homedir(), '.codex', 'sessions'),
    (name) => name.startsWith('rollout-') && name.endsWith('.jsonl'),
  );
  const found = newestFile(files);
  if (!found) throw new Error('no Codex transcript found in ~/.codex/sessions');
  return found;
}

function discoverOpenCodeStorageFolder() {
  const root = join(homedir(), '.local', 'share', 'opencode', 'storage', 'message');
  const files = walkFiles(root, (name) => name.endsWith('.json'));
  const newest = newestFile(files);
  return newest ? dirname(newest) : '';
}

function runtimeProvider() {
  const env = process.env;
  if (env.OPENCODE === '1' || env.OPENCODE_CLIENT || env.OPENCODE_SESSION_ID) return 'opencode';
  if (env.CODEX_SANDBOX || env.CODEX_CI || env.CODEX_THREAD_ID) return 'codex';
  if (env.CLAUDECODE || env.CLAUDE_CODE) return 'claude-code';
  if (process.platform !== 'win32') {
    let pid = process.pid;
    for (let i = 0; i < 10; i += 1) {
      try {
        const stat = readFileSync(`/proc/${pid}/stat`, 'utf8').split(' ');
        const ppid = Number(stat[3]);
        if (!Number.isFinite(ppid) || ppid <= 1) break;
        const cmd = readFileSync(`/proc/${ppid}/cmdline`, 'utf8').replace(/\0/g, ' ').toLowerCase();
        if (cmd.includes('opencode')) return 'opencode';
        if (cmd.includes('claude')) return 'claude-code';
        if (cmd.includes('codex')) return 'codex';
        pid = ppid;
      } catch {
        break;
      }
    }
  }
  return null;
}

function detectProviderFromText(text) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    const whole = JSON.parse(trimmed);
    if (isObject(whole) && Array.isArray(whole.messages)) return 'opencode';
  } catch {
    // probably JSONL
  }
  let claude = false;
  let codex = false;
  for (const raw of trimmed.split(/\r?\n/).slice(0, 80)) {
    const line = raw.trim();
    if (!line) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObject(row)) continue;
    const type = row.type;
    const payload = isObject(row.payload) ? row.payload : {};
    if (type === 'session_meta' || type === 'turn_context' || type === 'response_item') codex = true;
    if (type === 'event_msg' && ['token_count', 'user_message', 'turn_aborted'].includes(payload.type)) {
      codex = true;
    }
    if (
      ['assistant', 'user', 'summary', 'system'].includes(type) &&
      (row.message || row.uuid || row.sessionId)
    ) {
      claude = true;
    }
  }
  if (codex) return 'codex';
  if (claude) return 'claude-code';
  return null;
}

function readTextHead(filePath, maxBytes = 131072) {
  try {
    const size = statSync(filePath).size;
    const content = readFileSync(filePath, { encoding: 'utf8' });
    return size > maxBytes ? content.slice(0, maxBytes) : content;
  } catch {
    return '';
  }
}

async function parseSessionForProvider(provider, pathArg, sessionArg) {
  if (provider === 'claude-code') {
    const filePath = pathArg ? resolve(pathArg) : discoverClaudePath();
    return parseClaudeFile(filePath);
  }
  if (provider === 'codex') {
    const filePath = pathArg ? resolve(pathArg) : discoverCodexPath();
    return parseCodexFile(filePath);
  }
  if (provider === 'opencode') {
    if (pathArg) {
      const target = resolve(pathArg);
      if (statSync(target).isDirectory()) return parseOpenCodeStorageFolder(target);
      return parseOpenCodeExportText(readFileSync(target, 'utf8'));
    }
    const fromDb = await readOpenCodeDatabase(sessionArg);
    if (fromDb && fromDb.events.length > 0) return fromDb;
    return opencodeExportFromCli(sessionArg);
  }
  throw new Error(`unknown provider: ${provider}`);
}

function parseArgs(argv) {
  const args = {
    provider: 'auto',
    path: '',
    session: '',
    endpoint: DEFAULT_ENDPOINT,
    cacheFactor: 0.25,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else if (arg === '--version' || arg === '-v') {
      args.version = true;
    } else if (arg === '--dry-run') {
      args.dryRun = true;
    } else if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const name = eq >= 0 ? arg.slice(2, eq) : arg.slice(2);
      const value = eq >= 0 ? arg.slice(eq + 1) : argv[++i] ?? '';
      if (name === 'provider') args.provider = value;
      else if (name === 'path') args.path = value;
      else if (name === 'session') args.session = value;
      else if (name === 'endpoint') args.endpoint = value;
      else if (name === 'cache-factor') args.cacheFactor = Number(value);
      else throw new Error(`unknown option: --${name}`);
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return args;
}

function summarize(payload) {
  const events = payload.events;
  const totals = sumEvents(events);
  const active =
    totals.freshInput +
    totals.cacheWrite +
    totals.cacheRead * payload.cacheFactor +
    totals.output +
    totals.thinking;
  const waterMl = (active * (0.91 + 0.002)) / 1210;
  console.error('GULP — real session');
  console.error(`  provider: ${payload.provider}`);
  console.error(`  model: ${payload.model}`);
  console.error(`  prompts: ${payload.prompts} · events: ${events.length}`);
  console.error(`  active tokens: ${Math.round(active).toLocaleString('en-US')}`);
  console.error(
    `  water: ${waterMl.toFixed(2)} mL ≈ ${(waterMl / 250).toFixed(2)} × 250 mL glass · ${Math.floor(waterMl / 20)} balloon blasts`,
  );
}

async function postPayload(url, payload) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(`${url}/api/simulate`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': `gulp-upload/${VERSION}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = await response.text();
      if (!response.ok) {
        let message = text;
        try {
          message = JSON.parse(text).error ?? text;
        } catch {
          // keep raw body
        }
        const error = new Error(`upload failed (${response.status}): ${message}`);
        error.status = response.status;
        if (response.status < 500 || response.status === 429) throw error;
        lastError = error;
      } else {
        return JSON.parse(text);
      }
    } catch (error) {
      lastError = error;
      if (error && typeof error.status === 'number' && error.status < 500) throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError ?? new Error('upload failed');
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`error: ${error.message}`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (args.version) {
    console.log(VERSION);
    return 0;
  }
  if (!PROVIDERS.includes(args.provider) && args.provider !== 'auto') {
    console.error(`error: --provider must be auto, ${PROVIDERS.join(', ')}`);
    return 2;
  }
  if (!Number.isFinite(args.cacheFactor) || args.cacheFactor < 0 || args.cacheFactor > 1) {
    console.error('error: --cache-factor must be between 0 and 1');
    return 2;
  }
  if (typeof fetch !== 'function') {
    console.error('error: Node.js 18 or later is required');
    return 2;
  }
  const endpoint = String(args.endpoint || DEFAULT_ENDPOINT).replace(/\/+$/, '');

  let provider = args.provider;
  if (provider === 'auto' && !args.path) {
    provider = runtimeProvider() || 'auto';
  }
  if (provider === 'auto' && args.path) {
    const target = resolve(args.path);
    if (statSync(target).isDirectory()) provider = 'opencode';
    else {
      const text = readTextHead(target);
      provider = detectProviderFromText(text) || (target.endsWith('.json') ? 'opencode' : 'auto');
    }
  }

  let candidates;
  if (provider !== 'auto') candidates = [provider];
  else if (args.session) candidates = ['opencode'];
  else candidates = ['claude-code', 'codex', 'opencode'];

  const errors = [];
  let parsed = null;
  for (const candidate of candidates) {
    try {
      const result = await parseSessionForProvider(candidate, args.path || '', args.session || '');
      if (result.events && result.events.length > 0) {
        parsed = result;
        break;
      }
      errors.push(`${candidate}: no token usage found`);
    } catch (error) {
      errors.push(`${candidate}: ${error.message}`);
    }
  }
  if (!parsed) {
    console.error(`error: could not find a session with token usage (${errors.join('; ')})`);
    return 1;
  }

  const events = parsed.events;
  const totals = sumEvents(events);
  const payload = {
    provider: parsed.provider,
    model: parsed.model,
    prompts: parsed.prompts,
    cacheFactor: args.cacheFactor,
    ...totals,
    events,
  };
  for (const key of ['freshInput', 'cacheRead', 'cacheWrite', 'output', 'thinking']) {
    if (payload[key] > MAX_TOKENS) {
      console.error('error: token count is out of range');
      return 1;
    }
  }
  summarize(payload);
  if (args.dryRun) {
    console.log(JSON.stringify(payload));
    return 0;
  }

  try {
    const result = await postPayload(endpoint, payload);
    let link = result.url || '';
    if (link && endpoint !== DEFAULT_ENDPOINT) {
      if (link.includes('/s/')) link = endpoint + link.slice(link.indexOf('/s/'));
      else if (result.id) link = `${endpoint}/s/${result.id}`;
    }
    if (!link && result.id) {
      const origin = endpoint === DEFAULT_ENDPOINT ? DEFAULT_ENDPOINT : endpoint;
      link = `${origin}/s/${result.id}`;
    }
    const totalsResult = result.totals ?? {};
    console.error(`link: ${link}`);
    console.error(
      `water: ${Number(totalsResult.waterMl ?? 0).toFixed(2)} mL · ${Number(totalsResult.blasts ?? 0)} balloon blasts`,
    );
    console.log(link);
    return 0;
  } catch (error) {
    console.error(`error: ${error.message}`);
    return 1;
  }
}

process.exitCode = await main();
