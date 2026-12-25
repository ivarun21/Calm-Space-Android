import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { AutoRetry } from '@/components/AutoRetry';
import { useAuth } from '@/providers/AuthProvider';
import { loadScreenCache, peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { formatUsageMinutes, formatUsageShort } from '@/lib/formatUsage';

// Support Team Home ke sabse upar: app usage daily wise, roz ka
// alag, minutes me, leti hui bottle wali bar ke saath. Saare
// users ka total hai; account delete ho jaye to bhi purana usage
// isme rehta hai. Server wala hissa SQL file
// 20261222_app_usage_time.sql se lagega.

const withTimeout = <T,>(request: PromiseLike<T>, ms = 15000): Promise<T> =>
  Promise.race([
    Promise.resolve(request),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), ms)),
  ]);

interface DayUsage {
  day: string;
  minutes: number;
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Is week ke saat din, Monday se. Jo din abhi aaya nahi, uska
// usage zero dikhega.
const weekDays = (rows: { day: string; total_seconds: number }[]): DayUsage[] => {
  const byDay = new Map(rows.map((row) => [
    String(row.day).slice(0, 10),
    Math.round(Number(row.total_seconds ?? 0) / 60),
  ]));
  const today = new Date();
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  return DAY_NAMES.map((_, index) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return { day: key, minutes: byDay.get(key) ?? 0 };
  });
};

// null = load nahi hua (SQL abhi nahi lagi ho sakti hai).
const fetchWeekUsage = async (): Promise<DayUsage[] | null> => {
  try {
    const { data, error } = await withTimeout(
      supabase.rpc('admin_app_usage_daily'));
    if (error) throw error;
    return weekDays(Array.isArray(data) ? data : []);
  } catch {
    return null;
  }
};

export function AppUsageCard() {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const [days, setDays] = useState<DayUsage[] | null>(() => accountId ? peekScreenCache<DayUsage[]>(accountId, 'admin-app-usage') : null);
  const [available, setAvailable] = useState(true);
  const [failed, setFailed] = useState(false);

  const applyUsage = useCallback((week: DayUsage[] | null) => {
    if (week) {
      setDays(week);
      if (accountId) saveScreenCache(accountId, 'admin-app-usage', week, { persist: true });
      setAvailable(true);
      setFailed(false);
    } else {
      // SQL abhi nahi lagi ho to saaf batao, error screen nahi.
      setAvailable(false);
      setFailed(true);
    }
  }, [accountId]);

  const load = useCallback(async () => {
    applyUsage(await fetchWeekUsage());
  }, [applyUsage]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      if (accountId) {
        const cached = await loadScreenCache<DayUsage[]>(accountId, 'admin-app-usage');
        if (alive && cached) setDays(cached);
      }
      const week = await fetchWeekUsage();
      if (alive) applyUsage(week);
    })();
    return () => { alive = false; };
  }, [applyUsage, accountId]);

  const totalMinutes = (days ?? []).reduce((sum, day) => sum + day.minutes, 0);
  const maxMinutes = Math.max(60, ...(days ?? []).map((day) => day.minutes));
  const todayIndex = (new Date().getDay() + 6) % 7;

  return (
    <View style={styles.card}>
      <Text style={[styles.heading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>App Usage</Text>
      {days === null && !failed ? (
        null
      ) : !available ? (
        <>
          <Text style={styles.note}>
            Usage counting is not switched on yet. Once it is switched
            on, daily app usage will show here.
          </Text>
          <AutoRetry onRetry={() => { void load(); }} />
        </>
      ) : (
        <>
          <Text style={[styles.total, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{formatUsageMinutes(totalMinutes)} this week</Text>
          <Text style={styles.note}>
            Total time all users spent in the app, day by day.
          </Text>
          {(days ?? []).map((day, index) => (
            <View key={day.day} style={styles.dayRow}>
              <Text style={[styles.dayName, index === todayIndex && styles.dayToday]}>
                {DAY_NAMES[index]}{index === todayIndex ? ' · Today' : ''}
              </Text>
              {/* Leti hui bottle jaisi bar: bhara hissa us din ka use hai. */}
              <View style={styles.bottleRow}>
                <View style={styles.bottleBody}>
                  <View style={[styles.bottleFill, {
                    width: `${Math.min(100, Math.round((day.minutes / maxMinutes) * 100))}%`,
                  }]} />
                </View>
                <View style={styles.bottleNeck} />
                <View style={styles.bottleCap} />
              </View>
              <Text style={[styles.dayMinutes, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{formatUsageShort(day.minutes)}</Text>
            </View>
          ))}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#F7F0FE', padding: 16, borderRadius: 26, marginBottom: 20,
    shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 }, elevation: 3,
  },
  heading: { fontSize: 16, fontWeight: '800', color: '#171233', marginBottom: 4 },
  total: { fontSize: 22, fontWeight: '800', color: '#171233' },
  note: { color: '#4B4560', fontSize: 13, marginBottom: 10 },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  dayName: { width: 76, color: '#4B4560', fontSize: 13, fontWeight: '600' },
  dayToday: { color: '#5B4BC4', fontWeight: '800' },
  bottleRow: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  bottleBody: {
    flex: 1, height: 24, borderRadius: 12, overflow: 'hidden',
    backgroundColor: '#E7E4FB', borderWidth: 1, borderColor: '#D9CFF5',
  },
  bottleFill: { height: '100%', backgroundColor: '#5B4BC4', borderRadius: 12 },
  bottleNeck: {
    width: 16, height: 13, backgroundColor: '#E7E4FB',
    borderWidth: 1, borderColor: '#D9CFF5', borderLeftWidth: 0,
  },
  bottleCap: { width: 8, height: 17, borderRadius: 3, backgroundColor: '#5B4BC4' },
  dayMinutes: { width: 76, textAlign: 'right', color: '#171233', fontSize: 13, fontWeight: '700' },
});
