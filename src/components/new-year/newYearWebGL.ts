import type {
  NewYearCameraMode,
  NewYearDroneShape,
  NewYearShowMode,
} from '@/lib/newYearCelebration';
import {
  LASER_FONT,
  PALETTE,
  clamp01,
  getSphereDirections,
  mulberry32,
  smoothstep,
  type Segment3D,
  type ShellType,
  type Vec3,
} from './newYearEngine';

type RGB = readonly [number, number, number];

const PALETTE_RGB: readonly RGB[] = PALETTE.map(hexToRgb);
const CYAN: RGB = hexToRgb('#22d3ee');
const CYAN_SOFT: RGB = hexToRgb('#67e8f9');
const MAGENTA: RGB = hexToRgb('#e879f9');
const PINK: RGB = hexToRgb('#f472b6');
const ROSE: RGB = hexToRgb('#f43f5e');
const EMERALD: RGB = hexToRgb('#34d399');
const GOLD: RGB = hexToRgb('#fbbf24');
const GOLD_BRIGHT: RGB = hexToRgb('#fde047');
const WHITE_WARM: RGB = hexToRgb('#fffef2');
const INDIGO: RGB = hexToRgb('#818cf8');

function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

const TRI_VERT_SRC = `
attribute vec2 aPos;
attribute vec4 aColor;
attribute float aKind;
uniform vec2 uRes;
varying vec4 vColor;
varying float vKind;
void main() {
  vec2 clip = (aPos / uRes) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vColor = aColor;
  vKind = aKind;
}
`;

// vKind in [-1, 1]: SDF glowing laser/neon line quad with sharp white-hot core.
// vKind >= 2.0: soft flat additive triangle (volumetric cones, cyber sun bands, bloom).
const TRI_FRAG_SRC = `
precision mediump float;
varying vec4 vColor;
varying float vKind;
void main() {
  if (vKind > 1.5) {
    gl_FragColor = vec4(vColor.rgb * vColor.a, 1.0);
    return;
  }
  float d = abs(vKind);
  float d2 = d * d;
  float halo = exp(-d2 * 3.6);
  float core = exp(-d2 * 24.0);
  vec3 col = vColor.rgb * (halo * 0.78) + vec3(0.96, 0.99, 1.0) * (core * 0.72);
  gl_FragColor = vec4(col * vColor.a, 1.0);
}
`;

const PT_VERT_SRC = `
attribute vec2 aPos;
attribute float aSize;
attribute vec4 aColor;
uniform vec2 uRes;
uniform float uMaxSize;
varying vec4 vColor;
void main() {
  vec2 clip = (aPos / uRes) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  gl_PointSize = clamp(aSize, 1.0, uMaxSize);
  vColor = aColor;
}
`;

