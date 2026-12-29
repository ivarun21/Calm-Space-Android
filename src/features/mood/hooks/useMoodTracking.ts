import React, { useState, useCallback } from 'react';

import { supabase } from '@/lib/supabase';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { logger } from '@/lib/logger';
import { recordAudit } from '@/lib/integrity';
import {
  completedMoodScheduleKeys,
  countCompletedMoodSlots,
  createMoodSaveGate,
  currentMoodSlot,
  getLocalDateKey,
  isCurrentMoodAccount,
  isValidLocalDateKey,
  MOOD_TIME_SLOTS,
  moodEntryDateKey,
  moodSlotForEntryTime,
  promptableMoodSlot,
} from '@/lib/moodSafety';
import {
  handledMoodScheduleKeys,
  readLocalMoodMarkers,
  recordMoodSlotHandled,
} from '@/lib/moodPromptState';
import { Alert } from '@/lib/appAlert';
import { withNetworkTimeout } from '@/lib/networkTimeout';
import { isOnlineNow, subscribeOnline } from '@/lib/networkStatus';
import {
  flushQueuedMoods, queueMood, readQueuedMoods, type QueuedMood,
} from '@/lib/offlineMoodQueue';

// Offline queue wali entry server par bhejna: wahi din + slot ki
// purani entry ho to update, warna nayi. Duplicate nahi banta.
async function sendQueuedMood(userId: string, mood: QueuedMood): Promise<boolean> {
  let query = supabase
    .from('mood_entries')
    .select('id, notes')
    .eq('user_id', userId)
    .eq('entry_date', mood.entryDate);
  query = mood.scheduleKey
    ? query.eq('schedule_key', mood.scheduleKey)
    : query.or('schedule_key.eq.,schedule_key.is.null');
  const { data: rows, error: readError } = await withNetworkTimeout(
    query.order('created_at', { ascending: false }).limit(1),
    MOOD_TIMEOUT_MS,
    'Syncing your mood',
  );
  if (readError) return false;
  const existing = rows?.[0];
  if (existing?.id) {
    const { error } = await withNetworkTimeout(
      supabase.from('mood_entries').update({
        mood_emoji: mood.emoji,
        mood_label: mood.label,
        entry_time: mood.entryTime,
        scheduled_label: mood.scheduledLabel,
        notes: mood.notes ?? existing.notes ?? null,
      }).eq('id', existing.id).eq('user_id', userId),
      MOOD_TIMEOUT_MS,
      'Syncing your mood',
    );
    return !error;
  }
  const { error } = await withNetworkTimeout(
    supabase.from('mood_entries').insert([{
      user_id: userId,
      user_type: mood.userType,
      mood_emoji: mood.emoji,
      mood_label: mood.label,
      entry_date: mood.entryDate,
      entry_time: mood.entryTime,
      scheduled_label: mood.scheduledLabel,
      schedule_key: mood.scheduleKey,
      notes: mood.notes,
    }]),
    MOOD_TIMEOUT_MS,
    'Syncing your mood',
  );
  return !error;
}

// Every mood network call is bounded: on a slow connection an
// unbounded await left saving/loading spinning forever with no
// error and no way to retry.
const MOOD_TIMEOUT_MS = 15_000;

export const MOOD_EMOJIS = [
  { emoji: '😄', label: 'Happy' },
  { emoji: '🙂', label: 'Good' },
  { emoji: '😐', label: 'Neutral' },
  { emoji: '😔', label: 'Sad' },
  { emoji: '😡', label: 'Angry' },
  { emoji: '😰', label: 'Anxious' },
  { emoji: '😖', label: 'Stressed' },
  { emoji: '🥱', label: 'Tired' },
];

export function getTodayKey() {
  // Mood calendar and reminder slots are based on the user's local day.
  return getLocalDateKey();
}

