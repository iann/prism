import {
  allowedFrigateCameras,
  isFrigateCameraAllowed,
  normalizeFrigateBaseUrl,
  readCameraList,
  validateFrigateConfigInput,
  verifyDoorbellToken,
} from '../config';

describe('Frigate config validation', () => {
  it('normalizes Frigate URLs and rejects userinfo or bad protocols', () => {
    expect(normalizeFrigateBaseUrl('  http://frigate:5000///  ')).toBe('http://frigate:5000');
    expect(normalizeFrigateBaseUrl('https://frigate.example.ts.net/')).toBe(
      'https://frigate.example.ts.net'
    );
    expect(() => normalizeFrigateBaseUrl('ftp://frigate')).toThrow(/http/);
    expect(() => normalizeFrigateBaseUrl('http://admin:secret@frigate:5000')).toThrow(
      /username and password/
    );
  });

  it('sanitizes camera lists and rejects unsafe names', () => {
    expect(readCameraList(['front_door', 'side_door', 'front_door'])).toEqual([
      'front_door',
      'side_door',
    ]);
    expect(() => readCameraList(['../admin'])).toThrow(/Invalid Frigate camera name/);
    expect(() => readCameraList('front_door')).toThrow(/must be a list/);
  });

  it('validates full config input with enabled defaulting on', () => {
    const parsed = validateFrigateConfigInput({
      baseUrl: 'http://frigate:5000',
      username: '',
      password: '',
      cameras: ['front_door'],
    });
    expect(parsed).toEqual({
      baseUrl: 'http://frigate:5000',
      username: '',
      password: '',
      enabled: true,
      cameras: ['front_door'],
    });
  });

  it('treats an empty camera selection as every discovered camera', () => {
    const config = { cameras: [], availableCameras: ['front_door', 'side_door'] };
    expect(allowedFrigateCameras(config)).toEqual(['front_door', 'side_door']);
    expect(isFrigateCameraAllowed(config, 'side_door')).toBe(true);
    expect(isFrigateCameraAllowed(config, 'not valid')).toBe(false);
    expect(isFrigateCameraAllowed({ ...config, cameras: ['front_door'] }, 'side_door')).toBe(false);
  });

  it('checks doorbell tokens without matching prefixes', () => {
    const config = { doorbellToken: 'a'.repeat(48) };
    expect(verifyDoorbellToken(config, 'a'.repeat(48))).toBe(true);
    expect(verifyDoorbellToken(config, 'a'.repeat(47))).toBe(false);
    expect(verifyDoorbellToken(config, 'a'.repeat(48) + 'b')).toBe(false);
    expect(verifyDoorbellToken(config, null)).toBe(false);
  });
});
