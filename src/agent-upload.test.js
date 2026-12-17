import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const script = resolve(process.cwd(), 'packages/gulp-upload/upload.mjs');
let dir = '';

function line(rows) {
  return `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`;
}

function dryRun(args) {
  const out = execFileSync(process.execPath, [script, ...args, '--dry-run'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(out);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'gulp-upload-test-'));
  writeFileSync(
    join(dir, 'claude.jsonl'),
    line([
      { type: 'user', uuid: 'u1', message: { role: 'user', content: 'fix the nav' } },
      {
        type: 'assistant',
        message: {
          id: 'a1',
          role: 'assistant',
          model: 'claude-sonnet-5-5',
          usage: { input_tokens: 100, cache_read_input_tokens: 400, output_tokens: 30 },
        },
      },
      { type: 'user', uuid: 'u2', message: { role: 'user', content: [{ type: 'text', text: 'add tests' }] } },
      {
        type: 'assistant',
        message: {
          id: 'a2',
          role: 'assistant',
          model: 'claude-sonnet-5-5',
          usage: { input_tokens: 200, output_tokens: 10 },
        },
      },
    ]),
  );
  writeFileSync(
    join(dir, 'codex.jsonl'),
    line([
      { type: 'session_meta', payload: { id: 'codex-demo' } },
      { type: 'turn_context', payload: { model: 'gpt-5-codex' } },
      { type: 'event_msg', payload: { type: 'user_message', message: 'add tests' } },
      {
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: { total_token_usage: { input_tokens: 1000, cached_input_tokens: 600, output_tokens: 200 } },
        },
      },
      { type: 'event_msg', payload: { type: 'user_message', message: 'run the suite' } },
      {
        type: 'event_msg',
        payload: {
          type: 'token_count',
          info: { total_token_usage: { input_tokens: 1200, cached_input_tokens: 700, output_tokens: 250 } },
        },
      },
    ]),
  );
  writeFileSync(
    join(dir, 'opencode.json'),
    JSON.stringify({
      info: { id: 'ses_demo' },
      messages: [
        { id: 'u1', type: 'user', text: 'build a page' },
        {
          id: 'a1',
          type: 'assistant',
          model: { id: 'free-model', providerID: 'opencode' },
          tokens: { input: 400, output: 120, reasoning: 300, cache: { read: 800, write: 100 } },
        },
        { id: 'u2', type: 'user', text: 'fix the footer' },
        {
          id: 'a2',
          type: 'assistant',
          model: { id: 'main-model', providerID: 'opencode-go' },
          tokens: { input: 100, output: 50, reasoning: 20, cache: { read: 0, write: 0 } },
        },
        {
          id: 'a3',
          type: 'assistant',
          model: { id: 'main-model', providerID: 'opencode-go' },
          tokens: { input: 50, output: 10, reasoning: 5, cache: { read: 200, write: 0 } },
        },
      ],
    }),
  );
});

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('Node upload CLI', () => {
  it('parses Claude Code JSONL and prompt text', () => {
    const data = dryRun(['--provider', 'claude-code', '--path', join(dir, 'claude.jsonl')]);
    expect(data.provider).toBe('claude-code');
    expect(data.model).toBe('claude-sonnet-5-5');
    expect(data.prompts).toBe(2);
    expect(data.events.map((e) => e.prompt)).toEqual(['fix the nav', 'add tests']);
    expect(data.events[0].freshInput).toBe(100);
  });

  it('parses Codex rollout deltas', () => {
    const data = dryRun(['--provider', 'codex', '--path', join(dir, 'codex.jsonl')]);
    expect(data.provider).toBe('codex');
    expect(data.model).toBe('gpt-5-codex');
    expect(data.events.map((e) => e.prompt)).toEqual(['add tests', 'run the suite']);
    expect(data.events[0].freshInput).toBe(400);
    expect(data.events[1].freshInput).toBe(100);
  });

  it('parses OpenCode export and picks the most-used model', () => {
    const data = dryRun(['--path', join(dir, 'opencode.json')]);
    expect(data.provider).toBe('opencode');
    expect(data.model).toBe('opencode-go/main-model');
    expect(data.events.map((e) => e.prompt)).toEqual(['build a page', 'fix the footer']);
    expect(data.events[1].freshInput).toBe(150);
  });
});
