import type {
  NewYearCameraMode,
  NewYearDroneShape,
  NewYearShowMode,
} from '@/lib/newYearCelebration';

export const NEW_YEAR_SHOW_DURATIONS_MS: Record<NewYearShowMode, number> = {
  full: 9_500,
  combo: 6_200,
  fireworks: 5_600,
  drones: 5_600,
  lasers: 5_600,
};

const PALETTE = ['#22d3ee', '#818cf8', '#e879f9', '#f472b6', '#fbbf24', '#fde047', '#34d399'] as const;

type Vec3 = [number, number, number];
type Projected = { x: number; y: number; z: number; persp: number; origX: number; idx: number };

type ShellType = 'willow' | 'saturn' | 'chrys' | 'peony' | 'crossette' | 'ring';

type Segment3D = {
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  len: number;
};

type RenderParams = {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  mode: NewYearShowMode;
  shape: NewYearDroneShape;
  cameraMode?: NewYearCameraMode;
  year: number;
  elapsedMs: number;
  durationMs: number;
  onLabel?: (label: string) => void;
};

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/** Single-stroke geometric vector font supporting digits 0–9 and celebration text. */
const LASER_FONT: Record<string, ReadonlyArray<ReadonlyArray<readonly [number, number]>>> = {
  H: [[[0, 0], [0, 1]], [[0, 0.5], [1, 0.5]], [[1, 0], [1, 1]]],
  A: [[[0, 1], [0.5, 0], [1, 1]], [[0.18, 0.65], [0.82, 0.65]]],
  P: [[[0, 1], [0, 0], [0.78, 0], [1, 0.14], [1, 0.38], [0.78, 0.52], [0, 0.52]]],
  Y: [[[0, 0], [0.5, 0.5], [1, 0]], [[0.5, 0.5], [0.5, 1]]],
  N: [[[0, 1], [0, 0], [1, 1], [1, 0]]],
  E: [[[1, 0], [0, 0], [0, 1], [1, 1]], [[0, 0.5], [0.78, 0.5]]],
  W: [[[0, 0], [0.2, 1], [0.5, 0.38], [0.8, 1], [1, 0]]],
  R: [[[0, 1], [0, 0], [0.75, 0], [1, 0.14], [1, 0.36], [0.75, 0.5], [0, 0.5]], [[0.55, 0.5], [1, 1]]],
  C: [[[1, 0.18], [0.78, 0], [0.22, 0], [0, 0.22], [0, 0.78], [0.22, 1], [0.78, 1], [1, 0.82]]],
  S: [[[1, 0.16], [0.78, 0], [0.22, 0], [0, 0.18], [0, 0.36], [0.22, 0.5], [0.78, 0.5], [1, 0.66], [1, 0.84], [0.78, 1], [0.22, 1], [0, 0.84]]],
  '0': [[[0.22, 0], [0.78, 0], [1, 0.22], [1, 0.78], [0.78, 1], [0.22, 1], [0, 0.78], [0, 0.22], [0.22, 0]]],
  '1': [[[0.25, 0.2], [0.55, 0], [0.55, 1]], [[0.2, 1], [0.9, 1]]],
  '2': [[[0.04, 0.22], [0.25, 0], [0.78, 0], [1, 0.2], [0.9, 0.46], [0, 1], [1, 1]]],
  '3': [[[0.06, 0.16], [0.28, 0], [0.78, 0], [1, 0.2], [0.85, 0.46], [0.42, 0.5]], [[0.85, 0.46], [1, 0.76], [0.78, 1], [0.26, 1], [0.06, 0.82]]],
  '4': [[[0.82, 1], [0.82, 0], [0.04, 0.66], [1, 0.66]]],
  '5': [[[0.95, 0], [0.12, 0], [0.08, 0.46], [0.76, 0.46], [1, 0.66], [0.78, 1], [0.22, 1], [0.04, 0.82]]],
  '6': [[[0.88, 0.12], [0.68, 0], [0.24, 0], [0.04, 0.28], [0.04, 0.8], [0.24, 1], [0.78, 1], [0.98, 0.78], [0.98, 0.58], [0.76, 0.44], [0.04, 0.44]]],
  '7': [[[0, 0], [1, 0], [0.32, 1]]],
  '8': [[[0.24, 0.48], [0.06, 0.28], [0.24, 0], [0.76, 0], [0.94, 0.28], [0.76, 0.48], [0.24, 0.48], [0.04, 0.72], [0.24, 1], [0.76, 1], [0.96, 0.72], [0.76, 0.48]]],
  '9': [[[0.96, 0.52], [0.24, 0.52], [0.04, 0.34], [0.04, 0.18], [0.24, 0], [0.76, 0], [0.96, 0.2], [0.96, 0.8], [0.74, 1], [0.26, 1], [0.08, 0.88]]],
  '!': [[[0.5, 0], [0.5, 0.68]], [[0.5, 0.92], [0.5, 1]]],
};