// Pinpoint analytical radial LED glow — razor sharp at any native DPI.
const PT_FRAG_SRC = `
precision mediump float;
varying vec4 vColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float halo = exp(-r2 * 4.6) * (1.0 - r2);
  float core = exp(-r2 * 22.0);
  vec3 col = vColor.rgb * (halo * 0.96) + vec3(1.0) * (core * 0.95);
  gl_FragColor = vec4(col * vColor.a, 1.0);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

// 7 floats per vertex: x, y, r, g, b, a, kind
const TRI_STRIDE = 7;
// 7 floats per point: x, y, size, r, g, b, a
const PT_STRIDE = 7;

export type WebGLRenderParams = {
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

/**
 * Native-resolution WebGL1 3D engine for Raspberry Pi 5 VideoCore VII:
 * - Renders the entire arena spectacle in exactly **2 GPU draw calls/frame**.
 * - Analytical SDF glowing neon quads (bypasses GLES 1px lineWidth clamp).
 * - Analytical radial glow points (zero bilinear sprite upscaling fuzziness).
 * - Zero per-frame JS object allocations (reusable Float32Array VBOs).
 */
export class NewYearWebGLEngine {
  private gl: WebGLRenderingContext;
  private triProg: WebGLProgram;
  private ptProg: WebGLProgram;
  private triBuf: WebGLBuffer;
  private ptBuf: WebGLBuffer;
  private triResLoc: WebGLUniformLocation | null;
  private ptResLoc: WebGLUniformLocation | null;
  private ptMaxLoc: WebGLUniformLocation | null;
  private triAttrs: { pos: number; col: number; kind: number };
  private ptAttrs: { pos: number; size: number; col: number };
  private maxPointSize: number;

  private triData = new Float32Array(24_000 * TRI_STRIDE);
  private triCount = 0;
  private ptData = new Float32Array(4_000 * PT_STRIDE);
  private ptCount = 0;

  private formations3D = new Map<string, Vec3[]>();
  private laserCache = new Map<string, { segments: Segment3D[]; totalLen: number }>();
  private projX = new Float32Array(512);
  private projY = new Float32Array(512);
  private projZ = new Float32Array(512);
  private projP = new Float32Array(512);

  private px = 0;
  private py = 0;
  private pz = 0;
  private pp = 1;

  private constructor(
    gl: WebGLRenderingContext,
    triProg: WebGLProgram,
    ptProg: WebGLProgram,
    triBuf: WebGLBuffer,
    ptBuf: WebGLBuffer
  ) {
    this.gl = gl;
    this.triProg = triProg;
    this.ptProg = ptProg;
    this.triBuf = triBuf;
    this.ptBuf = ptBuf;
    this.triResLoc = gl.getUniformLocation(triProg, 'uRes');
    this.ptResLoc = gl.getUniformLocation(ptProg, 'uRes');
    this.ptMaxLoc = gl.getUniformLocation(ptProg, 'uMaxSize');
    this.triAttrs = {
      pos: gl.getAttribLocation(triProg, 'aPos'),
      col: gl.getAttribLocation(triProg, 'aColor'),
      kind: gl.getAttribLocation(triProg, 'aKind'),
    };
    this.ptAttrs = {
      pos: gl.getAttribLocation(ptProg, 'aPos'),
      size: gl.getAttribLocation(ptProg, 'aSize'),
      col: gl.getAttribLocation(ptProg, 'aColor'),
    };
    const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array | null;
    this.maxPointSize = range && range[1] ? Math.min(256, range[1]) : 64;

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.clearColor(0.008, 0.02, 0.063, 1.0);
  }

  static create(canvas: HTMLCanvasElement): NewYearWebGLEngine | null {
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return null;
    const triProg = createProgram(gl, TRI_VERT_SRC, TRI_FRAG_SRC);
    const ptProg = createProgram(gl, PT_VERT_SRC, PT_FRAG_SRC);
    const triBuf = gl.createBuffer();
    const ptBuf = gl.createBuffer();
    if (!triProg || !ptProg || !triBuf || !ptBuf) {
      if (triProg) gl.deleteProgram(triProg);
      if (ptProg) gl.deleteProgram(ptProg);
      if (triBuf) gl.deleteBuffer(triBuf);
      if (ptBuf) gl.deleteBuffer(ptBuf);
      return null;
    }
    return new NewYearWebGLEngine(gl, triProg, ptProg, triBuf, ptBuf);
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteBuffer(this.triBuf);
    gl.deleteBuffer(this.ptBuf);
    gl.deleteProgram(this.triProg);
    gl.deleteProgram(this.ptProg);
    this.formations3D.clear();
    this.laserCache.clear();
  }

  private ensureTri(extraVerts: number): void {
    const need = (this.triCount + extraVerts) * TRI_STRIDE;
    if (need <= this.triData.length) return;
    const next = new Float32Array(Math.max(need, this.triData.length * 2));
    next.set(this.triData);
    this.triData = next;
  }

  private ensurePt(extraPts: number): void {
    const need = (this.ptCount + extraPts) * PT_STRIDE;
    if (need <= this.ptData.length) return;
    const next = new Float32Array(Math.max(need, this.ptData.length * 2));
    next.set(this.ptData);
    this.ptData = next;
  }

  private ensureDroneBuffers(n: number): void {
    if (n <= this.projX.length) return;
    const next = Math.max(n, this.projX.length * 2);
    this.projX = new Float32Array(next);
    this.projY = new Float32Array(next);
    this.projZ = new Float32Array(next);
    this.projP = new Float32Array(next);
  }

  private pushVert(x: number, y: number, col: RGB, a: number, kind: number): void {
    const o = this.triCount * TRI_STRIDE;
    this.triData[o] = x;
    this.triData[o + 1] = y;
    this.triData[o + 2] = col[0];
    this.triData[o + 3] = col[1];
    this.triData[o + 4] = col[2];
    this.triData[o + 5] = a;
    this.triData[o + 6] = kind;
    this.triCount += 1;
  }

  /** Flat additive triangle (used for volumetric laser cones, sun bands, horizon glow). */
  private addTri(
    x1: number, y1: number, c1: RGB, a1: number,
    x2: number, y2: number, c2: RGB, a2: number,
    x3: number, y3: number, c3: RGB, a3: number
  ): void {
    this.ensureTri(3);
    this.pushVert(x1, y1, c1, a1, 2.0);
    this.pushVert(x2, y2, c2, a2, 2.0);
    this.pushVert(x3, y3, c3, a3, 2.0);
  }

  /** Razor-sharp analytical SDF glowing line segment extruded as 2 screen-space triangles. */
  private addGlowLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    halfWidth: number,
    col1: RGB,
    a1: number,
    col2: RGB = col1,
    a2: number = a1
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) return;
    const nx = (-dy / len) * halfWidth;
    const ny = (dx / len) * halfWidth;
    this.ensureTri(6);
    this.pushVert(x1 - nx, y1 - ny, col1, a1, -1.0);
    this.pushVert(x1 + nx, y1 + ny, col1, a1, 1.0);
    this.pushVert(x2 + nx, y2 + ny, col2, a2, 1.0);
    this.pushVert(x1 - nx, y1 - ny, col1, a1, -1.0);
    this.pushVert(x2 + nx, y2 + ny, col2, a2, 1.0);
    this.pushVert(x2 - nx, y2 - ny, col2, a2, -1.0);
  }

  private addPoint(x: number, y: number, size: number, col: RGB, a: number): void {
    if (a <= 0.01 || size <= 0.5) return;
    this.ensurePt(1);
    const o = this.ptCount * PT_STRIDE;
    this.ptData[o] = x;
    this.ptData[o + 1] = y;
    this.ptData[o + 2] = size;
    this.ptData[o + 3] = col[0];
    this.ptData[o + 4] = col[1];
    this.ptData[o + 5] = col[2];
    this.ptData[o + 6] = a;
    this.ptCount += 1;
  }

  private projectInto(
    x: number, y: number, z: number,
    cx: number, cy: number,
    cosY: number, sinY: number, cosX: number, sinX: number,
    fov: number
  ): void {
    const rx = x * cosY - z * sinY;
    const rz = x * sinY + z * cosY;
    const ry = y * cosX - rz * sinX;
    const rz2 = y * sinX + rz * cosX;
    const persp = fov / Math.max(fov * 0.2, fov + rz2);
    this.px = cx + rx * persp;
    this.py = cy + ry * persp;
    this.pz = rz2;
    this.pp = persp;
  }

  private getFormation3D(shape: NewYearDroneShape, year: number): Vec3[] {
    const key = shape === 'year' ? `year_${year}` : shape;
    const cached = this.formations3D.get(key);
    if (cached) return cached;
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
        // WebGL eats extra drones effortlessly — super lush extruded 3D year!
        for (let y = 6; y < 166; y += 11) {
          for (let x = 6; x < 474; x += 11) {
            if ((data[(y * 480 + x) * 4 + 3] ?? 0) > 140) {
              pts.push([x - 240, y - 85, -18]);
              pts.push([x - 240, y - 85, 18]);
            }
          }
        }
      }
    } else if (shape === 'star') {
      const R = 104, r = 42, apex = 50;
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
      for (let i = 0; i < 28; i += 1) {
        const a = (i / 28) * Math.PI * 2;
        pts.push([Math.cos(a) * 118, Math.sin(a) * 14, Math.sin(a) * 118]);
      }
    } else if (shape === 'flutes') {
      const addFlute = (cx: number, tilt: number) => {
        const ct = Math.cos(tilt), st = Math.sin(tilt);
        const push = (lx: number, ly: number, lz: number) => {
          pts.push([cx + lx * ct - ly * st, lx * st + ly * ct, lz]);
        };
        const rings: ReadonlyArray<readonly [number, number, number]> = [
          [-78, 22, 12], [-56, 20, 10], [-30, 17, 10], [-6, 12, 8],
          [8, 4, 4], [32, 3, 1], [58, 3, 1], [82, 22, 12],
        ];
        for (const [y, rad, n] of rings) {
          for (let i = 0; i < n; i += 1) {
            const a = (i / n) * Math.PI * 2;
            push(Math.cos(a) * rad, y, Math.sin(a) * rad);
          }
        }
      };
      addFlute(-44, 0.22);
      addFlute(44, -0.22);
      for (let i = 0; i < 24; i += 1) {
        const a = i * 2.39996;
        const rr = 8 + (i % 5) * 9;
        pts.push([Math.cos(a) * rr, -96 - (i % 4) * 9, Math.sin(a) * rr]);
      }
    } else if (shape === 'clock') {
      const R = 92;
      for (let i = 0; i < 44; i += 1) {
        const a = (i / 44) * Math.PI * 2;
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
      for (let d = 0; d <= 68; d += 9) pts.push([0, -d, 10]);
      for (let d = 0; d <= 44; d += 9) pts.push([d * 0.16, -d, -6]);
    } else {
      const verts: Vec3[] = [
        [0, -96, 0], [0, 96, 0], [-74, 0, -74], [74, 0, -74], [74, 0, 74], [-74, 0, 74],
      ];
      const edges: ReadonlyArray<readonly [number, number]> = [
        [0, 2], [0, 3], [0, 4], [0, 5],
        [1, 2], [1, 3], [1, 4], [1, 5],
        [2, 3], [3, 4], [4, 5], [5, 2],
      ];
      for (const [i, j] of edges) {
        const a = verts[i]!, b = verts[j]!;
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
    const key = `${text}_${Math.round(charH)}`;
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
            const p1 = poly[i]!, p2 = poly[i + 1]!;
            const x1 = cursorX + p1[0] * w;
            const y1 = topY + p1[1] * charH;
            const x2 = cursorX + p2[0] * w;
            const y2 = topY + p2[1] * charH;
            segments.push({ x1, y1, x2, y2, len: Math.hypot(x2 - x1, y2 - y1) || 0.001 });
          }
        }
      }
      cursorX += w + charH * tracking;
    }
    const result = { segments, totalLen: segments.reduce((s, seg) => s + seg.len, 0) };
    this.laserCache.set(key, result);
    return result;
  }

  private drawTronGrid(
    w: number, h: number, horizonY: number, scroll: number, alpha: number,
    primary: RGB, accent: RGB, includeCeiling: boolean, includePortal: boolean,
    portalPhase: number, yawShift: number, scale: number
  ): void {
    if (alpha <= 0.01) return;
    const vpX = w * 0.5 + yawShift * w * 0.08;
    const floorH = h - horizonY;
    const isPortrait = h > w;

    // Horizon atmospheric bloom strip (2 flat gradient triangles, zero blur!)
    const bh = Math.max(96, h * 0.14);
    this.addTri(0, horizonY - bh, accent, 0, w, horizonY - bh, accent, 0, w, horizonY, primary, alpha * 0.22);
    this.addTri(0, horizonY - bh, accent, 0, w, horizonY, primary, alpha * 0.22, 0, horizonY, primary, alpha * 0.22);
    this.addTri(0, horizonY, primary, alpha * 0.22, w, horizonY, primary, alpha * 0.22, w, horizonY + bh, primary, 0);
    this.addTri(0, horizonY, primary, alpha * 0.22, w, horizonY + bh, primary, 0, 0, horizonY + bh, primary, 0);

    // Perspective depth rows
    const rowCount = 13;
    for (let i = 0; i < rowCount; i += 1) {
      const z = (i + (scroll % 1)) / rowCount;
      const y = horizonY + Math.pow(z, 2.35) * floorH;
      this.addGlowLine(0, y, w, y, Math.max(1.8, (1.4 + z * 1.4) * scale), primary, alpha * (0.28 + z * 0.42));
    }

    // Converging meridian grid lanes
    const half = 8;
    const spreadBot = w * (isPortrait ? 0.25 : 0.16);
    const spreadTop = w * 0.008;
    for (let i = -half; i <= half; i += 1) {
      const isRail = i === -1 || i === 1;
      this.addGlowLine(
        vpX + i * spreadTop, horizonY,
        vpX + i * spreadBot, h + 6,
        (isRail ? 3.2 : 2.1) * Math.max(0.7, scale * 0.8),
        isRail ? CYAN_SOFT : accent,
        alpha * (isRail ? 0.82 : 0.48)
      );
    }

    // Racing light-cycle data packets surging toward viewer
    const packetLanes = [-3.5, -2, -1, 1, 2, 3.5];
    for (let idx = 0; idx < packetLanes.length; idx += 1) {
      const lane = packetLanes[idx]!;
      const pz = (scroll * 1.15 + idx * 0.19) % 1;
      const zH = Math.pow(pz, 2.25);
      const zT = Math.pow(Math.max(0, pz - 0.16), 2.25);
      const xH = vpX + lane * spreadTop + (lane * spreadBot - lane * spreadTop) * zH;
      const yH = horizonY + zH * floorH;
      const xT = vpX + lane * spreadTop + (lane * spreadBot - lane * spreadTop) * zT;
      const yT = horizonY + zT * floorH;
      const col = idx % 2 === 0 ? CYAN : MAGENTA;
      this.addGlowLine(xT, yT, xH, yH, (2.5 + zH * 3.2) * scale, col, 0.05 * alpha, col, 0.95 * alpha);
      this.addPoint(xH, yH, (12 + zH * 22) * scale, col, alpha);
    }

    // Mirrored cyber ceiling
    if (includeCeiling) {
      const ceilH = horizonY * 0.48;
      for (let i = 1; i <= 5; i += 1) {
        const z = (i + (scroll % 1)) / 6;
        const y = ceilH * (1 - Math.pow(z, 2.1));
        this.addGlowLine(0, y, w, y, Math.max(1.4, 1.4 * scale), primary, alpha * 0.22);
      }
      for (let i = -5; i <= 5; i += 1) {
        if (Math.abs(i) < 2) continue;
        this.addGlowLine(vpX + i * w * 0.045, ceilH * 0.85, vpX + i * w * 0.145, 0, Math.max(1.4, 1.3 * scale), accent, alpha * 0.2);
      }
    }

    // Receding 3D rotating diamond portal tunnel gates
    if (includePortal) {
      for (let k = 0; k < 4; k += 1) {
        const tz = (portalPhase * 0.9 + k * 0.25) % 1;
        const rad = (36 + Math.pow(tz, 1.95) * 350) * (w / 768);
        const pAlpha = Math.sin(tz * Math.PI) * 0.62 * alpha;
        const spin = yawShift * 0.35 + k * 0.08;
        const col = k % 2 === 0 ? primary : accent;
        const hw = Math.max(1.8, (1.8 + tz * 2.2) * scale * 0.7);
        for (let v = 0; v < 4; v += 1) {
          const a1 = spin + v * (Math.PI / 2);
          const a2 = spin + (v + 1) * (Math.PI / 2);
          this.addGlowLine(
            vpX + Math.cos(a1) * rad, horizonY + Math.sin(a1) * rad * 0.58,
            vpX + Math.cos(a2) * rad, horizonY + Math.sin(a2) * rad * 0.58,
            hw, col, pAlpha
          );
        }
      }
    }

    // Razor-sharp glowing horizon rail
    this.addGlowLine(0, horizonY, w, horizonY, Math.max(4.5, 4.2 * scale), CYAN_SOFT, alpha * 0.98);
  }

  private drawCyberRing(cx: number, horizonY: number, radius: number, alpha: number, scale: number): void {
    if (alpha <= 0.01) return;
    const bandStep = Math.max(7, radius * 0.09);
    for (let dy = bandStep; dy < radius; dy += bandStep) {
      const t = dy / radius; // 0 = horizon, 1 = apex
      const halfSpan = Math.sqrt(Math.max(0, 1 - t * t)) * radius;
      const y = horizonY - dy;
      const col: RGB = t > 0.68 ? GOLD_BRIGHT : t > 0.36 ? PINK : CYAN;
      const hw = Math.max(1.5, bandStep * 0.34 * (0.45 + t * 0.65));
      this.addGlowLine(cx - halfSpan, y, cx + halfSpan, y, hw, col, alpha * (0.58 + t * 0.25));
    }
    const segs = 28;
    for (let i = 0; i < segs; i += 1) {
      const a1 = Math.PI + (i / segs) * Math.PI;
      const a2 = Math.PI + ((i + 1) / segs) * Math.PI;
      this.addGlowLine(
        cx + Math.cos(a1) * radius, horizonY + Math.sin(a1) * radius,
        cx + Math.cos(a2) * radius, horizonY + Math.sin(a2) * radius,
        Math.max(2, 2.2 * scale), CYAN_SOFT, alpha * 0.85
      );
    }
  }

  private drawLaunchPad(padX: number, padY: number, scale: number, alpha: number, pulse: number): void {
    if (alpha <= 0.01) return;
    const rings: ReadonlyArray<readonly [number, number, RGB, number]> = [
      [56 * scale, 13.5 * scale, CYAN_SOFT, 0.85],
      [35 * scale, 8.4 * scale, MAGENTA, 0.78],
      [14 * scale, 3.8 * scale, WHITE_WARM, 0.9],
    ];
    for (const [rx, ry, col, ra] of rings) {
      const segs = 28;
      for (let i = 0; i < segs; i += 1) {
        const a1 = (i / segs) * Math.PI * 2;
        const a2 = ((i + 1) / segs) * Math.PI * 2;
        this.addGlowLine(
          padX + Math.cos(a1) * rx, padY + Math.sin(a1) * ry,
          padX + Math.cos(a2) * rx, padY + Math.sin(a2) * ry,
          Math.max(1.8, 2.1 * scale), col, alpha * ra
        );
      }
    }
    const rx = (56 + Math.sin(pulse * 6) * 2.5) * scale;
    const ry = 13.5 * scale;
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2 + pulse * 0.45;
      this.addPoint(padX + Math.cos(a) * rx, padY + Math.sin(a) * ry, 14 * scale, CYAN, alpha);
    }
    this.addPoint(padX, padY, 64 * scale, CYAN, alpha * 0.25);
  }

  private flightCoords(
    padX: number, padY: number, idx: number, total: number,
    tx: number, ty: number, progress: number, scale: number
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
    return {
      x: u * u * u * sx + 3 * u * u * ease * c1x + 3 * u * ease * ease * c2x + ease * ease * ease * tx,
      y: u * u * u * sy + 3 * u * u * ease * c1y + 3 * u * ease * ease * c2y + ease * ease * ease * ty,
      sx, sy, c1x, c1y, c2x, c2y,
    };
  }

  private drawDroneTrails(
    padX: number, padY: number, totalCount: number, count: number, alpha: number, scale: number
  ): void {
    if (alpha <= 0.01 || totalCount === 0) return;
    const steps = 6;
    for (let i = 0; i < count; i += 1) {
      const idx = Math.floor((i / count) * totalCount);
      const tx = this.projX[idx]!;
      const ty = this.projY[idx]!;
      const fp = this.flightCoords(padX, padY, idx, totalCount, tx, ty, 1, scale);
      const col = PALETTE_RGB[i % PALETTE_RGB.length]!;
      let prevX = fp.sx, prevY = fp.sy;
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps;
        const u = 1 - t;
        const nx = u * u * u * fp.sx + 3 * u * u * t * fp.c1x + 3 * u * t * t * fp.c2x + t * t * t * tx;
        const ny = u * u * u * fp.sy + 3 * u * u * t * fp.c1y + 3 * u * t * t * fp.c2y + t * t * t * ty;
        this.addGlowLine(prevX, prevY, nx, ny, Math.max(1.4, 1.5 * scale), col, alpha * (t - 1 / steps) * 0.6, col, alpha * t * 0.6);
        prevX = nx;
        prevY = ny;
      }
    }
  }

  private projectFormation(
    pts3D: ReadonlyArray<Vec3>, cx: number, cy: number, scale: number, yaw: number, pitch: number
  ): number {
    const n = pts3D.length;
    this.ensureDroneBuffers(n);
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosX = Math.cos(pitch), sinX = Math.sin(pitch);
    const fov = 580 * Math.max(0.75, scale);
    for (let i = 0; i < n; i += 1) {
      const p3 = pts3D[i]!;
      this.projectInto(p3[0] * scale, p3[1] * scale, p3[2] * scale, cx, cy, cosY, sinY, cosX, sinX, fov);
      this.projX[i] = this.px;
      this.projY[i] = this.py;
      this.projZ[i] = this.pz;
      this.projP[i] = this.pp;
    }
    return n;
  }

  private drawDrones3D(
    pts3D: ReadonlyArray<Vec3>, count: number, waveShift: number, dotSize: number,
    alpha: number, scale: number, rise?: { padX: number; padY: number; p: number }
  ): void {
    const depthSpan = Math.max(180, 280 * scale);
    for (let i = 0; i < count; i += 1) {
      let x = this.projX[i]!;
      let y = this.projY[i]!;
      if (rise) {
        const fp = this.flightCoords(rise.padX, rise.padY, i, count, x, y, rise.p, scale);
        x = fp.x;
        y = fp.y;
      }
      const depthNorm = clamp01(0.58 - this.projZ[i]! / depthSpan);
      const t = ((pts3D[i]![0] + 240) / 480 + waveShift) % 1;
      const cIdx = Math.floor(((t < 0 ? t + 1 : t) % 1) * PALETTE_RGB.length);
      const col = PALETTE_RGB[cIdx]!;
      const sz = dotSize * this.projP[i]! * (0.76 + depthNorm * 0.56);
      this.addPoint(x, y, sz, col, alpha * (0.38 + depthNorm * 0.62));
    }
  }

  private drawLaserFan3D(
    emitterX: number, col: RGB, baseAngle: number, spread: number, rays: number,
    length: number, alpha: number, sway: number, tilt3D: number, scale: number
  ): void {
    if (alpha <= 0.01) return;
    for (let i = 0; i < rays; i += 1) {
      const frac = rays === 1 ? 0 : i / (rays - 1) - 0.5;
      const ang = baseAngle + frac * spread + sway;
      const depthFactor = 0.85 + Math.cos(frac * Math.PI + tilt3D) * 0.25;
      const rayLen = length * depthFactor;
      const ex = emitterX + Math.sin(ang) * rayLen;
      const ey = Math.cos(ang) * rayLen;
      const wedge = 20 * scale * depthFactor;
      // Soft volumetric haze cone
      this.addTri(emitterX, 0, col, alpha * 0.14, ex - wedge, ey, col, 0, ex + wedge, ey, col, 0);
      // Razor-sharp SDF laser beam core
      this.addGlowLine(emitterX, 0, ex, ey, Math.max(2.4, 2.8 * scale * depthFactor), col, alpha * 0.9, col, 0.02);
    }
    this.addPoint(emitterX, 2, 34 * scale, col, alpha);
  }

  private drawLaserText3D(
    text: string, cx: number, cy: number, charH: number, col: RGB, progress: number,
    emitterX: number, showBeam: boolean, lineW: number, yaw: number, pitch: number
  ): void {
    if (progress <= 0.005) return;
    const { segments, totalLen } = this.getLaserSegments(text, charH);
    const targetLen = totalLen * clamp01(progress);
    const fov = 720 * Math.max(0.6, charH / 40);
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosX = Math.cos(pitch), sinX = Math.sin(pitch);

    let drawn = 0;
    let tipX = cx, tipY = cy;
    const hw = Math.max(2.8, lineW * 2.2);
    for (let i = 0; i < segments.length; i += 1) {
      if (drawn >= targetLen) break;
      const seg = segments[i]!;
      const take = Math.min(1, (targetLen - drawn) / seg.len);
      const ex = seg.x1 + (seg.x2 - seg.x1) * take;
      const ey = seg.y1 + (seg.y2 - seg.y1) * take;
      this.projectInto(seg.x1, seg.y1, 0, cx, cy, cosY, sinY, cosX, sinX, fov);
      const x1 = this.px, y1 = this.py;
      this.projectInto(ex, ey, 0, cx, cy, cosY, sinY, cosX, sinX, fov);
      this.addGlowLine(x1, y1, this.px, this.py, hw, col, 1.0);
      tipX = this.px;
      tipY = this.py;
      drawn += seg.len;
    }

    if (showBeam && progress < 0.999) {
      this.addGlowLine(emitterX, 0, tipX, tipY, Math.max(3.2, lineW * 2.0), col, 0.78, WHITE_WARM, 1.0);
      this.addPoint(tipX, tipY, Math.max(30, lineW * 14), col, 1.0);
    }
  }

  private drawShell3D(
    cx: number, cy: number, radius: number, col: RGB, type: ShellType,
    count: number, rng: () => number, progress: number, yaw: number, pitch: number
  ): void {
    if (progress <= 0.01) return;
    const fade = progress > 0.8 ? Math.max(0, 1 - (progress - 0.8) / 0.3) : 1;
    const ease = 1 - Math.pow(1 - Math.min(1, progress), 2.35);
    const shellScale = Math.max(0.5, radius / 80);
    const shellFov = 520 * shellScale;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosX = Math.cos(pitch), sinX = Math.sin(pitch);

    this.addPoint(cx, cy, (progress < 0.25 ? 58 : 28) * shellScale, WHITE_WARM, fade * 0.9);

    if (type === 'saturn' || type === 'ring') {
      const rings = type === 'saturn' ? 2 : 1;
      for (let rIdx = 0; rIdx < rings; rIdx += 1) {
        const rScale = rIdx === 1 ? 0.56 : 1;
        const rTilt = rIdx === 1 ? Math.PI * 0.42 : 0.32;
        const rc = rIdx === 1 ? GOLD_BRIGHT : col;
        const rcCount = rIdx === 1 ? Math.floor(count * 0.65) : count;
        for (let i = 0; i < rcCount; i += 1) {
          const ang = (i / rcCount) * Math.PI * 2;
          const d = radius * rScale * (0.94 + rng() * 0.1) * ease;
          const lx = Math.cos(ang) * d;
          const ly = Math.sin(ang) * d * Math.sin(rTilt);
          const lz = Math.sin(ang) * d * Math.cos(rTilt);
          this.projectInto(lx * 0.68, ly * 0.68, lz * 0.68, cx, cy, cosY, sinY, cosX, sinX, shellFov);
          const tx = this.px, ty = this.py;
          this.projectInto(lx, ly + 6 * shellScale * ease * ease, lz, cx, cy, cosY, sinY, cosX, sinX, shellFov);
          this.addGlowLine(tx, ty, this.px, this.py, Math.max(1.8, 2.5 * shellScale * this.pp), rc, 0.08 * fade, rc, 0.95 * fade);
          this.addPoint(this.px, this.py, 13 * shellScale * this.pp, rc, fade);
        }
      }
      return;
    }

    const dirs = getSphereDirections(count);
    const tailFactor = type === 'willow' ? 0.24 : type === 'chrys' ? 0.34 : 0.68;
    for (let i = 0; i < dirs.length; i += 1) {
      const dir = dirs[i]!;
      const speedVar = type === 'willow' ? 0.72 + rng() * 0.35 : 0.78 + rng() * 0.26;
      const d = radius * speedVar * ease;
      const droop =
        type === 'willow'
          ? (24 * shellScale + d * 0.62) * Math.pow(ease, 1.5)
          : type === 'chrys'
            ? (8 * shellScale + d * 0.15) * ease * ease
            : 6 * shellScale * ease * ease;
      this.projectInto(dir[0] * d * tailFactor, dir[1] * d * tailFactor + droop * 0.15, dir[2] * d * tailFactor, cx, cy, cosY, sinY, cosX, sinX, shellFov);
      const tx = this.px, ty = this.py;
      this.projectInto(dir[0] * d, dir[1] * d + droop, dir[2] * d, cx, cy, cosY, sinY, cosX, sinX, shellFov);
      const ex = this.px, ey = this.py, ep = this.pp;

      if (type === 'willow') {
        const mx = (tx + ex) * 0.5;
        const my = (ty + ey) * 0.5 - 6 * shellScale * ease * ep;
        this.addGlowLine(tx, ty, mx, my, Math.max(1.5, 2.0 * shellScale * ep), col, 0.05 * fade, col, 0.6 * fade);
        this.addGlowLine(mx, my, ex, ey, Math.max(1.8, 2.4 * shellScale * ep), col, 0.6 * fade, WHITE_WARM, 0.95 * fade);
      } else {
        this.addGlowLine(tx, ty, ex, ey, Math.max(1.8, 2.5 * shellScale * ep), col, 0.06 * fade, col, 0.92 * fade);
      }
      this.addPoint(ex, ey, (type === 'willow' ? 11 : 12) * shellScale * ep, col, fade);

      if (type === 'crossette' && progress > 0.45 && i % 2 === 0) {
        const split = 18 * shellScale * (progress - 0.35);
        for (const side of [-1, 1]) {
          this.projectInto(
            dir[0] * d + dir[2] * side * split,
            dir[1] * d + droop + side * split * 0.45,
            dir[2] * d - dir[0] * side * split,
            cx, cy, cosY, sinY, cosX, sinX, shellFov
          );
          this.addGlowLine(ex, ey, this.px, this.py, Math.max(1.3, 1.8 * shellScale * this.pp), WHITE_WARM, 0.78 * fade);
          this.addPoint(this.px, this.py, 8 * shellScale * this.pp, WHITE_WARM, fade * 0.9);
        }
      }
    }
  }

  private drawRocket(sx: number, sy: number, ex: number, ey: number, col: RGB, scale: number): void {
    const mx = (sx + ex) * 0.5 + (ex > sx ? -16 * scale : 16 * scale);
    const my = (sy + ey) * 0.5 + 16 * scale;
    this.addGlowLine(sx, sy, mx, my, 2.2 * scale, col, 0.05, col, 0.55);
    this.addGlowLine(mx, my, ex, ey, 2.8 * scale, col, 0.55, WHITE_WARM, 1.0);
    this.addPoint(ex, ey, 26 * scale, GOLD_BRIGHT, 1.0);
  }

  private drawStrobes(w: number, h: number, rng: () => number, count: number, alpha: number, scale: number): void {
    if (alpha <= 0.01) return;
    for (let i = 0; i < count; i += 1) {
      this.addPoint(20 + rng() * (w - 40), 18 + rng() * (h - 42), (6 + rng() * 9) * scale, WHITE_WARM, alpha * (0.6 + rng() * 0.4));
    }
  }

  render({
    width: w, height: h, mode, shape, cameraMode = 'both', year, elapsedMs, durationMs, onLabel,
  }: WebGLRenderParams): void {
    this.triCount = 0;
    this.ptCount = 0;

    const p = clamp01(elapsedMs / durationMs);
    const isPortrait = h > w;
    const scale = isPortrait ? (w / 768) * 1.16 : Math.min(w / 768, h / 432);
    const scroll = elapsedMs / 920;
    const fadeIn = clamp01(elapsedMs / 650);
    const fadeOut = elapsedMs > durationMs - 650 ? clamp01((durationMs - elapsedMs) / 650) : 1;
    const rng = mulberry32(year * 13 + shape.length * 61);
    const e1 = w * 0.16, e2 = w * 0.5, e3 = w * 0.84;
    const sway = Math.sin(p * Math.PI * 4) * 0.22;

    const orbitAmp = cameraMode === 'subject' ? 0.08 : cameraMode === 'orbit' ? 0.58 : 0.36;
    const pitchAmp = cameraMode === 'subject' ? 0.03 : cameraMode === 'orbit' ? 0.16 : 0.11;
    const subjectSpin = cameraMode === 'orbit' ? 0.2 : cameraMode === 'subject' ? 1.15 : 1.0;
    const camYaw = Math.sin(p * Math.PI * 2) * orbitAmp;
    const camPitch = 0.08 + Math.sin(p * Math.PI * 2.5 + 0.4) * pitchAmp;
    const horizonShift = Math.sin(p * Math.PI * 2.5) * (cameraMode === 'subject' ? 0 : h * 0.035);
    const padX = w * 0.5 + camYaw * w * (cameraMode === 'subject' ? 0 : 0.08);
    const padY = h * 0.905 + horizonShift * 0.35;
    const yearText = String(year);

    if (mode === 'lasers') {
      onLabel?.(p < 0.28 ? 'Tron Grid Online' : '3D Laser Trace');
      const horizonY = h * 0.61 + horizonShift;
      this.drawCyberRing(w / 2 + camYaw * w * 0.08, horizonY, 134 * scale, 0.88 * fadeIn * fadeOut, scale);
      this.drawTronGrid(w, h, horizonY, scroll * 1.35, fadeIn * fadeOut, CYAN, MAGENTA, true, true, p * 2.2, camYaw, scale);
      this.drawLaserFan3D(e1, MAGENTA, 0.48, 0.72, 6, h * 1.12, 0.58 * fadeOut, sway, p * 3 + camYaw, scale);
      this.drawLaserFan3D(e2, CYAN, 0, 1.15, 7, h * 1.08, 0.44 * fadeOut, -sway * 0.5, p * 3 - camYaw, scale);
      this.drawLaserFan3D(e3, EMERALD, -0.48, 0.72, 6, h * 1.12, 0.58 * fadeOut, sway, p * 3 + camYaw, scale);

      const t1 = clamp01((p - 0.1) / 0.34);
      const t2 = clamp01((p - 0.36) / 0.3);
      const t3 = clamp01((p - 0.62) / 0.22);
      const textYaw = camYaw * (cameraMode === 'subject' ? 0.5 : 0.95);
      if (isPortrait) {
        this.drawLaserText3D('HAPPY', w / 2, h * 0.23, 62 * scale, CYAN, clamp01(t1 * 1.6), e2, t1 < 0.62, 3.3 * scale, textYaw, camPitch);
        this.drawLaserText3D('NEW YEAR', w / 2, h * 0.33, 56 * scale, CYAN, clamp01((t1 - 0.35) / 0.65), e2, t1 >= 0.35 && t1 < 0.98, 3.2 * scale, textYaw, camPitch);
      } else {
        this.drawLaserText3D('HAPPY NEW YEAR', w / 2, h * 0.33, 48 * scale, CYAN, t1, e2, t1 < 0.98, 3.1 * scale, textYaw, camPitch);
      }
      this.drawLaserText3D(yearText, w / 2, h * (isPortrait ? 0.5 : 0.55), (isPortrait ? 112 : 94) * scale, GOLD_BRIGHT, t2, e1, t2 > 0 && t2 < 0.98, 4.2 * scale, -textYaw * 0.85, camPitch);
      if (t3 > 0) this.drawLaserText3D('CHEERS!', w / 2, h * (isPortrait ? 0.72 : 0.78), (isPortrait ? 38 : 29) * scale, MAGENTA, t3, e3, t3 < 0.98, 2.5 * scale, textYaw * 0.7, camPitch);
      this.drawStrobes(w, h, rng, 26, 0.55 * fadeOut, scale);
    } else if (mode === 'fireworks') {
      onLabel?.(p < 0.24 ? '3D Pyro Launch' : p < 0.72 ? '3D Aerial Bouquet' : 'Willow Finale');
      const bp = clamp01((p - 0.08) / 0.82);
      const fwYaw = camYaw + (p * 0.95 - 0.45) * subjectSpin;
      const fwPitch = 0.16 + camPitch * 0.7;
      if (p < 0.32) {
        this.drawRocket(w * 0.15, h + 8, w * 0.18, h * 0.3, ROSE, scale);
        this.drawRocket(w * 0.85, h + 8, w * 0.82, h * 0.28, CYAN, scale);
        this.drawRocket(w * 0.5, h + 8, w * 0.5, h * 0.24, GOLD_BRIGHT, scale);
      }
      this.drawShell3D(w * 0.5, h * (isPortrait ? 0.22 : 0.32), 118 * scale, GOLD, 'willow', 56, rng, Math.max(0.14, bp), fwYaw, fwPitch);
      this.drawShell3D(w * 0.22, h * (isPortrait ? 0.36 : 0.3), 84 * scale, ROSE, 'saturn', 38, rng, Math.max(0.1, bp * 1.04), fwYaw * 1.2, fwPitch);
      this.drawShell3D(w * 0.78, h * (isPortrait ? 0.36 : 0.29), 86 * scale, CYAN, 'chrys', 44, rng, Math.max(0.1, bp * 0.98), -fwYaw, fwPitch);
      this.drawShell3D(w * 0.32, h * (isPortrait ? 0.54 : 0.6), 72 * scale, MAGENTA, 'crossette', 30, rng, Math.max(0, (p - 0.18) / 0.76), fwYaw, fwPitch);
      this.drawShell3D(w * 0.68, h * (isPortrait ? 0.54 : 0.59), 74 * scale, EMERALD, 'peony', 36, rng, Math.max(0, (p - 0.22) / 0.74), -fwYaw, fwPitch);
      this.drawShell3D(w * 0.18, h * (isPortrait ? 0.7 : 0.64), 56 * scale, GOLD_BRIGHT, 'ring', 26, rng, Math.max(0, (p - 0.34) / 0.62), fwYaw * 1.4, fwPitch);
      this.drawShell3D(w * 0.82, h * (isPortrait ? 0.7 : 0.64), 56 * scale, PINK, 'ring', 26, rng, Math.max(0, (p - 0.34) / 0.62), -fwYaw * 1.4, fwPitch);
      if (isPortrait) {
        this.drawShell3D(w * 0.5, h * 0.44, 90 * scale, GOLD_BRIGHT, 'saturn', 32, rng, Math.max(0, (p - 0.28) / 0.68), -fwYaw * 1.3, fwPitch);
      }
      this.drawStrobes(w, h, rng, 46, fadeOut, scale);
    } else if (mode === 'drones') {
      const morphShape: NewYearDroneShape = shape === 'year' ? 'star' : 'year';
      const rawA = this.getFormation3D(shape, year);
      const rawB = this.getFormation3D(morphShape, year);
      const yaw = camYaw + (shape === 'year' ? Math.sin(p * Math.PI * 2.2 - 0.6) * 0.52 * subjectSpin : p * Math.PI * 2.2 * subjectSpin);
      const pitch = camPitch + 0.06 + Math.sin(p * Math.PI * 3) * 0.1 * subjectSpin;
      this.drawTronGrid(w, h, h * 0.76 + horizonShift * 0.6, scroll * 0.65, 0.48 * fadeIn * fadeOut, CYAN, INDIGO, false, false, 0, camYaw, scale);
      this.drawLaunchPad(padX, padY, scale, 0.95 * fadeIn * fadeOut, p * 4);

      if (p < 0.3) {
        onLabel?.('3D Drone Launch');
        const count = this.projectFormation(rawA, w * 0.5, h * 0.46, 1.06 * scale, yaw, pitch);
        this.drawDroneTrails(padX, padY, count, 28, 0.85, scale);
        this.drawDrones3D(rawA, count, p * 2.2, 13 * scale, 1, scale, { padX, padY, p: p / 0.3 });
      } else if (p < 0.6) {
        onLabel?.(shape === 'year' ? `3D ${year}` : `3D ${shape.toUpperCase()}`);
        const count = this.projectFormation(rawA, w * 0.5, h * 0.46, 1.06 * scale, yaw, pitch);
        this.drawDroneTrails(padX, padY, count, 20, 0.34, scale);
        this.drawDrones3D(rawA, count, p * 2.6, 14.5 * scale, 1, scale);
      } else {
        onLabel?.(`Morph → ${morphShape === 'year' ? year : morphShape.toUpperCase()}`);
        const eased = smoothstep((p - 0.6) / 0.28);
        const n = rawA.length;
        this.ensureDroneBuffers(n);
        const morphYaw = p * Math.PI * 2.1;
        const cosY = Math.cos(morphYaw), sinY = Math.sin(morphYaw);
        const cosX = Math.cos(pitch), sinX = Math.sin(pitch);
        const sc = 1.04 * scale;
        const fov = 580 * Math.max(0.75, sc);
        for (let i = 0; i < n; i += 1) {
          const a = rawA[i]!;
          const b = rawB.length > 0 ? rawB[i % rawB.length]! : a;
          this.projectInto(
            (a[0] + (b[0] - a[0]) * eased) * sc,
            (a[1] + (b[1] - a[1]) * eased) * sc,
            (a[2] + (b[2] - a[2]) * eased) * sc,
            w * 0.5, h * 0.46, cosY, sinY, cosX, sinX, fov
          );
          this.projX[i] = this.px; this.projY[i] = this.py; this.projZ[i] = this.pz; this.projP[i] = this.pp;
        }
        this.drawDrones3D(rawA, n, p * 3.1, 14.5 * scale, fadeOut, scale);
      }
      this.drawStrobes(w, h, rng, 28, 0.65 * fadeOut, scale);
    } else {
      // Full Set (manual button) & Combo Highlight (random auto)
      const horizonY = h * 0.68 + horizonShift * 0.7;
      const isFull = mode === 'full';
      if (p < (isFull ? 0.1 : 0.14)) {
        onLabel?.('Grid Blackout');
        const lp = p / (isFull ? 0.1 : 0.14);
        this.drawTronGrid(w, h, horizonY, scroll, lp, CYAN, MAGENTA, false, true, p * 2.4, camYaw, scale);
        this.drawLaserFan3D(e2, CYAN, 0, 0.9, 5, h, lp * 0.55, sway * 0.5, p * 3, scale);
      } else {
        this.drawCyberRing(w / 2 + camYaw * w * 0.06, horizonY, 96 * scale, 0.2 * fadeOut, scale);
        this.drawTronGrid(w, h, horizonY, scroll * 1.15, 0.9 * fadeOut, CYAN, MAGENTA, true, false, p * 1.8, camYaw, scale);
        this.drawLaunchPad(padX, padY, scale, 0.94 * fadeOut, p * 4);

        if (p < (isFull ? 0.28 : 0.34)) {
          onLabel?.('Single-Pad 3D Launch');
          const lp = clamp01((p - (isFull ? 0.1 : 0.14)) / (isFull ? 0.18 : 0.2));
          this.drawLaserFan3D(e1, MAGENTA, 0.48, 0.64, 5, h * 1.08, 0.56, sway, p * 3, scale);
          this.drawLaserFan3D(e3, EMERALD, -0.48, 0.64, 5, h * 1.08, 0.56, -sway, p * 3, scale);
          this.drawRocket(w * 0.15, h + 8, w * 0.17, h * (0.6 - lp * 0.34), ROSE, scale);
          this.drawRocket(w * 0.85, h + 8, w * 0.83, h * (0.6 - lp * 0.34), CYAN, scale);
          const raw = this.getFormation3D(shape, year);
          const count = this.projectFormation(raw, w * 0.5, h * 0.55, 0.94 * scale, -0.32, 0.14);
          this.drawDroneTrails(padX, padY, count, 26, 0.85, scale);
          this.drawDrones3D(raw, count, p * 2.5, 13 * scale, 1, scale, { padX, padY, p: lp });
        } else if (p < (isFull ? 0.78 : 0.76)) {
          onLabel?.(isFull ? (p < 0.52 ? '3D Morph + Pyro Salvo' : 'Grid + Laser Peak') : '3D Arena Peak');
          this.drawLaserFan3D(e1, MAGENTA, 0.5, 0.62, 5, h * 1.08, 0.48, sway * 0.8, p * 3, scale);
          this.drawLaserFan3D(e2, CYAN, 0, 1.05, 5, h * 1.02, 0.28, -sway * 0.4, p * 3, scale);
          this.drawLaserFan3D(e3, EMERALD, -0.5, 0.62, 5, h * 1.08, 0.48, sway * 0.8, p * 3, scale);

          const fwP = clamp01((p - 0.26) / 0.48);
          this.drawShell3D(w * 0.15, h * 0.34, 78 * scale, ROSE, 'saturn', 34, rng, Math.max(0.25, fwP), camYaw * 1.5, 0.18);
          this.drawShell3D(w * 0.85, h * 0.33, 84 * scale, CYAN, 'chrys', 40, rng, Math.max(0.25, fwP * 0.96), -camYaw * 1.3, 0.16);
          this.drawShell3D(w * 0.21, h * 0.7, 56 * scale, GOLD, 'willow', 30, rng, Math.max(0.2, fwP * 0.9), camYaw, 0.15);
          this.drawShell3D(w * 0.79, h * 0.69, 60 * scale, GOLD, 'willow', 32, rng, Math.max(0.2, fwP * 0.9), -camYaw, 0.15);

          const raw = this.getFormation3D(shape, year);
          const secondary: NewYearDroneShape = shape === 'year' ? 'star' : 'year';
          const n = raw.length;
          const yaw = camYaw + (shape === 'year' ? Math.sin((p - 0.32) * Math.PI * 3.0 - 0.55) * 0.44 * subjectSpin : (p - 0.32) * Math.PI * 3.2 * subjectSpin);

          if (isFull && p > 0.46 && p < 0.64) {
            const mix = p < 0.56 ? smoothstep((p - 0.46) / 0.1) : 1 - smoothstep((p - 0.56) / 0.08);
            const other = this.getFormation3D(secondary, year);
            this.ensureDroneBuffers(n);
            const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
            const pitch = camPitch + 0.06;
            const cosX = Math.cos(pitch), sinX = Math.sin(pitch);
            const sc = 0.94 * scale;
            const fov = 580 * Math.max(0.75, sc);
            for (let i = 0; i < n; i += 1) {
              const a = raw[i]!;
              const b = other.length > 0 ? other[i % other.length]! : a;
              this.projectInto(
                (a[0] + (b[0] - a[0]) * mix) * sc,
                (a[1] + (b[1] - a[1]) * mix) * sc,
                (a[2] + (b[2] - a[2]) * mix) * sc,
                w * 0.5, h * 0.55, cosY, sinY, cosX, sinX, fov
              );
              this.projX[i] = this.px; this.projY[i] = this.py; this.projZ[i] = this.pz; this.projP[i] = this.pp;
            }
          } else {
            this.projectFormation(raw, w * 0.5, h * 0.55, 0.94 * scale, yaw, camPitch + 0.06);
          }

          this.drawDroneTrails(padX, padY, n, 20, 0.28, scale);
          this.drawDrones3D(raw, n, p * 2.4, 13.5 * scale, 1, scale);

          const laserDraw = clamp01((p - 0.32) / 0.24);
          if (isPortrait) {
            this.drawLaserText3D('HAPPY', w / 2, h * 0.16, 56 * scale, CYAN, clamp01(laserDraw * 1.6), e2, laserDraw < 0.62, 3.0 * scale, camYaw * 0.5, camPitch * 0.6);
            this.drawLaserText3D('NEW YEAR', w / 2, h * 0.23, 50 * scale, CYAN, clamp01((laserDraw - 0.35) / 0.65), e2, laserDraw >= 0.35 && laserDraw < 0.98, 2.9 * scale, camYaw * 0.5, camPitch * 0.6);
          } else {
            this.drawLaserText3D('HAPPY NEW YEAR', w / 2, h * 0.22, 39 * scale, CYAN, laserDraw, e2, laserDraw < 0.98, 2.8 * scale, camYaw * 0.5, camPitch * 0.6);
          }
          this.drawStrobes(w, h, rng, 36, 0.85, scale);
        } else {
          onLabel?.('Supernova Finale!');
          const startP = isFull ? 0.78 : 0.76;
          const sp = clamp01((p - startP) / (1 - startP));
          this.drawLaserFan3D(e1, MAGENTA, 0.42, 0.78, 6, h * 1.12, 0.62 * fadeOut, sway, p * 3.5, scale);
          this.drawLaserFan3D(e2, GOLD_BRIGHT, 0, 1.25, 7, h * 1.1, 0.45 * fadeOut, -sway * 0.5, p * 3.5, scale);
          this.drawLaserFan3D(e3, CYAN, -0.42, 0.78, 6, h * 1.12, 0.62 * fadeOut, sway, p * 3.5, scale);

          this.drawShell3D(w * 0.19, h * 0.31, 98 * scale, GOLD_BRIGHT, 'willow', 46, rng, 0.65 + sp * 0.35, camYaw * 1.6, 0.18);
          this.drawShell3D(w * 0.81, h * 0.3, 98 * scale, CYAN, 'chrys', 44, rng, 0.62 + sp * 0.38, -camYaw * 1.6, 0.18);
          this.drawShell3D(w * 0.5, h * 0.41, 122 * scale, MAGENTA, 'saturn', 40, rng, 0.58 + sp * 0.42, sp * 1.2, 0.22);
          this.drawShell3D(w * 0.33, h * 0.63, 72 * scale, PINK, 'crossette', 28, rng, 0.72, camYaw, 0.14);
          this.drawShell3D(w * 0.67, h * 0.62, 72 * scale, EMERALD, 'crossette', 28, rng, 0.72, -camYaw, 0.14);

          const raw = this.getFormation3D(shape, year);
          const blastYaw = camYaw + (shape === 'year' ? Math.sin((startP - 0.32) * Math.PI * 3.0 - 0.55) * 0.44 * subjectSpin : (startP - 0.32) * Math.PI * 3.2 * subjectSpin);
          const blastPitch = camPitch + 0.06;
          const cosY = Math.cos(blastYaw), sinY = Math.sin(blastYaw);
          const cosX = Math.cos(blastPitch), sinX = Math.sin(blastPitch);
          const cx = w * 0.5, cy = h * 0.55, fov = 580 * scale;

          if (sp < 0.38) {
            const rad = (20 + sp * 420) * scale;
            const ringA = (1 - sp / 0.38) * 0.62 * fadeOut;
            const segs = 40;
            for (let i = 0; i < segs; i += 1) {
              const a1 = (i / segs) * Math.PI * 2;
              const a2 = ((i + 1) / segs) * Math.PI * 2;
              this.addGlowLine(cx + Math.cos(a1) * rad, cy + Math.sin(a1) * rad, cx + Math.cos(a2) * rad, cy + Math.sin(a2) * rad, Math.max(2, (1 - sp / 0.38) * 6 * scale), CYAN_SOFT, ringA);
            }
          }

          for (let i = 0; i < raw.length; i += 1) {
            const p3 = raw[i]!;
            const len = Math.hypot(p3[0], p3[1], p3[2]) || 1;
            const blast = (30 + rng() * 145) * sp;
            this.projectInto(p3[0] * scale, p3[1] * scale, p3[2] * scale, cx, cy, cosY, sinY, cosX, sinX, fov);
            const sx = this.px, sy = this.py;
            this.projectInto(
              (p3[0] + (p3[0] / len) * blast) * scale,
              (p3[1] + (p3[1] / len) * blast + 58 * sp * sp) * scale,
              (p3[2] + (p3[2] / len) * blast) * scale,
              cx, cy, cosY, sinY, cosX, sinX, fov
            );
            const col = i % 3 === 0 ? GOLD_BRIGHT : PALETTE_RGB[i % PALETTE_RGB.length]!;
            this.addGlowLine(sx, sy, this.px, this.py, Math.max(1.6, 2.1 * scale * this.pp), col, fadeOut * 0.65);
            this.addPoint(this.px, this.py, (12 + rng() * 7) * scale * this.pp, col, fadeOut);
          }

          if (isPortrait) {
            this.drawLaserText3D('HAPPY', w / 2, h * 0.16, 56 * scale, CYAN, 1, e2, false, 3.0 * scale, camYaw * 0.4, camPitch * 0.5);
            this.drawLaserText3D('NEW YEAR', w / 2, h * 0.23, 50 * scale, CYAN, 1, e2, false, 2.9 * scale, camYaw * 0.4, camPitch * 0.5);
          } else {
            this.drawLaserText3D('HAPPY NEW YEAR', w / 2, h * 0.22, 39 * scale, CYAN, 1, e2, false, 2.8 * scale, camYaw * 0.4, camPitch * 0.5);
          }
          this.drawStrobes(w, h, rng, 48, fadeOut, scale);
        }
      }
    }

    // ---- FLUSH IN EXACTLY 2 GPU DRAW CALLS ----
    const { gl } = this;
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (this.triCount > 0) {
      gl.useProgram(this.triProg);
      gl.uniform2f(this.triResLoc, w, h);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.triBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.triData.subarray(0, this.triCount * TRI_STRIDE), gl.DYNAMIC_DRAW);
      const stride = TRI_STRIDE * 4;
      gl.enableVertexAttribArray(this.triAttrs.pos);
      gl.vertexAttribPointer(this.triAttrs.pos, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(this.triAttrs.col);
      gl.vertexAttribPointer(this.triAttrs.col, 4, gl.FLOAT, false, stride, 8);
      gl.enableVertexAttribArray(this.triAttrs.kind);
      gl.vertexAttribPointer(this.triAttrs.kind, 1, gl.FLOAT, false, stride, 24);
      gl.drawArrays(gl.TRIANGLES, 0, this.triCount);
    }

    if (this.ptCount > 0) {
      gl.useProgram(this.ptProg);
      gl.uniform2f(this.ptResLoc, w, h);
      gl.uniform1f(this.ptMaxLoc, this.maxPointSize);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ptBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.ptData.subarray(0, this.ptCount * PT_STRIDE), gl.DYNAMIC_DRAW);
      const stride = PT_STRIDE * 4;
      gl.enableVertexAttribArray(this.ptAttrs.pos);
      gl.vertexAttribPointer(this.ptAttrs.pos, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(this.ptAttrs.size);
      gl.vertexAttribPointer(this.ptAttrs.size, 1, gl.FLOAT, false, stride, 8);
      gl.enableVertexAttribArray(this.ptAttrs.col);
      gl.vertexAttribPointer(this.ptAttrs.col, 4, gl.FLOAT, false, stride, 12);
      gl.drawArrays(gl.POINTS, 0, this.ptCount);
    }
  }
}
