import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Colors } from '@/constants/Colors';
import { supabase } from '@/lib/supabase';
import { activityLabel } from '@/lib/integrity';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { useAuth } from '@/providers/AuthProvider';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { fetchAdminProfileList } from '@/lib/publicProfiles';

const stripSearchControlChars = (text: string) => text.replace(/[\u0000-\u001F\u007F]/g, '');

interface LogUser {
  id: string;
  name: string;
  email: string;
  username: string | null;
  registration: string | null;
  phone: string | null;
  role: string | null;
  faculty: string | null;
  dob: string | null;
}

interface ActivityRow {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

interface LogsData {
  users: LogUser[];
  rows: ActivityRow[];
}

const toUser = (p: Record<string, unknown>): LogUser => ({
  id: String(p.id),
  name: typeof p.name === 'string' && p.name ? p.name : 'User',
  email: typeof p.email === 'string' && p.email ? p.email : 'No email',
  username: typeof p.username === 'string' && p.username ? p.username : null,
  registration: p.registration_number != null && String(p.registration_number) !== '0'
    ? String(p.registration_number) : null,
  phone: p.phone_number != null && String(p.phone_number) !== '0'
    ? String(p.phone_number) : null,
  role: typeof p.type === 'string' && p.type ? p.type : null,
  faculty: typeof p.course === 'string' && p.course ? p.course : null,
  dob: typeof p.date_of_birth === 'string' && p.date_of_birth ? p.date_of_birth : null,
});

/**
 * Admin activity logs, per user.
 * List: har user ka ek box, sirf naam aur email.
 * Box click: upar do section — user details, aur us user ki activity
 * (kaun sa action/button use hua, messages mein kis se baat hui).
 * Privacy: message, journal, mood ya post ka content yahan kabhi
 * query hi nahi hota; sirf action ka naam, samay aur dusre user ka
 * naam/role dikhta hai. Rows ek mahine baad delete ho jaati hain.
 */
export function ActivityLogs() {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const [data, setData] = useState<LogsData>({ users: [], rows: [] });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const cached = accountId
      ? peekScreenCache<LogsData>(accountId, 'admin-logs-users') : null;
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setFailed(false);
    try {
      const [profiles, logs] = await Promise.all([
        fetchAdminProfileList(),
        supabase
          .from('audit_log')
          .select('id, actor_id, actor_name, actor_role, action, target_type, target_id, details, created_at')
          .order('created_at', { ascending: false })
          .limit(500),
      ]);
      if (profiles.error) throw profiles.error;
      if (logs.error) throw logs.error;
      const users = (profiles.data ?? []).map(toUser)
        .sort((a, b) => a.name.localeCompare(b.name));
      const next: LogsData = { users, rows: (logs.data ?? []) as ActivityRow[] };
      setData(next);
      if (accountId) saveScreenCache(accountId, 'admin-logs-users', next);
    } catch {
      if (!cached) setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => { void load(); }, [load]);

  const userById = useMemo(
    () => new Map(data.users.map((user) => [user.id, user])),
    [data.users],
  );
  const selected = selectedId ? userById.get(selectedId) ?? null : null;
  const selectedRows = useMemo(
    () => (selectedId ? data.rows.filter((row) => row.actor_id === selectedId) : []),
    [data.rows, selectedId],
  );

  const q = query.trim().toLowerCase();
  const shownUsers = q
    ? data.users.filter((user) =>
        user.name.toLowerCase().includes(q) || user.email.toLowerCase().includes(q))
    : data.users;

  // Ek activity line ka safe varnan: content kabhi nahi.
  const describe = (row: ActivityRow): string | null => {
    if (row.action === 'message.send') {
      const partner = row.target_id ? userById.get(row.target_id) : undefined;
      const partnerName = partner?.name
        ?? (typeof row.details?.partner_name === 'string' ? row.details.partner_name : null);
      if (!partnerName) return 'With another user';
      return `With ${partnerName}${partner?.role ? ` (${partner.role})` : ''}`;
    }
    if (typeof row.details?.to === 'string' && row.details.to) {
      return `Changed to ${row.details.to}`;
    }
    return null;
  };

  if (selected) {
    const details: [string, string | null][] = [
      ['Name', selected.name],
      ['Email', selected.email],
      ['Registration number', selected.registration],
      ['Phone', selected.phone],
      ['Role', selected.role],
      ['Faculty', selected.faculty],
      ['Username', selected.username],
      ['Date of birth', selected.dob],
    ];
    return (
      <View style={styles.container}>
        <TouchableOpacity
          style={styles.back}
          onPress={() => setSelectedId(null)}
          accessibilityRole="button"
          accessibilityLabel="Back to all users"
        >
          <Text style={styles.backText}>‹ All users</Text>
        </TouchableOpacity>

        <Text style={styles.heading}>User Details</Text>
        <View style={styles.card}>
          {details.map(([label, value]) => (
            <View key={label} style={styles.detailRow}>
              <Text style={styles.detailLabel}>{label}</Text>
              <Text style={styles.detailValue}>{value ?? 'Not added'}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.heading}>Activity</Text>
        <Text style={styles.note}>
          Sirf action aur samay dikhta hai. Message, journal ya mood ka
          content yahan kabhi nahi dikhta.
        </Text>
        {selectedRows.length === 0 ? (
          <Text style={styles.empty}>No activity recorded for this user yet.</Text>
        ) : selectedRows.map((row) => {
          const line = describe(row);
          return (
            <View key={row.id} style={styles.card}>
              <Text style={styles.action}>{activityLabel(row.action)}</Text>
              {line ? <Text style={styles.meta}>{line}</Text> : null}
              <Text style={styles.meta}>{new Date(row.created_at).toLocaleString()}</Text>
            </View>
          );
        })}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Activity Logs</Text>
      <Text style={styles.note}>
        Har user ka box hai. Box par tap karo to uski details aur activity
        dikhegi. Activity ek mahine baad delete ho jaati hai.
      </Text>
      <TextInput
        value={query}
        onChangeText={(text) => setQuery(stripSearchControlChars(text))}
        placeholder="Search name or email..."
        placeholderTextColor={Colors.textSecondary}
        style={styles.search}
        maxLength={INPUT_LIMITS.search}
        returnKeyType="search"
        accessibilityLabel="Search users in activity logs"
      />
      {loading ? (
        <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading activity logs" />
      ) : failed ? (
        <View>
          <Text style={styles.empty}>Logs could not be loaded.</Text>
          <TouchableOpacity
            style={styles.retry}
            onPress={() => { void load(); }}
            accessibilityRole="button"
            accessibilityLabel="Retry loading activity logs"
          >
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : shownUsers.length === 0 ? (
        <Text style={styles.empty}>{q ? 'No user matches your search.' : 'No users yet.'}</Text>
      ) : shownUsers.map((user) => (
        <TouchableOpacity
          key={user.id}
          style={styles.userBox}
          onPress={() => setSelectedId(user.id)}
          accessibilityRole="button"
          accessibilityLabel={`View activity of ${user.name}`}
        >
          <View style={styles.userText}>
            <Text style={styles.userName} numberOfLines={1}>{user.name}</Text>
            <Text style={styles.userEmail} numberOfLines={1}>{user.email}</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: Colors.backgroundLight, padding: 15, borderRadius: 15, marginBottom: 20 },
  heading: { fontSize: 16, fontWeight: 'bold', color: Colors.primary, marginBottom: 4, marginTop: 8 },
  note: { color: Colors.textSecondary, fontSize: 13, marginBottom: 10 },
  search: {
    backgroundColor: '#fff', color: Colors.text, borderRadius: 12, padding: 12,
    minHeight: 48, fontSize: 16, borderWidth: 1, borderColor: Colors.border, marginBottom: 12,
  },
  empty: { color: Colors.textSecondary, textAlign: 'center', paddingVertical: 12 },
  retry: {
    minHeight: 44, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.primary, borderRadius: 10, marginTop: 8,
  },
  retryText: { color: '#fff', fontWeight: 'bold' },
  userBox: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#fff', borderRadius: 12, borderWidth: 1,
    borderColor: Colors.border, padding: 14, marginBottom: 10, minHeight: 56,
  },
  userText: { flex: 1 },
  userName: { fontWeight: 'bold', color: Colors.text, fontSize: 15 },
  userEmail: { color: Colors.textSecondary, fontSize: 13, marginTop: 2 },
  chevron: { color: Colors.textSecondary, fontSize: 22, marginLeft: 8 },
  back: { minHeight: 44, justifyContent: 'center', marginBottom: 4 },
  backText: { color: Colors.primary, fontWeight: 'bold', fontSize: 15 },
  card: {
    backgroundColor: '#fff', borderRadius: 12, borderWidth: 1,
    borderColor: Colors.border, padding: 12, marginBottom: 10,
  },
  detailRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  detailLabel: { color: Colors.textSecondary, fontSize: 13, flex: 1 },
  detailValue: { color: Colors.text, fontSize: 13, fontWeight: '600', flex: 1, textAlign: 'right' },
  action: { fontWeight: 'bold', color: Colors.text },
  meta: { color: Colors.textSecondary, fontSize: 13, marginTop: 2 },
});
