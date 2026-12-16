const GAUGE = { cx: 110, cy: 70, r: 52 };

function gaugeTicks(): string {
  let out = '';
  for (let k = 0; k < 9; k += 1) {
    const deg = -70 + k * 17.5;
    const a = (deg * Math.PI) / 180;
    const major = k % 2 === 0;
    const r1 = 40;
    const r2 = major ? 32.5 : 35.5;
    const x1 = GAUGE.cx + Math.sin(a) * r1;
    const y1 = GAUGE.cy - Math.cos(a) * r1;
    const x2 = GAUGE.cx + Math.sin(a) * r2;
    const y2 = GAUGE.cy - Math.cos(a) * r2;
    out += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke-width="${major ? 2.6 : 1.8}"/>`;
  }
  return out;
}

export function waterMeterMarkup(): string {
  return `
<svg class="wm-svg" viewBox="0 0 220 200" aria-hidden="true" focusable="false">
  <!-- pole -->
  <path d="M110 164 V190" fill="none" stroke="#151515" stroke-width="9" stroke-linecap="round"/>
  <path d="M82 193 H138" fill="none" stroke="#151515" stroke-width="6" stroke-linecap="round"/>

  <!-- gauge -->
  <circle cx="${GAUGE.cx}" cy="${GAUGE.cy}" r="${GAUGE.r}" fill="#f7f0dd" stroke="#151515" stroke-width="5"/>
  <circle cx="${GAUGE.cx}" cy="${GAUGE.cy}" r="44" fill="none" stroke="#151515" stroke-width="2" opacity="0.32"/>
  <g stroke="#151515" stroke-linecap="round">${gaugeTicks()}</g>
  <path d="M78 103 q7 -5 14 0 t14 0 t14 0 t14 0" fill="none" stroke="#2f7fa8" stroke-width="3.2" stroke-linecap="round"/>
  <g id="wm-needle" transform="rotate(-70 ${GAUGE.cx} ${GAUGE.cy})">
    <line x1="${GAUGE.cx}" y1="${GAUGE.cy}" x2="${GAUGE.cx}" y2="${GAUGE.cy - 35}" stroke="#ff6a45" stroke-width="5" stroke-linecap="round"/>
  </g>
  <circle cx="${GAUGE.cx}" cy="${GAUGE.cy}" r="6.5" fill="#151515"/>

  <!-- label + readout -->
  <text x="110" y="132" text-anchor="middle" font-family="Caveat, cursive" font-weight="600" font-size="19" fill="#151515">cooling water</text>
  <rect x="38" y="138" width="144" height="33" rx="6" fill="#151515"/>
  <text id="wm-readout" x="110" y="161" text-anchor="middle" font-family="Space Mono, monospace" font-weight="700" font-size="20" fill="#e6ff3f">0.00 mL</text>
</svg>`;
}
