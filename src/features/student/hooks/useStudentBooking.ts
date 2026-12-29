import { useState, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { Profile } from '@/types/Profile';
import { generateIdempotencyKey } from '@/lib/idempotency';
import { mapApiError } from '@/lib/errorHandler';
import { filterBookableSlots, isBookableDate, isSlotWithinDay, normalizeSessionTime } from '@/lib/bookingSlots';
import { isBookingRpcMissing, resolveSlotOwner } from '@/lib/bookingAttempt';
import { requestEventPush } from '@/lib/notificationService';
import { recordAudit } from '@/lib/integrity';
import { encryptForUser, fetchPublicKey } from '@/lib/privateData';
import { isOnlineNow } from '@/lib/networkStatus';
import { isNetworkTimeoutError, withNetworkTimeout } from '@/lib/networkTimeout';

const BOOKING_TIMEOUT_MS = 30_000;
const REASON_TIMEOUT_MS = 15_000;

export const useStudentBooking = (profile: Profile | null | undefined) => {
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [availableSlots, setAvailableSlots] = useState<any[]>([]);
  const bookingKeys = useRef(new Map<string, string>());
  // Idempotency helps retries; this set also blocks concurrent taps for a slot.
  const bookingsInFlight = useRef(new Set<string>());
  // Only the latest loadSlots call may publish results: a slow response for
  // a previously selected expert/date must not overwrite the current one.
  const loadRequestSeq = useRef(0);

  const loadSlots = useCallback(async (
    expertId: string,
    registrationNumber: string,
    date: string,
    type: 'EXPERT' | 'PEER',
  ) => {
    const requestSeq = ++loadRequestSeq.current;
    setLoadingSlots(true);
    const table = type === 'EXPERT' ? 'expert_schedule' : 'student_schedule';
    const idField = type === 'EXPERT' ? 'expert_id' : 'peer_id';
    const regField = type === 'EXPERT' ? 'expert_registration_number' : 'peer_registration_number';
    const slotColumns = type === 'EXPERT'
      ? 'id, expert_id, expert_registration_number, date, start_time, end_time, is_available, is_booked, booked_by'
      : 'id, peer_id, peer_registration_number, date, start_time, end_time, is_available, is_booked, booked_by';

    try {
      // Match by owner id first, then by registration number: legacy
      // rows may carry only one of the two, and some expert profiles
      // have no registration number at all. No is_available/is_booked
      // equality filter here — legacy NULLs must not hide every slot;
      // filterBookableSlots decides what is bookable.
      const queries = [
        supabase.from(table).select(slotColumns).eq(idField, expertId).eq('date', date),
      ];
      if (registrationNumber) {
        queries.push(
          supabase.from(table).select(slotColumns).eq(regField, registrationNumber).eq('date', date),
        );
      }
      const results = await Promise.all(queries);
      // Ek query fail ho to aadhi list ko poori mat mano: error state
      // dikhega aur Retry milega, chhupa hua slot galat "no times"
      // nahi banega.
      const failed = results.find((r) => r.error);
      if (failed?.error) throw failed.error;
      if (loadRequestSeq.current !== requestSeq) return;
      const byId = new Map<string, any>();
      for (const result of results) {
        for (const row of result.data ?? []) {
          byId.set(String(row.id ?? `${row.start_time}-${row.end_time}`), row);
        }
      }
      const merged = [...byId.values()].sort((a, b) =>
        String(a.start_time).localeCompare(String(b.start_time)));
      setAvailableSlots(filterBookableSlots(merged, date));
    } catch (error) {
      if (loadRequestSeq.current !== requestSeq) return;
      logger.error(`Error loading slots from ${table}`, error);
      setAvailableSlots([]);
      throw error;
    } finally {
      if (loadRequestSeq.current === requestSeq) setLoadingSlots(false);
    }
  }, []);

  const bookSession = async (params: {
    expertId: string;
    expertName: string;
    expertReg: string;
    date: string;
    time: string;
    mode: 'online' | 'offline' | null;
    slotId?: string | null;
    reason?: string;
    type: 'EXPERT' | 'PEER';
  }) => {
    if (!profile) throw new Error('Please sign in again before booking.');
    if (!isOnlineNow()) {
      throw new Error('No internet connection. Check your connection and try again.');
    }
    if (params.expertId && params.expertId === profile.id) {
      throw new Error('You cannot book a session with yourself.');
    }

    const wantedTime = normalizeSessionTime(params.time);
    // Pichhli date, Sunday, ya 9 AM-4 PM ke bahar booking kabhi nahi —
    // purani screen se stale date/time aaye to bhi yahi rukegi.
    if (!isBookableDate(params.date)) {
      throw new Error('That date is not available for booking. Please choose another day.');
    }
    if (!wantedTime || wantedTime < '09:00:00' || wantedTime >= '16:00:00') {
      throw new Error('Slots are available from 9:00 AM to 4:00 PM only.');
    }
    // Book the exact slot the student tapped: two slots can share a
    // start time, so start-time alone can claim the wrong one. The
    // time lookup stays only for callers that pass no slot id.
    const selectedSlot = params.slotId
      ? availableSlots.find((slot) => String(slot.id) === String(params.slotId))
      : availableSlots.find(
          (slot) => normalizeSessionTime(slot.start_time) === wantedTime,
        );
    if (!selectedSlot?.id ||
        !isSlotWithinDay(selectedSlot.start_time, selectedSlot.end_time)) {
      throw new Error('This time is no longer available. Please choose another slot.');
    }

    const bookingKey = `${params.type}:${selectedSlot.id}`;
    if (bookingsInFlight.current.has(bookingKey)) return false;
    bookingsInFlight.current.add(bookingKey);

    try {
      const idempotencyKey = bookingKeys.current.get(bookingKey) ?? generateIdempotencyKey();
      bookingKeys.current.set(bookingKey, idempotencyKey);

      // Claim the slot under its own owner: slots load by id OR
      // registration number, so a legacy row may carry an older
      // profile id than the card the student tapped.
      const owner = resolveSlotOwner(
        selectedSlot, params.type, params.expertId, params.expertReg,
      );
      const payload = {
        expertId: owner.expertId,
        // Schedule ids may be numeric in the legacy schema; the edge
        // function/RPC compare them as text.
        slotId: String(selectedSlot.id),
        expertRegistrationNumber: owner.expertRegistrationNumber,
        expertName: params.expertName,
        date: params.date,
        time: wantedTime ?? params.time,
        mode: params.mode,
        type: params.type,
        idempotencyKey,
      };

      // RPC first: it is the live, authoritative booking path. The
      // deployed book-session edge function is an old build that
      // rejects current payloads (e.g. an expert with no
      // registration number) with 400, and that refusal used to stop
      // the booking before the RPC was ever tried. The edge function
      // is only a fallback for a missing RPC, with the same
      // idempotency key, so a retry can never double-book.
      let bookingId: string | null = null;
      const { data: rpcResult, error: rpcError } = await withNetworkTimeout(
        supabase.rpc('book_session_as_student', {
          p_expert_id: payload.expertId,
          p_slot_id: payload.slotId,
          p_expert_registration_number: payload.expertRegistrationNumber,
          p_expert_name: payload.expertName,
          p_date: payload.date,
          p_time: payload.time,
          p_mode: payload.mode,
          p_type: payload.type,
          p_idempotency_key: payload.idempotencyKey,
        }),
        BOOKING_TIMEOUT_MS,
        'Booking',
      );
      if (!rpcError) {
        if (typeof rpcResult?.id === 'string') bookingId = rpcResult.id;
        else if (rpcResult?.id != null) bookingId = String(rpcResult.id);
      } else if (isBookingRpcMissing(rpcError)) {
        logger.warn('booking RPC unavailable, using edge function fallback');
        const { data: edgeResult, error } = await withNetworkTimeout(
          supabase.functions.invoke('book-session', { body: payload }),
          BOOKING_TIMEOUT_MS,
          'Booking',
        );
        if (error) throw new Error(mapApiError(error).userMessage);
        if (typeof edgeResult?.id === 'string') bookingId = edgeResult.id;
        else if (edgeResult?.id != null) bookingId = String(edgeResult.id);
      } else {
        throw new Error(mapApiError(rpcError).userMessage);
      }

      // Booking id na mile to success ka jhooth nahi: ho sakta hai
      // booking ban gayi ho, isliye pehle history dekhne ko kaho.
      // Idempotency key rakhi rehti hai, dobara tap double-book nahi karega.
      if (!bookingId) {
        throw new Error(
          'Your booking could not be confirmed. Please check Session History before trying again.',
        );
      }

      bookingKeys.current.delete(bookingKey);
      // Optional reason lands in notes/reason so the expert/peer
      // sees it; best-effort, never fails a made booking.
      const plainReason = params.reason?.trim().slice(0, 500);
      let reasonDropped = false;
      if (plainReason) {
        // Reason database mein ciphertext hi jayega, plain kabhi nahi.
        // Dusre ki key na mile to reason apni key se band hota hai —
        // woh unhe abhi dikhega nahi, isliye confirmed screen sach
        // bole: reasonDropped = true.
        let reason: string;
        try {
          const otherKey = await withNetworkTimeout(
            fetchPublicKey(payload.expertId), REASON_TIMEOUT_MS, 'Booking reason',
          );
          if (!otherKey) reasonDropped = true;
          reason = await withNetworkTimeout(
            encryptForUser(profile.id, payload.expertId, plainReason),
            REASON_TIMEOUT_MS,
            'Booking reason',
          );
        } catch {
          logger.warn('Booking reason not saved: private key unavailable');
          void requestEventPush('booking', bookingId);
          void recordAudit('booking.create', 'book_request', bookingId, {});
          return { ok: true, reasonDropped: true };
        }
        try {
          // .select se row confirm karo: 0 row matlab reason save
          // nahi hua, chahe error na aaya ho.
          const { data: updated, error: reasonError } = await withNetworkTimeout(
            supabase
              .from('book_request')
              .update({ notes: reason, reason })
              .eq('id', bookingId)
              .eq('student_id', profile.id)
              .select('id'),
            REASON_TIMEOUT_MS,
            'Booking reason',
          );
          if (reasonError || !updated?.length) {
            const retry = await withNetworkTimeout(
              supabase.from('book_request')
                .update({ notes: reason }).eq('id', bookingId)
                .eq('student_id', profile.id)
                .select('id'),
              REASON_TIMEOUT_MS,
              'Booking reason',
            );
            if (retry.error || !retry.data?.length) {
              reasonDropped = true;
              logger.warn('Booking reason not saved', retry.error?.code ?? 'no row updated');
            }
          }
        } catch {
          // Timeout par reason save hua ya nahi, pakka nahi — sach
          // yahi hai ki woh unhe dikhne ki guarantee nahi.
          reasonDropped = true;
          logger.warn('Booking reason save could not be confirmed');
        }
      }
      if (bookingId) void requestEventPush('booking', bookingId);
      void recordAudit('booking.create', 'book_request', bookingId, {});
      return { ok: true, reasonDropped };
    } catch (error) {
      logger.error('Error booking session', error);
      if (isNetworkTimeoutError(error)) {
        // Timeout request ko cancel nahi karta: booking ban bhi
        // sakti hai, isliye pehle history dekhne ko kaho.
        throw new Error(
          'Booking is taking too long. Please check Session History before trying again.',
        );
      }
      throw error;
    } finally {
      bookingsInFlight.current.delete(bookingKey);
    }
  };

  return { loadingSlots, availableSlots, loadSlots, bookSession };
};
