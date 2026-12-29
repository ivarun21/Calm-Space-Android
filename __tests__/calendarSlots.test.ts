import { readFileSync } from 'fs';
import { join } from 'path';
import {
  filterBookableSlots,
  filterVisibleScheduleSlots,
  isBookableDate,
  isSundayDateString,
} from '@/lib/bookingSlots';
import { validateCustomSlot } from '@/lib/peerScheduleSafety';

// Calendar niyam (Varun, 21 Dec 2026): pichhli date booking nahi,
// Sunday slot nahi, saare slot subah 9:00 AM se shuru.
// 21 Dec 2026 Monday hai, 20 Dec Sunday tha, 27 Dec Sunday hai.
describe('calendar slot rules', () => {
  const now = new Date(2026, 11, 21, 8, 0, 0); // Monday 21 Dec, 8 AM

  it('past dates and Sundays are not bookable', () => {
    expect(isSundayDateString('2026-12-20')).toBe(true);
    expect(isSundayDateString('2026-12-21')).toBe(false);
    expect(isBookableDate('2026-12-20', now)).toBe(false); // past + Sunday
    expect(isBookableDate('2026-12-19', now)).toBe(false); // past
    expect(isBookableDate('2026-12-27', now)).toBe(false); // Sunday
    expect(isBookableDate('2026-12-21', now)).toBe(true); // today
    expect(isBookableDate('2026-12-22', now)).toBe(true);
  });

  it('student never sees past, Sunday or before-9 slots', () => {
    const slots = [
      { start_time: '08:00:00', is_available: true, is_booked: false },
      { start_time: '08:30:00', is_available: true, is_booked: false },
      { start_time: '09:00:00', is_available: true, is_booked: false },
      { start_time: '10:00:00', is_available: true, is_booked: false },
    ];
    expect(filterBookableSlots(slots, '2026-12-22', now).map((s) => s.start_time))
      .toEqual(['09:00:00', '10:00:00']);
    expect(filterBookableSlots(slots, '2026-12-27', now)).toEqual([]);
    expect(filterBookableSlots(slots, '2026-12-19', now)).toEqual([]);
  });

  it('old account schedule hides legacy 8 AM, Sunday and past slots', () => {
    const rows = [
      { date: '2026-12-22', start_time: '08:00:00' },
      { date: '2026-12-22', start_time: '8:30 AM' },
      { date: '2026-12-22', start_time: '09:00:00' },
      { date: '2026-12-27', start_time: '10:00:00' }, // Sunday
      { date: '2026-12-19', start_time: '10:00:00' }, // past
      { date: '2026-12-21', start_time: '09:00:00' }, // today, kept
      { date: '2026-12-22', start_time: 'garbage' },
    ];
    expect(filterVisibleScheduleSlots(rows, now)
      .map((s) => `${s.date} ${s.start_time}`))
      .toEqual(['2026-12-22 09:00:00', '2026-12-21 09:00:00']);
    const read = (...parts: string[]) =>
      readFileSync(join(__dirname, '..', ...parts), 'utf8');
    expect(read('src', 'features', 'student', 'screens', 'PeerScheduleScreen.tsx'))
      .toContain('filterVisibleScheduleSlots');
    expect(read('src', 'features', 'expert', 'screens', 'ExpertScheduleScreen.tsx'))
      .toContain('filterVisibleScheduleSlots');
  });

  it('peer custom slot rejects Sunday and before-9 starts', () => {
    expect(validateCustomSlot({
      date: '2026-12-27', start_time: '10:00:00', end_time: '10:50:00',
      existingSlots: [], now,
    })).toMatch(/Sunday/);
    expect(validateCustomSlot({
      date: '2026-12-22', start_time: '08:00:00', end_time: '08:50:00',
      existingSlots: [], now,
    })).toMatch(/9:00 AM/);
    expect(validateCustomSlot({
      date: '2026-12-22', start_time: '09:00:00', end_time: '09:50:00',
      existingSlots: [], now,
    })).toBeNull();
  });

  it('booking and schedule screens carry the same rule', () => {
    const read = (...parts: string[]) =>
      readFileSync(join(__dirname, '..', ...parts), 'utf8');
    const booking = read('components', 'student', 'modals', 'BookingModal.tsx');
    expect(booking).toContain('date.getDay() === 0');
    expect(booking).not.toContain("'08:00");
    const expert = read('src', 'features', 'expert', 'screens', 'ExpertScheduleScreen.tsx');
    expect(expert).toContain('isBookableDate');
    expect(expert).toContain('9:00 AM - 3:50 PM');
    expect(expert).not.toContain('8:00 AM');
    const peer = read('src', 'features', 'student', 'screens', 'PeerScheduleScreen.tsx');
    expect(peer).toContain('isBookableDate');
    expect(peer).not.toContain("'08:00:00'");
    const auto = read('lib', 'autoSchedule.ts');
    expect(auto).not.toContain("'08:00:00'");
    expect(auto).toContain('date.getDay() === 0');
  });

  it('prepared migration drops 8 AM and Sunday server-side, booked kept', () => {
    const sql = readFileSync(
      join(__dirname, '..', 'supabase', 'migrations',
        '20261221_calendar_slots_9am_no_sunday.sql'),
      'utf8',
    );
    expect(sql).not.toContain("'08:00'::time");
    expect(sql).toContain('extract(dow from d.day) <> 0');
    expect(sql).toContain('booked_by is null');
  });
});
