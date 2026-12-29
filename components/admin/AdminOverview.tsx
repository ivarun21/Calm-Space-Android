import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, Keyboard, KeyboardAvoidingView, LayoutAnimation, Modal,
  Platform, ScrollView, StyleSheet, UIManager,
  Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { Alert } from '@/lib/appAlert';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { normalizeSessionTime } from '@/lib/bookingSlots';
import { useAuth } from '@/providers/AuthProvider';
import { loadScreenCache, peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import {
  AdminBooking, BOOKING_STATUS_FILTERS, bookingStatusCounts,
  filterAdminBookings, isCancellableBooking, normalizeAdminBooking,
} from '@/lib/adminOverview';
import { UnreadBadge } from '@/components/chat/UnreadBadge';
import { applyActiveSosFilter } from '@/lib/sosCount';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { bookingStatusLabel } from '@/lib/bookingStatus';
import { requestEventPush } from '@/lib/notificationService';
import {
  ExportScope, bookingExportFileName, buildBookingExcel,
  exportNameOptions, filterBookingsForExport,
} from '@/lib/bookingExport';
import { DateField } from '@/components/DateField';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';

if (Platform.OS === 'android'
  && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

interface Props {
  onOpenSos: () => void;
  // Home se seedha saari community posts; badge = bina dekhi nayi posts.
  onOpenCommunityPosts: () => void;
  communityBadge: number;
  // Learning Support first row ke neeche, SOS card se upar.
  onOpenLearningSupport: () => void;
  // Send Announcement yahin Overview mein, Recent Bookings ke upar.
  announcementSender?: React.ReactNode;
  // Pending Bookings box dabane par Recent bookings wali nayi page.
  onOpenBookings?: () => void;
  // Nayi page par sirf Recent bookings + Filter + Search dikhe.
  bookingsOnly?: boolean;
  initialStatusFilter?: string;
}

type Count = number | null;

async function headCount(
  table: string,
  apply?: (q: any) => any,
): Promise<Count> {
  try {
    let query: any = supabase.from(table).select('id', { count: 'exact', head: true });
    if (apply) query = apply(query);
    const { count, error } = await query;
    if (error) return null;
    return count ?? 0;
  } catch {
    return null;
  }
}

/** Admin overview: kul ginti, booking dekhna/sambhalna, jaldi wale kaam. */
export function AdminOverview({ onOpenSos, onOpenCommunityPosts, communityBadge, onOpenLearningSupport, announcementSender, onOpenBookings, bookingsOnly = false, initialStatusFilter = 'all' }: Props) {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  // Aakhri copy pehle render se hi dikhao, taaza peeche se aayegi.
  const cachedOverview = useCallback(() => (accountId
    ? peekScreenCache<{ counts: Record<string, Count>; bookings: AdminBooking[] }>(
        accountId, 'admin-overview')
    : null), [accountId]);
  const [counts, setCounts] = useState<Record<string, Count>>(
    () => cachedOverview()?.counts ?? {});
  const [bookings, setBookings] = useState<AdminBooking[]>(
    () => cachedOverview()?.bookings ?? []);
  const [bookingsUnavailable, setBookingsUnavailable] = useState(false);
  const [loading, setLoading] = useState(() => !cachedOverview());
  const [statusFilter, setStatusFilter] = useState<string>(initialStatusFilter);
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [query, setQuery] = useState('');
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  // Export (Varun, 29 Dec 2026): Filter ke side Export button,
  // Excel download — all expert/peer ya ek naam, date aur status.
  const [showExport, setShowExport] = useState(false);
  const [exportBookings, setExportBookings] = useState<AdminBooking[] | null>(null);
  const [exportScope, setExportScope] = useState<ExportScope>('all');
  const [exportName, setExportName] = useState('');
  const [exportStatus, setExportStatus] = useState('all');
  const [exportRange, setExportRange] = useState('all');
  const [exportFrom, setExportFrom] = useState('');
  const [exportTo, setExportTo] = useState('');
  const [exporting, setExporting] = useState(false);
  // Chhoti screen: Who/Date/Status alag popup mein (Varun, 29 Dec 2026).
  const [exportPicker, setExportPicker] = useState<'scope' | 'date' | 'status' | null>(null);
  const exportKeyboardInset = useKeyboardComposerInset();
  const exportAnim = useRef(new Animated.Value(0)).current;
  const exportPickerAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!showExport) return;
    exportAnim.setValue(0);
    Animated.timing(exportAnim, {
      toValue: 1, duration: 220, useNativeDriver: true,
    }).start();
  }, [showExport, exportAnim]);
  useEffect(() => {
    if (!exportPicker) return;
    exportPickerAnim.setValue(0);
    Animated.timing(exportPickerAnim, {
      toValue: 1, duration: 180, useNativeDriver: true,
    }).start();
  }, [exportPicker, exportPickerAnim]);
  const [bookingsExpanded, setBookingsExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  // SOS may only say "all clear" after a fresh successful check
  // in this visit: a saved copy or a failed check never counts.
  const [sosFresh, setSosFresh] = useState(false);
  const loadSeq = useRef(0);

  // Account badle to uski aakhri copy turant dikhao aur SOS ko
  // phir se taaza check ke bina "all clear" mat kaho.
  const [prevAccountId, setPrevAccountId] = useState(accountId);
  if (prevAccountId !== accountId) {
    setPrevAccountId(accountId);
    setRefreshing(true);
    setSosFresh(false);
    const cached = cachedOverview();
    if (cached) {
      setCounts(cached.counts);
      setBookings(cached.bookings);
      setLoading(false);
    }
  }

  // Taaza ginti + booking laakar lagao. State sirf jawab aane
  // ke baad badalta hai; shuru wala refreshing/cache upar
  // render me ya load() ke event hisse me hota hai.
  const fetchOverview = useCallback(async (requestSeq: number) => {
    // Ginti aur booking list ek saath — pehle ginti khatm hone ka
    // wait karke phir booking aati thi, dugna time lagta tha.
    const [pending, sos, bookingResult] =
      await Promise.all([
        headCount('book_request', (q) => q.eq('status', 'pending')),
        // Active SOS ki ek hi definition (badge wali hi): lib/sosCount.
        headCount('student_locations', (q) => applyActiveSosFilter(q)),
        supabase
          .from('book_request')
          .select('id, student_id, expert_id, student_name, expert_name, user_name, session_date, session_time, status, session_type, created_at')
          .order('created_at', { ascending: false })
          .limit(50)
          .then((r) => r, () => ({ data: null, error: new Error('unavailable') })),
      ]);
    // A slower older refresh must not overwrite a newer one.
    if (loadSeq.current !== requestSeq) return;
    const nextCounts = { pending, sos };
    setCounts(nextCounts);
    setSosFresh(sos !== null);
    let nextBookings: AdminBooking[] = [];
    if (bookingResult.error) {
      setBookingsUnavailable(true);
    } else {
      // Booking reason private hai: query mein manga hi nahi, isliye
      // admin screen par kabhi dikh bhi nahi sakta.
      nextBookings = (bookingResult.data ?? []).map((row: any) => normalizeAdminBooking(row));
      setBookings(nextBookings);
      setBookingsUnavailable(false);
      if (accountId) {
        saveScreenCache(accountId, 'admin-overview',
          { counts: nextCounts, bookings: nextBookings }, { persist: true });
      }
    }
    if (loadSeq.current === requestSeq) {
      setLoading(false);
      setRefreshing(false);
    }
  }, [accountId]);

  const load = useCallback(async () => {
    const requestSeq = ++loadSeq.current;
    setRefreshing(true);
    setSosFresh(false);
    const cached = cachedOverview();
    if (cached) {
      setCounts(cached.counts);
      setBookings(cached.bookings);
      setLoading(false);
    }
    await fetchOverview(requestSeq);
  }, [cachedOverview, fetchOverview]);

  useEffect(() => {
    const requestSeq = ++loadSeq.current;
    void (async () => {
      if (accountId && !cachedOverview()) {
        const cached = await loadScreenCache<{ counts: Record<string, Count>; bookings: AdminBooking[] }>(accountId, 'admin-overview');
        if (cached && loadSeq.current === requestSeq) {
          setCounts(cached.counts); setBookings(cached.bookings); setLoading(false);
        }
      }
      await fetchOverview(requestSeq);
    })();
  }, [fetchOverview, accountId, cachedOverview]);

  // SOS ginti badge ke saath-saath taaza rahe: location badle
  // to realtime par, warna 60s poll par sirf SOS dobara gino
  // (poori Overview/booking list dobara nahi aati). Channel
  // band ho to khud resubscribe hota hai.
  useEffect(() => {
    if (!accountId) return;
    let active = true;
    const recountSos = async () => {
      const sos = await headCount(
        'student_locations', (q) => applyActiveSosFilter(q));
      if (!active) return;
      if (sos === null) {
        setSosFresh(false);
        return;
      }
      setCounts((prev) => ({ ...prev, sos }));
      setSosFresh(true);
    };
    const stopRealtime = subscribeWithResubscribe(
      () => supabase
        .channel(uniqueChannelName(`admin_overview_sos_${accountId}`))
        .on('postgres_changes',
          { event: '*', schema: 'public', table: 'student_locations' },
          () => { void recountSos(); }),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        if (status === 'SUBSCRIBED') void recountSos();
      },
    );
    const timer = setInterval(() => { void recountSos(); }, 60_000);
    return () => {
      active = false;
      clearInterval(timer);
      stopRealtime();
    };
  }, [accountId]);

  const visible = useMemo(
    () => filterAdminBookings(bookings, statusFilter, query),
    [bookings, statusFilter, query],
  );
  const statusCounts = useMemo(() => bookingStatusCounts(bookings), [bookings]);
  // Lambi list pehle chhoti: kuch hi booking dikhen, Show more par saari.
  const shownBookings = bookingsExpanded ? visible : visible.slice(0, 5);

  // Export ke liye saari bookings (page wali list sirf 50 hai).
  const openExport = async () => {
    setShowExport(true);
    if (exportBookings) return;
    const all: AdminBooking[] = [];
    for (let from = 0; from < 5000; from += 1000) {
      const { data, error } = await supabase
        .from('book_request')
        .select('id, student_id, expert_id, student_name, expert_name, user_name, session_date, session_time, status, session_type, created_at')
        .order('session_date', { ascending: true })
        .range(from, from + 999);
      if (error) break;
      const rows = (data ?? []).map((row: any) => normalizeAdminBooking(row));
      all.push(...rows);
      if (rows.length < 1000) break;
    }
    setExportBookings(all.length ? all : bookings);
  };

  const exportDates = (): { fromDate: string; toDate: string } => {
    if (exportRange === 'custom') return { fromDate: exportFrom, toDate: exportTo };
    if (exportRange === 'all') return { fromDate: '', toDate: '' };
    const today = new Date();
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (exportRange === 'today') return { fromDate: iso(today), toDate: iso(today) };
    if (exportRange === 'month') {
      return { fromDate: iso(new Date(today.getFullYear(), today.getMonth(), 1)), toDate: '' };
    }
    const days = exportRange === '7d' ? 6 : 29;
    const start = new Date(today); start.setDate(start.getDate() - days);
    return { fromDate: iso(start), toDate: '' };
  };

  const exportOptions = {
    scope: exportScope, name: exportName, status: exportStatus, ...exportDates(),
  };
  const exportRows = exportBookings
    ? filterBookingsForExport(exportBookings, exportOptions) : [];
  const exportNames = exportBookings && (exportScope === 'oneExpert' || exportScope === 'onePeer')
    ? exportNameOptions(exportBookings, exportScope === 'onePeer' ? 'peer' : 'expert')
        .filter((o) => o.name.toLowerCase().includes(exportName.trim().toLowerCase()))
    : [];

  const downloadExcel = async () => {
    if (exporting) return;
    if ((exportScope === 'oneExpert' || exportScope === 'onePeer') && !exportName.trim()) {
      Alert.alert('Choose a name', 'Please search and tap the expert or peer name first.');
      return;
    }
    if (!exportRows.length) {
      Alert.alert('No bookings', 'No bookings match this export. Change the name, date or status.');
      return;
    }
    setExporting(true);
    try {
      const FileSystem = await import('expo-file-system/legacy');
      const Sharing = await import('expo-sharing');
      const uri = `${FileSystem.cacheDirectory}${bookingExportFileName(exportOptions)}`;
      await FileSystem.writeAsStringAsync(uri, buildBookingExcel(exportRows));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/vnd.ms-excel',
          dialogTitle: 'Download bookings Excel',
          UTI: 'com.microsoft.excel.xls',
        });
      } else {
        Alert.alert('Excel ready', 'Sharing is not available on this device.');
      }
    } catch {
      Alert.alert('Export failed', 'Please try again.');
    } finally {
      setExporting(false);
    }
  };

  const cancelBooking = async (booking: AdminBooking) => {
    if (cancellingId) return;
    setCancellingId(booking.id);
    try {
      const { data, error } = await supabase
        .from('book_request')
        .update({ status: 'cancelled' })
        .eq('id', booking.id)
        .eq('status', booking.rawStatus ?? booking.status)
        .select('id, status')
        .maybeSingle();
      if (error || data?.status !== 'cancelled') throw new Error('not confirmed');
      // Cancel -> Peer/Expert ko closed-app push (table niyam);
      // server Admin actor + cancelled row verify karta hai.
      void requestEventPush('booking', booking.id);
      // Slot wapas khaali karo taaki koi aur book kar sake.
      // Freeing the slot must be confirmed, not assumed: if the
      // update errors or changes no row, tell the admin plainly.
      const isPeer = booking.sessionType === 'peer_listener';
      const table = isPeer ? 'student_schedule' : 'expert_schedule';
      const ownerCol = isPeer ? 'peer_id' : 'expert_id';
      let slotFreed = false;
      if (booking.expertId && booking.studentId) {
        const { data: slotRows, error: slotError } = await supabase.from(table)
          .update({ is_available: true, is_booked: false, booked_by: null })
          .eq(ownerCol, booking.expertId)
          .eq('date', booking.sessionDate)
          .eq('start_time', normalizeSessionTime(booking.sessionTime) ?? booking.sessionTime)
          .eq('booked_by', booking.studentId)
          .select('id');
        slotFreed = !slotError && Boolean(slotRows && slotRows.length > 0);
      }
      setBookings((prev) => {
        const next = prev.map((b) =>
          b.id === booking.id ? { ...b, status: 'cancelled' } : b);
        if (accountId) {
          saveScreenCache(accountId, 'admin-overview', { counts, bookings: next });
        }
        return next;
      });
      // Pending/today counts changed too: refresh them from the
      // server instead of leaving the old numbers on screen.
      void load();
      if (!slotFreed) {
        Alert.alert('Booking cancelled, slot not confirmed',
          'The booking is cancelled, but freeing its slot could not be confirmed. Please check the schedule for that time before anyone books it again.');
      }
    } catch {
      Alert.alert('Booking not cancelled', 'Please refresh and try again.');
    } finally {
      setCancellingId(null);
    }
  };

  const confirmCancel = (booking: AdminBooking) => {
    Alert.alert(
      'Cancel this booking?',
      `${booking.studentName} with ${booking.expertName} on ${booking.sessionDate} at ${booking.sessionTime} will be cancelled and the slot freed.`,
      [
        { text: 'Keep booking', style: 'cancel' },
        { text: 'Cancel booking', style: 'destructive', onPress: () => { void cancelBooking(booking); } },
      ],
    );
  };

  const weekBars = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { label: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()],
      count: bookings.filter((b) => String(b.createdAt ?? '').slice(0, 10) === key).length };
  });
  const maxBar = Math.max(1, ...weekBars.map((b) => b.count));
  const val = (k: string) => loading && counts[k] === undefined ? '…' : counts[k] ?? '—';
  const sosActive = typeof counts.sos === 'number' && counts.sos > 0;
  const sosAllClear = sosFresh && counts.sos === 0;
  const sosChecking = !sosActive && !sosAllClear && (loading || refreshing);
  // All/Pending wali chips row hata kar saare status filter ek
  // Filter button ke menu mein hain (Varun 26 Dec), Peer jaisa hi.
  const filterOptions = BOOKING_STATUS_FILTERS.map((status) => ({
    value: status,
    label: status === 'all' ? 'All' : bookingStatusLabel(status),
  }));
  const selectedFilterLabel = filterOptions.find(
    (option) => option.value === statusFilter)?.label ?? 'All';

  // Export compact UI: teen chhote selector, click par alag popup.
  const exportScopeOptions: [ExportScope, string][] = [
    ['all', 'All bookings'], ['experts', 'All Experts'],
    ['peers', 'All Peers'], ['oneExpert', 'One Expert'],
    ['onePeer', 'One Peer'],
  ];
  const exportRangeOptions: [string, string][] = [
    ['all', 'All time'], ['today', 'Today'], ['7d', 'Last 7 days'],
    ['30d', 'Last 30 days'], ['month', 'This month'], ['custom', 'Custom'],
  ];
  const exportScopeLabel = exportScopeOptions.find(
    ([value]) => value === exportScope)?.[1] ?? 'All bookings';
  const exportRangeLabel = exportRange === 'custom' && (exportFrom || exportTo)
    ? `Custom ${exportFrom || '...'} to ${exportTo || '...'}`
    : exportRangeOptions.find(([value]) => value === exportRange)?.[1] ?? 'All time';
  const exportStatusLabel = filterOptions.find(
    (option) => option.value === exportStatus)?.label ?? 'All';
  const closeExport = () => { Keyboard.dismiss(); setExportPicker(null); setShowExport(false); };
  // List count ke hisaab se badhe: 2 naam par chhoti, 5 ke baad
  // wahi box ke andar scroll — shuru mein bada gap nahi.
  const exportNameListHeight = Math.min(Math.max(exportNames.length, 1), 5) * 52 - 8;
  const exportSelector = (
    label: string, value: string,
    icon: 'people-outline' | 'calendar-outline' | 'checkmark-circle-outline',
    picker: 'scope' | 'date' | 'status',
  ) => (
    <TouchableOpacity activeOpacity={0.85} style={styles.exportSelector}
      onPress={() => { Keyboard.dismiss(); setExportPicker(picker); }}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}. Tap to change`}>
      <Ionicons name={icon} size={19} color="#5B4BC4" />
      <View style={styles.exportSelectorText}>
        <Text style={styles.exportSelectorLabel}>{label}</Text>
        <Text style={styles.exportSelectorValue} numberOfLines={1}
          adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
          {value}
        </Text>
      </View>
      <Ionicons name="chevron-down" size={17} color="#5B4BC4" />
    </TouchableOpacity>
  );
  const exportPickerOption = (
    key: string, label: string, selected: boolean, onPress: () => void,
  ) => (
    <TouchableOpacity key={key} activeOpacity={0.85}
      style={[styles.filterMenuOption, selected && styles.filterMenuOptionActive]}
      onPress={onPress} accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}>
      <Text style={[styles.filterMenuOptionText,
        selected && styles.filterMenuOptionTextActive]}
        numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}
        maxFontSizeMultiplier={1.15}>{label}</Text>
      {selected && <Ionicons name="checkmark" size={20} color="#5B4BC4" />}
    </TouchableOpacity>
  );

  const bookingsSection = (
    <>
      <View style={[styles.headerRow, { marginTop: 20, marginBottom: 14 }]}>
        <Text style={[styles.heading, { marginBottom: 0, flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Recent bookings</Text>
        {bookingsOnly && (
          <TouchableOpacity
            style={styles.exportButton}
            onPress={() => { void openExport(); }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Export bookings to Excel"
          >
            <Ionicons name="download-outline" size={17} color="#FFFFFF" />
            <Text style={styles.exportButtonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Export</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.filterButton, statusFilter !== 'all' && styles.filterButtonActive]}
          onPress={() => setShowFilterMenu(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={`Filter bookings, currently ${selectedFilterLabel}`}
        >
          <Ionicons name="funnel-outline" size={17} color={statusFilter !== 'all' ? '#FFFFFF' : '#5B4BC4'} />
          <Text style={[styles.filterButtonText, statusFilter !== 'all' && styles.filterButtonTextActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            Filter
          </Text>
          <Ionicons name="chevron-down" size={14} color={statusFilter !== 'all' ? '#FFFFFF' : '#5B4BC4'} />
        </TouchableOpacity>
      </View>
      <TextInput
        value={query}
        onChangeText={(t) => setQuery(t.replace(/[\u0000-\u001F\u007F]/g, ''))}
        placeholder="Search student or expert..."
        placeholderTextColor="#6E6A85"
        style={styles.search}
        maxLength={INPUT_LIMITS.search}
        returnKeyType="search"
        accessibilityLabel="Search bookings"
      />

      {/* Export sheet chhoti: Who/Date/Status popup, naam list scroll,
          Download Excel neeche fixed — kabhi move nahi hoga. */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showExport}
        animationType="fade"
        transparent={true}
        onRequestClose={() => (exportPicker ? setExportPicker(null) : closeExport())}
      >
        <KeyboardAvoidingView style={[styles.filterMenuOverlay, { paddingBottom: 16 + exportKeyboardInset }]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <TouchableOpacity style={styles.filterMenuBackdrop} activeOpacity={1}
            onPress={closeExport}
            accessibilityRole="button" accessibilityLabel="Close export" />
          <Animated.View style={[styles.filterMenuCard, styles.exportCard, {
              opacity: exportAnim,
              transform: [
                { translateY: exportAnim.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
                { scale: exportAnim.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
              ],
            }]}>
            <View style={styles.exportTitleRow}>
              <Text style={[styles.filterMenuTitle, styles.exportTitle]}>Export bookings</Text>
              <TouchableOpacity activeOpacity={0.85} style={styles.exportClose}
                onPress={closeExport} accessibilityRole="button"
                accessibilityLabel="Close export">
                <Ionicons name="close" size={20} color="#171233" />
              </TouchableOpacity>
            </View>
            {exportSelector('Whose bookings?', exportScopeLabel,
              'people-outline', 'scope')}
            {(exportScope === 'oneExpert' || exportScope === 'onePeer') ? (
              <>
                <TextInput
                  value={exportName}
                  onChangeText={setExportName}
                  placeholder={exportScope === 'onePeer' ? 'Search peer name...' : 'Search expert name...'}
                  placeholderTextColor="#6E6A85"
                  style={[styles.search, styles.exportSearch]}
                  maxLength={INPUT_LIMITS.search}
                  accessibilityLabel="Search expert or peer name for export"
                />
                <ScrollView style={[styles.exportNameScroll, { height: exportNameListHeight }]}
                  contentContainerStyle={styles.exportNameList}
                  nestedScrollEnabled keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}>
                  {exportNames.map((option) => (
                    <TouchableOpacity key={option.name} activeOpacity={0.85}
                      style={[styles.exportNameRow,
                        exportName === option.name && styles.exportNameRowActive]}
                      onPress={() => setExportName(option.name)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: exportName === option.name }}
                      accessibilityLabel={`Export bookings of ${option.name}`}>
                      <Text style={styles.exportNameText} numberOfLines={1}
                        adjustsFontSizeToFit minimumFontScale={0.55}
                        maxFontSizeMultiplier={1.15}>{option.name}</Text>
                      <Text style={styles.note}>{option.count} bookings</Text>
                      {exportName === option.name
                        && <Ionicons name="checkmark" size={18} color="#5B4BC4" />}
                    </TouchableOpacity>
                  ))}
                  {exportBookings && exportNames.length === 0 && (
                    <Text style={styles.note}>No name found. Search again.</Text>
                  )}
                </ScrollView>
              </>
            ) : null}
            {exportSelector('Date', exportRangeLabel, 'calendar-outline', 'date')}
            {exportSelector('Status', exportStatusLabel,
              'checkmark-circle-outline', 'status')}
            <Text style={[styles.note, styles.exportCount]} numberOfLines={1}
              adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              {exportBookings
                ? `${exportRows.length} bookings will download in Excel.`
                : 'Loading bookings...'}
            </Text>
            {/* Fixed footer: list kitni bhi lambi ho, button yahin rahega. */}
            <TouchableOpacity activeOpacity={0.85}
              style={[styles.downloadBtn, exporting && { opacity: 0.5 }]}
              disabled={exporting}
              onPress={() => { void downloadExcel(); }}
              accessibilityRole="button" accessibilityLabel="Download Excel"
              accessibilityState={{ disabled: exporting, busy: exporting }}>
              <Ionicons name="download-outline" size={19} color="#FFFFFF" />
              <Text style={styles.downloadText}>{exporting ? 'Preparing...' : 'Download Excel'}</Text>
            </TouchableOpacity>
          </Animated.View>

          {/* Who / Date / Status ka alag chhota popup */}
          {exportPicker && (
            <View style={styles.exportPickerOverlay}>
              <TouchableOpacity style={styles.filterMenuBackdrop} activeOpacity={1}
                onPress={() => setExportPicker(null)}
                accessibilityRole="button" accessibilityLabel="Close choice" />
              <Animated.View style={[styles.filterMenuCard, styles.exportPickerCard, {
                opacity: exportPickerAnim,
                transform: [
                  { translateY: exportPickerAnim.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
                  { scale: exportPickerAnim.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
                ],
              }]}>
                <Text style={styles.filterMenuTitle}>
                  {exportPicker === 'scope' ? 'Whose bookings?'
                    : exportPicker === 'date' ? 'Date' : 'Status'}
                </Text>
                <ScrollView style={styles.exportPickerScroll}
                  contentContainerStyle={styles.exportPickerList}
                  nestedScrollEnabled showsVerticalScrollIndicator={false}>
                  {exportPicker === 'scope' && exportScopeOptions.map(([value, label]) =>
                    exportPickerOption(value, label, exportScope === value, () => {
                      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                      setExportScope(value); setExportName(''); setExportPicker(null);
                    }))}
                  {exportPicker === 'date' && exportRangeOptions.map(([value, label]) =>
                    exportPickerOption(value, label, exportRange === value, () => {
                      setExportRange(value);
                      if (value !== 'custom') setExportPicker(null);
                    }))}
                  {exportPicker === 'status' && filterOptions.map((option) =>
                    exportPickerOption(option.value, option.label,
                      exportStatus === option.value, () => {
                        setExportStatus(option.value); setExportPicker(null);
                      }))}
                </ScrollView>
                {exportPicker === 'date' && exportRange === 'custom' && (
                  <>
                    <View style={styles.dateRow}>
                      <View style={styles.dateFieldWrap}>
                        <DateField label="From date" value={exportFrom}
                          onChange={setExportFrom} format="YYYY-MM-DD"
                          placeholder="From date" style={styles.dateFieldBox} />
                      </View>
                      <View style={styles.dateFieldWrap}>
                        <DateField label="To date" value={exportTo}
                          onChange={setExportTo} format="YYYY-MM-DD"
                          placeholder="To date" style={styles.dateFieldBox} />
                      </View>
                    </View>
                    <TouchableOpacity activeOpacity={0.85} style={styles.downloadBtn}
                      onPress={() => setExportPicker(null)}
                      accessibilityRole="button" accessibilityLabel="Done choosing date">
                      <Text style={styles.downloadText}>Done</Text>
                    </TouchableOpacity>
                  </>
                )}
              </Animated.View>
            </View>
          )}
        </KeyboardAvoidingView>
      </Modal>

      {/* Filter menu: All/Pending/Approved/Rejected/Cancelled/Complete yahi hain */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showFilterMenu}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setShowFilterMenu(false)}
      >
        <View style={styles.filterMenuOverlay}>
          <TouchableOpacity
            style={styles.filterMenuBackdrop}
            activeOpacity={1}
            onPress={() => setShowFilterMenu(false)}
            accessibilityRole="button"
            accessibilityLabel="Close filter"
          />
          <View style={styles.filterMenuCard}>
            <Text style={styles.filterMenuTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Filter</Text>
            {filterOptions.map((option) => (
              <TouchableOpacity
                key={option.value}
                style={[styles.filterMenuOption, statusFilter === option.value && styles.filterMenuOptionActive]}
                onPress={() => {
                  setStatusFilter(option.value);
                  setShowFilterMenu(false);
                }}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ selected: statusFilter === option.value }}
                accessibilityLabel={`Show ${option.label} bookings`}
              >
                <Text style={[styles.filterMenuOptionText, statusFilter === option.value && styles.filterMenuOptionTextActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {option.label} ({statusCounts[option.value] ?? 0})
                </Text>
                {statusFilter === option.value && (
                  <Ionicons name="checkmark" size={20} color="#5B4BC4" />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Modal>

      {loading ? (
        null
      ) : bookingsUnavailable ? (
        <Text style={styles.note}>Bookings are not available to admin yet.</Text>
      ) : visible.length === 0 ? (
        <Text style={[styles.note, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No bookings found.</Text>
      ) : shownBookings.map((booking) => (
        <View key={booking.id} style={styles.bookingCard}>
          <Text style={[styles.bookingTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            {booking.studentName} → {booking.expertName}
          </Text>
          <Text style={styles.note}>
            {booking.sessionDate} • {booking.sessionTime} • {bookingStatusLabel(booking.status)}
            {booking.sessionType ? ` • ${booking.sessionType.replace(/_/g, ' ')}` : ''}
          </Text>
          {isCancellableBooking(booking) && (
            <TouchableOpacity activeOpacity={0.85}
              style={[styles.cancelBtn, cancellingId && { opacity: 0.5 }]}
              disabled={Boolean(cancellingId)}
              onPress={() => confirmCancel(booking)}
              accessibilityRole="button"
              accessibilityLabel={`Cancel booking of ${booking.studentName}`}
              accessibilityState={{
                disabled: Boolean(cancellingId),
                busy: cancellingId === booking.id,
              }}
            >
              <Text style={[styles.cancelText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                {cancellingId === booking.id ? 'Cancelling...' : 'Cancel booking'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
      {visible.length > 5 && (
        <TouchableOpacity activeOpacity={0.85}
          style={styles.showMoreBtn}
          onPress={() => setBookingsExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={bookingsExpanded ? 'Show fewer bookings' : `Show all ${visible.length} bookings`}
          accessibilityState={{ expanded: bookingsExpanded }}
        >
          <Text style={[styles.showMoreText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            {bookingsExpanded ? 'Show less' : `Show more (${visible.length - 5} more)`}
          </Text>
          <Ionicons name={bookingsExpanded ? 'chevron-up' : 'chevron-down'} size={18} color="#5B4BC4" />
        </TouchableOpacity>
      )}
    </>
  );

  if (bookingsOnly) return <View>{bookingsSection}</View>;

  return (
    <View>
      <View style={styles.headerRow}>
        <Text style={[styles.heading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>System Health</Text>
        <TouchableOpacity activeOpacity={0.85} onPress={() => { void load(); }}
          style={[styles.refreshBtn, refreshing && { opacity: 0.5 }]}
          disabled={refreshing}
          accessibilityRole="button" accessibilityLabel="Refresh overview"
          accessibilityState={{ disabled: refreshing, busy: refreshing }}>
          <Ionicons name="refresh" size={18} color="#5B4BC4" />
          <Text style={styles.refreshText}>{'Refresh'}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.darkRow}>
        <TouchableOpacity activeOpacity={0.85} style={styles.darkCard} onPress={onOpenBookings}
          accessibilityRole="button" accessibilityLabel={`Pending bookings: ${counts.pending ?? 'not available'}`}>
          <Text style={[styles.darkLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Pending Bookings</Text>
          <Text style={[styles.darkVal, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{val('pending')}</Text>
          <Text style={[styles.darkSub, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Tap to view bookings</Text>
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.85} style={styles.darkCard} onPress={onOpenCommunityPosts}
          accessibilityRole="button"
          accessibilityLabel={communityBadge > 0
            ? `Community Posts, ${communityBadge} new posts`
            : 'Community Posts'}>
          <UnreadBadge count={communityBadge} />
          <Text style={[styles.darkLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Community Posts</Text>
          <Text style={[styles.darkVal, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{communityBadge}</Text>
          <Text style={[styles.darkSub, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>New posts • Tap to view all</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity activeOpacity={0.85} style={styles.learningCard}
        onPress={onOpenLearningSupport}
        accessibilityRole="button"
        accessibilityLabel="Open learning support and resource upload">
        <View style={styles.learningIcon}>
          <Ionicons name="book-outline" size={28} color="#5B4BC4" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.learningTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Learning Support</Text>
          <Text style={styles.learningSub}>Add, edit or delete resources</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color="#8A84A3" />
      </TouchableOpacity>

      <View style={[styles.emergencyCard,
        sosAllClear && styles.emergencyCardCalm,
        !sosActive && !sosAllClear && styles.emergencyCardWarn]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.emergencyLab,
            sosAllClear && styles.emergencyTextCalm,
            !sosActive && !sosAllClear && styles.emergencyTextWarn]}>
            Emergency Alerts</Text>
          <Text style={[styles.emergencyVal,
            sosAllClear && styles.emergencyTextCalm,
            !sosActive && !sosAllClear && styles.emergencyTextWarn]}>
            {sosActive
              ? `${counts.sos} Active`
              : sosAllClear
                ? 'No active SOS'
                : sosChecking
                  ? 'Checking SOS...'
                  : 'SOS status unavailable'}</Text>
          <Text style={styles.note}>
            {sosActive
              ? 'A student needs help right now'
              : sosAllClear
                ? 'All clear right now'
                : sosChecking
                  ? 'Checking for active SOS alerts'
                  : 'SOS could not be checked. Tap Refresh above and try again.'}</Text>
        </View>
        <TouchableOpacity activeOpacity={0.85} onPress={onOpenSos} style={styles.reviewBtn}
          accessibilityRole="button" accessibilityLabel="Review SOS locations">
          <Text style={[styles.reviewText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Review</Text>
        </TouchableOpacity>
      </View>

      <Text style={[styles.heading, { marginTop: 24 }]}>Key Metrics</Text>
      <View style={styles.metricCard}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View>
            <Text style={[styles.metricLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Bookings (7d)</Text>
            <Text style={[styles.metricVal, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{weekBars.reduce((a, b) => a + b.count, 0)}</Text>
          </View>
          <Ionicons name="people-outline" size={22} color="#2E6BD8" />
        </View>
        <View style={styles.barRow}>
          {weekBars.map((b, i) => (
            <View key={i} style={styles.barCol}>
              <Text style={[styles.barCount, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{b.count}</Text>
              <View style={[styles.bar, { height: 14 + (b.count / maxBar) * 74 }]} />
              <Text style={[styles.barLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{b.label}</Text>
            </View>
          ))}
        </View>
      </View>

      {announcementSender ? <View style={{ marginTop: 20 }}>{announcementSender}</View> : null}

    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 21, fontWeight: '800', color: '#171233', marginBottom: 14 },
  refreshBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44,
    paddingHorizontal: 14, borderRadius: 26, backgroundColor: '#EFE9FB',
  },
  refreshText: { color: '#5B4BC4', fontWeight: '600' },
  cardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  countCard: {
    width: '31%', minHeight: 96, backgroundColor: '#F7F0FE', borderRadius: 24,
    borderWidth: 1, borderColor: '#D9CFF5', padding: 12, justifyContent: 'center',
  },
  countValue: { fontSize: 24, fontWeight: '700', color: '#171233', marginVertical: 4 },
  countLabel: { fontSize: 12, color: '#4B4560' },
  search: {
    backgroundColor: '#F7F0FE', color: '#171233', paddingHorizontal: 20, minHeight: 54,
    borderRadius: 999, fontSize: 16, borderWidth: 1, borderColor: '#D9CFF5', marginBottom: 10,
  },
  filterButton: {
    flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44,
    paddingHorizontal: 11, borderRadius: 22, borderWidth: 1,
    backgroundColor: '#F7F0FE', borderColor: '#D9CFF5', flexShrink: 0,
  },
  filterButtonActive: { backgroundColor: '#5B4BC4', borderColor: '#5B4BC4' },
  filterButtonText: { fontSize: 13, fontWeight: '700', color: '#171233' },
  filterButtonTextActive: { color: '#FFFFFF' },
  filterMenuOverlay: {
    flex: 1, backgroundColor: 'rgba(23, 18, 51, 0.35)',
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28,
  },
  filterMenuBackdrop: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
  },
  filterMenuCard: {
    width: '100%', maxWidth: 360, backgroundColor: '#FFFFFF',
    borderRadius: 24, padding: 18, gap: 8,
  },
  filterMenuTitle: {
    fontSize: 20, fontWeight: '800', color: '#171233', marginBottom: 4,
  },
  filterMenuOption: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    minHeight: 48, paddingHorizontal: 14, borderRadius: 16,
    backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#D9CFF5',
  },
  filterMenuOptionActive: { backgroundColor: '#EFE9FB', borderColor: '#5B4BC4' },
  filterMenuOptionText: {
    fontSize: 15, fontWeight: '600', color: '#171233', flexShrink: 1,
  },
  filterMenuOptionTextActive: { fontWeight: '800' },
  exportButton: {
    flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44,
    paddingHorizontal: 11, borderRadius: 22, marginLeft: 8,
    backgroundColor: '#5B4BC4', flexShrink: 0,
  },
  exportButtonText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  exportCard: { maxHeight: '88%', padding: 18, borderRadius: 28, backgroundColor: '#FCFAFF', borderWidth: 1, borderColor: '#E4DBFA', shadowColor: '#5B4BC4', shadowOpacity: 0.22, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
  exportTitleRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  exportTitle: { marginBottom: 0, flexShrink: 1 },
  exportClose: {
    width: 38, height: 38, borderRadius: 19, alignItems: 'center',
    justifyContent: 'center', backgroundColor: '#F7F0FE',
    borderWidth: 1, borderColor: '#D9CFF5',
  },
  exportSelector: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54,
    paddingHorizontal: 14, borderRadius: 18, backgroundColor: '#F7F0FE',
    borderWidth: 1, borderColor: '#D9CFF5',
  },
  exportSelectorText: { flex: 1, minWidth: 0 },
  exportSelectorLabel: { fontSize: 11, fontWeight: '700', color: '#5B4BC4' },
  exportSelectorValue: { fontSize: 15, fontWeight: '700', color: '#171233' },
  exportSearch: { minHeight: 48, marginBottom: 0, paddingHorizontal: 16 },
  exportNameScroll: { flexShrink: 1 },
  exportNameList: { gap: 8, paddingVertical: 2 },
  exportNameRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    minHeight: 44, paddingHorizontal: 14, borderRadius: 16,
    backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#D9CFF5',
  },
  exportNameRowActive: { backgroundColor: '#EFE9FB', borderColor: '#5B4BC4' },
  exportNameText: { fontSize: 15, fontWeight: '600', color: '#171233', flex: 1, minWidth: 0 },
  exportCount: { marginTop: 0 },
  exportPickerCard: { borderRadius: 28, backgroundColor: '#FCFAFF', borderWidth: 1, borderColor: '#E4DBFA', shadowColor: '#5B4BC4', shadowOpacity: 0.2, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 9 },
  exportPickerOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28,
    backgroundColor: 'rgba(23, 18, 51, 0.18)',
  },
  exportPickerScroll: { maxHeight: 360 },
  exportPickerList: { gap: 8, paddingVertical: 2 },
  dateRow: { flexDirection: 'row', gap: 8 },
  dateFieldWrap: { flex: 1, minWidth: 0 },
  dateFieldBox: { minHeight: 48, marginBottom: 0, borderRadius: 16, paddingHorizontal: 12 },
  downloadBtn: {
    minHeight: 52, flexDirection: 'row', gap: 8, justifyContent: 'center',
    alignItems: 'center', borderRadius: 26, backgroundColor: '#5B4BC4',
    flexShrink: 0, shadowColor: '#5B4BC4', shadowOpacity: 0.3,
    shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  downloadText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  note: { fontSize: 14, color: '#4B4560', marginTop: 4 },
  bookingCard: {
    backgroundColor: '#F7F0FE', borderRadius: 24, padding: 16, marginBottom: 12,
    shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3,
  },
  bookingTitle: { fontSize: 16, fontWeight: '700', color: '#171233' },
  cancelBtn: {
    minHeight: 44, justifyContent: 'center', alignItems: 'center',
    borderRadius: 26, backgroundColor: '#FBDCE6', marginTop: 10,
  },
  cancelText: { color: '#9D174D', fontWeight: '700' },
  showMoreBtn: {
    minHeight: 48, flexDirection: 'row', gap: 6, justifyContent: 'center',
    alignItems: 'center', borderRadius: 24, backgroundColor: '#EFE9FB',
    borderWidth: 1, borderColor: '#D9CFF5', marginBottom: 12,
  },
  showMoreText: { color: '#5B4BC4', fontWeight: '700', fontSize: 15 },

  darkRow: { flexDirection: 'row', gap: 14, marginBottom: 14 },
  darkCard: { flex: 1, backgroundColor: '#F7F0FE', borderRadius: 26, padding: 20, minHeight: 118, justifyContent: 'center', shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
  darkLab: { fontSize: 14, color: '#4B4560', fontWeight: '600' },
  darkVal: { fontSize: 34, fontWeight: '800', color: '#171233', marginTop: 8 },
  darkSub: { fontSize: 12, color: '#5B4BC4', marginTop: 6, fontWeight: '600' },
  learningCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#E7E4FB', borderRadius: 26, padding: 20, marginBottom: 14, shadowColor: '#8B7AC8', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 8, elevation: 5 },
  learningIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#F7F0FE', alignItems: 'center', justifyContent: 'center' },
  learningTitle: { fontSize: 16, fontWeight: 'bold', color: '#171233', marginBottom: 4 },
  learningSub: { fontSize: 12, color: '#4B4560' },
  emergencyCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#FBDCE6', borderRadius: 26, padding: 20, borderWidth: 1, borderColor: '#F0B8CC' },
  emergencyCardCalm: { backgroundColor: '#EAF6EC', borderColor: '#BFE3C6' },
  emergencyTextCalm: { color: '#1E6B34' },
  emergencyCardWarn: { backgroundColor: '#FDEBD7', borderColor: '#F2C894' },
  emergencyTextWarn: { color: '#8A4B00' },
  emergencyLab: { fontSize: 15, fontWeight: '700', color: '#9D174D' },
  emergencyVal: { fontSize: 26, fontWeight: '800', color: '#9D174D', marginTop: 4 },
  reviewBtn: { backgroundColor: '#B3261E', borderRadius: 999, paddingHorizontal: 20, minHeight: 46, justifyContent: 'center' },
  reviewText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  metricCard: { backgroundColor: '#EFE9FB', borderRadius: 26, padding: 22, marginBottom: 16, borderWidth: 1, borderColor: '#D9CFF5' },
  metricLab: { fontSize: 14, color: '#4B4560', fontWeight: '600' },
  metricVal: { fontSize: 32, fontWeight: '800', color: '#171233', marginTop: 6 },
  metricBtn: { minHeight: 46, justifyContent: 'center', marginTop: 10 },
  barRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 20 },
  barCol: { flex: 1, alignItems: 'center', gap: 6 },
  bar: { width: 26, borderRadius: 8, backgroundColor: '#2E6BD8' },
  barCount: { fontSize: 12, fontWeight: '700', color: '#171233' },
  barLab: { fontSize: 11, color: '#4B4560' },
});
