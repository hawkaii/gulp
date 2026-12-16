type Point = { x: number; y: number };

export type PipeWho = 'sam' | 'dario';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PIPE_W = 22;

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function centerOf(node: Element): Point {
  const r = node.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function mouthCenter(who: PipeWho): Point {
  const mouth = document.querySelector<HTMLElement>(`#${who} .mouth-anchor`);
  return mouth ? centerOf(mouth) : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

/** Where the pipe ends: just above the hair, over the open mouth. */
export function nozzleFor(who: PipeWho): Point {
  const art = document.querySelector<HTMLElement>(`#${who} .critter-art`);
  if (!art) return mouthCenter(who);
  const a = art.getBoundingClientRect();
  const mouth = mouthCenter(who);
  const spout = document.querySelector<HTMLElement>('#spout');
  const spoutBottom = spout ? spout.getBoundingClientRect().bottom : 160;

  const hairTop = a.top + a.height * (who === 'dario' ? 0.05 : 0.105);
  const pad = Math.max(14, Math.min(30, a.height * 0.04));
  const keepAbove = hairTop - 6;
  const tapFloor = spoutBottom + Math.max(10, window.innerHeight * 0.015);
  const ideal = Math.min(hairTop - pad, mouth.y - 30);
  const y = Math.max(tapFloor, Math.min(ideal, keepAbove));
  return { x: mouth.x, y: Math.max(spoutBottom + 6, Math.min(y, keepAbove)) };
}

/** Catmull-Rom through the points, written as cubic beziers. */
export function smoothPath(points: Point[]): string {
  if (points.length < 2) return '';
  const first = points[0];
  let d = `M ${first.x.toFixed(1)} ${first.y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function routeBody(from: Point, nozzle: Point, dir: number): Point[] {
  const span = Math.max(18, nozzle.y - from.y);
  const run = nozzle.x - from.x;
  const d = Math.abs(run) > 1 ? Math.sign(run) : dir;
  const absRun = Math.abs(run);
  const drop = Math.min(48, Math.max(18, span * 0.42));
  const elbowY = nozzle.y - drop;
  const elbowX = nozzle.x - d * Math.min(72, Math.max(18, absRun * 0.3));

  if (absRun < 70) {
    return [
      from,
      { x: from.x + d * Math.max(6, absRun * 0.3), y: from.y + span * 0.45 },
      { x: elbowX, y: elbowY },
    ];
  }

  return [
    from,
    { x: from.x + d * Math.min(64, Math.max(24, absRun * 0.14)), y: from.y + span * 0.16 },
    { x: from.x + run * 0.5, y: from.y + span * 0.56 },
    { x: elbowX, y: elbowY },
  ];
}

/** Full pipe path: a smooth sweep from the tap, then a rounded elbow that ends vertical. */
export function pipePath(route: Point[], nozzle: Point): string {
  const base = smoothPath(route);
  if (!base) return '';
  const p = route[route.length - 1];
  const sy = p.y + Math.min(8, Math.max(2, (nozzle.y - p.y) * 0.16));
  const c1x = p.x + (nozzle.x - p.x) * 0.35;
  return `${base} C ${c1x.toFixed(1)} ${sy.toFixed(1)} ${nozzle.x.toFixed(1)} ${sy.toFixed(1)} ${nozzle.x.toFixed(1)} ${nozzle.y.toFixed(1)}`;
}

function ringAt(point: Point, prev: Point, next: Point): SVGGElement {
  const g = el('g');
  const tx = next.x - prev.x;
  const ty = next.y - prev.y;
  const len = Math.hypot(tx, ty) || 1;
  const nx = -ty / len;
  const ny = tx / len;
  const half = PIPE_W / 2 + 1.5;
  const a = { x: point.x - nx * half, y: point.y - ny * half };
  const b = { x: point.x + nx * half, y: point.y + ny * half };
  g.append(
    el('line', {
      class: 'pipe-ring-ink',
      x1: a.x.toFixed(1),
      y1: a.y.toFixed(1),
      x2: b.x.toFixed(1),
      y2: b.y.toFixed(1),
    }),
    el('line', {
      class: 'pipe-ring',
      x1: a.x.toFixed(1),
      y1: a.y.toFixed(1),
      x2: b.x.toFixed(1),
      y2: b.y.toFixed(1),
    }),
  );
  return g;
}

function nozzleFitting(point: Point, angleDeg: number): SVGGElement {
  const g = el('g', {
    transform: `translate(${point.x.toFixed(1)} ${point.y.toFixed(1)}) rotate(${angleDeg.toFixed(1)})`,
  });
  g.append(
    // brass collar on the pipe
    el('rect', { class: 'pipe-brass', x: -17, y: -15, width: 9, height: 30, rx: 3.5 }),
    el('line', { class: 'pipe-brass-glint', x1: -14.5, y1: -11.5, x2: -14.5, y2: 11.5 }),
    // flared spout
    el('path', { class: 'pipe-brass', d: 'M -8 -12 L 4 -15.5 L 4 15.5 L -8 12 Z' }),
    el('line', { class: 'pipe-brass-glint', x1: -4, y1: -10.5, x2: 1.5, y2: -12 }),
    el('ellipse', { class: 'pipe-mouth', cx: 4, cy: 0, rx: 5, ry: 15.5 }),
    el('ellipse', { class: 'pipe-mouth-inner', cx: 5, cy: 0, rx: 3, ry: 10.5 }),
  );
  return g;
}

function tapFitting(point: Point): SVGGElement {
  const g = el('g', { transform: `translate(${point.x.toFixed(1)} ${point.y.toFixed(1)})` });
  g.append(
    el('rect', { class: 'pipe-brass', x: -19, y: -3, width: 38, height: 27, rx: 7 }),
    el('rect', { class: 'pipe-brass-dark', x: -15, y: 19, width: 30, height: 6, rx: 3 }),
    el('line', { class: 'pipe-brass-glint', x1: -13, y1: 3, x2: 13, y2: 3 }),
    el('circle', { class: 'pipe-bolt', cx: -11, cy: 14, r: 2.6 }),
    el('circle', { class: 'pipe-bolt', cx: 11, cy: 14, r: 2.6 }),
  );
  return g;
}

function buildPipe(svg: SVGSVGElement, from: Point, nozzle: Point, dir: number): void {
  const d = pipePath(routeBody(from, nozzle, dir), nozzle);
  const g = el('g', { class: 'pipe' });

  g.append(
    el('path', { class: 'pipe-shadow', d }),
    el('path', { class: 'pipe-case', d }),
    el('path', { class: 'pipe-body', d }),
    el('path', { class: 'pipe-shade', d }),
    el('path', { class: 'pipe-glint', d }),
    el('path', { class: 'pipe-water', d }),
  );

  const probe = el('path', { d, fill: 'none', stroke: 'none' });
  svg.append(probe);
  const total = probe.getTotalLength();

  for (const frac of [0.24, 0.5, 0.76]) {
    const at = total * frac;
    const p = probe.getPointAtLength(at);
    const a = probe.getPointAtLength(Math.max(0, at - 4));
    const b = probe.getPointAtLength(Math.min(total, at + 4));
    g.append(ringAt(p, a, b));
  }

  const end = probe.getPointAtLength(total);
  // path always ends with a vertical drop, so the nozzle points straight down
  g.append(nozzleFitting(end, 90));
  probe.remove();

  svg.append(g);
}

export function renderPipes(svg: SVGSVGElement): void {
  if (window.matchMedia('(max-width: 899px), (max-height: 620px)').matches) {
    svg.replaceChildren();
    return;
  }
  const spout = document.querySelector<HTMLElement>('#spout');
  if (!spout) return;

  const spoutBox = spout.getBoundingClientRect();
  const from = { x: spoutBox.left + spoutBox.width / 2, y: spoutBox.bottom - 2 };

  svg.setAttribute('viewBox', `0 0 ${window.innerWidth} ${window.innerHeight}`);
  svg.replaceChildren();

  const center = window.innerWidth / 2;
  const sam = nozzleFor('sam');
  const dario = nozzleFor('dario');

  buildPipe(svg, from, sam, sam.x < center ? -1 : 1);
  buildPipe(svg, from, dario, dario.x < center ? -1 : 1);
  svg.append(tapFitting(from));
}
