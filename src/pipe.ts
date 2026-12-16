type Point = { x: number; y: number };

export type PipeWho = 'sam' | 'dario';

const SVG_NS = 'http://www.w3.org/2000/svg';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function centerOf(el: Element): Point {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function mouthCenter(who: PipeWho): Point {
  const mouth = document.querySelector<HTMLElement>(`#${who} .mouth-anchor`);
  return mouth ? centerOf(mouth) : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

/**
 * Where the pipe ends. On tall layouts the pipe stops above the hair,
 * so the water falls into the open mouth. On short layouts the head sits
 * near the tap, so the pipe stops just above the mouth.
 */
export function nozzleFor(who: PipeWho): Point {
  const art = document.querySelector<HTMLElement>(`#${who} .critter-art`);
  if (!art) return mouthCenter(who);
  const a = art.getBoundingClientRect();
  const mouth = mouthCenter(who);
  const spout = document.querySelector<HTMLElement>('#spout');
  const spoutBottom = spout ? spout.getBoundingClientRect().bottom : 160;

  const hairTop = a.top + a.height * (who === 'dario' ? 0.045 : 0.1);
  const aboveHair = hairTop - Math.max(22, a.height * 0.05);
  if (aboveHair > spoutBottom + 90) return { x: mouth.x, y: aboveHair };
  return { x: mouth.x, y: Math.max(spoutBottom + 46, mouth.y - 16) };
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

function pipeRoute(from: Point, nozzle: Point, dir: number): Point[] {
  const span = nozzle.y - from.y;
  const edge = 42;

  if (span < 120) {
    // short layout: a gentle run from the tap to the head
    return [
      from,
      { x: from.x + dir * 80, y: from.y + 8 },
      { x: nozzle.x - dir * 55, y: nozzle.y - 4 },
      nozzle,
    ];
  }

  // tall layout: out to the side, down past the shoulder, then bend into the mouth
  const outside = clamp(nozzle.x + dir * 70, edge, window.innerWidth - edge);
  return [
    from,
    { x: from.x + dir * 90, y: from.y + span * 0.22 },
    { x: outside, y: from.y + span * 0.58 },
    { x: nozzle.x + dir * 22, y: nozzle.y - span * 0.1 },
    nozzle,
  ];
}

function pathEl(cls: string, d: string): SVGPathElement {
  const el = document.createElementNS(SVG_NS, 'path');
  el.setAttribute('class', cls);
  el.setAttribute('d', d);
  return el;
}

function circleEl(cx: number, cy: number, r: number, cls: string): SVGCircleElement {
  const el = document.createElementNS(SVG_NS, 'circle');
  el.setAttribute('cx', cx.toFixed(1));
  el.setAttribute('cy', cy.toFixed(1));
  el.setAttribute('r', String(r));
  el.setAttribute('class', cls);
  return el;
}

function groupFor(from: Point, nozzle: Point, dir: number): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g');
  const d = smoothPath(pipeRoute(from, nozzle, dir));

  g.append(pathEl('pipe-shadow', d));
  g.append(pathEl('pipe-case', d));
  g.append(pathEl('pipe-body', d));
  g.append(pathEl('pipe-water', d));
  g.append(pathEl('pipe-glint', d));

  // flanges at the tap and at the open end
  g.append(circleEl(from.x, from.y, 12.5, 'pipe-flange'));
  g.append(circleEl(from.x, from.y, 7.5, 'pipe-bore'));
  g.append(circleEl(nozzle.x, nozzle.y, 11.5, 'pipe-flange'));
  g.append(circleEl(nozzle.x, nozzle.y, 6.5, 'pipe-bore'));

  return g;
}

export function renderPipes(svg: SVGSVGElement): void {
  const spout = document.querySelector<HTMLElement>('#spout');
  if (!spout) return;

  const spoutBox = spout.getBoundingClientRect();
  const from = { x: spoutBox.left + spoutBox.width / 2, y: spoutBox.bottom - 2 };

  svg.setAttribute('viewBox', `0 0 ${window.innerWidth} ${window.innerHeight}`);
  svg.replaceChildren();

  const center = window.innerWidth / 2;
  const sam = nozzleFor('sam');
  const dario = nozzleFor('dario');

  svg.append(groupFor(from, sam, sam.x < center ? -1 : 1));
  svg.append(groupFor(from, dario, dario.x < center ? -1 : 1));
}
