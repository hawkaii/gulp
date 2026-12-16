import { describe, expect, it } from 'vitest';
import { tokensToEstimate } from './estimate';
import { condenseEvents, detectProvider, parseSessionFile, sumEvents } from './session-parse';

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

describe('OpenCode 2.x flat export', () => {
  const flat = JSON.stringify({
    info: { id: 'ses_flat', time: { created: 1765800000000 } },
    messages: [
      { id: 'u1', type: 'user', text: 'hi' },
      {
        id: 'a1',
        type: 'assistant',
        model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
        tokens: { input: 1000, output: 100, reasoning: 50, cache: { read: 2000, write: 0 } },
      },
      { id: 'i1', type: 'idle' },
      { id: 'u2', type: 'user', text: 'again' },
      {
        id: 'a2',
        type: 'assistant',
        model: { id: 'deepseek-v4.1-flash', providerID: 'opencode-go' },
        tokens: { input: 500, output: 50, reasoning: 25, cache: { read: 1000, write: 10 } },
      },
    ],
  });

  it('parses flat message rows and their events', () => {
    const parsed = parseSessionFile('flat.json', flat);
    expect(parsed.provider).toBe('opencode');
    expect(parsed.model).toBe('opencode-go/deepseek-v4.1-flash');
    expect(parsed.prompts).toBe(2);
    expect(parsed.usage.freshInput).toBe(1500);
    expect(parsed.usage.output).toBe(150);
    expect(parsed.usage.thinking).toBe(75);
    expect(parsed.usage.cacheRead).toBe(3000);
    expect(parsed.usage.cacheWrite).toBe(10);
    expect(parsed.events).toHaveLength(2);
    expect(parsed.events[0].freshInput).toBe(1000);
    expect(parsed.events[1].freshInput).toBe(500);
  });
});

describe('per-prompt prompts', () => {
  it('keeps the user prompt text on each event', () => {
    const claude = parseSessionFile('session.jsonl', claudeJsonl);
    expect(claude.events[0].prompt).toBe('fix the nav');

    const custom = [
      { type: 'user', uuid: 'u1', message: { role: 'user', content: [{ type: 'text', text: 'hello prompt' }] } },
      {
        type: 'assistant',
        message: { id: 'a1', usage: { input_tokens: 5, output_tokens: 1 } },
      },
    ]
      .map((l) => JSON.stringify(l))
      .join('\n');
    expect(parseSessionFile('s.jsonl', custom).events[0].prompt).toBe('hello prompt');

    const codex = parseSessionFile('rollout-x.jsonl', codexJsonl);
    expect(codex.events[0].prompt).toBe('run the suite');

    const flatOpenCode = JSON.stringify({
      info: { id: 'ses_flat' },
      messages: [
        { id: 'u1', type: 'user', text: 'flat prompt' },
        {
          id: 'a1',
          type: 'assistant',
          model: { id: 'm', providerID: 'p' },
          tokens: { input: 10, output: 2, reasoning: 1, cache: { read: 0, write: 0 } },
        },
      ],
    });
    expect(parseSessionFile('session.json', flatOpenCode).events[0].prompt).toBe('flat prompt');
  });

  it('merges prompt text when condensing events', () => {
    const events = Array.from({ length: 20 }, (_, i) => ({
      freshInput: 10,
      cacheRead: 0,
      cacheWrite: 0,
      output: 1,
      thinking: 0,
      prompt: `p${i}`,
    }));
    const condensed = condenseEvents(events, 5);
    expect(condensed).toHaveLength(5);
    expect(condensed.map((e) => e.prompt).join(' ')).toContain('p0');
    expect(sumEvents(condensed).freshInput).toBe(200);
  });
});

describe('model selection', () => {
  it('picks the most-used model when the session switches', () => {
    const messages = [
      { id: 'u1', type: 'user', text: 'first' },
      {
        id: 'a1',
        type: 'assistant',
        model: { id: 'free-model', providerID: 'opencode' },
        tokens: { input: 10, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
      },
      ...Array.from({ length: 3 }, (_, i) => [
        { id: `u${i + 2}`, type: 'user', text: `next ${i}` },
        {
          id: `a${i + 2}`,
          type: 'assistant',
          model: { id: 'main-model', providerID: 'opencode-go' },
          tokens: { input: 10, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
        },
      ]).flat(),
    ];
    const parsed = parseSessionFile(
      'session.json',
      JSON.stringify({ info: { id: 'ses_switch' }, messages }),
    );
    expect(parsed.model).toBe('opencode-go/main-model');
  });
});

describe('per-prompt events', () => {
  it('events sum to the session totals for every provider', () => {
    for (const [name, text] of [
      ['session.jsonl', claudeJsonl],
      ['rollout-x.jsonl', codexJsonl],
      ['session.json', opencodeJson],
    ] as const) {
      const parsed = parseSessionFile(name, text);
      const sums = sumEvents(parsed.events);
      expect(sums.freshInput).toBe(parsed.usage.freshInput);
      expect(sums.cacheRead).toBe(parsed.usage.cacheRead);
      expect(sums.cacheWrite).toBe(parsed.usage.cacheWrite);
      expect(sums.output).toBe(parsed.usage.output);
      expect(sums.thinking).toBe(parsed.usage.thinking);
    }
  });

  it('groups Claude usage by user prompt', () => {
    const lines = [
      { type: 'user', uuid: 'u1', message: { role: 'user', content: 'one' } },
      {
        type: 'assistant',
        message: {
          id: 'a1',
          usage: { input_tokens: 10, cache_read_input_tokens: 20, output_tokens: 5 },
        },
      },
      { type: 'user', uuid: 'u2', message: { role: 'user', content: 'two' } },
      {
        type: 'assistant',
        message: {
          id: 'a2',
          usage: { input_tokens: 30, cache_read_input_tokens: 0, output_tokens: 7 },
        },
      },
    ]
      .map((l) => JSON.stringify(l))
      .join('\n');
    const parsed = parseSessionFile('events.jsonl', lines);
    expect(parsed.events).toHaveLength(2);
    expect(parsed.events[0].freshInput).toBe(10);
    expect(parsed.events[1].freshInput).toBe(30);
    expect(parsed.events[1].output).toBe(7);
  });

  it('condenses long sessions down to the cap', () => {
    const events = Array.from({ length: 1000 }, () => ({
      freshInput: 10,
      cacheRead: 0,
      cacheWrite: 0,
      output: 1,
      thinking: 0,
    }));
    const condensed = condenseEvents(events, 400);
    expect(condensed.length).toBeLessThanOrEqual(400);
    const totals = sumEvents(condensed);
    expect(totals.freshInput).toBe(10000);
    expect(totals.output).toBe(1000);
  });
});
