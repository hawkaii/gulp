/**
 * Small inline SVG marks for coding agents and model labs.
 * These are simple stylised marks, not official brand assets.
 */

const wrap = (body: string): string =>
  `<svg class="logo-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;

const claudeLogo = () =>
  wrap(
    '<path fill="#d97757" d="M12 2.2l1.2 6.6 4.9-4.4-4.3 5 6.6 1.2v2.8l-6.6 1.2 4.3 5-4.9-4.4L12 21.8h-2.8l-1.2-6.6-4.9 4.4 4.3-5-6.6-1.2v-2.8l6.6-1.2-4.3-5 4.9 4.4 1.2-6.6z"/>',
  );

const openaiLogo = () =>
  wrap(
    '<g fill="none" stroke="#10a37f" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2a3.4 3.4 0 0 1 2.9 1.7l.3.5-2.4 1.4"/><path d="M17.2 6.8a3.4 3.4 0 0 1 1.7 2.9v.6l-2.7.1"/><path d="M20.5 14.6a3.4 3.4 0 0 1-2.9 1.7h-.6l-1.3-2.4"/><path d="M13.9 20.8a3.4 3.4 0 0 1-2.9-1.7l-.3-.5 2.4-1.4"/><path d="M6.8 17.2a3.4 3.4 0 0 1-1.7-2.9v-.6l2.7-.1"/><path d="M3.5 9.4a3.4 3.4 0 0 1 2.9-1.7h.6l1.3 2.4"/></g>',
  );

const opencodeLogo = () =>
  wrap(
    '<rect x="2" y="3" width="20" height="18" rx="4" fill="#151515"/><path d="M8 9l3 3-3 3M12.5 15H16" fill="none" stroke="#f7f0dd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  );

const deepseekLogo = () =>
  wrap(
    '<rect x="2" y="2" width="20" height="20" rx="5" fill="#4d6bfe"/><path d="M5 14.5c2.2-3.6 5.2-5.4 8.2-4.6 1.4.4 2.2 1.5 2.4 2.8.5-.9 1.2-1.6 2.2-2l1.2 2.2c-1.8.5-2.8 1.6-3.2 3.1-1.2 3.1-4.5 4.2-7.6 3.1-1.7-.6-3-1.8-3.2-4.6z" fill="#fff"/>',
  );

const geminiLogo = () =>
  wrap(
    '<path fill="#4f7cff" d="M12 2l2.1 7.9L22 12l-7.9 2.1L12 22l-2.1-7.9L2 12l7.9-2.1z"/><path fill="#8b5cf6" d="M12 6.8L13.4 11 17.2 12l-3.8 1-1.4 4.2L10.6 13 6.8 12l3.8-1z"/>',
  );

const gulpLogo = () =>
  wrap(
    '<path d="M12 2.5c0 0-8 8.7-8 13.5a8 8 0 0 0 16 0c0-4.8-8-13.5-8-13.5z" fill="#2f7fa8" stroke="#151515" stroke-width="1.7"/><ellipse cx="9.5" cy="14" rx="1.8" ry="2.8" fill="#bfe8f7" opacity="0.7"/>',
  );

const anonLogo = () =>
  wrap(
    '<circle cx="12" cy="8.2" r="4.2" fill="#cfe4ee" stroke="#151515" stroke-width="1.8"/><path d="M3.5 21c0-4.6 3.8-8.2 8.5-8.2s8.5 3.6 8.5 8.2" fill="#2f7fa8" stroke="#151515" stroke-width="1.8" stroke-linecap="round"/>',
  );

const genericLogo = () =>
  wrap(
    '<circle cx="12" cy="12" r="8" fill="#cfe4ee" stroke="#151515" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="#2f7fa8"/>',
  );

export function anonLogoSvg(): string {
  return anonLogo();
}

export function providerLogoSvg(provider: string): string {
  if (provider === 'claude-code') return claudeLogo();
  if (provider === 'codex') return openaiLogo();
  if (provider === 'opencode') return opencodeLogo();
  if (provider === 'gulp') return gulpLogo();
  return genericLogo();
}

export function modelLogoSvg(model: string): string {
  const m = model.toLowerCase();
  if (m.includes('claude') || m.includes('anthropic')) return claudeLogo();
  if (
    m.includes('gpt') ||
    m.includes('openai') ||
    m.includes('codex') ||
    /(^|[^a-z0-9])o[134]([^a-z0-9]|$)/.test(m)
  ) {
    return openaiLogo();
  }
  if (m.includes('gemini') || m.includes('google')) return geminiLogo();
  if (m.includes('deepseek')) return deepseekLogo();
  if (m.includes('opencode')) return opencodeLogo();
  return genericLogo();
}
