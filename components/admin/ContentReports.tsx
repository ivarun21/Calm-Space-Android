import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Colors } from '@/constants/Colors';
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
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(async () => {
    const cached = accountId
      ? peekScreenCache<{ rows: ReportRow[]; names: Record<string, string> }>(
          accountId, 'admin-reports') : null;
    if (cached) {
      setRows(cached.rows);
      setNames(cached.names);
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
      if (accountId) {
        saveScreenCache(accountId, 'admin-reports',
          { rows: reports, names: nextNames });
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
    const previousStatus = row.status;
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
        });
      }
      return;
    }
    setRows((prev) => prev.map((r) =>
      (r.id === row.id ? { ...r, status: previousStatus } : r)));
    Alert.alert('Could not update', 'Report status could not be saved. Please try again.');
  };

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>User Reports</Text>
      {loading ? (
        <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading reports" />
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
          <Text style={styles.note}>
            Reported by {names[row.reporter_id] ?? 'User'}
            {row.reported_user_id
              ? ` about ${names[row.reported_user_id] ?? 'User'}` : ''}
            {' • '}{formatDateTime(row.created_at)}
          </Text>
          <Text style={styles.status}>Status: {row.status}</Text>
          <View style={styles.actions}>
            {(NEXT_STATUS[row.status] ?? []).map((status) => (
              <TouchableOpacity
                key={status}
                style={styles.button}
                onPress={() => { void setStatus(row, status); }}
                accessibilityRole="button"
                accessibilityLabel={`Mark report ${status}`}
              >
                <Text style={styles.buttonText}>{status}</Text>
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
  heading: { fontSize: 17, fontWeight: '800', color: '#111318', marginBottom: 12 },
  note: { fontSize: 14, color: Colors.textSecondary },
  card: {
    backgroundColor: '#FFFFFF', borderRadius: 22, padding: 18, marginBottom: 16,
    borderWidth: 1, borderColor: '#EAF2FC', shadowColor: '#7FB3D9', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2,
  },
  title: { fontSize: 15, fontWeight: '700', color: Colors.text, textTransform: 'capitalize' },
  status: { fontSize: 14, color: Colors.primary, marginTop: 6, textTransform: 'capitalize' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  button: {
    flex: 1, minHeight: 50, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12,
    borderRadius: 16, backgroundColor: '#2E3643',
  },
  buttonText: { color: '#FFFFFF', fontWeight: '700', textTransform: 'capitalize' },

  avatar: { width: 50, height: 50, borderRadius: 25, backgroundColor: '#FBE3C2', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 19, fontWeight: '800', color: '#8A5A00' },
  statusPill: { borderRadius: 16, paddingHorizontal: 12, minHeight: 32, justifyContent: 'center' },
  statusPending: { backgroundColor: '#F3C6C6' },
  statusDone: { backgroundColor: '#DCE8D8' },
  statusPillText: { fontSize: 12, fontWeight: '800', color: '#3D4452', textTransform: 'capitalize' },
  quote: { borderLeftWidth: 3, borderLeftColor: '#D6EAFB', paddingLeft: 14, marginTop: 14 },
  quoteText: { fontSize: 15, color: '#3D4452', lineHeight: 22 },
});
