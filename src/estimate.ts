/**
 * Estimate the water, electricity and CO2 cost of one AI prompt.
 * Base figures: OpenAI, "How much water and electricity does AI use?" (July 2026),
 * median ChatGPT query: 0.33 Wh, 0.002 mL on-site water, 0.91 mL grid water,
 * 0.15 g CO2e. The prompt only nudges the estimate; the size of the job sets it.
 */

export const STUDY = {
  median: {
    wh: 0.33,
    waterOnsiteMl: 0.002,
    waterGridMl: 0.91,
    co2G: 0.15,
  },
  average: {
    wh: 2.9,
    waterOnsiteMl: 0.97,
    waterGridMl: 11,
    co2G: 1.5,
  },
  /** One drawn drop stands for this much water. */
  dropMl: 0.05,
  /** A typical answer is about this many words. */
  baseAnswerWords: 300,
  maxFactor: 10,
  minFactor: 0.75,
} as const;

export type Estimate = {
  text: string;
  /** Multiple of the study's median query. */
  factor: number;
  waterMl: number;
  onsiteMl: number;
  gridMl: number;
  wh: number;
  co2G: number;
  drops: number;
  dropMl: number;
  label: string;
  multLabel: string;
  compare: string;
};

const CODE_RE =
  /\b(code|coding|script|function|component|website|web ?app|app|program|sql|regex|refactor|debug|api|python|javascript|typescript|rust|flask|react|html|css|class|algorithm)\b/;
const LONG_RE = /\b(essay|story|article|blog|novel|poem|long|detailed|comprehensive|report|research|summarize|summary)\b/;
const MULTI_RE = /\b(explain|why|how|compare|step by step|steps|plan|list|outline|guide|tutorial)\b/;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function estimateAnswerWords(text: string): { words: number; label: string } {
  const t = text.toLowerCase();
  if (CODE_RE.test(t)) return { words: 700, label: 'code-sized answer' };
  if (LONG_RE.test(t)) return { words: 600, label: 'long-form answer' };
  if (MULTI_RE.test(t)) return { words: 420, label: 'multi-step answer' };
  return { words: STUDY.baseAnswerWords, label: 'typical text answer' };
}

export function compareWater(ml: number): string {
  if (ml < 0.35) return 'about one sesame seed of water.';
  if (ml < 2.5) return 'about a fifth of a teaspoon.';
  if (ml < 7.5) return `about ${(ml / 4.93).toFixed(1)} teaspoons.`;
  return `about ${(ml / 4.93).toFixed(1)} teaspoons — near the study's average query.`;
}

export function estimatePrompt(raw: string): Estimate {
  const text = raw.trim();
  const { words, label } = estimateAnswerWords(text);
  const factor = clamp(words / STUDY.baseAnswerWords, STUDY.minFactor, STUDY.maxFactor);
  const ml = (STUDY.median.waterGridMl + STUDY.median.waterOnsiteMl) * factor;
  const drops = clamp(Math.round(ml / STUDY.dropMl), 6, 72);
  const multLabel = Math.abs(factor - 1) < 0.06 ? '1× median query' : `${factor.toFixed(1)}× median query`;

  return {
    text,
    factor,
    waterMl: ml,
    onsiteMl: STUDY.median.waterOnsiteMl * factor,
    gridMl: STUDY.median.waterGridMl * factor,
    wh: STUDY.median.wh * factor,
    co2G: STUDY.median.co2G * factor,
    drops,
    dropMl: ml / drops,
    label,
    multLabel,
    compare: compareWater(ml),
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
