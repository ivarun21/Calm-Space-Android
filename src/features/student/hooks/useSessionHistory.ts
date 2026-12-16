import { requestEventPush } from '@/lib/notificationService';
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { normalizeSessionTime } from '@/lib/bookingSlots';
import { uniqueChannelName } from '@/lib/realtimeChannel';

export const useSessionHistory = (profileId: string | undefined) => {
  const [sessionHistory, setSessionHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadSessionHistory = useCallback(async () => {
    if (!profileId) return;
    try {
      setLoadingHistory(true);
      const { data, error } = await supabase
        .from('book_request')
        .select('*')
        .eq('student_id', profileId)
        .order('updated_at', { ascending: false })
        // The history renders as one mapped list; cap it so years of
        // bookings cannot make the screen crawl. Newest first.
        .limit(100);

      if (error) throw error;
      setSessionHistory(data || []);
    } catch (error) {
      logger.error('Error loading session history', error);
      setSessionHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  }, [profileId]);

  const deleteSession = async (sessionId: string) => {
    try {
      const { data: sessionData, error: fetchError } = await supabase
        .from('book_request').select('*').eq('id', sessionId).maybeSingle();
      if (fetchError || !sessionData) throw fetchError || new Error('Session not found');
      if (!['pending','approved'].includes(String(sessionData.status))) return false;
      const { data: cancelled, error } = await supabase
        .from('book_request').update({ status: 'cancelled' })
        .eq('id', sessionId).eq('status', sessionData.status).select('id').maybeSingle();
      if (error || !cancelled) throw error || new Error('Cancel not confirmed');
      const isPeer = String(sessionData.session_type) === 'peer_listener';
      const table = isPeer ? 'student_schedule' : 'expert_schedule';
      const ownerCol = isPeer ? 'peer_id' : 'expert_id';
      await supabase.from(table)
        .update({ is_available: true, is_booked: false, booked_by: null })
        .eq(ownerCol, sessionData.expert_id)
        .eq('date', sessionData.session_date)
        .eq('start_time', normalizeSessionTime(sessionData.session_time) ?? sessionData.session_time)
        .eq('booked_by', sessionData.student_id);
      void requestEventPush('booking', sessionId);
      await loadSessionHistory();
      return true;
    } catch (error) {
      logger.error('Error cancelling session', error);
      return false;
    }
  };

  useEffect(() => {
    loadSessionHistory();
    if (!profileId) return undefined;
    // Channel scoped to this student (a shared name collides across
    // mounts/accounts) and filtered to their own rows only.
    const channel = supabase
      .channel(uniqueChannelName(`session_history_${profileId}`))
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'book_request',
          filter: `student_id=eq.${profileId}`,
        },
        () => loadSessionHistory(),
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [loadSessionHistory, profileId]);

  return { sessionHistory, loadingHistory, refreshHistory: loadSessionHistory, deleteSession };
};
