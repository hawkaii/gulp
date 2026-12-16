import { countTokens } from 'gpt-tokenizer/model/gpt-4o';
import type { Effort, ModelInfo } from './models';

/**
 * Rough water, power and CO2 estimate for one prompt on one model.
 *
 * Anchor: OpenAI's July 2026 median query (0.33 Wh, 0.91 mL grid water,
 * 0.002 mL on-site water, 0.15 g CO2e) is treated as about 1,210 active tokens.
 * Active tokens = uncached input + thinking + answer tokens.
 * These are estimates, not measurements.
 */
export const ANCHOR = {
  tokens: 1210,
  wh: 0.33,
  gridMl: 0.91,
  onsiteMl: 0.002,
  co2G: 0.15,
} as const;

/** Rough hidden system/tool context added to every request. */
export const HIDDEN_TOKENS = 960;
export const DROP_ML = 0.05;

const WH_PER_TOKEN = ANCHOR.wh / ANCHOR.tokens;
const GRID_ML_PER_TOKEN = ANCHOR.gridMl / ANCHOR.tokens;
const ONSITE_ML_PER_TOKEN = ANCHOR.onsiteMl / ANCHOR.tokens;
const CO2_PER_TOKEN = ANCHOR.co2G / ANCHOR.tokens;

const GRID_ML_PER_WH = ANCHOR.gridMl / ANCHOR.wh;
const CO2_PER_WH = ANCHOR.co2G / ANCHOR.wh;

/** Default discount for cached input tokens. A cache read costs much less compute. */
export const CACHE_READ_FACTOR = 0.25;

export type TokenTotals = {
  freshInput: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  thinking: number;
};

export type TokenWater = {
  activeTokens: number;
  wh: number;
  gridMl: number;
  onsiteMl: number;
  waterMl: number;
  co2G: number;
};

/** Estimate water, power and CO2 from raw session token totals. */
export function tokensToEstimate(
  tokens: TokenTotals,
  cacheReadFactor: number = CACHE_READ_FACTOR,
): TokenWater {
  const active =
    Math.max(0, tokens.freshInput) +
    Math.max(0, tokens.cacheWrite) +
    Math.max(0, tokens.cacheRead) * cacheReadFactor +
    Math.max(0, tokens.output) +
    Math.max(0, tokens.thinking);
  const wh = active * WH_PER_TOKEN;
  const gridMl = active * GRID_ML_PER_TOKEN;
  const onsiteMl = active * ONSITE_ML_PER_TOKEN;
  return {
    activeTokens: Math.round(active),
    wh,
    gridMl,
    onsiteMl,
    waterMl: gridMl + onsiteMl,
    co2G: active * CO2_PER_TOKEN,
  };
}

export type TaskKind = 'quick' | 'explain' | 'creative' | 'code' | 'research' | 'build' | 'agentic';

type TaskProfile = {
  label: string;
  answer: number;
  thinking: number;
  steps: number;
  freshPerStep: number;
  autoEffort: Effort;
};

const PROFILES: Record<TaskKind, TaskProfile> = {
  quick: {
    label: 'quick answer',
    answer: 180,
    thinking: 40,
    steps: 0,
    freshPerStep: 0,
    autoEffort: 'low',
  },
  explain: {
    label: 'explanation',
    answer: 520,
    thinking: 260,
    steps: 0,
    freshPerStep: 0,
    autoEffort: 'medium',
  },
  creative: {
    label: 'writing',
    answer: 820,
    thinking: 320,
    steps: 0,
    freshPerStep: 0,
    autoEffort: 'medium',
  },
  code: {
    label: 'code task',
    answer: 900,
    thinking: 900,
    steps: 1,
    freshPerStep: 450,
    autoEffort: 'medium',
  },
  research: {
    label: 'research / tools',
    answer: 1400,
    thinking: 2600,
    steps: 7,
    freshPerStep: 700,
    autoEffort: 'high',
  },
  build: {
    label: 'site build',
    answer: 1400,
    thinking: 900,
    steps: 3,
    freshPerStep: 500,
    autoEffort: 'medium',
  },
  agentic: {
    label: 'build job',
    answer: 2500,
    thinking: 3500,
    steps: 10,
    freshPerStep: 600,
    autoEffort: 'high',
  },
};

/** Effort changes how much the model thinks and writes, not how many steps the job takes. */
const EFFORT_SCALE: Record<Effort, { answer: number; thinking: number }> = {
  none: { answer: 0.5, thinking: 0 },
  low: { answer: 0.6, thinking: 0.25 },
  medium: { answer: 1, thinking: 1 },
  high: { answer: 1.8, thinking: 1.8 },
  xhigh: { answer: 2.5, thinking: 2.5 },
  max: { answer: 5.6, thinking: 5.6 },
};

const EFFORT_RANK: Record<Effort, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  xhigh: 4,
  max: 5,
};

export type AddOn = {
  kind: 'image' | 'video';
  label: string;
  wh: number;
  waterMl: number;
  co2G: number;
};

