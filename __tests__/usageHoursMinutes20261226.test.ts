import { readFileSync } from 'fs';
import { join } from 'path';
import { formatUsageMinutes, formatUsageShort } from '../lib/formatUsage';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('app usage hours aur minutes combination', () => {
  it('minutes ko hours + minutes me badalta hai', () => {
    expect(formatUsageMinutes(0)).toBe('0 minutes');
    expect(formatUsageMinutes(1)).toBe('1 minute');
    expect(formatUsageMinutes(45)).toBe('45 minutes');
    expect(formatUsageMinutes(60)).toBe('1 hour');
    expect(formatUsageMinutes(61)).toBe('1 hour 1 minute');
    expect(formatUsageMinutes(135)).toBe('2 hours 15 minutes');
  });

  it('chhota format bhi combination rakhta hai', () => {
    expect(formatUsageShort(45)).toBe('45m');
    expect(formatUsageShort(60)).toBe('1h');
    expect(formatUsageShort(135)).toBe('2h 15m');
  });

  it('Admin usage displays formatter use karte hain', () => {
    const card = read('components/admin/AppUsageCard.tsx');
    expect(card).toContain('formatUsageMinutes(totalMinutes)');
    expect(card).toContain('formatUsageShort(day.minutes)');
    const logs = read('components/admin/ActivityLogs.tsx');
    expect(logs).toContain('formatUsageMinutes(selectedUsage.weekMinutes)');
    expect(logs).toContain('formatUsageShort(minutes)');
  });
});
