import { topSafePadding } from '@/lib/topSafePadding';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type * as React from 'react';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Share, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AutoRetry } from '@/components/AutoRetry';
import { useAuth } from '@/providers/AuthProvider';
import { journalEntriesKey, journalStorageKey, journalStorageKeys, toolkitGratitudeKey, unifiedGratitudeKey, LEGACY_JOURNAL_KEYS } from '@/lib/journalStorage';
import {
  mergeGratitudeEntries, migrateLegacyJournalText,
  parseGratitudeEntries, parseJournalEntries, searchJournalEntries, upsertJournalEntry,
  type JournalEntry,
} from '@/lib/journalEntries';
import {
  fetchRemoteJournal, mergeJournalEntries, pushJournalEntries,
  syncGratitudeDay, syncJournalDay,
} from '@/lib/journalSync';
import { useScreenCaptureProtection } from '@/lib/useScreenCaptureProtection';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { validateText } from '@/lib/validation';
import { getLocalDateKey } from '@/lib/moodSafety';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { withNetworkTimeout } from '@/lib/networkTimeout';
import { recordAudit } from '@/lib/integrity';
import { Ionicons } from '@expo/vector-icons';
import {
  ExpoSpeechRecognitionModule, useSpeechRecognitionEvent,
} from 'expo-speech-recognition';

// Pasted control characters never belong in stored text (newlines/tabs ok
// in long text; single-line search drops every control character).
const stripControlChars = (text: string) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
const stripSearchControlChars = (text: string) => text.replace(/[\u0000-\u001F\u007F]/g, '');

