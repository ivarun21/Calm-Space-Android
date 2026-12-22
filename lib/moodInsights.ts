// Smart Mood Summary aur hafte ki Report Card: asal mood data se
// hi baat banti hai. Data kam ho to saaf bolta hai, andaza nahi
// lagata (Varun, 22 Dec 2026).

export interface MoodInsightEntry {
  date: string | null;
  time?: string | null;
  label?: string | null;
  emoji?: string | null;
}

const SCORE: Record<string, number> = {
  Happy: 5, Good: 4, Neutral: 3, Tired: 3,
  Sad: 2, Anxious: 2, Stressed: 1, Angry: 1,
};
const EMOJI_LABEL: Record<string, string> = {
  '😄': 'Happy', '🙂': 'Good', '😐': 'Neutral', '😔': 'Sad',
  '😡': 'Angry', '😰': 'Anxious', '😖': 'Stressed', '🥱': 'Tired',
};
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function moodScore(entry: MoodInsightEntry): number | null {
  const label = entry.label || (entry.emoji ? EMOJI_LABEL[entry.emoji] : null);
  return label && SCORE[label] ? SCORE[label] : null;
}

interface Scored { date: Date; score: number; hour: number | null }

function scoredEntries(entries: MoodInsightEntry[]): Scored[] {
  const out: Scored[] = [];
  for (const entry of entries) {
    const score = moodScore(entry);
    if (score === null || !entry.date) continue;
    const [y, m, d] = entry.date.split('-').map(Number);
    if (!y || !m || !d) continue;
    const date = new Date(y, m - 1, d);
    if (Number.isNaN(date.getTime())) continue;
    const hourMatch = /^(\d{1,2})/.exec(String(entry.time ?? ''));
    const hour = hourMatch ? Number(hourMatch[1]) : null;
    out.push({ date, score, hour: hour !== null && hour >= 0 && hour <= 23 ? hour : null });
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime());
}

const avg = (list: Scored[]) => list.reduce((sum, e) => sum + e.score, 0) / list.length;
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export interface SmartMoodSummary {
  enoughData: boolean;
  lines: string[];
}

export function smartMoodSummary(
  entries: MoodInsightEntry[],
  now: Date = new Date(),
): SmartMoodSummary {
  const scored = scoredEntries(entries);
  const days = new Set(scored.map((e) => dayKey(e.date)));
  if (scored.length < 7 || days.size < 4) {
    return {
      enoughData: false,
      lines: [
        `You have ${scored.length} check-in${scored.length === 1 ? '' : 's'} so far.`,
        'Check in on a few more days and your pattern will show here.',
      ],
    };
  }

  const lines: string[] = [];
  const overall = avg(scored);

  // Din ke hisaab se: kis din mood sabse neeche rehta hai.
  const byWeekday = new Map<number, Scored[]>();
  scored.forEach((e) => {
    const list = byWeekday.get(e.date.getDay()) ?? [];
    list.push(e);
    byWeekday.set(e.date.getDay(), list);
  });
  let lowestDay: { day: number; mean: number } | null = null;
  let highestDay: { day: number; mean: number } | null = null;
  for (const [day, list] of byWeekday) {
    if (list.length < 2) continue;
    const mean = avg(list);
    if (!lowestDay || mean < lowestDay.mean) lowestDay = { day, mean };
    if (!highestDay || mean > highestDay.mean) highestDay = { day, mean };
  }
  if (lowestDay && overall - lowestDay.mean >= 0.5) {
    lines.push(`${DAY_NAMES[lowestDay.day]}s tend to feel heavier for you. A small break or a peer chat that day can help.`);
  }
  if (highestDay && highestDay.mean - overall >= 0.5 && highestDay.day !== lowestDay?.day) {
    lines.push(`${DAY_NAMES[highestDay.day]}s are usually your brighter days.`);
  }

  // Din ke samay ke hisaab se: subah, dopahar ya shaam.
  const buckets: { name: string; list: Scored[] }[] = [
    { name: 'mornings', list: scored.filter((e) => e.hour !== null && e.hour < 12) },
    { name: 'afternoons', list: scored.filter((e) => e.hour !== null && e.hour >= 12 && e.hour < 17) },
    { name: 'evenings', list: scored.filter((e) => e.hour !== null && e.hour >= 17) },
  ].filter((b) => b.list.length >= 3);
  if (buckets.length >= 2) {
    const sorted = [...buckets].sort((a, b) => avg(a.list) - avg(b.list));
    if (avg(sorted[sorted.length - 1].list) - avg(sorted[0].list) >= 0.6) {
      lines.push(`Your mood dips most in the ${sorted[0].name}. Try a short breathing break then.`);
    }
  }

  // Pichhle hafte se is hafte ka badlav.
  const weekMs = 7 * 86400000;
  const thisWeek = scored.filter((e) => now.getTime() - e.date.getTime() < weekMs);
  const lastWeek = scored.filter((e) => {
    const age = now.getTime() - e.date.getTime();
    return age >= weekMs && age < 2 * weekMs;
  });
  if (thisWeek.length >= 3 && lastWeek.length >= 3) {
    const diff = avg(thisWeek) - avg(lastWeek);
    if (diff >= 0.4) lines.push('This week is going better than last week. Keep doing what is working.');
    else if (diff <= -0.4) lines.push('This week feels heavier than last week. Be extra gentle with yourself.');
  }

  if (!lines.length) {
    lines.push('Your mood has been fairly steady. Keep checking in to spot new patterns.');
  }
  return { enoughData: true, lines: lines.slice(0, 3) };
}

