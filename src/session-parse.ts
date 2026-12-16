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

export type ParsedSession = {
  provider: SessionProvider;
  providerLabel: string;
  id: string;
  name: string;
  model: string;
  date: string;
  prompts: number;
  usage: SessionUsage;
};

const PROVIDER_LABELS: Record<SessionProvider, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
};

const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;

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

function emptyUsage(): SessionUsage {
  return {
    freshInput: 0,
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    thinking: 0,
    reasoningIncluded: null,
  };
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

function parseClaude(text: string, fileName: string): ParsedSession {
  const entries = parseLines(text) as Array<Record<string, any>>;
  const seenAssistant = new Set<string>();
  const seenPrompt = new Set<string>();
  const usage = emptyUsage();
  let model = '';
  let date = '';
  let sessionId = '';
  let cwd = '';
  let prompts = 0;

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
        }
      }
    }

    if (entry.type === 'assistant' && entry.message) {
      const u = entry.message.usage;
      if (!u || typeof u !== 'object') return;
      const key = String(
        entry.message.id ?? entry.requestId ?? entry.uuid ?? index,
      );
      if (seenAssistant.has(key)) return;
      seenAssistant.add(key);
      if (!model && entry.message.model) model = String(entry.message.model);
      usage.freshInput += num(u.input_tokens);
      usage.cacheRead += num(u.cache_read_input_tokens);
      usage.cacheWrite += num(u.cache_creation_input_tokens);
      usage.output += num(u.output_tokens);
    }
  });

  if (prompts === 0 && seenAssistant.size > 0) prompts = 1;
  const fallbackId = baseName(fileName);
  return {
    provider: 'claude-code',
    providerLabel: PROVIDER_LABELS['claude-code'],
    id: sessionId || fallbackId,
    name: cwd ? basename(cwd) : fallbackId,
    model: model || 'Claude Code',
    date,
    prompts,
    usage,
  };
}

function parseCodex(text: string, fileName: string): ParsedSession {
  const entries = parseLines(text) as Array<Record<string, any>>;
  let sessionId = '';
  let model = '';
  let date = '';
  let cwd = '';
  let prompts = 0;
  const seenPrompts = new Set<string>();

  let cumulative: Record<string, any> | null = null;
  const summed = { input: 0, cached: 0, output: 0, reasoning: 0 };
  let sawLast = false;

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
    if (!model && payload && (type === 'turn_context' || type === 'session_meta') && payload.model) {
      model = String(payload.model);
    }

    if (type === 'event_msg' && payload) {
      if (payload.type === 'user_message') {
        const key = String(payload.client_id ?? payload.id ?? index);
        if (!seenPrompts.has(key)) {
          seenPrompts.add(key);
          prompts += 1;
        }
      }
      if (payload.type === 'token_count' && payload.info) {
        const info = payload.info;
        if (info.total_token_usage && typeof info.total_token_usage === 'object') {
          cumulative = info.total_token_usage;
        } else if (info.last_token_usage && typeof info.last_token_usage === 'object') {
          sawLast = true;
          const last = info.last_token_usage;
          summed.input += num(last.input_tokens);
          summed.cached += num(last.cached_input_tokens);
          summed.output += num(last.output_tokens);
          summed.reasoning += num(last.reasoning_output_tokens);
        }
      }
    }
  });

  const source = cumulative ?? (sawLast ? {
    input_tokens: summed.input,
    cached_input_tokens: summed.cached,
    output_tokens: summed.output,
    reasoning_output_tokens: summed.reasoning,
  } : null);

  const input = num(source?.input_tokens);
  const cached = num(source?.cached_input_tokens);
  const output = num(source?.output_tokens);
  const reasoning = num(source?.reasoning_output_tokens);

  const usage: SessionUsage = {
    freshInput: Math.max(0, input - cached),
    cacheRead: cached,
    cacheWrite: 0,
    output,
    thinking: 0,
    reasoningIncluded: reasoning > 0 ? reasoning : null,
  };

  if (prompts === 0 && source) prompts = 1;
  const fallbackId = baseName(fileName);
  return {
    provider: 'codex',
    providerLabel: PROVIDER_LABELS.codex,
    id: sessionId || fallbackId,
    name: cwd ? basename(cwd) : sessionId || fallbackId,
    model: model || 'Codex',
    date,
    prompts,
    usage,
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
  const usage = emptyUsage();
  const seen = new Set<string>();
  let prompts = 0;
  let model = '';
  let date = isoDate(info.time?.created ?? info.time?.updated ?? '');

  messages.forEach((msg, index) => {
    const mi = (msg?.info && typeof msg.info === 'object' ? msg.info : msg) as Record<string, any>;
    if (!mi || typeof mi !== 'object') return;
    if (!date && mi.time?.created) date = isoDate(mi.time.created);

    if (mi.role === 'user') {
      prompts += 1;
      return;
    }
    if (mi.role !== 'assistant') return;

    const key = String(mi.id ?? index);
    if (seen.has(key)) return;
    seen.add(key);

    const tokens = mi.tokens;
    if (tokens && typeof tokens === 'object') {
      usage.freshInput += num(tokens.input);
      usage.output += num(tokens.output);
      usage.thinking += num(tokens.reasoning);
      usage.cacheRead += num(tokens.cache?.read);
      usage.cacheWrite += num(tokens.cache?.write);
    }
    if (!model) {
      const provider = mi.providerID ?? info.providerID;
      const id = mi.modelID ?? info.modelID;
      model = [provider, id].filter(Boolean).join('/');
    }
  });

  if (prompts === 0 && messages.length > 0) prompts = 1;
  const fallbackId = baseName(fileName);
  return {
    provider: 'opencode',
    providerLabel: PROVIDER_LABELS.opencode,
    id: String(info.id ?? fallbackId),
    name: String(info.title ?? info.id ?? fallbackId),
    model: model || 'OpenCode',
    date,
    prompts,
    usage,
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
