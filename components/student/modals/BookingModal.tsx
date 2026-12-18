import React, { useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Image, View, Text, TextInput, TouchableOpacity, Modal, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { profilePics } from '@/constants/ProfilePhotos';
import { Colors } from '@/constants/Colors';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import { Profile } from '@/types/Profile';
import { formatSlotTime, normalizeSessionTime } from '@/lib/bookingSlots';
import { isInternalErrorText } from '@/lib/userError';
import { validateEnum, validateText, validateTimeOfDay } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';
import AppErrorBoundary from '@/components/AppErrorBoundary';
import { BackButton } from '@/components/BackButton';

interface BookingModalProps {
  visible: boolean;
  type: 'EXPERT' | 'PEER';
  experts: Profile[];
  loadingExperts: boolean;
  onClose: () => void;
  onBook: (params: any) => Promise<boolean>;
  loadSlots: (expertId: string, reg: string, date: string, type: 'EXPERT' | 'PEER') => Promise<void>;
  availableSlots: any[];
  loadingSlots: boolean;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  visible,
  type,
  experts,
  loadingExperts,
  onClose,
  onBook,
  loadSlots,
  availableSlots,
  loadingSlots
}) => {
  const [selectedExpert, setSelectedExpert] = useState<Profile | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [bookingMode, setBookingMode] = useState<'online' | 'offline' | null>(null);
  const [reason, setReason] = useState('');
  const [booking, setBooking] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [step, setStep] = useState<'directory' | 'profile' | 'booking' | 'confirmed'>('directory');
  const [search, setSearch] = useState('');
  const [chip, setChip] = useState<'availability' | 'specialty'>('availability');
  const router = useRouter();
  const bookingInFlight = useRef(false);
  const insets = useSafeAreaInsets();

  // Computed per render (30 items) so dates never go stale across midnight.
  const dates = (() => {
    const result: { value: string; label: string }[] = [];
    const today = new Date();

    for (let offset = 0; offset < 30; offset += 1) {
      const date = new Date(today);
      date.setDate(today.getDate() + offset);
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

  useEffect(() => {
    if (!visible) {
      setStep('directory');
      setSearch('');
      setSelectedExpert(null);
      setSelectedDate(null);
      setSelectedTime(null);
      setBookingMode(null);
      setReason('');
      setBooking(false);
      setSlotsError(null);
    }
  }, [visible]);

  // Two screens: pick a person first, then date + time together on the
  // next screen (back returns to the list).
  const handleExpertSelect = (expert: Profile) => {
    setStep('booking');
    setSelectedExpert(expert);
    setSelectedDate(null);
    setSelectedTime(null);
    setBookingMode(null);
  };

  const handleDateSelect = (date: string) => {
    setSelectedDate(date);
    setSelectedTime(null);
    setSlotsError(null);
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
      Alert.alert('Unable to book', 'Please choose a valid date and time again.');
      return;
    }
    const now = new Date();
    const todayValue = dates[0]?.value;
    const nowTime = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((part) => String(part).padStart(2, '0')).join(':');
    if (selectedDate === todayValue && normalizedTime <= nowTime) {
      Alert.alert('Unable to book', 'That time has already passed. Please choose another time.');
      return;
    }
    const reasonCheck = validateText(reason, { label: 'Reason', maxLength: 500, required: false });
    if (!reasonCheck.ok) {
      Alert.alert('Unable to book', reasonCheck.error);
      return;
    }

    bookingInFlight.current = true;
    setBooking(true);
    try {
      const success = await onBook({
        expertId: selectedExpert.id,
        expertName: selectedExpert.name ?? '',
        expertReg: String(selectedExpert.registration_number ?? ''),
        date: selectedDate,
        time: normalizedTime,
        mode: bookingMode,
        reason: reasonCheck.value,
        type
      });

      if (success) {
        setStep('confirmed');
      }
      // A false result means a booking is already in flight; failures
      // throw below so exactly one alert is shown.
    } catch (error) {
      Alert.alert(
        'Unable to book',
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
    if (step === 'booking') { setStep('profile'); setSelectedDate(null); setSelectedTime(null); setSlotsError(null); }
    else if (step === 'profile' || step === 'confirmed') { setStep('directory'); setSelectedExpert(null); setSelectedDate(null); setSelectedTime(null); setSlotsError(null); }
    else onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={backStep}>
      <View style={styles.overlay}>
        <AppErrorBoundary onRecover={onClose} recoverLabel="Close">
        <View style={styles.content}>
          <View style={styles.header}>
            <TouchableOpacity onPress={backStep} disabled={booking} style={styles.headerBtn}
              accessibilityRole="button" accessibilityLabel={step === 'directory' ? 'Close booking' : 'Back'}
              accessibilityState={{ disabled: booking }}>
              <Ionicons name="arrow-back" size={20} color="#111318" />
            </TouchableOpacity>
            <Text style={styles.title} numberOfLines={1}>
              {step === 'directory' ? `${roleLabel} Directory`
                : step === 'profile' ? `${roleLabel} Profile`
                : step === 'booking' ? 'Book a Session' : 'Booking Confirmation'}
            </Text>
            {step === 'directory' ? (
              <View style={styles.headerBtn}><Ionicons name="notifications-outline" size={20} color="#111318" /></View>
            ) : <View style={styles.headerBtn} />}
          </View>

          <ScrollView style={styles.body}
            contentContainerStyle={{ padding: 20, paddingBottom: 28 + insets.bottom }}
            keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

            {step === 'directory' && (<>
              <View style={styles.searchWrap}>
                <Ionicons name="search" size={18} color="#8A8F98" />
                <TextInput value={search} onChangeText={setSearch}
                  placeholder="Search by name or specialization" placeholderTextColor="#8A8F98"
                  style={styles.searchInput} maxLength={100} returnKeyType="search"
                  accessibilityLabel="Search by name or specialization" />
              </View>
              <View style={styles.chipRow}>
                {([['availability', 'Availability'], ['specialty', 'Specialty']] as const).map(([key, label]) => (
                  <TouchableOpacity key={key} onPress={() => setChip(key)}
                    style={[styles.chip, chip === key && styles.chipActive]}
                    accessibilityRole="button" accessibilityLabel={label}
                    accessibilityState={{ selected: chip === key }}>
                    <Text style={[styles.chipText, chip === key && styles.chipTextActive]}>{label} ▾</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {loadingExperts ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading available people" />
                  <Text style={styles.infoText}>Loading...</Text>
                </View>
              ) : visibleExperts.length === 0 ? (
                <Text style={styles.infoText}>No {type === 'EXPERT' ? 'psychologists' : 'peer listeners'} are available right now.</Text>
              ) : visibleExperts.map((e) => (
                <View key={e.id} style={styles.dirCard}>
                  <TouchableOpacity onPress={() => { setSelectedExpert(e); setStep('profile'); }}
                    accessibilityRole="button" accessibilityLabel={`View profile of ${e.name || roleLabel}`}>
                    <View style={styles.dirTop}>
                      <Image source={picFor(e)} style={styles.dirPic} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.dirName} numberOfLines={2}>{e.name || roleLabel}</Text>
                        <Text style={styles.dirRole} numberOfLines={1}>{e.course?.trim() || roleLabel}</Text>
                      </View>
                      <View style={styles.onlineDot} />
                    </View>
                    {!!e.bio && <Text style={styles.dirBio} numberOfLines={3}>{e.bio}</Text>}
                  </TouchableOpacity>
                  <View style={styles.dirActions}>
                    <TouchableOpacity onPress={() => openMessage(e)} style={styles.messageBtn}
                      accessibilityRole="button" accessibilityLabel={`Message ${e.name || roleLabel}`}>
                      <Ionicons name="chatbubble-outline" size={16} color="#4A90D9" />
                      <Text style={styles.messageText}>Message</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleExpertSelect(e)} style={styles.bookSessionBtn}
                      accessibilityRole="button" accessibilityLabel={`Book session with ${e.name || roleLabel}`}>
                      <Ionicons name="calendar-outline" size={16} color="#FFFFFF" />
                      <Text style={styles.bookSessionText}>Book Session</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </>)}

            {step === 'profile' && selectedExpert && (<>
              <View style={styles.profileHead}>
                <Image source={picFor(selectedExpert)} style={styles.profilePic} />
                <Text style={styles.profileName}>{selectedExpert.name || roleLabel}</Text>
                <Text style={styles.profileRole}>{selectedExpert.course?.trim() || roleLabel}</Text>
              </View>
              <View style={styles.statRow}>
                <View style={[styles.statCard, { backgroundColor: '#EAF3EC' }]}>
                  <Ionicons name="school-outline" size={20} color="#3D4452" />
                  <Text style={styles.statLab}>ROLE</Text>
                  <Text style={styles.statVal}>{roleLabel}</Text>
                </View>
                <View style={[styles.statCard, { backgroundColor: '#E4CFF7' }]}>
                  <Ionicons name="book-outline" size={20} color="#3D4452" />
                  <Text style={styles.statLab}>FACULTY</Text>
                  <Text style={styles.statVal} numberOfLines={2}>{selectedExpert.course?.trim() || '—'}</Text>
                </View>
              </View>
              <Text style={styles.aboutTitle}>👤 About Me</Text>
              <Text style={styles.aboutText}>
                {selectedExpert.bio?.trim() || 'No bio added yet. You can message them or book a session below.'}
              </Text>
              {!!selectedExpert.course?.trim() && (<>
                <Text style={styles.aboutTitle}>◎ Specialties</Text>
                <View style={styles.chipRow}>
                  <View style={[styles.chip, { backgroundColor: '#DCE8D8' }]}>
                    <Text style={styles.chipText}>{selectedExpert.course.trim()}</Text>
                  </View>
                </View>
              </>)}
              <View style={styles.dirActions}>
                <TouchableOpacity onPress={() => openMessage(selectedExpert)} style={styles.darkBtn}
                  accessibilityRole="button" accessibilityLabel={`Message ${selectedExpert.name || roleLabel}`}>
                  <Ionicons name="chatbubble-outline" size={17} color="#FFFFFF" />
                  <Text style={styles.darkBtnText}>Message</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleExpertSelect(selectedExpert)} style={styles.darkBtn}
                  accessibilityRole="button" accessibilityLabel="Book a Session">
                  <Ionicons name="calendar-outline" size={17} color="#FFFFFF" />
                  <Text style={styles.darkBtnText}>Book a Session</Text>
                </TouchableOpacity>
              </View>
            </>)}

            {step === 'booking' && selectedExpert && (<>
              <View style={styles.darkCard}>
                <Image source={picFor(selectedExpert)} style={styles.darkPic} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.darkName} numberOfLines={2}>{selectedExpert.name || roleLabel}</Text>
                  <Text style={styles.darkSub} numberOfLines={1}>{selectedExpert.course?.trim() || roleLabel}</Text>
                </View>
              </View>

              <View style={styles.sectionRow}>
                <Text style={styles.sectionTitle}>Select Date</Text>
                <Text style={styles.monthLab}>{new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Text>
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
                      <Text style={[styles.dateDay, selected && styles.dateTextActive]}>{d.getDate()}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <Text style={styles.sectionTitle}>Available Slots</Text>
              {!selectedDate ? (
                <Text style={styles.infoText}>Select a date to see available times.</Text>
              ) : loadingSlots ? (
                <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading available times" />
              ) : slotsError ? (
                <Text style={styles.infoText}>{slotsError}</Text>
              ) : availableSlots.length === 0 ? (
                <Text style={styles.infoText}>No available times for this date.</Text>
              ) : slotGroups.map((group) => (
                <View key={group.label}>
                  <Text style={styles.slotGroupLab}>
                    {group.label === 'Morning' ? '☀ ' : group.label === 'Afternoon' ? '◐ ' : '☾ '}{group.label.toUpperCase()}
                  </Text>
                  <View style={styles.optionsWrap}>
                    {group.slots.map((slot) => {
                      const time = normalizeSessionTime(slot?.start_time);
                      if (!time) return null;
                      const label = slot.end_time ? `${formatSlotTime(time)} - ${formatSlotTime(slot.end_time)}` : formatSlotTime(time);
                      const selected = selectedTime === time;
                      return (
                        <TouchableOpacity key={slot.id || `${slot.start_time}-${slot.end_time}`}
                          onPress={() => setSelectedTime(time)}
                          style={[styles.slotPill, selected && styles.slotPillActive]}
                          accessibilityRole="button" accessibilityLabel={`Time ${label}`}
                          accessibilityState={{ selected }}>
                          <Text style={[styles.slotText, selected && styles.slotTextActive]}>{label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}

              {type === 'EXPERT' && selectedTime && (<>
                <Text style={styles.sectionTitle}>Session Mode</Text>
                <View style={styles.optionsWrap}>
                  {(['online', 'offline'] as const).map((mode) => (
                    <TouchableOpacity key={mode} onPress={() => setBookingMode(mode)}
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

              {selectedTime && (<>
                <Text style={styles.sectionTitle}>Reason (optional)</Text>
                <TextInput value={reason} onChangeText={setReason}
                  placeholder="Anything you want them to know before the session"
                  placeholderTextColor={Colors.textSecondary} style={styles.reasonInput}
                  multiline maxLength={500} accessibilityLabel="Reason for session, optional" />
              </>)}

              <TouchableOpacity
                style={[styles.confirmBtn, (!selectedTime || (type === 'EXPERT' && !bookingMode) || booking) && styles.disabledBtn]}
                onPress={() => { void handleBook(); }}
                disabled={!selectedTime || (type === 'EXPERT' && !bookingMode) || booking}
                accessibilityRole="button" accessibilityLabel="Confirm Booking"
                accessibilityState={{ disabled: !selectedTime || (type === 'EXPERT' && !bookingMode) || booking, busy: booking }}>
                {booking ? <ActivityIndicator color="#FFFFFF" accessibilityLabel="Booking session" />
                  : <Text style={styles.confirmText}>Confirm Booking</Text>}
              </TouchableOpacity>
            </>)}

            {step === 'confirmed' && selectedExpert && (<>
              <View style={styles.confirmHead}>
                <View style={styles.checkCircle}>
                  <Ionicons name="checkmark" size={36} color="#FFFFFF" />
                </View>
                <Text style={styles.confirmTitle}>Session Confirmed!</Text>
                <Text style={styles.confirmSub}>
                  Your session request has been sent. We're looking forward to supporting you.
                </Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryLab}>SESSION SUMMARY</Text>
                <View style={styles.dirTop}>
                  <Image source={picFor(selectedExpert)} style={styles.darkPic} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.darkSub}>{roleLabel}</Text>
                    <Text style={styles.darkName} numberOfLines={2}>{selectedExpert.name || roleLabel}</Text>
                  </View>
                </View>
                <View style={styles.summaryRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.summaryLab}>📅 DATE</Text>
                    <Text style={styles.summaryVal}>
                      {selectedDate ? new Date(`${selectedDate}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }) : '—'}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.summaryLab}>🕐 TIME</Text>
                    <Text style={styles.summaryVal}>{selectedTime ? formatSlotTime(selectedTime) : '—'}{bookingMode ? ` • ${bookingMode === 'online' ? 'Online' : 'In person'}` : ''}</Text>
                  </View>
                </View>
              </View>
              <TouchableOpacity onPress={onClose} style={styles.confirmBtn}
                accessibilityRole="button" accessibilityLabel="Go to My Sessions">
                <Text style={styles.confirmText}>Go to My Sessions</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => { onClose(); router.replace('/student/student-home' as never); }}
                style={styles.backHomeBtn} accessibilityRole="button" accessibilityLabel="Back to Home">
                <Text style={styles.backHomeText}>Back to Home</Text>
              </TouchableOpacity>
            </>)}
            <MedicalDisclaimer />
          </ScrollView>
        </View>
        </AppErrorBoundary>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  content: { backgroundColor: '#F6EAFE', borderTopLeftRadius: 28, borderTopRightRadius: 28, height: '96%', width: '100%', maxWidth: 640, alignSelf: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12, paddingTop: 18, paddingBottom: 8 },
  title: { fontSize: 17, fontWeight: '800', color: '#111318', flex: 1, textAlign: 'center' },
  closeBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  closeX: { fontSize: 20, color: '#666' },
  body: { flex: 1 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#111318', marginTop: 22, marginBottom: 12 },
  expertCard: { padding: 15, minHeight: 52, justifyContent: 'center', backgroundColor: '#FBF8FE', borderRadius: 10, marginBottom: 10 },
  selectedCard: { borderColor: Colors.primary, borderWidth: 2 },
  expertName: { fontSize: 16 },
  option: { paddingVertical: 10, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: '#ddd', marginRight: 8, marginBottom: 8 },
  selectedOption: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  optionText: { color: Colors.text, fontSize: 14 },
  selectedOptionText: { color: Colors.white, fontWeight: 'bold' },
  optionsWrap: { flexDirection: 'row', flexWrap: 'wrap' },
  infoText: { color: Colors.textSecondary, marginBottom: 8 },
  bookBtn: { backgroundColor: Colors.primary, padding: 15, minHeight: 52, justifyContent: 'center', borderRadius: 10, alignItems: 'center', marginTop: 20 },
  disabledBtn: { opacity: 0.5 },
  bookBtnText: { color: 'white', fontWeight: 'bold', fontSize: 16 },
  reasonInput: { borderWidth: 1, borderColor: '#E2D5F0', borderRadius: 10, padding: 12, minHeight: 52, color: Colors.text, backgroundColor: '#FBF8FE' },

  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F3DFF7', borderRadius: 26, paddingHorizontal: 18, minHeight: 54, marginBottom: 16 },
  searchInput: { flex: 1, fontSize: 15, color: '#111318', minHeight: 44 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 18 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 22, backgroundColor: '#EFE6FA' },
  chipActive: { backgroundColor: '#49556B' },
  chipText: { fontSize: 14, fontWeight: '700', color: '#3D4452' },
  chipTextActive: { color: '#FFFFFF' },
  dirCard: { backgroundColor: '#FFFFFF', borderRadius: 22, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: '#EFE6FA', shadowColor: '#C3A6E8', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  dirTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  dirPic: { width: 64, height: 64, borderRadius: 14 },
  dirName: { fontSize: 17, fontWeight: '800', color: '#111318' },
  dirRole: { fontSize: 13, color: '#8A8F98', marginTop: 3 },
  onlineDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#4A90D9' },
  dirBio: { fontSize: 14, color: '#3D4452', lineHeight: 20, marginTop: 12 },
  dirActions: { flexDirection: 'row', gap: 12, marginTop: 16 },
  messageBtn: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', minHeight: 50, borderRadius: 16, backgroundColor: '#EAF2FC' },
  messageText: { fontSize: 15, fontWeight: '700', color: '#4A90D9' },
  bookSessionBtn: { flex: 1.2, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', minHeight: 50, borderRadius: 16, backgroundColor: '#2E9BE6' },
  bookSessionText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  profileHead: { alignItems: 'center', marginTop: 10, marginBottom: 22 },
  profilePic: { width: 130, height: 130, borderRadius: 65, borderWidth: 3, borderColor: '#FFFFFF' },
  profileName: { fontSize: 24, fontWeight: '800', color: '#111318', marginTop: 16, textAlign: 'center' },
  profileRole: { fontSize: 15, color: '#5F4B8B', marginTop: 5, textAlign: 'center' },
  statRow: { flexDirection: 'row', gap: 14, marginBottom: 24 },
  statCard: { flex: 1, borderRadius: 22, padding: 18, alignItems: 'center', minHeight: 104, justifyContent: 'center' },
  statLab: { fontSize: 11, letterSpacing: 1.2, fontWeight: '700', color: '#8A8F98', marginTop: 8 },
  statVal: { fontSize: 16, fontWeight: '800', color: '#111318', marginTop: 4, textAlign: 'center' },
  aboutTitle: { fontSize: 16, fontWeight: '800', color: '#111318', marginBottom: 10, marginTop: 6 },
  aboutText: { fontSize: 15, color: '#3D4452', lineHeight: 23, marginBottom: 22 },
  darkBtn: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', minHeight: 56, borderRadius: 28, backgroundColor: '#49556B', paddingHorizontal: 10 },
  darkBtnText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  darkCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#49556B', borderRadius: 24, padding: 18, marginBottom: 24 },
  darkPic: { width: 58, height: 58, borderRadius: 29 },
  darkName: { fontSize: 17, fontWeight: '800', color: '#FFFFFF' },
  darkSub: { fontSize: 13, color: 'rgba(255,255,255,0.85)', marginTop: 3 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  monthLab: { fontSize: 13, color: '#8A8F98', fontWeight: '600' },
  dateBox: { width: 68, minHeight: 86, borderRadius: 20, backgroundColor: '#D8DEE8', alignItems: 'center', justifyContent: 'center', marginRight: 12, marginBottom: 8 },
  dateBoxActive: { backgroundColor: '#2E3643' },
  dateDow: { fontSize: 13, color: '#5F6B7A', fontWeight: '600' },
  dateDay: { fontSize: 22, fontWeight: '800', color: '#3D4452', marginTop: 4 },
  dateTextActive: { color: '#FFFFFF' },
  slotGroupLab: { fontSize: 12, letterSpacing: 1.1, fontWeight: '700', color: '#8A8F98', marginTop: 14, marginBottom: 10 },
  slotPill: { minHeight: 50, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 16, borderWidth: 1.5, borderColor: '#C9D6E8', backgroundColor: '#FFFFFF', marginRight: 10, marginBottom: 10 },
  slotPillActive: { backgroundColor: '#D6EAFB', borderColor: '#4A90D9' },
  slotText: { fontSize: 15, fontWeight: '600', color: '#3D4452' },
  slotTextActive: { color: '#1D5FA8', fontWeight: '800' },
  confirmBtn: { backgroundColor: '#49556B', minHeight: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', marginTop: 26, paddingHorizontal: 16 },
  confirmText: { color: '#FFFFFF', fontWeight: '700', fontSize: 17 },
  confirmHead: { alignItems: 'center', marginTop: 24, marginBottom: 26 },
  checkCircle: { width: 92, height: 92, borderRadius: 46, backgroundColor: '#7FB3D9', alignItems: 'center', justifyContent: 'center', borderWidth: 10, borderColor: '#D6EAFB' },
  confirmTitle: { fontSize: 28, fontWeight: '800', color: '#111318', marginTop: 24, textAlign: 'center' },
  confirmSub: { fontSize: 15, color: '#5F6B7A', lineHeight: 22, textAlign: 'center', marginTop: 10, paddingHorizontal: 12 },
  summaryCard: { backgroundColor: '#49556B', borderRadius: 26, padding: 22 },
  summaryLab: { fontSize: 11, letterSpacing: 1.2, fontWeight: '700', color: 'rgba(255,255,255,0.75)', marginBottom: 12 },
  summaryRow: { flexDirection: 'row', gap: 16, marginTop: 20 },
  summaryVal: { fontSize: 15, fontWeight: '700', color: '#FFFFFF', lineHeight: 21 },
  backHomeBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  backHomeText: { fontSize: 15, fontWeight: '700', color: '#C94F6D' },
});
