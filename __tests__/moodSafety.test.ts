import { createMoodSaveGate, getLocalDateKey, isCurrentMoodAccount } from '@/lib/moodSafety';

describe('mood safety helpers', () => {
  it('uses the device-local calendar date for mood entries', () => {
    expect(getLocalDateKey(new Date(2026, 11, 13, 0, 5))).toBe('2026-12-13');
    expect(getLocalDateKey(new Date(2026, 11, 31, 23, 55))).toBe('2026-12-31');
  });

  it('rejects a save for a different or missing authenticated account', () => {
    expect(isCurrentMoodAccount('student-a', 'student-a')).toBe(true);
    expect(isCurrentMoodAccount('student-a', 'student-b')).toBe(false);
    expect(isCurrentMoodAccount('student-a', undefined)).toBe(false);
  });

  it('rejects concurrent saves until the first attempt finishes', () => {
    const gate = createMoodSaveGate();
    expect(gate.enter()).toBe(true);
    expect(gate.enter()).toBe(false);
    gate.leave();
    expect(gate.enter()).toBe(true);
  });
});
