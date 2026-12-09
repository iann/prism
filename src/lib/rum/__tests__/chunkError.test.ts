/**
 * @jest-environment jsdom
 */

import { isChunkLoadError, reloadForChunkError } from '../chunkError';

describe('isChunkLoadError', () => {
  it.each([
    'Loading chunk 2338 failed.',
    'Loading chunk 2338 failed. (error: http://10.0.1.105:3000/_next/static/chunks/2338.d673f1fcfc3054bf.js)',
    'ChunkLoadError: Loading chunk app/layout failed.',
    'Loading CSS chunk 42 failed.',
    'Importing a module script failed.',
  ])('recognises %s', (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(true);
  });

  it('leaves ordinary errors alone', () => {
    expect(isChunkLoadError(new Error('crypto.randomUUID is not a function'))).toBe(false);
    expect(isChunkLoadError('TypeError: x is undefined')).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });
});

describe('reloadForChunkError', () => {
  beforeEach(() => sessionStorage.clear());

  it('reloads once and then holds off for a minute', () => {
    const reload = jest.fn();

    expect(reloadForChunkError(reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    expect(reloadForChunkError(reload)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads again once the guard has aged out', () => {
    const reload = jest.fn();
    sessionStorage.setItem('prism:chunk-reload-at', String(Date.now() - 61_000));

    expect(reloadForChunkError(reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
