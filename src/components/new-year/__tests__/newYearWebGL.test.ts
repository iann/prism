/** @jest-environment jsdom */

import {
  NEW_YEAR_CAMERA_MODES,
  NEW_YEAR_DRONE_SHAPES,
  type NewYearShowMode,
} from '@/lib/newYearCelebration';
import { NEW_YEAR_SHOW_DURATIONS_MS } from '../newYearEngine';
import { NewYearWebGLEngine } from '../newYearWebGL';

function createMockGL(): {
  gl: WebGLRenderingContext;
  drawCalls: Array<{ mode: number; count: number }>;
  badValues: number;
} {
  const drawCalls: Array<{ mode: number; count: number }> = [];
  let badValues = 0;
  let lastStride = 4;
  let pendingBuf: Float32Array | null = null;
  let nextId = 1;
  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ALIASED_POINT_SIZE_RANGE: 0x846d,
    DEPTH_TEST: 0x0b71,
    BLEND: 0x0be2,
    ONE: 1,
    COLOR_BUFFER_BIT: 0x4000,
    ARRAY_BUFFER: 0x8892,
    ELEMENT_ARRAY_BUFFER: 0x8893,
    STATIC_DRAW: 0x88e4,
    DYNAMIC_DRAW: 0x88e8,
    FLOAT: 0x1406,
    UNSIGNED_BYTE: 0x1401,
    UNSIGNED_SHORT: 0x1403,
    TRIANGLES: 4,
    POINTS: 0,
    createShader: () => ({ id: nextId++ }),
    shaderSource: jest.fn(),
    compileShader: jest.fn(),
    getShaderParameter: () => true,
    deleteShader: jest.fn(),
    createProgram: () => ({ id: nextId++ }),
    attachShader: jest.fn(),
    linkProgram: jest.fn(),
    getProgramParameter: () => true,
    deleteProgram: jest.fn(),
    createBuffer: () => ({ id: nextId++ }),
    deleteBuffer: jest.fn(),
    getUniformLocation: () => ({ id: nextId++ }),
    getAttribLocation: () => 0,
    getParameter: () => new Float32Array([1, 256]),
    disable: jest.fn(),
    enable: jest.fn(),
    blendFunc: jest.fn(),
    clearColor: jest.fn(),
    viewport: jest.fn(),
    clear: jest.fn(),
    useProgram: jest.fn(),
    uniform2f: jest.fn(),
    uniform1f: jest.fn(),
    bindBuffer: jest.fn(),
    bufferData: jest.fn(),
    bufferSubData: (_target: number, _offset: number, data: ArrayBufferView) => {
      pendingBuf = new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    },
    enableVertexAttribArray: jest.fn(),
    vertexAttribPointer: (_idx: number, _size: number, _type: number, _norm: boolean, stride: number) => {
      lastStride = Math.max(1, stride / 4);
    },
    flush: jest.fn(),
    drawArrays: (mode: number, _first: number, count: number) => {
      if (pendingBuf) {
        const colorWord = lastStride - 1;
        for (let i = 0; i < pendingBuf.length; i += 1) {
          if (i % lastStride === colorWord) continue;
          if (!Number.isFinite(pendingBuf[i])) badValues += 1;
        }
        pendingBuf = null;
      }
      drawCalls.push({ mode, count });
    },
    drawElements: (mode: number, count: number, _type: number, _offset: number) => {
      if (pendingBuf) {
        const colorWord = lastStride - 1;
        for (let i = 0; i < pendingBuf.length; i += 1) {
          if (i % lastStride === colorWord) continue;
          if (!Number.isFinite(pendingBuf[i])) badValues += 1;
        }
        pendingBuf = null;
      }
      drawCalls.push({ mode, count });
    },
  };
  return { gl: gl as unknown as WebGLRenderingContext, drawCalls, get badValues() { return badValues; } };
}

describe('NewYearWebGLEngine', () => {
  it('prewarms caches and renders all modes and camera styles at native 1440x2560 in <=3 GPU draw calls per frame', () => {
    const mock = createMockGL();
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((type: string) => {
      if (type === 'webgl') return mock.gl;
      if (type === '2d') {
        return {
          fillStyle: '',
          font: '',
          textAlign: 'center',
          textBaseline: 'middle',
          fillText: jest.fn(),
          getImageData: () => {
            const data = new Uint8ClampedArray(480 * 170 * 4);
            for (let y = 50; y < 120; y += 11) {
              for (let x = 80; x < 400; x += 22) data[(y * 480 + x) * 4 + 3] = 255;
            }
            return { data };
          },
        } as unknown as CanvasRenderingContext2D;
      }
      return null;
    });

    const canvas = document.createElement('canvas');
    const engine = NewYearWebGLEngine.create(canvas);
    expect(engine).not.toBeNull();
    engine!.prewarm('year', 2027);

    const modes: NewYearShowMode[] = ['full', 'combo', 'fireworks', 'drones', 'lasers'];
    for (const mode of modes) {
      const durationMs = NEW_YEAR_SHOW_DURATIONS_MS[mode];
      for (const cameraMode of NEW_YEAR_CAMERA_MODES) {
        for (const frac of [0.05, 0.25, 0.55, 0.85]) {
          mock.drawCalls.length = 0;
          engine!.render({
            width: 1440,
            height: 2560,
            mode,
            shape: NEW_YEAR_DRONE_SHAPES[modes.indexOf(mode) % NEW_YEAR_DRONE_SHAPES.length]!,
            cameraMode,
            year: 2027,
            elapsedMs: durationMs * frac,
            durationMs,
          });
          expect(mock.drawCalls.length).toBeLessThanOrEqual(3);
          for (const call of mock.drawCalls) {
            if (call.mode === 4) expect(call.count % 3).toBe(0);
          }
        }
      }
    }

    expect(mock.badValues).toBe(0);
    engine!.dispose();
    jest.restoreAllMocks();
  });
});
