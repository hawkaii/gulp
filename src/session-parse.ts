import type { TokenTotals } from './water';

export type SessionProvider = 'claude-code' | 'codex' | 'opencode';

export type SessionUsage = {
  /** Uncached input tokens. */
  freshInput: number;
  cacheRead: number;
  cacheWrite: number;
  /** Output tokens. For Claude Code and Codex this includes reasoning tokens. */
  output: number;
  /** Separate reasoning tokens counted on top of output (OpenCode). */
  thinking: number;
  /** Reasoning tokens reported inside output, for display only. */
  reasoningIncluded: number | null;
};

export type SessionEvent = {
  freshInput: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  thinking: number;
  /** User prompt text for this turn (truncated), when available. */
  prompt?: string;
};

export type ParsedSession = {
  provider: SessionProvider;
  providerLabel: string;
  id: string;
  name: string;
  model: string;
  date: string;
  prompts: number;
  usage: SessionUsage;
  events: SessionEvent[];
};

const PROVIDER_LABELS: Record<SessionProvider, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
};

const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;

export const MAX_PROMPT_CHARS = 1000;

function extractPromptText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const p = part as Record<string, unknown>;
          if (typeof p.text === 'string' && p.type !== 'tool_result') return p.text;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.text === 'string') return obj.text;
    if (typeof obj.message === 'string') return obj.message;
  }
  return '';
}

function pickModel(counts: Map<string, number>, lastModel: string): string {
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

function cleanPrompt(text: string): string {
  const cleaned = text.replace(/\r/g, '').trim();
  return cleaned.length > MAX_PROMPT_CHARS ? `${cleaned.slice(0, MAX_PROMPT_CHARS - 1)}…` : cleaned;
}

function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

function isoDate(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value > 1e12 ? value : value * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
  }
  if (typeof value === 'string' && value) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
  }
  return '';
}

function baseName(fileName: string): string {
  return fileName.replace(/\.(jsonl?|txt)$/i, '');
}

function parseLines(text: string): unknown[] {
  const out: unknown[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // skip broken rows
    }
  }
  return out;
}

export function detectProvider(text: string): SessionProvider | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  try {
    const whole = JSON.parse(trimmed) as Record<string, unknown> | unknown[];
    if (whole && typeof whole === 'object' && !Array.isArray(whole)) {
      if (Array.isArray((whole as { messages?: unknown }).messages)) return 'opencode';
    }
  } catch {
    // not a single JSON document: probably JSONL
  }

  let claude = false;
  let codex = false;
  for (const raw of trimmed.split(/\r?\n/).slice(0, 80)) {
    const line = raw.trim();
    if (!line) continue;
    let row: Record<string, unknown>;
    try {
      row = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (!row || typeof row !== 'object') continue;

    const type = row.type;
    const payload = row.payload as Record<string, unknown> | undefined;

    if (type === 'session_meta' || type === 'turn_context' || type === 'response_item') {
      codex = true;
    }
    if (type === 'event_msg' && payload) {
      const pType = payload.type;
      if (pType === 'token_count' || pType === 'user_message' || pType === 'turn_aborted') {
        codex = true;
      }
    }
    if (
      (type === 'assistant' || type === 'user' || type === 'summary' || type === 'system') &&
      (row.message || row.uuid || row.sessionId)
    ) {
      claude = true;
    }
  }

  if (codex) return 'codex';
  if (claude) return 'claude-code';
  return null;
}

function usageTotal(usage: SessionUsage): number {
  return (
    usage.freshInput +
    usage.cacheRead +
    usage.cacheWrite +
    usage.output +
    usage.thinking +
    (usage.reasoningIncluded ?? 0)
  );
}

export function newEvent(): SessionEvent {
  return { freshInput: 0, cacheRead: 0, cacheWrite: 0, output: 0, thinking: 0 };
}

function eventTotal(e: SessionEvent): number {
  return e.freshInput + e.cacheRead + e.cacheWrite + e.output + e.thinking;
}

function addEvent(target: SessionEvent, delta: SessionEvent) {
  target.freshInput += delta.freshInput;
  target.cacheRead += delta.cacheRead;
  target.cacheWrite += delta.cacheWrite;
  target.output += delta.output;
  target.thinking += delta.thinking;
}

/** Merge adjacent events so a very long session stays at or under `max` events. */
export function condenseEvents(events: SessionEvent[], max = 400): SessionEvent[] {
  const kept = events.filter((e) => eventTotal(e) > 0);
  if (kept.length <= max) return kept;
  const merged: SessionEvent[] = Array.from({ length: max }, newEvent);
  kept.forEach((event, index) => {
    const bucket = Math.min(max - 1, Math.floor((index / kept.length) * max));
    addEvent(merged[bucket], event);
    if (event.prompt) {
      const target = merged[bucket];
      const combined = target.prompt ? `${target.prompt}\n${event.prompt}` : event.prompt;
      target.prompt = cleanPrompt(combined);
    }
  });
  return merged.filter((e) => eventTotal(e) > 0);
}

