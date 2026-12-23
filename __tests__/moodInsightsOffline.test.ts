import {
  isLowMood, smartMoodSummary, weeklyReport,
} from '@/lib/moodInsights';
import {
  flushQueuedMoods, queueMood, readQueuedMoods,
} from '@/lib/offlineMoodQueue';

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    getItem: jest.fn(async (key: string) => store.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => { store.set(key, value); }),
    removeItem: jest.fn(async (key: string) => { store.delete(key); }),
  };
});

const entry = (date: string, label: string, time = '09:00:00') => ({
  date, label, time,
});

describe('smart mood summary', () => {
  it('data kam ho to saaf bolta hai, andaza nahi lagata', () => {
    const summary = smartMoodSummary([entry('2026-12-22', 'Happy')]);
    expect(summary.enoughData).toBe(false);
    expect(summary.lines.join(' ')).toMatch(/more days/);
  });

  it('din ke hisaab se gira hua mood pakadta hai', () => {
    // 2026-12-07, 14, 21 Mondays hain; baaki din Happy.
    const entries = [
      entry('2026-12-07', 'Stressed'), entry('2026-12-14', 'Angry'),
      entry('2026-12-21', 'Sad'), entry('2026-12-08', 'Happy'),
      entry('2026-12-09', 'Happy'), entry('2026-12-10', 'Good'),
      entry('2026-12-11', 'Happy'), entry('2026-12-15', 'Happy'),
      entry('2026-12-16', 'Good'),
    ];
    const summary = smartMoodSummary(entries, new Date(2026, 11, 22));
    expect(summary.enoughData).toBe(true);
    expect(summary.lines.join(' ')).toMatch(/Mondays tend to feel heavier/);
  });
});

describe('weekly report card', () => {
  it('asal data se report banti hai', () => {
    const now = new Date(2026, 11, 22, 12);
    const report = weeklyReport(
      [entry('2026-12-22', 'Happy'), entry('2026-12-21', 'Sad'), entry('2026-12-20', 'Good')],
      ['2026-12-22', '2026-12-21'],
      now,
    );
    expect(report.checkIns).toBe(3);
    expect(report.activeDays).toBe(3);
    expect(report.journalDays).toBe(2);
    expect(report.goodThings.length).toBeGreaterThan(0);
    expect(report.nextSteps.length).toBeGreaterThan(0);
  });
});

describe('low mood suggestion', () => {
  it('gussa/udaas par madad, happy par nahi', () => {
    expect(isLowMood('Angry')).toBe(true);
    expect(isLowMood('😔')).toBe(true);
    expect(isLowMood('Happy')).toBe(false);
    expect(isLowMood('Neutral')).toBe(false);
  });
});

describe('offline mood queue', () => {
  const mood = {
    emoji: '😄', label: 'Happy', entryDate: '2026-12-22',
    entryTime: '09:00:00', scheduledLabel: 'Morning',
    scheduleKey: 'morning', notes: null, userType: 'STUDENT',
  };

  it('wahi slot dobara aaye to duplicate nahi banta', async () => {
    await queueMood('user-1', mood);
    await queueMood('user-1', { ...mood, label: 'Good', emoji: '🙂' });
    const queue = await readQueuedMoods('user-1');
    expect(queue).toHaveLength(1);
    expect(queue[0].label).toBe('Good');
  });

  it('sync safal ho to queue khaali, fail ho to entry rehti hai', async () => {
    const failed = await flushQueuedMoods('user-1', async () => false);
    expect(failed).toBe(0);
    expect(await readQueuedMoods('user-1')).toHaveLength(1);
    const sent = await flushQueuedMoods('user-1', async () => true);
    expect(sent).toBe(1);
    expect(await readQueuedMoods('user-1')).toHaveLength(0);
  });
});
