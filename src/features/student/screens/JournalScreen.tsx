import AsyncStorage from '@react-native-async-storage/async-storage';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Share, Text, TextInput, TouchableOpacity, View, StatusBar } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '@/providers/AuthProvider';
import { journalEntriesKey, journalStorageKey, journalStorageKeys, toolkitGratitudeKey, unifiedGratitudeKey, LEGACY_JOURNAL_KEYS } from '@/lib/journalStorage';
import {
  journalExportText, mergeGratitudeEntries, migrateLegacyJournalText,
  parseGratitudeEntries, parseJournalEntries, searchJournalEntries, upsertJournalEntry,
  type JournalEntry,
} from '@/lib/journalEntries';
import { scheduleClipboardClear } from '@/lib/clipboardSafety';
import {
  fetchRemoteJournal, mergeJournalEntries, pushJournalEntries,
  syncGratitudeDay, syncJournalDay,
} from '@/lib/journalSync';
import { useScreenCaptureProtection } from '@/lib/useScreenCaptureProtection';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { validateText } from '@/lib/validation';

// Pasted control characters never belong in stored text (newlines/tabs ok
// in long text; single-line search drops every control character).
const stripControlChars = (text: string) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
const stripSearchControlChars = (text: string) => text.replace(/[\u0000-\u001F\u007F]/g, '');
import { getLocalDateKey } from '@/lib/moodSafety';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { recordAudit } from '@/lib/integrity';
import { Ionicons } from '@expo/vector-icons';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(45, (StatusBar.currentHeight ?? 0) + 20);

type GratitudeEntry = { id: string; date: string; items: string[]; timestamp: string };