export function sumEvents(events: SessionEvent[]): TokenTotals {
  const totals: TokenTotals = { freshInput: 0, cacheRead: 0, cacheWrite: 0, output: 0, thinking: 0 };
  for (const event of events) addEvent(totals, event);
  return totals;
}

function usageFromEvents(events: SessionEvent[], reasoningIncluded: number | null): SessionUsage {
  const totals = sumEvents(events);
  return { ...totals, reasoningIncluded };
}

function parseClaude(text: string, fileName: string): ParsedSession {
  const entries = parseLines(text) as Array<Record<string, any>>;
  const seenAssistant = new Set<string>();
  const seenPrompt = new Set<string>();
  const events: SessionEvent[] = [];
  let current = newEvent();
  let model = '';
  const modelCounts = new Map<string, number>();
  let date = '';
  let sessionId = '';
  let cwd = '';
  let prompts = 0;

  const flush = () => {
    if (eventTotal(current) > 0) events.push(current);
    current = newEvent();
  };

  entries.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    if (!date && entry.timestamp) date = isoDate(entry.timestamp);
    if (entry.sessionId) sessionId = String(entry.sessionId);
    if (entry.cwd) cwd = String(entry.cwd);

    if (entry.type === 'user' && entry.message?.role === 'user') {
      const content = entry.message.content;
      const isToolResult =
        Array.isArray(content) &&
        content.length > 0 &&
        content.every((part: any) => part && part.type === 'tool_result');
      if (entry.isMeta !== true && !isToolResult) {
        const key = String(entry.uuid ?? entry.parentUuid ?? index);
        if (!seenPrompt.has(key)) {
          seenPrompt.add(key);
          prompts += 1;
          flush();
          const prompt = cleanPrompt(extractPromptText(content));
          if (prompt) current.prompt = prompt;
        }
      }
    }

    if (entry.type === 'assistant' && entry.message) {
      const u = entry.message.usage;
      if (!u || typeof u !== 'object') return;
      const key = String(entry.message.id ?? entry.requestId ?? entry.uuid ?? index);
      if (seenAssistant.has(key)) return;
      seenAssistant.add(key);
      if (entry.message.model) {
        model = String(entry.message.model);
        modelCounts.set(model, (modelCounts.get(model) ?? 0) + 1);
      }
      current.freshInput += num(u.input_tokens);
      current.cacheRead += num(u.cache_read_input_tokens);
      current.cacheWrite += num(u.cache_creation_input_tokens);
      current.output += num(u.output_tokens);
    }
  });
  flush();

  if (prompts === 0 && events.length > 0) prompts = 1;
  const fallbackId = baseName(fileName);
  return {
    provider: 'claude-code',
    providerLabel: PROVIDER_LABELS['claude-code'],
    id: sessionId || fallbackId,
    name: cwd ? basename(cwd) : fallbackId,
    model: pickModel(modelCounts, model) || 'Claude Code',
    date,
    prompts,
    usage: usageFromEvents(events, null),
    events: condenseEvents(events),
  };
}

function parseCodex(text: string, fileName: string): ParsedSession {
  const entries = parseLines(text) as Array<Record<string, any>>;
  let sessionId = '';
  let model = '';
  const modelCounts = new Map<string, number>();
  let date = '';
  let cwd = '';
  let prompts = 0;
  const seenPrompts = new Set<string>();

  const events: SessionEvent[] = [];
  let current = newEvent();
  const flush = () => {
    if (eventTotal(current) > 0) events.push(current);
    current = newEvent();
  };

  let previousTotal: Record<string, any> | null = null;
  let lastReasoningTotal = 0;
  let sawUsage = false;

  entries.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const type = entry.type;
    const payload = entry.payload;
    if (!date && entry.timestamp) date = isoDate(entry.timestamp);

    if (type === 'session_meta' && payload) {
      if (!sessionId && payload.id) sessionId = String(payload.id);
      if (!cwd && payload.cwd) cwd = String(payload.cwd);
      if (!date && payload.timestamp) date = isoDate(payload.timestamp);
    }
    if (payload && (type === 'turn_context' || type === 'session_meta') && payload.model) {
      model = String(payload.model);
      if (type === 'turn_context') {
        modelCounts.set(model, (modelCounts.get(model) ?? 0) + 1);
      }
    }

    if (type === 'event_msg' && payload) {
      if (payload.type === 'user_message') {
        const key = String(payload.client_id ?? payload.id ?? index);
        if (!seenPrompts.has(key)) {
          seenPrompts.add(key);
          prompts += 1;
          flush();
          const prompt = cleanPrompt(
            extractPromptText(payload.message ?? payload.text ?? payload.prompt),
          );
          if (prompt) current.prompt = prompt;
        }
      }
      if (payload.type === 'token_count' && payload.info) {
        const info = payload.info;
        if (info.total_token_usage && typeof info.total_token_usage === 'object') {
          const total = info.total_token_usage;
          const input = num(total.input_tokens);
          const cached = num(total.cached_input_tokens);
          const output = num(total.output_tokens);
          const reasoning = num(total.reasoning_output_tokens);
          const prev = previousTotal;
          const deltaInput = Math.max(0, input - num(prev?.input_tokens));
          const deltaCached = Math.max(0, cached - num(prev?.cached_input_tokens));
          const deltaOutput = Math.max(0, output - num(prev?.output_tokens));
          current.freshInput += Math.max(0, deltaInput - deltaCached);
          current.cacheRead += deltaCached;
          current.output += deltaOutput;
          previousTotal = total;
          lastReasoningTotal = reasoning;
          sawUsage = true;
        } else if (info.last_token_usage && typeof info.last_token_usage === 'object') {
          const last = info.last_token_usage;
          const input = num(last.input_tokens);
          const cached = num(last.cached_input_tokens);
          current.freshInput += Math.max(0, input - cached);
          current.cacheRead += cached;
          current.output += num(last.output_tokens);
          lastReasoningTotal = Math.max(lastReasoningTotal, num(last.reasoning_output_tokens));
          sawUsage = true;
        }
      }
    }
  });
  flush();

  if (prompts === 0 && sawUsage) prompts = 1;
  const fallbackId = baseName(fileName);
  return {
    provider: 'codex',
    providerLabel: PROVIDER_LABELS.codex,
    id: sessionId || fallbackId,
    name: cwd ? basename(cwd) : sessionId || fallbackId,
    model: pickModel(modelCounts, model) || 'Codex',
    date,
    prompts,
    usage: usageFromEvents(events, lastReasoningTotal > 0 ? lastReasoningTotal : null),
    events: condenseEvents(events),
  };
}

