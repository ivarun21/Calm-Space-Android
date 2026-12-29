import { topSafePadding } from '@/lib/topSafePadding';
import { recordAudit } from '@/lib/integrity';
import { logger } from '@/lib/logger';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState, useRef } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import { filterVisibleScheduleSlots, formatSlotTime, isBookableDate, isBookedSlot, localDateString, overlapsExistingSlot } from '@/lib/bookingSlots';
import { ensureAutoSlots, markAutoSlotDateCleared } from '@/lib/autoSchedule';
import { validateTimeOfDay } from '@/lib/validation';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { AutoRetry } from '@/components/AutoRetry';

interface TimeSlot {
  id?: string;
  expert_registration_number: number;
  expert_name: string;
  expert_id: string;
  date: string;
  start_time: string;
  end_time: string;
  is_available: boolean;
  is_booked?: boolean;
  booked_by?: string | null;
  created_at?: string;
}

// Generate default time slots from 9:00 AM to 3:50 PM (50-minute sessions)
const generateDefaultSlots = (): { start: string; end: string }[] => {
  const slots: { start: string; end: string }[] = [];
  // 9:00-9:50, 10:00-10:50, 11:00-11:50, 12:00-12:50, 2:00-2:50, 3:00-3:50
  const hours = [9, 10, 11, 12, 14, 15]; // Skip 13 (1:00 PM)

  hours.forEach(hour => {
    slots.push({
      start: `${hour.toString().padStart(2, '0')}:00:00`,
      end: `${hour.toString().padStart(2, '0')}:50:00`
    });
  });

  return slots;
};

const DEFAULT_SLOTS = generateDefaultSlots();

// Local YYYY-MM-DD (no UTC conversion, which shifts the calendar day in IST).
const formatDateToLocalString = localDateString;


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

const isPastSlotTime = (date: Date, hour: number, minute: number): boolean =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute).getTime() <= Date.now();

