import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, Modal } from 'react-native';
import { supabase } from '@/lib/supabase';
import { decryptBookingRows } from '@/lib/privateData';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import { RefreshConfig } from '@/constants/RefreshConfig';
import { logger } from '@/lib/logger';
import { fetchPublicProfileByRegistration } from '@/lib/publicProfiles';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { normalizeSessionTimeToDb } from '@/lib/peerScheduleSafety';
import { formatSlotTime } from '@/lib/bookingSlots';
import { roleLabel } from '@/lib/profileBio';
import { Alert } from '@/lib/appAlert';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { BackButton } from '@/components/BackButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { requestEventPush } from '@/lib/notificationService';
import { facultyLabel } from '@/constants/courses';
import { sessionsForStudent } from '@/lib/providerSummary';
import { AutoRetry } from '@/components/AutoRetry';
import {
  bookingStatusLabel, normalizeBookingStatus, type BookingStatus,
} from '@/lib/bookingStatus';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

interface ClientSession {
  id: string;
  studentId: string;
  studentName: string;
  studentReg: string;
  session_date: string;
  session_time: string;
  booking_mode?: 'online' | 'offline';
  // Canonical status; cancelled bhi yahin hai, anjaan 'unknown'.
  status: BookingStatus | 'unknown';
  notes?: string;
  studentCourse?: string;
  created_at: string;
}

interface ClientDetails extends ClientSession {
  studentType?: string;
}

