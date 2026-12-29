import { topSafePadding } from '@/lib/topSafePadding';
import { recordAudit } from '@/lib/integrity';
import { logger } from '@/lib/logger';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, KeyboardAvoidingView, Modal, Platform, TextInput } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { ensureAutoSlots, markAutoSlotDateCleared } from '@/lib/autoSchedule';
import {
  autoGenerateMarkerKey,
  isBookedSlot,
  validateCustomSlot,
} from '@/lib/peerScheduleSafety';
import { filterVisibleScheduleSlots, formatSlotTime, isBookableDate } from '@/lib/bookingSlots';
import { validateTimeOfDay } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { BackButton } from '@/components/BackButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { AutoRetry } from '@/components/AutoRetry';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

interface TimeSlot {
  id?: string;
  peer_id?: string;
  date: string;
  start_time: string;
  end_time: string;
  is_available: boolean;
  is_booked?: boolean | null;
  booked_by?: string | null;
  peer_name?: string;
  peer_registration_number?: number;
}

const DEFAULT_SLOTS = [
  { start: '09:00:00', end: '09:50:00' },
  { start: '10:00:00', end: '10:50:00' },
  { start: '11:00:00', end: '11:50:00' },
  { start: '12:00:00', end: '12:50:00' },
  { start: '14:00:00', end: '14:50:00' },
  { start: '15:00:00', end: '15:50:00' },
];

const generateDefaultSlots = (date: Date): TimeSlot[] => {
  const dateString = formatDateToLocalString(date);
  return DEFAULT_SLOTS.map(slot => ({
    date: dateString,
    start_time: slot.start,
    end_time: slot.end,
    is_available: true,
  }));
};

