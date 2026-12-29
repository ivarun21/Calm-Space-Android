import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { facultyLabel } from '@/constants/courses';
import { supabase } from '@/lib/supabase';
import { decryptBookingRows } from '@/lib/privateData';
import { canDecideBooking } from '@/lib/integrity';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import { RefreshConfig } from '@/constants/RefreshConfig';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { formatSlotTime, normalizeSessionTime } from '@/lib/bookingSlots';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { requestEventPush } from '@/lib/notificationService';
import { sessionsForStudent, summarizeProviderSessions } from '@/lib/providerSummary';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import {
  bookingStatusLabel, normalizeBookingStatus, type BookingStatus,
} from '@/lib/bookingStatus';

interface SessionRequest {
  id: string; // auto generated UUID
  student_id: string; // uuid
  student_name: string;
  student_registration_number: string | null;
student_email: string | null;
student_course: string | null;
notes: string | null;
  session_date: string;
  session_time: string;
  booking_mode: 'online' | 'offline';
  // Canonical status; cancelled bhi yahin hai, anjaan 'unknown'.
  status: BookingStatus | 'unknown';
  /** DB ka asal status; delete guard usi se match kare. */
  rawStatus: string;
  updated_at: string;
  expert_name: string;
  expert_registration_number: string;
  expert_id: string; // uuid
}


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);
// Pending requests always load in full so an old one can never hide
// behind newer rows; the rest arrive a page at a time.
const SESSION_PAGE_SIZE = 50;
const SESSION_SELECT = 'id, student_id, expert_id, student_name, student_registration_number, student_email, student_course, session_date, session_time, booking_mode, status, updated_at, created_at, notes, expert_name, expert_registration_number';

const isFutureSession = (session: SessionRequest): boolean => {
  const startTime = normalizeSessionTime(session.session_time);
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(session.session_date ?? '');
  if (!startTime || !dateMatch) return false;
  const [hour, minute] = startTime.split(':').map(Number);
  const startsAt = new Date(
    Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]),
    hour ?? 0, minute ?? 0);
  return startsAt.getTime() > Date.now();
};