export type Estimate = {
  prompt: string;
  model: ModelInfo;
  task: TaskKind;
  taskLabel: string;
  effortChoice: 'auto' | Effort;
  effortUsed: Effort;
  typedTokens: number;
  hiddenTokens: number;
  inputTokens: number;
  thinkingTokens: number;
  answerTokens: number;
  stepCount: number;
  activeTokens: number;
  wh: number;
  gridMl: number;
  onsiteMl: number;
  addonMl: number;
  waterMl: number;
  co2G: number;
  drops: number;
  dropMl: number;
  factor: number;
  multLabel: string;
  compare: string;
  rangeLowMl: number;
  rangeHighMl: number;
  apiUsd: number;
  addOns: AddOn[];
};

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function classifyTask(prompt: string): TaskKind {
  const t = prompt.toLowerCase();
  const buildVerb = /\b(make|build|create|develop|design|code|program|scaffold|write)\b/;
  const artifact =
    /\b(website|web ?app|web ?site|site|landing page|game|video game|app|application|dashboard|chrome extension|extension|clone|full[- ]?stack|platform|web tool|tool)\b/;
  const heavy = /\b(refactor|debug|deploy|migrate|rewrite|integrate|port)\b/;
  const complexity =
    /\b(auth|authentication|login|sign[- ]?up|sign[- ]?in|database|postgres|sql|backend|api|endpoint|tests?|testing|payments?|stripe|realtime|websocket|multi[- ]?page|admin|cms|upload|search|full[- ]?stack|integrat\w*)\b/g;

  if (heavy.test(t)) return 'agentic';
  if (buildVerb.test(t) && artifact.test(t)) {
    const parts = new Set(t.match(complexity) ?? []);
    return parts.size >= 2 ? 'agentic' : 'build';
  }
  if (
    /\b(research|compare|comparison|investigate|analy[sz]e|market|sources|cite|survey|scrape|curl|browse|search the web|find out|look up|report on)\b/.test(
      t,
    )
  ) {
    return 'research';
  }
  if (
    /\b(code|python|javascript|typescript|sql|regex|function|script|snippet|algorithm|component|html|css|react|api endpoint|class)\b/.test(
      t,
    )
  ) {
    return 'code';
  }
  if (
    /\b(story|poem|essay|article|blog|song|lyrics|email|letter|tweet|thread|caption|tagline|speech|screenplay)\b/.test(
      t,
    )
  ) {
    return 'creative';
  }
  if (/\b(explain|why|how|difference|guide|tutorial|summari[sz]e|summary|steps|meaning|works)\b/.test(t)) {
    return 'explain';
  }
  return 'quick';
}

