/**
 * Small model catalog snapshot from models.dev (MIT).
 * https://models.dev — provider pages used: /providers/openai, /anthropic, /google
 * Prices are USD per 1M tokens, from the first-party provider entries.
 */

export type Effort = 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type ModelInfo = {
  id: string;
  name: string;
  shortName: string;
  lab: string;
  context: number;
  maxOutput: number;
  inputPrice: number;
  outputPrice: number;
  cachedInputPrice?: number;
  longContext?: { threshold: number; inputPrice: number; outputPrice: number };
  /** Null when the model has no reasoning controls. */
  efforts: Effort[] | null;
  defaultEffort?: Effort;
  modalitiesIn: string[];
};

export const MODELS: ModelInfo[] = [
  {
    id: 'openai/gpt-6.3-astra',
    name: 'GPT-6.3 Astra',
    shortName: 'GPT-6.3 Astra',
    lab: 'OpenAI',
    context: 1_050_000,
    maxOutput: 128_000,
    inputPrice: 8,
    outputPrice: 40,
    cachedInputPrice: 0.4,
    longContext: { threshold: 272_000, inputPrice: 16, outputPrice: 60 },
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    defaultEffort: 'medium',
    modalitiesIn: ['text', 'image', 'audio', 'pdf'],
  },
  {
    id: 'openai/gpt-6.1-terra',
    name: 'GPT-6.1 Terra',
    shortName: 'GPT-6.1 Terra',
    lab: 'OpenAI',
    context: 1_050_000,
    maxOutput: 128_000,
    inputPrice: 1,
    outputPrice: 5,
    cachedInputPrice: 0.05,
    longContext: { threshold: 272_000, inputPrice: 2, outputPrice: 7.5 },
    efforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
    defaultEffort: 'medium',
    modalitiesIn: ['text', 'image', 'pdf'],
  },
  {
    id: 'openai/gpt-6-luna',
    name: 'GPT-6 Luna',
    shortName: 'GPT-6 Luna',
    lab: 'OpenAI',
    context: 1_050_000,
    maxOutput: 128_000,
    inputPrice: 0.1,
    outputPrice: 0.5,
    cachedInputPrice: 0.01,
    longContext: { threshold: 272_000, inputPrice: 0.2, outputPrice: 0.75 },
    efforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
    defaultEffort: 'medium',
    modalitiesIn: ['text', 'image', 'pdf'],
  },
  {
    id: 'anthropic/claude-fable-5.2',
    name: 'Claude Fable 5.2',
    shortName: 'Claude Fable 5.2',
    lab: 'Anthropic',
    context: 1_000_000,
    maxOutput: 128_000,
    inputPrice: 8,
    outputPrice: 40,
    cachedInputPrice: 0.2,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    defaultEffort: 'high',
    modalitiesIn: ['text', 'image', 'pdf'],
  },
  {
    id: 'anthropic/claude-opus-5.5',
    name: 'Claude Opus 5.5',
    shortName: 'Claude Opus 5.5',
    lab: 'Anthropic',
    context: 1_000_000,
    maxOutput: 128_000,
    inputPrice: 4,
    outputPrice: 20,
    cachedInputPrice: 0.2,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    defaultEffort: 'medium',
    modalitiesIn: ['text', 'image', 'pdf'],
  },
  {
    id: 'anthropic/claude-sonnet-5.5',
    name: 'Claude Sonnet 5.5',
    shortName: 'Claude Sonnet 5.5',
    lab: 'Anthropic',
    context: 1_000_000,
    maxOutput: 128_000,
    inputPrice: 2,
    outputPrice: 10,
    cachedInputPrice: 0.1,
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    defaultEffort: 'high',
    modalitiesIn: ['text', 'image', 'pdf'],
  },
  {
    id: 'google/gemini-4-neon',
    name: 'Gemini 4 Neon',
    shortName: 'Gemini 4 Neon',
    lab: 'Google',
    context: 1_048_576,
    maxOutput: 65_536,
    inputPrice: 3,
    outputPrice: 15,
    cachedInputPrice: 0.15,
    efforts: ['low', 'medium', 'high', 'xhigh'],
    defaultEffort: 'high',
    modalitiesIn: ['text', 'image', 'audio', 'video', 'pdf'],
  },
  {
    id: 'google/gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    shortName: 'Gemini 4 Hydrogen',
    lab: 'Google',
    context: 1_048_576,
    maxOutput: 65_536,
    inputPrice: 1.5,
    outputPrice: 7.5,
    cachedInputPrice: 0.075,
    efforts: ['low', 'medium', 'high', 'xhigh'],
    defaultEffort: 'high',
    modalitiesIn: ['text', 'image', 'audio', 'video', 'pdf'],
  },
];

export const DEFAULT_MODEL_ID = 'openai/gpt-6.3-astra';

export function getModel(id: string): ModelInfo {
  return MODELS.find((m) => m.id === id) ?? MODELS[0];
}

export function priceLabel(model: ModelInfo): string {
  return `$${model.inputPrice} / $${model.outputPrice}`;
}

export function contextLabel(model: ModelInfo): string {
  const n = model.context;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M context`;
  return `${Math.round(n / 1000)}k context`;
}
