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
import { Alert } from '@/lib/appAlert';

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
 * List: one square per user, name and email only.
 * Tap a square: user details on top, then that user's activity
 * (which action was used, and for messages, who it was with).
 * Privacy: message, journal, mood and post content is never queried
 * here; only the action name, the time, and the other user's
 * name/role are shown. Activity is never auto-deleted; an admin can
 * delete it manually, but only activity older than one month.
 */
export function ActivityLogs() {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const [data, setData] = useState<LogsData>({ users: [], rows: [] });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteFrom, setDeleteFrom] = useState('');
  const [deleteTo, setDeleteTo] = useState('');
  const [customDays, setCustomDays] = useState('');
  const [deleting, setDeleting] = useState(false);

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

  // Safe description of one activity row: never any content.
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


  // Delete rule: activity newer than one month can never be deleted.
  // This guard is in the UI and in the database function as well.
  // userId null deletes for all users; a userId deletes only that
  // user's activity.
  const oneMonthAgo = () => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    return d;
  };

  const parseDay = (text: string): Date | null => {
    const match = text.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) return null;
    const date = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const runDelete = async (from: Date | null, to: Date | null, label: string, userId: string | null) => {
    const cutoff = oneMonthAgo();
    if (to && to > cutoff) to = cutoff;
    if (from && from > cutoff) {
      Alert.alert('Cannot delete',
        'Activity newer than one month cannot be deleted. Only activity older than one month can be deleted.');
      return;
    }
    Alert.alert('Delete activity?',
      `${label} — only activity older than one month will be deleted. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive',
          onPress: () => {
            void (async () => {
              setDeleting(true);
              try {
                const { data: deleted, error } = await supabase.rpc(
                  'admin_delete_old_activity_logs',
                  {
                    p_from: from ? from.toISOString() : null,
                    p_to: to ? to.toISOString() : null,
                    p_user_id: userId,
                  },
                );
                if (error) throw error;
                Alert.alert('Done', `${Number(deleted ?? 0)} old activity entries were deleted.`);
                await load();
              } catch {
                Alert.alert('Delete failed',
                  'The delete system is not switched on in the database yet, or there is a connection problem. Nothing was deleted.');
              } finally {
                setDeleting(false);
              }
            })();
          },
        },
      ]);
  };

  // Shared delete section. Outside (user list) it deletes activity for
  // ALL users; inside a user's page it deletes only that user's
  // activity. Same options and same one-month rule in both places.
  const renderDeleteSection = (userId: string | null, userName: string | null) => {
    const heading = userId
      ? "Delete This User's Old Activity"
      : 'Delete Old Activity (All Users)';
    const note = userId
      ? `This deletes only ${userName ?? 'this user'}'s activity. Activity newer than one month cannot be deleted; only activity older than one month will be deleted.`
      : 'This deletes activity for all users. Activity newer than one month cannot be deleted; only activity older than one month will be deleted.';
    const scopeLabel = (label: string) => (userId
      ? `${label} for ${userName ?? 'this user'} only`
      : `${label} for all users`);
    return (
      <>
      <Text style={styles.heading}>{heading}</Text>
      <Text style={styles.note}>{note}</Text>
      <TouchableOpacity
        style={styles.deleteButton}
        disabled={deleting}
        onPress={() => {
          const from = new Date();
          from.setDate(from.getDate() - 7);
          void runDelete(from, new Date(), scopeLabel('Last 7 days'), userId);
        }}
        accessibilityRole="button"
        accessibilityLabel="Delete last 7 days activity"
      >
        <Text style={styles.deleteButtonText}>Delete last 7 days</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.deleteButton}
        disabled={deleting}
        onPress={() => void runDelete(null, null, scopeLabel('All activity older than one month'), userId)}
        accessibilityRole="button"
        accessibilityLabel="Delete all activity older than one month"
      >
        <Text style={styles.deleteButtonText}>Delete all older than one month</Text>
      </TouchableOpacity>

      <Text style={styles.deleteLabel}>Delete by date range (DD/MM/YYYY)</Text>
      <View style={styles.deleteRow}>
        <TextInput
          value={deleteFrom}
          onChangeText={(text) => setDeleteFrom(stripSearchControlChars(text))}
          placeholder="From"
          placeholderTextColor={Colors.textSecondary}
          style={styles.deleteInput}
          maxLength={10}
          accessibilityLabel="Delete from date"
        />
        <TextInput
          value={deleteTo}
          onChangeText={(text) => setDeleteTo(stripSearchControlChars(text))}
          placeholder="To"
          placeholderTextColor={Colors.textSecondary}
          style={styles.deleteInput}
          maxLength={10}
          accessibilityLabel="Delete to date"
        />
      </View>
      <TouchableOpacity
        style={styles.deleteButton}
        disabled={deleting}
        onPress={() => {
          const from = parseDay(deleteFrom);
          const to = parseDay(deleteTo);
          if (!from || !to || from > to) {
            Alert.alert('Check the dates', 'Enter the From and To dates as DD/MM/YYYY, with From earlier than To.');
            return;
          }
          const end = new Date(to);
          end.setHours(23, 59, 59, 999);
          void runDelete(from, end, scopeLabel('Selected date range'), userId);
        }}
        accessibilityRole="button"
        accessibilityLabel="Delete activity in date range"
      >
        <Text style={styles.deleteButtonText}>Delete date range</Text>
      </TouchableOpacity>

      <Text style={styles.deleteLabel}>Custom: delete activity older than how many days?</Text>
      <TextInput
        value={customDays}
        onChangeText={(text) => setCustomDays(text.replace(/[^0-9]/g, ''))}
        placeholder="For example, 60"
        placeholderTextColor={Colors.textSecondary}
        style={styles.deleteInputFull}
        maxLength={4}
        keyboardType="number-pad"
        accessibilityLabel="Custom delete older than days"
      />
      <TouchableOpacity
        style={styles.deleteButton}
        disabled={deleting}
        onPress={() => {
          const days = Number(customDays);
          if (!days || days < 31) {
            Alert.alert('Cannot delete',
              'Activity newer than one month cannot be deleted. Enter 31 days or more.');
            return;
          }
          const to = new Date();
          to.setDate(to.getDate() - days);
          void runDelete(null, to, scopeLabel(`Activity older than ${days} days`), userId);
        }}
        accessibilityRole="button"
        accessibilityLabel="Custom delete old activity"
      >
        <Text style={styles.deleteButtonText}>Custom delete</Text>
      </TouchableOpacity>
      </>
    );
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
          Only the action and time are shown. Message, journal and mood
          content is never shown here.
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

        {renderDeleteSection(selected.id, selected.name)}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Activity Logs</Text>
      <Text style={styles.note}>
        Each square is one user. Tap a square to see that user's details
        and activity. Activity is never deleted automatically; an admin
        can delete activity older than one month below.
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
      ) : (
        <View style={styles.grid}>
          {shownUsers.map((user) => (
            <TouchableOpacity
              key={user.id}
              style={styles.square}
              onPress={() => setSelectedId(user.id)}
              accessibilityRole="button"
              accessibilityLabel={`View activity of ${user.name}`}
            >
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {user.name.trim().charAt(0).toUpperCase() || 'U'}
                </Text>
              </View>
              <Text style={styles.squareName} numberOfLines={2}>{user.name}</Text>
              <Text style={styles.squareEmail} numberOfLines={2}>{user.email}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {renderDeleteSection(null, null)}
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
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  square: {
    width: '31.5%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#fff', borderRadius: 14, borderWidth: 1,
    borderColor: Colors.border, padding: 8, marginBottom: 10,
  },
  avatar: {
    width: 40, height: 40, borderRadius: 20, alignItems: 'center',
    justifyContent: 'center', backgroundColor: Colors.primary, marginBottom: 6,
  },
  avatarText: { color: '#fff', fontWeight: 'bold', fontSize: 17 },
  squareName: { fontWeight: 'bold', color: Colors.text, fontSize: 12, textAlign: 'center' },
  squareEmail: { color: Colors.textSecondary, fontSize: 10, textAlign: 'center', marginTop: 2 },
  deleteButton: {
    minHeight: 48, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#fff', borderRadius: 12, borderWidth: 1,
    borderColor: '#E5A3A3', marginBottom: 10, paddingHorizontal: 10,
  },
  deleteButtonText: { color: '#B3261E', fontWeight: 'bold', fontSize: 14, textAlign: 'center' },
  deleteLabel: { color: Colors.text, fontWeight: '600', fontSize: 13, marginTop: 6, marginBottom: 6 },
  deleteRow: { flexDirection: 'row', justifyContent: 'space-between' },
  deleteInput: {
    width: '48%', backgroundColor: '#fff', color: Colors.text, borderRadius: 12,
    padding: 12, minHeight: 48, fontSize: 15, borderWidth: 1,
    borderColor: Colors.border, marginBottom: 10,
  },
  deleteInputFull: {
    backgroundColor: '#fff', color: Colors.text, borderRadius: 12,
    padding: 12, minHeight: 48, fontSize: 15, borderWidth: 1,
    borderColor: Colors.border, marginBottom: 10,
  },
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
