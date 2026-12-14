// Share-sheet export of the user's own data (profile/journal/gratitude/mood).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Share } from 'react-native';
import { supabase } from '@/lib/supabase';
import { journalEntriesKey, unifiedGratitudeKey } from '@/lib/journalStorage';
import { parseGratitudeEntries, parseJournalEntries } from '@/lib/journalEntries';
import { buildDataExport } from '@/lib/accountSettings';

export async function exportMyData(userId: string, profile: unknown): Promise<void> {
  const [journalRaw, gratitudeRaw] = await AsyncStorage.multiGet([
    journalEntriesKey(userId), unifiedGratitudeKey(userId),
  ]).then((rows) => rows.map(([, v]) => v));
  const { data: moods } = await supabase.from('mood_entries').select('*')
    .eq('user_id', userId).order('entry_date', { ascending: true }).limit(1000);
  const text = buildDataExport({
    profile, journal: parseJournalEntries(journalRaw),
    gratitude: parseGratitudeEntries(gratitudeRaw), moods: moods ?? [],
  });
  await Share.share({ title: 'My Calm Space data', message: text });
}
