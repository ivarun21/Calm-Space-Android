import { useCallback, useEffect, useRef, useState } from 'react';
import {
  StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { fetchPublicProfilesByIds } from '@/lib/publicProfiles';
import { formatDateTime } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { Alert } from '@/lib/appAlert';
import { requestEventPush } from '@/lib/notificationService';
import { AutoRetry } from '@/components/AutoRetry';
import {
  CONTENT_REPORT_FALLBACK_PATTERN,
  contentReportKey,
  isResolvedFallbackReport,
  parseContentReportFallbackMessage,
} from '@/lib/contentReportFallback';

interface ReportRow {
  id: string;
  reporter_id: string;
  reported_user_id: string | null;
  target_type: string;
  target_id: string;
  reason: string;
  status: string;
  created_at: string;
  /** 'help-fallback': content_reports fail hone par help table
   * mein gayi report; id 'help:<help-row-id>' hota hai. */
  source?: 'content_reports' | 'help-fallback';
}

/**
 * Help table ki fallback report rows ko Reports list ki row
 * banao, taaki wo Admin ko yahin dikhe, gayab na ho. Format
 * bigda ho tab bhi row dikhti hai, reason mein asal message.
 */
async function fetchFallbackReports(): Promise<ReportRow[]> {
  try {
    // Status ke saath padho taaki migration ke baad resolved
    // mark hui copy dobara na gine. Column live na ho to bina
    // status ke purana tareeka chalega, list tootti nahi.
    let result = await supabase
      .from('help')
      .select('id, message, created_at, status')
      .ilike('message', CONTENT_REPORT_FALLBACK_PATTERN)
      .order('created_at', { ascending: false })
      .limit(100);
    if (result.error) {
      result = await supabase
        .from('help')
        .select('id, message, created_at')
        .ilike('message', CONTENT_REPORT_FALLBACK_PATTERN)
        .order('created_at', { ascending: false })
        .limit(100);
    }
    const { data, error } = result;
    if (error || !data) return [];
    return data
      .filter((row: { status?: string | null }) =>
        !isResolvedFallbackReport(row.status))
      .map((row: { id: string; message: string; created_at: string }) => {
      const fields = parseContentReportFallbackMessage(row.message);
      return {
        id: `help:${row.id}`,
        reporter_id: fields?.reporterId ?? '',
        reported_user_id: fields?.reportedUserId ?? null,
        target_type: fields?.targetType ?? 'content',
        target_id: fields?.targetId ?? '',
        reason: fields?.reason ?? row.message,
        status: 'pending',
        created_at: row.created_at,
        source: 'help-fallback' as const,
        };
      });
  } catch {
    return [];
  }
}

const byNewest = (a: ReportRow, b: ReportRow) =>
  String(b.created_at).localeCompare(String(a.created_at));

const REPORT_PAGE_SIZE = 50;

const NEXT_STATUS: Record<string, string[]> = {
  pending: ['reviewed', 'actioned', 'dismissed'],
  reviewed: ['actioned', 'dismissed'],
  // Closed reports can be reopened back to reviewed.
  actioned: ['reviewed'],
  dismissed: ['reviewed'],
};

// Names + reported-content previews for a page of reports.
const enrichReports = async (
  reports: ReportRow[],
  onNames?: (names: Record<string, string>) => void,
) => {
  const ids = [...new Set(reports.flatMap((r) =>
    [r.reporter_id, r.reported_user_id].filter(Boolean) as string[]))];
  // Naam aur preview ek saath laao: pehle naam khatm hone ke baad
  // preview shuru hota tha, reports dugni der mein taiyaar hote the.
  const namesLoad = (async (): Promise<Record<string, string>> => {
    if (!ids.length) return {};
    const { data: profiles } = await fetchPublicProfilesByIds(ids);
    const loaded = Object.fromEntries(
      profiles.map((p) => [p.id, p.name ?? 'User']));
    onNames?.(loaded);
    return loaded;
  })();
  // Reported content preview: fetch the actual post/comment
  // text for post/comment reports so the admin can see what was
  // reported. Best effort only — a deleted target or a table
  // that is not live yet simply shows no preview.
  const nextPreviews: Record<string, string> = {};
  try {
    const postIds = reports.filter((r) => r.target_type === 'post').map((r) => r.target_id);
    const commentIds = reports.filter((r) => r.target_type === 'comment').map((r) => r.target_id);
    const byTarget = new Map<string, string>();
    // Post aur comment preview bhi ek saath, ek ke baad ek nahi.
    const loadPosts = async () => {
      if (!postIds.length) return;
      let { data: posts, error: postError } = await supabase
        .from('community_feed').select('id, content, media_type').in('id', postIds);
      if (postError) {
        ({ data: posts } = await supabase
          .from('community_post').select('id, content, media_type').in('id', postIds));
      }
      (posts ?? []).forEach((post: { id: string; content?: string | null; media_type?: string | null }) => {
        const text = typeof post.content === 'string' ? post.content.trim() : '';
        byTarget.set(String(post.id),
          text || (post.media_type ? `[${post.media_type} post]` : ''));
      });
    };
    const loadComments = async () => {
      if (!commentIds.length) return;
      let { data: comments, error: commentError } = await supabase
        .from('community_comments').select('id, content').in('id', commentIds);
      if (commentError) {
        ({ data: comments } = await supabase
          .from('post_comment').select('id, content').in('id', commentIds));
      }
      (comments ?? []).forEach((comment: { id: string; content?: string | null }) => {
        byTarget.set(String(comment.id),
          typeof comment.content === 'string' ? comment.content.trim() : '');
      });
    };
    await Promise.all([loadPosts(), loadComments()]);
    reports.forEach((r) => {
      const preview = byTarget.get(String(r.target_id));
      if (preview) nextPreviews[r.id] = preview;
    });
  } catch {
    // Preview is optional; the report itself still shows.
  }
  return { names: await namesLoad, previews: nextPreviews };
};

/** Admin review of all reports — community (post/comment) aur user, ek hi list (content_reports). */
export function ContentReports() {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  // Aakhri copy pehle render se hi dikhao, taaza peeche se aayegi.
  const cachedReports = useCallback(() => (accountId
    ? peekScreenCache<{ rows: ReportRow[]; names: Record<string, string>; previews?: Record<string, string> }>(
        accountId, 'admin-reports')
    : null), [accountId]);
  const [rows, setRows] = useState<ReportRow[]>(
    () => cachedReports()?.rows ?? []);
  const [names, setNames] = useState<Record<string, string>>(
    () => cachedReports()?.names ?? {});
  // Reported post/comment text by report id, when it still exists.
  const [previews, setPreviews] = useState<Record<string, string>>(
    () => cachedReports()?.previews ?? {});
  // Per-row lock: one report's status save must not be re-tapped or
  // raced by another status tap on the same row.
  const [updatingIds, setUpdatingIds] = useState<Set<string>>(new Set());
  const updatingRef = useRef(new Set<string>());
  const [loading, setLoading] = useState(() => !cachedReports());
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const [unavailable, setUnavailable] = useState(false);
  // Latest values for saving the copy kept on the phone: quick
  // successive status changes must build on the newest list, not
  // on the list from when a tap started.
  const rowsRef = useRef<ReportRow[]>([]);
  const namesRef = useRef<Record<string, string>>({});
  const previewsRef = useRef<Record<string, string>>({});
  useEffect(() => { rowsRef.current = rows; }, [rows]);
  useEffect(() => { namesRef.current = names; }, [names]);
  useEffect(() => { previewsRef.current = previews; }, [previews]);

  // Account badle to uski aakhri copy turant dikhao.
  const [prevAccountId, setPrevAccountId] = useState(accountId);
  if (prevAccountId !== accountId) {
    setPrevAccountId(accountId);
    const cached = cachedReports();
    if (cached) {
      setRows(cached.rows);
      setNames(cached.names);
      setPreviews(cached.previews ?? {});
      setLoading(false);
    } else {
      setLoading(true);
    }
  }

  // Taaza reports laakar lagao; state sirf jawab aane ke baad
  // badalta hai. Naam preview se pehle aa jaate hain, jaise
  // pehle hota tha.
  const fetchReports = useCallback(async (isAlive: () => boolean) => {
    const cached = cachedReports();
    try {
      // content_reports aur help-fallback dono ek saath: fallback
      // report bhi yahin pending bankar dikhe.
      const [{ data, error }, fallback] = await Promise.all([
        supabase
          .from('content_reports')
          .select('id, reporter_id, reported_user_id, target_type, target_id, reason, status, created_at')
          .order('created_at', { ascending: false })
          .range(0, REPORT_PAGE_SIZE - 1),
        fetchFallbackReports(),
      ]);
      if (error && !fallback.length) throw error;
      if (!isAlive()) return;
      // Jo report content_reports mein aa chuki hai, uski
      // fallback copy dobara mat dikhao — ek report, ek row.
      const realKeys = new Set(((data ?? []) as ReportRow[]).map((r) =>
        contentReportKey(r.reporter_id, r.target_type, r.target_id)));
      const reports = [
        ...((data ?? []) as ReportRow[]),
        ...fallback.filter((r) => !realKeys.has(
          contentReportKey(r.reporter_id, r.target_type, r.target_id))),
      ].sort(byNewest);
      setHasMore(!error && (data ?? []).length >= REPORT_PAGE_SIZE);
      setUnavailable(Boolean(error));
      setRows(reports);
      setLoading(false);
      const { names: nextNames, previews: nextPreviews } =
        await enrichReports(reports, (earlyNames) => {
          if (isAlive()) setNames(earlyNames);
        });
      if (!isAlive()) return;
      setNames(nextNames);
      setPreviews(nextPreviews);
      if (accountId) {
        saveScreenCache(accountId, 'admin-reports',
          { rows: reports, names: nextNames, previews: nextPreviews });
      }
    } catch {
      if (!isAlive()) return;
      // Loading failed: say so plainly with Retry. Never show a
      // failed load as "No reports", and keep any saved copy
      // visible under the error note.
      setUnavailable(true);
      if (!cached) {
        setRows([]);
      }
    } finally {
      if (isAlive()) setLoading(false);
    }
  }, [accountId, cachedReports]);

  const load = useCallback(async () => {
    const cached = cachedReports();
    if (cached) {
      setRows(cached.rows);
      setNames(cached.names);
      setPreviews(cached.previews ?? {});
      setLoading(false);
    } else {
      setLoading(true);
    }
    await fetchReports(() => true);
  }, [cachedReports, fetchReports]);

  useEffect(() => {
    let alive = true;
    void (async () => { await fetchReports(() => alive); })();
    return () => { alive = false; };
  }, [fetchReports]);

  const loadMore = async () => {
    if (loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      // Offset sirf content_reports rows se: fallback rows is
      // paging mein nahi aati, warna purani report chhoot jaati.
      const from = rowsRef.current.filter(
        (r) => r.source !== 'help-fallback').length;
      const { data, error } = await supabase
        .from('content_reports')
        .select('id, reporter_id, reported_user_id, target_type, target_id, reason, status, created_at')
        .order('created_at', { ascending: false })
        .range(from, from + REPORT_PAGE_SIZE - 1);
      if (error) throw error;
      const older = (data ?? []) as ReportRow[];
      setHasMore(older.length >= REPORT_PAGE_SIZE);
      if (!older.length) return;
      const seen = new Set(rowsRef.current.map((r) => r.id));
      const fresh = older.filter((r) => !seen.has(r.id));
      const { names: moreNames, previews: morePreviews } = await enrichReports(fresh);
      const nextRows = [...rowsRef.current, ...fresh].sort(byNewest);
      const nextNames = { ...namesRef.current, ...moreNames };
      const nextPreviews = { ...previewsRef.current, ...morePreviews };
      rowsRef.current = nextRows;
      setRows(nextRows);
      setNames(nextNames);
      setPreviews(nextPreviews);
      if (accountId) {
        saveScreenCache(accountId, 'admin-reports',
          { rows: nextRows, names: nextNames, previews: nextPreviews });
      }
    } catch {
      Alert.alert('Could not load', 'Older reports could not be loaded. Please try again.');
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  };

  const setStatus = async (row: ReportRow, status: string) => {
    if (updatingRef.current.has(row.id)) return;
    updatingRef.current.add(row.id);
    setUpdatingIds((prev) => new Set(prev).add(row.id));
    const previousStatus = row.status;
    // Fallback report help table mein hai: band karna matlab
    // woh row hatana. Fail ho to report list mein rehti hai.
    if (row.source === 'help-fallback') {
      try {
        const { data, error } = await supabase
          .from('help')
          .delete()
          .eq('id', row.id.slice('help:'.length))
          .select('id')
          .maybeSingle();
        if (error || !data) throw error || new Error('not deleted');
        const nextRows = rowsRef.current.filter((r) => r.id !== row.id);
        rowsRef.current = nextRows;
        setRows(nextRows);
        if (accountId) {
          saveScreenCache(accountId, 'admin-reports', {
            rows: nextRows,
            names: namesRef.current,
            previews: previewsRef.current,
          });
        }
      } catch {
        Alert.alert('Could not update', 'Report status could not be saved. Please try again.');
      } finally {
        updatingRef.current.delete(row.id);
        setUpdatingIds((prev) => {
          const next = new Set(prev);
          next.delete(row.id);
          return next;
        });
      }
      return;
    }
    try {
    // UI turant badlo; server mana kare to wapas purana + saaf
    // sandesh. Pehle fail chup-chaap hota tha, admin ko lagta tha
    // button kaam hi nahi karta.
    setRows((prev) => {
      const next = prev.map((r) => (r.id === row.id ? { ...r, status } : r));
      rowsRef.current = next;
      return next;
    });
    const { data, error } = await supabase
      .from('content_reports')
      .update({ status })
      .eq('id', row.id)
      .select('id, status')
      .maybeSingle();
    if (!error && data?.status === status) {
      // Reporter ko closed-app push: sirf row id jaata hai,
      // server Admin actor + status + umar verify karta hai.
      void requestEventPush('report_update', row.id);
      if (accountId) {
        // Build the saved copy from the latest list, so another
        // report changed a moment ago is not reverted by this save.
        const latestRows = rowsRef.current.map((r) =>
          (r.id === row.id ? { ...r, status } : r));
        rowsRef.current = latestRows;
        saveScreenCache(accountId, 'admin-reports', {
          rows: latestRows,
          names: namesRef.current,
          previews: previewsRef.current,
        });
      }
      return;
    }
    setRows((prev) => {
      const next = prev.map((r) =>
        (r.id === row.id ? { ...r, status: previousStatus } : r));
      rowsRef.current = next;
      return next;
    });
    Alert.alert('Could not update', 'Report status could not be saved. Please try again.');
    } catch {
      setRows((prev) => {
        const next = prev.map((r) =>
          (r.id === row.id ? { ...r, status: previousStatus } : r));
        rowsRef.current = next;
        return next;
      });
      Alert.alert('Could not update', 'Report status could not be saved. Please try again.');
    } finally {
      updatingRef.current.delete(row.id);
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.delete(row.id);
        return next;
      });
    }
  };

  const confirmStatus = (row: ReportRow, status: string) => {
    if (row.source === 'help-fallback') {
      Alert.alert('Close this report?',
        'This report was saved through the Help fallback. Closing it removes it from Reports.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Close report', onPress: () => { void setStatus(row, status); } },
        ]);
      return;
    }
    const reopening = status === 'reviewed'
      && (row.status === 'actioned' || row.status === 'dismissed');
    if (!reopening) {
      void setStatus(row, status);
      return;
    }
    Alert.alert('Reopen this report?',
      'This report will go back to reviewed so it can be looked at again.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reopen', onPress: () => { void setStatus(row, status); } },
      ]);
  };

  return (
    <View style={styles.container}>
      <Text style={[styles.heading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Reports</Text>
      <Text style={styles.note}>Community and user reports together. Newest first.</Text>
      {unavailable && !loading ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorText}>
            Reports could not be loaded. Check your connection and try again.
          </Text>
          <AutoRetry onRetry={() => { void load(); }} />
        </View>
      ) : null}
      {loading ? (
        null
      ) : rows.length === 0 ? (
        unavailable ? null : <Text style={[styles.note, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No reports yet.</Text>
      ) : rows.map((row) => (
        <View key={row.id} style={styles.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={styles.avatar}>
              <Text style={[styles.avatarText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{(names[row.reported_user_id ?? ''] ?? names[row.reporter_id] ?? 'U').charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                {names[row.reported_user_id ?? ''] ?? 'Reported content'}
              </Text>
              <Text style={styles.note}>
                {row.target_type === 'user' ? 'User report' : `Community report • ${row.target_type}`} • {formatDateTime(row.created_at)}
              </Text>
            </View>
            <View style={[styles.statusPill, row.status === 'pending' ? styles.statusPending : styles.statusDone]}>
              <Text style={[styles.statusPillText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{row.status}</Text>
            </View>
          </View>
          <View style={styles.quote}>
            <Text style={styles.quoteText}>{row.reason}</Text>
          </View>
          {previews[row.id] ? (
            <View style={styles.preview}>
              <Text style={styles.previewLabel}>
                Reported {row.target_type === 'comment' ? 'comment' : 'post'}
              </Text>
              <Text style={styles.quoteText}>{previews[row.id]}</Text>
            </View>
          ) : null}
          <Text style={styles.note}>
            Reported by {names[row.reporter_id] ?? 'User'}
            {row.reported_user_id
              ? ` about ${names[row.reported_user_id] ?? 'User'}` : ''}
            {' • '}{formatDateTime(row.created_at)}
          </Text>
          <Text style={[styles.status, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Status: {row.status}</Text>
          {row.source === 'help-fallback' ? (
            <Text style={styles.note}>Saved through Help fallback</Text>
          ) : null}
          <View style={styles.actions}>
            {(NEXT_STATUS[row.status] ?? []).map((status) => (
              <TouchableOpacity activeOpacity={0.85}
                key={status}
                style={[styles.button, updatingIds.has(row.id) && { opacity: 0.6 }]}
                onPress={() => confirmStatus(row, status)}
                disabled={updatingIds.has(row.id)}
                accessibilityRole="button"
                accessibilityLabel={status === 'reviewed'
                  && (row.status === 'actioned' || row.status === 'dismissed')
                  ? 'Reopen report' : `Mark report ${status}`}
                accessibilityState={{ disabled: updatingIds.has(row.id), busy: updatingIds.has(row.id) }}
              >
                <Text style={[styles.buttonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {updatingIds.has(row.id)
                    ? 'Updating...'
                    : status === 'reviewed'
                      && (row.status === 'actioned' || row.status === 'dismissed')
                      ? 'Reopen' : status}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ))}
      {hasMore && !loading ? (
        <TouchableOpacity activeOpacity={0.85} style={styles.loadMore}
          onPress={() => { void loadMore(); }} disabled={loadingMore}
          accessibilityRole="button" accessibilityLabel="Load older reports"
          accessibilityState={{ disabled: loadingMore, busy: loadingMore }}>
          {loadingMore
            ? <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Loading...</Text>
            : <Text style={[styles.buttonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Load older reports</Text>}
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: 16 },
  heading: { fontSize: 17, fontWeight: '800', color: '#171233', marginBottom: 12 },
  note: { fontSize: 14, color: '#4B4560' },
  card: {
    backgroundColor: '#F7F0FE', borderRadius: 26, padding: 18, marginBottom: 16,
    shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3,
  },
  title: { fontSize: 15, fontWeight: '700', color: '#171233', textTransform: 'capitalize' },
  status: { fontSize: 14, color: '#5B4BC4', marginTop: 6, textTransform: 'capitalize' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  button: {
    flex: 1, minHeight: 50, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12,
    borderRadius: 999, backgroundColor: '#2E6BD8',
  },
  buttonText: { color: '#FFFFFF', fontWeight: '700', textTransform: 'capitalize' },
  loadMore: {
    minHeight: 50, borderRadius: 999, backgroundColor: '#2E6BD8',
    alignItems: 'center', justifyContent: 'center', marginBottom: 16,
  },
  errorCard: {
    backgroundColor: '#FDEBD7', borderRadius: 20, borderWidth: 1,
    borderColor: '#F2C894', padding: 14, marginTop: 12, marginBottom: 4,
  },
  errorText: { color: '#171233', fontSize: 14, lineHeight: 19 },
  retry: {
    minHeight: 48, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#2E6BD8', borderRadius: 999, marginTop: 12,
  },
  retryText: { color: '#FFFFFF', fontWeight: 'bold', fontSize: 14 },

  avatar: { width: 50, height: 50, borderRadius: 25, backgroundColor: '#FDEBD7', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 19, fontWeight: '800', color: '#C2610C' },
  statusPill: { borderRadius: 24, paddingHorizontal: 12, minHeight: 32, justifyContent: 'center' },
  statusPending: { backgroundColor: '#FBDCE6' },
  statusDone: { backgroundColor: '#DDF0E2' },
  statusPillText: { fontSize: 12, fontWeight: '800', color: '#9D174D', textTransform: 'capitalize' },
  quote: { borderLeftWidth: 3, borderLeftColor: '#E3EAFB', paddingLeft: 14, marginTop: 14 },
  preview: { backgroundColor: '#EFE9FB', borderRadius: 18, padding: 12, marginTop: 12 },
  previewLabel: { fontSize: 12, fontWeight: '700', color: '#5B4BC4', marginBottom: 4, textTransform: 'uppercase' },
  quoteText: { fontSize: 15, color: '#4B4560', lineHeight: 22 },
});
