import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { logger } from '@/lib/logger';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { toolkitGratitudeKey, unifiedGratitudeKey, legacyToolkitGratitudeKey } from '@/lib/journalStorage';
import { mergeGratitudeEntries, parseGratitudeEntries } from '@/lib/journalEntries';
import { fetchRemoteJournal, syncGratitudeDay } from '@/lib/journalSync';
import { getLocalDateKey } from '@/lib/moodSafety';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { validateText } from '@/lib/validation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { withNetworkTimeout } from '@/lib/networkTimeout';
import { scrollPaddingAboveKeyboard, useKeyboardSafeScroll } from '@/lib/useComposerPadding';
import { AutoRetry } from '@/components/AutoRetry';

const stripControlChars = (text: string) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

interface GratitudeEntry {
  id: string;
  date: string;
  items: string[];
  timestamp: string;
}

// Treat local files as untrusted: old/corrupt data must not crash the screen.
function parseEntries(raw: string): GratitudeEntry[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is GratitudeEntry =>
      typeof entry === 'object' && entry !== null &&
      typeof entry.id === 'string' && typeof entry.date === 'string' &&
      typeof entry.timestamp === 'string' &&
      Array.isArray(entry.items) && entry.items.every((item: unknown) => typeof item === 'string'));
  } catch {
    return [];
  }
}