export interface WeeklyReport {
  checkIns: number;
  activeDays: number;
  journalDays: number;
  bestDay: string | null;
  toughDay: string | null;
  goodThings: string[];
  nextSteps: string[];
}

export function weeklyReport(
  entries: MoodInsightEntry[],
  journalDates: string[],
  now: Date = new Date(),
): WeeklyReport {
  const weekMs = 7 * 86400000;
  const scored = scoredEntries(entries).filter((e) => now.getTime() - e.date.getTime() < weekMs);
  const activeDays = new Set(scored.map((e) => dayKey(e.date))).size;
  const journalDays = new Set(
    journalDates.filter((key) => {
      const [y, m, d] = key.split('-').map(Number);
      if (!y || !m || !d) return false;
      return now.getTime() - new Date(y, m - 1, d).getTime() < weekMs;
    }),
  ).size;

  let bestDay: string | null = null;
  let toughDay: string | null = null;
  if (scored.length) {
    const byDay = new Map<string, Scored[]>();
    scored.forEach((e) => {
      const list = byDay.get(dayKey(e.date)) ?? [];
      list.push(e);
      byDay.set(dayKey(e.date), list);
    });
    let best = -Infinity;
    let tough = Infinity;
    byDay.forEach((list) => {
      const mean = avg(list);
      if (mean > best) { best = mean; bestDay = DAY_NAMES[list[0].date.getDay()]; }
      if (mean < tough) { tough = mean; toughDay = DAY_NAMES[list[0].date.getDay()]; }
    });
    if (bestDay === toughDay) toughDay = null;
  }

  const goodThings: string[] = [];
  if (activeDays >= 5) goodThings.push(`You checked in on ${activeDays} days this week. That consistency helps.`);
  else if (activeDays > 0) goodThings.push(`You checked in on ${activeDays} day${activeDays === 1 ? '' : 's'} this week.`);
  if (journalDays > 0) goodThings.push(`You wrote in your journal on ${journalDays} day${journalDays === 1 ? '' : 's'}.`);
  if (bestDay) goodThings.push(`${bestDay} was your brightest day.`);
  if (!goodThings.length) goodThings.push('A quiet week. One small check-in is a good restart.');

  const nextSteps: string[] = [];
  if (activeDays < 5) nextSteps.push('Try one mood check-in a day next week.');
  if (journalDays === 0) nextSteps.push('Write one short journal line, even by voice.');
  if (toughDay) nextSteps.push(`Plan a small break on ${toughDay}, your tougher day.`);
  if (!nextSteps.length) nextSteps.push('Keep the same rhythm next week. It is working.');
  nextSteps.push('One breathing session on a heavy day can reset the mood.');

  return {
    checkIns: scored.length,
    activeDays,
    journalDays,
    bestDay,
    toughDay,
    goodThings: goodThings.slice(0, 3),
    nextSteps: nextSteps.slice(0, 3),
  };
}

// Bura mood select hote hi ek chhota suggestion: ek baar me ek hi,
// tang nahi karta.
export function isLowMood(labelOrEmoji: string | null | undefined): boolean {
  if (!labelOrEmoji) return false;
  const label = EMOJI_LABEL[labelOrEmoji] ?? labelOrEmoji;
  return ['Sad', 'Angry', 'Anxious', 'Stressed'].includes(label);
}
