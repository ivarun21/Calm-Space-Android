import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { decryptBookingRows } from '@/lib/privateData';
import { Alert } from '@/lib/appAlert';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { normalizeSessionTime } from '@/lib/bookingSlots';
import { useAuth } from '@/providers/AuthProvider';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import {
  AdminBooking, BOOKING_STATUS_FILTERS, bookingStatusCounts,
  filterAdminBookings, isCancellableBooking, normalizeAdminBooking, todayIsoDate,
} from '@/lib/adminOverview';

interface Props {
  onOpenSos: () => void;
  onOpenReports: () => void;
  onOpenLearning?: () => void;
  onOpenUsers?: () => void;
  onOpenModeration?: () => void;
  onAnnounce?: () => void;
  onOpenSettings?: () => void;
  // Send Announcement yahin Overview mein, Recent Bookings ke upar.
  announcementSender?: React.ReactNode;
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
export function AdminOverview({ onOpenSos, onOpenReports, onOpenLearning, onOpenUsers, onOpenModeration, onAnnounce, onOpenSettings, announcementSender }: Props) {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const [counts, setCounts] = useState<Record<string, Count>>({});
  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  const [bookingsUnavailable, setBookingsUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [bookingsExpanded, setBookingsExpanded] = useState(false);

  const load = useCallback(async () => {
    // Aakhri copy turant dikhao, taaza peeche se aayegi.
    if (accountId) {
      const cached = peekScreenCache<{ counts: Record<string, Count>; bookings: AdminBooking[] }>(
        accountId, 'admin-overview');
      if (cached) {
        setCounts(cached.counts);
        setBookings(cached.bookings);
        setLoading(false);
      }
    }
    const today = todayIsoDate();
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    // Ginti aur booking list ek saath — pehle ginti khatm hone ka
    // wait karke phir booking aati thi, dugna time lagta tha.
    const [pending, todays, sos, help, reports, bookingResult] =
      await Promise.all([
        headCount('book_request', (q) => q.eq('status', 'pending')),
        headCount('book_request', (q) => q.eq('session_date', today).in('status', ['pending', 'approved'])),
        headCount('student_locations', (q) => q.gte('created_at', dayAgo)),
        headCount('help'),
        headCount('content_reports', (q) => q.eq('status', 'pending')),
        supabase
          .from('book_request')
          .select('id, student_id, expert_id, student_name, expert_name, user_name, session_date, session_time, status, session_type, notes, reason, created_at')
          .order('created_at', { ascending: false })
          .limit(50)
          .then((r) => r, () => ({ data: null, error: new Error('unavailable') })),
      ]);
    const nextCounts = { pending, todays, sos, help, reports };
    setCounts(nextCounts);
    let nextBookings: AdminBooking[] = [];
    if (bookingResult.error) {
      setBookingsUnavailable(true);
    } else {
      const decryptedRows = accountId ? await decryptBookingRows(bookingResult.data ?? [], accountId) : (bookingResult.data ?? []);
      nextBookings = decryptedRows.map((row: any) => normalizeAdminBooking(row));
      setBookings(nextBookings);
      setBookingsUnavailable(false);
      if (accountId) {
        saveScreenCache(accountId, 'admin-overview',
          { counts: nextCounts, bookings: nextBookings });
      }
    }
    setLoading(false);
  }, [accountId]);

  useEffect(() => { void load(); }, [load]);

  const visible = useMemo(
    () => filterAdminBookings(bookings, statusFilter, query),
    [bookings, statusFilter, query],
  );
  const statusCounts = useMemo(() => bookingStatusCounts(bookings), [bookings]);
  // Lambi list pehle chhoti: kuch hi booking dikhen, Show more par saari.
  const shownBookings = bookingsExpanded ? visible : visible.slice(0, 5);

  const cancelBooking = async (booking: AdminBooking) => {
    if (cancellingId) return;
    setCancellingId(booking.id);
    try {
      const { data, error } = await supabase
        .from('book_request')
        .update({ status: 'cancelled' })
        .eq('id', booking.id)
        .eq('status', booking.status)
        .select('id, status')
        .maybeSingle();
      if (error || data?.status !== 'cancelled') throw new Error('not confirmed');
      // Slot wapas khaali karo taaki koi aur book kar sake.
      const isPeer = booking.sessionType === 'peer_listener';
      const table = isPeer ? 'student_schedule' : 'expert_schedule';
      const ownerCol = isPeer ? 'peer_id' : 'expert_id';
      if (booking.expertId && booking.studentId) {
        await supabase.from(table)
          .update({ is_available: true, is_booked: false, booked_by: null })
          .eq(ownerCol, booking.expertId)
          .eq('date', booking.sessionDate)
          .eq('start_time', normalizeSessionTime(booking.sessionTime) ?? booking.sessionTime)
          .eq('booked_by', booking.studentId);
      }
      setBookings((prev) => {
        const next = prev.map((b) =>
          b.id === booking.id ? { ...b, status: 'cancelled' } : b);
        if (accountId) {
          saveScreenCache(accountId, 'admin-overview', { counts, bookings: next });
        }
        return next;
      });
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

  const cards: { key: string; label: string; icon: string; onPress?: () => void }[] = [
    { key: 'pending', label: 'Pending bookings', icon: 'time-outline', onPress: () => setStatusFilter('pending') },
    { key: 'todays', label: "Today's sessions", icon: 'calendar-outline' },
    { key: 'sos', label: 'SOS (24 hours)', icon: 'alert-circle-outline', onPress: onOpenSos },
    { key: 'help', label: 'Help messages', icon: 'help-circle-outline', onPress: onOpenReports },
    { key: 'reports', label: 'Pending reports', icon: 'flag-outline', onPress: onOpenReports },
  ];

  const weekBars = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    const key = d.toISOString().slice(0, 10);
    return { label: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()],
      count: bookings.filter((b) => String(b.createdAt ?? '').slice(0, 10) === key).length };
  });
  const maxBar = Math.max(1, ...weekBars.map((b) => b.count));
  const val = (k: string) => loading && counts[k] === undefined ? '…' : counts[k] ?? '—';

  return (
    <View>
      <View style={styles.headerRow}>
        <Text style={styles.heading}>System Health</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={styles.operationalPill}>
            <Text style={styles.operationalText}>◎ {loading ? 'Loading' : 'Operational'}</Text>
          </View>
          <TouchableOpacity onPress={() => { void load(); }} style={styles.refreshBtn}
            accessibilityRole="button" accessibilityLabel="Refresh overview">
            <Ionicons name="refresh" size={18} color="#5C389E" />
            <Text style={styles.refreshText}>Refresh</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.darkRow}>
        <TouchableOpacity style={styles.darkCard} onPress={() => setStatusFilter('pending')}
          accessibilityRole="button" accessibilityLabel={`Pending bookings: ${counts.pending ?? 'not available'}`}>
          <Text style={styles.darkLab}>Pending Bookings</Text>
          <Text style={styles.darkVal}>{val('pending')}</Text>
          <Text style={styles.darkSub}>Tap to filter below</Text>
        </TouchableOpacity>
        <View style={styles.darkCard} accessible accessibilityLabel={`Today's sessions: ${counts.todays ?? 'not available'}`}>
          <Text style={styles.darkLab}>Today's Sessions</Text>
          <Text style={styles.darkVal}>{val('todays')}</Text>
          <Text style={styles.darkSub}>Pending + approved</Text>
        </View>
      </View>

      <View style={styles.emergencyCard}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.emergencyLab}>Emergency Alerts</Text>
          <Text style={styles.emergencyVal}>{val('sos')} Active</Text>
          <Text style={styles.note}>SOS shared in last 24 hours</Text>
        </View>
        <TouchableOpacity onPress={onOpenSos} style={styles.reviewBtn}
          accessibilityRole="button" accessibilityLabel="Review SOS locations">
          <Text style={styles.reviewText}>Review</Text>
        </TouchableOpacity>
      </View>

