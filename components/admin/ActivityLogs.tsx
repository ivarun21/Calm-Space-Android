import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { activityLabel } from '@/lib/integrity';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { useAuth } from '@/providers/AuthProvider';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { fetchAdminProfileList } from '@/lib/publicProfiles';
import { Alert } from '@/lib/appAlert';
import { Ionicons } from '@expo/vector-icons';
import { DatePickerModal } from '@/components/DatePickerModal';

const stripSearchControlChars = (text: string) => text.replace(/[\u0000-\u001F\u007F]/g, '');

// Plain timeout so a slow connection cannot leave a spinner or a
// delete running forever. It does not cancel the request itself.
const withTimeout = <T,>(request: PromiseLike<T>, ms = 15000): Promise<T> =>
  Promise.race([
    Promise.resolve(request),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), ms)),
  ]);

// Unknown action codes must never reach the screen as raw codes.
const safeActivityLabel = (action: string): string => {
  const label = activityLabel(action);
  if (!label || label === action || /[._]/.test(label)) {
    return 'Other activity';
  }
  return label;
};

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
  // Older cached copies also carried a global rows list; it is no
  // longer read (each user's activity is fetched separately).
  rows?: ActivityRow[];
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
  const [data, setData] = useState<LogsData>({ users: [] });
  const [selectedRows, setSelectedRows] = useState<ActivityRow[]>([]);
  const [rowsLoading, setRowsLoading] = useState(false);
  const [rowsFailed, setRowsFailed] = useState(false);
  const rowsSeq = useRef(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteFrom, setDeleteFrom] = useState<Date | null>(null);
  const [deleteTo, setDeleteTo] = useState<Date | null>(null);
  const [pickerTarget, setPickerTarget] = useState<'from' | 'to' | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Latest selected user, readable from async callbacks whose
  // closure still holds the selection from when they started.
  const selectedIdRef = useRef<string | null>(null);
  useEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);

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
      // Only the user list here. Activity rows are fetched per user
      // when a user is opened: one global "latest 500" query made
      // older/less-active users look like they had no activity.
      const profiles = await withTimeout(fetchAdminProfileList());
      if (profiles.error) throw profiles.error;
      const users = (profiles.data ?? []).map(toUser)
        .sort((a, b) => a.name.localeCompare(b.name));
      const next: LogsData = { users };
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

  const loadSelectedRows = useCallback(async (userId: string) => {
    const requestSeq = ++rowsSeq.current;
    setRowsLoading(true);
    setRowsFailed(false);
    try {
      const { data: rows, error } = await withTimeout(supabase
        .from('audit_log')
        .select('id, actor_id, actor_name, actor_role, action, target_type, target_id, details, created_at')
        .eq('actor_id', userId)
        .order('created_at', { ascending: false })
        .limit(500));
      if (rowsSeq.current !== requestSeq) return;
      if (error) throw error;
      setSelectedRows((rows ?? []) as ActivityRow[]);
    } catch {
      if (rowsSeq.current !== requestSeq) return;
      setSelectedRows([]);
      setRowsFailed(true);
    } finally {
      if (rowsSeq.current === requestSeq) setRowsLoading(false);
    }
  }, []);

  useEffect(() => {
    setSelectedRows([]);
    if (selectedId) void loadSelectedRows(selectedId);
    else rowsSeq.current += 1;
  }, [selectedId, loadSelectedRows]);

  const q = query.trim().toLowerCase();
  const shownUsers = q
    ? data.users.filter((user) =>
        user.name.toLowerCase().includes(q)
        || user.email.toLowerCase().includes(q)
        || (user.registration ?? '').toLowerCase().includes(q)
        || (user.username ?? '').toLowerCase().includes(q))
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
    // Role and block actions act on another user: name that user
    // from the loaded user list when we have them.
    const target = row.target_id ? userById.get(row.target_id) : undefined;
    const isRoleOrBlock = /(role|block|unblock|suspend|restrict)/i.test(row.action);
    const changedTo = typeof row.details?.to === 'string' && row.details.to
      ? `Changed to ${row.details.to}` : null;
    if (isRoleOrBlock && target) {
      const who = `For ${target.name}${target.role ? ` (${target.role})` : ''}`;
      return changedTo ? `${who} · ${changedTo}` : who;
    }
    if (changedTo) return changedTo;
    if (isRoleOrBlock) return 'For another user';
    return null;
  };


  // Delete rule: activity newer than one month can never be deleted.
  // This guard is in the UI and on the server as well.
  // userId null deletes for all users; a userId deletes only that
  // user's activity.
  const oneMonthAgo = () => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    return d;
  };

  const formatDay = (date: Date | null): string => (date
    ? `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`
    : '');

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
            // Capture who was open when the delete started. If the
            // admin has since opened a different user, finishing
            // this delete must not reload over that user's list.
            const selectedAtStart = selectedIdRef.current;
            void (async () => {
              setDeleting(true);
              try {
                const { data: deleted, error } = await withTimeout(supabase.rpc(
                  'admin_delete_old_activity_logs',
                  {
                    p_from: from ? from.toISOString() : null,
                    p_to: to ? to.toISOString() : null,
                    p_user_id: userId,
                  },
                ), 30000);
                if (error) throw error;
                Alert.alert('Done', `${Number(deleted ?? 0)} old activity entries were deleted.`);
                await load();
                if (selectedAtStart
                  && selectedIdRef.current === selectedAtStart) {
                  await loadSelectedRows(selectedAtStart);
                }
              } catch {
                Alert.alert('Delete failed',
                  'This could not be deleted right now. Please check your connection and try again.');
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
      <View style={styles.deleteSection}>
      <Text style={styles.heading}>{heading}</Text>
      <Text style={styles.note}>{note}</Text>
      <TouchableOpacity activeOpacity={0.85}
        style={styles.deleteButton}
        disabled={deleting}
        onPress={() => void runDelete(null, null, scopeLabel('All activity older than one month'), userId)}
        accessibilityRole="button"
        accessibilityLabel="Delete all activity older than one month"
      >
        <Text style={styles.deleteButtonText}>Delete all older than one month</Text>
      </TouchableOpacity>

      <Text style={styles.deleteLabel}>Delete by date range</Text>
      <View style={styles.deleteRow}>
        <TouchableOpacity activeOpacity={0.85}
          style={styles.dateField}
          onPress={() => setPickerTarget('from')}
          accessibilityRole="button"
          accessibilityLabel="Select From date"
        >
          <Text style={deleteFrom ? styles.dateText : styles.datePlaceholder}>
            {deleteFrom ? formatDay(deleteFrom) : 'From'}
          </Text>
          <Ionicons name="calendar-outline" size={18} color={'#5B4BC4'} />
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.85}
          style={styles.dateField}
          onPress={() => setPickerTarget('to')}
          accessibilityRole="button"
          accessibilityLabel="Select To date"
        >
          <Text style={deleteTo ? styles.dateText : styles.datePlaceholder}>
            {deleteTo ? formatDay(deleteTo) : 'To'}
          </Text>
          <Ionicons name="calendar-outline" size={18} color={'#5B4BC4'} />
        </TouchableOpacity>
      </View>
      <TouchableOpacity activeOpacity={0.85}
        style={styles.deleteButton}
        disabled={deleting}
        onPress={() => {
          if (!deleteFrom || !deleteTo || deleteFrom > deleteTo) {
            Alert.alert('Check the dates', 'Select the From and To dates from the calendar, with From earlier than To.');
            return;
          }
          const end = new Date(deleteTo);
          end.setHours(23, 59, 59, 999);
          void runDelete(deleteFrom, end, scopeLabel('Selected date range'), userId);
        }}
        accessibilityRole="button"
        accessibilityLabel="Delete activity in date range"
      >
        <Text style={styles.deleteButtonText}>Delete date range</Text>
      </TouchableOpacity>

      </View>
    );
  };

  const datePicker = (
    <DatePickerModal
      visible={pickerTarget !== null}
      title={pickerTarget === 'to' ? 'Select To date' : 'Select From date'}
      value={pickerTarget === 'to' ? deleteTo : deleteFrom}
      onPick={(date) => {
        if (pickerTarget === 'to') setDeleteTo(date);
        else setDeleteFrom(date);
        setPickerTarget(null);
      }}
      onClose={() => setPickerTarget(null)}
    />
  );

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
        <TouchableOpacity activeOpacity={0.85}
          style={[styles.back, deleting && { opacity: 0.5 }]}
          onPress={() => setSelectedId(null)}
          disabled={deleting}
          accessibilityRole="button"
          accessibilityLabel="Back to all users"
          accessibilityState={{ disabled: deleting, busy: deleting }}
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

        <Text style={styles.heading}>Activity (latest 500)</Text>
        <Text style={styles.note}>
          Showing the latest 500 activity entries for this user. Only
          the action and time are shown. Message, journal and mood
          content is never shown here.
        </Text>
        {rowsLoading ? (
          <ActivityIndicator color={'#5B4BC4'} accessibilityLabel="Loading user activity" />
        ) : rowsFailed ? (
          <View>
            <Text style={styles.empty}>Activity could not be loaded.</Text>
            <TouchableOpacity activeOpacity={0.85}
              style={styles.retry}
              onPress={() => { void loadSelectedRows(selected.id); }}
              accessibilityRole="button"
              accessibilityLabel="Retry loading user activity"
            >
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : selectedRows.length === 0 ? (
          <Text style={styles.empty}>No activity recorded for this user yet.</Text>
        ) : selectedRows.map((row) => {
          const line = describe(row);
          return (
            <View key={row.id} style={styles.card}>
              <Text style={styles.action}>{safeActivityLabel(row.action)}</Text>
              {line ? <Text style={styles.meta}>{line}</Text> : null}
              <Text style={styles.meta}>{new Date(row.created_at).toLocaleString()}</Text>
            </View>
          );
        })}

        {renderDeleteSection(selected.id, selected.name)}
        {datePicker}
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
        placeholder="Search name, email, registration number or username..."
        placeholderTextColor={'#4B4560'}
        style={styles.search}
        maxLength={INPUT_LIMITS.search}
        returnKeyType="search"
        accessibilityLabel="Search users in activity logs"
      />
      {loading ? (
        <ActivityIndicator color={'#5B4BC4'} accessibilityLabel="Loading activity logs" />
      ) : failed ? (
        <View>
          <Text style={styles.empty}>Logs could not be loaded.</Text>
          <TouchableOpacity activeOpacity={0.85}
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
            <TouchableOpacity activeOpacity={0.85}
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
      {datePicker}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: '#F7F0FE', padding: 16, borderRadius: 26, marginBottom: 20, shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
  heading: { fontSize: 16, fontWeight: '800', color: '#171233', marginBottom: 4, marginTop: 8 },
  note: { color: '#4B4560', fontSize: 13, marginBottom: 10 },
  search: {
    backgroundColor: '#F7F0FE', color: '#171233', borderRadius: 18, padding: 12,
    minHeight: 48, fontSize: 16, borderWidth: 1, borderColor: '#D9CFF5', marginBottom: 12,
  },
  empty: { color: '#4B4560', textAlign: 'center', paddingVertical: 12 },
  retry: {
    minHeight: 44, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#2E6BD8', borderRadius: 999, marginTop: 8,
  },
  retryText: { color: '#fff', fontWeight: 'bold' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 4 },
  // aspectRatio bandha tha, naam+email do-do line hone par text
  // square se bahar nikal kar neeche wale hisse par chadh jata tha.
  // Ab unchai content ke hisaab se badhti hai, overlap nahi hota.
  square: {
    width: '31.5%', minHeight: 136, alignItems: 'center', justifyContent: 'flex-start',
    backgroundColor: '#F7F0FE', borderRadius: 20, borderWidth: 1,
    borderColor: '#D9CFF5', padding: 8, paddingTop: 14, marginBottom: 10,
  },
  deleteSection: {
    marginTop: 14, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#D9CFF5',
  },
  avatar: {
    width: 40, height: 40, borderRadius: 24, alignItems: 'center',
    justifyContent: 'center', backgroundColor: '#E7E4FB', marginBottom: 6,
  },
  avatarText: { color: '#5B4BC4', fontWeight: 'bold', fontSize: 17 },
  squareName: { fontWeight: 'bold', color: '#171233', fontSize: 12, textAlign: 'center' },
  squareEmail: { color: '#4B4560', fontSize: 11, textAlign: 'center', marginTop: 2 },
  deleteButton: {
    minHeight: 48, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#FBDCE6', borderRadius: 999, marginBottom: 10, paddingHorizontal: 10,
  },
  deleteButtonText: { color: '#9D174D', fontWeight: 'bold', fontSize: 14, textAlign: 'center' },
  deleteLabel: { color: '#171233', fontWeight: '600', fontSize: 13, marginTop: 6, marginBottom: 6 },
  deleteRow: { flexDirection: 'row', justifyContent: 'space-between' },
  dateField: {
    width: '48%', backgroundColor: '#F7F0FE', borderRadius: 18,
    paddingHorizontal: 12, minHeight: 48, borderWidth: 1,
    borderColor: '#D9CFF5', marginBottom: 10,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  dateText: { color: '#171233', fontSize: 15 },
  datePlaceholder: { color: '#4B4560', fontSize: 15 },
  back: { minHeight: 44, justifyContent: 'center', marginBottom: 4 },
  backText: { color: '#5B4BC4', fontWeight: 'bold', fontSize: 15 },
  card: {
    backgroundColor: '#F7F0FE', borderRadius: 18, borderWidth: 1,
    borderColor: '#D9CFF5', padding: 12, marginBottom: 10,
  },
  detailRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#D9CFF5',
  },
  detailLabel: { color: '#4B4560', fontSize: 13, flex: 1 },
  detailValue: { color: '#171233', fontSize: 13, fontWeight: '600', flex: 1, textAlign: 'right' },
  action: { fontWeight: 'bold', color: '#171233' },
  meta: { color: '#4B4560', fontSize: 13, marginTop: 2 },
});
