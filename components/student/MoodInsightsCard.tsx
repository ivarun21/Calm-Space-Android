import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { runAfterInteractions } from '@/lib/runAfterInteractions';

import { parseJournalEntries } from '@/lib/journalEntries';
import { journalEntriesKey } from '@/lib/journalStorage';
import {
  smartMoodSummary, weeklyReport, type MoodInsightEntry,
} from '@/lib/moodInsights';
import { useAuth } from '@/providers/AuthProvider';

// Smart Mood Summary + hafte ki Report Card, Stats me Weekly Trend
// ke neeche. Dono asal mood/journal data se bante hain.
export function MoodInsightsCard({
  dailyMoodEntries,
}: {
  dailyMoodEntries: { [key: string]: any[] };
}) {
  const { session } = useAuth();
  const [journalDates, setJournalDates] = useState<string[]>([]);
  // Stats tab turant khule: summary/report ka hisaab screen
  // khulne ke baad peeche banta hai, tab click nahi rukta.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const task = runAfterInteractions(() => setReady(true));
    return () => task.cancel();
  }, []);

  useEffect(() => {
    const userId = session?.user.id;
    if (!userId) return;
    let live = true;
    AsyncStorage.getItem(journalEntriesKey(userId))
      .then((raw) => {
        if (!live) return;
        setJournalDates(
          parseJournalEntries(raw)
            .filter((entry) => entry.text?.trim())
            .map((entry) => entry.date),
        );
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [session?.user.id]);

  const entries = useMemo<MoodInsightEntry[]>(() => (
    Object.entries(dailyMoodEntries).flatMap(([date, list]) => (
      list.map((entry: any) => ({
        date, time: entry.time, label: entry.label, emoji: entry.emoji,
      }))
    ))
  ), [dailyMoodEntries]);

  const summary = useMemo(() => (ready ? smartMoodSummary(entries) : null), [entries, ready]);
  const report = useMemo(
    () => (ready ? weeklyReport(entries, journalDates) : null),
    [entries, journalDates, ready],
  );

  const card = {
    width: '100%' as const, backgroundColor: '#F7F0FE', borderRadius: 24,
    padding: 18, marginTop: 16, shadowColor: '#8B7AC8', shadowOpacity: 0.12,
    shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3,
  };
  const line = { fontSize: 14, color: '#4B4560', lineHeight: 20, marginTop: 8 };

  return (
    <>
      <View style={card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="sparkles-outline" size={19} color="#5B4BC4" />
          <Text style={{ fontSize: 16, fontWeight: '800', color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            Smart Mood Summary
          </Text>
        </View>
        {summary ? summary.lines.map((text) => (
          <Text key={text} style={line}>{text}</Text>
        )) : (
          null
        )}
      </View>

      <View style={card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="ribbon-outline" size={19} color="#5B4BC4" />
          <Text style={{ fontSize: 16, fontWeight: '800', color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            Your Week Report Card
          </Text>
        </View>
        {report ? (
          <Text style={line}>
            {`${report.checkIns} check-in${report.checkIns === 1 ? '' : 's'} on ${report.activeDays} day${report.activeDays === 1 ? '' : 's'}${report.journalDays ? ` · journal on ${report.journalDays} day${report.journalDays === 1 ? '' : 's'}` : ''}`}
          </Text>
        ) : (
          null
        )}
        <Text style={{ fontSize: 12, letterSpacing: 1.1, fontWeight: '700', color: '#2E7D52', marginTop: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
          WHAT WENT WELL
        </Text>
        {(report?.goodThings ?? []).map((text) => (
          <Text key={text} style={line}>• {text}</Text>
        ))}
        <Text style={{ fontSize: 12, letterSpacing: 1.1, fontWeight: '700', color: '#5B4BC4', marginTop: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
          NEXT WEEK
        </Text>
        {(report?.nextSteps ?? []).map((text) => (
          <Text key={text} style={line}>• {text}</Text>
        ))}
      </View>
    </>
  );
}