function detectAddOns(prompt: string): AddOn[] {
  const t = prompt.toLowerCase();
  const addOns: AddOn[] = [];

  const imageNoun = /\b(image|picture|photo|illustration|logo|poster|icon|banner|drawing)\b/;
  const imageVerb = /\b(generate|create|make|draw|design|paint|render|illustrate|need|want)\b/;
  if (imageNoun.test(t) && (imageVerb.test(t) || /\b(draw|illustrate|render)\b/.test(t))) {
    const countMatch = t.match(/\b(\d+)\s+(?:images?|pictures?|logos?|posters?|icons?)\b/);
    const count = countMatch ? clamp(parseInt(countMatch[1], 10), 1, 4) : 1;
    const wh = 1.5 * count;
    addOns.push({
      kind: 'image',
      label: count === 1 ? '1 image' : `${count} images`,
      wh,
      waterMl: wh * GRID_ML_PER_WH,
      co2G: wh * CO2_PER_WH,
    });
  }

  const videoNoun = /\b(video|animation|animate|clip|reel|film|motion graphic)\b/;
  const videoVerb = /\b(generate|create|make|render|animate|produce|film)\b/;
  if (videoNoun.test(t) && (videoVerb.test(t) || /\banimate\b/.test(t))) {
    const secMatch = t.match(/\b(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/);
    const seconds = secMatch ? clamp(parseFloat(secMatch[1]), 2, 20) : 8;
    const hd = /\b1080p?\b/.test(t);
    const wh = 90 * Math.pow(seconds / 8, 1.5) * (hd ? 2 : 1);
    addOns.push({
      kind: 'video',
      label: `${seconds % 1 === 0 ? seconds.toFixed(0) : seconds.toFixed(1)}s ${hd ? '1080p' : '720p'} video`,
      wh,
      waterMl: wh * GRID_ML_PER_WH,
      co2G: wh * CO2_PER_WH,
    });
  }

  return addOns;
}

export function resolveEffort(
  model: ModelInfo,
  choice: 'auto' | Effort,
  autoSuggested: Effort,
): Effort {
  const allowed = model.efforts;
  if (!allowed || allowed.length === 0) return 'none';
  const wanted = choice === 'auto' ? autoSuggested : choice;
  if (allowed.includes(wanted)) return wanted;
  const wantedRank = EFFORT_RANK[wanted];
  let best = allowed[0];
  let bestDist = Infinity;
  for (const effort of allowed) {
    const dist = Math.abs(EFFORT_RANK[effort] - wantedRank);
    if (dist < bestDist) {
      best = effort;
      bestDist = dist;
    }
  }
  return best;
}

export function countInputTokens(prompt: string): number {
  try {
    return countTokens(prompt);
  } catch {
    return Math.max(1, Math.ceil(prompt.length / 4));
  }
}

export function compareWater(ml: number): string {
  if (ml < 0.35) return 'about one sesame seed of water.';
  if (ml < 2.5) return 'about a fifth of a teaspoon.';
  if (ml < 60) return `about ${(ml / 4.93).toFixed(1)} teaspoons.`;
  if (ml < 1000) return `about ${(ml / 240).toFixed(2)} cups.`;
  return `about ${(ml / 1000).toFixed(2)} litres.`;
}

function estimateApiUsd(
  model: ModelInfo,
  inputTokens: number,
  outputTokens: number,
): number {
  const lc = model.longContext;
  const useLong = lc !== undefined && inputTokens > lc.threshold;
  const inputPrice = useLong && lc ? lc.inputPrice : model.inputPrice;
  const outputPrice = useLong && lc ? lc.outputPrice : model.outputPrice;
  return (inputTokens / 1e6) * inputPrice + (outputTokens / 1e6) * outputPrice;
}

export function estimatePrompt(
  rawPrompt: string,
  model: ModelInfo,
  effortChoice: 'auto' | Effort = 'auto',
): Estimate {
  const prompt = rawPrompt.trim();
  const task = classifyTask(prompt);
  const profile = PROFILES[task];
  const autoSuggested = profile.autoEffort;
  const effortUsed = resolveEffort(model, effortChoice, autoSuggested);
  const scale =
    model.efforts && model.efforts.length > 0 && effortUsed !== 'none'
      ? EFFORT_SCALE[effortUsed]
      : effortUsed === 'none'
        ? EFFORT_SCALE.none
        : { answer: 1, thinking: 0 };

  const typedTokens = countInputTokens(prompt);
  const hiddenTokens = HIDDEN_TOKENS;
  const inputTokens = hiddenTokens + typedTokens;
  const thinkingTokens =
    model.efforts && model.efforts.length > 0
      ? Math.round(profile.thinking * (effortUsed === 'none' ? 0 : scale.thinking))
      : 0;
  const answerTokens = Math.max(20, Math.round(profile.answer * scale.answer));
  const stepCount = profile.steps;
  const freshInputTokens = stepCount * profile.freshPerStep;
  const activeTokens = inputTokens + freshInputTokens + thinkingTokens + answerTokens;

  const addOns = detectAddOns(prompt);
  const addOnWh = addOns.reduce((sum, a) => sum + a.wh, 0);
  const addonMl = addOns.reduce((sum, a) => sum + a.waterMl, 0);

  const wh = activeTokens * WH_PER_TOKEN + addOnWh;
  const gridMl = activeTokens * GRID_ML_PER_TOKEN + addonMl;
  const onsiteMl = activeTokens * ONSITE_ML_PER_TOKEN;
  const co2G = activeTokens * CO2_PER_TOKEN + addOns.reduce((sum, a) => sum + a.co2G, 0);
  const waterMl = gridMl + onsiteMl;
  const drops = clamp(Math.round(waterMl / DROP_ML), 6, 72);
  const dropMl = waterMl / drops;
  const factor = activeTokens / ANCHOR.tokens;
  const multLabel =
    factor < 1.08
      ? '1× median query'
      : factor < 10
        ? `${factor.toFixed(1)}× median query`
        : `${Math.round(factor)}× median query`;
  const spread =
    task === 'agentic' || task === 'research' ? [0.55, 1.75] : [0.7, 1.4];

  return {
    prompt,
    model,
    task,
    taskLabel: profile.label,
    effortChoice,
    effortUsed,
    typedTokens,
    hiddenTokens,
    inputTokens,
    thinkingTokens,
    answerTokens,
    stepCount,
    activeTokens,
    wh,
    gridMl,
    onsiteMl,
    addonMl,
    waterMl,
    co2G,
    drops,
    dropMl,
    factor,
    multLabel,
    compare: compareWater(waterMl),
    rangeLowMl: waterMl * spread[0],
    rangeHighMl: waterMl * spread[1],
    apiUsd: estimateApiUsd(model, inputTokens, answerTokens + thinkingTokens),
    addOns,
  };
}

export function formatMl(ml: number): string {
  if (ml === 0) return '0.00';
  if (ml < 0.1) return ml.toFixed(3);
  return ml.toFixed(2);
}

export function formatWh(wh: number): string {
  return wh < 1 ? wh.toFixed(2) : wh.toFixed(1);
}

export function formatCo2(g: number): string {
  return g < 1 ? g.toFixed(2) : g.toFixed(1);
}

export function formatUsd(usd: number): string {
  if (usd < 0.001) return '<$0.001';
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}

export function effortLabel(choice: 'auto' | Effort, used: Effort): string {
  return choice === 'auto' ? `auto → ${used}` : used;
}
