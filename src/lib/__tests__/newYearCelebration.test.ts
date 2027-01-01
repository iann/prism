import {
  NEW_YEAR_MAX_AUTO_DELAY_MS,
  NEW_YEAR_MIN_AUTO_DELAY_MS,
  getNewYearTargetYear,
  isNewYearAutoWindow,
  isNewYearManualWindow,
  msUntilNextNewYearCheck,
  selectNewYearAutoDelay,
  selectNewYearAutoMode,
  selectNewYearCameraMode,
  selectNewYearDroneShape,
} from '../newYearCelebration';

describe('newYearCelebration policy', () => {
  it('unlocks manual trigger at 7:00 PM on Dec 31 and keeps it open through Jan 1', () => {
    expect(isNewYearManualWindow(new Date('2026-12-31T18:59:59-05:00'), 'America/New_York')).toBe(false);
    expect(isNewYearManualWindow(new Date('2026-12-31T19:00:00-05:00'), 'America/New_York')).toBe(true);
    expect(isNewYearManualWindow(new Date('2026-12-31T23:59:59-05:00'), 'America/New_York')).toBe(true);
    expect(isNewYearManualWindow(new Date('2027-01-01T00:00:00-05:00'), 'America/New_York')).toBe(true);
    expect(isNewYearManualWindow(new Date('2027-01-01T23:59:59-05:00'), 'America/New_York')).toBe(true);
    expect(isNewYearManualWindow(new Date('2027-01-02T00:00:00-05:00'), 'America/New_York')).toBe(false);
  });

  it('enables automatic random shows strictly on Jan 1', () => {
    expect(isNewYearAutoWindow(new Date('2026-12-31T19:30:00-05:00'), 'America/New_York')).toBe(false);
    expect(isNewYearAutoWindow(new Date('2026-12-31T23:59:59-05:00'), 'America/New_York')).toBe(false);
    expect(isNewYearAutoWindow(new Date('2027-01-01T00:00:00-05:00'), 'America/New_York')).toBe(true);
    expect(isNewYearAutoWindow(new Date('2027-01-01T23:59:59-05:00'), 'America/New_York')).toBe(true);
    expect(isNewYearAutoWindow(new Date('2027-01-02T00:00:00-05:00'), 'America/New_York')).toBe(false);
  });

  it('respects display timezone boundaries', () => {
    // 2026-12-31 23:30 UTC is 18:30 in New York (closed) and 00:30 Jan 1 in Berlin (open + auto!)
    const instant = new Date('2026-12-31T23:30:00Z');
    expect(isNewYearManualWindow(instant, 'America/New_York')).toBe(false);
    expect(isNewYearManualWindow(instant, 'Europe/Berlin')).toBe(true);
    expect(isNewYearAutoWindow(instant, 'Europe/Berlin')).toBe(true);
  });

  it('computes the celebrated year dynamically', () => {
    expect(getNewYearTargetYear(new Date('2026-12-31T20:00:00-05:00'), 'America/New_York')).toBe(2027);
    expect(getNewYearTargetYear(new Date('2027-01-01T10:00:00-05:00'), 'America/New_York')).toBe(2027);
    expect(getNewYearTargetYear(new Date('2027-12-31T20:00:00-05:00'), 'America/New_York')).toBe(2028);
  });

  it('bounds auto delay between 8 and 15 minutes inclusive', () => {
    expect(selectNewYearAutoDelay(() => 0)).toBe(NEW_YEAR_MIN_AUTO_DELAY_MS);
    expect(selectNewYearAutoDelay(() => 1)).toBe(NEW_YEAR_MAX_AUTO_DELAY_MS);
    expect(selectNewYearAutoDelay(() => 0.5)).toBe(Math.round((NEW_YEAR_MIN_AUTO_DELAY_MS + NEW_YEAR_MAX_AUTO_DELAY_MS) / 2));
  });

  it('selects distinct auto segments, avoids repeats, and never picks full mode automatically', () => {
    expect(selectNewYearAutoMode(() => 0.05)).toBe('fireworks');
    expect(selectNewYearAutoMode(() => 0.4)).toBe('drones');
    expect(selectNewYearAutoMode(() => 0.7)).toBe('lasers');
    expect(selectNewYearAutoMode(() => 0.95)).toBe('combo');
    // Excluding fireworks guarantees another segment is selected even with random()=0
    expect(selectNewYearAutoMode(() => 0, 'fireworks')).not.toBe('fireworks');
    expect(selectNewYearAutoMode(() => 0.99, 'combo')).not.toBe('combo');
  });

  it('cycles drone shapes cleanly and wakes right after the top of the next hour', () => {
    expect(selectNewYearDroneShape(0)).toBe('year');
    expect(selectNewYearDroneShape(1)).toBe('star');
    expect(selectNewYearDroneShape(5)).toBe('year');
    expect(msUntilNextNewYearCheck(new Date('2026-12-31T18:59:30-05:00'), 'America/New_York')).toBe(31_000);
  });

  it('randomly selects camera choreography across both, orbit, and subject', () => {
    expect(selectNewYearCameraMode(() => 0.1)).toBe('both');
    expect(selectNewYearCameraMode(() => 0.55)).toBe('orbit');
    expect(selectNewYearCameraMode(() => 0.9)).toBe('subject');
  });
});