// Readable date for anything the user sees (never a raw 2026-12-21).
const formatDateKey = (key: string) => {
  const d = new Date(`${key}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? key
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
};

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.

type GratitudeEntry = { id: string; date: string; items: string[]; timestamp: string };


const knownRemoteKey = (userId: string) => `journalKnownRemote:${userId}`;
type KnownRemote = { journal: Record<string,string>; gratitude: Record<string,string> };
async function loadKnownRemote(userId: string): Promise<KnownRemote> {
  try { const raw = await AsyncStorage.getItem(knownRemoteKey(userId));
    const parsed = raw ? JSON.parse(raw) : null;
    return { journal: parsed?.journal ?? {}, gratitude: parsed?.gratitude ?? {} };
  } catch { return { journal: {}, gratitude: {} }; }
}
async function saveKnownRemote(userId: string, remote: { journal: {date:string;updatedAt:string}[]; gratitude: {date:string;timestamp:string}[] }) {
  const known: KnownRemote = { journal: {}, gratitude: {} };
  remote.journal.forEach((e) => { known.journal[e.date] = e.updatedAt; });
  remote.gratitude.forEach((e) => { known.gratitude[e.date] = e.timestamp; });
  await AsyncStorage.setItem(knownRemoteKey(userId), JSON.stringify(known)).catch(() => {});
}

export default function Journal() {
  const keyboardInset = useKeyboardComposerInset();
  useScreenCaptureProtection('journal');
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const userId = session?.user.id ?? null;
  const activeUserRef = useRef(userId);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadRetryNonce, setLoadRetryNonce] = useState(0);
  const journalWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const journalSyncTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // Latest unsynced text per date, so leaving the screen can flush
  // exactly what the debounce timers were still holding.
  const pendingJournalSync = useRef<Map<string, string>>(new Map());
  const journalEntriesRef = useRef<JournalEntry[]>([]);
  const gratitudeEntriesRef = useRef<GratitudeEntry[]>([]);
  const journalLoggedRef = useRef(false);
  const gratitudeSaveInFlight = useRef(false);
  const [journalText, setJournalText] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'hi-IN' | 'en-IN'>('hi-IN');
  const journalTextRef = useRef('');
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [selectedDate, setSelectedDate] = useState(getLocalDateKey());
  const selectedDateRef = useRef(selectedDate);
  const [searchQuery, setSearchQuery] = useState('');
  const [gratitudeModal, setGratitudeModal] = useState(false);
  const [gratitudeInputs, setGratitudeInputs] = useState(['', '', '']);
  const [gratitudeEntries, setGratitudeEntries] = useState<GratitudeEntry[]>([]);
  const [gratitudeSaved, setGratitudeSaved] = useState(false);
  const [gratitudeDate, setGratitudeDate] = useState(getLocalDateKey());
  const [visibleCount, setVisibleCount] = useState(30);
  // Recent notes select mode, message select jaisa hi.
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const viewRef = useRef<React.ElementRef<typeof View>>(null);

  // Background customization state
  const [backgroundModal, setBackgroundModal] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [backgroundImage, setBackgroundImage] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  // Async callbacks (load/save/speech) latest values refs se padhte
  // hain; commit ke turant baad sync, render ke beech kabhi nahi.
  useLayoutEffect(() => {
    activeUserRef.current = userId;
    journalTextRef.current = journalText;
    selectedDateRef.current = selectedDate;
  }, [userId, journalText, selectedDate]);

  // Keep old account content out of memory while a new account's data
  // loads: account/retry badalte hi render me hi saaf.
  // Legacy unscoped notes have no trustworthy owner. Never auto-import them.
  const journalLoadKey = `${userId ?? ''}:${loadRetryNonce}`;
  const [prevJournalLoadKey, setPrevJournalLoadKey] = useState(journalLoadKey);
  if (prevJournalLoadKey !== journalLoadKey) {
    setPrevJournalLoadKey(journalLoadKey);
    setLoadedUserId(null);
    setLoadFailed(false);
    setJournalText('');
    setJournalEntries([]);
    setSelectedDate(getLocalDateKey());
    setSearchQuery('');
    setIsSelectMode(false);
    setSelectedDates([]);
    setGratitudeEntries([]);
    setGratitudeInputs(['', '', '']);
    setGratitudeModal(false);
    setGratitudeSaved(false);
    setIsDarkMode(false);
    setBackgroundImage(null);
  }

  useEffect(() => {
    let active = true;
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
        // Local copy shows first: the screen must not sit on
        // "Loading journal..." behind a slow server fetch.
        journalEntriesRef.current = localEntries;
        gratitudeEntriesRef.current = localGratitude;
        setJournalEntries(localEntries);
        const localToday = localEntries.find((e) => e.date === getLocalDateKey());
        if (localToday) setJournalText(localToday.text);
        setGratitudeEntries(localGratitude);
        setLoadedUserId(userId);
        let remote: Awaited<ReturnType<typeof fetchRemoteJournal>> | null = null;
        try {
          remote = await withNetworkTimeout(fetchRemoteJournal(userId), 10_000, 'Loading journal');
        } catch {
          remote = null;
        }
        if (!active || activeUserRef.current !== userId) return;
        // Merge against the latest on-screen copy, not the load-time
        // snapshot, so typing during the fetch is never overwritten.
        const known = remote ? await loadKnownRemote(userId) : { journal: {}, gratitude: {} };
        const entries = remote
          ? mergeJournalEntries(journalEntriesRef.current, remote.journal, known.journal) : journalEntriesRef.current;
        const mergedGratitude = remote
          ? mergeGratitudeEntries(gratitudeEntriesRef.current, remote.gratitude, known.gratitude) : gratitudeEntriesRef.current;
        if (remote) void saveKnownRemote(userId, remote);
        journalEntriesRef.current = entries;
        gratitudeEntriesRef.current = mergedGratitude;
        setJournalEntries(entries);
        const todayEntry = entries.find((e) => e.date === getLocalDateKey());
        if (todayEntry && !pendingJournalSync.current.size &&
            selectedDateRef.current === getLocalDateKey()) setJournalText(todayEntry.text);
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

  // Panel badalkar ya dusre phone se wapas aane par server ki taaza
  // copy merge ho jati hai: Student/Peer/Expert (aur role-switch
  // Admin) sab ek hi account ka ek hi journal dekhte hain.
  const journalFocusSeen = useRef(false);
  useFocusEffect(useCallback(() => {
    if (!journalFocusSeen.current) {
      journalFocusSeen.current = true;
      return;
    }
    if (!userId) return;
    let active = true;
    void (async () => {
      try {
        const remote = await withNetworkTimeout(fetchRemoteJournal(userId), 10_000, 'Loading journal');
        if (!active || activeUserRef.current !== userId) return;
        const known = await loadKnownRemote(userId);
        const entries = mergeJournalEntries(journalEntriesRef.current, remote.journal, known.journal);
        const mergedGratitude = mergeGratitudeEntries(gratitudeEntriesRef.current, remote.gratitude, known.gratitude);
        void saveKnownRemote(userId, remote);
        journalEntriesRef.current = entries;
        gratitudeEntriesRef.current = mergedGratitude;
        setJournalEntries(entries);
        setGratitudeEntries(mergedGratitude);
        const selected = entries.find((e) => e.date === selectedDateRef.current);
        if (selected && !pendingJournalSync.current.size) setJournalText(selected.text);
        await AsyncStorage.multiSet([
          [journalEntriesKey(userId), JSON.stringify(entries)],
          [unifiedGratitudeKey(userId), JSON.stringify(mergedGratitude)],
        ]);
      } catch {
        // Offline: phone wali copy hi dikhti rahegi, kuch mitega nahi.
      }
    })();
    return () => { active = false; };
  }, [userId]));

  useEffect(() => () => {
    journalSyncTimers.current.forEach((timer) => clearTimeout(timer));
    journalSyncTimers.current.clear();
  }, []);

  // Serialize rapid typing writes to prevent late writes replacing newer text.
  // Awaaz se journal: bolo, likha jaye. Likha hua text me judta hai,
  // baad me haath se badal bhi sakte ho. Permission sirf mic dabane par.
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
    journalEntriesRef.current = next;
    pendingJournalSync.current.set(selectedDate, text);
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
          if (pendingJournalSync.current.get(syncDate) === text) {
            pendingJournalSync.current.delete(syncDate);
          }
          if (activeUserRef.current === syncUser) {
            void syncJournalDay(syncUser, syncDate, text);
          }
        }, 800));
      })
      .catch(() => Alert.alert('Save failed', 'Your journal change could not be saved on this device.'));
  };

  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('result', (event: any) => {
    const transcript = String(event.results?.[0]?.transcript ?? '').trim();
    if (!event.isFinal || !transcript) return;
    const current = journalTextRef.current.trimEnd();
    saveJournalText(current ? `${current} ${transcript}` : transcript);
  });
  useSpeechRecognitionEvent('error', (event: any) => {
    setListening(false);
    if (event.error === 'not-allowed') {
      Alert.alert('Microphone permission', 'Allow microphone permission to write your journal by voice.');
    } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
      Alert.alert('Voice writing', 'Could not hear that clearly. Please try again.');
    }
  });
  const toggleVoice = async () => {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Microphone permission', 'Allow microphone permission to write your journal by voice.');
      return;
    }
    ExpoSpeechRecognitionModule.start({
      lang: voiceLang,
      interimResults: true,
      continuous: true,
    });
  };

  // Leaving must not drop the last typed lines: cancel the debounce
  // timers, let queued device writes finish, then push every pending
  // day now. Bounded by a timeout so Back/Save never hang on a slow
  // network (the device copy is already saved either way).
  const flushJournalSync = async () => {
    if (!userId) return;
    const syncUser = userId;
    try {
      await withNetworkTimeout(journalWriteQueue.current, 5_000, 'Saving journal');
    } catch { /* device queue is best-effort here */ }
    journalSyncTimers.current.forEach((timer) => clearTimeout(timer));
    journalSyncTimers.current.clear();
    const pending = [...pendingJournalSync.current.entries()];
    pendingJournalSync.current.clear();
    if (!pending.length || activeUserRef.current !== syncUser) return;
    try {
      await withNetworkTimeout(
        Promise.all(pending.map(([date, text]) => syncJournalDay(syncUser, date, text))),
        5_000,
        'Saving journal',
      );
    } catch { /* timed out: device copy stays, next open re-syncs */ }
  };

  const leaveJournal = () => {
    void (async () => {
      await flushJournalSync();
      router.replace('/student/student-home');
    })();
  };

  const openEntry = (entry: JournalEntry) => {
    setSelectedDate(entry.date);
    setJournalText(entry.text);
  };
  const startSelecting = (date: string) => {
    setIsSelectMode(true);
    setSelectedDates([date]);
  };
  const stopSelecting = () => {
    setIsSelectMode(false);
    setSelectedDates([]);
  };
  const toggleSelectDate = (date: string) => {
    setSelectedDates((prev) => prev.includes(date)
      ? prev.filter((d) => d !== date) : [...prev, date]);
  };
  // Delete selected/all: local copy + server row dono, encrypted
  // sync wala hi raasta (syncJournalDay khaali text par row delete).
  const deleteSelectedEntries = () => {
    if (!userId || !selectedDates.length) return;
    const dates = [...selectedDates];
    const all = dates.length === journalEntries.length;
    Alert.alert(
      all ? 'Delete all notes?' : `Delete ${dates.length} note${dates.length === 1 ? '' : 's'}?`,
      'Deleted notes cannot be recovered.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: all ? 'Delete All' : 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const deleteUser = userId;
              const next = journalEntriesRef.current.filter((e) => !dates.includes(e.date));
              journalEntriesRef.current = next;
              setJournalEntries(next);
              dates.forEach((date) => {
                pendingJournalSync.current.delete(date);
                const timer = journalSyncTimers.current.get(date);
                if (timer) clearTimeout(timer);
                journalSyncTimers.current.delete(date);
              });
              if (dates.includes(selectedDateRef.current)) setJournalText('');
              stopSelecting();
              try {
                await AsyncStorage.setItem(journalEntriesKey(deleteUser), JSON.stringify(next));
                if (dates.includes(getLocalDateKey())) {
                  await AsyncStorage.setItem(journalStorageKey(deleteUser, 'journal_text'), '');
                }
              } catch {
                Alert.alert('Delete failed', 'Your notes could not be deleted on this device. Please try again.');
                return;
              }
              await Promise.all(dates.map((date) => syncJournalDay(deleteUser, date, '')));
            })();
          },
        },
      ],
    );
  };
  // Month arrows keep the same day (21 Dec -> 21 Nov), clamped to
  // the target month's last day and never past today.
  const moveMonth = (delta: number) => {
    const base = new Date(`${selectedDate}T00:00:00`);
    const target = new Date(base.getFullYear(), base.getMonth() + delta, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(base.getDate(), lastDay));
    let key = getLocalDateKey(target);
    if (key > getLocalDateKey()) key = getLocalDateKey();
    setSelectedDate(key);
    setJournalText(journalEntries.find((e) => e.date === key)?.text ?? '');
  };

  const openToday = () => {
    const today = getLocalDateKey();
    setSelectedDate(today);
    setJournalText(journalEntries.find((e) => e.date === today)?.text ?? '');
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
        today === getLocalDateKey() ? "Replace today's entry?" : `Replace entry for ${formatDateKey(today)}?`,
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
      gratitudeEntriesRef.current = updated;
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

  // Clear all sirf aaj ki typing/entry ke liye, confirm ke baad.
  const clearTodayEntry = () => {
    if (!journalText.trim()) return;
    Alert.alert(
      "Clear today's entry?",
      "Today's journal text will be deleted. Other days will stay.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear all',
          style: 'destructive',
          onPress: () => {
            const today = getLocalDateKey();
            if (selectedDateRef.current === today) {
              saveJournalText('');
            } else if (userId) {
              const next = journalEntriesRef.current.filter((e) => e.date !== today);
              journalEntriesRef.current = next;
              setJournalEntries(next);
              pendingJournalSync.current.delete(today);
              void AsyncStorage.setItem(journalEntriesKey(userId), JSON.stringify(next));
              void AsyncStorage.setItem(journalStorageKey(userId, 'journal_text'), '');
              void syncJournalDay(userId, today, '');
            }
          },
        },
      ],
    );
  };

  // Share button: khuli hui entry phone ke share se bhejo.
  const shareJournalEntry = async () => {
    const text = journalText.trim();
    if (!text) {
      Alert.alert('Nothing to share', 'Write an entry first, then share it.');
      return;
    }
    try {
      await Share.share({
        title: 'My Journal',
        message: `${formatDateKey(selectedDate)}\n\n${text}`,
      });
    } catch {
      Alert.alert('Could not share', 'Your entry could not be shared. Please try again.');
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

  // Typing par har keystroke poori list dobara sort/filter na kare.
  const filteredJournal = useMemo(
    () => searchJournalEntries(journalEntries, searchQuery),
    [journalEntries, searchQuery],
  );
  const filteredGratitude = useMemo(() => [...gratitudeEntries]
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((e) => !searchQuery.trim() || e.items.join(' ').toLowerCase().includes(searchQuery.trim().toLowerCase())),
  [gratitudeEntries, searchQuery]);
  const sortedGratitude = useMemo(
    () => [...gratitudeEntries].sort((a, b) => b.date.localeCompare(a.date)),
    [gratitudeEntries],
  );
  // Days with a journal entry get a green circle, so the
  // writing streak is visible at a glance.
  const entryDates = useMemo(
    () => new Set(journalEntries.filter((e) => e.text?.trim()).map((e) => e.date)),
    [journalEntries],
  );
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
        <AutoRetry onRetry={() => setLoadRetryNonce((nonce) => nonce + 1)} />
      </View>
    );
  }

  if (authLoading || !userId || loadedUserId !== userId) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        {authLoading || userId
          ? null
          : <Text>Sign in to view your journal.</Text>}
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

      {/* My Journal seedha likhne wala page hai: upar tabs nahi,
          pehle likha hua calendar aur neeche ki entries mein dikhta hai. */}
      <ScreenHeader
        title="My Journal"
        icon="book-outline"
        left={<BackButton onPress={leaveJournal} accessibilityLabel="Go back" />}
        right={(
          <TouchableOpacity onPress={() => { if (searchOpen) { setSearchQuery(''); setVisibleCount(30); } setSearchOpen((v) => !v); }}
            style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#F7F0FE', alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Search journal entries"
            accessibilityState={{ expanded: searchOpen }}>
            <Ionicons name="search" size={21} color="#171233" />
          </TouchableOpacity>
        )}
      />
      <View style={{ paddingHorizontal: 22, paddingBottom: 8 }}>
        {searchOpen && (
          <TextInput value={searchQuery}
            onChangeText={(text) => { setSearchQuery(stripSearchControlChars(text)); setVisibleCount(30); }}
            placeholder="Search past entries…" placeholderTextColor="#4B4560"
            accessibilityLabel="Search journal entries" maxLength={INPUT_LIMITS.search} autoFocus
            style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 24, paddingHorizontal: 18, minHeight: 52, color: '#171233', backgroundColor: '#F7F0FE', marginTop: 14 }} />
        )}
      </View>

      <KeyboardAvoidingView style={{ flex: 1, paddingBottom: keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 22, paddingBottom: 180 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <TouchableOpacity
            onPress={() => moveMonth(-1)}
            style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Previous month">
            <Ionicons name="chevron-back" size={20} color="#171233" />
          </TouchableOpacity>
          <Text style={{ fontSize: 17, fontWeight: '800', color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            {new Date(`${selectedDate}T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
          </Text>
          <TouchableOpacity
            disabled={selectedDate.slice(0, 7) >= getLocalDateKey().slice(0, 7)}
            onPress={() => moveMonth(1)}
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
              const hasEntry = entryDates.has(key);
              return (
                <View key={i} style={{ width: '14.28%', alignItems: 'center', marginBottom: 6 }}>
                  {day ? (
                    <TouchableOpacity
                      disabled={key > getLocalDateKey()}
                      onPress={() => { setSelectedDate(key); setJournalText(journalEntries.find((e) => e.date === key)?.text ?? ''); }}
                      style={{ width: 44, height: 44, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? '#171233' : hasEntry ? '#DDF0E2' : 'transparent', borderWidth: hasEntry ? 2.5 : 0, borderColor: '#2E7D52', opacity: key > getLocalDateKey() ? 0.3 : 1 }}
                      accessibilityRole="button" accessibilityLabel={`Journal date ${key}${hasEntry ? ', has entry' : ''}`}
                      accessibilityState={{ selected, disabled: key > getLocalDateKey() }}>
                      <Text style={{ fontSize: 15, fontWeight: selected || hasEntry ? '800' : '500', color: selected ? '#FFFFFF' : hasEntry ? '#1E5B3A' : '#4B4560' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{day}</Text>
                    </TouchableOpacity>
                  ) : <View style={{ width: 44, height: 44 }} />}
                </View>
              );
            });
          })()}
        </View>

        <Text style={{ fontSize: 19, fontWeight: '800', color: '#171233', marginBottom: 12 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
          {selectedDate === getLocalDateKey()
            ? "Today's Reflection"
            : `Reflection — ${new Date(`${selectedDate}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`}
        </Text>
        <TextInput
          style={{ backgroundColor: '#F7F0FE', borderRadius: 26, padding: 20, fontSize: 16, lineHeight: 25, color: '#171233', textAlignVertical: 'top', minHeight: 260, borderWidth: 1, borderColor: '#EFE9FB' }}
          multiline placeholder={selectedDate === getLocalDateKey() ? "What's on your mind today?..." : "What's on your mind?..."}
          placeholderTextColor="#4B4560" value={journalText} onChangeText={saveJournalText}
          maxLength={INPUT_LIMITS.journalEntry} accessibilityLabel="Journal entry text" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 }}>
          <TouchableOpacity onPress={() => { void toggleVoice(); }}
            accessibilityRole="button"
            accessibilityLabel={listening ? 'Stop voice writing' : 'Write journal by voice'}
            accessibilityState={{ selected: listening }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 18, borderRadius: 24, backgroundColor: listening ? '#B3261E' : '#5B4BC4' }}>
            <Ionicons name={listening ? 'stop-circle-outline' : 'mic-outline'} size={20} color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              {listening ? 'Listening… tap to stop' : 'Speak to write'}
            </Text>
          </TouchableOpacity>
          {selectedDate === getLocalDateKey() && journalText.trim().length > 0 && (
            <TouchableOpacity onPress={clearTodayEntry}
              accessibilityRole="button" accessibilityLabel="Clear all of today's journal entry"
              style={{ minHeight: 48, paddingHorizontal: 16, borderRadius: 24, backgroundColor: '#FDECEA', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#B3261E', fontWeight: '700', fontSize: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Clear all</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => setVoiceLang(voiceLang === 'hi-IN' ? 'en-IN' : 'hi-IN')}
            accessibilityRole="button" accessibilityLabel="Voice language"
            style={{ minHeight: 48, paddingHorizontal: 16, borderRadius: 24, backgroundColor: '#EFE9FB', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#5B4BC4', fontWeight: '700', fontSize: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              {voiceLang === 'hi-IN' ? 'हिंदी' : 'English'}
            </Text>
          </TouchableOpacity>
        </View>
        {selectedDate !== getLocalDateKey() && (
          <TouchableOpacity onPress={openToday} style={{ minHeight: 48, justifyContent: 'center' }}
            accessibilityRole="button" accessibilityLabel="Write today&apos;s entry">
            <Text style={{ color: '#5B4BC4', fontWeight: '700' }}><Ionicons name="create-outline" size={15} color="#5B4BC4" /> Write today&apos;s entry ({formatDateKey(getLocalDateKey())})</Text>
          </TouchableOpacity>
        )}

        <Text style={{ fontSize: 12, letterSpacing: 1.2, fontWeight: '700', color: '#4B4560', marginTop: 24, marginBottom: 12 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>RECENT</Text>
        {isSelectMode && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingVertical: 12, marginBottom: 12, borderBottomWidth: 1, borderBottomColor: '#EFE9FB' }}>
            <TouchableOpacity
              onPress={() => setSelectedDates(
                selectedDates.length === filteredJournal.length ? [] : filteredJournal.map((e) => e.date))}
              style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#E7E4FB' }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: filteredJournal.length > 0 && selectedDates.length === filteredJournal.length }}
              accessibilityLabel={selectedDates.length === filteredJournal.length ? 'Deselect all notes' : 'Select all notes'}>
              <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#8B7AC8', alignItems: 'center', justifyContent: 'center', backgroundColor: filteredJournal.length > 0 && selectedDates.length === filteredJournal.length ? '#5B4BC4' : 'transparent' }}>
                {filteredJournal.length > 0 && selectedDates.length === filteredJournal.length && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
              </View>
              <Text style={{ fontSize: 12, fontWeight: '500', color: '#4B4560', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Select All</Text>
            </TouchableOpacity>
            {selectedDates.length > 0 && (
              <TouchableOpacity onPress={deleteSelectedEntries}
                style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 24, backgroundColor: '#6D5BD0' }}
                accessibilityRole="button"
                accessibilityLabel={selectedDates.length === journalEntries.length ? 'Delete all notes' : `Delete ${selectedDates.length} notes`}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: '#FFFFFF', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {selectedDates.length === journalEntries.length ? 'Delete All' : `Delete (${selectedDates.length})`}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={stopSelecting}
              style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 'auto' }}
              accessibilityRole="button" accessibilityLabel="Cancel selecting notes">
              <Ionicons name="close" size={20} color="#4B4560" />
            </TouchableOpacity>
          </View>
        )}
        {isSelectMode && filteredJournal.length > 0 && (
          <View style={{ backgroundColor: '#FDEBD7', borderRadius: 16, padding: 12, marginBottom: 12 }}>
            <Text style={{ color: '#C27B33', fontSize: 13 }}>
              <Ionicons name="bulb-outline" size={15} color="#C99536" /> Tap more notes to select them, then Delete
            </Text>
          </View>
        )}
        {filteredJournal.slice(0, visibleCount).map((entry, i) => {
          const d = new Date(`${entry.date}T00:00:00`);
          const title = entry.text.trim().split('\n')[0] || 'Journal entry';
          return (
            <TouchableOpacity key={entry.date}
              onPress={() => { if (isSelectMode) toggleSelectDate(entry.date); else openEntry(entry); }}
              onLongPress={() => startSelecting(entry.date)}
              accessibilityRole="button" accessibilityLabel={`Open journal entry ${entry.date}`}
              accessibilityState={{ selected: isSelectMode ? selectedDates.includes(entry.date) : selectedDate === entry.date }}
              style={{ backgroundColor: '#F7F0FE', borderRadius: 24, padding: 18, marginBottom: 16,
                borderLeftWidth: 5, borderLeftColor: ['#7FB069', '#E8A33D', '#2E6BD8', '#E9A5B4'][i % 4],
                shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 }}>
              {isSelectMode && (
                <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#8B7AC8', alignItems: 'center', justifyContent: 'center', marginBottom: 8, backgroundColor: selectedDates.includes(entry.date) ? '#5B4BC4' : 'transparent' }}>
                  {selectedDates.includes(entry.date) && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                </View>
              )}
              <Text style={{ fontSize: 17, fontWeight: '800', color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                <Ionicons name={entry.date === getLocalDateKey() ? 'sunny-outline' : 'moon-outline'} size={15} color="#5B4BC4" /> {title}
              </Text>
              <Text style={{ fontSize: 13, color: '#4B4560', marginTop: 4 }}>
                {d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{entry.date === getLocalDateKey() ? ' • Today' : ''}
              </Text>
              <Text style={{ fontSize: 15, color: '#4B4560', lineHeight: 22, marginTop: 10 }}>{entry.text}</Text>
            </TouchableOpacity>
          );
        })}
        {filteredGratitude.length > 0 && (
          <Text style={{ fontSize: 17, fontWeight: '800', color: '#171233', marginTop: 8, marginBottom: 12 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            <Ionicons name="heart" size={17} color="#C99536" /> Saved Gratitude Entries
          </Text>
        )}
        {filteredGratitude.slice(0, visibleCount).map((entry) => (
            <TouchableOpacity key={entry.id || entry.date} onPress={() => openGratitudeModal(entry.date)}
              accessibilityRole="button" accessibilityLabel={`Open gratitude entry ${entry.date}`}
              style={{ backgroundColor: '#F7F0FE', borderRadius: 20, padding: 14, marginBottom: 12,
                borderLeftWidth: 5, borderLeftColor: '#E8A33D',
                shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 }}>
              <Text style={{ fontSize: 15, fontWeight: '800', color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="heart" size={15} color="#C99536" /> Gratitude</Text>
              <Text style={{ fontSize: 13, color: '#4B4560', marginTop: 4 }}>{formatDateKey(entry.date)}{entry.date === getLocalDateKey() ? ' • Today' : ''}</Text>
              {entry.items.map((item, i) => (
                <Text key={i} style={{ fontSize: 14, color: '#4B4560', lineHeight: 20, marginTop: 4 }}>• {item}</Text>
              ))}
            </TouchableOpacity>
          ))}
        {searchQuery.trim() && filteredJournal.length === 0 && filteredGratitude.length === 0 && (
          <Text style={{ fontSize: 15, color: '#4B4560', textAlign: 'center', marginTop: 30 }}>
            No entries match &quot;{searchQuery.trim()}&quot;. Try a different search.
          </Text>
        )}
        {hasMoreEntries && (
          <TouchableOpacity onPress={() => setVisibleCount((count) => count + 30)}
            style={{ minHeight: 52, borderRadius: 26, backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#E7E4FB', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}
            accessibilityRole="button" accessibilityLabel="Load more entries">
            <Text style={{ fontSize: 15, fontWeight: '700', color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Load more entries</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 14, backgroundColor: '#F7F0FE', borderTopWidth: 1, borderTopColor: '#EFE9FB' }}>
        <TouchableOpacity onPress={() => setBackgroundModal(true)}
          style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
          accessibilityRole="button" accessibilityLabel="Customize journal background">
          <Ionicons name="color-palette-outline" size={23} color="#4B4560" />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => void shareJournalEntry()}
          style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
          accessibilityRole="button" accessibilityLabel="Share journal entry">
          <Ionicons name="share-social-outline" size={22} color="#4B4560" />
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        {journalText.trim().length > 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8 }}
            accessibilityLabel="Entry autosaved">
            <Ionicons name="checkmark-circle-outline" size={16} color="#2E7D52" />
            <Text style={{ color: '#4B4560', fontSize: 13, fontWeight: '600' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Autosaved</Text>
          </View>
        )}
      </View>
      </KeyboardAvoidingView>
      {/* Neeche plus sirf Gratitude ke liye hai. Keyboard khula ho to
          chhupa rahe, warna likhne wali jagah dhak leta hai. */}
      {keyboardInset <= 0 && (
      <TouchableOpacity onPress={() => openGratitudeModal()}
        style={{ position: 'absolute', right: 20, bottom: 104, width: 76, height: 76, borderRadius: 38, backgroundColor: '#E8A33D', alignItems: 'center', justifyContent: 'center', gap: 1, elevation: 4, shadowColor: '#8B7AC8', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } }}
        accessibilityRole="button" accessibilityLabel="Add gratitude">
        <Ionicons name="heart" size={24} color="#FFFFFF" />
        <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Gratitude</Text>
      </TouchableOpacity>
      )}

      {/* Background Customization Modal */}
      <Modal statusBarTranslucent navigationBarTranslucent visible={backgroundModal} transparent animationType="fade" onRequestClose={() => setBackgroundModal(false)}>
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
            <Text style={{ color: colors.text, fontSize: 24, fontWeight: '700', marginBottom: 20, textAlign: 'center' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              Customize Background
            </Text>

            {/* Pastel depth toggle (bright only) */}
            <View style={{ marginBottom: 20 }}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', marginBottom: 10 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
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
                  <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center', flexShrink: 1 }}><Ionicons name="sunny-outline" size={15} color="#C99536" /> Soft Lavender</Text>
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
                  <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center', flexShrink: 1 }}><Ionicons name="heart" size={15} color="#5B4BC4" /> Deep Lavender</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Background Options */}
            <View style={{ marginBottom: 20 }}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', marginBottom: 10 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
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
                <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center', flexShrink: 1 }}>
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
              <Text style={{ color: '#5B4BC4', fontWeight: '600', fontSize: 16 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Done</Text>
            </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Gratitude Modal */}
      <Modal statusBarTranslucent navigationBarTranslucent visible={gratitudeModal} transparent animationType="none" onRequestClose={() => setGratitudeModal(false)}>
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: 'rgba(139, 122, 200, 0.3)', paddingBottom: keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 20 }} keyboardShouldPersistTaps="handled">
          <View style={{
            backgroundColor: colors.primary,
            borderRadius: 24,
            padding: 22,
            width: '92%',
            maxWidth: 430,
            alignItems: 'center',
            marginHorizontal: 10,
            borderWidth: 1,
            borderColor: colors.border,
            elevation: 4,
          }}>
            <Text style={{ color: colors.text, fontSize: 22, fontWeight: '700', marginBottom: 8, textAlign: 'center' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              3 Things You&apos;re Grateful For
            </Text>
            <Text style={{ color: colors.text, fontSize: 15, marginBottom: 16, textAlign: 'center', lineHeight: 21, opacity: 0.8 }}>
              {gratitudeDate === getLocalDateKey()
                ? "Write things you're grateful for today. Even one is enough."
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
                  borderWidth: 1.5,
                  borderRadius: 18,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  marginBottom: 10,
                  color: colors.text,
                  fontSize: 15,
                  lineHeight: 21,
                  backgroundColor: colors.input,
                  minHeight: 56,
                  textAlignVertical: 'top',
                }}
                maxLength={INPUT_LIMITS.gratitudeItem}
              />
            ))}

            <TouchableOpacity activeOpacity={0.85}
              onPress={saveGratitudeEntry}
              style={{
                backgroundColor: '#E7E4FB',
                borderRadius: 20,
                paddingVertical: 13,
                paddingHorizontal: 36,
                marginTop: 8,
                elevation: 4,
                borderWidth: 2,
                borderColor: '#D9CFF5',
                opacity: gratitudeInputs.every(i => !i.trim()) && !gratitudeSaved ? 0.5 : 1,
              }}
              disabled={gratitudeInputs.every(i => !i.trim()) || gratitudeSaved}
              accessibilityState={{ disabled: gratitudeInputs.every(i => !i.trim()) || gratitudeSaved }}
            >
              <Text style={{ color: '#5B4BC4', fontWeight: '600', fontSize: 16 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                <Ionicons name={gratitudeSaved ? 'checkmark-circle-outline' : 'save-outline'} size={16} color="#5B4BC4" /> {gratitudeSaved ? 'Saved!' : 'Save Entry'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setGratitudeModal(false)}
              style={{ marginTop: 10, minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 }}
              accessibilityRole="button"
              accessibilityLabel="Close gratitude entry"
            >
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '500', opacity: 0.7 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Close</Text>
            </TouchableOpacity>

            {/* Previous entries */}
            {gratitudeEntries.length > 0 && (
              <ScrollView style={{
                marginTop: 18,
                maxHeight: 180,
                width: '100%',
                backgroundColor: colors.secondary,
                borderRadius: 20,
                padding: 14,
                borderWidth: 1,
                borderColor: colors.border,
              }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16, marginBottom: 10, textAlign: 'center' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  Saved Entries
                </Text>
                {sortedGratitude.map((entry, idx) => (
                  <View key={idx} style={{
                    marginBottom: 10,
                    backgroundColor: isDarkMode ? '#EFE9FB' : '#FFFFFF',
                    borderRadius: 16,
                    padding: 12,
                    borderLeftWidth: 5,
                    borderLeftColor: '#5B4BC4',
                    elevation: 2,
                  }}>
                    <Text style={{ color: colors.text, fontWeight: '600', fontSize: 15, marginBottom: 6 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                      <Ionicons name="calendar-outline" size={14} color="#4B4560" /> {formatDateKey(entry.date)}
                    </Text>
                    {entry.items.map((item, i) => (
                      <Text key={i} style={{ color: colors.text, fontSize: 14, marginBottom: 2, lineHeight: 19, opacity: 0.9 }}>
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