const formatDateToLocalString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export default function PeerSchedule() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();

  const {session } = useAuth();
  const {data: profile} = useProfile(session?.user.id);
  const isPeer = profile?.type === 'PEER';

  // Peer-only route: non-peers who open it directly go home, and no
  // schedule data is loaded for them. profile is undefined while
  // loading, so only redirect on a real (loaded) profile answer.
  useEffect(() => {
    if (session?.user.id && profile !== undefined && !isPeer) {
      router.replace('/student/student-home' as never);
    }
  }, [session?.user.id, profile, isPeer, router]);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 8000);
    return () => clearTimeout(timer);
  }, []);
  // Legacy slots may carry only peer_id or only the registration
  // number; match either so the peer always sees their own slots.
  const ownerFilter = profile?.registration_number
    ? `peer_id.eq.${profile.id},peer_registration_number.eq.${profile.registration_number}`
    : `peer_id.eq.${profile?.id}`;
  // A ref locks writes synchronously, before React can commit loading state.
  const slotMutationInFlight = useRef(false);
  // Only the latest month/date load may publish: a slow response for
  // a previously viewed month/date must not overwrite the current one.
  const scheduleLoadSeq = useRef(0);
  const scheduleInFlightRef = useRef(false);
  const schedulePendingRef = useRef(false);
  const slotLoadSeq = useRef(0);
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [customSlotModalVisible, setCustomSlotModalVisible] = useState(false);
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [allSchedules, setAllSchedules] = useState<Map<string, TimeSlot[]>>(new Map());
  const [customSlot, setCustomSlot] = useState({
    startHour: '',
    startMinute: '',
    endHour: '',
    endMinute: '',
  });


  // Sirf data laao, state yahan mat badlo: effect apne async hisse
  // me result lagata hai, baaki caller loadAllSchedules se.
  const fetchAllSchedules = useCallback(async (): Promise<
    { scheduleMap: Map<string, TimeSlot[]> } | { failed: true } | null
  > => {
    if (!profile) return null;
    const requestSeq = ++scheduleLoadSeq.current;

    try {
      const startOfMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1);
      const endOfMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0);

      const { data, error } = await supabase
        .from('student_schedule')
        .select('*')
        .or(ownerFilter)
        .gte('date', formatDateToLocalString(startOfMonth))
        .lte('date', formatDateToLocalString(endOfMonth))
        .order('start_time', { ascending: true });

      if (error) throw error;
      if (scheduleLoadSeq.current !== requestSeq) return null;

      const scheduleMap = new Map<string, TimeSlot[]>();
      // Purane account ke legacy 8 AM / Sunday / past slot kabhi
      // na dikhen; sab slot 9:00 AM se (Varun, 29 Dec 2026).
      filterVisibleScheduleSlots(data ?? []).forEach(slot => {
        const dateKey = slot.date;
        if (!scheduleMap.has(dateKey)) {
          scheduleMap.set(dateKey, []);
        }
        scheduleMap.get(dateKey)?.push(slot);
      });

      return { scheduleMap };
    } catch (error) {
      logger.error('Error loading schedules:', error);
      return scheduleLoadSeq.current === requestSeq ? { failed: true } : null;
    }
  }, [profile, currentMonth, ownerFilter]);

  const loadAllSchedules = useCallback(async () => {
    // Ek samay par ek hi load: auto-slot, realtime aur mahina
    // badalna ek saath teen load chala dete the.
    if (scheduleInFlightRef.current) { schedulePendingRef.current = true; return; }
    scheduleInFlightRef.current = true;
    try {
      const result = await fetchAllSchedules();
      if (!result) return;
      if ('failed' in result) {
        setLoadError(true);
      } else {
        setAllSchedules(result.scheduleMap);
        setLoadError(false);
      }
    } finally {
      scheduleInFlightRef.current = false;
      // Beech mein aaya load chhoota nahi: ek baar phir chalao.
      if (schedulePendingRef.current) {
        schedulePendingRef.current = false;
        void loadAllSchedules();
      }
    }
  }, [fetchAllSchedules]);

  useEffect(() => {
    if (isPeer && profile?.id) {
      // Default slots for the next 30 days, then show them.
      void ensureAutoSlots(profile).then(() => loadAllSchedules());
      void (async () => {
        const result = await fetchAllSchedules();
        if (!result) return;
        if ('failed' in result) {
          setLoadError(true);
        } else {
          setAllSchedules(result.scheduleMap);
          setLoadError(false);
        }
      })();

      // Real-time subscription helper se: channel band ho to
      // backoff resubscribe, SUBSCRIBED par catch-up pehle jaisa.
      const stopRealtime = subscribeWithResubscribe(
        () => supabase
        .channel(uniqueChannelName(`peer_schedule_${profile.id}`))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'student_schedule', filter: `peer_id=eq.${profile.id}` },
          () => { loadAllSchedules(); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'student_schedule', filter: `peer_registration_number=eq.${profile.registration_number ?? -1}` },
          () => { loadAllSchedules(); }),
        (channel) => supabase.removeChannel(channel),
        (status) => {
          if (status === 'SUBSCRIBED') loadAllSchedules();
        },
      );

      return () => {
        stopRealtime();
      };
    }
  }, [currentMonth, profile, isPeer, loadAllSchedules, fetchAllSchedules]);

  const loadSlotsForDate = async (date: Date) => {
    if (!profile) return;
    const requestSeq = ++slotLoadSeq.current;

    setLoading(true);
    try {
      const dateString = formatDateToLocalString(date);
      const { data, error } = await supabase
        .from('student_schedule')
        .select('*')
        .or(ownerFilter)
        .eq('date', dateString)
        .order('start_time', { ascending: true });

      if (error) throw error;
      if (slotLoadSeq.current !== requestSeq) return;
      setSlots(filterVisibleScheduleSlots(data || []));
    } catch (error) {
      if (slotLoadSeq.current !== requestSeq) return;
      logger.error('Error loading slots:', error);
      Alert.alert('Error', 'Failed to load time slots.');
    } finally {
      if (slotLoadSeq.current === requestSeq) setLoading(false);
    }
  };

  const handleDatePress = async (date: Date) => {
    setSelectedDate(date);
    await loadSlotsForDate(date);
  };

  // Deleting slots opts the month out of auto-generation for good.
  const markAutoGenerateOptOut = async (date: Date) => {
    if (profile?.id) await markAutoSlotDateCleared(profile.id, formatDateToLocalString(date));
    if (!profile?.registration_number) return;
    try {
      await AsyncStorage.setItem(
        autoGenerateMarkerKey(
          profile.registration_number, date.getFullYear(), date.getMonth()),
        'opted-out',
      );
    } catch {
      // Best effort; the generated/seen marker normally already exists.
    }
  };

  const handleAddCustomSlot = async () => {
    if (!selectedDate || !profile) return;

    const { startHour, startMinute, endHour, endMinute } = customSlot;

    if (!startHour || !startMinute || !endHour || !endMinute) {
      Alert.alert('Error', 'Please fill in all time fields.');
      return;
    }

    // Empty/text/out-of-range hour or minute stops here with a
    // clear message before the overlap/past check below.
    const startCheck = validateTimeOfDay(startHour, startMinute);
    const endCheck = validateTimeOfDay(endHour, endMinute);
    if (!startCheck.ok) { Alert.alert('Invalid Input', startCheck.error); return; }
    if (!endCheck.ok) { Alert.alert('Invalid Input', endCheck.error); return; }
    const pad = (part: number) => String(part).padStart(2, '0');
    const startTime = `${pad(startCheck.hour)}:${pad(startCheck.minute)}:00`;
    const endTime = `${pad(endCheck.hour)}:${pad(endCheck.minute)}:00`;

    // Overlap + past-time check against this date's existing slots.
    const dateString = formatDateToLocalString(selectedDate);
    const validationError = validateCustomSlot({
      date: dateString,
      start_time: startTime,
      end_time: endTime,
      existingSlots: slots.filter(slot => slot.date === dateString),
    });
    if (validationError) {
      Alert.alert('Invalid Slot', validationError);
      return;
    }

    Alert.alert(
      'Add Custom Slot',
      `Add slot from ${formatSlotTime(startTime)} to ${formatSlotTime(endTime)}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Add',
          onPress: async () => {
            if (slotMutationInFlight.current) return;
            slotMutationInFlight.current = true;
            setLoading(true);
            try {
              const dateString = formatDateToLocalString(selectedDate);
              // Fresh re-read: the on-screen list may be stale, and a
              // slot added meanwhile must block an overlapping insert.
              const { data: freshSlots, error: freshError } = await supabase
                .from('student_schedule')
                .select('start_time, end_time')
                .or(ownerFilter)
                .eq('date', dateString);
              if (freshError) throw freshError;
              const freshValidation = validateCustomSlot({
                date: dateString, start_time: startTime, end_time: endTime,
                existingSlots: freshSlots || [],
              });
              if (freshValidation) { Alert.alert('Invalid Slot', freshValidation); return; }
              const { error } = await supabase
                .from('student_schedule')
                .insert({
                  peer_id: profile.id,
                  peer_name: profile.name,
                  peer_registration_number: profile.registration_number,
                  date: dateString,
                  start_time: startTime,
                  end_time: endTime,
                  is_available: true,
                  is_booked: false,
                });

              if (error) throw error;

              Alert.alert('Success', 'Custom slot added successfully!'); void recordAudit('calendar.update', 'schedule', null, {});
              setCustomSlotModalVisible(false);
              setCustomSlot({ startHour: '', startMinute: '', endHour: '', endMinute: '' });
              await loadSlotsForDate(selectedDate);
              await loadAllSchedules();
            } catch (error) {
              logger.error('Error adding custom slot:', error);
              Alert.alert('Error', 'Failed to add custom slot.');
            } finally {
              slotMutationInFlight.current = false;
              setLoading(false);
            }
          }
        }
      ]
    );
  };

  const handleAddDefaultSlots = async () => {
    if (!selectedDate || !profile) return;
    if (!isBookableDate(formatDateToLocalString(selectedDate))) {
      Alert.alert('Invalid Date', 'Slots cannot be added on a past date or a Sunday.');
      return;
    }

    Alert.alert(
      'Add Default Slots',
      'Add default time slots (9AM-3:50PM)?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Add',
          onPress: async () => {
            if (slotMutationInFlight.current) return;
            slotMutationInFlight.current = true;
            setLoading(true);
            try {
              const dateString = formatDateToLocalString(selectedDate);

              // Re-read existing slots: local state may be stale, and
              // a custom slot (e.g. 9:30-10:20) must block overlapping
              // defaults, not only exact duplicates. Past times (or a
              // past date) never get a default slot either.
              const { data: existingSlots, error: fetchError } = await supabase
                .from('student_schedule')
                .select('start_time, end_time')
                .or(ownerFilter)
                .eq('date', dateString);
              if (fetchError) throw fetchError;

              const slotsToAdd = generateDefaultSlots(selectedDate)
                .filter(slot => validateCustomSlot({
                  date: dateString,
                  start_time: slot.start_time,
                  end_time: slot.end_time,
                  existingSlots: existingSlots || [],
                }) === null)
                .map(slot => ({
                  ...slot,
                  peer_registration_number: profile.registration_number,
                  peer_name: profile.name,
                  peer_id: profile.id,
                  is_booked: false,
                }));

              if (slotsToAdd.length === 0) {
                Alert.alert('Info', 'No default slots can be added for this date. They may already exist, overlap existing slots, or the time may have passed.');
                setLoading(false);
                return;
              }

              const { error } = await supabase
                .from('student_schedule')
                .insert(slotsToAdd);

              if (error) throw error;

              Alert.alert('Success', `${slotsToAdd.length} default slot(s) added successfully!`); void recordAudit('calendar.update', 'schedule', null, {});
              await loadSlotsForDate(selectedDate);
              await loadAllSchedules();
            } catch (error) {
              logger.error('Error adding default slots:', error);
              Alert.alert('Error', 'Failed to add default slots.');
            } finally {
              slotMutationInFlight.current = false;
              setLoading(false);
            }
          }
        }
      ]
    );
  };

  const handleDeleteSlot = async (slot: TimeSlot) => {
    if (!slot.id) return;
    if (isBookedSlot(slot)) {
      Alert.alert(
        'Slot Booked',
        'This slot is booked by a student and cannot be deleted. Reject or complete the session first.',
      );
      return;
    }
    const slotId = slot.id;
    Alert.alert(
      'Delete Slot',
      'Are you sure you want to delete this time slot?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            if (slotMutationInFlight.current) return;
            slotMutationInFlight.current = true;
            setLoading(true);
            try {
              // Conditional delete: a slot booked in the meantime (race)
              // must not be removed from under the student.
              const { data: deleted, error } = await supabase
                .from('student_schedule')
                .delete()
                .eq('id', slotId)
                .or(ownerFilter)
                .not('is_booked', 'is', true)
                .is('booked_by', null)
                .select('id')
                .maybeSingle();

              if (error || !deleted) {
                logger.error('Error deleting slot:', error);
                Alert.alert(
                  'Slot Not Deleted',
                  'This slot may have just been booked. Refresh and try again.',
                );
                if (selectedDate) await loadSlotsForDate(selectedDate);
              } else {
                if (selectedDate) await markAutoGenerateOptOut(selectedDate);
                Alert.alert('Success', 'Slot deleted successfully!'); void recordAudit('calendar.update', 'schedule', null, {});
                if (selectedDate) {
                  await loadSlotsForDate(selectedDate);
                  await loadAllSchedules();
                }
              }
            } catch (error) {
              logger.error('Error:', error);
              Alert.alert('Error', 'An error occurred while deleting slot.');
            } finally {
              slotMutationInFlight.current = false;
              setLoading(false);
            }
          }
        }
      ]
    );
  };

  const handleDeleteAllSlots = async () => {
    if (!selectedDate) return;
    const bookedCount = slots.filter(isBookedSlot).length;
    if (bookedCount > 0 && bookedCount === slots.length) {
      Alert.alert(
        'Slots Booked',
        'All slots on this date are booked and cannot be deleted.',
      );
      return;
    }

    Alert.alert(
      'Delete All Slots',
      bookedCount > 0
        ? `Delete the available time slots for ${selectedDate.toLocaleDateString()}? ${bookedCount} booked slot(s) will be kept.`
        : `Delete all time slots for ${selectedDate.toLocaleDateString()}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete All',
          style: 'destructive',
          onPress: async () => {
            if (slotMutationInFlight.current) return;
            slotMutationInFlight.current = true;
            setLoading(true);
            try {
              const dateString = formatDateToLocalString(selectedDate);
              // Booked slots are never deleted, even in delete-all.
              const { data: deletedRows, error } = await supabase
                .from('student_schedule')
                .delete()
                .or(ownerFilter)
                .eq('date', dateString)
                .not('is_booked', 'is', true)
                .is('booked_by', null)
                .select('id');

              if (error || !deletedRows?.length) {
                logger.error('Error deleting slots:', error);
                Alert.alert('Error', 'Failed to delete slots.');
              } else {
                await markAutoGenerateOptOut(selectedDate);
                Alert.alert('Success', bookedCount > 0
                  ? 'Available slots deleted. Booked slots were kept.'
                  : 'All slots deleted successfully!'); void recordAudit('calendar.update', 'schedule', null, {});
                await loadSlotsForDate(selectedDate);
                await loadAllSchedules();
              }
            } catch (error) {
              logger.error('Error:', error);
              Alert.alert('Error', 'An error occurred while deleting slots.');
            } finally {
              slotMutationInFlight.current = false;
              setLoading(false);
            }
          }
        }
      ]
    );
  };

  // Safe on legacy rows with null/garbage times (a throw here used to
  // unmount the whole screen to black on date select).
  const formatTime = formatSlotTime;

  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay();

    const days: (Date | null)[] = [];

    // Add empty slots for days before the first day of the month
    for (let i = 0; i < startingDayOfWeek; i++) {
      days.push(null);
    }

    // Add all days of the month
    for (let i = 1; i <= daysInMonth; i++) {
      days.push(new Date(year, month, i));
    }

    return days;
  };

  const isToday = (date: Date) => {
    const today = new Date();
    return date.toDateString() === today.toDateString();
  };

  const hasSchedule = (date: Date) => {
    const dateString = formatDateToLocalString(date);
    return allSchedules.has(dateString) && (allSchedules.get(dateString)?.length || 0) > 0;
  };

  const renderCalendar = () => {
    const days = getDaysInMonth(currentMonth);
    const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    return (
      <View style={styles.calendar}>
        {/* Month Header */}
        <View style={styles.monthHeader}>
          <TouchableOpacity
            onPress={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1))}
            style={styles.monthButton}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
          >
            <Ionicons name="chevron-back" size={24} color={'#5B4BC4'} />
          </TouchableOpacity>
          <Text style={[styles.monthText, { flexShrink: 1, textAlign: 'center' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>
            {currentMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
          </Text>
          <TouchableOpacity
            onPress={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1))}
            style={styles.monthButton}
            accessibilityRole="button"
            accessibilityLabel="Next month"
          >
            <Ionicons name="chevron-forward" size={24} color={'#5B4BC4'} />
          </TouchableOpacity>
        </View>

        {/* Week Days */}
        <View style={styles.weekDays}>
          {weekDays.map(day => (
            <View key={day} style={styles.weekDayCell}>
              <Text style={[styles.weekDayText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{day}</Text>
            </View>
          ))}
        </View>

        {/* Calendar Days */}
        <View style={styles.daysGrid}>
          {days.map((day, index) => {
            // Pichhli date aur Sunday select hi nahi hoti.
            const blocked = !!day && !isBookableDate(formatDateToLocalString(day));
            return (
            <TouchableOpacity
              key={index}
              style={[
                styles.dayCell,
                !day && styles.emptyCell,
                blocked && styles.blockedCell,
                day && !blocked && isToday(day) && styles.todayCell,
                day && !blocked && hasSchedule(day) && styles.scheduledCell
              ]}
              onPress={() => day && !blocked && handleDatePress(day)}
              disabled={!day || blocked}
              accessibilityRole="button"
              accessibilityLabel={day ? day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) : undefined}
              accessibilityState={{ disabled: !day || blocked, selected: Boolean(day && selectedDate && day.toDateString() === selectedDate.toDateString()) }}
            >
              {day && (
                <>
                  <Text style={[
                    styles.dayText,
                    blocked && styles.blockedText,
                    isToday(day) && styles.todayText,
                    !blocked && hasSchedule(day) && styles.scheduledText
                  , { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                    {day.getDate()}
                  </Text>
                  {!blocked && hasSchedule(day) && <View style={styles.scheduleDot} />}
                </>
              )}
            </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  };

  const renderCustomSlotModal = () => (
    <Modal statusBarTranslucent navigationBarTranslucent
      visible={customSlotModalVisible}
      animationType="fade"
      transparent={true}
      onRequestClose={() => setCustomSlotModalVisible(false)}
    >
      <KeyboardAvoidingView style={[styles.modalOverlay, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.customSlotModal}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Add Custom Time Slot</Text>
            <TouchableOpacity onPress={() => setCustomSlotModalVisible(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Close custom slot form">
              <Ionicons name="close" size={28} color={'#171233'} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.customSlotForm} keyboardShouldPersistTaps="handled">
            {/* Start Time */}
            <Text style={[styles.formLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Start Time</Text>
            <View style={styles.timeInputRow}>
              <TextInput
                style={styles.timeInput}
                value={customSlot.startHour}
                onChangeText={(text) => {
                  const num = text.replace(/[^0-9]/g, '');
                  if (num === '') {
                    setCustomSlot({ ...customSlot, startHour: '' });
                  } else if (parseInt(num) >= 0 && parseInt(num) <= 23) {
                    setCustomSlot({ ...customSlot, startHour: num });
                  }
                }}
                keyboardType="numeric"
                maxLength={2}
                placeholder="HH"
                accessibilityLabel="Start hour"
              />
              <Text style={[styles.timeSeparator, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>:</Text>
              <TextInput
                style={styles.timeInput}
                value={customSlot.startMinute}
                onChangeText={(text) => {
                  const num = text.replace(/[^0-9]/g, '');
                  if (num === '') {
                    setCustomSlot({ ...customSlot, startMinute: '' });
                  } else if (parseInt(num) >= 0 && parseInt(num) <= 59) {
                    setCustomSlot({ ...customSlot, startMinute: num });
                  }
                }}
                keyboardType="numeric"
                maxLength={2}
                placeholder="MM"
                accessibilityLabel="Start minute"
              />
            </View>

            {/* End Time */}
            <Text style={[styles.formLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>End Time</Text>
            <View style={styles.timeInputRow}>
              <TextInput
                style={styles.timeInput}
                value={customSlot.endHour}
                onChangeText={(text) => {
                  const num = text.replace(/[^0-9]/g, '');
                  if (num === '') {
                    setCustomSlot({ ...customSlot, endHour: '' });
                  } else if (parseInt(num) >= 0 && parseInt(num) <= 23) {
                    setCustomSlot({ ...customSlot, endHour: num });
                  }
                }}
                keyboardType="numeric"
                maxLength={2}
                placeholder="HH"
                accessibilityLabel="End hour"
              />
              <Text style={[styles.timeSeparator, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>:</Text>
              <TextInput
                style={styles.timeInput}
                value={customSlot.endMinute}
                onChangeText={(text) => {
                  const num = text.replace(/[^0-9]/g, '');
                  if (num === '') {
                    setCustomSlot({ ...customSlot, endMinute: '' });
                  } else if (parseInt(num) >= 0 && parseInt(num) <= 59) {
                    setCustomSlot({ ...customSlot, endMinute: num });
                  }
                }}
                keyboardType="numeric"
                maxLength={2}
                placeholder="MM"
                accessibilityLabel="End minute"
              />
            </View>

            <Text style={styles.timePreview}>
              Slot: {customSlot.startHour.padStart(2, '0')}:{customSlot.startMinute.padStart(2, '0')} - {customSlot.endHour.padStart(2, '0')}:{customSlot.endMinute.padStart(2, '0')}
            </Text>

            <TouchableOpacity
              style={[styles.addCustomSlotButton, loading && { opacity: 0.6 }]}
              onPress={handleAddCustomSlot}
              disabled={loading}
            >
              {loading ? (
              <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Saving...</Text>
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={20} color="#fff" />
                  <Text style={[styles.actionBtnText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Add Slot</Text>
                </>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );

  if (!isPeer) {
    return (
      <View style={[styles.container, { alignItems: 'center', justifyContent: 'center', padding: 24 }]}>
        {waited ? (
          <>
            <Text style={{ color: '#171233', fontSize: 16, textAlign: 'center' }}>
              We could not load your schedule. Please check your connection.
            </Text>
            <TouchableOpacity onPress={() => router.replace('/student/student-home' as never)}
              accessibilityRole="button" accessibilityLabel="Go to Home"
              style={{ backgroundColor: '#5B4BC4', paddingVertical: 12, paddingHorizontal: 28, borderRadius: 25, minHeight: 44, justifyContent: 'center', marginTop: 16 }}>
              <Text style={{ color: '#FFFFFF', fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Go to Home</Text>
            </TouchableOpacity>
          </>
        ) : (
          null
        )}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {/* Header */}
      <ScreenHeader title="My Schedule" icon="calendar-outline" subtitle={profile?.name} left={<BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />} />

      {/* Content */}
      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {/* Info Card */}
        <View style={styles.infoCard}>
          <Ionicons name="information-circle" size={24} color={'#5B4BC4'} />
          <View style={styles.infoTextContainer}>
            <Text style={[styles.infoTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Schedule Management</Text>
            <Text style={styles.infoText}>
              Tap a date to manage its slots. Default slots are added for the next 30 days; deleted slots stay deleted.
            </Text>
          </View>
        </View>

        {loadError && (
          <View style={[styles.infoCard, { marginTop: 12 }]}>
            <Ionicons name="wifi-outline" size={24} color={'#5B4BC4'} />
            <View style={styles.infoTextContainer}>
              <Text style={[styles.infoTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Could Not Load Schedule</Text>
              <Text style={styles.infoText}>Check your connection and try again.</Text>
              <AutoRetry onRetry={() => { void loadAllSchedules(); if (selectedDate) void loadSlotsForDate(selectedDate); }} />
            </View>
          </View>
        )}

        {/* Calendar */}
        {renderCalendar()}

        {/* Legend */}
        <View style={styles.legend}>
          <View style={styles.legendItems}>
            <View style={styles.legendItem}>
              <View style={[styles.legendBox, { backgroundColor: '#5B4BC4' + '20' }]} />
              <Text style={[styles.legendText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Today</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendBox, { backgroundColor: '#D4ECD5' }]} />
              <Text style={[styles.legendText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Has Schedule</Text>
            </View>
          </View>
        </View>

        {/* Selected Date Schedule */}
        {selectedDate && (
          <View style={styles.scheduleSection}>
            <View style={styles.scheduleSectionHeader}>
              <View>
                <Text style={[styles.scheduleSectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {selectedDate.toLocaleDateString('en-US', {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric'
                  })}
                </Text>
                <Text style={[styles.scheduleSectionSubtitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {slots.length} slot{slots.length !== 1 ? 's' : ''} scheduled
                </Text>
              </View>
            </View>

            {/* Action Buttons */}
            <View style={styles.actionButtonsRow}>
              <TouchableOpacity
                style={[styles.actionBtn, styles.addDefaultBtn, loading && { opacity: 0.6 }]}
                onPress={handleAddDefaultSlots}
                disabled={loading}
              >
                <Ionicons name="calendar" size={18} color="#fff" />
                <Text style={[styles.actionBtnText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Add Default</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, styles.addCustomBtn, loading && { opacity: 0.6 }]}
                onPress={() => setCustomSlotModalVisible(true)}
                disabled={loading}
              >
                <Ionicons name="add-circle" size={18} color="#fff" />
                <Text style={[styles.actionBtnText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Custom Slot</Text>
              </TouchableOpacity>

              {slots.length > 0 && (
                <TouchableOpacity
                  style={[styles.actionBtn, styles.deleteAllBtn, loading && { opacity: 0.6 }]}
                  onPress={handleDeleteAllSlots}
                  disabled={loading}
                >
                  <Ionicons name="trash" size={18} color="#fff" />
                  <Text style={[styles.actionBtnText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Delete All</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Slots List */}
            {loading ? (
              null
            ) : slots.length === 0 ? (
              <View style={styles.emptySlots}>
                <Ionicons name="calendar-outline" size={50} color={'#6E6A85'} />
                <Text style={[styles.emptySlotsText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No time slots scheduled</Text>
                <Text style={styles.emptySlotsHint}>Add default slots or create a custom time slot</Text>
              </View>
            ) : (
              <View style={styles.slotsList}>
                {slots.map((slot, index) => (
                  <View key={slot.id || index} style={styles.slotCard}>
                    <View style={styles.slotInfo}>
                      <View style={styles.slotTimeContainer}>
                        <Ionicons name="time-outline" size={20} color={'#5B4BC4'} />
                        <Text style={[styles.slotTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                          {formatTime(slot.start_time)} - {formatTime(slot.end_time)}
                        </Text>
                      </View>
                      <View style={[
                        styles.slotStatus,
                        { backgroundColor: isBookedSlot(slot) ? '#FBDCE6' : slot.is_available === false ? '#F1E7FA' : '#D4ECD5' }
                      ]}>
                        <Text style={[styles.slotStatusText, { color: '#171233' }]}>
                          <Ionicons name={isBookedSlot(slot) ? 'close' : slot.is_available === false ? 'remove' : 'checkmark'} size={13} color="#171233" /> {isBookedSlot(slot) ? 'Booked' : slot.is_available === false ? 'Unavailable' : 'Available'}
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      style={[styles.deleteSlotBtn, (loading || !slot.id || isBookedSlot(slot)) && { opacity: 0.4 }]}
                      onPress={() => handleDeleteSlot(slot)}
                      disabled={loading || !slot.id}
                      accessibilityRole="button"
                      accessibilityLabel={isBookedSlot(slot)
                        ? `Booked slot ${formatTime(slot.start_time)} to ${formatTime(slot.end_time)} cannot be deleted`
                        : `Delete slot ${formatTime(slot.start_time)} to ${formatTime(slot.end_time)}`}
                      accessibilityState={{ disabled: loading || !slot.id }}
                    >
                      <Ionicons name="trash-outline" size={22} color="#7A68C8" />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* Custom Slot Modal */}
      {renderCustomSlotModal()}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  header: {
    backgroundColor: 'transparent',
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 0,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0,
    shadowRadius: 3.84,
  },
  backButton: {
    marginRight: 15,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F7F0FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerContent: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 2,
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#4B4560',
    opacity: 0.9,
  },
  content: {
    flex: 1,
    padding: 15,
  },
  infoCard: {
    backgroundColor: '#F7F0FE',
    borderRadius: 20,
    padding: 15,
    marginBottom: 20,
    flexDirection: 'row',
    alignItems: 'flex-start',
    elevation: 2,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  infoTextContainer: {
    flex: 1,
    marginLeft: 12,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#171233',
    marginBottom: 4,
  },
  infoText: {
    fontSize: 14,
    color: '#4B4560',
    lineHeight: 20,
  },
  calendar: {
    backgroundColor: '#F7F0FE',
    borderRadius: 20,
    padding: 15,
    marginBottom: 20,
    elevation: 2,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  monthButton: {
    padding: 5,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
  },
  weekDays: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  weekDayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
  },
  weekDayText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B4560',
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: `${100 / 7}%`,
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 5,
    position: 'relative',
  },
  emptyCell: {
    opacity: 0,
  },
  blockedCell: {
    opacity: 0.35,
  },
  blockedText: {
    color: '#8A84A3',
  },
  todayCell: {
    backgroundColor: '#5B4BC4' + '20',
    borderRadius: 16,
  },
  scheduledCell: {
    backgroundColor: '#D4ECD5',
    borderRadius: 16,
  },
  dayText: {
    fontSize: 16,
    color: '#171233',
  },
  todayText: {
    color: '#5B4BC4',
    fontWeight: 'bold',
  },
  scheduledText: {
    color: '#7FB894',
    fontWeight: '600',
  },
  scheduleDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#7FB894',
    position: 'absolute',
    bottom: 5,
  },
  legend: {
    backgroundColor: '#F7F0FE',
    borderRadius: 20,
    padding: 15,
    marginBottom: 20,
  },
  legendItems: {
    flexDirection: 'row',
    gap: 20,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  legendBox: {
    width: 24,
    height: 24,
    borderRadius: 10,
  },
  legendText: {
    fontSize: 13,
    color: '#4B4560',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(23,18,51,0.45)',
    justifyContent: 'flex-end',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#E7E4FB',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    flex: 1,
  },
  actionBtn: {
    flex: 1,
    minHeight: 44,
    minWidth: 100,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    borderRadius: 20,
    gap: 8,
  },
  deleteAllBtn: {
    backgroundColor: '#7A68C8',
  },
  actionBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  loadingContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptySlots: {
    alignItems: 'center',
    padding: 40,
  },
  emptySlotsText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#4B4560',
    marginTop: 15,
  },
  emptySlotsHint: {
    fontSize: 14,
    color: '#4B4560',
    marginTop: 5,
    textAlign: 'center',
  },
  slotCard: {
    backgroundColor: '#EFE9FB',
    borderRadius: 20,
    padding: 15,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  slotInfo: {
    flex: 1,
    gap: 8,
  },
  slotTimeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  slotTime: {
    fontSize: 16,
    fontWeight: '600',
    color: '#171233',
  },
  slotStatus: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
  },
  slotStatusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  deleteSlotBtn: {
    padding: 8,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleSection: {
    backgroundColor: '#F7F0FE',
    borderRadius: 20,
    padding: 15,
    marginTop: 20,
  },
  scheduleSectionHeader: {
    marginBottom: 15,
  },
  scheduleSectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 4,
  },
  scheduleSectionSubtitle: {
    fontSize: 14,
    color: '#4B4560',
  },
  actionButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 15,
  },
  addDefaultBtn: {
    backgroundColor: '#5B4BC4',
  },
  addCustomBtn: {
    backgroundColor: '#8B7AC8',
  },
  loadingText: {
    textAlign: 'center',
    color: '#4B4560',
    fontSize: 14,
    padding: 20,
  },
  customSlotModal: {
    backgroundColor: '#F7F0FE',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '85%',
    width: '100%',
  },
  customSlotForm: {
    padding: 20,
  },
  formLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#171233',
    marginBottom: 10,
    marginTop: 15,
  },
  timeInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  timeInput: {
    backgroundColor: '#EFE9FB',
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 20,
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
    minWidth: 70,
    borderWidth: 1,
    borderColor: '#D9CFF5',
  },
  timeSeparator: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#171233',
  },
  timePreview: {
    textAlign: 'center',
    fontSize: 16,
    color: '#5B4BC4',
    fontWeight: '600',
    marginTop: 20,
    marginBottom: 10,
  },
  addCustomSlotButton: {
    backgroundColor: '#5B4BC4',
    borderRadius: 20,
    padding: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 20,
  },
  slotsList: {
    gap: 10,
  },
});