function parseOpenCode(text: string, fileName: string): ParsedSession {
  let root: Record<string, any>;
  try {
    root = JSON.parse(text) as Record<string, any>;
  } catch {
    throw new Error('not valid JSON');
  }
  if (!root || typeof root !== 'object' || !Array.isArray(root.messages)) {
    throw new Error('missing messages list');
  }

  const info = (root.info && typeof root.info === 'object' ? root.info : {}) as Record<string, any>;
  const messages = root.messages as Array<Record<string, any>>;
  const events: SessionEvent[] = [];
  let current = newEvent();
  const flush = () => {
    if (eventTotal(current) > 0) events.push(current);
    current = newEvent();
  };
  const seen = new Set<string>();
  let prompts = 0;
  let model = '';
  const modelCounts = new Map<string, number>();
  let date = isoDate(info.time?.created ?? info.time?.updated ?? '');

  messages.forEach((msg, index) => {
    const mi = (msg?.info && typeof msg.info === 'object' ? msg.info : msg) as Record<string, any>;
    if (!mi || typeof mi !== 'object') return;
    if (!date && mi.time?.created) date = isoDate(mi.time.created);

    const role = mi.role ?? (mi.type === 'assistant' || mi.type === 'user' ? mi.type : '');
    if (role === 'user') {
      prompts += 1;
      flush();
      const prompt = cleanPrompt(
        extractPromptText(mi.text ?? mi.content ?? msg.parts ?? mi.parts),
      );
      if (prompt) current.prompt = prompt;
      return;
    }
    if (role !== 'assistant') return;

    const key = String(mi.id ?? index);
    if (seen.has(key)) return;
    seen.add(key);

    const tokens = mi.tokens;
    if (tokens && typeof tokens === 'object') {
      current.freshInput += num(tokens.input);
      current.output += num(tokens.output);
      current.thinking += num(tokens.reasoning);
      current.cacheRead += num(tokens.cache?.read);
      current.cacheWrite += num(tokens.cache?.write);
    }
    const provider = mi.providerID ?? mi.model?.providerID ?? info.providerID ?? info.model?.providerID;
    const id = mi.modelID ?? mi.model?.id ?? info.modelID ?? info.model?.id;
    const nextModel = [provider, id].filter(Boolean).join('/');
    if (nextModel) {
      model = nextModel;
      modelCounts.set(model, (modelCounts.get(model) ?? 0) + 1);
    }
  });
  flush();

  if (prompts === 0 && messages.length > 0) prompts = 1;
  const fallbackId = baseName(fileName);
  return {
    provider: 'opencode',
    providerLabel: PROVIDER_LABELS.opencode,
    id: String(info.id ?? fallbackId),
    name: String(info.title ?? info.id ?? fallbackId),
    model: pickModel(modelCounts, model) || 'OpenCode',
    date,
    prompts,
    usage: usageFromEvents(events, null),
    events: condenseEvents(events),
  };
}

export function parseSessionFile(fileName: string, text: string): ParsedSession {
  if (!text || !text.trim()) throw new Error('empty file');
  const provider = detectProvider(text);
  if (!provider) {
    throw new Error('not a Claude Code, Codex or OpenCode session file');
  }

  const session =
    provider === 'claude-code'
      ? parseClaude(text, fileName)
      : provider === 'codex'
        ? parseCodex(text, fileName)
        : parseOpenCode(text, fileName);

  if (usageTotal(session.usage) <= 0) {
    throw new Error('no token usage found in this file');
  }
  return session;
}
