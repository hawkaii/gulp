/**
 * Shared water, power and CO2 math.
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

export const WH_PER_TOKEN = ANCHOR.wh / ANCHOR.tokens;
export const GRID_ML_PER_TOKEN = ANCHOR.gridMl / ANCHOR.tokens;
export const ONSITE_ML_PER_TOKEN = ANCHOR.onsiteMl / ANCHOR.tokens;
export const CO2_PER_TOKEN = ANCHOR.co2G / ANCHOR.tokens;

export const GRID_ML_PER_WH = ANCHOR.gridMl / ANCHOR.wh;
export const CO2_PER_WH = ANCHOR.co2G / ANCHOR.wh;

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