export default function ThreeMinuteGratitude() {
  const router = useRouter();
  const { keyboardInset, scrollRef, onScroll, scrollFocusedIntoView } = useKeyboardSafeScroll();
  const { session, loading: authLoading } = useAuth();
  const userId = session?.user.id ?? null;
  const { data: profile } = useProfile(userId);
  const profileId = profile?.id;
  const registrationNumber = profile?.registration_number;
  const activeUserRef = useRef(userId);
  useLayoutEffect(() => { activeUserRef.current = userId; }, [userId]);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadRetryNonce, setLoadRetryNonce] = useState(0);
  const legacyImportOfferedForRef = useRef<string | null>(null);
  const [gratitudeInputs, setGratitudeInputs] = useState(['', '', '']);
  const [gratitudeEntries, setGratitudeEntries] = useState<GratitudeEntry[]>([]);
  const [gratitudeSaved, setGratitudeSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(30);
  const gratitudeEntriesRef = useRef<GratitudeEntry[]>([]);
  const saveInFlight = useRef(false);
  // True when the server copy could not be fetched: saving then
  // could overwrite an unseen server entry, so re-check first.
  const remoteUnknownRef = useRef(false);
  const navigationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [timeRemaining, setTimeRemaining] = useState(180); // 3 minutes in seconds
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [isScreenFocused, setIsScreenFocused] = useState(true);
  const [isAppActive, setIsAppActive] = useState(AppState.currentState === 'active');

  // Pause the countdown while the app is backgrounded so it does not
  // silently run down (or jump) behind the user's back.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setIsAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  useFocusEffect(useCallback(() => {
    setIsScreenFocused(true);
    return () => {
      setIsScreenFocused(false);
      if (navigationTimeoutRef.current) {
        clearTimeout(navigationTimeoutRef.current);
        navigationTimeoutRef.current = null;
      }
    };
  }, []));

  // Prefill today's saved entry (only into untouched inputs) so saving
  // again edits it instead of silently replacing it with blanks.
  const prefillTodaysEntry = useCallback((entries: GratitudeEntry[]) => {
    const todaysEntry = entries.find((entry) => entry.date === getLocalDateKey());
    if (!todaysEntry) return;
    setGratitudeInputs((current) =>
      current.every((item) => item.trim() === '')
        ? [todaysEntry.items[0] ?? '', todaysEntry.items[1] ?? '', todaysEntry.items[2] ?? '']
        : current);
  }, []);

  // Never read a stale shared registration number as an account identity.
  // Data is loaded only for the authenticated account; account switching
  // immediately hides the previous user's entries. This effect depends
  // only on the account, so a late profile fetch cannot wipe typed text
  // or reset a running timer.
  const loadKey = `${userId ?? ''}|${loadRetryNonce}`;
  const [prevLoadKey, setPrevLoadKey] = useState<string | null>(null);
  if (loadKey !== prevLoadKey) {
    setPrevLoadKey(loadKey);
    setLoadedUserId(null);
    setLoadFailed(false);
    setGratitudeEntries([]);
    setGratitudeInputs(['', '', '']);
    setGratitudeSaved(false);
    setIsSaving(false);
    setIsTimerRunning(false);
    setTimeRemaining(180);
  }

  useEffect(() => {
    let mounted = true;
    legacyImportOfferedForRef.current = null;
    remoteUnknownRef.current = false;
    if (navigationTimeoutRef.current) {
      clearTimeout(navigationTimeoutRef.current);
      navigationTimeoutRef.current = null;
    }
    if (!userId) return () => { mounted = false; };

    const load = async () => {
      try {
        const [unifiedRaw, toolkitRaw] = await AsyncStorage.multiGet([
          unifiedGratitudeKey(userId), toolkitGratitudeKey(userId),
        ]).then((rows) => rows.map(([, v]) => v));
        if (!mounted || activeUserRef.current !== userId) return;
        // One gratitude store: merge journal + old toolkit entries, lose none.
        const localEntries = mergeGratitudeEntries(
          parseGratitudeEntries(unifiedRaw), parseGratitudeEntries(toolkitRaw),
        );
        // Local copy shows first; the server copy joins after. Until
        // it lands, remoteUnknown stays true so a save re-checks the
        // server first and cannot overwrite a newer entry unseen.
        remoteUnknownRef.current = true;
        gratitudeEntriesRef.current = localEntries;
        setGratitudeEntries(localEntries);
        prefillTodaysEntry(localEntries);
        setLoadedUserId(userId);
        let entries = localEntries;
        try {
          const remote = await withNetworkTimeout(fetchRemoteJournal(userId), 10_000, 'Loading gratitude');
          if (!mounted || activeUserRef.current !== userId) return;
          entries = mergeGratitudeEntries(gratitudeEntriesRef.current, remote.gratitude);
          remoteUnknownRef.current = false;
        } catch {
          if (!mounted || activeUserRef.current !== userId) return;
          entries = gratitudeEntriesRef.current;
          remoteUnknownRef.current = true;
        }
        await AsyncStorage.setItem(unifiedGratitudeKey(userId), JSON.stringify(entries));
        await AsyncStorage.removeItem(toolkitGratitudeKey(userId));
        gratitudeEntriesRef.current = entries;
        setGratitudeEntries(entries);
        prefillTodaysEntry(entries);
      } catch {
        if (mounted && activeUserRef.current === userId) {
          setLoadedUserId(null);
          setLoadFailed(true);
        }
      }
    };
    void load();
    return () => { mounted = false; };
  }, [userId, loadRetryNonce, prefillTodaysEntry]);

  // Legacy notes are never imported silently. Only offer import for the
  // registration number belonging to this user's fetched profile, and
  // only once per account. This never resets inputs or the timer.
  useEffect(() => {
    let mounted = true;
    if (!userId || loadedUserId !== userId || gratitudeEntries.length > 0) {
      return () => { mounted = false; };
    }
    if (!profileId || profileId !== userId ||
        !Number.isSafeInteger(Number(registrationNumber))) {
      return () => { mounted = false; };
    }
    if (legacyImportOfferedForRef.current === userId) {
      return () => { mounted = false; };
    }
    legacyImportOfferedForRef.current = userId;

    const scopedKey = unifiedGratitudeKey(userId);
    const legacyKey = legacyToolkitGratitudeKey(String(registrationNumber));
    const offer = async () => {
      try {
        if (parseGratitudeEntries(await AsyncStorage.getItem(scopedKey)).length > 0) return;
        const legacyValue = await AsyncStorage.getItem(legacyKey);
        if (!legacyValue || !mounted || activeUserRef.current !== userId) return;
        const legacyEntries = parseEntries(legacyValue);
        if (!legacyEntries.length) return;

        Alert.alert(
          'Older gratitude entries found',
          'This account has older locally saved gratitude entries. Import them only if they belong to you.',
          [
            { text: 'Not mine', style: 'cancel' },
            { text: 'Import my entries', onPress: () => {
              void (async () => {
                try {
                  if (!mounted || activeUserRef.current !== userId) return;
                  if (parseGratitudeEntries(await AsyncStorage.getItem(scopedKey)).length > 0) return;
                  const existing = await AsyncStorage.getItem(legacyKey);
                  if (!existing) return;
                  const validated = parseEntries(existing);
                  if (!validated.length || !mounted || activeUserRef.current !== userId) return;
                  await AsyncStorage.setItem(scopedKey, JSON.stringify(validated));
                  // Only delete legacy copy after successful scoped write.
                  await AsyncStorage.removeItem(legacyKey);
                  if (mounted && activeUserRef.current === userId) {
                    gratitudeEntriesRef.current = validated;
                    setGratitudeEntries(validated);
                    prefillTodaysEntry(validated);
                  }
                } catch {
                  Alert.alert('Import failed', 'Older entries were not intentionally discarded. Please try again.');
                }
              })();
            } },
          ]
        );
      } catch {
        // Legacy import is optional; failing to offer it must not break
        // the screen or disturb anything the user has typed.
      }
    };
    void offer();
    return () => { mounted = false; };
  }, [userId, loadedUserId, gratitudeEntries.length, profileId, registrationNumber, prefillTodaysEntry]);

  const timerRunning = isTimerRunning && timeRemaining > 0;
  useEffect(() => {
    if (!isScreenFocused || !isAppActive || !timerRunning) return;
    const timer = setTimeout(() => {
      setTimeRemaining(prev => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [timerRunning, timeRemaining, isScreenFocused, isAppActive]);



  const saveGratitudeEntry = async () => {
    if (saveInFlight.current || gratitudeSaved) return;
    if (!userId || loadedUserId !== userId || activeUserRef.current !== userId) {
      Alert.alert('Unable to save', 'Your account data is still loading. Please try again.');
      return;
    }

    if (!gratitudeInputs.some(item => item.trim())) return; // blank save never wipes today's entry
    for (const item of gratitudeInputs) {
      const check = validateText(item, { label: 'Gratitude item', maxLength: INPUT_LIMITS.gratitudeItem, required: false });
      if (!check.ok) { Alert.alert('Unable to save', check.error); return; }
    }

    // Busy from the very start: the server re-check below can take
    // seconds, and the button must show it (and block double taps).
    saveInFlight.current = true;
    setIsSaving(true);
    try {
    // If the server copy was never fetched, check it now; saving
    // blind could overwrite a newer entry from another device.
    let baseEntries = gratitudeEntries;
    if (remoteUnknownRef.current) {
      try {
        const remote = await withNetworkTimeout(fetchRemoteJournal(userId), 10_000, 'Checking saved entries');
        if (activeUserRef.current !== userId) return;
        baseEntries = mergeGratitudeEntries(gratitudeEntries, remote.gratitude);
        gratitudeEntriesRef.current = baseEntries;
        setGratitudeEntries(baseEntries);
        remoteUnknownRef.current = false;
      } catch {
        Alert.alert('Unable to save', 'We could not check your saved entries, so nothing was overwritten. Please try again when you are back online.');
        return;
      }
    }

    const today = getLocalDateKey();
    const existing = baseEntries.find((entry) => entry.date === today);
    // The screen edits only the first 3 items; keep any beyond that.
    const nextItems = [
      ...gratitudeInputs.map(item => item.trim()).filter(item => item !== ''),
      ...(existing?.items.slice(3) ?? []),
    ];
    const isUnchanged = !!existing &&
      existing.items.length === nextItems.length &&
      existing.items.every((item, index) => item === nextItems[index]);
    if (existing && !isUnchanged) {
      Alert.alert(
        "Replace today's entry?",
        'You already saved a gratitude entry today. Saving will replace it.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Replace', onPress: () => { void writeGratitudeEntry(today, baseEntries); } },
        ],
      );
      return;
    }
    await writeGratitudeEntry(today, baseEntries);
    } finally {
      saveInFlight.current = false;
      setIsSaving(false);
    }
  };

  const writeGratitudeEntry = async (today: string, baseEntries: GratitudeEntry[] = gratitudeEntries) => {
    // saveInFlight is already set by saveGratitudeEntry (busy from
    // the start); the Replace path sets it here instead.
    if (gratitudeSaved) return;
    if (!userId || loadedUserId !== userId || activeUserRef.current !== userId) return;
    if (!gratitudeInputs.some(item => item.trim())) return; // blank save never wipes today's entry
    saveInFlight.current = true;
    setIsSaving(true);

    const existing = baseEntries.find((entry) => entry.date === today);
    const newEntry: GratitudeEntry = {
      id: Date.now().toString(),
      date: today,
      items: [
        ...gratitudeInputs.map(item => item.trim()).filter(item => item !== ''),
        ...(existing?.items.slice(3) ?? []),
      ],
      timestamp: new Date().toISOString()
    };

    const updated = [newEntry, ...baseEntries.filter(e => e.date !== today)];

    try {
      await AsyncStorage.setItem(unifiedGratitudeKey(userId), JSON.stringify(updated));
      await syncGratitudeDay(userId, newEntry);
      if (activeUserRef.current !== userId) return;
      gratitudeEntriesRef.current = updated;
      setGratitudeEntries(updated);
      setGratitudeSaved(true);
      setIsTimerRunning(false);
      navigationTimeoutRef.current = setTimeout(() => {
        navigationTimeoutRef.current = null;
        if (activeUserRef.current === userId) router.back();
      }, 1500);
    } catch (error) {
      logger.error('Error saving gratitude entry:', error);
      Alert.alert('Save failed', 'Could not save your entry. Your text is still here; please try again.');
    } finally {
      saveInFlight.current = false;
      setIsSaving(false);
    }
  };

  const startTimer = () => {
    setIsTimerRunning(true);
    setTimeRemaining(180);
  };

  const formatTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds < 10 ? '0' : ''}${remainingSeconds}`;
  };

  const canSave = userId !== null && loadedUserId === userId &&
    gratitudeInputs.some(item => item.trim() !== '') && !gratitudeSaved && !isSaving;

  if (loadFailed && userId && !authLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Text style={{ textAlign: 'center', marginBottom: 16 }}>
          Unable to load your gratitude entries safely. Please try again.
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
          : <Text>Sign in to view your gratitude entries.</Text>}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={styles.gradientBackground} />

      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
  <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>3-Minute Gratitude</Text>
        <View style={{ width: 76 }} />
      </View>

      {/* Edge-to-edge Android: window resize nahi hoti, isliye chat wala
          manual keyboard inset — poora scroll area keyboard ke upar. */}
      <KeyboardAvoidingView style={{ flex: 1, paddingBottom: keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} style={styles.content} contentContainerStyle={[styles.contentContainer, { paddingBottom: scrollPaddingAboveKeyboard(32, keyboardInset) }]} keyboardShouldPersistTaps="handled">
        {/* Timer */}
        <View style={styles.timerCard}>
          <Text style={styles.timerText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>{formatTime(timeRemaining)}</Text>
          <Text style={[styles.timerLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Take 3 minutes to reflect</Text>
          {!timerRunning && (timeRemaining === 180 || timeRemaining === 0) && (
            <TouchableOpacity onPress={startTimer} style={styles.startTimerButton} accessibilityRole="button" accessibilityLabel="Start 3 minute timer">
              <Text style={[styles.startTimerText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Start Timer</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Gratitude Input */}
        <View style={styles.inputCard}>
          <Text style={[styles.inputTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>What are you grateful for today?</Text>
          <Text style={styles.inputSubtitle}>Write things that bring you joy or peace — even one counts</Text>

          {gratitudeInputs.map((value, index) => (
            <View key={index} style={styles.inputContainer}>
              <Text style={[styles.inputNumber, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{index + 1}.</Text>
              <TextInput
                value={value}
                onChangeText={(text) => {
                  const newInputs = [...gratitudeInputs];
                  newInputs[index] = stripControlChars(text);
                  setGratitudeInputs(newInputs);
                  // Editing after a save cancels the auto-back: the
                  // user is clearly not done yet.
                  if (navigationTimeoutRef.current) {
                    clearTimeout(navigationTimeoutRef.current);
                    navigationTimeoutRef.current = null;
                  }
                  // Save ke baad edit kare to Save phir chal sake,
                  // warna button hamesha band rehta tha.
                  if (gratitudeSaved) setGratitudeSaved(false);
                }}
                placeholder={`Something you're grateful for...`}
                placeholderTextColor="#4B4560"
                style={styles.textInput}
                onFocus={scrollFocusedIntoView}
                multiline
                maxLength={INPUT_LIMITS.gratitudeItem}
                accessibilityLabel={`Gratitude item ${index + 1}`}
              />
            </View>
          ))}

          <TouchableOpacity
            onPress={saveGratitudeEntry}
            style={[styles.saveButton, !canSave && styles.disabledButton]}
            disabled={!canSave}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSave, busy: isSaving }}
          >
            <Text style={[styles.saveButtonText, !canSave && styles.disabledButtonText]}>
              <Ionicons name={gratitudeSaved ? 'checkmark-circle-outline' : 'save-outline'} size={16} color={canSave ? '#FFFFFF' : '#171233'} /> {gratitudeSaved ? 'Saved!' : isSaving ? 'Saving...' : 'Save Entry'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Previous Entries */}
        {gratitudeEntries.length > 0 && (
          <View style={styles.historyCard}>
            <Text style={[styles.historyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="book-outline" size={18} color="#171233" /> Your Gratitude Journey</Text>
            {[...gratitudeEntries].sort((a, b) => b.date.localeCompare(a.date)).slice(0, visibleHistoryCount).map((entry, index) => (
              <View key={entry.id} style={styles.historyEntry}>
                <Text style={[styles.historyDate, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {(() => {
                    const [y, m, d] = entry.date.split('-').map(Number);
                    const localDate = y && m && d ? new Date(y, m - 1, d) : new Date(entry.date);
                    return localDate.toLocaleDateString('en-US', {
                      weekday: 'long',
                      month: 'short',
                      day: 'numeric'
                    });
                  })()}
                </Text>
                {entry.items.map((item, i) => (
                  <Text key={i} style={styles.historyItem}>• {item}</Text>
                ))}
              </View>
            ))}
            {gratitudeEntries.length > visibleHistoryCount && (
              <TouchableOpacity
                onPress={() => setVisibleHistoryCount((count) => count + 30)}
                style={{ minHeight: 48, borderRadius: 24, backgroundColor: '#E7E4FB', alignItems: 'center', justifyContent: 'center', marginTop: 4 }}
                accessibilityRole="button"
                accessibilityLabel="Load more gratitude entries"
              >
                <Text style={{ color: '#5B4BC4', fontWeight: '700', fontSize: 15 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Load more</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Tips */}
        <View style={styles.tipsCard}>
          <Text style={[styles.tipsTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="bulb-outline" size={17} color="#C99536" /> Gratitude Tips</Text>
          <Text style={styles.tipText}>• Be specific about what you&apos;re grateful for</Text>
          <Text style={styles.tipText}>• Focus on people, experiences, or small moments</Text>
          <Text style={styles.tipText}>• Try to feel the emotion, not just list items</Text>
          <Text style={styles.tipText}>• Practice daily for maximum benefit</Text>
        </View>
      </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  gradientBackground: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
      },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: HEADER_TOP_PADDING,
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#F7F0FE',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 24,
    marginRight: 15,
  },
  backButtonText: {
    color: '#171233',
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    color: '#171233',
    fontSize: 24,
    fontWeight: 'bold',
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  timerCard: {
    backgroundColor: 'rgba(247, 240, 254, 0.95)',
    borderRadius: 24,
    padding: 25,
    marginBottom: 20,
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 4.65,
  },
  timerText: {
    fontSize: 48,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 10,
  },
  timerLabel: {
    fontSize: 16,
    color: '#171233',
    marginBottom: 15,
  },
  startTimerButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#5B4BC4',
    paddingHorizontal: 25,
    paddingVertical: 10,
    borderRadius: 24,
  },
  startTimerText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  inputCard: {
    backgroundColor: 'rgba(247, 240, 254, 0.95)',
    borderRadius: 24,
    padding: 25,
    marginBottom: 20,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 4.65,
  },
  inputTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#171233',
    textAlign: 'center',
    marginBottom: 8,
  },
  inputSubtitle: {
    fontSize: 16,
    color: '#171233',
    textAlign: 'center',
    marginBottom: 25,
    fontStyle: 'italic',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 15,
  },
  inputNumber: {
    minWidth: 24,
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    marginRight: 10,
    marginTop: 10,
  },
  textInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#FDF7FF',
    borderRadius: 16,
    padding: 12,
    fontSize: 16,
    color: '#171233',
    backgroundColor: '#F7F0FE',
    minHeight: 50,
    textAlignVertical: 'top',
  },
  saveButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#5B4BC4',
    paddingVertical: 15,
    paddingHorizontal: 25,
    borderRadius: 25,
    alignItems: 'center',
    marginTop: 10,
  },
  disabledButton: {
    backgroundColor: '#EFE9FB',
  },
  saveButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
  },
  disabledButtonText: {
    color: '#171233',
  },
  historyCard: {
    backgroundColor: 'rgba(247, 240, 254, 0.95)',
    borderRadius: 24,
    padding: 25,
    marginBottom: 20,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 4.65,
  },
  historyTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#171233',
    textAlign: 'center',
    marginBottom: 20,
  },
  historyEntry: {
    backgroundColor: '#F7F0FE',
    borderRadius: 16,
    padding: 15,
    marginBottom: 15,
    borderLeftWidth: 4,
    borderLeftColor: '#D9CFF5',
  },
  historyDate: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 8,
  },
  historyItem: {
    fontSize: 14,
    color: '#171233',
    marginBottom: 4,
    lineHeight: 20,
  },
  tipsCard: {
    backgroundColor: 'rgba(247, 240, 254, 0.95)',
    borderRadius: 24,
    padding: 25,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 4.65,
  },
  tipsTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    textAlign: 'center',
    marginBottom: 15,
  },
  tipText: {
    fontSize: 14,
    color: '#171233',
    marginBottom: 8,
    lineHeight: 20,
  },
});
