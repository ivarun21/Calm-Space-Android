import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { canChangeUserRole, recordAudit } from '@/lib/integrity';
import { fetchAdminProfileList } from '@/lib/publicProfiles';
import { AdminUser, UserStatistics } from '@/types/Admin';
import Toast from 'react-native-toast-message';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { useAuth } from '@/providers/AuthProvider';
import {
  verifyActiveAdminAccount, isAllowedAdminRoleChange,
  normalizeAdminRequestStatus,
} from '@/lib/adminAccountSafety';
import { changeUserRole, fetchAuthenticatorUserIds } from '@/lib/adminUpdates';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { AUTH_TIMEOUTS, withNetworkTimeout } from '@/lib/networkTimeout';

type UsersLoad =
  | { kind: 'no-viewer' }
  | { kind: 'stale' }
  | { kind: 'denied' | 'ok' | 'error'; viewer: string; sequence: number; epoch: number;
      users?: AdminUser[]; message?: string; hadCache?: boolean };

export const useAdminUsers = (activeTab: string, enabled = true) => {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const activeAccount = useRef<string | null>(accountId);
  useLayoutEffect(() => { activeAccount.current = accountId; }, [accountId]);
  const changingTypeNow = useRef(false);
  // Role change ke dauraan shuru hua purana fetch nayi list ko
  // wapas purana nahi karega (Peer ginti badhkar ek second mein
  // Student wapas dikhne ki wajah yahi thi).
  const roleChangeEpoch = useRef(0);
  // Har fetch ka number: purana (der se aaya) jawab nayi list ya
  // cache ko kabhi nahi badlega, sirf sabse naya fetch hi likhega.
  const fetchSequence = useRef(0);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [loadingUsers, setLoadingUsers] = useState(false);
  // List na aaye to wajah screen ko milegi, khaali list chup-chaap
  // nahi dikhegi. retry wahi fetchUsers hai.
  const [usersError, setUsersError] = useState<string | null>(null);
  const [changingType, setChangingType] = useState(false);
  // Kin users ne authenticator setup kiya hai; null = abhi pata nahi
  // (RPC/migration baaki) — tab Remove button kisi par nahi dikhta.
  const [authenticatorIds, setAuthenticatorIds] = useState<ReadonlySet<string> | null>(null);
  // Sign-out par purane account ki list turant saaf; fetch effect
  // neeche sirf naye account ke liye kaam karta hai.
  const [prevAccountId, setPrevAccountId] = useState<string | null | undefined>(undefined);
  if (accountId !== prevAccountId) {
    setPrevAccountId(accountId);
    if (!accountId) {
      setUsers([]);
      setLoadedFor(null);
      setAuthenticatorIds(null);
      setLoadingUsers(false);
      setUsersError(null);
    } else {
      const cached = peekScreenCache<AdminUser[]>(accountId, 'admin-users');
      if (cached) {
        setUsers(cached);
        setLoadedFor(accountId);
      }
      setLoadingUsers(!cached);
      setUsersError(null);
    }
  }

  // Never show the previous account's cached profile list during an account switch.
  const visibleUsers = loadedFor === accountId ? users : [];
  const stats: UserStatistics = {
    studentCount: visibleUsers.filter(u => u.type === 'STUDENT').length,
    expertCount: visibleUsers.filter(u => u.type === 'EXPERT').length,
    peerCount: visibleUsers.filter(u => u.type === 'PEER').length,
    adminCount: visibleUsers.filter(u => u.type === 'ADMIN').length,
    totalCount: visibleUsers.length,
  };

  const loadUsers = useCallback(async (): Promise<UsersLoad> => {
    const viewer = accountId;
    const sequence = ++fetchSequence.current;
    const epoch = roleChangeEpoch.current;
    // Sirf sabse naya fetch, wahi account, tabhi kuch likho.
    const isCurrent = () =>
      fetchSequence.current === sequence && activeAccount.current === viewer &&
      roleChangeEpoch.current === epoch;
    if (!viewer) return { kind: 'no-viewer' };
    const cached = peekScreenCache<AdminUser[]>(viewer, 'admin-users');
    try {
      if (!await verifyActiveAdminAccount(viewer)) {
        return isCurrent()
          ? { kind: 'denied', viewer, sequence, epoch }
          : { kind: 'stale' };
      }
      if (!isCurrent()) return { kind: 'stale' };

      // Timeout pakka: list ki request latke to screen hamesha
      // loading par atki rehti thi, dobara try bhi nahi hota tha.
      const { data, error } = await withNetworkTimeout(
        fetchAdminProfileList(),
        AUTH_TIMEOUTS.lookupMs,
        'User list',
      );
      if (error) throw new Error('Admin user list unavailable');
      if (!isCurrent()) return { kind: 'stale' };

      const allUsers: AdminUser[] = (data || []).map(p => ({
        id: p.id,
        name: p.name || 'User',
        username: p.username || (p.registration_number ? String(p.registration_number) : ''),
        reg_no: Number(p.registration_number) || 0,
        email: p.email || 'N/A',
        course: p.course || 'N/A',
        type: p.type,
        request_status: normalizeAdminRequestStatus(p.request_status),
        phone: p.phone_number || 0,
        dob: p.date_of_birth || 'N/A',
        details: 'N/A',
        category: p.type?.toLowerCase() || 'student',
      }));
      const typeOrder: Record<string, number> = { STUDENT: 1, EXPERT: 2, PEER: 3, ADMIN: 4 };
      allUsers.sort((a, b) => (typeOrder[a.type] || 99) - (typeOrder[b.type] || 99) ||
        a.name.localeCompare(b.name));
      return isCurrent()
        ? { kind: 'ok', viewer, sequence, epoch, users: allUsers }
        : { kind: 'stale' };
    } catch (error) {
      if (!isCurrent()) return { kind: 'stale' };
      const message = (error instanceof Error ? error.message : '').toLowerCase();
      return {
        kind: 'error', viewer, sequence, epoch, hadCache: Boolean(cached),
        message: message.includes('timed out') || message.includes('timeout')
          ? 'The user list took too long to load. Check your internet and try again.'
          : 'The user list could not be loaded. Check your internet and try again.',
      };
    }
  }, [accountId]);

  const applyUsers = useCallback((result: UsersLoad) => {
    if (result.kind === 'no-viewer') {
      setUsers([]);
      setLoadedFor(null);
      setUsersError(null);
      return;
    }
    if (result.kind === 'stale') return;
    const { viewer, sequence, epoch } = result;
    const isCurrent = () =>
      fetchSequence.current === sequence && activeAccount.current === viewer &&
      roleChangeEpoch.current === epoch;
    if (!isCurrent()) return;
    if (result.kind === 'denied') {
      setUsers([]);
      setLoadedFor(null);
      setUsersError('This account does not have permission to see the user list. Sign in with the Support Team account and try again.');
    } else if (result.kind === 'ok' && result.users) {
      setUsers(result.users);
      setLoadedFor(viewer);
      setUsersError(null);
      saveScreenCache(viewer, 'admin-users', result.users);
      void fetchAuthenticatorUserIds(viewer).then((ids) => {
        if (isCurrent()) setAuthenticatorIds(ids);
      });
    } else if (result.kind === 'error') {
      setUsersError(result.message ?? null);
      // Cache wali list hai to woh dikhti rahe, sirf wajah upar
      // dikhegi; cache na ho to khaali list ke saath wajah.
      if (!result.hadCache) {
        setUsers([]);
        setLoadedFor(null);
      }
    }
    setLoadingUsers(false);
  }, []);

  const fetchUsers = useCallback(async () => {
    const viewer = accountId;
    if (viewer) {
      const cached = peekScreenCache<AdminUser[]>(viewer, 'admin-users');
      if (cached) {
        setUsers(cached);
        setLoadedFor(viewer);
      }
      setLoadingUsers(!cached);
      setUsersError(null);
    }
    applyUsers(await loadUsers());
  }, [accountId, loadUsers, applyUsers]);

  const handleChangeUserType = async (userId: string, userName: string, newType: string): Promise<boolean> => {
    const viewer = accountId;
    // Koi bhi rok chup-chaap nahi: wajah hamesha dikhegi, warna
    // Admin ko lagta hai button kaam hi nahi kar raha (20 Dec scan).
    if (changingTypeNow.current) {
      Toast.show({ type: 'info', text1: 'Please wait', text2: 'One role change is already in progress.' });
      return false;
    }
    if (!isAllowedAdminRoleChange(viewer, userId, newType)) {
      Toast.show({
        type: 'error',
        text1: 'Role change failed',
        text2: viewer === userId
          ? 'You cannot change your own role from here.'
          : 'This role cannot be changed from here.',
      });
      return false;
    }
    // Clark-Wilson separation of duties: never your own role.
    const roleCheck = canChangeUserRole({ actorId: viewer, actorRole: 'ADMIN', targetId: userId, newRole: newType });
    if (!roleCheck.ok) {
      Toast.show({ type: 'error', text1: 'Role change failed', text2: roleCheck.error });
      return false;
    }
    const currentUser = visibleUsers.find(user => user.id === userId);
    if (!currentUser) {
      Toast.show({ type: 'error', text1: 'Role change failed', text2: 'This user was not found. Refresh the list and try again.' });
      void fetchUsers();
      return false;
    }
    if (currentUser.type === newType) {
      Toast.show({ type: 'info', text1: 'No change', text2: `${userName} is already ${newType}.` });
      return false;
    }

    changingTypeNow.current = true;
    roleChangeEpoch.current += 1;
    setChangingType(true);
    const previousType = currentUser.type;
    // UI turant badlo; server mana kare to wapas purana kar denge.
    setUsers(previous => {
      const next = previous.map(user =>
        user.id === userId ? { ...user, type: newType, category: newType.toLowerCase() } : user);
      if (viewer) saveScreenCache(viewer, 'admin-users', next);
      return next;
    });
    try {
      if (!await verifyActiveAdminAccount(viewer)) {
        throw new Error('This account does not have permission to change roles. Sign in with the Support Team account and try again.');
      }
      // Pakka raasta RPC hai; migration baaki ho to seedha update
      // fallback hai (purane type ki eq() shart ke bina — wahi
      // shart purani list par 0 row dekar role change girati thi).
      const result = await changeUserRole(viewer, userId, newType);
      if (!result.ok) throw new Error(result.error);
      void recordAudit('role.change', 'profiles', userId, { from: previousType, to: newType });
      Toast.show({ type: 'success', text1: 'User type updated', text2: `${userName} is now ${newType}` });
      // Server se taaza list pakki karo; beech mein aaya purana
      // jawab ab list ko wapas nahi paltega.
      roleChangeEpoch.current += 1;
      changingTypeNow.current = false;
      void fetchUsers();
      return true;
    } catch (error) {
      setUsers(previous => {
        const next = previous.map(user =>
          user.id === userId
            ? { ...user, type: previousType, category: previousType?.toLowerCase() || 'student' }
            : user);
        if (viewer) saveScreenCache(viewer, 'admin-users', next);
        return next;
      });
      // Asli wajah dikhao (permission, internet, timeout), raw
      // technical error kabhi nahi — woh upar saaf English ban
      // chuka hota hai.
      Toast.show({
        type: 'error',
        text1: 'Role change failed',
        text2: error instanceof Error && error.message
          ? error.message
          : 'Refresh and try again.',
      });
      return false;
    } finally {
      changingTypeNow.current = false;
      setChangingType(false);
    }
  };

  // Users load once per account and stay loaded across tab/section
  // changes: clearing on every tab change made the Moderation
  // "Experts" count fall back to 0, and the list was never fetched
  // at all when the admin landed on another tab first. The account
  // guard (loadedFor) still hides a previous account's list, and
  // fetchUsers itself verifies the active admin account.
  // activeTab/enabled are kept in the signature for callers.
  void activeTab;
  void enabled;
  useEffect(() => {
    if (!accountId) {
      fetchSequence.current += 1;
      return;
    }
    void loadUsers().then(applyUsers);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stopRealtime = subscribeWithResubscribe(
      () => supabase
        .channel(uniqueChannelName('admin_users_' + accountId))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' },
          () => {
            if (changingTypeNow.current) return;
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => { void fetchUsers(); }, 1500);
          }),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        // Dobara jude to beech ke profile changes pakad lo.
        if (status === 'SUBSCRIBED') void fetchUsers();
      },
    );
    return () => {
      if (timer) clearTimeout(timer);
      stopRealtime();
    };
  }, [accountId, fetchUsers, loadUsers, applyUsers]);

  // Delete ke baad user list se turant hata do (server ne pakka
  // delete kiya ho tabhi parent ye bulata hai).
  const removeUserFromList = useCallback((userId: string) => {
    setUsers(previous => {
      const next = previous.filter(user => user.id !== userId);
      if (accountId) saveScreenCache(accountId, 'admin-users', next);
      return next;
    });
  }, [accountId]);

  const markAuthenticatorRemoved = useCallback((userId: string) => {
    setAuthenticatorIds(previous => {
      if (!previous) return previous;
      const next = new Set(previous);
      next.delete(userId);
      return next;
    });
  }, []);

  return {
    users: visibleUsers, loadingUsers, stats, changingType, fetchUsers, handleChangeUserType,
    authenticatorIds, markAuthenticatorRemoved, removeUserFromList,
    usersError, retry: fetchUsers, retryUsers: fetchUsers,
  };
};