export default function Journal() {
  const keyboardInset = useKeyboardComposerInset();
  useScreenCaptureProtection('journal');
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const userId = session?.user.id ?? null;
  const activeUserRef = useRef(userId);
  activeUserRef.current = userId;
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadRetryNonce, setLoadRetryNonce] = useState(0);
  const journalWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const journalSyncTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const journalLoggedRef = useRef(false);
  const gratitudeSaveInFlight = useRef(false);
  const [journalText, setJournalText] = useState('');
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [selectedDate, setSelectedDate] = useState(getLocalDateKey());
  const [searchQuery, setSearchQuery] = useState('');
  const [gratitudeModal, setGratitudeModal] = useState(false);
  const [gratitudeInputs, setGratitudeInputs] = useState(['', '', '']);
  const [gratitudeEntries, setGratitudeEntries] = useState<GratitudeEntry[]>([]);
  const [gratitudeSaved, setGratitudeSaved] = useState(false);
  const [gratitudeDate, setGratitudeDate] = useState(getLocalDateKey());
  const [visibleCount, setVisibleCount] = useState(30);
  const viewRef = useRef<View>(null);

  // Background customization state
  const [backgroundModal, setBackgroundModal] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [backgroundImage, setBackgroundImage] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'entry'>('list');
  const [filter, setFilter] = useState<'all' | 'reflections' | 'gratitude'>('all');
  const [searchOpen, setSearchOpen] = useState(false);

  // Keep old account content out of memory while a new account's data loads.
  // Legacy unscoped notes have no trustworthy owner. Never auto-import them.
  useEffect(() => {
    let active = true;
    setLoadedUserId(null);
    setLoadFailed(false);
    setJournalText('');
    setJournalEntries([]);
    setSelectedDate(getLocalDateKey());
    setSearchQuery('');
    setGratitudeEntries([]);
    setGratitudeInputs(['', '', '']);
    setGratitudeModal(false);
    setGratitudeSaved(false);
    setIsDarkMode(false);
    setBackgroundImage(null);
    if (!userId) return () => { active = false; };

    const applySaved = (rows: readonly (readonly [string, string | null])[]) => {
      const saved = new Map(rows);
      setJournalText(saved.get(journalStorageKey(userId, 'journal_text')) ?? '');
      setGratitudeEntries(parseGratitudeEntries(saved.get(journalStorageKey(userId, 'gratitude_entries'))));
      setIsDarkMode(saved.get(journalStorageKey(userId, 'journal_dark_mode')) === 'true');
      setBackgroundImage(saved.get(journalStorageKey(userId, 'journal_background')) || null);
    };

    const load = async () => {
      try {
        const keys = journalStorageKeys(userId);
        const scoped = await AsyncStorage.multiGet(keys);
        if (!active || activeUserRef.current !== userId) return;
        applySaved(scoped);
        // Dated entries + one gratitude store: merge old shapes, lose nothing.
        const [entriesRaw, toolkitGratitudeRaw] = await AsyncStorage.multiGet([
          journalEntriesKey(userId), toolkitGratitudeKey(userId),
        ]).then((rows) => rows.map(([, v]) => v));
        if (!active || activeUserRef.current !== userId) return;
        const legacyText = new Map(scoped).get(journalStorageKey(userId, 'journal_text'));
        const localEntries = migrateLegacyJournalText(parseJournalEntries(entriesRaw), legacyText, getLocalDateKey());
        const localGratitude = mergeGratitudeEntries(
          parseGratitudeEntries(new Map(scoped).get(unifiedGratitudeKey(userId))),
          parseGratitudeEntries(toolkitGratitudeRaw),
        );
        // Server copy joins the device copy: newer day wins for the
        // journal, gratitude items union. Then push the merged set
        // up so device-only entries reach the database too.
        // If the fetch fails we do NOT know the server state: show
        // the local copy only, and skip the merge/push entirely so
        // stale local entries cannot overwrite newer server ones.
        let remote: Awaited<ReturnType<typeof fetchRemoteJournal>> | null = null;
        try {
          remote = await fetchRemoteJournal(userId);
        } catch {
          remote = null;
        }
        if (!active || activeUserRef.current !== userId) return;
        const entries = remote
          ? mergeJournalEntries(localEntries, remote.journal) : localEntries;
        const mergedGratitude = remote
          ? mergeGratitudeEntries(localGratitude, remote.gratitude) : localGratitude;
        setJournalEntries(entries);
        const todayEntry = entries.find((e) => e.date === getLocalDateKey());
        if (todayEntry) setJournalText(todayEntry.text);
        setGratitudeEntries(mergedGratitude);
        if (remote) {
          void pushJournalEntries(userId, entries, mergedGratitude);
          await AsyncStorage.multiSet([
            [journalEntriesKey(userId), JSON.stringify(entries)],
            [unifiedGratitudeKey(userId), JSON.stringify(mergedGratitude)],
          ]);
          await AsyncStorage.removeItem(toolkitGratitudeKey(userId));
        }
        setLoadedUserId(userId);

        if (scoped.some(([, value]) => value !== null)) return;
        const legacy = await AsyncStorage.multiGet([...LEGACY_JOURNAL_KEYS]);
        if (!active || activeUserRef.current !== userId ||
            !legacy.some(([, value]) => value !== null && value !== '')) return;

        Alert.alert(
          'Older journal notes found',
          'This device has notes from an older app version without an account ID. Import only if they are yours; otherwise leave them untouched.',
          [
            { text: 'Not mine', style: 'cancel' },
            {
              text: 'Import my notes',
              onPress: () => {
                void (async () => {
                  try {
                    if (!active || activeUserRef.current !== userId) return;
                    const current = await AsyncStorage.multiGet(keys);
                    if (current.some(([, value]) => value !== null)) {
                      Alert.alert('Import skipped', 'Your account already has journal data.');
                      return;
                    }
                    const oldRows = await AsyncStorage.multiGet([...LEGACY_JOURNAL_KEYS]);
                    const toImport = oldRows
                      .filter((row): row is [string, string] => row[1] !== null)
                      .map(([field, value]) =>
                        [journalStorageKey(userId, field as typeof LEGACY_JOURNAL_KEYS[number]), value] as [string, string]);
                    if (!toImport.length || !active || activeUserRef.current !== userId) return;
                    await AsyncStorage.multiSet(toImport);
                    await AsyncStorage.multiRemove([...LEGACY_JOURNAL_KEYS]);
                    if (active && activeUserRef.current === userId) {
                      applySaved(await AsyncStorage.multiGet(keys));
                    }
                  } catch {
                    Alert.alert('Import failed', 'Your older journal data was not intentionally discarded. Please try again.');
                  }
                })();
              },
            },
          ]
        );
      } catch {
        if (active && activeUserRef.current === userId) {
          setLoadedUserId(null);
          setLoadFailed(true);
        }
      }
    };

    void load();
    return () => { active = false; };
  }, [userId, loadRetryNonce]);

  useEffect(() => () => {
    journalSyncTimers.current.forEach((timer) => clearTimeout(timer));
    journalSyncTimers.current.clear();
  }, []);

  // Serialize rapid typing writes to prevent late writes replacing newer text.
  const saveJournalText = (rawText: string) => {
    if (!userId || loadedUserId !== userId || activeUserRef.current !== userId) return;
    if (selectedDate > getLocalDateKey()) return; // no future-dated entries
    const text = stripControlChars(rawText).slice(0, INPUT_LIMITS.journalEntry);
    // Activity log: ek session mein ek baar, sirf entry save hui; text kabhi nahi.
    if (text.trim() && !journalLoggedRef.current) {
      journalLoggedRef.current = true;
      void recordAudit('journal.save', 'journal_entries', null, {});
    }
    setJournalText(text);
    const next = upsertJournalEntry(journalEntries, selectedDate, text);
    setJournalEntries(next);
    const entriesKey = journalEntriesKey(userId);
    const mirrorKey = journalStorageKey(userId, 'journal_text');
    const isToday = selectedDate === getLocalDateKey();
    journalWriteQueue.current = journalWriteQueue.current
      .catch(() => {})
      .then(async () => {
        await AsyncStorage.setItem(entriesKey, JSON.stringify(next));
        if (isToday) await AsyncStorage.setItem(mirrorKey, text);
      })
      .then(() => {
        // Server sync after a short typing pause, latest text only.
        // One timer per date: editing another date must not cancel
        // this date's pending sync.
        const syncUser = userId;
        const syncDate = selectedDate;
        const pending = journalSyncTimers.current.get(syncDate);
        if (pending) clearTimeout(pending);
        journalSyncTimers.current.set(syncDate, setTimeout(() => {
          journalSyncTimers.current.delete(syncDate);
          if (activeUserRef.current === syncUser) {
            void syncJournalDay(syncUser, syncDate, text);
          }
        }, 800));
      })
      .catch(() => Alert.alert('Save failed', 'Your journal change could not be saved on this device.'));
  };

  const openEntry = (entry: JournalEntry) => {
    setSelectedDate(entry.date);
    setJournalText(entry.text);
    setView('entry');
  };
  const openToday = () => {
    const today = getLocalDateKey();
    setSelectedDate(today);
    setJournalText(journalEntries.find((e) => e.date === today)?.text ?? '');
    setView('entry');
  };

  const openGratitudeModal = (date: string = getLocalDateKey()) => {
    if (date > getLocalDateKey()) return; // no future-dated entries
    // Prefill that date's saved entry so reopening a past card shows
    // (and edits) that day, not today's.
    const savedEntry = gratitudeEntries.find((entry) => entry.date === date);
    setGratitudeDate(date);
    setGratitudeInputs(
      savedEntry
        ? [savedEntry.items[0] ?? '', savedEntry.items[1] ?? '', savedEntry.items[2] ?? '']
        : ['', '', ''],
    );
    setGratitudeSaved(false);
    setGratitudeModal(true);
  };

  const saveGratitudeEntry = async () => {
    if (!userId || loadedUserId !== userId || activeUserRef.current !== userId ||
        gratitudeSaveInFlight.current) return;

    const today = gratitudeDate;
    const existing = gratitudeEntries.find((entry) => entry.date === today);
    // The modal edits only the first 3 items; keep any beyond that.
    const nextItems = [
      ...gratitudeInputs.map(item => item.trim()).filter(Boolean),
      ...(existing?.items.slice(3) ?? []),
    ];
    if (!gratitudeInputs.some(item => item.trim())) return; // blank save never wipes today's entry
    for (const item of gratitudeInputs) {
      const check = validateText(item, { label: 'Gratitude item', maxLength: INPUT_LIMITS.gratitudeItem, required: false });
      if (!check.ok) { Alert.alert('Unable to save', check.error); return; }
    }
    const isUnchanged = !!existing &&
      existing.items.length === nextItems.length &&
      existing.items.every((item, index) => item === nextItems[index]);
    if (existing && !isUnchanged) {
      Alert.alert(
        today === getLocalDateKey() ? "Replace today's entry?" : `Replace entry for ${today}?`,
        'You already saved a gratitude entry for this date. Saving will replace it.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Replace', onPress: () => { void writeGratitudeEntry(today); } },
        ],
      );
      return;
    }
    await writeGratitudeEntry(today);
  };

  const writeGratitudeEntry = async (today: string) => {
    if (!userId || loadedUserId !== userId || activeUserRef.current !== userId ||
        gratitudeSaveInFlight.current) return;
    const existing = gratitudeEntries.find((entry) => entry.date === today);
    const items = [
      ...gratitudeInputs.map(item => item.trim()).filter(Boolean),
      ...(existing?.items.slice(3) ?? []),
    ];
    if (!gratitudeInputs.some(item => item.trim())) return; // blank save never wipes today's entry
    gratitudeSaveInFlight.current = true;
    try {
      const newEntry: GratitudeEntry = { id: `gratitude-${today}`, date: today, items, timestamp: new Date().toISOString() };
      const updated = [newEntry, ...gratitudeEntries.filter(e => e.date !== today)];
      await AsyncStorage.setItem(unifiedGratitudeKey(userId), JSON.stringify(updated));
      await syncGratitudeDay(userId, newEntry);
      if (activeUserRef.current !== userId) return;
      setGratitudeEntries(updated);
      setGratitudeSaved(true);
      // Stay open: the saved entry appears in the history list below
      // (and on the journal screen) instead of vanishing on a timer.
    } catch {
      Alert.alert('Save failed', 'Your gratitude entry could not be saved. Please try again.');
    } finally {
      gratitudeSaveInFlight.current = false;
    }
  };

  // Export journal as text file
  const exportJournal = async () => {
    try {
      const content = journalExportText(journalEntries, gratitudeEntries);
      Alert.alert('Journal Export', 'Choose an option:', [
        {
          text: 'Share',
          onPress: async () => { await Share.share({ title: 'My Journal', message: content }); },
        },
        {
          text: 'Copy to Clipboard',
          onPress: async () => {
            await Clipboard.setStringAsync(content);
            scheduleClipboardClear(Clipboard, content);
            Alert.alert('Copied', 'Journal copied. For your privacy it will be cleared from the clipboard in 60 seconds.');
          }
        },
        { text: 'Cancel', style: 'cancel' }
      ]);
    } catch {
      Alert.alert('Error', 'Failed to export journal');
    }
  };

  // Background customization functions
  const setDarkMode = async (newDarkMode: boolean) => {
    setIsDarkMode(newDarkMode);
    if (!userId || loadedUserId !== userId) return;
    try {
      await AsyncStorage.setItem(journalStorageKey(userId, 'journal_dark_mode'), JSON.stringify(newDarkMode));
    } catch {
      Alert.alert('Save failed', 'Theme preference could not be saved.');
    }
  };

  const selectBackgroundImage = () => {
    Alert.alert(
      'Background Options',
      'Choose a background option:',
      [
        { text: 'Nature', onPress: () => setCustomBackground('nature') },
        { text: 'Ocean', onPress: () => setCustomBackground('ocean') },
        { text: 'Sunset', onPress: () => setCustomBackground('sunset') },
        { text: 'Space', onPress: () => setCustomBackground('space') },
        { text: 'Default', onPress: () => setCustomBackground(null) },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  };

  const setCustomBackground = async (backgroundType: string | null) => {
    setBackgroundImage(backgroundType);
    if (!userId || loadedUserId !== userId) return;
    try {
      await AsyncStorage.setItem(journalStorageKey(userId, 'journal_background'), backgroundType || '');
    } catch {
      Alert.alert('Save failed', 'Background preference could not be saved.');
    }
  };

  // Get dynamic background colors based on settings
  const getBackgroundColors = () => {
    if (isDarkMode) {
      // Bright-only app: the deeper option is still pastel lavender
      // with deep violet text, never a dark theme.
      return {
        primary: '#EFE9FB',
        secondary: '#E7E4FB',
        text: '#171233',
        border: '#D9CFF5',
        input: '#FFFFFF',
      };
    } else {
      return {
        primary: '#FFFFFF',
        secondary: '#FFFFFF',
        text: '#171233',
        border: '#E7E4FB',
        input: '#FFFFFF',
      };
    }
  };

  const filteredJournal = filter === 'gratitude' ? [] : searchJournalEntries(journalEntries, searchQuery);
  const filteredGratitude = filter === 'reflections' ? [] : [...gratitudeEntries]
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((e) => !searchQuery.trim() || e.items.join(' ').toLowerCase().includes(searchQuery.trim().toLowerCase()));
  const hasMoreEntries = filteredJournal.length > visibleCount || filteredGratitude.length > visibleCount;

  const baseColors = getBackgroundColors();
  // The space background is dark in both modes; keep text readable on it.
  const colors = baseColors;

  // Get background style based on selected image
  const getBackgroundStyle = () => {
    const baseStyle = {
      // Soft default: transparent so the theme gradient shows;
      // deep-lavender choice and named backgrounds still cover it.
      backgroundColor: isDarkMode ? colors.primary : 'transparent',
    };

    if (backgroundImage) {
      switch (backgroundImage) {
        case 'nature':
          return { ...baseStyle, backgroundColor: isDarkMode ? '#D9CFF5' : '#E7E4FB' };
        case 'ocean':
          return { ...baseStyle, backgroundColor: isDarkMode ? '#D9CFF5' : '#F6F0FC' };
        case 'sunset':
          return { ...baseStyle, backgroundColor: isDarkMode ? '#E7E4FB' : '#FDEBD7' };
        case 'space':
          return { ...baseStyle, backgroundColor: '#D9CFF5' };
        default:
          return baseStyle;
      }
    }

    return baseStyle;
  };

  if (loadFailed && userId && !authLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Text style={{ textAlign: 'center', marginBottom: 16 }}>
          Unable to load your journal safely. Please try again.
        </Text>
        <TouchableOpacity
          onPress={() => setLoadRetryNonce((nonce) => nonce + 1)}
          accessibilityRole="button"
          accessibilityLabel="Retry loading journal"
          style={{ backgroundColor: '#E7E4FB', paddingVertical: 12, paddingHorizontal: 28, borderRadius: 24, borderWidth: 1, borderColor: '#D9CFF5', minHeight: 44, justifyContent: 'center' }}
        >
          <Text style={{ color: '#5B4BC4', fontWeight: '600', fontSize: 16 }}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (authLoading || !userId || loadedUserId !== userId) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Text>{authLoading || userId ? 'Loading journal...' : 'Sign in to view your journal.'}</Text>
      </View>
    );
  }

  return (
    <View ref={viewRef} style={{ flex: 1, backgroundColor: 'transparent' }}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {/* Dynamic background */}
      <View style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        ...getBackgroundStyle(),
      }} />

      {view === 'list' ? (<>
      <View style={{ paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 22, paddingBottom: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
            <BackButton onPress={() => router.replace('/student/student-home')} accessibilityLabel="Go back" />
            <Text style={{ color: '#171233', fontSize: 28, fontWeight: '800' }} numberOfLines={1}>My Journal</Text>
          </View>
          <TouchableOpacity onPress={() => setSearchOpen((v) => !v)}
            style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#F7F0FE', alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Search journal entries"
            accessibilityState={{ expanded: searchOpen }}>
            <Ionicons name="search" size={21} color="#171233" />
          </TouchableOpacity>
        </View>
        {searchOpen && (
          <TextInput value={searchQuery}
            onChangeText={(text) => { setSearchQuery(stripSearchControlChars(text)); setVisibleCount(30); }}
            placeholder="Search past entries…" placeholderTextColor="#6E6A85"
            accessibilityLabel="Search journal entries" maxLength={INPUT_LIMITS.search} autoFocus
            style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 24, paddingHorizontal: 18, minHeight: 52, color: '#171233', backgroundColor: '#F7F0FE', marginTop: 14 }} />
        )}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
          {([['all', 'All Entries'], ['reflections', 'Reflections'], ['gratitude', 'Gratitude']] as const).map(([key, label]) => (
            <TouchableOpacity key={key} onPress={() => { setFilter(key); setVisibleCount(30); }}
              style={{ minHeight: 46, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 23,
                backgroundColor: filter === key ? '#2E6BD8' : '#FFFFFF', borderWidth: 1, borderColor: filter === key ? '#2E6BD8' : '#E7E4FB' }}
              accessibilityRole="button" accessibilityLabel={label}
              accessibilityState={{ selected: filter === key }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: filter === key ? '#FFFFFF' : '#4B4560' }}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 110 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 12, letterSpacing: 1.2, fontWeight: '700', color: '#4B4560', marginTop: 16, marginBottom: 12 }}>RECENT</Text>
        {filteredJournal.slice(0, visibleCount).map((entry, i) => {
          const d = new Date(`${entry.date}T00:00:00`);
          const title = entry.text.trim().split('\n')[0]?.slice(0, 42) || 'Journal entry';
          return (
            <TouchableOpacity key={entry.date} onPress={() => openEntry(entry)}
              accessibilityRole="button" accessibilityLabel={`Open journal entry ${entry.date}`}
              accessibilityState={{ selected: selectedDate === entry.date }}
              style={{ backgroundColor: '#F7F0FE', borderRadius: 24, padding: 18, marginBottom: 16,
                borderLeftWidth: 5, borderLeftColor: ['#7FB069', '#E8A33D', '#2E6BD8', '#E9A5B4'][i % 4],
                shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 }}>
              <Text style={{ fontSize: 17, fontWeight: '800', color: '#171233' }} numberOfLines={1}>
                <Ionicons name={entry.date === getLocalDateKey() ? 'sunny-outline' : 'moon-outline'} size={15} color="#5B4BC4" /> {title}
              </Text>
              <Text style={{ fontSize: 13, color: '#4B4560', marginTop: 4 }}>
                {d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{entry.date === getLocalDateKey() ? ' • Today' : ''}
              </Text>
              <Text style={{ fontSize: 15, color: '#4B4560', lineHeight: 22, marginTop: 10 }} numberOfLines={3}>{entry.text}</Text>
              <Text style={{ fontSize: 11, letterSpacing: 1, fontWeight: '800', color: '#2E6BD8', marginTop: 12 }}>REFLECTION</Text>
            </TouchableOpacity>
          );
        })}
        {filteredGratitude.length > 0 && (
          <Text style={{ fontSize: 17, fontWeight: '800', color: '#171233', marginTop: 8, marginBottom: 12 }}>
            <Ionicons name="heart" size={17} color="#C99536" /> Saved Gratitude Entries
          </Text>
        )}
        {filteredGratitude.slice(0, visibleCount).map((entry) => (
            <TouchableOpacity key={entry.id || entry.date} onPress={() => openGratitudeModal(entry.date)}
              accessibilityRole="button" accessibilityLabel={`Open gratitude entry ${entry.date}`}
              style={{ backgroundColor: '#F7F0FE', borderRadius: 24, padding: 18, marginBottom: 16,
                borderLeftWidth: 5, borderLeftColor: '#E8A33D',
                shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 }}>
              <Text style={{ fontSize: 17, fontWeight: '800', color: '#171233' }}><Ionicons name="heart" size={17} color="#C99536" /> Gratitude</Text>
              <Text style={{ fontSize: 13, color: '#4B4560', marginTop: 4 }}>{entry.date}{entry.date === getLocalDateKey() ? ' • Today' : ''}</Text>
              {entry.items.map((item, i) => (
                <Text key={i} style={{ fontSize: 15, color: '#4B4560', lineHeight: 22, marginTop: 6 }}>• {item}</Text>
              ))}
              <Text style={{ fontSize: 11, letterSpacing: 1, fontWeight: '800', color: '#E8A33D', marginTop: 12 }}>GRATITUDE</Text>
            </TouchableOpacity>
          ))}
        {searchQuery.trim() && filteredJournal.length === 0 && filteredGratitude.length === 0 && (
          <Text style={{ fontSize: 15, color: '#4B4560', textAlign: 'center', marginTop: 30 }}>
            No entries match "{searchQuery.trim()}". Try a different search.
          </Text>
        )}
        {!searchQuery.trim() && journalEntries.length === 0 && gratitudeEntries.length === 0 && (
          <Text style={{ fontSize: 15, color: '#4B4560', textAlign: 'center', marginTop: 30 }}>
            No entries yet. Tap + to write today's entry.
          </Text>
        )}
        {hasMoreEntries && (
          <TouchableOpacity onPress={() => setVisibleCount((count) => count + 30)}
            style={{ minHeight: 52, borderRadius: 26, backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#E7E4FB', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}
            accessibilityRole="button" accessibilityLabel="Load more entries">
            <Text style={{ fontSize: 15, fontWeight: '700', color: '#171233' }}>Load more entries</Text>
          </TouchableOpacity>
        )}
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
          <TouchableOpacity onPress={() => router.push('/student/doodle')}
            style={{ flex: 1, minHeight: 52, borderRadius: 26, backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#E7E4FB', alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Doodle">
            <Text style={{ fontSize: 15, fontWeight: '700', color: '#171233' }}>Doodle</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => openGratitudeModal()}
            style={{ flex: 1, minHeight: 52, borderRadius: 26, backgroundColor: '#FDEBD7', alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Gratitude">
            <Text style={{ fontSize: 15, fontWeight: '700', color: '#171233' }}>Gratitude</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setBackgroundModal(true)}
            style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: '#EFE9FB', alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Customize journal background">
            <Ionicons name="color-palette-outline" size={22} color="#5B4BC4" />
          </TouchableOpacity>
          <TouchableOpacity activeOpacity={0.85} onPress={exportJournal}
            style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: '#EFE9FB', alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Export journal">
            <Ionicons name="share-outline" size={22} color="#5B4BC4" />
          </TouchableOpacity>
        </View>
      </ScrollView>
      <TouchableOpacity onPress={openToday}
        style={{ position: 'absolute', right: 24, bottom: 28, width: 64, height: 64, borderRadius: 32, backgroundColor: '#2E6BD8', alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#8B7AC8', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } }}
        accessibilityRole="button" accessibilityLabel="Write today's entry">
        <Ionicons name="add" size={32} color="#FFFFFF" />
      </TouchableOpacity>
      </>) : (<>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#EFE9FB', backgroundColor: '#F7F0FE' }}>
        <TouchableOpacity onPress={() => setView('list')} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
          accessibilityRole="button" accessibilityLabel="Close journal entry">
          <Ionicons name="close" size={24} color="#171233" />
        </TouchableOpacity>
        <Text style={{ fontSize: 17, fontWeight: '800', color: '#171233' }}>Journal Entry</Text>
        <TouchableOpacity onPress={() => setView('list')} style={{ minWidth: 64, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
          accessibilityRole="button" accessibilityLabel="Save journal entry">
          <Text style={{ fontSize: 16, fontWeight: '700', color: '#171233' }}>Save</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView style={{ flex: 1, paddingBottom: keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 22, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <TouchableOpacity
            onPress={() => { const d = new Date(`${selectedDate}T00:00:00`); d.setMonth(d.getMonth() - 1); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(Math.min(d.getDate(), 28)).padStart(2, '0')}`; setSelectedDate(k); setJournalText(journalEntries.find((e) => e.date === k)?.text ?? ''); }}
            style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Previous month">
            <Ionicons name="chevron-back" size={20} color="#171233" />
          </TouchableOpacity>
          <Text style={{ fontSize: 17, fontWeight: '800', color: '#171233' }}>
            {new Date(`${selectedDate}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
          </Text>
          <TouchableOpacity
            disabled={selectedDate.slice(0, 7) >= getLocalDateKey().slice(0, 7)}
            onPress={() => { const d = new Date(`${selectedDate}T00:00:00`); d.setMonth(d.getMonth() + 1); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(Math.min(d.getDate(), 28)).padStart(2, '0')}`; if (k > getLocalDateKey()) return; setSelectedDate(k); setJournalText(journalEntries.find((e) => e.date === k)?.text ?? ''); }}
            style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: selectedDate.slice(0, 7) >= getLocalDateKey().slice(0, 7) ? 0.3 : 1 }}
            accessibilityRole="button" accessibilityLabel="Next month"
            accessibilityState={{ disabled: selectedDate.slice(0, 7) >= getLocalDateKey().slice(0, 7) }}>
            <Ionicons name="chevron-forward" size={20} color="#171233" />
          </TouchableOpacity>
        </View>
        <View style={{ flexDirection: 'row', marginBottom: 8 }}>
          {['S','M','T','W','T','F','S'].map((d, i) => (
            <Text key={i} style={{ width: '14.28%', textAlign: 'center', fontSize: 13, color: '#4B4560', fontWeight: '600' }}>{d}</Text>
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 18 }}>
          {(() => {
            const base = new Date(`${selectedDate}T00:00:00`);
            const first = new Date(base.getFullYear(), base.getMonth(), 1).getDay();
            const days = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
            return [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)].map((day, i) => {
              const key = day ? `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}` : '';
              const selected = key === selectedDate;
              return (
                <View key={i} style={{ width: '14.28%', alignItems: 'center', marginBottom: 6 }}>
                  {day ? (
                    <TouchableOpacity
                      disabled={key > getLocalDateKey()}
                      onPress={() => { setSelectedDate(key); setJournalText(journalEntries.find((e) => e.date === key)?.text ?? ''); }}
                      style={{ width: 44, height: 44, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? '#171233' : 'transparent', opacity: key > getLocalDateKey() ? 0.3 : 1 }}
                      accessibilityRole="button" accessibilityLabel={`Journal date ${key}`}
                      accessibilityState={{ selected, disabled: key > getLocalDateKey() }}>
                      <Text style={{ fontSize: 15, fontWeight: selected ? '800' : '500', color: selected ? '#FFFFFF' : '#4B4560' }}>{day}</Text>
                    </TouchableOpacity>
                  ) : <View style={{ width: 44, height: 44 }} />}
                </View>
              );
            });
          })()}
        </View>

        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginBottom: 20 }}>
          <TouchableOpacity onPress={() => openGratitudeModal()}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#DCE8D8', borderRadius: 26, paddingHorizontal: 16, minHeight: 46, justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Feeling grateful, open gratitude">
            <Ionicons name="happy-outline" size={17} color="#5E9C76" />
            <Text style={{ fontSize: 14, fontWeight: '700', color: '#4B4560' }}>Feeling Grateful</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => openGratitudeModal()}
            style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#EFE9FB', alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Add gratitude">
            <Ionicons name="add" size={20} color="#4B4560" />
          </TouchableOpacity>
        </View>

        <Text style={{ fontSize: 19, fontWeight: '800', color: '#171233', marginBottom: 12 }}>
          {selectedDate === getLocalDateKey()
            ? "Today's Reflection"
            : `Reflection — ${new Date(`${selectedDate}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`}
        </Text>
        <TextInput
          style={{ backgroundColor: '#F7F0FE', borderRadius: 26, padding: 20, fontSize: 16, lineHeight: 25, color: '#171233', textAlignVertical: 'top', minHeight: 260, borderWidth: 1, borderColor: '#EFE9FB' }}
          multiline placeholder={selectedDate === getLocalDateKey() ? "What's on your mind today?..." : "What's on your mind?..."}
          placeholderTextColor="#6E6A85" value={journalText} onChangeText={saveJournalText}
          maxLength={INPUT_LIMITS.journalEntry} accessibilityLabel="Journal entry text" />
        {selectedDate !== getLocalDateKey() && (
          <TouchableOpacity onPress={openToday} style={{ minHeight: 48, justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Write today's entry">
            <Text style={{ color: '#5B4BC4', fontWeight: '700' }}><Ionicons name="create-outline" size={15} color="#5B4BC4" /> Write today's entry ({getLocalDateKey()})</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 14, backgroundColor: '#F7F0FE', borderTopWidth: 1, borderTopColor: '#EFE9FB' }}>
        <TouchableOpacity onPress={() => router.push('/student/doodle')}
          style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
          accessibilityRole="button" accessibilityLabel="Doodle">
          <Ionicons name="image-outline" size={23} color="#4B4560" />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setBackgroundModal(true)}
          style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
          accessibilityRole="button" accessibilityLabel="Customize journal background">
          <Ionicons name="color-palette-outline" size={23} color="#4B4560" />
        </TouchableOpacity>
        <TouchableOpacity onPress={exportJournal}
          style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
          accessibilityRole="button" accessibilityLabel="Export journal">
          <Ionicons name="lock-closed-outline" size={22} color="#4B4560" />
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        <TouchableOpacity onPress={() => setView('list')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#171233', borderRadius: 28, paddingHorizontal: 26, minHeight: 56, justifyContent: 'center' }}
          accessibilityRole="button" accessibilityLabel="Save Entry">
          <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '700' }}>Save Entry</Text>
          <Ionicons name="checkmark" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
      </KeyboardAvoidingView>
      </>)}

      {/* Background Customization Modal */}
      <Modal visible={backgroundModal} transparent animationType="slide" onRequestClose={() => setBackgroundModal(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(23,18,51,0.35)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
          <View style={{
            backgroundColor: colors.primary,
            borderRadius: 28,
            padding: 24,
            width: '100%',
            maxWidth: 400,
            maxHeight: '88%',
            borderWidth: 2,
            borderColor: colors.border,
          }}>
            <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={{ color: colors.text, fontSize: 24, fontWeight: '700', marginBottom: 20, textAlign: 'center' }}>
              Customize Background
            </Text>

            {/* Pastel depth toggle (bright only) */}
            <View style={{ marginBottom: 20 }}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', marginBottom: 10 }}>
                Theme Mode
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  onPress={() => { void setDarkMode(false); }}
                  accessibilityRole="button"
                  accessibilityLabel="Soft lavender theme"
                  accessibilityState={{ selected: !isDarkMode }}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    minHeight: 52,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: !isDarkMode ? '#FDEBD7' : colors.secondary,
                    paddingVertical: 12,
                    paddingHorizontal: 8,
                    borderRadius: 20,
                    borderWidth: 2,
                    borderColor: !isDarkMode ? '#FDEBD7' : colors.border,
                  }}
                >
                  <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center', flexShrink: 1 }} numberOfLines={2}><Ionicons name="sunny-outline" size={15} color="#C99536" /> Soft Lavender</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => { void setDarkMode(true); }}
                  accessibilityRole="button"
                  accessibilityLabel="Deep lavender theme"
                  accessibilityState={{ selected: isDarkMode }}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    minHeight: 52,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: isDarkMode ? '#D9CFF5' : colors.secondary,
                    paddingVertical: 12,
                    paddingHorizontal: 8,
                    borderRadius: 20,
                    borderWidth: 2,
                    borderColor: isDarkMode ? '#5B4BC4' : colors.border,
                  }}
                >
                  <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center', flexShrink: 1 }} numberOfLines={2}><Ionicons name="heart" size={15} color="#5B4BC4" /> Deep Lavender</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Background Options */}
            <View style={{ marginBottom: 20 }}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', marginBottom: 10 }}>
                Background Theme
              </Text>
              <TouchableOpacity
                onPress={selectBackgroundImage}
                style={{
                  backgroundColor: colors.secondary,
                  paddingVertical: 15,
                  paddingHorizontal: 20,
                  borderRadius: 20,
                  borderWidth: 2,
                  borderColor: colors.border,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center', flexShrink: 1 }} numberOfLines={2}>
                  <Ionicons name="folder-outline" size={15} color="#171233" /> Choose Background ({backgroundImage || 'Default'})
                </Text>
              </TouchableOpacity>
            </View>

            {/* Close Button */}
            <TouchableOpacity
              onPress={() => setBackgroundModal(false)}
              style={{
                backgroundColor: '#E7E4FB',
                paddingVertical: 15,
                paddingHorizontal: 30,
                borderRadius: 20,
                alignItems: 'center',
                borderWidth: 2,
                borderColor: '#D9CFF5',
              }}
            >
              <Text style={{ color: '#5B4BC4', fontWeight: '600', fontSize: 16 }}>Done</Text>
            </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Gratitude Modal */}
      <Modal visible={gratitudeModal} transparent animationType="fade" onRequestClose={() => setGratitudeModal(false)}>
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: 'rgba(139, 122, 200, 0.3)', paddingBottom: keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 20 }} keyboardShouldPersistTaps="handled">
          <View style={{
            backgroundColor: colors.primary,
            borderRadius: 28,
            padding: 32,
            width: '95%',
            maxWidth: 450,
            alignItems: 'center',
            marginHorizontal: 10,
            borderWidth: 1,
            borderColor: colors.border,
            elevation: 4,
          }}>
            <Text style={{ color: colors.text, fontSize: 26, fontWeight: '700', marginBottom: 15, textAlign: 'center' }}>
              3 Things You're Grateful For
            </Text>
            <Text style={{ color: colors.text, fontSize: 17, marginBottom: 25, textAlign: 'center', lineHeight: 24, opacity: 0.8 }}>
              {gratitudeDate === getLocalDateKey()
                ? "Write up to 3 things you're grateful for today. Even one is enough."
                : `Editing your entry for ${new Date(`${gratitudeDate}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}. Even one item is enough.`}
            </Text>

            {/* Gratitude inputs */}
            {gratitudeInputs.map((val, idx) => (
              <TextInput
                key={idx}
                value={val}
                onChangeText={t => { setGratitudeSaved(false); setGratitudeInputs(inputs => inputs.map((v, i) => i === idx ? stripControlChars(t) : v)); }}
                placeholder={`I'm grateful for #${idx + 1}...`}
                placeholderTextColor={isDarkMode ? '#6E6A85' : '#6E6A85'}
                multiline
                numberOfLines={3}
                style={{
                  width: '100%',
                  borderColor: colors.border,
                  borderWidth: 2,
                  borderRadius: 24,
                  padding: 18,
                  marginBottom: 16,
                  color: colors.text,
                  fontSize: 16,
                  backgroundColor: colors.input,
                  minHeight: 85,
                  textAlignVertical: 'top',
                }}
                maxLength={INPUT_LIMITS.gratitudeItem}
              />
            ))}

            <TouchableOpacity activeOpacity={0.85}
              onPress={saveGratitudeEntry}
              style={{
                backgroundColor: '#E7E4FB',
                borderRadius: 24,
                paddingVertical: 16,
                paddingHorizontal: 42,
                marginTop: 18,
                elevation: 4,
                borderWidth: 2,
                borderColor: '#D9CFF5',
                opacity: gratitudeInputs.every(i => !i.trim()) && !gratitudeSaved ? 0.5 : 1,
              }}
              disabled={gratitudeInputs.every(i => !i.trim()) || gratitudeSaved}
              accessibilityState={{ disabled: gratitudeInputs.every(i => !i.trim()) || gratitudeSaved }}
            >
              <Text style={{ color: '#5B4BC4', fontWeight: '600', fontSize: 18 }}>
                <Ionicons name={gratitudeSaved ? 'checkmark-circle-outline' : 'save-outline'} size={16} color="#FFFFFF" /> {gratitudeSaved ? 'Saved!' : 'Save Entry'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setGratitudeModal(false)}
              style={{ marginTop: 10, minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 }}
              accessibilityRole="button"
              accessibilityLabel="Close gratitude entry"
            >
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '500', opacity: 0.7 }}>Close</Text>
            </TouchableOpacity>

            {/* Previous entries */}
            {gratitudeEntries.length > 0 && (
              <ScrollView style={{
                marginTop: 28,
                maxHeight: 220,
                width: '100%',
                backgroundColor: colors.secondary,
                borderRadius: 24,
                padding: 18,
                borderWidth: 1,
                borderColor: colors.border,
              }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 18, marginBottom: 12, textAlign: 'center' }}>
                  Saved Entries
                </Text>
                {[...gratitudeEntries].sort((a, b) => b.date.localeCompare(a.date)).map((entry, idx) => (
                  <View key={idx} style={{
                    marginBottom: 14,
                    backgroundColor: isDarkMode ? '#EFE9FB' : '#FFFFFF',
                    borderRadius: 20,
                    padding: 15,
                    borderLeftWidth: 5,
                    borderLeftColor: '#5B4BC4',
                    elevation: 2,
                  }}>
                    <Text style={{ color: colors.text, fontWeight: '600', fontSize: 15, marginBottom: 6 }}>
                      <Ionicons name="calendar-outline" size={14} color="#4B4560" /> {entry.date}
                    </Text>
                    {entry.items.map((item, i) => (
                      <Text key={i} style={{ color: colors.text, fontSize: 14, marginBottom: 3, lineHeight: 20, opacity: 0.9 }}>
                        • {item}
                      </Text>
                    ))}
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
