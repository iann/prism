/** @jest-environment jsdom */

import { NEW_YEAR_CAMERA_MODES, NEW_YEAR_DRONE_SHAPES, type NewYearShowMode } from '@/lib/newYearCelebration';
import { NEW_YEAR_SHOW_DURATIONS_MS, NewYear3DEngine } from '../newYearEngine';

function createMockCtx(): { ctx: CanvasRenderingContext2D; nanCalls: string[] } {
  const nanCalls: string[] = [];
  const check = (name: string, args: unknown[]) => {
    for (const arg of args) {
      if (typeof arg === 'number' && !Number.isFinite(arg)) {
        nanCalls.push(`${name}(${args.join(', ')})`);
      }
    }
  };
  const grad = { addColorStop: jest.fn() };
  const ctx = new Proxy(
    {
      createRadialGradient: (...args: unknown[]) => {
        check('createRadialGradient', args);
        return grad;
      },
      createLinearGradient: (...args: unknown[]) => {
        check('createLinearGradient', args);
        return grad;
      },
      getImageData: () => {
        const data = new Uint8ClampedArray(480 * 170 * 4);
        // Mark a centered band opaque so the extruded 3D year formation is exercised.
        for (let y = 50; y < 120; y += 12) {
          for (let x = 80; x < 400; x += 24) {
            data[(y * 480 + x) * 4 + 3] = 255;
          }
        }
        return { data };
      },
      measureText: () => ({ width: 100 }),
    },
    {
      get(target, prop: string) {
        if (prop in target) return (target as Record<string, unknown>)[prop];
        return (...args: unknown[]) => check(prop, args);
      },
      set() {
        return true;
      },
    }
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, nanCalls };
}

describe('NewYear3DEngine', () => {
  it('renders every show mode and camera mode at 1080p with finite canvas coordinates', () => {
    const engine = new NewYear3DEngine();
    const { ctx, nanCalls } = createMockCtx();
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);

    const modes: NewYearShowMode[] = ['full', 'combo', 'fireworks', 'drones', 'lasers'];
    const viewports: ReadonlyArray<readonly [number, number]> = [
      [1920, 1080],
      [1440, 2560],
      [934, 1659],
    ];
    for (const [width, height] of viewports) {
      for (const mode of modes) {
        const durationMs = NEW_YEAR_SHOW_DURATIONS_MS[mode];
        for (const cameraMode of NEW_YEAR_CAMERA_MODES) {
          for (const fraction of [0.05, 0.25, 0.55, 0.85]) {
            engine.render({
              ctx,
              width,
              height,
              mode,
              shape: NEW_YEAR_DRONE_SHAPES[modes.indexOf(mode) % NEW_YEAR_DRONE_SHAPES.length]!,
              cameraMode,
              year: 2027,
              elapsedMs: durationMs * fraction,
              durationMs,
            });
          }
        }
      }
    }

    engine.dispose();
    jest.restoreAllMocks();
    expect(nanCalls).toEqual([]);
  });
});
