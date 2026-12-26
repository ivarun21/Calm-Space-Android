import {
  countCompletedMoodSlots,
  createMoodSaveGate,
  currentMoodSlot,
  getLocalDateKey,
  isCurrentMoodAccount,
  isValidLocalDateKey,
  promptableMoodSlot,
  MOOD_TIME_SLOTS,
} from '@/lib/moodSafety';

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

  it('din me sirf chhe slot, slot ke beech login par bhi mood poochha jata hai', () => {
    expect(MOOD_TIME_SLOTS).toHaveLength(6);
    // Slot ke beech me kabhi bhi aao, us slot ka mood poochha jayega.
    expect(promptableMoodSlot(new Date(2026, 11, 14, 10, 30), new Set())?.scheduleKey)
      .toBe('slot_1');
    expect(promptableMoodSlot(new Date(2026, 11, 14, 10, 59), new Set())?.scheduleKey)
      .toBe('slot_1');
    expect(promptableMoodSlot(new Date(2026, 11, 14, 12, 59), new Set())?.scheduleKey)
      .toBe('slot_2');
    expect(promptableMoodSlot(new Date(2026, 11, 14, 20, 59), new Set())?.scheduleKey)
      .toBe('slot_6');
    // Ek slot ek hi baar: entry/handling ho jaye to dobara nahi.
    expect(promptableMoodSlot(new Date(2026, 11, 14, 10, 30), new Set(['slot_1'])))
      .toBeNull();
    // Slot khatm ho jaye to woh wala nahi, sirf chalta slot.
    expect(promptableMoodSlot(new Date(2026, 11, 14, 11, 0), new Set(['slot_1']))?.scheduleKey)
      .toBe('slot_2');
    // Chhe slot ke bahar mood nahi poochha jata.
    expect(promptableMoodSlot(new Date(2026, 11, 14, 7, 59), new Set())).toBeNull();
    expect(promptableMoodSlot(new Date(2026, 11, 14, 21, 0), new Set())).toBeNull();
    expect(currentMoodSlot(new Date(2026, 11, 14, 11, 0))?.scheduleKey).toBe('slot_2');
  });

  it('counts progress by unique completed slots', () => {
    expect(countCompletedMoodSlots([
      { scheduleKey: 'slot_1' },
      { scheduleKey: 'slot_1' },
      { scheduleKey: 'slot_2' },
      { scheduleKey: '' },
      { scheduleKey: null },
      {},
      { scheduleKey: 'slot_99' },
    ])).toBe(2);
    expect(countCompletedMoodSlots([])).toBe(0);
  });

  it('validates local date keys as real calendar dates', () => {
    expect(isValidLocalDateKey('2026-12-14')).toBe(true);
    expect(isValidLocalDateKey('2024-02-29')).toBe(true);
    expect(isValidLocalDateKey('2026-02-29')).toBe(false);
    expect(isValidLocalDateKey('2026-13-01')).toBe(false);
    expect(isValidLocalDateKey('14-12-2026')).toBe(false);
    expect(isValidLocalDateKey('')).toBe(false);
  });
});
