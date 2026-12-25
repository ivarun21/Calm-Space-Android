import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { AutoRetry } from '@/components/AutoRetry';
import { formatUsageMinutes, formatUsageShort } from '@/lib/formatUsage';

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

// Role ka naam screen par: Admin shabd user ko kabhi nahi dikhta.
const roleLabel = (role: string | null | undefined): string => {
  switch ((role ?? '').toUpperCase()) {
    case 'ADMIN': return 'Support Team';
    case 'EXPERT': return 'Mental Health Expert';
    case 'PEER': return 'Peer Listener';
    case 'STUDENT': return 'Student';
    default: return role || 'Student';
  }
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
 * Support Team activity logs.
 * Upar search: user dhoondh kar tap karo, uska log aur last used
 * dikhta hai. Neeche Recently Logs me saare log box me dikhte
 * hain, ending tak, saare users ki lambi list nahi. App usage
 * daily wise Support Team Home ke sabse upar dikhta hai.
 * Privacy: message, journal, mood and post content is never queried
 * here; only the action name, the time, and the other user's
 * name/role are shown. Activity is never auto-deleted; the support
 * team can delete it manually, but only activity older than one month.
 */
const RECENT_PAGE = 50;

// Only the user list here. Activity rows are fetched per user
// when a user is opened: one global "latest 500" query made
// older/less-active users look like they had no activity.
const fetchLogUsers = async (): Promise<LogsData> => {
  const profiles = await withTimeout(fetchAdminProfileList());
  if (profiles.error) throw profiles.error;
  const users = (profiles.data ?? []).map(toUser)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { users };
};

const fetchRecentPage = async (from: number): Promise<ActivityRow[]> => {
  const { data: rows, error } = await withTimeout(supabase
    .from('audit_log')
    .select('id, actor_id, actor_name, actor_role, action, target_type, target_id, details, created_at')
    .order('created_at', { ascending: false })
    .range(from, from + RECENT_PAGE - 1));
  if (error) throw error;
  return (rows ?? []) as ActivityRow[];
};

export function ActivityLogs() {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const cachedUsers = useCallback(() => (accountId
    ? peekScreenCache<LogsData>(accountId, 'admin-logs-users') : null),
  [accountId]);
  const [data, setData] = useState<LogsData>(
    () => cachedUsers() ?? { users: [] });
  const [recentRows, setRecentRows] = useState<ActivityRow[]>(() => accountId ? peekScreenCache<ActivityRow[]>(accountId, 'admin-recent-logs') ?? [] : []);
  const [recentLoaded, setRecentLoaded] = useState(() => Boolean(accountId && peekScreenCache(accountId, 'admin-recent-logs')));
  const [recentFailed, setRecentFailed] = useState(false);
  const [recentHasMore, setRecentHasMore] = useState(false);
  const [recentLoadingMore, setRecentLoadingMore] = useState(false);
  const [selectedUsage, setSelectedUsage] = useState<
    { lastUsedAt: string | null; weekMinutes: number } | null>(null);
  // Calendar wise usage: chuna hua month aur uske har din ke minutes.
  const [usageMonth, setUsageMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [usageDays, setUsageDays] = useState<Map<string, number>>(new Map());
  const [usageCalendarReady, setUsageCalendarReady] = useState(false);
  const [selectedRows, setSelectedRows] = useState<ActivityRow[]>([]);
  const [rowsLoading, setRowsLoading] = useState(false);
  const [rowsFailed, setRowsFailed] = useState(false);
  const rowsSeq = useRef(0);
  const [loading, setLoading] = useState(() => !cachedUsers());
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

  // Recently Logs: saare log, ending tak. Ek baar me ek page,
  // neeche Load more dabane par agla page judta hai, koi limit nahi.
  const applyRecentPage = useCallback((page: ActivityRow[], from: number) => {
    setRecentRows((prev) => {
      if (from === 0) return page;
      const seen = new Set(prev.map((row) => row.id));
      return [...prev, ...page.filter((row) => !seen.has(row.id))];
    });
    setRecentHasMore(page.length === RECENT_PAGE);
    setRecentFailed(false);
    setRecentLoaded(true);
    if (from === 0 && accountId) saveScreenCache(accountId, 'admin-recent-logs', page);
  }, [accountId]);

  const loadRecentLogs = useCallback(async (from: number) => {
    try {
      applyRecentPage(await fetchRecentPage(from), from);
    } catch {
      if (from === 0) setRecentFailed(true);
    }
  }, [applyRecentPage]);

  // Account badle to uski aakhri user copy turant dikhao.
  const [prevAccountId, setPrevAccountId] = useState(accountId);
  if (prevAccountId !== accountId) {
    setPrevAccountId(accountId);
    const cached = cachedUsers();
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setFailed(false);
  }

  // Taaza user list + pehla recent page. State sirf jawab aane
  // ke baad badalta hai; shuru wala cache/loading upar render
  // me ya load() ke event hisse me hota hai.
  const fetchLogs = useCallback(async (isAlive: () => boolean) => {
    const cached = cachedUsers();
    // User list aur recent page ek saath: pehle ek khatm hone ke
    // baad dusra shuru hota tha, screen dugni der mein taiyaar
    // hoti thi. Ek fail ho to dusra phir bhi dikhega.
    const usersLoad = (async () => {
      try {
        const next = await fetchLogUsers();
        if (!isAlive()) return;
        setData(next);
        if (accountId) saveScreenCache(accountId, 'admin-logs-users', next);
      } catch {
        if (isAlive() && !cached) setFailed(true);
      } finally {
        if (isAlive()) setLoading(false);
      }
    })();
    const recentLoad = (async () => {
      try {
        const page = await fetchRecentPage(0);
        if (isAlive()) applyRecentPage(page, 0);
      } catch {
        if (isAlive()) setRecentFailed(true);
      }
    })();
    await Promise.all([usersLoad, recentLoad]);
  }, [accountId, cachedUsers, applyRecentPage]);

  const load = useCallback(async () => {
    const cached = cachedUsers();
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setFailed(false);
    await fetchLogs(() => true);
  }, [cachedUsers, fetchLogs]);

  useEffect(() => {
    let alive = true;
    void (async () => { await fetchLogs(() => alive); })();
    return () => { alive = false; };
  }, [fetchLogs]);

  const userById = useMemo(
    () => new Map(data.users.map((user) => [user.id, user])),
    [data.users],
  );
  const selected = selectedId ? userById.get(selectedId) ?? null : null;

  // Chune hue user ke rows laakar lagao; state sirf jawab aane
  // ke baad badalta hai.
  const fetchSelectedRows = useCallback(
    async (userId: string, requestSeq: number) => {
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

  const loadSelectedRows = useCallback(async (userId: string) => {
    const requestSeq = ++rowsSeq.current;
    setRowsLoading(true);
    setRowsFailed(false);
    await fetchSelectedRows(userId, requestSeq);
  }, [fetchSelectedRows]);

  // Dusra user chuna to purane rows/usage turant saaf, calendar
  // is month par wapas.
  const [prevSelectedId, setPrevSelectedId] = useState(selectedId);
  if (prevSelectedId !== selectedId) {
    setPrevSelectedId(selectedId);
    setSelectedRows([]);
    setSelectedUsage(null);
    setUsageDays(new Map());
    setUsageCalendarReady(false);
    const now = new Date();
    setUsageMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setRowsLoading(!!selectedId);
    setRowsFailed(false);
  }

  useEffect(() => {
    if (selectedId) {
      const requestSeq = ++rowsSeq.current;
      void (async () => { await fetchSelectedRows(selectedId, requestSeq); })();
      void (async () => {
        try {
          const { data: usage, error } = await withTimeout(
            supabase.rpc('admin_user_app_usage', { p_user_id: selectedId }));
          if (error) throw error;
          const row = Array.isArray(usage) ? usage[0] : usage;
          setSelectedUsage({
            lastUsedAt: row?.last_used_at ?? null,
            weekMinutes: Math.round(Number(row?.week_seconds ?? 0) / 60),
          });
        } catch {
          // Usage wala hissa server par abhi nahi laga: last used
          // taaza activity se dikha denge.
          setSelectedUsage({ lastUsedAt: null, weekMinutes: 0 });
        }
      })();
    } else rowsSeq.current += 1;
  }, [selectedId, fetchSelectedRows]);

  // Calendar wise usage load karo, month badle to phir se.
  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    void (async () => {
      try {
        const monthKey = `${usageMonth.getFullYear()}-${String(usageMonth.getMonth() + 1).padStart(2, '0')}-01`;
        const { data: rows, error } = await withTimeout(supabase.rpc(
          'admin_user_app_usage_daily',
          { p_user_id: selectedId, p_month: monthKey }));
        if (error) throw error;
        if (cancelled) return;
        setUsageDays(new Map((Array.isArray(rows) ? rows : []).map(
          (row: { day: string; total_seconds: number }) => [
            String(row.day).slice(0, 10),
            Math.round(Number(row.total_seconds ?? 0) / 60),
          ])));
        setUsageCalendarReady(true);
      } catch {
        if (!cancelled) setUsageCalendarReady(false);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedId, usageMonth]);

  const q = query.trim().toLowerCase();
  const shownUsers = q
    ? data.users.filter((user) =>
        user.name.toLowerCase().includes(q)
        || user.email.toLowerCase().includes(q)
        || (user.registration ?? '').toLowerCase().includes(q)
        || (user.username ?? '').toLowerCase().includes(q)
        || (user.phone ?? '').toLowerCase().includes(q))
    : data.users;

  // Safe description of one activity row: never any content.
  const describe = (row: ActivityRow): string | null => {
    if (row.action === 'screen.open') {
      return typeof row.details?.screen === 'string' ? row.details.screen : null;
    }
    if (row.action === 'breathing.select') {
      return typeof row.details?.exercise === 'string' ? row.details.exercise : null;
    }
    if (row.action === 'mood.save') {
      const emoji = typeof row.details?.emoji === 'string' ? row.details.emoji : '';
      const label = typeof row.details?.label === 'string' ? row.details.label : '';
      return [emoji, label].filter(Boolean).join(' ') || null;
    }
    if (row.action === 'message.send') {
      const partner = row.target_id ? userById.get(row.target_id) : undefined;
      const partnerName = partner?.name
        ?? (typeof row.details?.partner_name === 'string' ? row.details.partner_name : null);
      if (!partnerName) return 'With another user';
      return `To ${partnerName}${partner?.role ? ` (${roleLabel(partner.role)})` : ''}`;
    }
    // Role and block actions act on another user: name that user
    // from the loaded user list when we have them.
    const target = row.target_id ? userById.get(row.target_id) : undefined;
    const isRoleOrBlock = /(role|block|unblock|suspend|restrict)/i.test(row.action);
    const changedTo = typeof row.details?.to === 'string' && row.details.to
      ? `Changed to ${row.details.to}` : null;
    if (isRoleOrBlock && target) {
      const who = `For ${target.name}${target.role ? ` (${roleLabel(target.role)})` : ''}`;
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
      <Text style={[styles.heading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{heading}</Text>
      <Text style={styles.note}>{note}</Text>
      <TouchableOpacity activeOpacity={0.85}
        style={styles.deleteButton}
        disabled={deleting}
        onPress={() => void runDelete(null, null, scopeLabel('All activity older than one month'), userId)}
        accessibilityRole="button"
        accessibilityLabel="Delete all activity older than one month"
      >
        <Text style={[styles.deleteButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Delete all older than one month</Text>
      </TouchableOpacity>

      <Text style={[styles.deleteLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Delete by date range</Text>
      <View style={styles.deleteRow}>
        <TouchableOpacity activeOpacity={0.85}
          style={styles.dateField}
          onPress={() => setPickerTarget('from')}
          accessibilityRole="button"
          accessibilityLabel="Select From date"
        >
          <Text style={[deleteFrom ? styles.dateText : styles.datePlaceholder, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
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
          <Text style={[deleteTo ? styles.dateText : styles.datePlaceholder, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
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
        <Text style={[styles.deleteButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Delete date range</Text>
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
    // Last used: app kab use kiya tha. Usage wala record mile to
    // wahi, warna taaza activity ka time.
    const lastUsedAt = selectedUsage?.lastUsedAt
      ?? selectedRows[0]?.created_at ?? null;
    const details: [string, string | null][] = [
      ['Name', selected.name],
      ['Email', selected.email],
      ['Registration number', selected.registration],
      ['Phone', selected.phone],
      ['Role', roleLabel(selected.role)],
      ['Faculty', selected.faculty],
      ['Username', selected.username],
      ['Date of birth', selected.dob],
      ['Last used', lastUsedAt
        ? new Date(lastUsedAt).toLocaleString() : 'Not recorded yet'],
      ['App usage this week', selectedUsage
        ? formatUsageMinutes(selectedUsage.weekMinutes) : null],
    ];
    return (
      <View style={styles.container}>
        <TouchableOpacity activeOpacity={0.85}
          style={[styles.back, deleting && { opacity: 0.5 }]}
          onPress={() => setSelectedId(null)}
          disabled={deleting}
          accessibilityRole="button"
          accessibilityLabel="Back to activity logs"
          accessibilityState={{ disabled: deleting, busy: deleting }}
        >
          <Text style={[styles.backText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>‹ Activity Logs</Text>
        </TouchableOpacity>

        <Text style={[styles.heading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>User Details</Text>
        <View style={styles.card}>
          {details.map(([label, value]) => (
            <View key={label} style={styles.detailRow}>
              <Text style={[styles.detailLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
              <Text style={[styles.detailValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{value ?? 'Not added'}</Text>
            </View>
          ))}
        </View>

        <Text style={[styles.heading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>App Usage Calendar</Text>
        <View style={styles.card}>
          <View style={styles.calendarHeader}>
            <TouchableOpacity activeOpacity={0.85}
              style={styles.calendarNav}
              onPress={() => setUsageMonth(new Date(
                usageMonth.getFullYear(), usageMonth.getMonth() - 1, 1))}
              accessibilityRole="button"
              accessibilityLabel="Previous month"
            >
              <Ionicons name="chevron-back" size={20} color="#5B4BC4" />
            </TouchableOpacity>
            <Text style={[styles.calendarTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              {usageMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </Text>
            <TouchableOpacity activeOpacity={0.85}
              style={styles.calendarNav}
              disabled={usageMonth.getFullYear() === new Date().getFullYear()
                && usageMonth.getMonth() === new Date().getMonth()}
              onPress={() => setUsageMonth(new Date(
                usageMonth.getFullYear(), usageMonth.getMonth() + 1, 1))}
              accessibilityRole="button"
              accessibilityLabel="Next month"
            >
              <Ionicons name="chevron-forward" size={20} color="#5B4BC4" />
            </TouchableOpacity>
          </View>
          {!usageCalendarReady ? (
            <Text style={styles.note}>
              Usage counting is not switched on yet. Once it is
              switched on, daily usage will show on this calendar.
            </Text>
          ) : (
            <>
              <View style={styles.calendarRow}>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((name) => (
                  <Text key={name} style={[styles.calendarDayName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{name}</Text>
                ))}
              </View>
              {(() => {
                const year = usageMonth.getFullYear();
                const month = usageMonth.getMonth();
                const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
                const daysInMonth = new Date(year, month + 1, 0).getDate();
                const today = new Date();
                const cells: (number | null)[] = [
                  ...Array.from({ length: firstWeekday }, () => null),
                  ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
                ];
                const weeks: (number | null)[][] = [];
                for (let i = 0; i < cells.length; i += 7) {
                  weeks.push(cells.slice(i, i + 7));
                }
                return weeks.map((week, weekIndex) => (
                  <View key={weekIndex} style={styles.calendarRow}>
                    {week.map((date, dayIndex) => {
                      if (date === null) {
                        return <View key={dayIndex} style={styles.calendarCell} />;
                      }
                      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
                      const minutes = usageDays.get(key) ?? 0;
                      const isToday = year === today.getFullYear()
                        && month === today.getMonth() && date === today.getDate();
                      return (
                        <View key={dayIndex}
                          style={[styles.calendarCell, isToday && styles.calendarToday]}
                          accessibilityLabel={`${date} ${usageMonth.toLocaleDateString(undefined, { month: 'long' })}: ${formatUsageMinutes(minutes)}`}>
                          <Text style={[styles.calendarDate, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{date}</Text>
                          <Text style={minutes > 0 ? styles.calendarMinutes : styles.calendarNoUse}>
                            {minutes > 0 ? formatUsageShort(minutes) : '·'}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ));
              })()}
              <Text style={[styles.meta, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                Total this month: {formatUsageMinutes([...usageDays.values()].reduce((sum, m) => sum + m, 0))}
              </Text>
            </>
          )}
        </View>

        <Text style={[styles.heading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Activity</Text>
        <Text style={styles.note}>
          Only the action and time are shown. Message, journal and
          mood content is never shown here.
        </Text>
        {rowsLoading ? (
          null
        ) : rowsFailed ? (
          <View>
            <Text style={styles.empty}>Activity could not be loaded.</Text>
            <AutoRetry onRetry={() => { void loadSelectedRows(selected.id); }} />
          </View>
        ) : selectedRows.length === 0 ? (
          <Text style={styles.empty}>No activity recorded for this user yet.</Text>
        ) : selectedRows.map((row) => {
          const line = describe(row);
          return (
            <View key={row.id} style={styles.card}>
              <Text style={[styles.action, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{safeActivityLabel(row.action)}</Text>
              {line ? <Text style={[styles.meta, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{line}</Text> : null}
              <Text style={[styles.meta, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{new Date(row.created_at).toLocaleString()}</Text>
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
      <Text style={[styles.heading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Activity Logs</Text>
      <Text style={styles.note}>
        Search a user to see their log and when they last used the app.
      </Text>
      <TextInput
        value={query}
        onChangeText={(text) => setQuery(stripSearchControlChars(text))}
        placeholder="Search name, registration number, email or phone number..."
        placeholderTextColor={'#4B4560'}
        style={styles.search}
        maxLength={INPUT_LIMITS.search}
        returnKeyType="search"
        accessibilityLabel="Search users in activity logs"
      />
      {loading ? (
        null
      ) : failed ? (
        <View>
          <Text style={styles.empty}>Logs could not be loaded.</Text>
          <AutoRetry onRetry={() => { void load(); }} />
        </View>
      ) : q ? (
        shownUsers.length === 0 ? (
          <Text style={styles.empty}>No user matches your search.</Text>
        ) : shownUsers.map((user) => (
          <TouchableOpacity activeOpacity={0.85}
            key={user.id}
            style={styles.resultRow}
            onPress={() => setSelectedId(user.id)}
            accessibilityRole="button"
            accessibilityLabel={`View activity of ${user.name}`}
          >
            <View style={styles.avatar}>
              <Text style={[styles.avatarText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                {user.name.trim().charAt(0).toUpperCase() || 'U'}
              </Text>
            </View>
            <View style={styles.resultInfo}>
              <Text style={[styles.resultName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{user.name}</Text>
              <Text style={[styles.resultMeta, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                {roleLabel(user.role)}{user.registration ? ` · ${user.registration}` : ''}
              </Text>
              <Text style={[styles.resultMeta, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{user.email}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#5B4BC4" />
          </TouchableOpacity>
        ))
      ) : null}

      <Text style={[styles.heading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Recently Logs</Text>
      {recentFailed ? (
        <View>
          <Text style={styles.empty}>Recent logs could not be loaded.</Text>
          <AutoRetry onRetry={() => { void load(); }} />
        </View>
      ) : recentRows.length === 0 && !recentLoaded ? (
        null
      ) : recentRows.length === 0 ? (
        <Text style={styles.empty}>No activity recorded yet.</Text>
      ) : recentRows.map((row) => {
        const actor = row.actor_id ? userById.get(row.actor_id) : undefined;
        const actorName = actor?.name ?? row.actor_name ?? 'A user';
        const line = describe(row);
        return (
          <TouchableOpacity activeOpacity={0.85}
            key={row.id}
            style={styles.card}
            disabled={!actor}
            onPress={() => { if (actor) setSelectedId(actor.id); }}
            accessibilityRole="button"
            accessibilityLabel={`View activity of ${actorName}`}
          >
            <Text style={styles.action}>{actorName} · {safeActivityLabel(row.action)}</Text>
            {line ? <Text style={[styles.meta, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{line}</Text> : null}
            <Text style={[styles.meta, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{new Date(row.created_at).toLocaleString()}</Text>
          </TouchableOpacity>
        );
      })}
      {recentHasMore && (
        <TouchableOpacity activeOpacity={0.85}
          style={styles.loadMoreButton}
          disabled={recentLoadingMore}
          onPress={() => {
            void (async () => {
              setRecentLoadingMore(true);
              await loadRecentLogs(recentRows.length);
              setRecentLoadingMore(false);
            })();
          }}
          accessibilityRole="button"
          accessibilityLabel="Load more logs"
        >
          {recentLoadingMore
            ? <ActivityIndicator color="#5B4BC4" accessibilityLabel="Loading more logs" />
            : <Text style={[styles.loadMoreText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Load more logs</Text>}
        </TouchableOpacity>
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
  resultRow: {
    flexDirection: 'row', alignItems: 'center', minHeight: 64,
    backgroundColor: '#EFE9FB', borderRadius: 18, borderWidth: 1,
    borderColor: '#D9CFF5', padding: 12, marginBottom: 10,
  },
  resultInfo: { flex: 1, minWidth: 0, marginHorizontal: 10 },
  resultName: { fontWeight: 'bold', color: '#171233', fontSize: 15 },
  resultMeta: { color: '#4B4560', fontSize: 12, marginTop: 2 },
  loadMoreButton: {
    minHeight: 48, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#EFE9FB', borderRadius: 999, marginTop: 4, marginBottom: 10,
    borderWidth: 1, borderColor: '#D9CFF5',
  },
  loadMoreText: { color: '#5B4BC4', fontWeight: 'bold', fontSize: 14 },
  deleteSection: {
    marginTop: 14, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#D9CFF5',
  },
  avatar: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center',
    justifyContent: 'center', backgroundColor: '#E7E4FB',
  },
  avatarText: { color: '#5B4BC4', fontWeight: 'bold', fontSize: 17 },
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
  calendarHeader: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', marginBottom: 10,
  },
  calendarNav: {
    width: 44, height: 44, alignItems: 'center', justifyContent: 'center',
  },
  calendarTitle: { fontSize: 15, fontWeight: '800', color: '#171233' },
  calendarRow: { flexDirection: 'row' },
  calendarDayName: {
    flex: 1, textAlign: 'center', color: '#4B4560',
    fontSize: 12, fontWeight: '700', paddingVertical: 4,
  },
  calendarCell: {
    flex: 1, alignItems: 'center', paddingVertical: 6,
    borderRadius: 12, minHeight: 52,
  },
  calendarToday: { backgroundColor: '#E7E4FB', borderWidth: 1, borderColor: '#5B4BC4' },
  calendarDate: { color: '#171233', fontSize: 13, fontWeight: '700' },
  calendarMinutes: { color: '#5B4BC4', fontSize: 11, fontWeight: '800', marginTop: 2 },
  calendarNoUse: { color: '#B9B3D6', fontSize: 11, marginTop: 2 },
  action: { fontWeight: 'bold', color: '#171233' },
  meta: { color: '#4B4560', fontSize: 13, marginTop: 2 },
});
