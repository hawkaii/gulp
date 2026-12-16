import { describe, expect, it } from 'vitest';
import { tokensToEstimate } from './estimate';
import { detectProvider, parseSessionFile } from './session-parse';

const claudeJsonl = [
  JSON.stringify({
    type: 'user',
    uuid: 'u1',
    sessionId: 'claude-session',
    cwd: '/home/me/code/my-site',
    timestamp: '2026-12-15T10:00:00.000Z',
    message: { role: 'user', content: 'fix the nav' },
  }),
  JSON.stringify({
    type: 'assistant',
    uuid: 'a1',
    timestamp: '2026-12-15T10:00:05.000Z',
    message: {
      id: 'msg_1',
      role: 'assistant',
      model: 'claude-sonnet-5-5',
      usage: {
        input_tokens: 100,
        cache_creation_input_tokens: 50,
        cache_read_input_tokens: 400,
        output_tokens: 30,
      },
    },
  }),
  // same assistant message repeated by streaming
  JSON.stringify({
    type: 'assistant',
    uuid: 'a1b',
    timestamp: '2026-12-15T10:00:06.000Z',
    message: {
      id: 'msg_1',
      role: 'assistant',
      model: 'claude-sonnet-5-5',
      usage: {
        input_tokens: 100,
        cache_creation_input_tokens: 50,
        cache_read_input_tokens: 400,
        output_tokens: 30,
      },
    },
  }),
  JSON.stringify({
    type: 'assistant',
    uuid: 'a2',
    timestamp: '2026-12-15T10:00:12.000Z',
    message: {
      id: 'msg_2',
      role: 'assistant',
      model: 'claude-sonnet-5-5',
      usage: {
        input_tokens: 200,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 100,
        output_tokens: 10,
      },
    },
  }),
  // tool result row is not a user prompt
  JSON.stringify({
    type: 'user',
    uuid: 'u2',
    message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] },
  }),
].join('\n');

const codexJsonl = [
  JSON.stringify({
    timestamp: '2026-12-15T09:00:00.000Z',
    type: 'session_meta',
    payload: { id: 'codex-session', cwd: '/home/me/code/api', timestamp: '2026-12-15T09:00:00.000Z' },
  }),
  JSON.stringify({
    type: 'turn_context',
    payload: { model: 'gpt-5-codex' },
  }),
  JSON.stringify({
    type: 'event_msg',
    payload: { type: 'user_message', message: 'add tests' },
  }),
  JSON.stringify({
    type: 'event_msg',
    payload: { type: 'user_message', message: 'run the suite' },
  }),
  JSON.stringify({
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: {
        total_token_usage: {
          input_tokens: 1000,
          cached_input_tokens: 600,
          output_tokens: 200,
          reasoning_output_tokens: 80,
        },
      },
    },
  }),
  JSON.stringify({
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: {
        total_token_usage: {
          input_tokens: 1200,
          cached_input_tokens: 700,
          output_tokens: 250,
          reasoning_output_tokens: 90,
        },
      },
    },
  }),
].join('\n');

const opencodeJson = JSON.stringify({
  info: { id: 'ses_abc', title: 'Refactor app', time: { created: 1765800000000 } },
  messages: [
    { info: { id: 'm1', role: 'user' }, parts: [] },
    {
      info: {
        id: 'm2',
        role: 'assistant',
        providerID: 'anthropic',
        modelID: 'claude-sonnet',
        tokens: {
          input: 400,
          output: 120,
          reasoning: 300,
          cache: { read: 800, write: 100 },
        },
      },
      parts: [],
    },
    {
      info: {
        id: 'm3',
        role: 'assistant',
        tokens: { input: 100, output: 50, reasoning: 20, cache: { read: 0, write: 0 } },
      },
      parts: [],
    },
    { info: { id: 'm4', role: 'user' }, parts: [] },
  ],
});

describe('session provider detection', () => {
  it('detects all three formats', () => {
    expect(detectProvider(claudeJsonl)).toBe('claude-code');
    expect(detectProvider(codexJsonl)).toBe('codex');
    expect(detectProvider(opencodeJson)).toBe('opencode');
    expect(detectProvider('hello world')).toBeNull();
  });

  it('rejects unknown files', () => {
    expect(() => parseSessionFile('notes.txt', 'just some text')).toThrow(/Claude Code/);
    expect(() => parseSessionFile('empty.jsonl', '')).toThrow(/empty/);
  });

  it('rejects a structure with no token usage', () => {
    const emptyClaude = JSON.stringify({
      type: 'user',
      uuid: 'u1',
      message: { role: 'user', content: 'hi' },
    });
    expect(() => parseSessionFile('empty-session.jsonl', emptyClaude)).toThrow(/no token usage/);
  });
});

