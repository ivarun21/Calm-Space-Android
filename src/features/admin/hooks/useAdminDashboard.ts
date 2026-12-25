import { useState, useEffect, useCallback, useId } from 'react';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { friendlyErrorMessage } from '@/lib/userError';
import { fetchAdminProfileList } from '@/lib/publicProfiles';
import { AdminUser, UserStatistics } from '@/types/Admin';
import { CommunityPost } from '@/types/Community';
import { profilePics } from '@/constants/ProfilePhotos';
import Toast from 'react-native-toast-message';
import { normalizeAdminRequestStatus } from '@/lib/adminAccountSafety';
import { uniqueChannelName } from '@/lib/realtimeChannel';
import { changeUserRole } from '@/lib/adminUpdates';
import { useAuth } from '@/providers/AuthProvider';

export const useAdminDashboard = (activeTab: string) => {
  // Scope the realtime channel to this hook instance so a remount (or a
  // second dashboard) never collides with a not-yet-removed channel of
  // the same name.
  const channelScope = useId().replace(/[^a-zA-Z0-9]/g, '');
  const { session } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(activeTab === 'home');
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(activeTab === 'BuddyConnect');
  // Tab par aate hi loading dikhe; effect sirf fetch shuru karta hai.
  const [prevTab, setPrevTab] = useState(activeTab);
  if (activeTab !== prevTab) {
    setPrevTab(activeTab);
    if (activeTab === 'home') setLoadingUsers(true);
    if (activeTab === 'BuddyConnect') setLoadingPosts(true);
  }
  const [changingType, setChangingType] = useState(false);

  // Statistics
  const stats: UserStatistics = {
    studentCount: users.filter(u => u.type === 'STUDENT').length,
    expertCount: users.filter(u => u.type === 'EXPERT').length,
    peerCount: users.filter(u => u.type === 'PEER').length,
    adminCount: users.filter(u => u.type === 'ADMIN').length,
    totalCount: users.length,
  };

  const loadUsers = useCallback(async (): Promise<AdminUser[] | null> => {
    try {
      logger.debug('Fetching users from profiles table');
      const { data: profilesData, error: profileError } = await fetchAdminProfileList();

      if (profileError) throw profileError;

      const allUsers: AdminUser[] = (profilesData || []).map(profile => ({
        id: profile.id,
        name: profile.name || 'Unknown',
        username:
          profile.username ||
          (profile.registration_number != null ? String(profile.registration_number) : 'N/A'),
        reg_no: Number(profile.registration_number) || 0,
        email: profile.email || 'N/A',
        course: profile.course || 'N/A',
        type: profile.type || 'STUDENT',
        request_status: normalizeAdminRequestStatus(profile.request_status),
        phone: profile.phone_number || 0,
        dob: profile.date_of_birth || 'N/A',
        details: 'N/A',
        category: (profile.type || 'STUDENT').toLowerCase()
      }));

      // Sort by type order, then by name
      allUsers.sort((a, b) => {
        if (a.type !== b.type) {
          const typeOrder: { [key: string]: number } = {
            'STUDENT': 1,
            'EXPERT': 2,
            'PEER': 3,
            'ADMIN': 4
          };
          return (typeOrder[a.type] || 99) - (typeOrder[b.type] || 99);
        }
        return (a.name || '').localeCompare(b.name || '');
      });

      return allUsers;
    } catch (error) {
      logger.error('Error fetching users', error);
      return null;
    }
  }, []);

  const applyUsers = useCallback((allUsers: AdminUser[] | null) => {
    if (allUsers) setUsers(allUsers);
    setLoadingUsers(false);
  }, []);

  const fetchUsers = useCallback(async () => {
    setLoadingUsers(true);
    applyUsers(await loadUsers());
  }, [loadUsers, applyUsers]);

  const loadPosts = useCallback(async (): Promise<CommunityPost[] | null> => {
    try {
      const { data, error } = await supabase
        .from('community_post')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const postsWithUserData = await Promise.all(
        (data || []).map(async (post) => {
          try {
            let username = `User ${post.user_id}`;
            const { data: userData } = await supabase
              .from('profiles') // Changed from user_requests as per app consistency
              .select('username, name')
              .eq('registration_number', post.user_id)
              .maybeSingle();

            if (userData) {
              username = userData.name || userData.username || `User ${post.user_id}`;
            }

            return {
              ...post,
              username,
              profilePicIndex: Math.floor(Math.random() * profilePics.length)
            };
          } catch {
            return {
              ...post,
              username: `User ${post.user_id}`,
              profilePicIndex: 0
            };
          }
        })
      );

      return postsWithUserData;
    } catch (error) {
      logger.error('Error fetching posts', error);
      return null;
    }
  }, []);

  const applyPosts = useCallback((nextPosts: CommunityPost[] | null) => {
    if (nextPosts) setPosts(nextPosts);
    setLoadingPosts(false);
  }, []);

  const fetchPosts = useCallback(async () => {
    setLoadingPosts(true);
    applyPosts(await loadPosts());
  }, [loadPosts, applyPosts]);

  const handleChangeUserType = async (userId: string, userName: string, oldType: string, newType: string) => {
    setChangingType(true);
    logger.info(`Changing user type for ${userName}`, { from: oldType, to: newType });

    try {
      // Pakka RPC raasta; 0-row wala chup-chaap fail yahan nahi hoga.
      const result = await changeUserRole(session?.user.id, userId, newType);
      if (!result.ok) throw new Error(result.error);

      setUsers(prev => prev.map(u =>
        u.id === userId
          ? { ...u, type: newType, category: (newType || '').toLowerCase() }
          : u
      ));

      Toast.show({
        type: 'success',
        text1: 'User type updated',
        text2: `${userName} is now ${newType}`,
      });
      return true;
    } catch (error: any) {
      logger.error('Failed to update user type', error);
      Toast.show({
        type: 'error',
        text1: 'Update failed',
        text2: friendlyErrorMessage(error, 'The change could not be saved. Please try again.'),
      });
      return false;
    } finally {
      setChangingType(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'home') {
      void loadUsers().then(applyUsers);
      const profileSubscription = supabase
        .channel(uniqueChannelName(`admin_profiles_realtime_${channelScope}`))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
          fetchUsers(); // Refresh on any change for simplicity/consistency
        })
        .subscribe();

      return () => {
        void supabase.removeChannel(profileSubscription);
      };
    }
  }, [activeTab, fetchUsers, loadUsers, applyUsers, channelScope]);

  useEffect(() => {
    if (activeTab === 'BuddyConnect') {
      void loadPosts().then(applyPosts);
    }
  }, [activeTab, loadPosts, applyPosts]);

  return {
    users,
    loadingUsers,
    posts,
    loadingPosts,
    stats,
    changingType,
    refreshUsers: fetchUsers,
    refreshPosts: fetchPosts,
    handleChangeUserType
  };
};