/** Pre-computed unit Fibonacci sphere directions for true 3D spherical fireworks. */
const FIBONACCI_DIRS = new Map<number, Vec3[]>();
function getSphereDirections(count: number): Vec3[] {
  const cached = FIBONACCI_DIRS.get(count);
  if (cached) return cached;
  const dirs: Vec3[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i += 1) {
    const y = 1 - (i / Math.max(1, count - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    dirs.push([Math.cos(theta) * radius, y, Math.sin(theta) * radius]);
  }
  FIBONACCI_DIRS.set(count, dirs);
  return dirs;
}

/**
 * Reusable engine instance that caches glow sprites and sampled 3D formations
 * per overlay mount so every animation frame stays allocation-light on Pi 5.
 */
export class NewYear3DEngine {
  private sprites = new Map<string, HTMLCanvasElement>();
  private formations3D = new Map<string, Vec3[]>();
  private laserCache = new Map<string, { segments: Segment3D[]; totalLen: number }>();

  dispose(): void {
    this.sprites.clear();
    this.formations3D.clear();
    this.laserCache.clear();
  }

  private glow(hex: string, size = 28): HTMLCanvasElement {
    const key = `${hex}_${size}`;
    const existing = this.sprites.get(key);
    if (existing) return existing;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (g) {
      const r = size / 2;
      const grad = g.createRadialGradient(r, r, 0, r, r, r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.22, hex);
      grad.addColorStop(0.56, `${hex}66`);
      grad.addColorStop(1, `${hex}00`);
      g.fillStyle = grad;
      g.fillRect(0, 0, size, size);
    }
    this.sprites.set(key, c);
    return c;
  }

  private project(
    x: number,
    y: number,
    z: number,
    cx: number,
    cy: number,
    yaw: number,
    pitch: number,
    fov = 620
  ): { x: number; y: number; z: number; persp: number } {
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosX = Math.cos(pitch);
    const sinX = Math.sin(pitch);
    const rx = x * cosY - z * sinY;
    const rz = x * sinY + z * cosY;
    const ry = y * cosX - rz * sinX;
    const rz2 = y * sinX + rz * cosX;
    const persp = fov / Math.max(fov * 0.2, fov + rz2);
    return { x: cx + rx * persp, y: cy + ry * persp, z: rz2, persp };
  }

  private getFormation3D(shape: NewYearDroneShape, year: number): Vec3[] {
    const key = shape === 'year' ? `year_${year}` : shape;
    const existing = this.formations3D.get(key);
    if (existing) return existing;
    const pts: Vec3[] = [];

    if (shape === 'year') {
      const off = document.createElement('canvas');
      off.width = 480;
      off.height = 170;
      const og = off.getContext('2d');
      if (og) {
        og.fillStyle = '#fff';
        og.font = '900 148px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        og.textAlign = 'center';
        og.textBaseline = 'middle';
        og.fillText(String(year), 240, 88);
        const data = og.getImageData(0, 0, 480, 170).data;
        for (let y = 6; y < 166; y += 12) {
          for (let x = 6; x < 474; x += 12) {
            if ((data[(y * 480 + x) * 4 + 3] ?? 0) > 140) {
              // Extruded 3D thickness: front + back faces give striking rotation parallax.
              pts.push([x - 240, y - 85, -18]);
              pts.push([x - 240, y - 85, 18]);
            }
          }
        }
      }
    } else if (shape === 'star') {
      const R = 104;
      const r = 42;
      const apex = 50;
      const verts: Vec3[] = [];
      for (let i = 0; i < 10; i += 1) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 === 0 ? R : r;
        verts.push([Math.cos(a) * rad, Math.sin(a) * rad, 0]);
      }
      for (let i = 0; i < 10; i += 1) {
        const a = verts[i]!;
        const b = verts[(i + 1) % 10]!;
        for (let t = 0; t < 1; t += 0.14) {
          pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0]);
        }
        for (const t of [0.28, 0.56, 0.8]) {
          pts.push([a[0] * t, a[1] * t, apex * (1 - t)]);
          pts.push([a[0] * t, a[1] * t, -apex * (1 - t)]);
        }
      }
      pts.push([0, 0, apex], [0, 0, -apex]);
      for (let i = 0; i < 24; i += 1) {
        const a = (i / 24) * Math.PI * 2;
        pts.push([Math.cos(a) * 118, Math.sin(a) * 14, Math.sin(a) * 118]);
      }
    } else if (shape === 'flutes') {
      const addFlute = (cx: number, tilt: number) => {
        const ct = Math.cos(tilt);
        const st = Math.sin(tilt);
        const pushLocal = (lx: number, ly: number, lz: number) => {
          pts.push([cx + lx * ct - ly * st, lx * st + ly * ct, lz]);
        };
        const rings: ReadonlyArray<readonly [number, number, number]> = [
          [-78, 22, 12],
          [-56, 20, 10],
          [-30, 17, 10],
          [-6, 12, 8],
          [8, 4, 4],
          [32, 3, 1],
          [58, 3, 1],
          [82, 22, 12],
        ];
        for (const [y, rad, n] of rings) {
          for (let i = 0; i < n; i += 1) {
            const a = (i / n) * Math.PI * 2;
            pushLocal(Math.cos(a) * rad, y, Math.sin(a) * rad);
          }
        }
      };
      addFlute(-44, 0.22);
      addFlute(44, -0.22);
      for (let i = 0; i < 22; i += 1) {
        const a = i * 2.39996;
        const rr = 8 + (i % 5) * 9;
        pts.push([Math.cos(a) * rr, -96 - (i % 4) * 9, Math.sin(a) * rr]);
      }
    } else if (shape === 'clock') {
      const R = 92;
      for (let i = 0; i < 40; i += 1) {
        const a = (i / 40) * Math.PI * 2;
        pts.push([Math.cos(a) * R, Math.sin(a) * R, 0]);
      }
      for (let i = 0; i < 28; i += 1) {
        const a = (i / 28) * Math.PI * 2;
        pts.push([Math.cos(a) * (R + 18), Math.sin(a) * (R + 18) * 0.36, Math.sin(a) * (R + 18)]);
      }
      for (let i = 0; i < 12; i += 1) {
        const a = (i / 12) * Math.PI * 2;
        pts.push([Math.cos(a) * (R - 18), Math.sin(a) * (R - 18), 6]);
      }
      for (let d = 0; d <= 68; d += 10) pts.push([0, -d, 10]);
      for (let d = 0; d <= 44; d += 10) pts.push([d * 0.16, -d, -6]);
    } else {
      const verts: Vec3[] = [
        [0, -96, 0],
        [0, 96, 0],
        [-74, 0, -74],
        [74, 0, -74],
        [74, 0, 74],
        [-74, 0, 74],
      ];
      const edges: ReadonlyArray<readonly [number, number]> = [
        [0, 2], [0, 3], [0, 4], [0, 5],
        [1, 2], [1, 3], [1, 4], [1, 5],
        [2, 3], [3, 4], [4, 5], [5, 2],
      ];
      for (const [i, j] of edges) {
        const a = verts[i]!;
        const b = verts[j]!;
        for (let t = 0; t <= 1; t += 0.14) {
          pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
        }
      }
      for (let x = -220; x <= -84; x += 22) pts.push([x, 0, 0]);
      for (let k = -2; k <= 2; k += 1) {
        for (let s = 0; s < 8; s += 1) {
          pts.push([84 + s * 20, k * (8 + s * 3), k * s * 4]);
        }
      }
    }

    this.formations3D.set(key, pts);
    return pts;
  }

  private getLaserSegments(text: string, charH: number): { segments: Segment3D[]; totalLen: number } {
    const key = `${text}_${charH}`;
    const existing = this.laserCache.get(key);
    if (existing) return existing;

    const charW = 0.62;
    const tracking = 0.36;
    const spaceW = charH * 0.42;
    let totalW = 0;
    for (const ch of text) {
      totalW += ch === ' ' ? spaceW : ch === '!' ? charH * 0.34 : charH * (charW + tracking);
    }
    totalW -= charH * tracking;

    let cursorX = -totalW / 2;
    const topY = -charH / 2;
    const segments: Segment3D[] = [];
    for (const ch of text) {
      if (ch === ' ') {
        cursorX += spaceW;
        continue;
      }
      const w = ch === '!' ? charH * 0.24 : charH * charW;
      const glyphs = LASER_FONT[ch];
      if (glyphs) {
        for (const poly of glyphs) {
          for (let i = 0; i < poly.length - 1; i += 1) {
            const p1 = poly[i]!;
            const p2 = poly[i + 1]!;
            const x1 = cursorX + p1[0] * w;
            const y1 = topY + p1[1] * charH;
            const x2 = cursorX + p2[0] * w;
            const y2 = topY + p2[1] * charH;
            segments.push({ x1, y1, z1: 0, x2, y2, z2: 0, len: Math.hypot(x2 - x1, y2 - y1) || 0.001 });
          }
        }
      }
      cursorX += w + charH * tracking;
    }
    const result = { segments, totalLen: segments.reduce((sum, s) => sum + s.len, 0) };
    this.laserCache.set(key, result);
    return result;
  }

  private drawTronGrid(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    horizonY: number,
    scroll: number,
    alpha: number,
    primaryColor: string,
    accentColor: string,
    includeCeiling: boolean,
    includePortal: boolean,
    portalPhase: number,
    yawShift: number
  ): void {
    if (alpha <= 0.01) return;
    const vpX = w * 0.5 + yawShift * w * 0.08;
    const floorH = h - horizonY;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;

    // Horizon neon atmospheric bloom band
    const band = ctx.createLinearGradient(0, horizonY - 56, 0, horizonY + 68);
    band.addColorStop(0, `${accentColor}00`);
    band.addColorStop(0.42, `${accentColor}2b`);
    band.addColorStop(0.5, `${primaryColor}58`);
    band.addColorStop(0.62, `${primaryColor}20`);
    band.addColorStop(1, `${primaryColor}00`);
    ctx.fillStyle = band;
    ctx.fillRect(0, horizonY - 56, w, 124);

    // Subtle reflective dark floor
    ctx.globalCompositeOperation = 'source-over';
    const floorShade = ctx.createLinearGradient(0, horizonY, 0, h);
    floorShade.addColorStop(0, 'rgba(2, 6, 23, 0.34)');
    floorShade.addColorStop(0.38, 'rgba(2, 6, 23, 0.56)');
    floorShade.addColorStop(1, 'rgba(1, 3, 12, 0.86)');
    ctx.fillStyle = floorShade;
    ctx.fillRect(0, horizonY, w, floorH);
    ctx.globalCompositeOperation = 'lighter';

    // Horizontal perspective depth rows (batched!)
    const rowCount = 13;
    ctx.beginPath();
    for (let i = 0; i < rowCount; i += 1) {
      const z = (i + (scroll % 1)) / rowCount;
      const y = horizonY + Math.pow(z, 2.35) * floorH;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.strokeStyle = `${primaryColor}68`;
    ctx.lineWidth = Math.max(1.2, w / 680);
    ctx.stroke();
    ctx.strokeStyle = `${primaryColor}22`;
    ctx.lineWidth = Math.max(3.6, w / 220);
    ctx.stroke();

    // Converging meridian grid lanes (wider on portrait so floor tiles stay balanced!)
    const isPortrait = h > w;
    const half = 8;
    const spreadBot = w * (isPortrait ? 0.25 : 0.16);
    const spreadTop = w * 0.008;
    ctx.beginPath();
    for (let i = -half; i <= half; i += 1) {
      ctx.moveTo(vpX + i * spreadTop, horizonY);
      ctx.lineTo(vpX + i * spreadBot, h + 4);
    }
    ctx.strokeStyle = `${accentColor}62`;
    ctx.lineWidth = Math.max(1.15, w / 720);
    ctx.stroke();

    // Bright center light-cycle track rails
    ctx.beginPath();
    for (const lane of [-1, 1]) {
      ctx.moveTo(vpX + lane * spreadTop, horizonY);
      ctx.lineTo(vpX + lane * spreadBot, h + 4);
    }
    ctx.strokeStyle = '#67e8f9cc';
    ctx.lineWidth = Math.max(1.8, w / 460);
    ctx.stroke();

    // Racing light-cycle data packets surging toward viewer
    const packetLanes = [-3.5, -2, -1, 1, 2, 3.5];
    packetLanes.forEach((lane, idx) => {
      const pz = (scroll * 1.15 + idx * 0.19) % 1;
      const zH = Math.pow(pz, 2.25);
      const zT = Math.pow(Math.max(0, pz - 0.16), 2.25);
      const xH = vpX + lane * spreadTop + (lane * spreadBot - lane * spreadTop) * zH;
      const yH = horizonY + zH * floorH;
      const xT = vpX + lane * spreadTop + (lane * spreadBot - lane * spreadTop) * zT;
      const yT = horizonY + zT * floorH;
      const col = idx % 2 === 0 ? '#22d3ee' : '#e879f9';

      const g = ctx.createLinearGradient(xT, yT, xH, yH);
      g.addColorStop(0, `${col}00`);
      g.addColorStop(0.7, `${col}ee`);
      g.addColorStop(1, '#ffffff');
      ctx.strokeStyle = g;
      ctx.lineWidth = 2.2 + zH * 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(xT, yT);
      ctx.lineTo(xH, yH);
      ctx.stroke();

      const sz = (10 + zH * 16) * (w / 768);
      ctx.drawImage(this.glow(col, 24), xH - sz / 2, yH - sz / 2, sz, sz);
    });

    // Optional mirrored cyber ceiling
    if (includeCeiling) {
      const ceilH = horizonY * 0.48;
      ctx.beginPath();
      for (let i = 1; i <= 5; i += 1) {
        const z = (i + (scroll % 1)) / 6;
        const y = ceilH * (1 - Math.pow(z, 2.1));
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.strokeStyle = `${primaryColor}2a`;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.beginPath();
      for (let i = -5; i <= 5; i += 1) {
        if (Math.abs(i) < 2) continue;
        ctx.moveTo(vpX + i * w * 0.045, ceilH * 0.85);
        ctx.lineTo(vpX + i * w * 0.145, 0);
      }
      ctx.strokeStyle = `${accentColor}26`;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    // Receding 3D rotating diamond portal tunnel gates
    if (includePortal) {
      for (let k = 0; k < 4; k += 1) {
        const tz = (portalPhase * 0.9 + k * 0.25) % 1;
        const rad = (34 + Math.pow(tz, 1.95) * 340) * (w / 768);
        const pAlpha = Math.sin(tz * Math.PI) * 0.56;
        const spin = yawShift * 0.35 + k * 0.08;
        const col = k % 2 === 0 ? primaryColor : accentColor;
        ctx.save();
        ctx.globalAlpha = alpha * pAlpha;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6 + tz * 1.6;
        ctx.beginPath();
        for (let v = 0; v <= 4; v += 1) {
          const ang = spin + v * (Math.PI / 2);
          const px = vpX + Math.cos(ang) * rad;
          const py = horizonY + Math.sin(ang) * rad * 0.58;
          if (v === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // Dual-pass glowing horizon rail
    ctx.strokeStyle = `${primaryColor}55`;
    ctx.lineWidth = Math.max(5, w / 160);
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(w, horizonY);
    ctx.stroke();
    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = Math.max(1.8, w / 460);
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(w, horizonY);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(w, horizonY);
    ctx.stroke();

    ctx.restore();
  }

  private drawCyberRing(
    ctx: CanvasRenderingContext2D,
    cx: number,
    horizonY: number,
    radius: number,
    alpha: number
  ): void {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    const aura = ctx.createRadialGradient(cx, horizonY, radius * 0.35, cx, horizonY, radius * 1.55);
    aura.addColorStop(0, 'rgba(232,121,249,0.28)');
    aura.addColorStop(0.55, 'rgba(34,211,238,0.16)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, horizonY, radius * 1.55, Math.PI, 0);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, horizonY, radius, Math.PI, 0);
    ctx.closePath();
    ctx.clip();
    const grad = ctx.createLinearGradient(cx, horizonY - radius, cx, horizonY);
    grad.addColorStop(0, '#fde047');
    grad.addColorStop(0.42, '#f472b6');
    grad.addColorStop(0.78, '#e879f9');
    grad.addColorStop(1, '#22d3ee');
    ctx.fillStyle = grad;
    const bandStep = Math.max(8, radius * 0.085);
    for (let y = horizonY - radius; y < horizonY; y += bandStep) {
      const progress = (y - (horizonY - radius)) / radius;
      const thick = Math.max(1.8, bandStep * 0.74 * (1 - progress * 0.68));
      ctx.fillRect(cx - radius, y, radius * 2, thick);
    }
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * 0.82;
    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, horizonY, radius, Math.PI, 0);
    ctx.stroke();
    ctx.restore();
  }

  private drawLaunchPad(
    ctx: CanvasRenderingContext2D,
    padX: number,
    padY: number,
    scale: number,
    alpha: number,
    pulse: number
  ): void {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    const rx = (56 + Math.sin(pulse * 6) * 2.5) * scale;
    const ry = 13.5 * scale;

    const halo = ctx.createRadialGradient(padX, padY, 4, padX, padY, rx * 1.45);
    halo.addColorStop(0, 'rgba(34, 211, 238, 0.52)');
    halo.addColorStop(0.5, 'rgba(232, 121, 249, 0.22)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.ellipse(padX, padY, rx * 1.45, ry * 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#67e8f9cc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(padX, padY, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#e879f9bb';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(padX, padY, rx * 0.62, ry * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffffffcc';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.ellipse(padX, padY, rx * 0.26, ry * 0.28, 0, 0, Math.PI * 2);
    ctx.stroke();

    const sp = this.glow('#22d3ee', 16);
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 + pulse * 0.45;
      const bx = padX + Math.cos(a) * rx;
      const by = padY + Math.sin(a) * ry;
      const sz = 10 * scale;
      ctx.drawImage(sp, bx - sz / 2, by - sz / 2, sz, sz);
    }
    ctx.restore();
  }

  private droneFlightPoint(
    padX: number,
    padY: number,
    idx: number,
    total: number,
    tx: number,
    ty: number,
    progress: number,
    scale: number
  ): { x: number; y: number; sx: number; sy: number; c1x: number; c1y: number; c2x: number; c2y: number } {
    const seedAng = idx * 2.39996;
    const seedRad = Math.sqrt(((idx % 48) + 0.5) / 48);
    const sx = padX + Math.cos(seedAng) * seedRad * 36 * scale;
    const sy = padY + Math.sin(seedAng) * seedRad * 7 * scale;

    const stagger = (idx / Math.max(1, total)) * 0.34;
    const localT = clamp01((progress - stagger) / Math.max(0.01, 1 - stagger));
    const ease = 1 - Math.pow(1 - localT, 2.35);

    const side = tx < padX ? -1 : 1;
    const climb = Math.max(132 * scale, (padY - ty) * 0.56);
    const c1x = padX + side * (24 + (idx % 5) * 14) * scale;
    const c1y = padY - climb - (idx % 4) * 18 * scale;
    const c2x = tx + side * (16 - (idx % 3) * 8) * scale;
    const c2y = ty + Math.max(48 * scale, (padY - ty) * 0.14);

    const u = 1 - ease;
    const x = u * u * u * sx + 3 * u * u * ease * c1x + 3 * u * ease * ease * c2x + ease * ease * ease * tx;
    const y = u * u * u * sy + 3 * u * u * ease * c1y + 3 * u * ease * ease * c2y + ease * ease * ease * ty;
    return { x, y, sx, sy, c1x, c1y, c2x, c2y };
  }

  private drawDroneTrails(
    ctx: CanvasRenderingContext2D,
    padX: number,
    padY: number,
    targets: ReadonlyArray<{ x: number; y: number }>,
    count: number,
    alpha: number,
    scale: number
  ): void {
    if (alpha <= 0.01 || targets.length === 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    for (let i = 0; i < count; i += 1) {
      const idx = Math.floor((i / count) * targets.length);
      const pt = targets[idx];
      if (!pt) continue;
      const fp = this.droneFlightPoint(padX, padY, idx, targets.length, pt.x, pt.y, 1, scale);
      const col = PALETTE[i % PALETTE.length]!;
      const grad = ctx.createLinearGradient(fp.sx, fp.sy, pt.x, pt.y);
      grad.addColorStop(0, '#67e8f966');
      grad.addColorStop(0.35, `${col}3d`);
      grad.addColorStop(1, `${col}88`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(1.1, 1.3 * scale);
      ctx.beginPath();
      ctx.moveTo(fp.sx, fp.sy);
      ctx.bezierCurveTo(fp.c1x, fp.c1y, fp.c2x, fp.c2y, pt.x, pt.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private projectFormation(
    pts3D: ReadonlyArray<Vec3>,
    cx: number,
    cy: number,
    scale: number,
    yaw: number,
    pitch: number
  ): Projected[] {
    const out: Projected[] = [];
    for (let i = 0; i < pts3D.length; i += 1) {
      const p3 = pts3D[i]!;
      const pr = this.project(p3[0] * scale, p3[1] * scale, p3[2] * scale, cx, cy, yaw, pitch, 580 * Math.max(0.75, scale));
      out.push({ x: pr.x, y: pr.y, z: pr.z, persp: pr.persp, origX: p3[0], idx: i });
    }
    out.sort((a, b) => b.z - a.z);
    return out;
  }

  private drawDrones3D(
    ctx: CanvasRenderingContext2D,
    projected: ReadonlyArray<Projected>,
    waveShift: number,
    dotSize: number,
    alpha: number,
    scale: number
  ): void {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const depthSpan = Math.max(180, 280 * scale);
    for (let i = 0; i < projected.length; i += 1) {
      const pt = projected[i]!;
      const depthNorm = clamp01(0.58 - pt.z / depthSpan);
      const t = ((pt.origX + 240) / 480 + waveShift) % 1;
      const cIdx = Math.floor(((t + 1) % 1) * PALETTE.length);
      const sp = this.glow(PALETTE[cIdx]!, 40);
      const sz = dotSize * pt.persp * (0.72 + depthNorm * 0.58);
      ctx.globalAlpha = alpha * (0.34 + depthNorm * 0.66);
      ctx.drawImage(sp, pt.x - sz / 2, pt.y - sz / 2, sz, sz);
    }
    ctx.restore();
  }

  /** True 3D laser truss fans projecting down and sweeping in yaw/pitch space. */
  private drawLaserFan3D(
    ctx: CanvasRenderingContext2D,
    emitterX: number,
    color: string,
    baseAngle: number,
    spread: number,
    rays: number,
    length: number,
    alpha: number,
    sway: number,
    tilt3D: number
  ): void {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < rays; i += 1) {
      const frac = rays === 1 ? 0 : i / (rays - 1) - 0.5;
      const ang = baseAngle + frac * spread + sway;
      const depthFactor = 0.85 + Math.cos(frac * Math.PI + tilt3D) * 0.25;
      const rayLen = length * depthFactor;
      const ex = emitterX + Math.sin(ang) * rayLen;
      const ey = Math.cos(ang) * rayLen;

      const wedge = 18 * depthFactor;
      const a1 = Math.round(alpha * 72).toString(16).padStart(2, '0');
      const a2 = Math.round(alpha * 26).toString(16).padStart(2, '0');
      const gradW = ctx.createLinearGradient(emitterX, 2, ex, ey);
      gradW.addColorStop(0, `${color}${a1}`);
      gradW.addColorStop(0.55, `${color}${a2}`);
      gradW.addColorStop(1, `${color}00`);
      ctx.fillStyle = gradW;
      ctx.beginPath();
      ctx.moveTo(emitterX, 2);
      ctx.lineTo(ex - wedge, ey);
      ctx.lineTo(ex + wedge, ey);
      ctx.closePath();
      ctx.fill();

      const gradL = ctx.createLinearGradient(emitterX, 2, ex, ey);
      gradL.addColorStop(0, '#ffffff');
      gradL.addColorStop(0.28, `${color}dd`);
      gradL.addColorStop(1, `${color}00`);
      ctx.strokeStyle = gradL;
      ctx.lineWidth = Math.max(1.2, 1.65 * depthFactor);
      ctx.beginPath();
      ctx.moveTo(emitterX, 2);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }
    ctx.drawImage(this.glow(color, 34), emitterX - 18, -12, 36, 36);
    ctx.restore();
  }

  /** True 3D-projected live concert laser typography with emitter-to-tip beam cone. */
  private drawLaserText3D(
    ctx: CanvasRenderingContext2D,
    text: string,
    cx: number,
    cy: number,
    charH: number,
    color: string,
    progress: number,
    emitterX: number,
    showBeam: boolean,
    lineW: number,
    yaw: number,
    pitch: number
  ): void {
    if (progress <= 0.005) return;
    const { segments, totalLen } = this.getLaserSegments(text, charH);
    const targetLen = totalLen * clamp01(progress);

    const projectSegs = () => {
      const out: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      let drawn = 0;
      let tipX = cx;
      let tipY = cy;
      const fov = 720 * Math.max(0.6, charH / 40);
      for (const seg of segments) {
        if (drawn >= targetLen) break;
        const take = Math.min(1, (targetLen - drawn) / seg.len);
        const ex = seg.x1 + (seg.x2 - seg.x1) * take;
        const ey = seg.y1 + (seg.y2 - seg.y1) * take;
        const p1 = this.project(seg.x1, seg.y1, seg.z1, cx, cy, yaw, pitch, fov);
        const p2 = this.project(ex, ey, seg.z2, cx, cy, yaw, pitch, fov);
        out.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
        tipX = p2.x;
        tipY = p2.y;
        drawn += seg.len;
      }
      return { out, tipX, tipY };
    };

    const { out, tipX, tipY } = projectSegs();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const tracePath = () => {
      ctx.beginPath();
      for (const s of out) {
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
      }
      ctx.stroke();
    };

    ctx.strokeStyle = `${color}55`;
    ctx.lineWidth = lineW * 3.8;
    tracePath();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineW * 1.45;
    tracePath();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = lineW * 0.55;
    tracePath();

    if (showBeam && progress < 0.999) {
      const grad = ctx.createLinearGradient(emitterX, 0, tipX, tipY);
      grad.addColorStop(0, `${color}bb`);
      grad.addColorStop(0.75, `${color}66`);
      grad.addColorStop(1, '#ffffff');
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(2.4, lineW);
      ctx.beginPath();
      ctx.moveTo(emitterX, 2);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      ctx.strokeStyle = '#ffffffcc';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(emitterX, 2);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      const fsz = Math.max(36, lineW * 15);
      ctx.drawImage(this.glow(color, 44), tipX - fsz / 2, tipY - fsz / 2, fsz, fsz);
    }
    ctx.restore();
  }

  /** True 3D ballistic firework shells projected with perspective + depth dimming. */
  private drawShell3D(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    color: string,
    type: ShellType,
    count: number,
    rng: () => number,
    progress: number,
    yaw: number,
    pitch: number
  ): void {
    if (progress <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const white = this.glow('#fffef2', 40);
    const fade = progress > 0.8 ? Math.max(0, 1 - (progress - 0.8) / 0.3) : 1;
    const ease = 1 - Math.pow(1 - Math.min(1, progress), 2.35);
    const shellScale = Math.max(0.5, radius / 80);
    const shellFov = 520 * shellScale;

    // Core detonation flash
    ctx.globalAlpha = fade;
    const cs = (progress < 0.25 ? 48 : 26) * shellScale;
    ctx.drawImage(white, cx - cs / 2, cy - cs / 2, cs, cs);

    const buildParticles = (): Array<{ sx: number; sy: number; ex: number; ey: number; z: number; persp: number; col: string; isFork?: boolean }> => {
      const list: Array<{ sx: number; sy: number; ex: number; ey: number; z: number; persp: number; col: string; isFork?: boolean }> = [];
      if (type === 'saturn' || type === 'ring') {
        const rings = type === 'saturn' ? 2 : 1;
        for (let rIdx = 0; rIdx < rings; rIdx += 1) {
          const rScale = rIdx === 1 ? 0.56 : 1;
          const rTilt = rIdx === 1 ? Math.PI * 0.42 : 0.32;
          const rc = rIdx === 1 ? '#fde047' : color;
          const rcCount = rIdx === 1 ? Math.floor(count * 0.65) : count;
          for (let i = 0; i < rcCount; i += 1) {
            const ang = (i / rcCount) * Math.PI * 2;
            const d = radius * rScale * (0.94 + rng() * 0.1) * ease;
            const lx = Math.cos(ang) * d;
            const ly = Math.sin(ang) * d * Math.sin(rTilt);
            const lz = Math.sin(ang) * d * Math.cos(rTilt);
            const pTail = this.project(lx * 0.68, ly * 0.68, lz * 0.68, cx, cy, yaw, pitch, shellFov);
            const pTip = this.project(lx, ly + 6 * shellScale * ease * ease, lz, cx, cy, yaw, pitch, shellFov);
            list.push({ sx: pTail.x, sy: pTail.y, ex: pTip.x, ey: pTip.y, z: pTip.z, persp: pTip.persp, col: rc });
          }
        }
        return list;
      }

      const dirs = getSphereDirections(count);
      const tailFactor = type === 'willow' ? 0.24 : type === 'chrys' ? 0.34 : 0.68;
      for (let i = 0; i < dirs.length; i += 1) {
        const dir = dirs[i]!;
        const speedVar = type === 'willow' ? 0.72 + rng() * 0.35 : 0.78 + rng() * 0.26;
        const d = radius * speedVar * ease;
        const droop =
          type === 'willow' ? (24 * shellScale + d * 0.62) * Math.pow(ease, 1.5) :
          type === 'chrys' ? (8 * shellScale + d * 0.15) * ease * ease :
          6 * shellScale * ease * ease;

        const pTail = this.project(
          dir[0] * d * tailFactor,
          dir[1] * d * tailFactor + droop * 0.15,
          dir[2] * d * tailFactor,
          cx,
          cy,
          yaw,
          pitch,
          shellFov
        );
        const pTip = this.project(dir[0] * d, dir[1] * d + droop, dir[2] * d, cx, cy, yaw, pitch, shellFov);
        list.push({ sx: pTail.x, sy: pTail.y, ex: pTip.x, ey: pTip.y, z: pTip.z, persp: pTip.persp, col: color });

        if (type === 'crossette' && progress > 0.45 && i % 2 === 0) {
          const split = 18 * shellScale * (progress - 0.35);
          for (const side of [-1, 1]) {
            const pFork = this.project(
              dir[0] * d + dir[2] * side * split,
              dir[1] * d + droop + side * split * 0.45,
              dir[2] * d - dir[0] * side * split,
              cx,
              cy,
              yaw,
              pitch,
              shellFov
            );
            list.push({ sx: pTip.x, sy: pTip.y, ex: pFork.x, ey: pFork.y, z: pFork.z, persp: pFork.persp, col: '#fffef0', isFork: true });
          }
        }
      }
      return list;
    };

    const particles = buildParticles().sort((a, b) => b.z - a.z);
    for (const pt of particles) {
      const depthAlpha = clamp01(0.62 - pt.z / (radius * 2.2));
      ctx.globalAlpha = fade * (0.36 + depthAlpha * 0.64);
      const grad = ctx.createLinearGradient(pt.sx, pt.sy, pt.ex, pt.ey);
      grad.addColorStop(0, `${pt.col}00`);
      grad.addColorStop(0.68, `${pt.col}cc`);
      grad.addColorStop(1, '#fffef0');
      ctx.strokeStyle = grad;
      ctx.lineWidth = (pt.isFork ? 1.15 : type === 'willow' ? 1.65 : 1.9) * shellScale * pt.persp;
      ctx.beginPath();
      if (type === 'willow' && !pt.isFork) {
        ctx.moveTo(pt.sx, pt.sy);
        ctx.quadraticCurveTo((pt.sx + pt.ex) / 2, pt.sy - 8 * shellScale * ease * pt.persp, pt.ex, pt.ey);
      } else {
        ctx.moveTo(pt.sx, pt.sy);
        ctx.lineTo(pt.ex, pt.ey);
      }
      ctx.stroke();

      const sp = this.glow(pt.col, 40);
      const sz = (pt.isFork ? 7.5 : type === 'ring' || type === 'saturn' ? 12 : 9.5 + rng() * 4.5) * shellScale * pt.persp * (fade * 0.65 + 0.35);
      ctx.drawImage(sp, pt.ex - sz / 2, pt.ey - sz / 2, sz, sz);
    }
    ctx.restore();
  }

  private drawRocket(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    ex: number,
    ey: number,
    color: string,
    scale: number
  ): void {
    const grad = ctx.createLinearGradient(sx, sy, ex, ey);
    grad.addColorStop(0, `${color}00`);
    grad.addColorStop(0.55, `${color}66`);
    grad.addColorStop(1, '#fffef2');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.6 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo((sx + ex) / 2 + (ex > sx ? -22 * scale : 22 * scale), (sy + ey) / 2 + 22 * scale, ex, ey);
    ctx.stroke();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sz = 26 * scale;
    ctx.drawImage(this.glow('#fde047', 26), ex - sz / 2, ey - sz / 2, sz, sz);
    ctx.restore();
  }

  private drawStrobes(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    rng: () => number,
    count: number,
    alpha: number,
    scale: number
  ): void {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    const white = this.glow('#fffef2', 18);
    for (let i = 0; i < count; i += 1) {
      const x = 20 + rng() * (w - 40);
      const y = 18 + rng() * (h - 42);
      const sz = (5 + rng() * 8.5) * scale;
      ctx.drawImage(white, x - sz / 2, y - sz / 2, sz, sz);
    }
    ctx.restore();
  }

  render({
    ctx,
    width: w,
    height: h,
    mode,
    shape,
    cameraMode = 'both',
    year,
    elapsedMs,
    durationMs,
    onLabel,
  }: RenderParams): void {
    ctx.clearRect(0, 0, w, h);
    const p = clamp01(elapsedMs / durationMs);
    const isPortrait = h > w;
    // Scale relative to width on portrait so tall wall displays fill symmetrically.
    const scale = isPortrait ? (w / 768) * 1.16 : Math.min(w / 768, h / 432);
    const scroll = elapsedMs / 920;
    const fadeIn = clamp01(elapsedMs / 650);
    const fadeOut = elapsedMs > durationMs - 650 ? clamp01((durationMs - elapsedMs) / 650) : 1;
    const rng = mulberry32(year * 13 + shape.length * 61);
    const e1 = w * 0.16;
    const e2 = w * 0.5;
    const e3 = w * 0.84;
    const sway = Math.sin(p * Math.PI * 4) * 0.22;

    // Camera choreography:
    // - 'subject': steady camera, subjects spin & showcase cleanly
    // - 'orbit':   flying camera sweeps through 3D space around the arena
    // - 'both':    sweeping camera orbit + counter-rotating 3D subjects
    const orbitAmp = cameraMode === 'subject' ? 0.08 : cameraMode === 'orbit' ? 0.58 : 0.36;
    const pitchAmp = cameraMode === 'subject' ? 0.03 : cameraMode === 'orbit' ? 0.16 : 0.11;
    const subjectSpin = cameraMode === 'orbit' ? 0.2 : cameraMode === 'subject' ? 1.15 : 1.0;
    const camYaw = Math.sin(p * Math.PI * 2) * orbitAmp;
    const camPitch = 0.08 + Math.sin(p * Math.PI * 2.5 + 0.4) * pitchAmp;
    const horizonShift = Math.sin(p * Math.PI * 2.5) * (cameraMode === 'subject' ? 0 : h * 0.035);

    const padX = w * 0.5 + camYaw * w * (cameraMode === 'subject' ? 0 : 0.08);
    const padY = h * 0.905 + horizonShift * 0.35;
    const yearText = String(year);

    // 1. PURE 3D TRON LASERS
    if (mode === 'lasers') {
      onLabel?.(p < 0.28 ? 'Tron Grid Online' : '3D Laser Trace');
      const horizonY = h * 0.61 + horizonShift;
      const ringX = w / 2 + camYaw * w * 0.08;
      this.drawCyberRing(ctx, ringX, horizonY, 134 * scale, 0.88 * fadeIn * fadeOut);
      this.drawTronGrid(ctx, w, h, horizonY, scroll * 1.35, fadeIn * fadeOut, '#22d3ee', '#e879f9', true, true, p * 2.2, camYaw);
      this.drawLaserFan3D(ctx, e1, '#e879f9', 0.48, 0.72, 6, h * 1.12, 0.58 * fadeOut, sway, p * 3 + camYaw);
      this.drawLaserFan3D(ctx, e2, '#22d3ee', 0, 1.15, 7, h * 1.08, 0.44 * fadeOut, -sway * 0.5, p * 3 - camYaw);
      this.drawLaserFan3D(ctx, e3, '#34d399', -0.48, 0.72, 6, h * 1.12, 0.58 * fadeOut, sway, p * 3 + camYaw);

      const t1 = clamp01((p - 0.1) / 0.34);
      const t2 = clamp01((p - 0.36) / 0.3);
      const t3 = clamp01((p - 0.62) / 0.22);
      const textYaw = camYaw * (cameraMode === 'subject' ? 0.5 : 0.95);
      if (isPortrait) {
        this.drawLaserText3D(ctx, 'HAPPY', w / 2, h * 0.23, 62 * scale, '#22d3ee', clamp01(t1 * 1.6), e2, t1 < 0.62, 3.3 * scale, textYaw, camPitch);
        this.drawLaserText3D(ctx, 'NEW YEAR', w / 2, h * 0.33, 56 * scale, '#22d3ee', clamp01((t1 - 0.35) / 0.65), e2, t1 >= 0.35 && t1 < 0.98, 3.2 * scale, textYaw, camPitch);
      } else {
        this.drawLaserText3D(ctx, 'HAPPY NEW YEAR', w / 2, h * 0.33, 48 * scale, '#22d3ee', t1, e2, t1 < 0.98, 3.1 * scale, textYaw, camPitch);
      }
      this.drawLaserText3D(ctx, yearText, w / 2, h * (isPortrait ? 0.5 : 0.55), (isPortrait ? 112 : 94) * scale, '#fde047', t2, e1, t2 > 0 && t2 < 0.98, 4.2 * scale, -textYaw * 0.85, camPitch);
      if (t3 > 0) this.drawLaserText3D(ctx, 'CHEERS!', w / 2, h * (isPortrait ? 0.72 : 0.78), (isPortrait ? 38 : 29) * scale, '#e879f9', t3, e3, t3 < 0.98, 2.5 * scale, textYaw * 0.7, camPitch);
      this.drawStrobes(ctx, w, h, rng, 26, 0.55 * fadeOut, scale);
      return;
    }

    // 2. PURE 3D FIREWORKS
    if (mode === 'fireworks') {
      onLabel?.(p < 0.24 ? '3D Pyro Launch' : p < 0.72 ? '3D Aerial Bouquet' : 'Willow Finale');
      const bp = clamp01((p - 0.08) / 0.82);
      const fwYaw = camYaw + (p * 0.95 - 0.45) * subjectSpin;
      const fwPitch = 0.16 + camPitch * 0.7;
      if (p < 0.32) {
        this.drawRocket(ctx, w * 0.15, h + 8, w * 0.18, h * 0.3, '#f43f5e', scale);
        this.drawRocket(ctx, w * 0.85, h + 8, w * 0.82, h * 0.28, '#22d3ee', scale);
        this.drawRocket(ctx, w * 0.5, h + 8, w * 0.5, h * 0.24, '#fde047', scale);
      }
      this.drawShell3D(ctx, w * 0.5, h * (isPortrait ? 0.22 : 0.32), 118 * scale, '#fbbf24', 'willow', 54, rng, Math.max(0.14, bp), fwYaw, fwPitch);
      this.drawShell3D(ctx, w * 0.22, h * (isPortrait ? 0.36 : 0.3), 84 * scale, '#f43f5e', 'saturn', 36, rng, Math.max(0.1, bp * 1.04), fwYaw * 1.2, fwPitch);
      this.drawShell3D(ctx, w * 0.78, h * (isPortrait ? 0.36 : 0.29), 86 * scale, '#22d3ee', 'chrys', 42, rng, Math.max(0.1, bp * 0.98), -fwYaw, fwPitch);
      this.drawShell3D(ctx, w * 0.32, h * (isPortrait ? 0.54 : 0.6), 72 * scale, '#e879f9', 'crossette', 28, rng, Math.max(0, (p - 0.18) / 0.76), fwYaw, fwPitch);
      this.drawShell3D(ctx, w * 0.68, h * (isPortrait ? 0.54 : 0.59), 74 * scale, '#34d399', 'peony', 34, rng, Math.max(0, (p - 0.22) / 0.74), -fwYaw, fwPitch);
      this.drawShell3D(ctx, w * 0.18, h * (isPortrait ? 0.7 : 0.64), 56 * scale, '#fde047', 'ring', 24, rng, Math.max(0, (p - 0.34) / 0.62), fwYaw * 1.4, fwPitch);
      this.drawShell3D(ctx, w * 0.82, h * (isPortrait ? 0.7 : 0.64), 56 * scale, '#f472b6', 'ring', 24, rng, Math.max(0, (p - 0.34) / 0.62), -fwYaw * 1.4, fwPitch);
      if (isPortrait) {
        // Fill the tall top crown on 9:16 wall displays
        this.drawShell3D(ctx, w * 0.5, h * 0.44, 90 * scale, '#fde047', 'saturn', 32, rng, Math.max(0, (p - 0.28) / 0.68), -fwYaw * 1.3, fwPitch);
      }
      this.drawStrobes(ctx, w, h, rng, 46, fadeOut, scale);
      return;
    }

    // 3. PURE 3D ROTATING DRONES (single launch pad -> curved flight paths -> morph)
    if (mode === 'drones') {
      const morphShape: NewYearDroneShape = shape === 'year' ? 'star' : 'year';
      const rawA = this.getFormation3D(shape, year);
      const rawB = this.getFormation3D(morphShape, year);
      const yaw =
        camYaw +
        (shape === 'year'
          ? Math.sin(p * Math.PI * 2.2 - 0.6) * 0.52 * subjectSpin
          : p * Math.PI * 2.2 * subjectSpin);
      const pitch = camPitch + 0.06 + Math.sin(p * Math.PI * 3) * 0.1 * subjectSpin;
      const projA = this.projectFormation(rawA, w * 0.5, h * 0.46, 1.06 * scale, yaw, pitch);
      const projTargets = projA.map((pt) => ({ x: pt.x, y: pt.y }));

      this.drawTronGrid(ctx, w, h, h * 0.76 + horizonShift * 0.6, scroll * 0.65, 0.46 * fadeIn * fadeOut, '#22d3ee', '#818cf8', false, false, 0, camYaw);
      this.drawLaunchPad(ctx, padX, padY, scale, 0.95 * fadeIn * fadeOut, p * 4);

      if (p < 0.3) {
        onLabel?.('3D Drone Launch');
        const rise = p / 0.3;
        const flying: Projected[] = projA.map((pt) => {
          const fp = this.droneFlightPoint(padX, padY, pt.idx, projA.length, pt.x, pt.y, rise, scale);
          return { ...pt, x: fp.x, y: fp.y };
        });
        this.drawDroneTrails(ctx, padX, padY, projTargets, 28, 0.88, scale);
        this.drawDrones3D(ctx, flying, p * 2.2, 12 * scale, 1, scale);
      } else if (p < 0.6) {
        onLabel?.(shape === 'year' ? `3D ${year}` : `3D ${shape.toUpperCase()}`);
        const aura = ctx.createRadialGradient(w / 2, h * 0.46, 20, w / 2, h * 0.46, 280 * scale);
        aura.addColorStop(0, 'rgba(34,211,238,0.22)');
        aura.addColorStop(0.5, 'rgba(232,121,249,0.12)');
        aura.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = aura;
        ctx.fillRect(0, 0, w, h);
        this.drawDroneTrails(ctx, padX, padY, projTargets, 20, 0.34, scale);
        this.drawDrones3D(ctx, projA, p * 2.6, 13.5 * scale, 1, scale);
      } else {
        onLabel?.(`Morph → ${morphShape === 'year' ? year : morphShape.toUpperCase()}`);
        const eased = smoothstep((p - 0.6) / 0.28);
        const morphed: Vec3[] =
          rawB.length === 0
            ? rawA
            : rawA.map((a, i) => {
                const b = rawB[i % rawB.length]!;
                return [
                  a[0] + (b[0] - a[0]) * eased,
                  a[1] + (b[1] - a[1]) * eased,
                  a[2] + (b[2] - a[2]) * eased,
                ];
              });
        const projM = this.projectFormation(morphed, w * 0.5, h * 0.46, 1.04 * scale, p * Math.PI * 2.1, pitch);
        this.drawDrones3D(ctx, projM, p * 3.1, 13.5 * scale, fadeOut, scale);
      }
      this.drawStrobes(ctx, w, h, rng, 26, 0.65 * fadeOut, scale);
      return;
    }

    // 4 & 5. FULL SET (manual button) & COMBO HIGHLIGHT (random auto)
    const horizonY = h * 0.68 + horizonShift * 0.7;
    const isFull = mode === 'full';

    if (p < (isFull ? 0.1 : 0.14)) {
      onLabel?.('Grid Blackout');
      const lp = p / (isFull ? 0.1 : 0.14);
      this.drawTronGrid(ctx, w, h, horizonY, scroll, lp, '#22d3ee', '#e879f9', false, true, p * 2.4, camYaw);
      this.drawLaserFan3D(ctx, e2, '#22d3ee', 0, 0.9, 5, h, lp * 0.55, sway * 0.5, p * 3);
      return;
    }

    this.drawCyberRing(ctx, w / 2 + camYaw * w * 0.06, horizonY, 96 * scale, 0.18 * fadeOut);
    this.drawTronGrid(ctx, w, h, horizonY, scroll * 1.15, 0.88 * fadeOut, '#22d3ee', '#e879f9', true, false, p * 1.8, camYaw);
    this.drawLaunchPad(ctx, padX, padY, scale, 0.94 * fadeOut, p * 4);

    if (p < (isFull ? 0.28 : 0.34)) {
      onLabel?.('Single-Pad 3D Launch');
      const lp = clamp01((p - (isFull ? 0.1 : 0.14)) / (isFull ? 0.18 : 0.2));
      this.drawLaserFan3D(ctx, e1, '#e879f9', 0.48, 0.64, 5, h * 1.08, 0.56, sway, p * 3);
      this.drawLaserFan3D(ctx, e3, '#34d399', -0.48, 0.64, 5, h * 1.08, 0.56, -sway, p * 3);
      this.drawRocket(ctx, w * 0.15, h + 8, w * 0.17, h * (0.6 - lp * 0.34), '#f43f5e', scale);
      this.drawRocket(ctx, w * 0.85, h + 8, w * 0.83, h * (0.6 - lp * 0.34), '#22d3ee', scale);

      const raw = this.getFormation3D(shape, year);
      const proj = this.projectFormation(raw, w * 0.5, h * 0.55, 0.94 * scale, -0.32, 0.14);
      const rising: Projected[] = proj.map((pt) => {
        const fp = this.droneFlightPoint(padX, padY, pt.idx, proj.length, pt.x, pt.y, lp, scale);
        return { ...pt, x: fp.x, y: fp.y };
      });
      this.drawDroneTrails(ctx, padX, padY, proj.map((pt) => ({ x: pt.x, y: pt.y })), 26, 0.85, scale);
      this.drawDrones3D(ctx, rising, p * 2.5, 11.8 * scale, 1, scale);
      return;
    }

    if (p < (isFull ? 0.78 : 0.76)) {
      onLabel?.(isFull ? (p < 0.52 ? '3D Morph + Pyro Salvo' : 'Grid + Laser Peak') : '3D Arena Peak');
      this.drawLaserFan3D(ctx, e1, '#e879f9', 0.5, 0.62, 5, h * 1.08, 0.48, sway * 0.8, p * 3);
      this.drawLaserFan3D(ctx, e2, '#22d3ee', 0, 1.05, 5, h * 1.02, 0.28, -sway * 0.4, p * 3);
      this.drawLaserFan3D(ctx, e3, '#34d399', -0.5, 0.62, 5, h * 1.08, 0.48, sway * 0.8, p * 3);

      const fwP = clamp01((p - 0.26) / 0.48);
      this.drawShell3D(ctx, w * 0.15, h * 0.34, 78 * scale, '#f43f5e', 'saturn', 32, rng, Math.max(0.25, fwP), camYaw * 1.5, 0.18);
      this.drawShell3D(ctx, w * 0.85, h * 0.33, 84 * scale, '#22d3ee', 'chrys', 38, rng, Math.max(0.25, fwP * 0.96), -camYaw * 1.3, 0.16);
      this.drawShell3D(ctx, w * 0.21, h * 0.7, 56 * scale, '#fbbf24', 'willow', 30, rng, Math.max(0.2, fwP * 0.9), camYaw, 0.15);
      this.drawShell3D(ctx, w * 0.79, h * 0.69, 60 * scale, '#fbbf24', 'willow', 32, rng, Math.max(0.2, fwP * 0.9), -camYaw, 0.15);

      const raw = this.getFormation3D(shape, year);
      const secondary: NewYearDroneShape = shape === 'year' ? 'star' : 'year';
      let activePts = raw;
      if (isFull && p > 0.46 && p < 0.64) {
        const m = smoothstep((p - 0.46) / 0.1);
        const returnM = smoothstep((p - 0.56) / 0.08);
        const mix = p < 0.56 ? m : 1 - returnM;
        const other = this.getFormation3D(secondary, year);
        if (other.length > 0) {
          activePts = raw.map((a, i) => {
            const b = other[i % other.length]!;
            return [a[0] + (b[0] - a[0]) * mix, a[1] + (b[1] - a[1]) * mix, a[2] + (b[2] - a[2]) * mix];
          });
        }
      }
      const yaw =
        camYaw +
        (shape === 'year'
          ? Math.sin((p - 0.32) * Math.PI * 3.0 - 0.55) * 0.44 * subjectSpin
          : (p - 0.32) * Math.PI * 3.2 * subjectSpin);
      const proj = this.projectFormation(activePts, w * 0.5, h * 0.55, 0.94 * scale, yaw, camPitch + 0.06);

      const aura = ctx.createRadialGradient(w / 2, h * 0.55, 16, w / 2, h * 0.55, 240 * scale);
      aura.addColorStop(0, 'rgba(34,211,238,0.16)');
      aura.addColorStop(0.5, 'rgba(232,121,249,0.08)');
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, w, h);

      this.drawDroneTrails(ctx, padX, padY, proj.map((pt) => ({ x: pt.x, y: pt.y })), 20, 0.28, scale);
      this.drawDrones3D(ctx, proj, p * 2.4, 12.2 * scale, 1, scale);

      const laserDraw = clamp01((p - 0.32) / 0.24);
      if (isPortrait) {
        this.drawLaserText3D(ctx, 'HAPPY', w / 2, h * 0.16, 56 * scale, '#22d3ee', clamp01(laserDraw * 1.6), e2, laserDraw < 0.62, 3.0 * scale, camYaw * 0.5, camPitch * 0.6);
        this.drawLaserText3D(ctx, 'NEW YEAR', w / 2, h * 0.23, 50 * scale, '#22d3ee', clamp01((laserDraw - 0.35) / 0.65), e2, laserDraw >= 0.35 && laserDraw < 0.98, 2.9 * scale, camYaw * 0.5, camPitch * 0.6);
      } else {
        this.drawLaserText3D(
          ctx,
          'HAPPY NEW YEAR',
          w / 2,
          h * 0.22,
          39 * scale,
          '#22d3ee',
          laserDraw,
          e2,
          laserDraw < 0.98,
          2.8 * scale,
          camYaw * 0.5,
          camPitch * 0.6
        );
      }
      this.drawStrobes(ctx, w, h, rng, 36, 0.85, scale);
      return;
    }

    // Supernova 3D detonation finale!
    onLabel?.('Supernova Finale!');
    const startP = isFull ? 0.78 : 0.76;
    const sp = clamp01((p - startP) / (1 - startP));
    this.drawLaserFan3D(ctx, e1, '#e879f9', 0.42, 0.78, 6, h * 1.12, 0.62 * fadeOut, sway, p * 3.5);
    this.drawLaserFan3D(ctx, e2, '#fde047', 0, 1.25, 7, h * 1.1, 0.45 * fadeOut, -sway * 0.5, p * 3.5);
    this.drawLaserFan3D(ctx, e3, '#22d3ee', -0.42, 0.78, 6, h * 1.12, 0.62 * fadeOut, sway, p * 3.5);

    this.drawShell3D(ctx, w * 0.19, h * 0.31, 98 * scale, '#fde047', 'willow', 46, rng, 0.65 + sp * 0.35, camYaw * 1.6, 0.18);
    this.drawShell3D(ctx, w * 0.81, h * 0.3, 98 * scale, '#22d3ee', 'chrys', 44, rng, 0.62 + sp * 0.38, -camYaw * 1.6, 0.18);
    this.drawShell3D(ctx, w * 0.5, h * 0.41, 122 * scale, '#e879f9', 'saturn', 40, rng, 0.58 + sp * 0.42, sp * 1.2, 0.22);
    this.drawShell3D(ctx, w * 0.33, h * 0.63, 72 * scale, '#f472b6', 'crossette', 28, rng, 0.72, camYaw, 0.14);
    this.drawShell3D(ctx, w * 0.67, h * 0.62, 72 * scale, '#34d399', 'crossette', 28, rng, 0.72, -camYaw, 0.14);

    // Drones themselves explode outward in 3D space seamlessly from the last formation angle!
    const raw = this.getFormation3D(shape, year);
    const blastYaw =
      camYaw +
      (shape === 'year'
        ? Math.sin((startP - 0.32) * Math.PI * 3.0 - 0.55) * 0.44 * subjectSpin
        : (startP - 0.32) * Math.PI * 3.2 * subjectSpin);
    const blastPitch = camPitch + 0.06;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const cx = w * 0.5;
    const cy = h * 0.55;
    // Brief radial supernova shockwave ring right as detonation begins
    if (sp < 0.38) {
      const ringAlpha = (1 - sp / 0.38) * 0.45 * fadeOut;
      ctx.globalAlpha = ringAlpha;
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = Math.max(1.5, (1 - sp / 0.38) * 6 * scale);
      ctx.beginPath();
      ctx.arc(cx, cy, (20 + sp * 420) * scale, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = fadeOut;
    for (let i = 0; i < raw.length; i += 1) {
      const p3 = raw[i]!;
      const len = Math.hypot(p3[0], p3[1], p3[2]) || 1;
      const blast = (30 + rng() * 145) * sp;
      const ex3 = p3[0] + (p3[0] / len) * blast;
      const ey3 = p3[1] + (p3[1] / len) * blast + 58 * sp * sp;
      const ez3 = p3[2] + (p3[2] / len) * blast;
      const prS = this.project(p3[0] * scale, p3[1] * scale, p3[2] * scale, cx, cy, blastYaw, blastPitch, 580 * scale);
      const prE = this.project(ex3 * scale, ey3 * scale, ez3 * scale, cx, cy, blastYaw, blastPitch, 580 * scale);
      const col = i % 3 === 0 ? '#fde047' : PALETTE[i % PALETTE.length]!;
      ctx.strokeStyle = `${col}77`;
      ctx.lineWidth = 1.6 * scale * prE.persp;
      ctx.beginPath();
      ctx.moveTo(prS.x, prS.y);
      ctx.lineTo(prE.x, prE.y);
      ctx.stroke();
      const sz = (11 + rng() * 7) * scale * prE.persp;
      ctx.drawImage(this.glow(col, 40), prE.x - sz / 2, prE.y - sz / 2, sz, sz);
    }
    ctx.restore();

    if (isPortrait) {
      this.drawLaserText3D(ctx, 'HAPPY', w / 2, h * 0.16, 56 * scale, '#22d3ee', 1, e2, false, 3.0 * scale, camYaw * 0.4, camPitch * 0.5);
      this.drawLaserText3D(ctx, 'NEW YEAR', w / 2, h * 0.23, 50 * scale, '#22d3ee', 1, e2, false, 2.9 * scale, camYaw * 0.4, camPitch * 0.5);
    } else {
      this.drawLaserText3D(ctx, 'HAPPY NEW YEAR', w / 2, h * 0.22, 39 * scale, '#22d3ee', 1, e2, false, 2.8 * scale, camYaw * 0.4, camPitch * 0.5);
    }
    this.drawStrobes(ctx, w, h, rng, 54, fadeOut, scale);
  }
}