// embedded: Peer page ke andar hi My Clients dikhta hai (Varun
// 26 Dec) — wahan apna header/back nahi, Peer page ka header hai.
export default function PeerClientsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const router = useRouter();
  const {session } = useAuth();
  const {data: profile} = useProfile(session?.user.id);
  const isPeer = profile?.type === 'PEER';

  // Peer-only route: non-peers who open it directly go home, and no
  // client data is loaded for them. profile is undefined while
  // loading, so only redirect on a real (loaded) profile answer.
  useEffect(() => {
    if (!embedded && session?.user.id && profile !== undefined && !isPeer) {
      router.replace('/student/student-home' as never);
    }
  }, [embedded, session?.user.id, profile, isPeer, router]);

  const [clients, setClients] = useState<ClientSession[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 8000);
    return () => clearTimeout(timer);
  }, []);
  // Legacy requests may carry only expert_id or only the registration
  // number; match either so no request stays hidden from the peer.
  const ownerFilter = profile?.registration_number
    ? `expert_id.eq.${profile.id},expert_registration_number.eq.${profile.registration_number}`
    : `expert_id.eq.${profile?.id}`;
  const slotOwnerFilter = profile?.registration_number
    ? `peer_id.eq.${profile.id},peer_registration_number.eq.${profile.registration_number}`
    : `peer_id.eq.${profile?.id}`;
  const [selectedFilter, setSelectedFilter] = useState<'all' | BookingStatus>('all');
  const [showFilterMenu, setShowFilterMenu] = useState(false);
  const [selectedClient, setSelectedClient] = useState<ClientDetails | null>(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [actionInFlightId, setActionInFlightId] = useState<string | null>(null);
  const actionInFlight = useRef<Set<string>>(new Set());
  // Synchronous lock so a double-tap cannot approve/reject/complete twice.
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
  // Latest peer registration, so a slow load for a previous account
  // can never publish its clients over the current account's list.
  const profileRegRef = useRef(profile?.registration_number);
  useLayoutEffect(() => {
    profileRegRef.current = profile?.registration_number;
  }, [profile?.registration_number]);
  const hasLoadedRef = useRef(false);
  // Only the latest load may publish its list.
  const loadSeqRef = useRef(0);
  const loadInFlightRef = useRef(false);
  const loadPendingRef = useRef(false);
  const clientLimitRef = useRef(200);

  const [hasLoadedClients, setHasLoadedClients] = useState(false);
  // Pehla load shuru hote hi spinner render me hi dikhe; background
  // refreshes (poll/realtime/focus) silent rehte hain, list flash nahi hoti.
  const clientLoadKey = isPeer && profile?.id ? profile.id : null;
  const [prevClientLoadKey, setPrevClientLoadKey] = useState(clientLoadKey);
  if (prevClientLoadKey !== clientLoadKey) {
    setPrevClientLoadKey(clientLoadKey);
    if (clientLoadKey && !hasLoadedClients) setLoading(true);
  }

  // Sirf data laao, state yahan mat badlo: effect apne async hisse
  // me result lagata hai, baaki caller loadClients se.
  const fetchClients = useCallback(async (): Promise<
    { clients: ClientSession[] } | { failed: true } | { unchanged: true } | null
  > => {
    const reg = profile?.registration_number;
    if (!profile?.id || !isPeer) return null;
    const requestSeq = ++loadSeqRef.current;
    try {
      // Load sessions where peer listener is the expert. Client email
      // is never selected: peer listeners chat in-app only.
      const { data, error } = await supabase
        .from('book_request')
        .select('id, student_id, user_name, student_name, student_registration_number, session_date, session_time, booking_mode, status, notes, reason, student_course, created_at')
        .or(ownerFilter)
        .order('created_at', { ascending: false })
        .limit(clientLimitRef.current);

      if (profileRegRef.current !== reg || loadSeqRef.current !== requestSeq) return null;
      if (error) {
        logger.error('Error loading clients:', error);
        return { failed: true };
      }
      if (!data) return { unchanged: true };
      const decryptedData = profile?.id ? await decryptBookingRows(data, profile.id) : data;
      const transformedClients: ClientSession[] = decryptedData.map(session => ({
        id: session.id?.toString() || `session_${Math.random()}`,
        studentId: session.student_id || '',
        studentName: (session.user_name || session.student_name || '').trim() || 'Unknown Student',
        studentReg: session.student_registration_number?.toString() || 'N/A',
        session_date: session.session_date || '',
        session_time: session.session_time || '',
        booking_mode: ['online', 'offline'].includes(String(session.booking_mode || '').toLowerCase())
          ? String(session.booking_mode).toLowerCase() as 'online' | 'offline' : undefined,
        // Cancelled/anjaan ko pending mat banao: cancelled sahi
        // dikhe, anjaan par Approve/Reject button na aaye.
        status: normalizeBookingStatus(session.status) ?? 'unknown',
        notes: session.notes || session.reason || '',
        studentCourse: session.student_course || '',
        created_at: session.created_at || ''
      }));
      if (loadSeqRef.current !== requestSeq) return null;
      // Pending requests first so an old pending request is never
      // buried under newer finished sessions.
      transformedClients.sort((a, b) =>
        (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1));
      hasLoadedRef.current = true;
      return { clients: transformedClients };
    } catch (error) {
      logger.error('Error loading clients:', error);
      return profileRegRef.current === reg && loadSeqRef.current === requestSeq
        ? { failed: true } : null;
    }
  }, [profile, isPeer, ownerFilter]);

  const loadClients = useCallback(async (silent = hasLoadedRef.current) => {
    if (!profile?.id || !isPeer) { setLoading(false); return; }
    // Ek samay par ek hi load: focus, realtime aur poll ek saath
    // teen load chala dete the, purane phone par screen atakti thi.
    if (loadInFlightRef.current) { loadPendingRef.current = true; return; }
    loadInFlightRef.current = true;
    try {
    if (!silent) setLoading(true);
    const result = await fetchClients();
    if (!result) return;
    if ('failed' in result) {
      setLoadError(true);
      if (!silent) setClients([]);
    } else if ('clients' in result) {
      setLoadError(false);
      setClients(result.clients);
      setHasLoadedClients(true);
    }
    setLoading(false);
    } finally {
      loadInFlightRef.current = false;
      // Beech mein aaya load chhoota nahi: ek baar phir chalao.
      if (loadPendingRef.current) {
        loadPendingRef.current = false;
        void loadClients();
      }
    }
  }, [profile, isPeer, fetchClients]);

  useEffect(() => {
    if (!isPeer || !profile) return;
    const silent = hasLoadedRef.current;
    void (async () => {
      const result = await fetchClients();
      if (!result) return;
      if ('failed' in result) {
        setLoadError(true);
        if (!silent) setClients([]);
      } else if ('clients' in result) {
        setLoadError(false);
        setClients(result.clients);
        setHasLoadedClients(true);
      }
      setLoading(false);
    })();
  }, [profile, isPeer, fetchClients]);

  // Auto-refresh on screen focus
  useFocusEffect(
    useCallback(() => {
      if (isPeer && profile) {
        loadClients();
      }
    }, [profile, isPeer, loadClients])
  );

  // Setup auto-refresh interval (every 45 seconds) + Real-time subscription.
  // Sirf screen focus par: band screen par poll/channel battery khata tha.
  useFocusEffect(useCallback(() => {
    // A profile row can carry a null registration number; subscribing
    // with eq.null would open a dead channel and poll for nothing.
    if (!isPeer || !profile?.id) return;

    // Real-time subscription helper se: channel band ho to backoff
    // resubscribe, SUBSCRIBED par catch-up reload pehle jaisa.
    const stopRealtime = subscribeWithResubscribe(
      () => supabase
      .channel(uniqueChannelName(`peer_clients_${profile.id}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'book_request', filter: `expert_id=eq.${profile.id}` },
        () => { loadClients(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'book_request', filter: `expert_registration_number=eq.${profile.registration_number ?? -1}` },
        () => { loadClients(); }),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        if (status === 'SUBSCRIBED') loadClients();
      },
    );

    // Also keep polling as backup (every 45 seconds)
    autoRefreshIntervalRef.current = setInterval(() => {
      loadClients();
    }, RefreshConfig.CLIENT_LIST_REFRESH_INTERVAL);

    return () => {
      stopRealtime();
      if (autoRefreshIntervalRef.current) {
        clearInterval(autoRefreshIntervalRef.current);
      }
    };
  }, [profile, isPeer, loadClients]));

  // Filter render me hi derive: alag state/effect se ek frame purani
  // list dikhti thi.
  const filteredClients = useMemo(() => {
    let filtered = [...clients];

    // Filter by status
    if (selectedFilter !== 'all') {
      filtered = filtered.filter(c => c.status === selectedFilter);
    }

    // Filter by search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(c =>
        c.studentName.toLowerCase().includes(q) ||
        c.studentReg.toLowerCase().includes(q) ||
        c.notes?.toLowerCase().includes(q)
      );
    }

    return filtered;
  }, [clients, searchQuery, selectedFilter]);



  const handleViewDetails = async (client: ClientSession) => {
    try {
      // Fetch additional user details from profiles table
      const regNumber = Number.parseInt(client.studentReg, 10);
      const { data: profileData, error } = Number.isSafeInteger(regNumber) && regNumber > 0
        ? await fetchPublicProfileByRegistration(regNumber)
        : { data: null, error: null };

      if (error) {
        logger.error('Error fetching client details:', error);
        Alert.alert('Details unavailable', 'Some student details could not be loaded. You can still see the session below.');
      }

      // Combine client session data with profile data
      const clientDetails: ClientDetails = {
        ...client,
        studentType: profileData?.type ?? undefined,
      };

      setSelectedClient(clientDetails);
      setShowDetailsModal(true);
    } catch (err) {
      logger.error('Error:', err);
      Alert.alert('Error', 'Failed to load client details');
    }
  };

  const handleMessageClient = (client: ClientDetails) => {
    logger.debug('Message client pressed with:', {
      studentId: client.studentId,
      studentName: client.studentName,
    });

    if (!client.studentId) {
      Alert.alert('Error', 'Cannot start chat. Student information is missing.');
      return;
    }
    if (client.studentId === profile?.id) {
      Alert.alert('Error', 'You cannot chat with yourself.');
      return;
    }

    // Navigate to chat page with client info
    router.push({
      pathname: '/student/chat',
      params: {
        participantId: client.studentId,
        participantName: client.studentName,
        participantType: client.studentType || 'STUDENT',
      }
    });
    setShowDetailsModal(false);
  };

  // Free exactly the slot this session booked: peer + date + start_time +
  // booked_by must all match, so another session's slot is never freed.
  const freeBookedSlot = async (sessionData: any): Promise<boolean> => {
    const startTime = normalizeSessionTimeToDb(sessionData.session_time);
    if (!startTime) return false;
    // Legacy slots may store the start as "09:00" or "9:00 AM"; try
    // every stored form, always tied to this student (booked_by).
    const variants = Array.from(new Set([
      startTime, startTime.slice(0, 5), sessionData.session_time,
    ].filter(Boolean)));
    for (const variant of variants) {
      const { data, error } = await supabase
        .from('student_schedule')
        .update({ is_available: true, is_booked: false, booked_by: null })
        .or(slotOwnerFilter)
        .eq('date', sessionData.session_date)
        .eq('start_time', variant)
        .eq('booked_by', sessionData.student_id)
        .select('id');
      if (error) logger.error('Error freeing slot:', error);
      if (!error && data?.length) return true;
    }
    return false;
  };

  const handleApprove = async (clientId: string) => {
    Alert.alert(
      'Approve Session',
      'Are you sure you want to approve this session request?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Approve',
          onPress: async () => {
            if (!beginAction(clientId)) return;
            try {
              const { data: sessionData, error: fetchError } = await supabase
                .from('book_request')
                .select('*')
                .eq('id', clientId)
                .or(ownerFilter)
                .maybeSingle();

              if (fetchError || !sessionData) {
                logger.error('Error fetching session details:', fetchError);
                Alert.alert('Error', 'Failed to fetch session details');
                return;
              }
              if (sessionData.status !== 'pending') {
                Alert.alert('Already Updated', 'This request is no longer pending.');
                await loadClients();
                return;
              }

              const sessionTimeFormatted = normalizeSessionTimeToDb(sessionData.session_time);
              if (!sessionTimeFormatted) {
                Alert.alert('Error', 'This session has an invalid time.');
                return;
              }
              const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(sessionData.session_date ?? '');
              if (!dateMatch) {
                Alert.alert('Error', 'This session has an invalid date.');
                return;
              }
              const [startHour, startMinute] = sessionTimeFormatted.split(':').map(Number);
              const startsAt = new Date(Number(dateMatch[1]), Number(dateMatch[2]) - 1,
                Number(dateMatch[3]), startHour ?? 0, startMinute ?? 0);
              if (startsAt.getTime() <= Date.now()) {
                Alert.alert('Time Passed', 'This session time has already passed, so it cannot be approved. Please reject it.');
                return;
              }

              const { data: matchingSlots, error: slotCheckError } = await supabase
                .from('student_schedule')
                .select('*')
                .or(slotOwnerFilter)
                .eq('date', sessionData.session_date)
                .eq('start_time', sessionTimeFormatted);

              if (slotCheckError) {
                logger.error('Error checking slot availability:', slotCheckError);
                Alert.alert('Error', 'Failed to check slot availability');
                return;
              }
              // Duplicate rows at one time: prefer the slot reserved
              // for this student, else a truly free one.
              const matchingSlot = (matchingSlots || []).find(
                (slot: any) => String(slot.booked_by ?? '') === String(sessionData.student_id))
                || (matchingSlots || []).find(
                  (slot: any) => slot.is_available !== false && !slot.is_booked && !slot.booked_by)
                || (matchingSlots || [])[0];

              const reservedForStudent = !!matchingSlot
                && String(matchingSlot.booked_by ?? '') === String(sessionData.student_id);
              if (!matchingSlot || (matchingSlot.is_available === false && !reservedForStudent)) {
                Alert.alert(
                  'Slot Unavailable',
                  'This time slot is no longer available, so this request has been rejected. The student will be informed.',
                  [{ text: 'OK' }]
                );
                await supabase
                  .from('book_request')
                  .update({ status: 'rejected' })
                  .eq('id', clientId)
                  .or(ownerFilter)
                  .eq('status', 'pending');
                void requestEventPush('booking', clientId);
                await loadClients();
                return;
              }

              // Claim the slot first with a conditional update: if another
              // approval won the race, this matches no row and we stop.
              const claimQuery = supabase
                .from('student_schedule')
                .update({ is_available: false, is_booked: true, booked_by: sessionData.student_id })
                .eq('id', matchingSlot.id);
              const { data: claimedSlot, error: claimError } = await (
                reservedForStudent
                  ? claimQuery.eq('booked_by', sessionData.student_id)
                  : claimQuery.neq('is_available', false).is('booked_by', null).not('is_booked', 'is', true)
              ).select('id').maybeSingle();

              if (claimError || !claimedSlot) {
                Alert.alert(
                  'Slot Unavailable',
                  'This time slot was just booked by another student.',
                );
                await loadClients();
                return;
              }

              // Approve only if the request is still pending; otherwise
              // release the slot we just claimed.
              const { data: approved, error: approveError } = await supabase
                .from('book_request')
                .update({ status: 'approved' })
                .eq('id', clientId)
                .or(ownerFilter)
                .eq('status', 'pending')
                .select('id')
                .maybeSingle();

              if (approveError || !approved) {
                await supabase
                  .from('student_schedule')
                  .update({ is_available: true, is_booked: false, booked_by: null })
                  .eq('id', matchingSlot.id)
                  .eq('booked_by', sessionData.student_id);
                Alert.alert('Error', 'Failed to approve session. Please try again.');
                await loadClients();
                return;
              }

              void requestEventPush('booking', clientId);
              Alert.alert('Success', 'Session approved successfully and slot marked as booked');
              await loadClients();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred');
            } finally {
              endAction(clientId);
            }
          }
        }
      ]
    );
  };

  const handleReject = async (clientId: string) => {
    Alert.alert(
      'Reject Session',
      'Are you sure you want to reject this session request?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reject',
          style: 'destructive',
          onPress: async () => {
            if (!beginAction(clientId)) return;
            try {
              const { data: sessionData, error: fetchError } = await supabase
                .from('book_request')
                .select('*')
                .eq('id', clientId)
                .or(ownerFilter)
                .maybeSingle();

              if (fetchError || !sessionData) {
                Alert.alert('Error', 'Failed to fetch session details');
                return;
              }
              const currentStatus = normalizeBookingStatus(sessionData.status);
              if (currentStatus !== 'pending' && currentStatus !== 'approved') {
                Alert.alert('Already Updated', 'This request can no longer be rejected.');
                await loadClients();
                return;
              }

              // Conditional on the status we just read, so a concurrent
              // approve/complete is never silently overwritten.
              const { data: rejected, error } = await supabase
                .from('book_request')
                .update({ status: 'rejected' })
                .eq('id', clientId)
                .or(ownerFilter)
                .eq('status', sessionData.status)
                .select('id')
                .maybeSingle();

              if (error || !rejected) {
                logger.error('Error rejecting session:', error);
                Alert.alert('Error', 'Failed to reject session. It may have just changed.');
                await loadClients();
                return;
              }

              // Free the slot if this session holds it. A pending
              // request may never have reserved one; that is fine.
              {
                const freed = await freeBookedSlot(sessionData);
                if (!freed && currentStatus === 'approved') {
                  Alert.alert(
                    'Session Rejected',
                    'The session was rejected, but its slot could not be freed. Please check your schedule.',
                  );
                  await loadClients();
                  return;
                }
              }

              void requestEventPush('booking', clientId);
              Alert.alert('Success', 'Session rejected');
              await loadClients();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred');
            } finally {
              endAction(clientId);
            }
          }
        }
      ]
    );
  };

  const handleComplete = async (clientId: string) => {
    Alert.alert(
      'Mark as Completed',
      'Mark this session as completed?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Complete',
          onPress: async () => {
            if (!beginAction(clientId)) return;
            try {
              const { data: sessionData, error: fetchError } = await supabase
                .from('book_request')
                .select('*')
                .eq('id', clientId)
                .or(ownerFilter)
                .maybeSingle();

              if (fetchError || !sessionData) {
                Alert.alert('Error', 'Failed to fetch session details');
                return;
              }
              // Only an approved session can be completed.
              // Purani 'confirmed' row bhi approved hi hai.
              if (normalizeBookingStatus(sessionData.status) !== 'approved') {
                Alert.alert('Not Approved', 'Only an approved session can be marked as completed.');
                await loadClients();
                return;
              }
              // A future session cannot be completed before it happens.
              const startTime = normalizeSessionTimeToDb(sessionData.session_time);
              const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(sessionData.session_date ?? '');
              if (!startTime || !dateMatch) {
                Alert.alert('Error', 'This session has an invalid date or time, so it cannot be marked as completed.');
                return;
              }
              {
                const [hour, minute] = startTime.split(':').map(Number);
                const startsAt = new Date(
                  Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]),
                  hour ?? 0, minute ?? 0);
                if (startsAt.getTime() > Date.now()) {
                  Alert.alert('Session not started', 'This session can be marked as completed after it starts.');
                  return;
                }
              }

              const { data: completed, error } = await supabase
                .from('book_request')
                .update({ status: 'complete' })
                .eq('id', clientId)
                .or(ownerFilter)
                .eq('status', sessionData.status)
                .select('id')
                .maybeSingle();

              if (error || !completed) {
                Alert.alert('Error', 'Failed to mark session as completed. It may have just changed.');
                await loadClients();
                return;
              }

              const freed = await freeBookedSlot(sessionData);
              void requestEventPush('booking', clientId);
              Alert.alert(
                freed ? 'Success' : 'Session Completed',
                freed
                  ? 'Session marked as completed and slot freed'
                  : 'Session marked as completed, but its slot could not be freed. Please check your schedule.',
              );
              await loadClients();
            } catch (err) {
              logger.error('Error:', err);
              Alert.alert('Error', 'An error occurred');
            } finally {
              endAction(clientId);
            }
          }
        }
      ]
    );
  };

  const formatDate = (dateStr: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr ?? '');
    const date = match
      ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      : new Date(dateStr);
    if (Number.isNaN(date.getTime())) return 'Date not set';
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  };

  const formatTime = (timeStr: string) => formatSlotTime(timeStr);

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending': return '#8A5A12';
      case 'approved': return '#1E6B3C';
      case 'rejected': return '#9D174D';
      case 'complete': return '#4B3A8F';
      case 'cancelled': return '#6E6A85';
      default: return '#4B4560';
    }
  };

  // All/Pending wali row hata kar saare filter ek Filter button ke
  // menu mein hain (Varun 26 Dec). Schedule bhi usi ke side mein hai;
  // neeche wala Schedule circle hata diya gaya hai.
  const filterOptions = [
    { value: 'all', label: 'All' },
    { value: 'pending', label: 'Pending' },
    { value: 'approved', label: 'Approved' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'complete', label: 'Completed' },
    { value: 'cancelled', label: 'Cancelled' },
  ] as const;
  const selectedFilterLabel = filterOptions.find((option) => option.value === selectedFilter)?.label ?? 'All';
  const filterCount = (value: typeof filterOptions[number]['value']) =>
    value === 'all' ? clients.length : clients.filter((client) => client.status === value).length;
  const handleSchedule = () => {
    router.push(profile?.registration_number ? `/student/peer-schedule?registration=${profile.registration_number}` : '/student/peer-schedule');
  };
  const filterAndScheduleButtons = (
    <View style={styles.headingActions}>
      <TouchableOpacity
        style={[styles.headingButton, styles.filterButton, selectedFilter !== 'all' && styles.filterButtonActive]}
        onPress={() => setShowFilterMenu(true)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={`Filter clients, currently ${selectedFilterLabel}`}
      >
        <Ionicons name="funnel-outline" size={17} color={selectedFilter !== 'all' ? '#FFFFFF' : '#5B4BC4'} />
        <Text style={[styles.headingButtonText, selectedFilter !== 'all' && styles.headingButtonTextActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
          Filter
        </Text>
        <Ionicons name="chevron-down" size={14} color={selectedFilter !== 'all' ? '#FFFFFF' : '#5B4BC4'} />
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.headingButton, styles.scheduleButton]}
        onPress={handleSchedule}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Schedule"
      >
        <Ionicons name="calendar-outline" size={17} color="#FFFFFF" />
        <Text style={[styles.headingButtonText, styles.headingButtonTextActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Schedule</Text>
      </TouchableOpacity>
    </View>
  );

  if (!isPeer) {
    return (
      <View style={[styles.container, { alignItems: 'center', justifyContent: 'center', padding: 24 }]}>
        {waited ? (
          <>
            <Text style={{ color: '#171233', fontSize: 16, textAlign: 'center' }}>
              We could not load your clients. Please check your connection.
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
      {embedded ? (
        <View style={styles.embeddedHeading}>
          <Ionicons name="people-outline" size={24} color="#5B4BC4" />
          <Text style={[styles.embeddedTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>My Clients</Text>
          {filterAndScheduleButtons}
        </View>
      ) : (
        <>
          <ScreenHeader title="My Clients" icon="people-outline" subtitle={profile?.registration_number ? `Reg No: ${profile.registration_number}` : undefined} left={<BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />} />
          <View style={styles.standaloneActions}>{filterAndScheduleButtons}</View>
        </>
      )}

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <Ionicons name="search" size={20} color={'#4B4560'} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search by name or registration..."
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholderTextColor={'#4B4560'}
          maxLength={INPUT_LIMITS.search}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={20} color={'#4B4560'} />
          </TouchableOpacity>
        )}
      </View>

      {/* Content */}
      {loading ? (
        null
      ) : filteredClients.length === 0 ? (
        <View style={[styles.emptyContainer, embedded && { paddingBottom: 110 }]}>
          <Ionicons name="people-outline" size={80} color={'#4B4560'} />
          <Text style={styles.emptyText}>
            {loadError && !searchQuery ? 'Could Not Load Clients' : searchQuery ? 'No matching clients found' : 'No client sessions yet'}
          </Text>
          <Text style={styles.emptySubText}>
            {loadError && !searchQuery
              ? 'Check your connection and try again.'
              : searchQuery
                ? 'Try adjusting your search'
                : 'Client session requests will appear here'}
          </Text>
          {loadError && !searchQuery && (
            <AutoRetry onRetry={() => { void loadClients(false); }} />
          )}
        </View>
      ) : (
        <FlatList updateCellsBatchingPeriod={16}
          data={filteredClients}
          keyExtractor={(client) => String(client.id)}
          style={styles.scrollView}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: embedded ? 124 : 20 }}
          showsVerticalScrollIndicator={false}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={7}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (clients.length >= clientLimitRef.current) {
              clientLimitRef.current += 200;
              void loadClients();
            }
          }}
          renderItem={({ item: client }) => (
            <TouchableOpacity
              style={styles.clientCard}
              onPress={() => handleViewDetails(client)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Open session with ${client.studentName}`}
            >
              {/* Client Header */}
              <View style={styles.clientHeader}>
                <View style={styles.clientInfo}>
                  <Text style={[styles.clientName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{client.studentName}</Text>
                  <Text style={styles.clientReg}>Reg: {client.studentReg}</Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: getStatusColor(client.status) + '20' }
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      { color: getStatusColor(client.status) }
                    ]}
                  >
                    {bookingStatusLabel(client.status)}
                  </Text>
                </View>
              </View>

              {/* Session Details */}
              <View style={styles.sessionDetails}>
                <View style={styles.detailRow}>
                  <Ionicons name="calendar" size={16} color={'#5B4BC4'} />
                  <Text style={styles.detailText}>{formatDate(client.session_date)}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Ionicons name="time" size={16} color={'#5B4BC4'} />
                  <Text style={styles.detailText}>{formatTime(client.session_time)}</Text>
                </View>
                {!!client.studentCourse && (
                  <View style={styles.detailRow}>
                    <Ionicons name="school-outline" size={16} color={'#5B4BC4'} />
                    <Text style={styles.detailText}>{facultyLabel(client.studentCourse) || client.studentCourse}</Text>
                  </View>
                )}
                <View style={styles.detailRow}>
                  <Ionicons name="repeat-outline" size={16} color={'#5B4BC4'} />
                  <Text style={styles.detailText}>
                    {sessionsForStudent(clients.map(c => ({ student_id: c.studentId, student_registration_number: c.studentReg })), { student_id: client.studentId, student_registration_number: client.studentReg }) > 1
                      ? 'Returning student'
                      : 'First session with you'}
                  </Text>
                </View>
                {!!client.booking_mode && (
                  <View style={styles.detailRow}>
                    <Ionicons
                      name={client.booking_mode === 'online' ? 'videocam' : 'person'}
                      size={16}
                      color={'#5B4BC4'}
                    />
                    <Text style={styles.detailText}>
                      {client.booking_mode === 'online' ? 'Online Session' : 'In-Person Session'}
                    </Text>
                  </View>
                )}
              </View>

              {/* Notes */}
              {!!client.notes && (
                <View style={styles.notesContainer}>
                  <Text style={[styles.notesLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Notes:</Text>
                  <Text style={styles.notesText}>{client.notes}</Text>
                </View>
              )}

              {/* Chat Button - Always visible */}
              <TouchableOpacity
                style={styles.chatButton}
                accessibilityRole="button"
                accessibilityLabel={`Chat with ${client.studentName}`}
                onPress={(e) => {
                  e.stopPropagation();
                  
                  logger.debug('Chat button pressed with client:', {
                    studentId: client.studentId,
                    studentName: client.studentName,
                    studentReg: client.studentReg,
                  });

                  if (!client.studentId) {
                    Alert.alert('Error', 'Cannot start chat. Student information is missing.');
                    return;
                  }
                  if (client.studentId === profile?.id) {
                    Alert.alert('Error', 'You cannot chat with yourself.');
                    return;
                  }

                  router.push({
                    pathname: '/student/chat',
                    params: {
                      participantId: client.studentId,
                      participantName: client.studentName,
                      participantType: 'STUDENT',
                    }
                  });
                }}
              >
                <Ionicons name="chatbubble-ellipses" size={18} color={'#5B4BC4'} />
                <Text style={[styles.chatButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Chat with Client</Text>
              </TouchableOpacity>

              {/* Action Buttons */}
              {client.status === 'pending' && (
                <View style={styles.actionButtons}>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.approveButton, actionInFlightId === client.id && { opacity: 0.5 }]}
                    onPress={() => handleApprove(client.id)}
                    disabled={actionInFlightId === client.id}
                    accessibilityState={{ disabled: actionInFlightId === client.id, busy: actionInFlightId === client.id }}
                  >
                    <Ionicons name="checkmark-circle" size={20} color="white" />
                    <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Approve</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.rejectButton, actionInFlightId === client.id && { opacity: 0.5 }]}
                    onPress={() => handleReject(client.id)}
                    disabled={actionInFlightId === client.id}
                    accessibilityState={{ disabled: actionInFlightId === client.id, busy: actionInFlightId === client.id }}
                  >
                    <Ionicons name="close-circle" size={20} color="white" />
                    <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Reject</Text>
                  </TouchableOpacity>
                </View>
              )}

              {client.status === 'approved' && (
                <View style={styles.actionButtons}>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.completeButton, actionInFlightId === client.id && { opacity: 0.5 }]}
                    onPress={() => handleComplete(client.id)}
                    disabled={actionInFlightId === client.id}
                    accessibilityState={{ disabled: actionInFlightId === client.id, busy: actionInFlightId === client.id }}
                  >
                    <Ionicons name="checkmark-done" size={20} color="white" />
                    <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Mark as Completed</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.rejectButton, actionInFlightId === client.id && { opacity: 0.5 }]}
                    onPress={() => handleReject(client.id)}
                    disabled={actionInFlightId === client.id}
                    accessibilityState={{ disabled: actionInFlightId === client.id, busy: actionInFlightId === client.id }}
                  >
                    <Ionicons name="close-circle" size={20} color="white" />
                    <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel Session</Text>
                  </TouchableOpacity>
                </View>
              )}
            </TouchableOpacity>
          )}
        />
      )}

      {/* Filter menu: All/Pending/Approved/Rejected/Completed yahi hain */}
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
                style={[styles.filterMenuOption, selectedFilter === option.value && styles.filterMenuOptionActive]}
                onPress={() => {
                  setSelectedFilter(option.value);
                  setShowFilterMenu(false);
                }}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ selected: selectedFilter === option.value }}
                accessibilityLabel={`Show ${option.label} clients`}
              >
                <Text style={[styles.filterMenuOptionText, selectedFilter === option.value && styles.filterMenuOptionTextActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {option.label} ({filterCount(option.value)})
                </Text>
                {selectedFilter === option.value && (
                  <Ionicons name="checkmark" size={20} color="#5B4BC4" />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </Modal>

      {/* Client Details Modal */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showDetailsModal}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setShowDetailsModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Client Details</Text>
              <TouchableOpacity
                onPress={() => setShowDetailsModal(false)}
                style={styles.modalCloseButton}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Close client details"
              >
                <Ionicons name="close" size={28} color={'#171233'} />
              </TouchableOpacity>
            </View>

            {selectedClient && (
              <ScrollView
                style={styles.modalScroll}
                showsVerticalScrollIndicator={false}
              >
                {/* Contact Actions */}
                <View style={styles.contactActionsContainer}>
                  <TouchableOpacity
                    style={styles.contactButton}
                    onPress={() => handleMessageClient(selectedClient)}
                  >
                    <Ionicons name="chatbubble" size={20} color="white" />
                    <Text style={[styles.contactButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Message</Text>
                  </TouchableOpacity>
                  
                </View>

                {/* Client Info Section */}
                <View style={styles.modalSection}>
                  <Text style={[styles.modalSectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Personal Information</Text>
                  
                  <View style={styles.modalDetailRow}>
                    <Ionicons name="person" size={20} color={'#5B4BC4'} />
                    <View style={styles.modalDetailContent}>
                      <Text style={[styles.modalDetailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Name</Text>
                      <Text style={[styles.modalDetailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{selectedClient.studentName}</Text>
                    </View>
                  </View>

                  <View style={styles.modalDetailRow}>
                    <Ionicons name="card" size={20} color={'#5B4BC4'} />
                    <View style={styles.modalDetailContent}>
                      <Text style={[styles.modalDetailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Registration Number</Text>
                      <Text style={[styles.modalDetailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{selectedClient.studentReg}</Text>
                    </View>
                  </View>

                  {!!selectedClient.studentType && (
                    <View style={styles.modalDetailRow}>
                      <Ionicons name="briefcase" size={20} color={'#5B4BC4'} />
                      <View style={styles.modalDetailContent}>
                        <Text style={[styles.modalDetailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>User Type</Text>
                        <Text style={[styles.modalDetailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{roleLabel(selectedClient.studentType) || 'Student'}</Text>
                      </View>
                    </View>
                  )}
                </View>

                {/* Session Info Section */}
                <View style={styles.modalSection}>
                  <Text style={[styles.modalSectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Session Information</Text>
                  
                  <View style={styles.modalDetailRow}>
                    <Ionicons name="calendar" size={20} color={'#5B4BC4'} />
                    <View style={styles.modalDetailContent}>
                      <Text style={[styles.modalDetailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Date</Text>
                      <Text style={[styles.modalDetailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{formatDate(selectedClient.session_date)}</Text>
                    </View>
                  </View>

                  <View style={styles.modalDetailRow}>
                    <Ionicons name="time" size={20} color={'#5B4BC4'} />
                    <View style={styles.modalDetailContent}>
                      <Text style={[styles.modalDetailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Time</Text>
                      <Text style={[styles.modalDetailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{formatTime(selectedClient.session_time)}</Text>
                    </View>
                  </View>

                  {!!selectedClient.booking_mode && (
                    <View style={styles.modalDetailRow}>
                      <Ionicons
                        name={selectedClient.booking_mode === 'online' ? 'videocam' : 'person'}
                        size={20}
                        color={'#5B4BC4'}
                      />
                      <View style={styles.modalDetailContent}>
                        <Text style={[styles.modalDetailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Mode</Text>
                        <Text style={[styles.modalDetailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                          {selectedClient.booking_mode === 'online' ? 'Online Session' : 'In-Person Session'}
                        </Text>
                      </View>
                    </View>
                  )}

                  <View style={styles.modalDetailRow}>
                    <Ionicons name="information-circle" size={20} color={'#5B4BC4'} />
                    <View style={styles.modalDetailContent}>
                      <Text style={[styles.modalDetailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Status</Text>
                      <View style={[styles.statusBadge, { backgroundColor: getStatusColor(selectedClient.status) + '20' }]}>
                        <Text style={[styles.statusText, { color: getStatusColor(selectedClient.status) }]}>
                          {bookingStatusLabel(selectedClient.status)}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <View style={styles.modalDetailRow}>
                    <Ionicons name="time-outline" size={20} color={'#5B4BC4'} />
                    <View style={styles.modalDetailContent}>
                      <Text style={[styles.modalDetailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Requested On</Text>
                      <Text style={[styles.modalDetailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                        {Number.isNaN(new Date(selectedClient.created_at).getTime())
                          ? 'Date not set'
                          : new Date(selectedClient.created_at).toLocaleString('en-US', {
                              dateStyle: 'medium',
                              timeStyle: 'short'
                            })}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Notes Section */}
                {!!selectedClient.notes && (
                  <View style={styles.modalSection}>
                    <Text style={[styles.modalSectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Notes</Text>
                    <View style={styles.modalNotesBox}>
                      <Text style={styles.modalNotesText}>{selectedClient.notes}</Text>
                    </View>
                  </View>
                )}

                {/* Action Buttons in Modal */}
                <View style={styles.modalActionsSection}>
                  {selectedClient.status === 'pending' && (
                    <View style={styles.actionButtons}>
                      <TouchableOpacity
                        style={[styles.actionButton, styles.approveButton, actionInFlightId === selectedClient.id && { opacity: 0.5 }]}
                        disabled={actionInFlightId === selectedClient.id}
                        accessibilityState={{ disabled: actionInFlightId === selectedClient.id, busy: actionInFlightId === selectedClient.id }}
                        onPress={() => {
                          setShowDetailsModal(false);
                          handleApprove(selectedClient.id);
                        }}
                      >
                        <Ionicons name="checkmark-circle" size={20} color="white" />
                        <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Approve</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.actionButton, styles.rejectButton, actionInFlightId === selectedClient.id && { opacity: 0.5 }]}
                        disabled={actionInFlightId === selectedClient.id}
                        accessibilityState={{ disabled: actionInFlightId === selectedClient.id, busy: actionInFlightId === selectedClient.id }}
                        onPress={() => {
                          setShowDetailsModal(false);
                          handleReject(selectedClient.id);
                        }}
                      >
                        <Ionicons name="close-circle" size={20} color="white" />
                        <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Reject</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {selectedClient.status === 'approved' && (
                    <View style={styles.actionButtons}>
                      <TouchableOpacity
                        style={[styles.actionButton, styles.completeButton, actionInFlightId === selectedClient.id && { opacity: 0.5 }]}
                        disabled={actionInFlightId === selectedClient.id}
                        accessibilityState={{ disabled: actionInFlightId === selectedClient.id, busy: actionInFlightId === selectedClient.id }}
                        onPress={() => {
                          setShowDetailsModal(false);
                          handleComplete(selectedClient.id);
                        }}
                      >
                        <Ionicons name="checkmark-done" size={20} color="white" />
                        <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Mark as Completed</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.actionButton, styles.rejectButton, actionInFlightId === selectedClient.id && { opacity: 0.5 }]}
                        disabled={actionInFlightId === selectedClient.id}
                        accessibilityState={{ disabled: actionInFlightId === selectedClient.id, busy: actionInFlightId === selectedClient.id }}
                        onPress={() => {
                          setShowDetailsModal(false);
                          handleReject(selectedClient.id);
                        }}
                      >
                        <Ionicons name="close-circle" size={20} color="white" />
                        <Text style={[styles.actionButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel Session</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  embeddedHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    marginTop: 4,
  },
  embeddedTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#171233',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 15,
    backgroundColor: 'transparent',
    borderBottomWidth: 0,
    borderBottomColor: '#D9CFF5',
  },
  backButton: {
    padding: 8,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F7F0FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#171233',
    textAlign: 'center',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#4B4560',
    marginTop: 2,
    textAlign: 'center',
  },
  placeholder: {
    width: 48,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7F0FE',
    marginHorizontal: 20,
    marginTop: 15,
    marginBottom: 10,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: '#D9CFF5',
  },
  searchInput: {
    flex: 1,
    marginLeft: 10,
    fontSize: 16,
    color: '#171233',
  },
  headingActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 'auto',
    flexShrink: 0,
  },
  standaloneActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    marginTop: 12,
  },
  headingButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: 11,
    borderRadius: 22,
    borderWidth: 1,
  },
  filterButton: {
    backgroundColor: '#F7F0FE',
    borderColor: '#D9CFF5',
  },
  filterButtonActive: {
    backgroundColor: '#5B4BC4',
    borderColor: '#5B4BC4',
  },
  scheduleButton: {
    backgroundColor: '#5B4BC4',
    borderColor: '#5B4BC4',
  },
  headingButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#171233',
  },
  headingButtonTextActive: {
    color: '#FFFFFF',
  },
  filterMenuOverlay: {
    flex: 1,
    backgroundColor: 'rgba(23, 18, 51, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  filterMenuBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  filterMenuCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 18,
    gap: 8,
  },
  filterMenuTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#171233',
    marginBottom: 4,
  },
  filterMenuOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: '#F7F0FE',
    borderWidth: 1,
    borderColor: '#D9CFF5',
  },
  filterMenuOptionActive: {
    backgroundColor: '#EFE9FB',
    borderColor: '#5B4BC4',
  },
  filterMenuOptionText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#171233',
    flexShrink: 1,
  },
  filterMenuOptionTextActive: {
    fontWeight: '800',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
    color: '#4B4560',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  emptyText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#171233',
    marginTop: 20,
    marginBottom: 10,
    textAlign: 'center',
  },
  emptySubText: {
    fontSize: 14,
    color: '#4B4560',
    textAlign: 'center',
  },
  scrollView: {
    flex: 1,
  },
  clientCard: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 15,
    marginBottom: 15,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#D9CFF5',
  },
  clientHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  clientInfo: {
    flex: 1,
  },
  clientName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 4,
  },
  clientReg: {
    fontSize: 14,
    color: '#4B4560',
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  statusText: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  sessionDetails: {
    backgroundColor: '#EFE9FB',
    padding: 12,
    borderRadius: 20,
    marginBottom: 10,
    gap: 8,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailText: {
    fontSize: 14,
    color: '#171233',
    marginLeft: 8,
  },
  notesContainer: {
    backgroundColor: '#EFE9FB',
    padding: 12,
    borderRadius: 20,
    marginBottom: 12,
    borderLeftWidth: 3,
    borderLeftColor: '#C98E36',
  },
  notesLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 4,
  },
  notesText: {
    fontSize: 14,
    color: '#171233',
    lineHeight: 20,
  },
  chatButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F7F0FE',
    borderWidth: 1.5,
    borderColor: '#5B4BC4',
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: 20,
    marginBottom: 10,
    gap: 8,
  },
  chatButtonText: {
    color: '#5B4BC4',
    fontSize: 14,
    fontWeight: '600',
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 20,
    gap: 8,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 3,
  },
  approveButton: {
    backgroundColor: '#7FB894',
  },
  rejectButton: {
    backgroundColor: '#7A68C8',
  },
  completeButton: {
    backgroundColor: '#8B7AC8',
  },
  actionButtonText: {
    color: 'white',
    fontSize: 14,
    fontWeight: 'bold',
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(23,18,51,0.45)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#F7F0FE',
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    maxHeight: '90%',
    paddingBottom: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#D9CFF5',
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#171233',
  },
  modalCloseButton: {
    padding: 4,
  },
  modalScroll: {
    flex: 1,
  },
  modalSection: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 10,
  },
  modalSectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 15,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#D9CFF5',
  },
  modalDetailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 16,
    paddingLeft: 5,
  },
  modalDetailContent: {
    flex: 1,
    marginLeft: 12,
  },
  modalDetailLabel: {
    fontSize: 12,
    color: '#4B4560',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  modalDetailValue: {
    fontSize: 16,
    color: '#171233',
    fontWeight: '500',
  },
  modalNotesBox: {
    backgroundColor: '#EFE9FB',
    padding: 15,
    borderRadius: 20,
    borderLeftWidth: 3,
    borderLeftColor: '#C98E36',
  },
  modalNotesText: {
    fontSize: 14,
    color: '#171233',
    lineHeight: 22,
  },
  modalActionsSection: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 10,
  },
  contactActionsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 10,
    gap: 10,
  },
  contactButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#5B4BC4',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 20,
    gap: 8,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 3,
    minWidth: '30%',
  },
  contactButtonText: {
    color: 'white',
    fontSize: 15,
    fontWeight: '600',
  },
});
