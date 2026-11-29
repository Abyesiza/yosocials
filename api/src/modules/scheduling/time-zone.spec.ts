import { addDays, localTime, startOfDay } from './time-zone.js';

describe('addDays', () => {
  it.each([
    ['2026-11-29', 1, '2026-11-30'],
    ['2026-11-30', 1, '2026-12-01'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2026-11-29', 35, '2027-01-03'],
  ])('%s + %i → %s', (day, n, expected) => {
    expect(addDays(day, n)).toBe(expected);
  });
});

describe('startOfDay', () => {
  it.each([
    ['2026-11-29', 'UTC', '2026-11-29T00:00:00.000Z'],
    ['2026-11-29', 'Africa/Kampala', '2026-11-28T21:00:00.000Z'],
    ['2026-11-29', 'America/New_York', '2026-11-29T05:00:00.000Z'],
    // Clocks went forward at 01:00 UTC; midnight was still GMT.
    ['2026-03-29', 'Europe/London', '2026-03-29T00:00:00.000Z'],
    ['2026-07-01', 'Europe/London', '2026-06-30T23:00:00.000Z'],
    ['2026-11-29', 'Asia/Kolkata', '2026-11-28T18:30:00.000Z'],
  ])('%s in %s starts at %s', (day, zone, expected) => {
    const at = startOfDay(day, zone);
    expect(at.toISOString()).toBe(expected);
    expect(localTime(at, zone)).toMatchObject({ day, minutes: 0 });
  });
});
