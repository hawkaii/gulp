import { describe, expect, it } from 'vitest';
import { classifyTask, compareWater, estimatePrompt, formatMl } from './estimate';
import { DEFAULT_MODEL_ID, getModel } from './models';

const astra = getModel(DEFAULT_MODEL_ID);

describe('task classification', () => {
  it('separates simple questions, small builds and build jobs', () => {
    expect(classifyTask('What is a president?')).toBe('quick');
    expect(
      classifyTask(
        'Make a website where the president is running from the supporters like a game to prevent love bombed',
      ),
    ).toBe('build');
    expect(
      classifyTask('Build a full-stack dashboard with auth, a database, tests and payments'),
    ).toBe('agentic');
  });

  it('recognises code, writing and research prompts', () => {
    expect(classifyTask('write a python script that sorts my csv files')).toBe('code');
    expect(classifyTask('write a short story about a robot')).toBe('creative');
    expect(classifyTask('curl the API and compare the results')).toBe('research');
    expect(classifyTask('explain why the sky is blue')).toBe('explain');
  });
});

describe('estimatePrompt', () => {
  it('bills a simple question as roughly one median query', () => {
    const e = estimatePrompt('What is a president?', astra, 'auto');
    expect(e.task).toBe('quick');
    expect(e.effortChoice).toBe('auto');
    expect(e.effortUsed).toBe('low');
    expect(e.waterMl).toBeGreaterThan(0.5);
    expect(e.waterMl).toBeLessThan(1.2);
    expect(e.drops).toBeGreaterThanOrEqual(6);
  });

  it('bills a plain website prompt as a small build', () => {
    const e = estimatePrompt(
      'Make a website where the president is running from the supporters like a game to prevent love bombed',
      astra,
      'auto',
    );
    expect(e.task).toBe('build');
    expect(e.effortUsed).toBe('medium');
    expect(e.stepCount).toBe(3);
    expect(e.waterMl).toBeGreaterThan(2.5);
    expect(e.waterMl).toBeLessThan(5);
  });

  it('bills a detailed multi-part build as a long job', () => {
    const e = estimatePrompt(
      'Build a full-stack dashboard with auth, a database, tests and payments',
      astra,
      'auto',
    );
    expect(e.task).toBe('agentic');
    expect(e.effortUsed).toBe('high');
    expect(e.stepCount).toBe(10);
    expect(e.waterMl).toBeGreaterThan(10);
    expect(e.waterMl).toBeLessThan(16);
  });

  it('build jobs cost much more than a simple question', () => {
    const small = estimatePrompt('What is a president?', astra, 'auto');
    const site = estimatePrompt(
      'Make a website game where the president runs from supporters',
      astra,
      'auto',
    );
    const job = estimatePrompt(
      'Build a full-stack dashboard with auth, a database, tests and payments',
      astra,
      'auto',
    );
    expect(site.waterMl).toBeGreaterThan(small.waterMl * 3);
    expect(site.waterMl).toBeLessThan(small.waterMl * 6);
    expect(job.waterMl).toBeGreaterThan(small.waterMl * 10);
  });

  it('effort changes tokens, not the number of steps', () => {
    const auto = estimatePrompt('build a dashboard with auth and tests', astra, 'auto');
    const max = estimatePrompt('build a dashboard with auth and tests', astra, 'max');
    expect(max.stepCount).toBe(auto.stepCount);
    expect(max.thinkingTokens).toBeGreaterThan(auto.thinkingTokens);
  });

  it('higher effort spends more thinking tokens and water', () => {
    const auto = estimatePrompt('write a python script to sort a csv', astra, 'auto');
    const max = estimatePrompt('write a python script to sort a csv', astra, 'max');
    expect(max.thinkingTokens).toBeGreaterThan(auto.thinkingTokens);
    expect(max.waterMl).toBeGreaterThan(auto.waterMl);
  });

  it('adds image and video costs when asked', () => {
    const plain = estimatePrompt('what is a president', astra, 'auto');
    const image = estimatePrompt('make a logo for my bakery', astra, 'auto');
    const video = estimatePrompt('make an 8 second video of a cat', astra, 'auto');
    expect(image.addOns.some((a) => a.kind === 'image')).toBe(true);
    expect(video.addOns.some((a) => a.kind === 'video')).toBe(true);
    expect(image.waterMl).toBeGreaterThan(plain.waterMl + 2);
    expect(video.waterMl).toBeGreaterThan(plain.waterMl + 100);
  });

  it('uses cheaper API prices for cheaper models', () => {
    const prompt = 'explain how rain forms';
    const terra = getModel('openai/gpt-6.1-terra');
    const luna = getModel('openai/gpt-6-luna');
    const a = estimatePrompt(prompt, astra, 'medium');
    const b = estimatePrompt(prompt, terra, 'medium');
    const c = estimatePrompt(prompt, luna, 'medium');
    expect(a.apiUsd).toBeGreaterThan(b.apiUsd);
    expect(b.apiUsd).toBeGreaterThan(c.apiUsd);
  });

  it('splits water across drops exactly and formats numbers', () => {
    const e = estimatePrompt('write a python script to sort a csv', astra, 'auto');
    expect(e.dropMl * e.drops).toBeCloseTo(e.waterMl, 8);
    expect(formatMl(0)).toBe('0.00');
    expect(formatMl(0.052)).toBe('0.052');
    expect(formatMl(0.912)).toBe('0.91');
    expect(compareWater(0.9)).toContain('fifth of a teaspoon');
  });
});