describe('Claude Code session parsing', () => {
  const session = parseSessionFile('session.jsonl', claudeJsonl);

  it('reads the profile and dedupes assistant rows', () => {
    expect(session.providerLabel).toBe('Claude Code');
    expect(session.model).toBe('claude-sonnet-5-5');
    expect(session.name).toBe('my-site');
    expect(session.date).toBe('2026-12-15');
    expect(session.prompts).toBe(1);
  });

  it('sums tokens with thinking inside output', () => {
    expect(session.usage).toEqual({
      freshInput: 300,
      cacheRead: 500,
      cacheWrite: 50,
      output: 40,
      thinking: 0,
      reasoningIncluded: null,
    });
  });
});

describe('Codex session parsing', () => {
  const session = parseSessionFile('rollout-2026-12-15.jsonl', codexJsonl);

  it('reads the profile and prompt count', () => {
    expect(session.providerLabel).toBe('Codex');
    expect(session.id).toBe('codex-session');
    expect(session.model).toBe('gpt-5-codex');
    expect(session.name).toBe('api');
    expect(session.date).toBe('2026-12-15');
    expect(session.prompts).toBe(2);
  });

  it('uses cumulative totals and keeps cached input separate', () => {
    expect(session.usage.freshInput).toBe(500);
    expect(session.usage.cacheRead).toBe(700);
    expect(session.usage.cacheWrite).toBe(0);
    expect(session.usage.output).toBe(250);
    expect(session.usage.thinking).toBe(0);
    expect(session.usage.reasoningIncluded).toBe(90);
  });

  it('falls back to summing last_token_usage when no totals exist', () => {
    const lines = [
      { type: 'session_meta', payload: { id: 's2' } },
      {
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: { last_token_usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 10 } },
        },
      },
      {
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: { last_token_usage: { input_tokens: 50, cached_input_tokens: 0, output_tokens: 20 } },
        },
      },
    ]
      .map((l) => JSON.stringify(l))
      .join('\n');
    const parsed = parseSessionFile('rollout-x.jsonl', lines);
    expect(parsed.usage.freshInput).toBe(110);
    expect(parsed.usage.cacheRead).toBe(40);
    expect(parsed.usage.output).toBe(30);
  });
});

describe('OpenCode session parsing', () => {
  const session = parseSessionFile('session.json', opencodeJson);

  it('reads the export info', () => {
    expect(session.providerLabel).toBe('OpenCode');
    expect(session.id).toBe('ses_abc');
    expect(session.name).toBe('Refactor app');
    expect(session.model).toBe('anthropic/claude-sonnet');
    expect(session.date).toBe('2025-12-15');
    expect(session.prompts).toBe(2);
  });

  it('adds reasoning separately and counts cache write', () => {
    expect(session.usage).toEqual({
      freshInput: 500,
      cacheRead: 800,
      cacheWrite: 100,
      output: 170,
      thinking: 320,
      reasoningIncluded: null,
    });
  });
});

describe('token to water math', () => {
  it('maps 1,210 fresh tokens to the anchor', () => {
    const water = tokensToEstimate({
      freshInput: 1210,
      cacheRead: 0,
      cacheWrite: 0,
      output: 0,
      thinking: 0,
    });
    expect(water.wh).toBeCloseTo(0.33, 6);
    expect(water.waterMl).toBeCloseTo(0.912, 6);
    expect(water.co2G).toBeCloseTo(0.15, 6);
  });

  it('discounts cache reads by default and can count them full', () => {
    const tokens = {
      freshInput: 0,
      cacheRead: 4000,
      cacheWrite: 0,
      output: 0,
      thinking: 0,
    };
    const discounted = tokensToEstimate(tokens);
    const full = tokensToEstimate(tokens, 1);
    expect(discounted.activeTokens).toBe(1000);
    expect(full.activeTokens).toBe(4000);
    expect(full.waterMl).toBeGreaterThan(discounted.waterMl * 3.9);
  });

  it('counts budget from a full Claude session', () => {
    const session = parseSessionFile('session.jsonl', claudeJsonl);
    const water = tokensToEstimate(session.usage);
    expect(water.activeTokens).toBe(515);
    expect(water.waterMl).toBeGreaterThan(0.38);
    expect(water.waterMl).toBeLessThan(0.4);
  });
});
