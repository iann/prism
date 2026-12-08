import { randomId } from '../report';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('randomId', () => {
  const original = globalThis.crypto;

  afterEach(() => {
    Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true });
  });

  it('returns a UUID when randomUUID is available', () => {
    expect(randomId()).toMatch(UUID_V4);
  });

  it('falls back to getRandomValues without randomUUID (plain-http wall screen)', () => {
    // The Kitchen kiosk is an insecure origin: crypto.randomUUID is absent but
    // crypto.getRandomValues is present. This is the case that broke RUM.
    Object.defineProperty(globalThis, 'crypto', {
      value: { getRandomValues: original.getRandomValues.bind(original) },
      configurable: true,
    });

    expect(randomId()).toMatch(UUID_V4);
  });

  it('falls back to a timestamp id when crypto is unavailable', () => {
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });

    expect(randomId()).toMatch(/^s-[a-z0-9]+-[a-z0-9]+$/);
  });
});
