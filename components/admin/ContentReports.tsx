import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { fetchPublicProfilesByIds } from '@/lib/publicProfiles';
import { formatDateTime } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { Alert } from '@/lib/appAlert';

interface ReportRow {
  id: string;
  reporter_id: string;
  reported_user_id: string | null;
  target_type: string;
  target_id: string;
  reason: string;
  status: string;
  created_at: string;
}

const NEXT_STATUS: Record<string, string[]> = {
  pending: ['reviewed', 'actioned', 'dismissed'],
  reviewed: ['actioned', 'dismissed'],
  actioned: [],
  dismissed: [],
};

/** Admin review of user reports (content_reports table). */
export function ContentReports() {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  // Reported post/comment text by report id, when it still exists.
  const [previews, setPreviews] = useState<Record<string, string>>({});
  // Per-row lock: one report's status save must not be re-tapped or
  // raced by another status tap on the same row.
  const [updatingIds, setUpdatingIds] = useState<Set<string>>(new Set());
  const updatingRef = useRef(new Set<string>());
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(async () => {
    const cached = accountId
      ? peekScreenCache<{ rows: ReportRow[]; names: Record<string, string>; previews?: Record<string, string> }>(
          accountId, 'admin-reports') : null;
    if (cached) {
      setRows(cached.rows);
      setNames(cached.names);
      setPreviews(cached.previews ?? {});
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const { data, error } = await supabase
        .from('content_reports')
        .select('id, reporter_id, reported_user_id, target_type, target_id, reason, status, created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      const reports = (data ?? []) as ReportRow[];
      setRows(reports);
      setLoading(false);
      const ids = [...new Set(reports.flatMap((r) =>
        [r.reporter_id, r.reported_user_id].filter(Boolean) as string[]))];
      let nextNames: Record<string, string> = {};
      if (ids.length) {
        const { data: profiles } = await fetchPublicProfilesByIds(ids);
        nextNames = Object.fromEntries(
          profiles.map((p) => [p.id, p.name ?? 'User']));
        setNames(nextNames);
      }
      // Reported content preview: fetch the actual post/comment
      // text for post/comment reports so the admin can see what was
      // reported. Best effort only — a deleted target or a table
      // that is not live yet simply shows no preview.
      const nextPreviews: Record<string, string> = {};
      try {
        const postIds = reports.filter((r) => r.target_type === 'post').map((r) => r.target_id);
        const commentIds = reports.filter((r) => r.target_type === 'comment').map((r) => r.target_id);
        const byTarget = new Map<string, string>();
        if (postIds.length) {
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
        }
        if (commentIds.length) {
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
        }
        reports.forEach((r) => {
          const preview = byTarget.get(String(r.target_id));
          if (preview) nextPreviews[r.id] = preview;
        });
        setPreviews(nextPreviews);
      } catch {
        // Preview is optional; the report itself still shows.
      }
      if (accountId) {
        saveScreenCache(accountId, 'admin-reports',
          { rows: reports, names: nextNames, previews: nextPreviews });
      }
    } catch {
      // Table/policy not live yet: show empty, never a raw error.
      if (!cached) {
        setUnavailable(true);
        setRows([]);
      }
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => { void load(); }, [load]);

  const setStatus = async (row: ReportRow, status: string) => {
    if (updatingRef.current.has(row.id)) return;
    updatingRef.current.add(row.id);
    setUpdatingIds((prev) => new Set(prev).add(row.id));
    const previousStatus = row.status;
    try {
    // UI turant badlo; server mana kare to wapas purana + saaf
    // sandesh. Pehle fail chup-chaap hota tha, admin ko lagta tha
    // button kaam hi nahi karta.
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, status } : r)));
    const { data, error } = await supabase
      .from('content_reports')
      .update({ status })
      .eq('id', row.id)
      .select('id, status')
      .maybeSingle();
    if (!error && data?.status === status) {
      if (accountId) {
        saveScreenCache(accountId, 'admin-reports', {
          rows: rows.map((r) => (r.id === row.id ? { ...r, status } : r)),
          names,
          previews,
        });
      }
      return;
    }
    setRows((prev) => prev.map((r) =>
      (r.id === row.id ? { ...r, status: previousStatus } : r)));
    Alert.alert('Could not update', 'Report status could not be saved. Please try again.');
    } catch {
      setRows((prev) => prev.map((r) =>
        (r.id === row.id ? { ...r, status: previousStatus } : r)));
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

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>User Reports</Text>
      {loading ? (
        <ActivityIndicator color={'#5B4BC4'} accessibilityLabel="Loading reports" />
      ) : rows.length === 0 ? (
        <Text style={styles.note}>
          {unavailable ? 'No reports to review right now.' : 'No reports yet.'}
        </Text>
      ) : rows.map((row) => (
        <View key={row.id} style={styles.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{(names[row.reported_user_id ?? ''] ?? names[row.reporter_id] ?? 'U').charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title} numberOfLines={2}>
                {names[row.reported_user_id ?? ''] ?? 'Reported content'}
              </Text>
              <Text style={styles.note} numberOfLines={1}>
                {row.target_type} • {formatDateTime(row.created_at)}
              </Text>
            </View>
            <View style={[styles.statusPill, row.status === 'pending' ? styles.statusPending : styles.statusDone]}>
              <Text style={styles.statusPillText}>{row.status}</Text>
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
              <Text style={styles.quoteText} numberOfLines={4}>{previews[row.id]}</Text>
            </View>
          ) : null}
          <Text style={styles.note}>
            Reported by {names[row.reporter_id] ?? 'User'}
            {row.reported_user_id
              ? ` about ${names[row.reported_user_id] ?? 'User'}` : ''}
            {' • '}{formatDateTime(row.created_at)}
          </Text>
          <Text style={styles.status}>Status: {row.status}</Text>
          <View style={styles.actions}>
            {(NEXT_STATUS[row.status] ?? []).map((status) => (
              <TouchableOpacity activeOpacity={0.85}
                key={status}
                style={[styles.button, updatingIds.has(row.id) && { opacity: 0.6 }]}
                onPress={() => { void setStatus(row, status); }}
                disabled={updatingIds.has(row.id)}
                accessibilityRole="button"
                accessibilityLabel={`Mark report ${status}`}
                accessibilityState={{ disabled: updatingIds.has(row.id), busy: updatingIds.has(row.id) }}
              >
                <Text style={styles.buttonText}>{updatingIds.has(row.id) ? 'Updating...' : status}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ))}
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
