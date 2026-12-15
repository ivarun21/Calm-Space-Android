import { useState, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { Profile } from '@/types/Profile';
import { generateIdempotencyKey } from '@/lib/idempotency';
import { mapApiError } from '@/lib/errorHandler';
import { filterBookableSlots } from '@/lib/bookingSlots';

export const useStudentBooking = (profile: Profile | null | undefined) => {
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [availableSlots, setAvailableSlots] = useState<any[]>([]);
  const bookingKeys = useRef(new Map<string, string>());
  // Idempotency helps retries; this set also blocks concurrent taps for a slot.
  const bookingsInFlight = useRef(new Set<string>());
  // Only the latest loadSlots call may publish results: a slow response for
  // a previously selected expert/date must not overwrite the current one.
  const loadRequestSeq = useRef(0);

  const loadSlots = useCallback(async (registrationNumber: string, date: string, type: 'EXPERT' | 'PEER') => {
    const requestSeq = ++loadRequestSeq.current;
    setLoadingSlots(true);
    const table = type === 'EXPERT' ? 'expert_schedule' : 'student_schedule';
    const regField = type === 'EXPERT' ? 'expert_registration_number' : 'peer_registration_number';

    try {
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .eq(regField, registrationNumber)
        .eq('date', date)
        .eq('is_available', true)
        .eq('is_booked', false)
        .order('start_time', { ascending: true });

      if (error) throw error;
      if (loadRequestSeq.current !== requestSeq) return;
      // Hide slots that have already started today (local time).
      setAvailableSlots(filterBookableSlots(data || [], date));
    } catch (error) {
      if (loadRequestSeq.current !== requestSeq) return;
      logger.error(`Error loading slots from ${table}`, error);
      setAvailableSlots([]);
      // Rethrow so the caller can show exactly one error alert.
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
    type: 'EXPERT' | 'PEER';
  }) => {
    if (!profile) throw new Error('Please sign in again before booking.');

    const selectedSlot = availableSlots.find((slot) => slot.start_time === params.time);
    if (!selectedSlot?.id) {
      throw new Error('This time is no longer available. Please choose another slot.');
    }

    const bookingKey = `${params.type}:${selectedSlot.id}`;
    if (bookingsInFlight.current.has(bookingKey)) return false;
    bookingsInFlight.current.add(bookingKey);

    try {
      const idempotencyKey = bookingKeys.current.get(bookingKey) ?? generateIdempotencyKey();
      bookingKeys.current.set(bookingKey, idempotencyKey);

      const payload = {
        expertId: params.expertId,
        // Schedule ids may be numeric in the legacy schema; the edge
        // function/RPC compare them as text.
        slotId: String(selectedSlot.id),
        expertRegistrationNumber: params.expertReg,
        expertName: params.expertName,
        date: params.date,
        time: params.time,
        mode: params.mode,
        type: params.type,
        idempotencyKey,
      };
      const { error } = await supabase.functions.invoke('book-session', { body: payload });

      if (error) {
        const mapped = mapApiError(error);
        // Edge function not deployed / unreachable: fall back to the
        // authenticated RPC, which enforces the same slot claim and
        // idempotency server-side. Real booking errors (409/400/422)
        // are never retried through the fallback.
        // 500 too: the deployed edge function is an old build that
        // errors on current payloads; the RPC enforces the same rules.
        const serviceMissing = mapped.code === 404 || mapped.code === 503 ||
          mapped.code >= 500 ||
          /failed to send|fetch/i.test(mapped.message);
        if (!serviceMissing) throw new Error(mapped.userMessage);
        logger.warn('book-session edge function unavailable, using RPC fallback', mapped.code);
        const { error: rpcError } = await supabase.rpc('book_session_as_student', {
          p_expert_id: payload.expertId,
          p_slot_id: payload.slotId,
          p_expert_registration_number: payload.expertRegistrationNumber,
          p_expert_name: payload.expertName,
          p_date: payload.date,
          p_time: payload.time,
          p_mode: payload.mode,
          p_type: payload.type,
          p_idempotency_key: payload.idempotencyKey,
        });
        if (rpcError) throw new Error(mapApiError(rpcError).userMessage);
      }

      bookingKeys.current.delete(bookingKey);
      return true;
    } catch (error) {
      logger.error('Error booking session', error);
      throw error;
    } finally {
      bookingsInFlight.current.delete(bookingKey);
    }
  };

  return { loadingSlots, availableSlots, loadSlots, bookSession };
};