      <Text style={[styles.heading, { marginTop: 24 }]}>Key Metrics</Text>
      <View style={styles.metricCard}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View>
            <Text style={styles.metricLab}>Bookings (7d)</Text>
            <Text style={styles.metricVal}>{weekBars.reduce((a, b) => a + b.count, 0)}</Text>
          </View>
          <Ionicons name="people-outline" size={22} color="#7FB3D9" />
        </View>
        <View style={styles.barRow}>
          {weekBars.map((b, i) => (
            <View key={i} style={styles.barCol}>
              <Text style={styles.barCount}>{b.count}</Text>
              <View style={[styles.bar, { height: 14 + (b.count / maxBar) * 74 }]} />
              <Text style={styles.barLab}>{b.label}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.metricCard}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View>
            <Text style={styles.metricLab}>Help + Reports</Text>
            <Text style={styles.metricVal}>
              {(counts.help ?? 0) + (counts.reports ?? 0)}
            </Text>
            <Text style={styles.metricSub}>Help {val('help')} · Pending reports {val('reports')}</Text>
          </View>
          <Ionicons name="heart-outline" size={22} color="#E8A33D" />
        </View>
        <TouchableOpacity onPress={onOpenReports} style={styles.metricBtn}
          accessibilityRole="button" accessibilityLabel="Open help messages and reports">
          <Text style={styles.metricBtnText}>Review in Settings ›</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity onPress={onOpenReports} style={styles.engagementRow}
        accessibilityRole="button" accessibilityLabel={`Help messages: ${counts.help ?? 'not available'}`}>
        <View style={styles.engagementIcon}><Ionicons name="chatbubbles-outline" size={20} color="#C3A6E8" /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.engagementLab}>Help Messages</Text>
          <Text style={styles.engagementVal}>{val('help')}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#8A8F98" />
      </TouchableOpacity>

      <Text style={[styles.heading, { marginTop: 24 }]}>Quick Actions</Text>
      <View style={styles.quickGrid}>
        {([
          ['people-outline', 'User Mgmt', onOpenUsers],
          ['shield-checkmark-outline', 'Moderation', onOpenModeration],
          ['megaphone-outline', 'Announce', onAnnounce],
          ['settings-outline', 'Settings', onOpenSettings],
        ] as const).map(([icon, label, onPress]) => (
          <TouchableOpacity key={label} onPress={onPress} disabled={!onPress} style={styles.quickBtn}
            accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !onPress }}>
            <Ionicons name={icon} size={24} color="#7FB3D9" />
            <Text style={styles.quickText}>{label}</Text>
          </TouchableOpacity>
        ))}
        {onOpenLearning && (
          <TouchableOpacity onPress={onOpenLearning} style={styles.quickBtn}
            accessibilityRole="button" accessibilityLabel="Open learning support and resource upload">
            <Ionicons name="book-outline" size={24} color="#7FB3D9" />
            <Text style={styles.quickText}>Learning Support</Text>
          </TouchableOpacity>
        )}
      </View>

      {announcementSender ? <View style={{ marginTop: 20 }}>{announcementSender}</View> : null}

      <Text style={[styles.heading, { marginTop: 20 }]}>Recent bookings</Text>
      <TextInput
        value={query}
        onChangeText={(t) => setQuery(t.replace(/[\u0000-\u001F\u007F]/g, ''))}
        placeholder="Search student or expert..."
        placeholderTextColor="#8B7BB5"
        style={styles.search}
        maxLength={INPUT_LIMITS.search}
        returnKeyType="search"
        accessibilityLabel="Search bookings"
      />
      <View style={styles.chips}>
        {BOOKING_STATUS_FILTERS.map((status) => (
          <TouchableOpacity
            key={status}
            onPress={() => setStatusFilter(status)}
            style={[styles.chip, statusFilter === status && styles.chipActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: statusFilter === status }}
            accessibilityLabel={`Show ${status} bookings`}
          >
            <Text style={[styles.chipText, statusFilter === status && styles.chipTextActive]}>
              {status} ({statusCounts[status] ?? 0})
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator color="#7452C2" accessibilityLabel="Loading bookings" />
      ) : bookingsUnavailable ? (
        <Text style={styles.note}>Bookings are not available to admin yet.</Text>
      ) : visible.length === 0 ? (
        <Text style={styles.note}>No bookings found.</Text>
      ) : shownBookings.map((booking) => (
        <View key={booking.id} style={styles.bookingCard}>
          <Text style={styles.bookingTitle} numberOfLines={2}>
            {booking.studentName} → {booking.expertName}
          </Text>
          <Text style={styles.note}>
            {booking.sessionDate} • {booking.sessionTime} • {booking.status}
            {booking.sessionType ? ` • ${booking.sessionType.replace(/_/g, ' ')}` : ''}
          </Text>
          {booking.reason ? (
            <Text style={styles.note} numberOfLines={3}>Reason: {booking.reason}</Text>
          ) : null}
          {isCancellableBooking(booking) && (
            <TouchableOpacity
              style={styles.cancelBtn}
              disabled={cancellingId === booking.id}
              onPress={() => confirmCancel(booking)}
              accessibilityRole="button"
              accessibilityLabel={`Cancel booking of ${booking.studentName}`}
            >
              <Text style={styles.cancelText}>
                {cancellingId === booking.id ? 'Cancelling...' : 'Cancel booking'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
      {visible.length > 5 && (
        <TouchableOpacity
          style={styles.showMoreBtn}
          onPress={() => setBookingsExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={bookingsExpanded ? 'Show fewer bookings' : `Show all ${visible.length} bookings`}
          accessibilityState={{ expanded: bookingsExpanded }}
        >
          <Text style={styles.showMoreText}>
            {bookingsExpanded ? 'Show less' : `Show more (${visible.length - 5} more)`}
          </Text>
          <Ionicons name={bookingsExpanded ? 'chevron-up' : 'chevron-down'} size={18} color="#5C389E" />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 21, fontWeight: '800', color: '#111318', marginBottom: 14 },
  refreshBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44,
    paddingHorizontal: 14, borderRadius: 22, backgroundColor: '#EFE6FA',
  },
  refreshText: { color: '#5C389E', fontWeight: '600' },
  cardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  countCard: {
    width: '31%', minHeight: 96, backgroundColor: '#FFFFFF', borderRadius: 16,
    borderWidth: 1, borderColor: '#E2D5F0', padding: 12, justifyContent: 'center',
  },
  countValue: { fontSize: 24, fontWeight: '700', color: '#35215E', marginVertical: 4 },
  countLabel: { fontSize: 12, color: '#5F4B8B' },
  search: {
    backgroundColor: '#FBF8FE', color: '#35215E', padding: 14, minHeight: 52,
    borderRadius: 12, fontSize: 16, borderWidth: 1, borderColor: '#E2D5F0', marginBottom: 10,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: 14,
    borderRadius: 22, backgroundColor: '#EFE6FA',
  },
  chipActive: { backgroundColor: '#7452C2' },
  chipText: { color: '#5C389E', fontWeight: '600', textTransform: 'capitalize' },
  chipTextActive: { color: '#FFFFFF' },
  note: { fontSize: 14, color: '#5F4B8B', marginTop: 4 },
  bookingCard: {
    backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, marginBottom: 12,
    borderWidth: 1, borderColor: '#E2D5F0',
  },
  bookingTitle: { fontSize: 16, fontWeight: '700', color: '#35215E' },
  cancelBtn: {
    minHeight: 44, justifyContent: 'center', alignItems: 'center',
    borderRadius: 22, backgroundColor: '#FBE9EE', marginTop: 10,
  },
  cancelText: { color: '#C94F6D', fontWeight: '700' },
  showMoreBtn: {
    minHeight: 48, flexDirection: 'row', gap: 6, justifyContent: 'center',
    alignItems: 'center', borderRadius: 24, backgroundColor: '#EFE6FA',
    borderWidth: 1, borderColor: '#E2D5F0', marginBottom: 12,
  },
  showMoreText: { color: '#5C389E', fontWeight: '700', fontSize: 15 },

  operationalPill: { backgroundColor: '#DCE8D8', borderRadius: 18, paddingHorizontal: 14, minHeight: 36, justifyContent: 'center' },
  operationalText: { fontSize: 13, fontWeight: '700', color: '#2E6B3E' },
  darkRow: { flexDirection: 'row', gap: 14, marginBottom: 14 },
  darkCard: { flex: 1, backgroundColor: '#16283F', borderRadius: 22, padding: 20, minHeight: 118, justifyContent: 'center' },
  darkLab: { fontSize: 14, color: 'rgba(255,255,255,0.85)', fontWeight: '600' },
  darkVal: { fontSize: 34, fontWeight: '800', color: '#FFFFFF', marginTop: 8 },
  darkSub: { fontSize: 12, color: '#7FB069', marginTop: 6, fontWeight: '600' },
  emergencyCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#FDECEC', borderRadius: 22, padding: 20, borderWidth: 1, borderColor: '#F3C6C6' },
  emergencyLab: { fontSize: 15, fontWeight: '700', color: '#C94F6D' },
  emergencyVal: { fontSize: 26, fontWeight: '800', color: '#C94F6D', marginTop: 4 },
  reviewBtn: { backgroundColor: '#B3261E', borderRadius: 20, paddingHorizontal: 20, minHeight: 46, justifyContent: 'center' },
  reviewText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  metricCard: { backgroundColor: '#2E4356', borderRadius: 24, padding: 22, marginBottom: 16 },
  metricLab: { fontSize: 14, color: 'rgba(255,255,255,0.85)', fontWeight: '600' },
  metricVal: { fontSize: 32, fontWeight: '800', color: '#FFFFFF', marginTop: 6 },
  metricSub: { fontSize: 13, color: 'rgba(255,255,255,0.8)', marginTop: 6 },
  metricBtn: { minHeight: 46, justifyContent: 'center', marginTop: 10 },
  metricBtnText: { color: '#7FB3D9', fontWeight: '700', fontSize: 15 },
  barRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 20 },
  barCol: { flex: 1, alignItems: 'center', gap: 6 },
  bar: { width: 26, borderRadius: 6, backgroundColor: '#2E9BE6' },
  barCount: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  barLab: { fontSize: 11, color: 'rgba(255,255,255,0.75)' },
  engagementRow: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#2E4356', borderRadius: 22, padding: 18, minHeight: 76 },
  engagementIcon: { width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(195,166,232,0.25)', alignItems: 'center', justifyContent: 'center' },
  engagementLab: { fontSize: 14, color: 'rgba(255,255,255,0.85)', fontWeight: '600' },
  engagementVal: { fontSize: 22, fontWeight: '800', color: '#FFFFFF', marginTop: 2 },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  quickBtn: { width: '48%', minHeight: 96, borderRadius: 22, backgroundColor: '#3D546E', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 14, paddingHorizontal: 10 },
  quickText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF', textAlign: 'center' },
});