export default function ExpertClientPage() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const { session } = useAuth();
  const { data: profile } = useProfile(session?.user.id);
  const profileId = profile?.id;

  const [sessionRequests, setSessionRequests] = useState<SessionRequest[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [actionInFlightId, setActionInFlightId] = useState<string | null>(null);
  const [hasMoreSessions, setHasMoreSessions] = useState(false);
  const [loadingMoreSessions, setLoadingMoreSessions] = useState(false);
  const nonPendingLoaded = useRef(0);
  const loadingMoreRef = useRef(false);
  const actionInFlight = useRef<Set<string>>(new Set());

  // Synchronous lock so a double-tap cannot approve/reject/delete twice.
  const beginAction = (id: string) => {
    if (actionInFlight.current.has(id)) return false;
    actionInFlight.current.add(id);
    setActionInFlightId(id);
    return true;
  };
  const endAction = (id: string) => {
    actionInFlight.current.delete(id);
    setActionInFlightId(current => (current === id ? null : current));
  };

  const autoRefreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Search is derived from the latest list, so a refresh keeps the filter.
  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sessionRequests;
    return sessionRequests.filter(session =>
      (session.student_name ?? '').toLowerCase().includes(q) ||
      String(session.student_registration_number ?? '').toLowerCase().includes(q) ||
      (session.status ?? '').toLowerCase().includes(q)
    );
  }, [sessionRequests, searchQuery]);
  // Spinner only on the very first load; background refreshes keep the
  // list on screen instead of flickering to a loading state.
  const hasLoadedOnceRef = useRef(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const loadRequestSeq = useRef(0);
  const loadInFlightRef = useRef<Promise<void> | null>(null);
  const [prevProfileId, setPrevProfileId] = useState<string | undefined>(undefined);
  if (profileId !== prevProfileId) {
    setPrevProfileId(profileId);
    if (profileId && !hasLoadedOnce) setLoading(true);
  }

  const toSessionRequests = useCallback(async (rows: any[], expertId: string): Promise<SessionRequest[]> => {
    const decryptedSessions = await decryptBookingRows(rows, expertId);
    return decryptedSessions.map(session => ({
      id: session.id,
      student_id: session.student_id,
      expert_id: session.expert_id,
      student_name: session.student_name || 'Unknown Student',
      student_registration_number: String(session.student_registration_number ?? 'N/A'),
      student_email: session.student_email || '',
      student_course: session.student_course || 'N/A',
      session_date: session.session_date || '',
      session_time: session.session_time || '',
      booking_mode: session.booking_mode || 'online',
      // Cancelled/anjaan ko pending mat banao.
      status: normalizeBookingStatus(session.status) ?? 'unknown',
      rawStatus: String(session.status ?? ''),
      updated_at: session.updated_at || session.created_at || '',
      notes: session.notes || '',
      expert_name: session.expert_name || '',
      expert_registration_number: String(session.expert_registration_number ?? '')
    }));
  }, []);

  // Pending first, then newest first.
  const sortSessions = useCallback((rows: SessionRequest[]) => [...rows].sort((a, b) =>
    Number(b.status === 'pending') - Number(a.status === 'pending') ||
    String(b.updated_at).localeCompare(String(a.updated_at))), []);

  const loadSessionData = useCallback(async (expertId: string) => {
    const requestSeq = ++loadRequestSeq.current;
    try {
      // Every pending request, however old, plus the newest page of
      // the rest (more pages stay loaded across refreshes).
      const wanted = Math.max(SESSION_PAGE_SIZE, nonPendingLoaded.current);
      // Pending aur baaki ek saath: pehle ek ke baad ek chalte the,
      // screen par deri dugni ho jati thi.
      const [firstPending, rest] = await Promise.all([
        supabase.from('book_request').select(SESSION_SELECT)
          .eq('expert_id', expertId).eq('status', 'pending')
          .order('updated_at', { ascending: false }).range(0, 499),
        supabase.from('book_request').select(SESSION_SELECT)
          .eq('expert_id', expertId).neq('status', 'pending')
          .order('updated_at', { ascending: false }).range(0, wanted - 1),
      ]);
      if (firstPending.error) throw firstPending.error;
      if (rest.error) throw rest.error;
      const pendingRows: any[] = [...(firstPending.data ?? [])];
      for (let from = 500; pendingRows.length >= from; from += 500) {
        const { data, error } = await supabase.from('book_request').select(SESSION_SELECT)
          .eq('expert_id', expertId).eq('status', 'pending')
          .order('updated_at', { ascending: false }).range(from, from + 499);
        if (error) throw error;
        pendingRows.push(...(data ?? []));
        if (!data || data.length < 500) break;
      }
      const restData = rest.data;

      // A slower earlier request must not overwrite a newer result.
      if (loadRequestSeq.current !== requestSeq) return { kind: 'stale' as const };
      const sessions = await toSessionRequests([...pendingRows, ...(restData ?? [])], expertId);
      if (loadRequestSeq.current !== requestSeq) return { kind: 'stale' as const };
      return {
        kind: 'ok' as const, requestSeq, sessions,
        restCount: restData?.length ?? 0, wanted,
      };
    } catch (error) {
      if (loadRequestSeq.current !== requestSeq) return { kind: 'stale' as const };
      logger.error('Error loading session requests:', error);
      return { kind: 'error' as const, requestSeq };
    }
  }, [toSessionRequests]);

  const applySessionRequests = useCallback(
    (result: Awaited<ReturnType<typeof loadSessionData>>) => {
      if (result.kind === 'stale' || loadRequestSeq.current !== result.requestSeq) return;
      if (result.kind === 'ok') {
        nonPendingLoaded.current = result.restCount;
        setHasMoreSessions(result.restCount >= result.wanted);
        setLoadError(false);
        setSessionRequests(sortSessions(result.sessions));
      } else {
        // Keep the previous list on a failed refresh instead of blanking it.
        setLoadError(true);
      }
      hasLoadedOnceRef.current = true;
      setHasLoadedOnce(true);
      setLoading(false);
    }, [sortSessions]);

  const loadSessionRequests = useCallback(async () => {
    if (!profileId) return;
    // Mount, focus, realtime aur poll ek saath teen load chala
    // dete the; ab ek hi load chalega, baaki usi ka intezaar karenge.
    if (loadInFlightRef.current) return loadInFlightRef.current;
    if (!hasLoadedOnceRef.current) setLoading(true);
    const run = (async () => {
      applySessionRequests(await loadSessionData(profileId));
    })();
    loadInFlightRef.current = run;
    try { await run; } finally {
      if (loadInFlightRef.current === run) loadInFlightRef.current = null;
    }
  }, [profileId, loadSessionData, applySessionRequests]);


  useEffect(() => { void loadSessionRequests(); }, [loadSessionRequests]);

  // Auto-refresh on screen focus
  useFocusEffect(useCallback(() => { void loadSessionRequests(); }, [loadSessionRequests]));

  // Setup auto-refresh interval (every 45 seconds) + Real-time subscription
  useEffect(() => {
    if (!profileId) return;

    // Real-time subscription helper se: channel band ho to backoff
    // resubscribe, SUBSCRIBED par catch-up reload.
    const stopRealtime = subscribeWithResubscribe(
      () => supabase
      .channel(uniqueChannelName(`expert_clients_${profileId}`))
      .on(
        'postgres_changes',
        {
          event: '*', // Listen to INSERT, UPDATE, DELETE
          schema: 'public',
          table: 'book_request',
          filter: `expert_id=eq.${profileId}`,
        },
        (payload) => {
          logger.debug('Session request changed');
          // Reload data immediately on any change
          void loadSessionRequests();
        }
      ),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        if (status === 'SUBSCRIBED') void loadSessionRequests();
      },
    );

    // Also keep polling as backup (every 45 seconds)
    autoRefreshIntervalRef.current = setInterval(() => {
      void loadSessionRequests();
    }, RefreshConfig.CLIENT_LIST_REFRESH_INTERVAL);

    return () => {
      stopRealtime();
      if (autoRefreshIntervalRef.current) {
        clearInterval(autoRefreshIntervalRef.current);
      }
    };
  }, [profileId, loadSessionRequests]);

  const loadMoreSessions = async () => {
    if (!profile || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMoreSessions(true);
    try {
      const from = nonPendingLoaded.current;
      const { data, error } = await supabase.from('book_request').select(SESSION_SELECT)
        .eq('expert_id', profile.id).neq('status', 'pending')
        .order('updated_at', { ascending: false })
        .range(from, from + SESSION_PAGE_SIZE - 1);
      if (error) throw error;
      const older = await toSessionRequests(data ?? [], profile.id);
      nonPendingLoaded.current = from + (data?.length ?? 0);
      setHasMoreSessions((data?.length ?? 0) >= SESSION_PAGE_SIZE);
      setSessionRequests(prev => {
        const seen = new Set(prev.map(row => row.id));
        return sortSessions([...prev, ...older.filter(row => !seen.has(row.id))]);
      });
    } catch (error) {
      logger.error('Error loading older session requests:', error);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMoreSessions(false);
    }
  };

  const handleSearch = (text: string) => {
    setSearchQuery(text);
  };

  /**
   * Free the schedule slot reserved for this request, whatever its status:
   * a pending booking already holds the slot (booking RPC), so rejecting
   * or deleting a pending request must release it too. booked_by is the
   * student UUID everywhere; the legacy registration-number value written
   * by older builds is also matched so those slots can still be freed,
   * without ever freeing a slot now held by someone else.
   */
  const freeSlotForSession = async (session: SessionRequest): Promise<boolean> => {
    const startTime = normalizeSessionTime(session.session_time);
    if (!startTime || !session.session_date) return false;
    const bookedByValues = [session.student_id, String(session.student_registration_number ?? '')]
      .filter((value, index, all) => value && value !== 'N/A' && all.indexOf(value) === index);
    for (const bookedBy of bookedByValues) {
      const expertReg = String(session.expert_registration_number ?? '');
      const ownerGuard = /^\d+$/.test(expertReg)
        ? `expert_id.eq.${session.expert_id},expert_registration_number.eq.${expertReg}`
        : `expert_id.eq.${session.expert_id}`;
      const { data, error } = await supabase
        .from('expert_schedule')
        .update({ is_available: true, is_booked: false, booked_by: null })
        .or(ownerGuard)
        .eq('date', session.session_date)
        .eq('start_time', startTime)
        .eq('booked_by', bookedBy)
        .select('id');
      if (!error && data?.length) return true;
      if (error) logger.error('Error freeing schedule slot:', error);
    }
    return false;
  };

  const onRefresh = async () => {
    await loadSessionRequests();
  };

  const handleConfirm = async (session: SessionRequest) => {
    // Clark-Wilson: well-formed transition + separation of duties.
    const decision = canDecideBooking({
      actorId: profile?.id, actorRole: 'EXPERT',
      requesterId: session.student_id, providerId: session.expert_id,
      currentStatus: session.status, nextStatus: 'approved',
    });
    if (!decision.ok) { Alert.alert('Cannot approve', decision.error); return; }
    Alert.alert(
      'Approve Session',
      `Approve and book session with ${session.student_name} on ${formatDate(session.session_date)} at ${formatSlotTime(session.session_time)}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Approve',
          onPress: async () => {
            if (!beginAction(session.id)) return;
            try {
              // Status guard + row check: only a still-pending request
              // can be approved, and success needs the updated row back.
              const { data: updated, error: bookingError } = await supabase
                .from('book_request')
                .update({
                  status: 'approved',
                  updated_at: new Date().toISOString()
                })
                .eq('id', session.id)
                .eq('status', 'pending')
                .select('id, status')
                .maybeSingle();

              if (bookingError || !updated || updated.status !== 'approved') {
                if (bookingError) logger.error('Error approving session:', bookingError);
                Alert.alert('Not approved', 'This request may have already changed. Refresh and try again.');
                await loadSessionRequests();
                return;
              }

              // Keep the slot reserved under the student's UUID (the same
              // booked_by format the booking RPC writes).
              const startTime = normalizeSessionTime(session.session_time);
              let slotConfirmed = false;
              if (startTime) {
                // booked_by guard: confirm only a slot still held by
                // this student (or a legacy unclaimed one) — never
                // overwrite a slot another student has since booked.
                const reg = String(session.student_registration_number ?? '');
                const bookedByGuard = /^\d+$/.test(reg)
                  ? `booked_by.is.null,booked_by.eq.${session.student_id},booked_by.eq.${reg}`
                  : `booked_by.is.null,booked_by.eq.${session.student_id}`;
                const expertReg = String(session.expert_registration_number ?? '');
                const ownerGuard = /^\d+$/.test(expertReg)
                  ? `expert_id.eq.${session.expert_id},expert_registration_number.eq.${expertReg}`
                  : `expert_id.eq.${session.expert_id}`;
                const { data: slotRows, error: scheduleError } = await supabase
                  .from('expert_schedule')
                  .update({
                    is_available: false,
                    is_booked: true,
                    booked_by: session.student_id
                  })
                  .or(ownerGuard)
                  .eq('date', session.session_date)
                  .eq('start_time', startTime)
                  .or(bookedByGuard)
                  .select('id');
                slotConfirmed = !scheduleError && Boolean(slotRows?.length);
                if (!slotConfirmed) {
                  logger.error('Warning: Could not update schedule slot:', scheduleError);
                }
              }

              void requestEventPush('booking', session.id);
              Alert.alert(
                slotConfirmed ? 'Success' : 'Approved with a warning',
                slotConfirmed
                  ? 'Session approved and booked successfully!'
                  : 'Session approved, but the schedule slot could not be confirmed. Please check your schedule.',
              );
              await loadSessionRequests();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred. Please try again.');
            } finally {
              endAction(session.id);
            }
          }
        }
      ]
    );
  };

  const handleReject = async (session: SessionRequest, mode: 'reject' | 'cancel' = 'reject') => {
    const decision = canDecideBooking({
      actorId: profile?.id, actorRole: 'EXPERT',
      requesterId: session.student_id, providerId: session.expert_id,
      currentStatus: session.status, nextStatus: 'rejected',
    });
    if (!decision.ok) { Alert.alert(mode === 'cancel' ? 'Cannot cancel' : 'Cannot reject', decision.error); return; }
    Alert.alert(
      mode === 'cancel' ? 'Cancel Session' : 'Reject Session',
      mode === 'cancel'
        ? `Cancel the approved session with ${session.student_name}? The slot will be freed.`
        : `Are you sure you want to reject the session with ${session.student_name}?`,
      [
        { text: mode === 'cancel' ? 'Keep Session' : 'Cancel', style: 'cancel' },
        {
          text: mode === 'cancel' ? 'Cancel Session' : 'Reject',
          style: 'destructive',
          onPress: async () => {
            if (!beginAction(session.id)) return;
            try {
              // Only pending/approved requests can be rejected; verify
              // the updated row instead of assuming the write landed.
              const { data: updated, error } = await supabase
                .from('book_request')
                .update({
                  status: 'rejected',
                  updated_at: new Date().toISOString()
                })
                .eq('id', session.id)
                .eq('status', session.rawStatus ?? session.status)
                .select('id, status')
                .maybeSingle();

              if (error || !updated || updated.status !== 'rejected') {
                if (error) logger.error('Error rejecting session:', error);
                Alert.alert(mode === 'cancel' ? 'Not cancelled' : 'Not rejected', 'This request may have already changed. Refresh and try again.');
                await loadSessionRequests();
                return;
              }

              // Pending requests hold a reserved slot too: always free it.
              const slotFreed = await freeSlotForSession(session);
              void requestEventPush('booking', session.id);
              Alert.alert(
                slotFreed ? 'Success' : (mode === 'cancel' ? 'Cancelled with a warning' : 'Rejected with a warning'),
                slotFreed
                  ? (mode === 'cancel' ? 'Session cancelled and slot freed.' : 'Session rejected and slot freed.')
                  : (mode === 'cancel'
                      ? 'Session cancelled, but its slot could not be freed. Please check your schedule.'
                      : 'Session rejected, but its slot could not be freed. Please check your schedule.'),
              );
              await loadSessionRequests();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred. Please try again.');
            } finally {
              endAction(session.id);
            }
          }
        }
      ]
    );
  };

  const handleComplete = async (session: SessionRequest) => {
    const decision = canDecideBooking({
      actorId: profile?.id, actorRole: 'EXPERT',
      requesterId: session.student_id, providerId: session.expert_id,
      currentStatus: session.status, nextStatus: 'complete',
    });
    if (!decision.ok) { Alert.alert('Cannot complete', decision.error); return; }
    // A future session cannot be completed before it happens.
    if (isFutureSession(session)) {
      Alert.alert('Session not started', 'This session can be marked as completed after it starts.');
      return;
    }
    Alert.alert(
      'Mark as Completed',
      `Mark the session with ${session.student_name} as completed?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Complete',
          onPress: async () => {
            if (!beginAction(session.id)) return;
            try {
              const { data: updated, error } = await supabase
                .from('book_request')
                .update({ status: 'complete', updated_at: new Date().toISOString() })
                .eq('id', session.id)
                .eq('expert_id', session.expert_id)
                .eq('status', session.rawStatus ?? session.status)
                .select('id, status')
                .maybeSingle();
              if (error || !updated || updated.status !== 'complete') {
                if (error) logger.error('Error completing session:', error);
                Alert.alert('Not completed', 'This session may have already changed. Refresh and try again.');
                await loadSessionRequests();
                return;
              }
              const slotFreed = await freeSlotForSession(session);
              void requestEventPush('booking', session.id);
              Alert.alert(
                slotFreed ? 'Success' : 'Completed with a warning',
                slotFreed
                  ? 'Session marked as completed and slot freed.'
                  : 'Session marked as completed, but its slot could not be freed. Please check your schedule.',
              );
              await loadSessionRequests();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred. Please try again.');
            } finally {
              endAction(session.id);
            }
          }
        }
      ]
    );
  };

  const handleDelete = async (session: SessionRequest) => {
    Alert.alert(
      'Delete Session Request',
      `Are you sure you want to permanently delete this session request from ${session.student_name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            if (!beginAction(session.id)) return;
            try {
              // Delete only this expert's own request, only if the
              // status is still what this screen saw, and confirm a
              // row was actually removed. Another provider's booking
              // can never be deleted from here.
              if (!profile?.id || session.expert_id !== profile.id) {
                Alert.alert('Not permitted', 'You can only delete your own session requests.');
                return;
              }
              const { data: deleted, error } = await supabase
                .from('book_request')
                .delete()
                .eq('id', session.id)
                .eq('expert_id', profile.id)
                .eq('status', session.rawStatus ?? session.status)
                .select('id');

              if (error || !deleted?.length) {
                if (error) logger.error('Error deleting session:', error);
                Alert.alert('Not deleted', 'This request may have already changed. Refresh and try again.');
                await loadSessionRequests();
                return;
              }

              // Pending/approved requests hold a reserved slot: free it.
              // (For an already-rejected request the booked_by guard in
              // freeSlotForSession prevents freeing someone else's slot.)
              const slotFreed = session.status === 'rejected'
                ? true
                : await freeSlotForSession(session);
              Alert.alert(
                slotFreed ? 'Success' : 'Deleted with a warning',
                slotFreed
                  ? 'Session request deleted and slot freed.'
                  : 'Session request deleted, but its slot could not be freed. Please check your schedule.',
              );
              await loadSessionRequests();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred. Please try again.');
            } finally {
              endAction(session.id);
            }
          }
        }
      ]
    );
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending': return '#8A5A12';
      case 'approved': return '#2F6B45';
      case 'rejected': return '#5B4BC4';
      case 'complete': return '#5B4BC4';
      case 'cancelled': return '#6E6A85';
      default: return '#6E6A85';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'pending': return 'hourglass-outline' as const;
      case 'approved': return 'checkmark-circle-outline' as const;
      case 'rejected': return 'close-circle-outline' as const;
      case 'complete': return 'checkmark-done-outline' as const;
      case 'cancelled': return 'close-circle-outline' as const;
      default: return 'clipboard-outline' as const;
    }
  };

  const formatDate = (dateString: string) => {
    if (!dateString) return 'Not specified';
    try {
      // Date-only values parse as UTC midnight; build them locally so the
      // displayed day never shifts.
      const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
      const date = dateOnly
        ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
        : new Date(dateString);
      if (Number.isNaN(date.getTime())) return 'Not specified';
      return date.toLocaleDateString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      });
    } catch {
      return dateString;
    }
  };

  const handleChatWithStudent = (session: SessionRequest) => {
    router.push({
      pathname: '/expert/expert-chat',
      params: { studentId: session.student_id}
    });
  };

  const renderSessionCard = (session: SessionRequest, index: number) => (
    <View key={`session-${session.id}-${index}`} style={styles.sessionCard}>
      {/* Status Badge and Chat Button */}
      <View style={styles.sessionHeader}>
        <View style={[styles.sessionStatusBadge, { backgroundColor: getStatusColor(session.status) + '20' }]}>
          <Ionicons name={getStatusIcon(session.status)} size={15} color={getStatusColor(session.status)} />
          <Text style={[styles.sessionStatusText, { color: getStatusColor(session.status) }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            {bookingStatusLabel(session.status)}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.chatIconButton}
          onPress={() => handleChatWithStudent(session)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Chat with ${session.student_name}`}
        >
          <Ionicons name="chatbubble-ellipses" size={24} color={'#5B4BC4'} />
        </TouchableOpacity>
      </View>

      {/* Student Information */}
      <View style={styles.studentSection}>
        <Text style={[styles.sectionLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Student Details</Text>
        <View style={styles.studentInfo}>
          <View style={styles.infoRow}>
            <Ionicons name="person" size={18} color={'#5B4BC4'} />
            <Text style={[styles.studentName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{session.student_name}</Text>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="card-outline" size={18} color="#4B4560" />
            <Text style={styles.infoText}>ID: {session.student_registration_number}</Text>
          </View>
          {!!session.student_email && (
            <View style={styles.infoRow}>
              <Ionicons name="mail-outline" size={18} color="#4B4560" />
              <Text style={styles.infoText}>{session.student_email}</Text>
            </View>
          )}
          {!!session.student_course && session.student_course !== 'N/A' && (
            <View style={styles.infoRow}>
              <Ionicons name="school-outline" size={18} color="#4B4560" />
              <Text style={styles.infoText}>{facultyLabel(session.student_course) || session.student_course}</Text>
            </View>
          )}
          <View style={styles.infoRow}>
            <Ionicons name="repeat-outline" size={18} color="#4B4560" />
            <Text style={styles.infoText}>
              {sessionsForStudent(sessionRequests, session) > 1
                ? `Returning student · ${sessionsForStudent(sessionRequests, session)} sessions booked`
                : 'First session with you'}
            </Text>
          </View>
        </View>
      </View>

      {/* Session Details */}
      <View style={styles.sessionSection}>
        <Text style={[styles.sectionLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Session Details</Text>
        <View style={styles.sessionDetails}>
          <View style={styles.detailRow}>
            <Ionicons name="calendar-outline" size={18} color="#5B4BC4" />
            <View style={styles.detailContent}>
              <Text style={[styles.detailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Date</Text>
              <Text style={[styles.detailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{formatDate(session.session_date)}</Text>
            </View>
          </View>
          <View style={styles.detailRow}>
            <Ionicons name="time-outline" size={18} color="#5B4BC4" />
            <View style={styles.detailContent}>
              <Text style={[styles.detailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Time</Text>
              <Text style={[styles.detailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{session.session_time ? formatSlotTime(session.session_time) : 'Not specified'}</Text>
            </View>
          </View>
          {!!session.booking_mode && (
            <View style={styles.detailRow}>
              <Ionicons name={session.booking_mode === 'online' ? 'globe-outline' : 'business-outline'} size={18} color="#5B4BC4" />
              <View style={styles.detailContent}>
                <Text style={[styles.detailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Mode</Text>
                <Text style={[styles.detailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {session.booking_mode === 'online' ? 'Online Session' : 'Offline Session'}
                </Text>
              </View>
            </View>
          )}
          {!!session.notes && (
            <View style={styles.detailRow}>
              <Ionicons name="document-text-outline" size={18} color="#5B4BC4" />
              <View style={styles.detailContent}>
                <Text style={[styles.detailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Notes</Text>
                <Text style={[styles.detailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{session.notes}</Text>
              </View>
            </View>
          )}
        </View>
      </View>

      {/* Request Info */}
      <View style={styles.requestInfo}>
        <Text style={styles.requestedAt}>
          Last Updated: {formatDate(session.updated_at)}
        </Text>
      </View>

      {/* Action Buttons */}
      <View style={styles.actionButtons}>
        {session.status === 'pending' && (
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[styles.actionButton, styles.confirmButton, actionInFlightId === session.id && styles.disabledButton]}
              onPress={() => handleConfirm(session)}
              activeOpacity={0.7}
              disabled={actionInFlightId === session.id}
              accessibilityState={{ disabled: actionInFlightId === session.id, busy: actionInFlightId === session.id }}
            >
              <Ionicons name="checkmark-circle" size={20} color="#fff" style={{ flexShrink: 0 }} />
              <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Approve</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionButton, styles.rejectButton, actionInFlightId === session.id && styles.disabledButton]}
              onPress={() => handleReject(session)}
              activeOpacity={0.7}
              disabled={actionInFlightId === session.id}
              accessibilityState={{ disabled: actionInFlightId === session.id, busy: actionInFlightId === session.id }}
            >
              <Ionicons name="close-circle" size={20} color="#fff" style={{ flexShrink: 0 }} />
              <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Reject</Text>
            </TouchableOpacity>
          </View>
        )}

        {session.status === 'approved' && (
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[styles.actionButton, styles.confirmButton, actionInFlightId === session.id && styles.disabledButton]}
              onPress={() => handleComplete(session)}
              activeOpacity={0.7}
              disabled={actionInFlightId === session.id}
              accessibilityState={{ disabled: actionInFlightId === session.id, busy: actionInFlightId === session.id }}
            >
              <Ionicons name="checkmark-done" size={20} color="#fff" style={{ flexShrink: 0 }} />
              <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Complete</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionButton, styles.rejectButton, actionInFlightId === session.id && styles.disabledButton]}
              onPress={() => handleReject(session, 'cancel')}
              activeOpacity={0.7}
              disabled={actionInFlightId === session.id}
              accessibilityState={{ disabled: actionInFlightId === session.id, busy: actionInFlightId === session.id }}
            >
              <Ionicons name="close-circle" size={20} color="#fff" style={{ flexShrink: 0 }} />
              <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity
          style={[styles.actionButton, styles.deleteButton, actionInFlightId === session.id && styles.disabledButton]}
          onPress={() => handleDelete(session)}
          activeOpacity={0.7}
          disabled={actionInFlightId === session.id}
          accessibilityState={{ disabled: actionInFlightId === session.id, busy: actionInFlightId === session.id }}
        >
          <Ionicons name="trash" size={20} color="#fff" style={{ flexShrink: 0 }} />
          <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Delete</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <KeyboardAvoidingView style={[styles.container, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {/* Header */}
      <ScreenHeader
        title="Session Requests"
        icon="people-outline"
        subtitle={`${(searchQuery ? filteredSessions.length : sessionRequests.length)} request${(searchQuery ? filteredSessions.length : sessionRequests.length) !== 1 ? 's' : ''}`}
        left={<BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />}
        right={(
          <TouchableOpacity
            onPress={onRefresh}
            style={styles.refreshButton}
            accessibilityRole="button"
            accessibilityLabel="Refresh session requests"
          >
            <Ionicons name="refresh-outline" size={24} color="#171233" />
          </TouchableOpacity>
        )}
      />

      {/* Content */}
      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Search Bar */}
        <View style={styles.searchContainer}>
          <View style={styles.searchBar}>
            <Ionicons name="search-outline" size={20} color="#4B4560" style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search by student name, ID, or status..."
              placeholderTextColor="#6E6A85"
              value={searchQuery}
              onChangeText={handleSearch}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={INPUT_LIMITS.search}
              returnKeyType="search"
              accessibilityLabel="Search session requests"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => handleSearch('')} style={styles.clearButton} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={20} color="#4B4560" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* At a glance: today's load and pending decisions */}
        {sessionRequests.length > 0 && (() => {
          const now = new Date();
          const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
          const summary = summarizeProviderSessions(sessionRequests, todayKey);
          return (
            <View style={styles.summaryRow}>
              <View style={styles.summaryCard}>
                <Text style={[styles.summaryValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{summary.today}</Text>
                <Text style={[styles.summaryLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Today</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={[styles.summaryValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{summary.pending}</Text>
                <Text style={[styles.summaryLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Pending</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={[styles.summaryValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{summary.approved}</Text>
                <Text style={[styles.summaryLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Approved</Text>
              </View>
              <View style={styles.summaryCard}>
                <Text style={[styles.summaryValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{summary.uniqueStudents}</Text>
                <Text style={[styles.summaryLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Students</Text>
              </View>
            </View>
          );
        })()}

        {/* Session Requests List */}
        <View style={styles.clientsSection}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{searchQuery ? 'Search Results' : 'All Session Requests'}</Text>
            <View style={styles.clientCount}>
              <Text style={[styles.clientCountText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{searchQuery ? filteredSessions.length : sessionRequests.length}</Text>
            </View>
          </View>

          {loading ? (
            null
          ) : loadError && sessionRequests.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="cloud-offline-outline" size={80} color="#D9CFF5" />
              <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Could Not Load Requests</Text>
              <Text style={styles.emptyText}>Check your connection. Requests will appear here when they load.</Text>
            </View>
          ) : sessionRequests.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="calendar-outline" size={80} color="#D9CFF5" />
              <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No Session Requests</Text>
              <Text style={styles.emptyText}>
                Student session requests will appear here.
              </Text>
            </View>
          ) : (filteredSessions.length === 0 && !!searchQuery) ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="search-outline" size={80} color="#D9CFF5" />
              <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No Results Found</Text>
              <Text style={styles.emptyText}>
                No session requests match your search for &quot;{searchQuery}&quot;.{'\n'}
                Try searching by student name, ID, or status.
              </Text>
            </View>
          ) : (
            filteredSessions.map((session, index) => renderSessionCard(session, index))
          )}
          {hasMoreSessions && !loading ? (
            <TouchableOpacity activeOpacity={0.85} style={styles.loadMoreButton}
              onPress={() => { void loadMoreSessions(); }}
              disabled={loadingMoreSessions}
              accessibilityRole="button" accessibilityLabel="Load older session requests"
              accessibilityState={{ disabled: loadingMoreSessions, busy: loadingMoreSessions }}>
              {loadingMoreSessions
                ? <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Loading...</Text>
                : <Text style={[styles.loadMoreText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Load older requests</Text>}
            </TouchableOpacity>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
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
    justifyContent: 'space-between',
    elevation: 0,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0,
    shadowRadius: 4,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: '#F7F0FE',
  },
  headerContent: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#171233',
  },
  headerSubtitle: {
    fontSize: 14,
    color: '#4B4560',
    marginTop: 2,
  },
  refreshButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: '#F7F0FE',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  searchContainer: {
    marginBottom: 20,
  },
  searchBar: {
    backgroundColor: '#F7F0FE',
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    paddingVertical: 4,
    elevation: 2,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    fontSize: 16,
    color: '#171233',
    paddingVertical: 0,
  },
  clearButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  clientsSection: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  sectionTitle: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
  },
  clientCount: {
    backgroundColor: '#5B4BC4',
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 4,
    minWidth: 24,
    alignItems: 'center',
  },
  clientCountText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
  },
  loadingContainer: {
    alignItems: 'center',
    padding: 40,
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    marginVertical: 10,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 14,
    color: '#4B4560',
  },
  loadMoreButton: {
    minHeight: 50, borderRadius: 999, backgroundColor: '#5B4BC4',
    alignItems: 'center', justifyContent: 'center', marginTop: 4,
  },
  loadMoreText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  emptyContainer: {
    alignItems: 'center',
    padding: 40,
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    marginVertical: 10,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#4B4560',
    marginTop: 15,
  },
  emptyText: {
    fontSize: 14,
    color: '#4B4560',
    textAlign: 'center',
    lineHeight: 20,
    marginTop: 8,
  },
  patientCard: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 20,
    marginBottom: 15,
    elevation: 3,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3.84,
  },
  patientHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 15,
  },
  patientNameSection: {
    flex: 1,
  },
  patientName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#5B4BC4',
    marginBottom: 2,
  },
  patientId: {
    fontSize: 12,
    color: '#4B4560',
    fontStyle: 'italic',
  },
  patientInfo: {
    marginBottom: 15,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  patientDetail: {
    fontSize: 14,
    color: '#4B4560',
    marginLeft: 8,
    flex: 1,
  },
  actionButtons: {
    width: '100%',
    flexDirection: 'column',
    gap: 10,
  },
  actionRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
  },
  chatButton: {
    flex: 1,
    backgroundColor: '#5B4BC4',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 16,
  },
  chatButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
    marginLeft: 5,
  },
  tabContainer: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F7F0FE',
    paddingVertical: 12,
    paddingHorizontal: 15,
    borderRadius: 20,
    elevation: 2,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  activeTab: {
    backgroundColor: '#5B4BC4',
  },
  tabText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#4B4560',
  },
  activeTabText: {
    color: '#fff',
  },
  tabBadge: {
    backgroundColor: '#5B4BC4',
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginLeft: 8,
    minWidth: 20,
    alignItems: 'center',
  },
  tabBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: 'bold',
  },
  sessionCard: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 20,
    marginBottom: 15,
    elevation: 3,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3.84,
  },
  sessionHeader: {
    marginBottom: 15,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  sessionStatusBadge: {
    flexShrink: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 24,
    alignSelf: 'flex-start',
  },
  chatIconButton: {
    flexShrink: 0,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: '#EFE9FB',
    elevation: 2,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  sessionStatusIcon: {
    fontSize: 16,
    marginRight: 6,
  },
  sessionStatusText: {
    flexShrink: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: '600',
  },
  sessionStudentInfo: {
    marginBottom: 15,
    paddingBottom: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#E7E4FB',
  },
  sessionStudentName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#5B4BC4',
    marginBottom: 4,
  },
  sessionStudentReg: {
    fontSize: 12,
    color: '#4B4560',
    fontStyle: 'italic',
    marginBottom: 2,
  },
  sessionStudentCourse: {
    fontSize: 14,
    color: '#4B4560',
  },
  sessionDetails: {
    marginBottom: 10,
  },
  sessionDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  sessionDetailIcon: {
    fontSize: 16,
    marginRight: 8,
    width: 24,
  },
  sessionDetailText: {
    fontSize: 14,
    color: '#4B4560',
    flex: 1,
  },
  sessionFooter: {
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#E7E4FB',
  },
  sessionRequestedAt: {
    fontSize: 12,
    color: '#4B4560',
    fontStyle: 'italic',
  },
  studentSection: {
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E7E4FB',
  },
  sessionSection: {
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E7E4FB',
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#4B4560',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 12,
  },
  studentInfo: {
    gap: 10,
  },
  studentName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#5B4BC4',
    flex: 1,
    minWidth: 0,
  },
  infoText: {
    fontSize: 15,
    color: '#4B4560',
    flex: 1,
    minWidth: 0,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  detailIcon: {
    fontSize: 20,
  },
  detailContent: {
    flex: 1,
    minWidth: 0,
  },
  detailLabel: {
    fontSize: 13,
    color: '#4B4560',
    marginBottom: 2,
  },
  detailValue: {
    fontSize: 15,
    color: '#171233',
    fontWeight: '500',
  },
  requestInfo: {
    marginBottom: 16,
  },
  requestedAt: {
    fontSize: 13,
    color: '#4B4560',
    fontStyle: 'italic',
  },
  actionButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 20,
    gap: 6,
  },
  confirmButton: {
    backgroundColor: '#7FB894',
  },
  rejectButton: {
    backgroundColor: '#7A68C8',
  },
  deleteButton: {
    flex: 0,
    alignSelf: 'stretch',
    backgroundColor: '#AC909C',
  },
  disabledButton: {
    opacity: 0.5,
  },
  actionButtonText: {
    flexShrink: 1,
    minWidth: 0,
    textAlign: 'center',
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },

  summaryRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  summaryCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#EFE9FB',
    borderRadius: 24,
    paddingVertical: 12,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  summaryValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#5B4BC4',
  },
  summaryLabel: {
    maxWidth: '100%',
    fontSize: 12,
    color: '#5B4BC4',
    marginTop: 2,
  },
});