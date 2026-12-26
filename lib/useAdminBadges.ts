import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { applyActiveSosFilter } from '@/lib/sosCount';
import { CONTENT_REPORT_FALLBACK_PATTERN } from '@/lib/contentReportFallback';

// Support Team ke red-dot number: Moderation ke teeno upper
// button par apni-apni ginti — Reports (pending), Location
// (active SOS: status active + is_emergency, Overview ke
// Emergency card wali hi definition — aam location share is
// ginti mein nahi) aur Help (sirf unresolved, Batch 4: status
// column live hote hi resolved wali ginti se bahar; column na
// ho to purani kul ginti hi chalegi, badge tootta nahi).
// Report fallback wali help rows Reports mein ginti hain, Help
// mein nahi, taaki report kahin gayab na ho aur double bhi na
// gine. Naya aate hi number badhta hai,
// delete/inactive/reviewed/resolved hote hi ghat jata hai,
// kyunki har realtime badlav par ginti server se dobara li
// jaati hai.

export interface AdminBadgeCounts {
  helpCount: number;
  locationCount: number;
  reportCount: number;
}

const ZERO: AdminBadgeCounts = { helpCount: 0, locationCount: 0, reportCount: 0 };

async function headCount(
  table: string,
  apply?: (q: any) => any,
): Promise<number | null> {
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

export function useAdminBadges(
  userId: string | null | undefined,
  enabled: boolean,
): AdminBadgeCounts {
  // Count kis user ka hai woh saath rakho: user badalte hi purana
  // number apne aap 0 dikhega.
  const [entry, setEntry] = useState<
    { userId: string; counts: AdminBadgeCounts } | null
  >(null);
  const counts = enabled && userId && entry?.userId === userId
    ? entry.counts
    : ZERO;
  const ownerRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    ownerRef.current = enabled && userId ? userId : null;
  });

  const generationRef = useRef(0);
  const recount = useCallback(async () => {
    const owner = ownerRef.current;
    if (!owner) return;
    const generation = ++generationRef.current;
    const stale = () =>
      generation !== generationRef.current || ownerRef.current !== owner;
    const [help, locations, reports, fallbackReports] = await Promise.all([
      // Unresolved help hi badge mein: resolved mark hote hi
      // number ghat jata hai. Status column live na ho to ye
      // count fail hoga aur purani kul ginti chalegi.
      (async () => {
        const unresolved = await headCount('help', (q) =>
          q.not('message', 'ilike', CONTENT_REPORT_FALLBACK_PATTERN)
            .or('status.is.null,status.neq.resolved'));
        if (unresolved !== null) return unresolved;
        return headCount('help', (q) =>
          q.not('message', 'ilike', CONTENT_REPORT_FALLBACK_PATTERN));
      })(),
      headCount('student_locations', (q) => applyActiveSosFilter(q)),
      headCount('content_reports', (q) => q.eq('status', 'pending')),
      // Resolved mark hui fallback copy asal report ban chuki
      // hai; use badge mein dobara ginna double count hoga.
      // Status column live na ho to purani kul ginti chalegi.
      (async () => {
        const open = await headCount('help', (q) =>
          q.ilike('message', CONTENT_REPORT_FALLBACK_PATTERN)
            .or('status.is.null,status.neq.resolved'));
        if (open !== null) return open;
        return headCount('help', (q) =>
          q.ilike('message', CONTENT_REPORT_FALLBACK_PATTERN));
      })(),
    ]);
    const reportTotal = reports === null && fallbackReports === null
      ? null
      : (reports ?? 0) + (fallbackReports ?? 0);
    if (stale()) return;
    // Ek ginti fail ho to uska purana number hi rehne do.
    setEntry((prev) => {
      const before = prev?.userId === owner ? prev.counts : ZERO;
      return {
        userId: owner,
        counts: {
          helpCount: help ?? before.helpCount,
          locationCount: locations ?? before.locationCount,
          reportCount: reportTotal ?? before.reportCount,
        },
      };
    });
  }, []);

  useEffect(() => {
    if (!enabled || !userId) return;
    void recount();
    const stopRealtime = subscribeWithResubscribe(
      () => supabase
      .channel(uniqueChannelName(`admin_badges_${userId}`))
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'help' },
        () => { void recount(); })
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'student_locations' },
        () => { void recount(); })
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'content_reports' },
        () => { void recount(); }),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        if (status === 'SUBSCRIBED') void recount();
      },
    );
    const timer = setInterval(() => { void recount(); }, 60_000);
    return () => {
      clearInterval(timer);
      stopRealtime();
    };
  }, [enabled, userId, recount]);

  return counts;
}