export default function ExpertSchedulePage() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const {session} = useAuth();
  const {data: profile, isLoading: profileLoading} = useProfile(session?.user.id);
  const profileId = profile?.id;
  const profileName = profile?.name;
  const profileType = profile?.type;
  const registrationNumber = profile?.registration_number;
  const [loadError, setLoadError] = useState(false);
  const selectedDateRef = useRef<Date | null>(null);
  const ensuredForRef = useRef<string | null>(null);

  const [currentMonth, setCurrentMonth] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [customSlotModalVisible, setCustomSlotModalVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  // A ref locks writes synchronously, before React can commit loading state.
  const slotMutationInFlight = useRef(false);
  // Only the latest month/date load may publish (peer pattern): a
  // slow response for a previously viewed month/date must not
  // overwrite the current one.
  const scheduleLoadSeq = useRef(0);
  const slotLoadSeq = useRef(0);
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [allSchedules, setAllSchedules] = useState<Map<string, TimeSlot[]>>(() => new Map());
  const allSchedulesRef = useRef(allSchedules);
  allSchedulesRef.current = allSchedules;

  // Custom slot form
  const [customSlot, setCustomSlot] = useState({
    startHour: '09',
    startMinute: '00',
    endHour: '09',
    endMinute: '50'
  });

  // Legacy rows may carry only the registration number (student
  // booking matches both), so every own-slot read merges id + reg
  // rows and dedupes by id. Warna purana slot expert ko dikhta hi
  // nahi tha aur student use book kar sakta tha.
  const fetchOwnSlots = useCallback(async (
    expertId: string | undefined,
    expertReg: string | number | null | undefined,
    fromDate: string, toDate: string,
  ): Promise<TimeSlot[]> => {
    if (!expertId) return [];
    const queries = [
      supabase.from('expert_schedule').select('*')
        .eq('expert_id', expertId).gte('date', fromDate).lte('date', toDate),
    ];
    if (expertReg) {
      queries.push(
        supabase.from('expert_schedule').select('*')
          .eq('expert_registration_number', expertReg)
          .gte('date', fromDate).lte('date', toDate),
      );
    }
    const results = await Promise.all(queries);
    const failed = results.find((r) => r.error);
    if (failed?.error && results.every((r) => r.error)) throw failed.error;
    const byId = new Map<string, TimeSlot>();
    for (const result of results) {
      for (const row of (result.data ?? []) as TimeSlot[]) {
        byId.set(String(row.id ?? `${row.date}-${row.start_time}-${row.end_time}`), row);
      }
    }
    return [...byId.values()].sort((a, b) =>
      `${a.date}${a.start_time}`.localeCompare(`${b.date}${b.start_time}`));
  }, []);

  const loadAllSchedulesData = useCallback(async () => {
    const requestSeq = ++scheduleLoadSeq.current;
    try {
      const startOfMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1);
      const endOfMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0);

      const data = await fetchOwnSlots(
        profileId, registrationNumber,
        formatDateToLocalString(startOfMonth), formatDateToLocalString(endOfMonth));

      if (scheduleLoadSeq.current !== requestSeq) return { kind: 'stale' as const };
      const scheduleMap = new Map<string, TimeSlot[]>();
      // Purane account ke legacy 8 AM / Sunday / past slot kabhi
      // na dikhen; sab slot 9:00 AM se (Varun, 29 Dec 2026).
      filterVisibleScheduleSlots(data).forEach((slot: TimeSlot) => {
        const dateKey = slot.date;
        if (!scheduleMap.has(dateKey)) {
          scheduleMap.set(dateKey, []);
        }
        scheduleMap.get(dateKey)?.push(slot);
      });
      return { kind: 'ok' as const, requestSeq, scheduleMap };
    } catch (error) {
      if (scheduleLoadSeq.current !== requestSeq) return { kind: 'stale' as const };
      logger.error('Error loading schedules:', error);
      return { kind: 'error' as const, requestSeq };
    }
  }, [currentMonth, profileId, registrationNumber, fetchOwnSlots]);

  const applyAllSchedules = useCallback(
    (result: Awaited<ReturnType<typeof loadAllSchedulesData>>) => {
      if (result.kind === 'stale' || scheduleLoadSeq.current !== result.requestSeq) return;
      if (result.kind === 'ok') {
        setLoadError(false);
        setAllSchedules(result.scheduleMap);
      } else {
        setLoadError(true);
      }
    }, []);

  const loadAllSchedules = useCallback(async () => {
    applyAllSchedules(await loadAllSchedulesData());
  }, [loadAllSchedulesData, applyAllSchedules]);

  const loadSlotsData = useCallback(async (date: Date) => {
    const requestSeq = ++slotLoadSeq.current;
    try {
      const dateString = formatDateToLocalString(date);
      const data = await fetchOwnSlots(profileId, registrationNumber, dateString, dateString);

      if (slotLoadSeq.current !== requestSeq) return { kind: 'stale' as const };
      return { kind: 'ok' as const, requestSeq, data: filterVisibleScheduleSlots(data) };
    } catch (error) {
      if (slotLoadSeq.current !== requestSeq) return { kind: 'stale' as const };
      logger.error('Error loading slots:', error);
      return { kind: 'error' as const, requestSeq };
    }
  }, [profileId, registrationNumber, fetchOwnSlots]);

  const applySlots = useCallback((result: Awaited<ReturnType<typeof loadSlotsData>>) => {
    if (result.kind === 'stale' || slotLoadSeq.current !== result.requestSeq) return;
    if (result.kind === 'ok') {
      setLoadError(false);
      setSlots(result.data);
    } else {
      setLoadError(true);
    }
    setLoading(false);
  }, []);

  const loadSlotsForDate = useCallback(async (date: Date) => {
    // Mahine ka data pehle se hai to wahi turant dikhao, spinner
    // nahi; peeche fresh data aakar badal dega.
    const cached = allSchedulesRef.current.get(formatDateToLocalString(date));
    if (cached) { setSlots(cached); setLoading(false); }
    else setLoading(true);
    applySlots(await loadSlotsData(date));
  }, [loadSlotsData, applySlots]);


  useEffect(() => {
    if (!profileId) return;
    // Default slots for the next 30 days, ek baar per account;
    // deleted dates stay deleted. Month badalne par ensure dobara
    // nahi chalta, warna purana closure purana month likh deta tha.
    if (ensuredForRef.current !== profileId) {
      ensuredForRef.current = profileId;
      void ensureAutoSlots({
        id: profileId, name: profileName,
        registration_number: registrationNumber, type: profileType,
      }).then(() => loadAllSchedules());
    }
    void loadAllSchedulesData().then(applyAllSchedules);

    const stopRealtime = subscribeWithResubscribe(
      () => supabase
      .channel(uniqueChannelName(`expert_schedule_${profileId}`))
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'expert_schedule',
          filter: `expert_id=eq.${profileId}`,
        },
        () => {
          void loadAllSchedules();
          if (selectedDateRef.current) void loadSlotsForDate(selectedDateRef.current);
        }
      ),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        if (status === 'SUBSCRIBED') {
          void loadAllSchedules();
          if (selectedDateRef.current) void loadSlotsForDate(selectedDateRef.current);
        }
      },
    );

    return () => {
      stopRealtime();
    };
  }, [profileId, profileName, profileType, registrationNumber, currentMonth,
    loadAllSchedules, loadAllSchedulesData, applyAllSchedules, loadSlotsForDate]);

  const handleDatePress = async (date: Date) => {
    selectedDateRef.current = date;
    setSelectedDate(date);
    await loadSlotsForDate(date);
  };

  const handleAddCustomSlot = async () => {
    if (!selectedDate) return;

    // Validate inputs are not empty
    if (!customSlot.startHour || !customSlot.startMinute || !customSlot.endHour || !customSlot.endMinute) {
      Alert.alert('Invalid Input', 'Please fill in all time fields.');
      return;
    }

    // Text in a number field is stripped by onChangeText; anything
    // empty or out of range (hour 24+, minute 60+) stops here.
    const startCheck = validateTimeOfDay(customSlot.startHour, customSlot.startMinute);
    const endCheck = validateTimeOfDay(customSlot.endHour, customSlot.endMinute);
    if (!startCheck.ok) { Alert.alert('Invalid Input', startCheck.error); return; }
    if (!endCheck.ok) { Alert.alert('Invalid Input', endCheck.error); return; }
    const pad = (part: number) => String(part).padStart(2, '0');
    const startTime = `${pad(startCheck.hour)}:${pad(startCheck.minute)}:00`;
    const endTime = `${pad(endCheck.hour)}:${pad(endCheck.minute)}:00`;

    if (isPastSlotTime(selectedDate, startCheck.hour, startCheck.minute)) {
      Alert.alert('Invalid Time', 'This time has already passed. Choose a future time.');
      return;
    }
    if (selectedDate.getDay() === 0) {
      Alert.alert('Invalid Date', 'Sunday slots are not available. Choose another day.');
      return;
    }
    if (startTime < '09:00:00' || endTime > '16:00:00') {
      Alert.alert('Invalid Time', 'Slots are available from 9:00 AM to 4:00 PM only.');
      return;
    }

    // Validate time range
    if (startTime >= endTime) {
      Alert.alert('Invalid Time', 'End time must be after start time.');
      return;
    }

    // Check for duplicate or overlapping slots
    const dateString = formatDateToLocalString(selectedDate);
    const existingSlots = slots.filter(slot => slot.date === dateString);
    const isDuplicate = existingSlots.some(slot => 
      slot.start_time === startTime && slot.end_time === endTime
    );
    
    if (isDuplicate) {
      Alert.alert('Duplicate Slot', 'This exact time slot already exists for this date.');
      return;
    }

    // Check for overlapping slots
    const hasOverlap = existingSlots.some(slot => {
      const slotStart = slot.start_time;
      const slotEnd = slot.end_time;
      // Check if new slot overlaps with existing slot
      return (startTime < slotEnd && endTime > slotStart);
    });

    if (hasOverlap) {
      Alert.alert('Overlapping Slot', 'This time slot overlaps with an existing slot.');
      return;
    }

    Alert.alert(
      'Add Custom Slot',
      `Add slot from ${formatTime(startTime)} to ${formatTime(endTime)}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Add',
          onPress: async () => {
            if (slotMutationInFlight.current) return;
            slotMutationInFlight.current = true;
            setLoading(true);
            try {
              // Confirm ke samay fresh read: dusri device/booking se
              // slot badla ho to overlap wala custom slot na bane.
              const fresh = await fetchOwnSlots(profileId, registrationNumber, dateString, dateString);
              if (fresh.some(slot => startTime < slot.end_time && endTime > slot.start_time)) {
                Alert.alert('Overlapping Slot', 'This time now overlaps an existing slot. Please choose another time.');
                await loadSlotsForDate(selectedDate);
                return;
              }
              const slotToAdd = {
                expert_registration_number: profile?.registration_number,
                expert_name: profile?.name,
                expert_id: profile?.id,
                date: dateString,
                start_time: startTime,
                end_time: endTime,
                is_available: true
              };

              const { error } = await supabase
                .from('expert_schedule')
                .insert([slotToAdd]);

              if (error) {
                logger.error('Error adding custom slot:', error);
                Alert.alert('Error', 'Failed to add slot.');
              } else {
                Alert.alert('Success', 'Custom slot added successfully!'); void recordAudit('calendar.update', 'schedule', null, {});
                setCustomSlotModalVisible(false);
                await Promise.all([loadSlotsForDate(selectedDate), loadAllSchedules()]);
                // Reset form
                setCustomSlot({
                  startHour: '09',
                  startMinute: '00',
                  endHour: '09',
                  endMinute: '50'
                });
              }
            } catch (error) {
              logger.error('Error:', error);
              Alert.alert('Error', 'An error occurred while adding slot.');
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
    if (!selectedDate) return;
    if (!isBookableDate(formatDateToLocalString(selectedDate))) {
      Alert.alert('Invalid Date', 'Slots cannot be added on a past date or a Sunday.');
      return;
    }

    Alert.alert(
      'Add Default Slots',
      'Add all default time slots (9:00 AM - 3:50 PM) for this date?',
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

              // Re-read existing slots: local state may be stale, and a
              // custom slot (e.g. 9:30-10:20) must block overlapping
              // defaults, not only exact duplicates.
              const existingSlots = await fetchOwnSlots(profileId, registrationNumber, dateString, dateString);

              const now = Date.now();
              const slotsToAdd = DEFAULT_SLOTS
                // Past date, or a time today that has already
                // passed, never gets a default slot.
                .filter(defaultSlot => {
                  const [hour, minute] = defaultSlot.start.split(':').map(Number);
                  return new Date(selectedDate.getFullYear(), selectedDate.getMonth(),
                    selectedDate.getDate(), hour ?? 0, minute ?? 0).getTime() > now;
                })
                .filter(defaultSlot => !overlapsExistingSlot(
                  defaultSlot.start, defaultSlot.end, existingSlots || []))
                .map(slot => ({
                  expert_registration_number: profile?.registration_number,
                  expert_name: profile?.name,
                  expert_id: profile?.id,
                  date: dateString,
                  start_time: slot.start,
                  end_time: slot.end,
                  is_available: true
                }));

              if (slotsToAdd.length === 0) {
                Alert.alert('Info', 'No default slots can be added for this date. They may already exist, overlap existing slots, or the time may have passed.');
                return;
              }

              const { error } = await supabase
                .from('expert_schedule')
                .insert(slotsToAdd);

              if (error) {
                logger.error('Error adding slots:', error);
                Alert.alert('Error', 'Failed to add slots.');
              } else {
                const addedCount = slotsToAdd.length;
                const skippedCount = DEFAULT_SLOTS.length - addedCount;
                let message = `${addedCount} slot${addedCount !== 1 ? 's' : ''} added successfully!`;
                if (skippedCount > 0) {
                  message += ` (${skippedCount} slot${skippedCount !== 1 ? 's' : ''} skipped: already there, overlapping, or time passed)`;
                }
                Alert.alert('Success', message); void recordAudit('calendar.update', 'schedule', null, {});
                await Promise.all([loadSlotsForDate(selectedDate), loadAllSchedules()]);
              }
            } catch (error) {
              logger.error('Error:', error);
              Alert.alert('Error', 'An error occurred while adding slots.');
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
    // A booked slot backs a student's session request; deleting it would
    // orphan that booking. Reject/delete the request first to free it.
    if (isBookedSlot(slot)) {
      Alert.alert('Slot is booked', 'This slot has a booking and cannot be deleted. Reject or delete the session request first.');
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
              // Guard in the query too: the slot may have been booked
              // after this screen loaded.
              const { data: deleted, error } = await supabase
                .from('expert_schedule')
                .delete()
                .eq('id', slotId)
                .not('is_booked', 'is', true)
                .is('booked_by', null)
                .select('id');

              if (error) {
                logger.error('Error deleting slot:', error);
                Alert.alert('Error', 'Failed to delete slot.');
              } else if (!deleted?.length) {
                Alert.alert('Slot not deleted', 'This slot may have just been booked. Refresh and try again.');
                if (selectedDate) void loadSlotsForDate(selectedDate);
              } else {
                // Tombstone the whole date on ANY single delete (same
                // as the peer schedule): otherwise ensureAutoSlots
                // re-creates the deleted default on its next pass.
                if (profile?.id) {
                  await markAutoSlotDateCleared(profile.id, slot.date);
                }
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
    if (slots.length > 0 && bookedCount === slots.length) {
      Alert.alert('Slots are booked', 'All slots for this date have bookings and cannot be deleted.');
      return;
    }

    Alert.alert(
      'Delete All Slots',
      bookedCount > 0
        ? `Delete the unbooked time slots for ${selectedDate.toLocaleDateString()}? ${bookedCount} booked slot${bookedCount !== 1 ? 's' : ''} will be kept.`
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
              // Only unbooked slots are deleted; booked ones stay.
              // Loaded ids se delete: legacy reg-only rows bhi aati
              // hain, aur count sachha rehta hai.
              const unbookedIds = slots
                .filter(slot => !isBookedSlot(slot) && slot.id)
                .map(slot => slot.id as string);
              const { data: deleted, error } = unbookedIds.length === 0
                ? { data: [] as { id: string }[], error: null }
                : await supabase
                  .from('expert_schedule')
                  .delete()
                  .in('id', unbookedIds)
                  .not('is_booked', 'is', true)
                  .is('booked_by', null)
                  .select('id');

              if (error) {
                logger.error('Error deleting slots:', error);
                Alert.alert('Error', 'Failed to delete slots.');
              } else if (!deleted?.length) {
                Alert.alert('Slots not deleted', 'These slots may have just been booked. Refresh and try again.');
                await Promise.all([loadSlotsForDate(selectedDate), loadAllSchedules()]);
              } else {
                if (profile?.id) await markAutoSlotDateCleared(profile.id, dateString);
                Alert.alert(
                  'Success',
                  bookedCount > 0
                    ? `${deleted.length} unbooked slot(s) deleted. Booked slots were kept.`
                    : 'All slots deleted successfully!',
                );
                await Promise.all([loadSlotsForDate(selectedDate), loadAllSchedules()]);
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
            onPress={() => { selectedDateRef.current = null; setSelectedDate(null); setSlots([]); setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1)); }}
            style={styles.monthButton}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
          >
            <Ionicons name="chevron-back" size={24} color={'#5B4BC4'} />
          </TouchableOpacity>
          <Text style={styles.monthText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>
            {currentMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
          </Text>
          <TouchableOpacity
            onPress={() => { selectedDateRef.current = null; setSelectedDate(null); setSlots([]); setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1)); }}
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
                day && !blocked && hasSchedule(day) && styles.scheduledCell,
                day && selectedDate && day.toDateString() === selectedDate.toDateString() && styles.selectedCell
              ]}
              onPress={() => day && !blocked && handleDatePress(day)}
              disabled={!day || blocked}
              accessibilityRole="button"
              accessibilityLabel={day ? day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : undefined}
              accessibilityState={{ disabled: !day || blocked, selected: !!day && !!selectedDate && day.toDateString() === selectedDate.toDateString() }}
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
            <Text style={styles.modalTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Add Custom Time Slot</Text>
            <TouchableOpacity onPress={() => setCustomSlotModalVisible(false)} style={styles.closeButton} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={28} color="#171233" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.customSlotForm} contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
            {/* Start Time */}
            <Text style={[styles.formLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Start Time (24-hour)</Text>
            <View style={styles.timeInputRow}>
              <TextInput
                style={styles.timeInput}
                value={customSlot.startHour}
                accessibilityLabel="Start hour"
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
              />
              <Text style={[styles.timeSeparator, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>:</Text>
              <TextInput
                style={styles.timeInput}
                value={customSlot.startMinute}
                accessibilityLabel="Start minute"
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
              />
            </View>

            {/* End Time */}
            <Text style={[styles.formLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>End Time (24-hour)</Text>
            <View style={styles.timeInputRow}>
              <TextInput
                style={styles.timeInput}
                value={customSlot.endHour}
                accessibilityLabel="End hour"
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
              />
              <Text style={[styles.timeSeparator, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>:</Text>
              <TextInput
                style={styles.timeInput}
                value={customSlot.endMinute}
                accessibilityLabel="End minute"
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
              />
            </View>

            <Text style={styles.timePreview}>
              Slot: {formatTime(`${customSlot.startHour.padStart(2, '0')}:${customSlot.startMinute.padStart(2, '0')}:00`)} - {formatTime(`${customSlot.endHour.padStart(2, '0')}:${customSlot.endMinute.padStart(2, '0')}:00`)}
            </Text>

            <TouchableOpacity
              style={styles.addCustomSlotButton}
              onPress={handleAddCustomSlot}
              disabled={loading}
            >
              {loading ? (
              <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Saving...</Text>
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={20} color="#fff" />
                  <Text style={styles.actionBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Add Slot</Text>
                </>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );

  return (
    <View style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {/* Header */}
      <ScreenHeader title="My Schedule" icon="calendar-outline" subtitle={profile?.name} left={<BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" disabled={loading} />} />

      {/* Content */}
      <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {/* Info Card */}
        <View style={styles.infoCard}>
          <Ionicons name="information-circle" size={24} color={'#5B4BC4'} />
          <View style={styles.infoTextContainer}>
            <Text style={[styles.infoTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Schedule Management</Text>
            <Text style={styles.infoText}>
              Tap a date to manage its slots. Slots run from 9:00 AM to 4:00 PM, with no Sunday slots. Default slots are added for the next 30 days; deleted slots stay deleted.
            </Text>
          </View>
        </View>

        {!profile && (
          <View style={styles.infoCard}>
            <Ionicons name="person-outline" size={24} color={'#5B4BC4'} />
            <View style={styles.infoTextContainer}>
              {profileLoading ? (
                null
              ) : (
                <>
                  <Text style={[styles.infoTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Schedule unavailable</Text>
                  <Text style={styles.infoText}>Please sign in again and reopen My Schedule.</Text>
                </>
              )}
            </View>
          </View>
        )}
        {loadError && (
          <View style={styles.infoCard}>
            <Ionicons name="cloud-offline-outline" size={24} color={'#C2436B'} />
            <View style={styles.infoTextContainer}>
              <Text style={[styles.infoTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Slots could not be loaded</Text>
              <Text style={styles.infoText}>Check your connection, then tap Retry. Your slots are not deleted.</Text>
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
                <Text style={styles.scheduleSectionTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>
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
                style={[styles.actionBtn, styles.addDefaultBtn]}
                onPress={handleAddDefaultSlots}
                disabled={loading}
              >
                <Ionicons name="calendar" size={18} color="#fff" />
                <Text style={styles.actionBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Add Default</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, styles.addCustomBtn]}
                onPress={() => setCustomSlotModalVisible(true)}
                disabled={loading}
              >
                <Ionicons name="add-circle" size={18} color="#fff" />
                <Text style={styles.actionBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Custom Slot</Text>
              </TouchableOpacity>

              {slots.length > 0 && (
                <TouchableOpacity
                  style={[styles.actionBtn, styles.deleteAllBtn]}
                  onPress={handleDeleteAllSlots}
                  disabled={loading}
                >
                  <Ionicons name="trash" size={18} color="#fff" />
                  <Text style={styles.actionBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Delete All</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Slots List */}
            {loading ? (
              null
            ) : slots.length === 0 ? (
              <View style={styles.emptySlots}>
                <Ionicons name="calendar-outline" size={50} color="#D9CFF5" />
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
                      {(() => {
                        const booked = isBookedSlot(slot);
                        const unavailable = !booked && slot.is_available === false;
                        return (
                      <View style={[
                        styles.slotStatus,
                        { backgroundColor: booked || unavailable ? '#F1E7FA' : '#D4ECD5' }
                      ]}>
                        <Text style={[
                          styles.slotStatusText,
                          { color: booked || unavailable ? '#5B4BC4' : '#2F6B45' }
                        ]}>
                          <Ionicons name={booked || unavailable ? 'close' : 'checkmark'} size={13} color={booked || unavailable ? '#C2436B' : '#2F6B45'} /> {booked ? 'Booked' : unavailable ? 'Unavailable' : 'Available'}
                        </Text>
                      </View>
                        );
                      })()}
                    </View>
                    <TouchableOpacity
                      style={styles.deleteSlotBtn}
                      onPress={() => handleDeleteSlot(slot)}
                      disabled={loading}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete slot ${formatTime(slot.start_time)} to ${formatTime(slot.end_time)}`}
                      accessibilityState={{ disabled: loading }}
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
    marginRight: 7,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: '#F7F0FE',
  },
  closeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  headerContent: {
    flex: 1,
    minWidth: 0,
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
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthText: {
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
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
    minHeight: 44,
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
  selectedCell: {
    borderWidth: 2,
    borderColor: '#5B4BC4',
    borderRadius: 16,
  },
  scheduledText: {
    color: '#2F6B45',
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
  legendTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#171233',
    marginBottom: 10,
  },
  legendItems: {
    flexDirection: 'row',
    flexWrap: 'wrap',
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
  modalContent: {
    backgroundColor: '#F7F0FE',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    maxHeight: '80%',
    paddingBottom: 20,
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
  modalActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 15,
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    minWidth: 120,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    borderRadius: 20,
    gap: 8,
  },
  addBtn: {
    backgroundColor: '#5B4BC4',
  },
  deleteAllBtn: {
    backgroundColor: '#7A68C8',
  },
  actionBtnText: {
    flexShrink: 1,
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  slotsList: {
    flex: 1,
    padding: 15,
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
    minWidth: 0,
  },
  slotTime: {
    flexShrink: 1,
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
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  // Schedule section styles (inline slot display)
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
  // Custom slot modal styles
  customSlotModal: {
    backgroundColor: '#F7F0FE',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '85%',
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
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
    width: '100%',
    maxWidth: 320,
    alignSelf: 'center',
  },
  timeInput: {
    flex: 1,
    backgroundColor: '#EFE9FB',
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 12,
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
    minWidth: 64,
    maxWidth: 110,
    minHeight: 52,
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
    minHeight: 44,
    backgroundColor: '#5B4BC4',
    borderRadius: 20,
    padding: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 20,
  },
});