export const useMoodTracking = (userId: string | undefined, userType: string = 'STUDENT') => {
  // Admin ki mood entry nahi hoti (Varun, 29 Dec 2026): prompt
  // kabhi nahi poochha jayega aur save/update bhi nahi hoga.
  const moodDisabled = (userType ?? '').toUpperCase() === 'ADMIN';
  const queryClient = useQueryClient();
  const saveGate = React.useRef(createMoodSaveGate());
  // Prompt check ka generation: der se aaya purana jawab naye
  // slot/user ke prompt ko overwrite nahi karega.
  const promptCheckSeq = React.useRef(0);
  // Box ke bahar click se band kiya slot sirf isi login ke liye
  // chup rehta hai (memory me, save nahi). Slot pending rehta
  // hai, isliye agli login par dobara poochha jayega (Varun,
  // 29 Dec 2026). Naya user aaye to purani chuppi saaf.
  const dismissedThisLogin = React.useRef<{ userId?: string; keys: Set<string> }>({ keys: new Set() });
  if (dismissedThisLogin.current.userId !== userId) {
    dismissedThisLogin.current = { userId, keys: new Set() };
  }
  const [currentPromptInfo, setCurrentPromptInfo] = useState<{ timeLabel: string, scheduleKey: string } | null>(null);
  const [missedPromptsQueue, setMissedPromptsQueue] = useState<{ label: string, scheduleKey: string }[]>([]);

  const { data: moodData = [], isLoading: isLoadingMoods, isError: isMoodQueryError, refetch: loadMoodData } = useQuery({
    queryKey: ['mood_entries', userId],
    queryFn: async () => {
      if (!userId) return [];
      // Bounded history: last 366 days (calendar window). Row cap nahi:
      // din mein kai check-in hon to purani entry katni nahi chahiye.
      const since = new Date();
      since.setDate(since.getDate() - 366);
      const { data, error } = await withNetworkTimeout(
        supabase
          .from('mood_entries')
          .select('id, entry_date, entry_time, mood_emoji, mood_label, notes, scheduled_label, schedule_key')
          .eq('user_id', userId)
          .gte('entry_date', getLocalDateKey(since))
          .order('entry_date', { ascending: false })
          .order('entry_time', { ascending: false }),
        MOOD_TIMEOUT_MS,
        'Loading mood history',
      );
      if (error) throw error;
      return (data || []).slice().reverse();
    },
    enabled: !!userId && !moodDisabled,
    // Always re-read on mount/focus: yesterday's entry must show in
    // the calendar even if the app stayed open overnight.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });

  // Dusre phone par mood delete/edit ho to yahan bhi turant refresh.
  React.useEffect(() => {
    if (!userId) return;
    const channel = supabase.channel(`mood_delete_sync_${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mood_entries', filter: `user_id=eq.${userId}` },
        () => { void queryClient.invalidateQueries({ queryKey: ['mood_entries', userId] }); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [userId, queryClient]);

  // Internet wapas aate hi offline mood queue sync ho jati hai.
  React.useEffect(() => {
    if (!userId) return;
    const flush = () => {
      void flushQueuedMoods(userId, (mood) => sendQueuedMood(userId, mood))
        .then((sent) => {
          if (sent) void queryClient.invalidateQueries({ queryKey: ['mood_entries', userId] });
        });
    };
    if (isOnlineNow()) flush();
    return subscribeOnline((online) => { if (online) flush(); });
  }, [userId, queryClient]);

  // Derived state from cached moodData
  const moodHistory = React.useMemo(() => {
    const history: { [key: string]: string } = {};
    moodData.forEach((entry: any) => {
      const key = moodEntryDateKey(entry.entry_date);
      if (key) history[key] = entry.mood_emoji;
    });
    return history;
  }, [moodData]);

  const dailyMoodEntries = React.useMemo(() => {
    const daily: { [key: string]: any[] } = {};
    moodData.forEach((entry: any) => {
      const date = moodEntryDateKey(entry.entry_date);
      if (!date) return;
      if (!daily[date]) daily[date] = [];
      daily[date].push({
        id: entry.id,
        notes: entry.notes,
        emoji: entry.mood_emoji,
        label: entry.mood_label,
        time: entry.entry_time,
        scheduled: entry.scheduled_label,
        scheduleKey: entry.schedule_key
      });
    });
    // Secondary sort by entry_time so a day's check-ins always list in
    // time order, whatever order rows arrived in.
    Object.values(daily).forEach((entries) =>
      entries.sort((a, b) => String(a.time ?? '').localeCompare(String(b.time ?? ''))));
    return daily;
  }, [moodData]);

  const todayMoodProgress = React.useMemo(() => {
    const today = getTodayKey();
    return {
      completed: countCompletedMoodSlots(dailyMoodEntries[today] ?? []),
      total: MOOD_TIME_SLOTS.length,
    };
  }, [dailyMoodEntries]);

  const detailedMoodEntries = React.useMemo(() => {
    return moodData.map((entry: any) => ({
      date: moodEntryDateKey(entry.entry_date),
      emoji: entry.mood_emoji,
      label: entry.mood_label,
      time: entry.entry_time,
      scheduled: entry.scheduled_label,
      scheduleKey: entry.schedule_key,
      notes: entry.notes
    }));
  }, [moodData]);

  const checkForMoodPrompt = useCallback(async () => {
    if (!userId || moodDisabled) return false;
    const seq = ++promptCheckSeq.current;
    const stale = () => seq !== promptCheckSeq.current;
    const now = new Date();
    const today = getTodayKey();

    // Only the current window can prompt; expired windows are gone.
    if (!currentMoodSlot(now)) {
      setCurrentPromptInfo(null);
      setMissedPromptsQueue([]);
      return false;
    }

    try {
      const { data: todayMoods, error } = await withNetworkTimeout(
        supabase
          .from('mood_entries')
          .select('schedule_key, entry_time')
          .eq('user_id', userId)
          .eq('entry_date', today),
        MOOD_TIMEOUT_MS,
        'Mood check-in check',
      );

      // Mood poochhna compulsory hai, miss nahi hona chahiye. Net
      // band ho ya entries na padh payein to bhi phone par lage
      // handled mark se jaanch karke poochho; entry pehle se server
      // par ho to save usi ko update karta hai, duplicate nahi banta.
      // A slot counts as handled when an entry exists for it OR it was
      // saved/skipped/deleted before (server + device marks). The marks
      // are what stop a re-ask after delete and after logout/login.
      const handledSlots = error
        ? await readLocalMoodMarkers(userId, today)
        : await handledMoodScheduleKeys(userId, today);
      // Offline queue me pada mood bhi handled hai: sync se pehle
      // wahi slot dobara mat poochho.
      const queuedSlots = (await readQueuedMoods(userId))
        .filter((mood) => mood.entryDate === today && mood.scheduleKey)
        .map((mood) => mood.scheduleKey);
      if (stale()) return false;
      const completedSlots = new Set([
        ...completedMoodScheduleKeys(error ? [] : todayMoods ?? []),
        ...handledSlots,
        ...queuedSlots,
      ]);
      // Check chalte-chalte slot badal gaya ho to purane slot ka
      // prompt mat dikhao; agli check naye slot ko poochegi.
      const slotNow = currentMoodSlot(new Date());
      const slot = promptableMoodSlot(now, completedSlots);
      if (stale()) return false;
      if (slotNow?.scheduleKey !== slot?.scheduleKey) {
        setCurrentPromptInfo(null);
        setMissedPromptsQueue([]);
        return false;
      }
      if (!slot || dismissedThisLogin.current.keys.has(`${today}:${slot.scheduleKey}`)) {
        setCurrentPromptInfo(null);
        setMissedPromptsQueue([]);
        return false;
      }

      // No local notification here: this check runs in-app on every
      // cold start, so notifying from it repeated the same prompt
      // notification on each launch. The scheduled daily reminder in
      // notificationService is the closed-app reminder; in-app, the
      // check-in modal itself is the prompt.
      setCurrentPromptInfo({ timeLabel: slot.label, scheduleKey: slot.scheduleKey });
      setMissedPromptsQueue([{ label: slot.label, scheduleKey: slot.scheduleKey }]);
      return true;
    } catch (err) {
      logger.error('Error in checkForMoodPrompt:', err);
      setCurrentPromptInfo(null);
      setMissedPromptsQueue([]);
    }
    return false;
  }, [userId, moodDisabled]);

  const saveMood = async (mood: string, notes: string = '') => {
    if (moodDisabled) return false;
    if (!userId) {
      logger.warn('Cannot save mood without an account');
      return false;
    }

    // Two fast taps must not send simultaneous inserts for the same
    // check-in, but the first tap must never be dropped either: if an
    // earlier save is still running, wait for it and then save this
    // tap too (same slot updates the same row). Returning false here
    // is what made users tap a second time to save (Varun, 29 Dec).
    const gateDeadline = Date.now() + MOOD_TIMEOUT_MS;
    while (!saveGate.current.enter()) {
      if (Date.now() > gateDeadline) return false;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    try {
      // A mounted screen can outlive a sign-out or account switch. Do not
      // write personal wellness notes under a stale account identity.
      // Pehchan phone par save session se hoti hai, network se nahi:
      // pehle getUser() ki network jaanch pehle tap par fail/timeout
      // hokar save rok deti thi aur dusra tap lagta tha. Server par
      // RLS waise bhi sirf apni row likhne deta hai. Sirf pakka
      // alag account dikhe tab roko; session na mile to userId par
      // bharosa karo, pehla tap kabhi mat roko.
      const { data: localSession } = await supabase.auth.getSession()
        .catch(() => ({ data: { session: null } }));
      const sessionUserId = localSession.session?.user?.id;
      if (sessionUserId && !isCurrentMoodAccount(userId, sessionUserId)) {
        Alert.alert('Sign in required', 'Please sign in again before saving your mood.');
        return false;
      }

      const moodDataInfo = MOOD_EMOJIS.find(m => m.emoji === mood);
      if (!moodDataInfo) {
        Alert.alert('Choose a mood', 'Please select a mood before saving.');
        return false;
      }

      const now = new Date();
      const entryDate = getLocalDateKey(now);
      if (!isValidLocalDateKey(entryDate)) {
        Alert.alert('Save Failed', 'Unable to save your mood. Please try again.');
        return false;
      }
      // A prompt left open past its window saves as unscheduled rather
      // than back-filling an expired slot. With no prompt state (race
      // on open / notification tap) a save inside a slot window still
      // belongs to that slot — saving it unscheduled used to make the
      // app ask again and pile a second entry into the same slot.
      const activeSlot = currentMoodSlot(now);
      const promptStillCurrent =
        !!currentPromptInfo && activeSlot?.scheduleKey === currentPromptInfo.scheduleKey;
      const finalSlot = promptStillCurrent
        ? activeSlot
        : !currentPromptInfo
          ? activeSlot
          : null;
      const finalScheduleKey = finalSlot?.scheduleKey ?? '';
      const finalScheduledLabel = finalSlot
        ? (promptStillCurrent ? currentPromptInfo.timeLabel : finalSlot.label)
        : 'Unscheduled';
      const moodEntry = {
        user_id: userId,
        user_type: userType || 'STUDENT',
        mood_emoji: mood,
        mood_label: moodDataInfo.label,
        entry_date: entryDate,
        entry_time: now.toLocaleTimeString('en-GB', { hour12: false }),
        scheduled_label: finalScheduledLabel,
        schedule_key: finalScheduleKey,
        notes: notes.trim() || null,
      };

      // Offline: mood phone par queue me save, internet aate hi
      // sync. Screen par turant dikhe isliye cache me bhi daal do.
      if (!isOnlineNow()) {
        await queueMood(userId, {
          emoji: moodEntry.mood_emoji,
          label: moodEntry.mood_label,
          entryDate: moodEntry.entry_date,
          entryTime: moodEntry.entry_time,
          scheduledLabel: moodEntry.scheduled_label,
          scheduleKey: moodEntry.schedule_key,
          notes: moodEntry.notes,
          userType: moodEntry.user_type,
        });
        queryClient.setQueryData(['mood_entries', userId], (old: any[] = []) => [
          ...old.filter((e: any) => !(
            moodEntryDateKey(e.entry_date) === moodEntry.entry_date
            && (e.schedule_key ?? '') === moodEntry.schedule_key
          )),
          {
            id: `offline-${moodEntry.entry_date}-${moodEntry.schedule_key || 'unscheduled'}`,
            entry_date: moodEntry.entry_date,
            entry_time: moodEntry.entry_time,
            mood_emoji: moodEntry.mood_emoji,
            mood_label: moodEntry.mood_label,
            notes: moodEntry.notes,
            scheduled_label: moodEntry.scheduled_label,
            schedule_key: moodEntry.schedule_key,
          },
        ]);
        // Offline save bhi handled mark karega, warna app dobara
        // khulne par wahi slot phir poochha jata tha.
        if (moodEntry.schedule_key) {
          void recordMoodSlotHandled(
            userId, moodEntry.entry_date, moodEntry.schedule_key, 'done');
        }
        setCurrentPromptInfo(null);
        return true;
      }

      // One slot, one entry: saving again in the same slot updates the
      // existing row instead of inserting a duplicate. The same holds
      // for unscheduled saves (home face tap outside check-in hours):
      // they update today's latest unscheduled row. A blank note (face
      // tap passes none) must never wipe a note already saved.
      let savedId: string | null = null;
      let saveError: unknown = null;
      const updateExistingSlotEntry = async (): Promise<boolean> => {
        let query = supabase
          .from('mood_entries')
          .select('id, notes, entry_time')
          .eq('user_id', userId)
          .eq('entry_date', entryDate);
        query = finalScheduleKey
          ? query.eq('schedule_key', finalScheduleKey)
          : query.or('schedule_key.eq.,schedule_key.is.null');
        const { data: rows } = await withNetworkTimeout(
          query
            .order('created_at', { ascending: false })
            .limit(finalScheduleKey ? 1 : 10),
          MOOD_TIMEOUT_MS,
          'Saving your mood',
        );
        // Unscheduled: only reuse a row that was itself saved outside
        // the check-in windows, never a legacy in-window row.
        const existing = (rows ?? []).find(
          (row: any) => finalScheduleKey || !moodSlotForEntryTime(row.entry_time),
        );
        if (!existing?.id) return false;
        const { error } = await withNetworkTimeout(
          supabase
            .from('mood_entries')
            .update({
              mood_emoji: moodEntry.mood_emoji,
              mood_label: moodEntry.mood_label,
              entry_time: moodEntry.entry_time,
              scheduled_label: moodEntry.scheduled_label,
              // Keep the old note when this save carries no note text.
              notes: moodEntry.notes ?? existing.notes ?? null,
            })
            .eq('id', existing.id)
            .eq('user_id', userId),
          MOOD_TIMEOUT_MS,
          'Saving your mood',
        );
        if (error) { saveError = error; return false; }
        savedId = existing.id;
        return true;
      };

      // Existing-row jaanch timeout ho jaye to pehla tap fail mat
      // karo: seedha insert par jao, unique slot index race pakad
      // lega aur wahan update ho jayega.
      const updatedExisting = await updateExistingSlotEntry().catch(() => false);
      if (!updatedExisting) {
        if (!saveError) {
          try {
            const { data: inserted, error } = await withNetworkTimeout(
              supabase
                .from('mood_entries')
                .insert([moodEntry])
                .select('id')
                .maybeSingle(),
              MOOD_TIMEOUT_MS,
              'Saving your mood',
            );
            if (error) {
              // Unique slot index (20261217 migration) caught a race:
              // the row exists now, so update it instead of failing.
              const code = (error as { code?: string }).code;
              if (!(finalScheduleKey && code === '23505'
                && await updateExistingSlotEntry().catch(() => false))) {
                saveError = error;
              }
            } else {
              savedId = inserted?.id ?? null;
            }
          } catch (insertError) {
            // Insert timeout bhi pehla tap fail nahi karega: neeche
            // queue wala raasta mood sambhal lega aur sync kar dega.
            saveError = insertError;
          }
        }
      }

      if (saveError) {
        // Network beech me gaya ho to mood queue me rakh lo, data
        // nahi udega, internet aate hi sync ho jayega.
        logger.warn('Mood entry queued for sync');
        await queueMood(userId, {
          emoji: moodEntry.mood_emoji,
          label: moodEntry.mood_label,
          entryDate: moodEntry.entry_date,
          entryTime: moodEntry.entry_time,
          scheduledLabel: moodEntry.scheduled_label,
          scheduleKey: moodEntry.schedule_key,
          notes: moodEntry.notes,
          userType: moodEntry.user_type,
        });
        if (moodEntry.schedule_key) {
          void recordMoodSlotHandled(
            userId, moodEntry.entry_date, moodEntry.schedule_key, 'done');
        }
        setCurrentPromptInfo(null);
        void recordAudit('mood.save', 'mood_entries', null, {
          emoji: moodEntry.mood_emoji, label: moodEntry.mood_label,
        });
        return true;
      }
      const inserted = savedId ? { id: savedId } : null;
      if (finalScheduleKey) {
        // Best-effort mark only: never hold the saved mood (or the
        // closing popup) behind this extra write.
        void recordMoodSlotHandled(userId, entryDate, finalScheduleKey, 'done');
      }

      // Cache refresh peeche chale: save pakka ho gaya hai, popup
      // band hona iske intezaar me mat roko, warna pehla tap
      // atka lagta hai aur user dusra tap karta hai.
      void queryClient.invalidateQueries({ queryKey: ['mood_entries', userId] })
        .catch(() => logger.warn('Mood entry saved; refreshing history failed'));
      setCurrentPromptInfo(null);
      // Activity log me mood ka emoji aur naam dikhega; notes kabhi nahi.
      void recordAudit('mood.save', 'mood_entries', savedId ? String(savedId) : null, {
        emoji: moodEntry.mood_emoji, label: moodEntry.mood_label,
      });
      return inserted?.id ?? true;
    } catch {
      logger.warn('Unexpected failure while saving mood');
      Alert.alert('Error', 'Unable to save your mood. Please try again.');
      return false;
    } finally {
      saveGate.current.leave();
    }
  };

  const updateMoodEntry = async (id: string, mood: string, notes: string = '') => {
    if (moodDisabled || !userId || !id) return false;
    const info = MOOD_EMOJIS.find(m => m.emoji === mood);
    if (!info) return false;
    try {
      const { error } = await withNetworkTimeout(
        supabase.from('mood_entries')
          .update({ mood_emoji: mood, mood_label: info.label, notes: notes.trim() || null })
          .eq('id', id).eq('user_id', userId),
        MOOD_TIMEOUT_MS,
        'Updating your mood',
      );
      if (error) { Alert.alert('Save Failed', 'Unable to update your mood. Please try again.'); return false; }
    } catch {
      Alert.alert('Save Failed', 'Unable to update your mood. Please try again.');
      return false;
    }
    await queryClient.invalidateQueries({ queryKey: ['mood_entries', userId] });
    void recordAudit('mood.save', 'mood_entries', id, { emoji: mood, label: info.label });
    return true;
  };

  const deleteMoodEntry = async (id: string) => {
    if (!userId || !id) return false;
    // Read the slot before deleting: after the row is gone the slot
    // must stay handled, or the app asks for the same slot again
    // (the exact delete -> logout/login -> re-ask Varun hit).
    let existing: any = null;
    try {
      const { data } = await withNetworkTimeout(
        supabase
          .from('mood_entries')
          .select('entry_date, schedule_key, entry_time')
          .eq('id', id)
          .eq('user_id', userId)
          .maybeSingle(),
        MOOD_TIMEOUT_MS,
        'Removing your mood entry',
      );
      existing = data;
      const { error } = await withNetworkTimeout(
        supabase.from('mood_entries').delete().eq('id', id).eq('user_id', userId),
        MOOD_TIMEOUT_MS,
        'Removing your mood entry',
      );
      if (error) { Alert.alert('Delete Failed', 'Unable to remove this mood entry. Please try again.'); return false; }
    } catch {
      Alert.alert('Delete Failed', 'Unable to remove this mood entry. Please try again.');
      return false;
    }
    const entryDate = moodEntryDateKey(existing?.entry_date);
    const scheduleKey =
      existing?.schedule_key || moodSlotForEntryTime(existing?.entry_time)?.scheduleKey;
    if (entryDate && scheduleKey) {
      void recordMoodSlotHandled(userId, entryDate, scheduleKey, 'deleted');
    }
    await queryClient.invalidateQueries({ queryKey: ['mood_entries', userId] });
    return true;
  };

  // Skip button nahi hai. Box ke bahar click/back se band karna
  // yahan aata hai: slot skipped mark NAHI hota, pending rehta
  // hai. Sirf isi login me dobara nahi poochha jayega; agli
  // login par pending raha to phir poochha jayega.
  const dismissMoodPrompt = useCallback(async () => {
    if (!userId || !currentPromptInfo) return;
    dismissedThisLogin.current.keys.add(`${getTodayKey()}:${currentPromptInfo.scheduleKey}`);
    setCurrentPromptInfo(null);
    setMissedPromptsQueue([]);
  }, [userId, currentPromptInfo]);

  return {
    updateMoodEntry, deleteMoodEntry, dismissMoodPrompt,
    moodHistory, dailyMoodEntries, detailedMoodEntries, todayMoodProgress,
    currentPromptInfo, missedPromptsQueue, loadMoodData, checkForMoodPrompt, saveMood, isLoadingMoods, isMoodQueryError
  };
};
