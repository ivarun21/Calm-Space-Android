import React, { useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Image, View, Text, TextInput, TouchableOpacity, Modal, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { profilePics } from '@/constants/ProfilePhotos';
import { Profile } from '@/types/Profile';
import { formatSlotTime, normalizeSessionTime } from '@/lib/bookingSlots';
import { isInternalErrorText } from '@/lib/userError';
import { validateEnum, validateText, validateTimeOfDay } from '@/lib/validation';
import AppErrorBoundary from '@/components/AppErrorBoundary';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { AutoRetry } from '@/components/AutoRetry';

interface BookingModalProps {
  visible: boolean;
  type: 'EXPERT' | 'PEER';
  experts: Profile[];
  loadingExperts: boolean;
  directoryError?: boolean;
  onRetryDirectory?: () => void;
  onClose: () => void;
  onBook: (params: any) => Promise<boolean | { ok: boolean; reasonDropped?: boolean }>;
  loadSlots: (expertId: string, reg: string, date: string, type: 'EXPERT' | 'PEER') => Promise<void>;
  availableSlots: any[];
  loadingSlots: boolean;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  visible,
  type,
  experts,
  loadingExperts,
  directoryError,
  onRetryDirectory,
  onClose,
  onBook,
  loadSlots,
  availableSlots,
  loadingSlots
}) => {
  const [selectedExpert, setSelectedExpert] = useState<Profile | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [reasonDropped, setReasonDropped] = useState(false);
  const [bookingMode, setBookingMode] = useState<'online' | 'offline' | null>(null);
  const [reason, setReason] = useState('');
  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [step, setStep] = useState<'directory' | 'profile' | 'booking' | 'confirmed'>('directory');
  const [search, setSearch] = useState('');
  const [chip, setChip] = useState<'all' | 'specialty'>('all');
  const router = useRouter();
  const keyboardInset = useKeyboardComposerInset();
  const bookingInFlight = useRef(false);
  const insets = useSafeAreaInsets();

  // Computed per render so dates never go stale across midnight.
  // Pichhli date kabhi nahi, Sunday kabhi nahi: aaj se aage ke
  // 30 bookable din (Sunday chhodkar).
  const dates = (() => {
    const result: { value: string; label: string }[] = [];
    const today = new Date();

    for (let offset = 0; result.length < 30; offset += 1) {
      const date = new Date(today);
      date.setDate(today.getDate() + offset);
      if (date.getDay() === 0) continue;
      const value = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map((part) => part.toString().padStart(2, '0'))
        .join('-');
      const label = offset === 0
        ? 'Today'
        : offset === 1
          ? 'Tomorrow'
          : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      result.push({ value, label });
    }

    return result;
  })();

  const [prevVisible, setPrevVisible] = useState(visible);
  if (prevVisible !== visible) {
    setPrevVisible(visible);
    if (!visible) {
      setStep('directory');
      setSearch('');
      setSelectedExpert(null);
      setSelectedDate(null);
      setSelectedTime(null); setSelectedSlotId(null);
      setBookingMode(null);
      setReason('');
      setBooking(false);
      setBookingError(null);
      setSlotsError(null);
      setReasonDropped(false);
    }
  }

  // Two screens: pick a person first, then date + time together on the
  // next screen (back returns to the list).
  const handleExpertSelect = (expert: Profile) => {
    setStep('booking');
    setSelectedExpert(expert);
    setSelectedDate(null);
    setSelectedTime(null); setSelectedSlotId(null);
    setBookingMode(null);
    // Reason kisi aur ke liye likha tha to naye expert/peer ko nahi jayega.
    setReason('');
    setBookingError(null);
    setSlotsError(null);
  };

  const handleDateSelect = (date: string) => {
    setSelectedDate(date);
    setSelectedTime(null); setSelectedSlotId(null);
    setSlotsError(null);
    setBookingError(null);
    if (selectedExpert) {
      // Inline error, never Alert: an Alert over an open Modal can leave
      // a black overlay on Android.
      void loadSlots(selectedExpert.id, String(selectedExpert.registration_number ?? ''), date, type).catch(() => {
        setSlotsError('Available times could not be loaded. Please try again.');
      });
    }
  };

  const handleBook = async () => {
    if (bookingInFlight.current) return;
    if (!selectedExpert || !selectedDate || !selectedTime || (type === 'EXPERT' && !bookingMode)) return;

    // Date/time/mode come from pickers, but re-check before booking so a
    // stale or malformed value never reaches the booking write.
    const normalizedTime = normalizeSessionTime(selectedTime);
    const [timeHour, timeMinute] = (normalizedTime ?? '').split(':');
    if (!dates.some((d) => d.value === selectedDate) || !normalizedTime ||
        !validateTimeOfDay(timeHour, timeMinute).ok ||
        (type === 'EXPERT' && !validateEnum(bookingMode, ['online', 'offline'] as const, 'Session mode').ok)) {
      setBookingError('Please choose a valid date and time again.');
      return;
    }
    const now = new Date();
    const todayValue = dates[0]?.value;
    const nowTime = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((part) => String(part).padStart(2, '0')).join(':');
    if (selectedDate === todayValue && normalizedTime <= nowTime) {
      setBookingError('That time has already passed. Please choose another time.');
      return;
    }
    if (normalizedTime < '09:00:00') {
      setBookingError('Slots start from 9:00 AM. Please choose another time.');
      return;
    }
    const reasonCheck = validateText(reason, { label: 'Reason', maxLength: 500, required: false });
    if (!reasonCheck.ok) {
      setBookingError(reasonCheck.error);
      return;
    }

    bookingInFlight.current = true;
    setBooking(true);
    setBookingError(null);
    try {
      const result = await onBook({
        slotId: selectedSlotId,
        expertId: selectedExpert.id,
        expertName: selectedExpert.name ?? '',
        expertReg: String(selectedExpert.registration_number ?? ''),
        date: selectedDate,
        time: normalizedTime,
        mode: bookingMode,
        reason: reasonCheck.value,
        type
      });

      const success = result === true ||
        (typeof result === 'object' && result !== null && result.ok);
      if (success) {
        setReasonDropped(
          typeof result === 'object' && result !== null && Boolean(result.reasonDropped));
        setStep('confirmed');
      }
      if (!success) {
        setBookingError('The session could not be booked. Please try again.');
      }
    } catch (error) {
      // Modal ke andar Alert nahi: inline error hi dikhega.
      setBookingError(
        error instanceof Error && error.message && !isInternalErrorText(error.message)
          ? error.message
          : 'The session could not be booked. Please try again.',
      );
    } finally {
      bookingInFlight.current = false;
      setBooking(false);
    }
  };

  const roleLabel = type === 'EXPERT' ? 'Expert' : 'Peer Listener';
  const visibleExperts = experts.filter((e) => {
    const q = search.trim().toLowerCase();
    const matches = !q || [e.name, e.bio ?? '', e.course ?? ''].join(' ').toLowerCase().includes(q);
    const specialty = chip !== 'specialty' || !!(e.bio?.trim() || e.course?.trim());
    return matches && specialty;
  });
  const picFor = (e: Profile) => profilePics[
    typeof e.profile_picture_index === 'number' && profilePics[e.profile_picture_index] ? e.profile_picture_index : 0];
  const openMessage = (e: Profile) => {
    onClose();
    router.push({ pathname: '/student/chat', params: {
      participantId: e.id, participantName: e.name ?? '',
      participantPictureIndex: String(e.profile_picture_index ?? ''),
    } } as never);
  };
  const slotGroups = (['Morning', 'Afternoon', 'Evening'] as const).map((label) => ({
    label,
    slots: availableSlots.filter((slot) => {
      const t = normalizeSessionTime(slot?.start_time);
      if (!t) return false;
      const h = Number(t.split(':')[0]);
      return label === 'Morning' ? h < 12 : label === 'Afternoon' ? h >= 12 && h < 17 : h >= 17;
    }),
  })).filter((g) => g.slots.length > 0);
  const backStep = () => {
    if (booking) return;
    if (step === 'booking') { setStep('profile'); setSelectedDate(null); setSelectedTime(null); setSelectedSlotId(null); setSlotsError(null); setReason(''); setBookingError(null); }
    else if (step === 'profile' || step === 'confirmed') { setStep('directory'); setSelectedExpert(null); setSelectedDate(null); setSelectedTime(null); setSelectedSlotId(null); setSlotsError(null); setReason(''); setBookingError(null); }
    else onClose();
  };

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={visible} animationType="slide" transparent onRequestClose={backStep}>
      <View style={[styles.overlay, { paddingBottom: keyboardInset }]}>
        <AppErrorBoundary onRecover={onClose} recoverLabel="Close">
        <View style={styles.content}>
          <View style={styles.header}>
            <TouchableOpacity onPress={backStep} disabled={booking} style={styles.headerBtn}
              accessibilityRole="button" accessibilityLabel={step === 'directory' ? 'Close booking' : 'Back'}
              accessibilityState={{ disabled: booking }}>
              <Ionicons name="arrow-back" size={20} color="#171233" />
            </TouchableOpacity>
            <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              {step === 'directory' ? `${roleLabel} Directory`
                : step === 'profile' ? `${roleLabel} Profile`
                : step === 'booking' ? 'Book a Session' : 'Request Sent'}
            </Text>
            <View style={styles.headerBtn} />
          </View>

          <ScrollView style={styles.body}
            contentContainerStyle={{ padding: 20, paddingBottom: 28 + insets.bottom }}
            keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

            {step === 'directory' && (<>
              <View style={styles.searchWrap}>
                <Ionicons name="search" size={18} color="#6E6A85" />
                <TextInput value={search} onChangeText={setSearch}
                  placeholder="Search by name or specialization" placeholderTextColor="#6E6A85"
                  style={styles.searchInput} maxLength={100} returnKeyType="search"
                  accessibilityLabel="Search by name or specialization" />
              </View>
              <View style={styles.chipRow}>
                <TouchableOpacity
                  onPress={() => setChip(chip === 'specialty' ? 'all' : 'specialty')}
                  style={[styles.chip, chip === 'specialty' && styles.chipActive]}
                  accessibilityRole="button" accessibilityLabel="Specialty"
                  accessibilityState={{ selected: chip === 'specialty' }}>
                  <Text style={[styles.chipText, chip === 'specialty' && styles.chipTextActive]}>Specialty</Text>
                </TouchableOpacity>
              </View>
              {loadingExperts ? (
                null
              ) : directoryError && experts.length === 0 ? (
                <>
                  <Text style={styles.infoText}>The list could not be loaded. Please check your connection and try again.</Text>
                  {!!onRetryDirectory && (
                    <AutoRetry onRetry={onRetryDirectory} />
                  )}
                </>
              ) : visibleExperts.length === 0 ? (
                <Text style={styles.infoText}>
                  {search.trim()
                    ? `No one matches "${search.trim()}".`
                    : chip === 'specialty'
                      ? 'No one with a specialty listed is available right now.'
                      : `No ${type === 'EXPERT' ? 'psychologists' : 'peer listeners'} are available right now.`}
                </Text>
              ) : visibleExperts.map((e) => (
                <View key={e.id} style={styles.dirCard}>
                  <TouchableOpacity onPress={() => { setSelectedExpert(e); setReason(''); setBookingError(null); setStep('profile'); }}
                    accessibilityRole="button" accessibilityLabel={`View profile of ${e.name || roleLabel}`}>
                    <View style={styles.dirTop}>
                      <Image source={picFor(e)} style={styles.dirPic} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={[styles.dirName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{e.name || roleLabel}</Text>
                        <Text style={[styles.dirRole, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{e.course?.trim() || roleLabel}</Text>
                      </View>
                    </View>
                    {!!e.bio && <Text style={styles.dirBio}>{e.bio}</Text>}
                  </TouchableOpacity>
                  <View style={styles.dirActions}>
                    <TouchableOpacity onPress={() => openMessage(e)} style={styles.messageBtn}
                      accessibilityRole="button" accessibilityLabel={`Message ${e.name || roleLabel}`}>
                      <Ionicons name="chatbubble-outline" size={16} color="#2E6BD8" />
                      <Text style={[styles.messageText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Message</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleExpertSelect(e)} style={styles.bookSessionBtn}
                      accessibilityRole="button" accessibilityLabel={`Book session with ${e.name || roleLabel}`}>
                      <Ionicons name="calendar-outline" size={16} color="#FFFFFF" />
                      <Text style={[styles.bookSessionText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Book Session</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </>)}

            {step === 'profile' && selectedExpert && (<>
              <View style={styles.profileHead}>
                <Image source={picFor(selectedExpert)} style={styles.profilePic} />
                <Text style={[styles.profileName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{selectedExpert.name || roleLabel}</Text>
                <Text style={[styles.profileRole, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{selectedExpert.course?.trim() || roleLabel}</Text>
              </View>
              <View style={styles.statRow}>
                <View style={[styles.statCard, { backgroundColor: '#EAF3EC' }]}>
                  <Ionicons name="school-outline" size={20} color="#4B4560" />
                  <Text style={[styles.statLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>ROLE</Text>
                  <Text style={[styles.statVal, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{roleLabel}</Text>
                </View>
                <View style={[styles.statCard, { backgroundColor: '#EFE9FB' }]}>
                  <Ionicons name="book-outline" size={20} color="#4B4560" />
                  <Text style={[styles.statLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>FACULTY</Text>
                  <Text style={[styles.statVal, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{selectedExpert.course?.trim() || '—'}</Text>
                </View>
              </View>
              <Text style={[styles.aboutTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="person-outline" size={16} color="#171233" /> About Me</Text>
              <Text style={styles.aboutText}>
                {selectedExpert.bio?.trim() || 'No bio added yet. You can message them or book a session below.'}
              </Text>
              {!!selectedExpert.course?.trim() && (<>
                <Text style={[styles.aboutTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="locate-outline" size={16} color="#171233" /> Specialties</Text>
                <View style={styles.chipRow}>
                  <View style={[styles.chip, { backgroundColor: '#DCE8D8' }]}>
                    <Text style={[styles.chipText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{selectedExpert.course.trim()}</Text>
                  </View>
                </View>
              </>)}
              <View style={styles.dirActions}>
                <TouchableOpacity onPress={() => openMessage(selectedExpert)} style={styles.darkBtn}
                  accessibilityRole="button" accessibilityLabel={`Message ${selectedExpert.name || roleLabel}`}>
                  <Ionicons name="chatbubble-outline" size={17} color="#FFFFFF" />
                  <Text style={[styles.darkBtnText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Message</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleExpertSelect(selectedExpert)} style={styles.darkBtn}
                  accessibilityRole="button" accessibilityLabel="Book a Session">
                  <Ionicons name="calendar-outline" size={17} color="#FFFFFF" />
                  <Text style={[styles.darkBtnText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Book a Session</Text>
                </TouchableOpacity>
              </View>
            </>)}

            {step === 'booking' && selectedExpert && (<>
              <View style={styles.darkCard}>
                <Image source={picFor(selectedExpert)} style={styles.darkPic} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.darkName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{selectedExpert.name || roleLabel}</Text>
                  <Text style={[styles.darkSub, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{selectedExpert.course?.trim() || roleLabel}</Text>
                </View>
              </View>

              <View style={styles.sectionRow}>
                <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Select Date</Text>
                <Text style={styles.monthLab}>{(selectedDate ? new Date(`${selectedDate}T00:00:00`) : new Date()).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {dates.map((date) => {
                  const d = new Date(`${date.value}T00:00:00`);
                  const selected = selectedDate === date.value;
                  return (
                    <TouchableOpacity key={date.value} onPress={() => handleDateSelect(date.value)}
                      style={[styles.dateBox, selected && styles.dateBoxActive]}
                      accessibilityRole="button" accessibilityLabel={`Date ${date.label}`}
                      accessibilityState={{ selected }}>
                      <Text style={[styles.dateDow, selected && styles.dateTextActive]}>
                        {d.toLocaleDateString(undefined, { weekday: 'short' })}
                      </Text>
                      <Text style={[styles.dateDay, selected && styles.dateTextActive, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{d.getDate()}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Available Slots</Text>
              {!selectedDate ? (
                <Text style={styles.infoText}>Select a date to see available times.</Text>
              ) : loadingSlots ? (
                null
              ) : slotsError ? (
                <>
                  <Text style={styles.infoText}>{slotsError}</Text>
                  <AutoRetry onRetry={() => { if (selectedDate) handleDateSelect(selectedDate); }} />
                </>
              ) : availableSlots.length === 0 ? (
                <Text style={styles.infoText}>No available times for this date.</Text>
              ) : slotGroups.map((group) => (
                <View key={group.label}>
                  <Text style={[styles.slotGroupLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                    <Ionicons name={group.label === 'Morning' ? 'sunny-outline' : group.label === 'Afternoon' ? 'partly-sunny-outline' : 'moon-outline'} size={13} color="#5B4BC4" />{' '}{group.label.toUpperCase()}
                  </Text>
                  <View style={styles.optionsWrap}>
                    {group.slots.map((slot) => {
                      const time = normalizeSessionTime(slot?.start_time);
                      if (!time) return null;
                      const label = slot.end_time ? `${formatSlotTime(time)} - ${formatSlotTime(slot.end_time)}` : formatSlotTime(time);
                      const selected = slot.id != null && selectedSlotId
                        ? selectedSlotId === String(slot.id)
                        : selectedTime === time;
                      return (
                        <TouchableOpacity key={slot.id || `${slot.start_time}-${slot.end_time}`}
                          onPress={() => { setSelectedTime(time); setSelectedSlotId(slot.id != null ? String(slot.id) : null); setBookingError(null); }}
                          style={[styles.slotPill, selected && styles.slotPillActive]}
                          accessibilityRole="button" accessibilityLabel={`Time ${label}`}
                          accessibilityState={{ selected }}>
                          <Text style={[styles.slotText, selected && styles.slotTextActive, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}

              {type === 'EXPERT' && !!selectedTime && (<>
                <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Session Mode</Text>
                <View style={styles.optionsWrap}>
                  {(['online', 'offline'] as const).map((mode) => (
                    <TouchableOpacity key={mode} onPress={() => { setBookingMode(mode); setBookingError(null); }}
                      style={[styles.slotPill, bookingMode === mode && styles.slotPillActive]}
                      accessibilityRole="button"
                      accessibilityLabel={mode === 'online' ? 'Online session' : 'In person session'}
                      accessibilityState={{ selected: bookingMode === mode }}>
                      <Text style={[styles.slotText, bookingMode === mode && styles.slotTextActive]}>
                        {mode === 'online' ? 'Online' : 'In person'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>)}

              {!!selectedTime && (<>
                <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Reason (optional)</Text>
                <TextInput value={reason} onChangeText={setReason}
                  placeholder="Anything you want them to know before the session"
                  placeholderTextColor={'#4B4560'} style={styles.reasonInput}
                  multiline maxLength={500} accessibilityLabel="Reason for session, optional" />
              </>)}

              {!!bookingError && (
                <Text style={styles.bookingErrorText} accessibilityLiveRegion="polite">{bookingError}</Text>
              )}

              <TouchableOpacity
                style={[styles.confirmBtn, (!selectedTime || (type === 'EXPERT' && !bookingMode) || booking) && styles.disabledBtn]}
                onPress={() => { void handleBook(); }}
                disabled={!selectedTime || (type === 'EXPERT' && !bookingMode) || booking}
                accessibilityRole="button" accessibilityLabel="Send booking request"
                accessibilityState={{ disabled: !selectedTime || (type === 'EXPERT' && !bookingMode) || booking, busy: booking }}>
                {booking ? <ActivityIndicator color="#FFFFFF" accessibilityLabel="Booking session" />
                  : <Text style={[styles.confirmText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Send Request</Text>}
              </TouchableOpacity>
            </>)}

            {step === 'confirmed' && selectedExpert && (<>
              <View style={styles.confirmHead}>
                <View style={styles.checkCircle}>
                  <Ionicons name="checkmark" size={36} color="#FFFFFF" />
                </View>
                <Text style={[styles.confirmTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Request Sent</Text>
                <Text style={[styles.confirmSub, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  Your session request has been sent. It is not confirmed yet — it will be confirmed once the {roleLabel.toLowerCase()} approves it.
                  {reasonDropped ? ' Your reason could not be saved, so they will not see it.' : ''}
                </Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={[styles.summaryLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>SESSION SUMMARY</Text>
                <View style={styles.dirTop}>
                  <Image source={picFor(selectedExpert)} style={styles.darkPic} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.darkSub, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{roleLabel}</Text>
                    <Text style={[styles.darkName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{selectedExpert.name || roleLabel}</Text>
                  </View>
                </View>
                <View style={styles.summaryRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.summaryLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="calendar-outline" size={13} color="#5B4BC4" /> DATE</Text>
                    <Text style={[styles.summaryVal, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                      {selectedDate ? new Date(`${selectedDate}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }) : '—'}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.summaryLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="time-outline" size={13} color="#5B4BC4" /> TIME</Text>
                    <Text style={[styles.summaryVal, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{selectedTime ? formatSlotTime(selectedTime) : '—'}{bookingMode ? ` • ${bookingMode === 'online' ? 'Online' : 'In person'}` : ''}</Text>
                  </View>
                </View>
              </View>
              <TouchableOpacity onPress={onClose} style={styles.confirmBtn}
                accessibilityRole="button" accessibilityLabel="Done">
                <Text style={[styles.confirmText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Done</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => { onClose(); router.replace('/student/student-home' as never); }}
                style={styles.backHomeBtn} accessibilityRole="button" accessibilityLabel="Back to Home">
                <Text style={[styles.backHomeText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Back to Home</Text>
              </TouchableOpacity>
            </>)}
          </ScrollView>
        </View>
        </AppErrorBoundary>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(23, 18, 51, 0.45)', justifyContent: 'flex-end' },
  content: { backgroundColor: '#F0E7FA', borderTopLeftRadius: 28, borderTopRightRadius: 28, height: '96%', width: '100%', maxWidth: 640, alignSelf: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, paddingTop: 18, paddingBottom: 8 },
  title: { fontSize: 17, fontWeight: '800', color: '#171233', flex: 1, textAlign: 'center' },
  closeBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  closeX: { fontSize: 20, color: '#4B4560' },
  body: { flex: 1 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#171233', marginTop: 22, marginBottom: 12 },
  expertCard: { padding: 15, minHeight: 52, justifyContent: 'center', backgroundColor: '#F7F0FE', borderRadius: 16, marginBottom: 10 },
  selectedCard: { borderColor: '#5B4BC4', borderWidth: 2 },
  expertName: { fontSize: 16 },
  option: { paddingVertical: 10, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 16, borderWidth: 1, borderColor: '#E7E4FB', marginRight: 8, marginBottom: 8 },
  selectedOption: { backgroundColor: '#5B4BC4', borderColor: '#5B4BC4' },
  optionText: { color: '#171233', fontSize: 14 },
  selectedOptionText: { color: '#FFFFFF', fontWeight: 'bold' },
  optionsWrap: { flexDirection: 'row', flexWrap: 'wrap' },
  infoText: { color: '#4B4560', marginBottom: 8 },
  retryBtn: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: 28, borderRadius: 24, backgroundColor: '#5B4BC4', marginTop: 6, marginBottom: 8 },
  retryText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15 },
  bookingErrorText: { color: '#C2436B', fontSize: 14, fontWeight: '700', lineHeight: 20, marginTop: 18 },
  bookBtn: { backgroundColor: '#5B4BC4', padding: 15, minHeight: 52, justifyContent: 'center', borderRadius: 16, alignItems: 'center', marginTop: 20 },
  disabledBtn: { opacity: 0.5 },
  bookBtnText: { color: 'white', fontWeight: 'bold', fontSize: 16 },
  reasonInput: { borderWidth: 1, borderColor: '#E7E4FB', borderRadius: 20, padding: 12, minHeight: 52, color: '#171233', backgroundColor: '#F7F0FE' },

  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FBE3EE', borderRadius: 26, paddingHorizontal: 18, minHeight: 54, marginBottom: 16 },
  searchInput: { flex: 1, fontSize: 15, color: '#171233', minHeight: 44 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 18 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 26, backgroundColor: '#EFE9FB' },
  chipActive: { backgroundColor: '#171233' },
  chipText: { fontSize: 14, fontWeight: '700', color: '#4B4560' },
  chipTextActive: { color: '#FFFFFF' },
  dirCard: { backgroundColor: '#F7F0FE', borderRadius: 26, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: '#EFE9FB', shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  dirTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  dirPic: { width: 64, height: 64, borderRadius: 18 },
  dirName: { fontSize: 17, fontWeight: '800', color: '#171233' },
  dirRole: { fontSize: 13, color: '#4B4560', marginTop: 3 },
  dirBio: { fontSize: 14, color: '#4B4560', lineHeight: 20, marginTop: 12 },
  dirActions: { flexDirection: 'row', gap: 12, marginTop: 16 },
  messageBtn: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', minHeight: 50, borderRadius: 24, backgroundColor: '#E3EAFB' },
  messageText: { fontSize: 15, fontWeight: '700', color: '#2E6BD8' },
  bookSessionBtn: { flex: 1.2, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', minHeight: 50, borderRadius: 24, backgroundColor: '#2E6BD8' },
  bookSessionText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  profileHead: { alignItems: 'center', marginTop: 10, marginBottom: 22 },
  profilePic: { width: 130, height: 130, borderRadius: 65, borderWidth: 3, borderColor: '#FFFFFF' },
  profileName: { fontSize: 24, fontWeight: '800', color: '#171233', marginTop: 16, textAlign: 'center' },
  profileRole: { fontSize: 15, color: '#4B4560', marginTop: 5, textAlign: 'center' },
  statRow: { flexDirection: 'row', gap: 14, marginBottom: 24 },
  statCard: { flex: 1, borderRadius: 26, padding: 18, alignItems: 'center', minHeight: 104, justifyContent: 'center' },
  statLab: { fontSize: 11, letterSpacing: 1.2, fontWeight: '700', color: '#4B4560', marginTop: 8 },
  statVal: { fontSize: 16, fontWeight: '800', color: '#171233', marginTop: 4, textAlign: 'center' },
  aboutTitle: { fontSize: 16, fontWeight: '800', color: '#171233', marginBottom: 10, marginTop: 6 },
  aboutText: { fontSize: 15, color: '#4B4560', lineHeight: 23, marginBottom: 22 },
  darkBtn: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', minHeight: 56, borderRadius: 28, backgroundColor: '#171233', paddingHorizontal: 10 },
  darkBtnText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  darkCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#3A3560', borderRadius: 26, padding: 18, marginBottom: 24 },
  darkPic: { width: 58, height: 58, borderRadius: 29 },
  darkName: { fontSize: 17, fontWeight: '800', color: '#FFFFFF' },
  darkSub: { fontSize: 13, color: 'rgba(255,255,255,0.85)', marginTop: 3 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  monthLab: { fontSize: 13, color: '#4B4560', fontWeight: '600' },
  dateBox: { width: 68, minHeight: 86, borderRadius: 24, backgroundColor: '#EFE9FB', alignItems: 'center', justifyContent: 'center', marginRight: 12, marginBottom: 8 },
  dateBoxActive: { backgroundColor: '#171233' },
  dateDow: { fontSize: 13, color: '#4B4560', fontWeight: '600' },
  dateDay: { fontSize: 22, fontWeight: '800', color: '#4B4560', marginTop: 4 },
  dateTextActive: { color: '#FFFFFF' },
  slotGroupLab: { fontSize: 12, letterSpacing: 1.1, fontWeight: '700', color: '#4B4560', marginTop: 14, marginBottom: 10 },
  slotPill: { minHeight: 50, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 24, borderWidth: 1.5, borderColor: '#D9CFF5', backgroundColor: '#F7F0FE', marginRight: 10, marginBottom: 10 },
  slotPillActive: { backgroundColor: '#E3EAFB', borderColor: '#2E6BD8' },
  slotText: { fontSize: 15, fontWeight: '600', color: '#4B4560' },
  slotTextActive: { color: '#1D5FA8', fontWeight: '800' },
  confirmBtn: { backgroundColor: '#171233', minHeight: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', marginTop: 26, paddingHorizontal: 16 },
  confirmText: { color: '#FFFFFF', fontWeight: '700', fontSize: 17 },
  confirmHead: { alignItems: 'center', marginTop: 24, marginBottom: 26 },
  checkCircle: { width: 92, height: 92, borderRadius: 46, backgroundColor: '#2E6BD8', alignItems: 'center', justifyContent: 'center', borderWidth: 10, borderColor: '#E3EAFB' },
  confirmTitle: { fontSize: 28, fontWeight: '800', color: '#171233', marginTop: 24, textAlign: 'center' },
  confirmSub: { fontSize: 15, color: '#4B4560', lineHeight: 22, textAlign: 'center', marginTop: 10, paddingHorizontal: 12 },
  summaryCard: { backgroundColor: '#3A3560', borderRadius: 28, padding: 22 },
  summaryLab: { fontSize: 11, letterSpacing: 1.2, fontWeight: '700', color: 'rgba(255,255,255,0.75)', marginBottom: 12 },
  summaryRow: { flexDirection: 'row', gap: 16, marginTop: 20 },
  summaryVal: { fontSize: 15, fontWeight: '700', color: '#FFFFFF', lineHeight: 21 },
  backHomeBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  backHomeText: { fontSize: 15, fontWeight: '700', color: '#C2436B' },
});
