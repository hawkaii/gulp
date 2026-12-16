type Point = { x: number; y: number };

type Body = {
  el: HTMLElement;
  art: HTMLElement;
  who: string;
  radius: number;
  halfW: number;
  halfH: number;
  base: Point;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  bounces: number;
};

export type FlightCallbacks = {
  onCollision: (x: number, y: number, kind: 'wall' | 'pair' | 'kick') => void;
  onDone: () => void;
};

export type FlightController = {
  cancel: () => void;
};

export type FlightOptions = {
  maxSeconds?: number;
  maxBounces?: number;
  returnMs?: number;
  speed?: number;
};

export const RESTITUTION = 0.82;
export const GRAVITY = 180;
export const MAX_SECONDS = 8;
export const MAX_BOUNCES = 14;
export const MAX_KICKS = 3;

export function bounceVelocity(v: number, restitution = RESTITUTION): number {
  return -v * restitution;
}

function transformFor(body: Body, x: number, y: number, angle: number): string {
  return `translate(${(x - body.halfW).toFixed(2)}px, ${(y - body.halfH).toFixed(2)}px) rotate(${angle.toFixed(2)}deg)`;
}

export function launchFlight(callbacks: FlightCallbacks, options: FlightOptions = {}): FlightController {
  const maxSeconds = options.maxSeconds ?? MAX_SECONDS;
  const maxBounces = options.maxBounces ?? MAX_BOUNCES;
  const speed = Math.max(0.25, options.speed ?? 1);
  const returnMs = (options.returnMs ?? 720) / speed;
  const critters = document.querySelector<HTMLElement>('.critters');
  const elements = Array.from(document.querySelectorAll<HTMLElement>('.critter'));
  if (!critters || elements.length === 0) {
    callbacks.onDone();
    return { cancel: () => {} };
  }

  const header = document.querySelector<HTMLElement>('.app-header');
  const footer = document.querySelector<HTMLElement>('.footer');
  const headerH = header?.getBoundingClientRect().height ?? 84;
  const footerH = footer?.getBoundingClientRect().height ?? 46;

  const bodies: Body[] = [];
  let totalBounces = 0;
  let kicked = 0;
  let raf = 0;
  let finished = false;
  let last = performance.now();
  const start = last;
  let returnTimer = 0;

  const snapshots = elements
    .map((el) => {
      const art = el.querySelector<HTMLElement>('.critter-art');
      if (!art) return null;
      return { el, art, rect: el.getBoundingClientRect() };
    })
    .filter((item): item is { el: HTMLElement; art: HTMLElement; rect: DOMRect } => item !== null);

  for (const { el, art, rect } of snapshots) {
    const direction = Math.random() > 0.5 ? 1 : -1;
    const body: Body = {
      el,
      art,
      who: el.id,
      radius: rect.width * 0.46,
      halfW: rect.width / 2,
      halfH: rect.height / 2,
      base: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      vx: direction * (220 + Math.random() * 260),
      vy: -(520 + Math.random() * 360),
      angle: (Math.random() - 0.5) * 14,
      spin: direction * (60 + Math.random() * 90),
      bounces: 0,
    };
    bodies.push(body);

    el.style.setProperty('--flyw', `${rect.width}px`);
    el.style.width = `${rect.width}px`;
    el.classList.add('flying');
    el.style.transform = transformFor(body, body.x, body.y, body.angle);
  }

  critters.classList.add('flying-active');

  const minX = (b: Body) => b.radius + 4;
  const maxX = (b: Body) => window.innerWidth - b.radius - 4;
  const verticalExtent = (b: Body) => Math.min(b.halfH, b.radius * 1.15);
  const minY = (b: Body) => headerH + verticalExtent(b) + 8;
  const maxY = (b: Body) => window.innerHeight - footerH - verticalExtent(b) - 8;

  function hit(body: Body, x: number, y: number, kind: 'wall' | 'pair' | 'kick') {
    body.bounces += 1;
    totalBounces += 1;
    body.art.classList.remove('flight-hit');
    void body.art.offsetWidth;
    body.art.classList.add('flight-hit');
    window.setTimeout(() => body.art.classList.remove('flight-hit'), 300);
    callbacks.onCollision(x, y, kind);
  }

  function kick(body: Body) {
    if (finished || kicked >= MAX_KICKS) return;
    kicked += 1;
    body.vy -= 420;
    body.vx += (Math.random() > 0.5 ? 1 : -1) * (180 + Math.random() * 220);
    body.spin += (Math.random() > 0.5 ? 1 : -1) * 60;
    hit(body, body.x, body.y, 'kick');
  }

  const kickHandlers = bodies.map((body) => {
    const handler = () => kick(body);
    body.el.addEventListener('pointerdown', handler);
    return { el: body.el, handler };
  });

  function cleanupClasses() {
    critters?.classList.remove('flying-active');
    for (const body of bodies) {
      body.el.classList.remove('flying', 'is-returning');
      body.el.style.transform = '';
      body.el.style.width = '';
      body.el.style.transition = '';
      body.art.classList.remove('flight-hit');
    }
    for (const { el, handler } of kickHandlers) el.removeEventListener('pointerdown', handler);
  }

  function finish() {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(raf);
    window.clearTimeout(returnTimer);

    for (const body of bodies) {
      body.el.classList.add('is-returning');
      body.el.style.transition = `transform ${returnMs}ms cubic-bezier(0.16, 1, 0.3, 1)`;
      body.el.style.transform = `translate(${(body.base.x - body.halfW).toFixed(2)}px, ${(
        body.base.y - body.halfH
      ).toFixed(2)}px) rotate(0deg)`;
    }
    returnTimer = window.setTimeout(() => {
      cleanupClasses();
      for (const body of bodies) {
        body.el.classList.add('just-landed');
        window.setTimeout(() => body.el.classList.remove('just-landed'), 780 / speed);
      }
      callbacks.onDone();
    }, returnMs);
  }

  function frame(now: number) {
    if (finished) return;
    const dt = Math.min((now - last) / 1000, 0.032) * speed;
    last = now;
    const elapsed = ((now - start) / 1000) * speed;

    for (const body of bodies) {
      body.vy += GRAVITY * dt;
      body.vx *= 0.996;
      body.vy *= 0.999;
      body.x += body.vx * dt;
      body.y += body.vy * dt;
      body.angle += body.spin * dt;

      if (body.x < minX(body) && body.vx < 0) {
        body.x = minX(body);
        body.vx = bounceVelocity(body.vx);
        hit(body, body.x - body.radius, body.y, 'wall');
      } else if (body.x > maxX(body) && body.vx > 0) {
        body.x = maxX(body);
        body.vx = bounceVelocity(body.vx);
        hit(body, body.x + body.radius, body.y, 'wall');
      }
      if (body.y < minY(body) && body.vy < 0) {
        body.y = minY(body);
        body.vy = bounceVelocity(body.vy);
        hit(body, body.x, body.y - body.radius, 'wall');
      } else if (body.y > maxY(body) && body.vy > 0) {
        body.y = maxY(body);
        body.vy = bounceVelocity(body.vy);
        hit(body, body.x, body.y + body.radius, 'wall');
      }

      body.el.style.transform = transformFor(body, body.x, body.y, body.angle);
    }

    if (bodies.length === 2) {
      const [a, b] = bodies;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const minDist = a.radius + b.radius;
      if (dist < minDist) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        a.x -= nx * overlap * 0.5;
        a.y -= ny * overlap * 0.5;
        b.x += nx * overlap * 0.5;
        b.y += ny * overlap * 0.5;

        const av = a.vx * nx + a.vy * ny;
        const bv = b.vx * nx + b.vy * ny;
        const delta = (bv - av) * 0.5;
        a.vx += delta * nx;
        a.vy += delta * ny;
        b.vx -= delta * nx;
        b.vy -= delta * ny;

        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        hit(a, midX, midY, 'pair');
        hit(b, midX, midY, 'pair');
      }
    }

    if (elapsed >= maxSeconds || totalBounces >= maxBounces) {
      finish();
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  raf = requestAnimationFrame(frame);

  return {
    cancel: () => {
      finished = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(returnTimer);
      cleanupClasses();
    },
  };
}
