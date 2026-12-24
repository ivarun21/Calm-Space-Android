import React, { useEffect, useRef, useState } from 'react';
import { Colors } from '@/constants/Colors';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal, Platform, SafeAreaView, StatusBar, View, Text, TextInput, TouchableOpacity, ScrollView, FlatList, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { isVerifiedAdminAccount } from '@/lib/adminAccountSafety';
import {
  captureCommunityMedia,
  friendlyCommunityMediaError,
  pickCommunityMedia,
  type CommunityCameraKind,
  type CommunityMediaSelection,
} from '@/lib/communityMedia';
import { useAdminUsers } from '@/hooks/admin/useAdminUsers';
import { useAdminCommunity } from '@/hooks/admin/useAdminCommunity';
import { AdminStatsRow } from '@/components/admin/AdminStatsRow';
import { AdminOverview } from '@/components/admin/AdminOverview';
import { AdminUserCard } from '@/components/admin/AdminUserCard';
import { CommunityPostCard } from '@/components/admin/CommunityPostCard';
import { UserTypeModal } from '@/components/admin/modals/UserTypeModal';
import { PostModal } from '@/components/admin/modals/PostModal';
import { CommentsModal } from '@/components/admin/modals/CommentsModal';
import { AdminUser } from '@/types/Admin';
import { CommunityPost } from '@/types/Community';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { canRemoveAuthenticator, removeUserAuthenticator } from '@/lib/adminAuthenticatorReset';
import {
  canDeleteUser, deleteUserAsAdmin, isReviewerAccount,
} from '@/lib/adminUserManage';
import { filterAdminUsers } from '@/lib/adminUserSearch';
import { useAdminBlockToggle } from '@/lib/useAdminBlockToggle';
import { AuthorProfilePopup } from '@/components/expert/AuthorProfilePopup';
import { fetchAuthorDetails, type AuthorDetails } from '@/lib/expertCommunityAuthor';
import { useNotificationsByExpertId , useInsertNotification } from '@/api/Notifications';
import { MoodCalendar } from '@/components/student/MoodCalendar';
import { useMoodTracking } from '@/src/features/mood/hooks/useMoodTracking';
import { isValidAdminCommunityPost } from '@/lib/adminCommunitySafety';
import { BlurTargetView } from 'expo-blur';
import { GLASS_TAB_BAR_SPACE, GlassTabBar } from '@/components/GlassTabBar';
import { ActivityLogs } from '@/components/admin/ActivityLogs';
import { AppUsageCard } from '@/components/admin/AppUsageCard';
import { ContentReports } from '@/components/admin/ContentReports';
import { AnnouncementManager } from '@/components/expert/AnnouncementManager';
import { NotificationSender } from '@/components/expert/NotificationSender';
import type { AnnouncementForm } from '@/components/expert/NotificationSender';
import Toast from 'react-native-toast-message';
import { Alert } from '@/lib/appAlert';
import { useHomeNotifications } from '@/lib/useHomeNotifications';
import { useUnreadMessageCount } from '@/lib/unreadMessages';
import { setCommunityOpen, useCommunityBadge } from '@/lib/useCommunityBadge';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import SmoothFadeIn from '@/components/SmoothFadeIn';
import { KeepAliveTab } from '@/components/KeepAliveTab';
import { usePrefetchRoutes } from '@/lib/usePrefetchRoutes';
import { LinearGradient } from 'expo-linear-gradient';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { AutoRetry } from '@/components/AutoRetry';

const stripSearchControlChars = (text: string) => text.replace(/[\u0000-\u001F\u007F]/g, '');


// SafeAreaView gives no top inset on Android; grow the existing offsets past the status bar.
const HOME_TOP_PADDING = Math.max(16, (StatusBar.currentHeight ?? 0) + 20);
const COMMUNITY_TOP_PADDING = Math.max(20, (StatusBar.currentHeight ?? 0) + 20);

export default function AdminHome() {
  const keyboardInset = useKeyboardComposerInset();
  const blurTargetRef = useRef<React.ElementRef<typeof View>>(null);
  const router = useRouter();
  usePrefetchRoutes(['/admin/admin-setting', '/admin/message', '/admin/location']);
  const { session } = useAuth();
  const unreadMessages = useUnreadMessageCount();
  const { communityBadge, markCommunitySeen } = useCommunityBadge(session?.user.id);
  const { data: adminProfile, isLoading: checkingAdmin } = useProfile(session?.user.id);
  const hasAdminAccess = isVerifiedAdminAccount(session?.user.id, session?.user.id, adminProfile, session?.user.email);
  const tabParam = useLocalSearchParams<{ tab?: string }>().tab;
  // SOS/Settings ke tab bar se aane par wahi tab khule, pehle
  // render se hi (baad mein badalne se galat tab ek pal dikhta tha).
  const [activeTab, setActiveTab] = useState<'home' | 'BuddyConnect' | 'logs'>(() =>
    tabParam === 'logs' ? 'logs' : tabParam === 'community' ? 'BuddyConnect' : 'home');
  const [prevTabParam, setPrevTabParam] = useState(tabParam);
  if (tabParam !== prevTabParam) {
    setPrevTabParam(tabParam);
    if (tabParam === 'home' || tabParam === 'logs') setActiveTab(tabParam);
    else if (tabParam === 'community') setActiveTab('BuddyConnect');
  }
  // Moderation (community) tab khula ho to badge na badhe.
  useEffect(() => {
    if (activeTab !== 'BuddyConnect') return;
    setCommunityOpen(session?.user.id, true);
    markCommunitySeen();
    return () => setCommunityOpen(session?.user.id, false);
  }, [activeTab, session?.user.id, markCommunitySeen]);
  const { isRationaleVisible, confirmRationale, cancelRationale } =
    useHomeNotifications({
      userId: hasAdminAccess ? session?.user.id : null,
      // Notification tap seedha usi chat mein jaye; inbox screen
      // participantId param padhti hi nahi thi, isliye tap par
      // sirf inbox khulta tha, chat nahi.
      onMessageTap: (senderId) => router.push({
        pathname: '/admin/chat',
        params: { participantId: senderId },
      } as never),
      onMoodTap: () => {},
      onEventTap: (type) => {
        if (type === 'community_post') { markCommunitySeen(); setActiveTab('BuddyConnect'); }
        else setActiveTab('logs');
      },
    });
  const [homeSection, setHomeSection] = useState<'overview' | 'users' | 'mood'>('overview');
  const [safetyTab, setSafetyTab] = useState<'users' | 'escalations'>('users');
  const [moderationTab, setModerationTab] = useState<'reports' | 'posts' | 'experts'>('reports');
  const [searchQuery, setSearchQuery] = useState('');
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);
  const { data: myAnnouncements = [] } = useNotificationsByExpertId(hasAdminAccess ? session?.user.id : undefined);
  const { blockedIds, toggleBlock } = useAdminBlockToggle(hasAdminAccess ? (session?.user.id ?? null) : null);
  // Admin ka apna mood calendar: student jaise edit/delete, sirf apni entry.
  const { moodHistory, dailyMoodEntries, todayMoodProgress, updateMoodEntry, deleteMoodEntry } =
    useMoodTracking(hasAdminAccess ? session?.user.id : undefined, 'ADMIN');
  const [authorPopup, setAuthorPopup] = useState<{ id: string; name: string; type: string; pic: number } | null>(null);
  const [authorDetails, setAuthorDetails] = useState<AuthorDetails | null>(null);
  const [authorLoading, setAuthorLoading] = useState(false);
  // Only the latest author tap may fill the popup.
  const authorSeq = useRef(0);
  const [sendingNotification, setSendingNotification] = useState(false);
  const notificationInFlight = useRef(false);
  const { mutateAsync: insertNotification } = useInsertNotification();
  const handleSendNotification = async (formData: AnnouncementForm): Promise<boolean> => {
    if (notificationInFlight.current) return false;
    if (!session?.user.id || !hasAdminAccess || adminProfile?.id !== session.user.id) {
      Toast.show({ type: 'error', text1: 'Sign in with the Support Team account to save an announcement' });
      return false;
    }
    notificationInFlight.current = true;
    setSendingNotification(true);
    try {
      await insertNotification({
        sender_id: session.user.id,
        sender_name: adminProfile.name,
        sender_type: 'ADMIN',
        receiver_type: formData.receiver_type,
        title: formData.title,
        message: formData.message,
        priority: formData.priority,
        is_read: false,
        created_at: new Date().toISOString(),
      });
      Toast.show({ type: 'success', text1: 'Announcement saved' });
      return true;
    } catch {
      Toast.show({ type: 'error', text1: 'Could not save announcement', text2: 'Your draft has been kept.' });
      return false;
    } finally {
      notificationInFlight.current = false;
      setSendingNotification(false);
    }
  };
  const [userTypeFilter, setUserTypeFilter] = useState<string | null>(null);

  // Hooks
  const { users, loadingUsers, stats, changingType, fetchUsers, handleChangeUserType, authenticatorIds, markAuthenticatorRemoved, removeUserFromList, usersError } = useAdminUsers(activeTab, homeSection === 'users');
  const [visibleUserCount, setVisibleUserCount] = useState(30);
  const {
    posts, loadingPosts, postsError, isPosting, comments, loadingComments, commentsError,
    fetchPosts, loadMorePosts, createPost, deletePost, fetchComments, clearComments, addComment, deleteComment
  } = useAdminCommunity(activeTab);
  // The users hook has no error field: the admin's own account is
  // always in the list, so an empty list after a finished load
  // means the load failed, not "no users" or zero counts.
  const [usersLoadingSeen, setUsersLoadingSeen] = useState(false);
  const [usersFetchSettled, setUsersFetchSettled] = useState(false);
  const [prevSessionId, setPrevSessionId] = useState(session?.user.id);
  const sessionChanged = session?.user.id !== prevSessionId;
  if (sessionChanged) {
    setPrevSessionId(session?.user.id);
    setUsersLoadingSeen(false);
    setUsersFetchSettled(false);
  }
  const [prevLoadingUsers, setPrevLoadingUsers] = useState(loadingUsers);
  if (loadingUsers !== prevLoadingUsers) {
    setPrevLoadingUsers(loadingUsers);
    if (loadingUsers) {
      setUsersLoadingSeen(true);
      setUsersFetchSettled(false);
    } else if (usersLoadingSeen && !sessionChanged) {
      setUsersFetchSettled(true);
    }
  }
  const usersLoadFailed = !loadingUsers && users.length === 0 && (usersFetchSettled || !!usersError);
  const retryUsers = async () => {
    setUsersLoadingSeen(true);
    await fetchUsers();
    setUsersFetchSettled(true);
  };
  // Authenticator status arrives after the user list and the hook
  // gives no "still checking" flag, so the warning waits a short
  // grace period after the load settles instead of flashing while
  // the check is still running.
  const warningPending = usersFetchSettled && !loadingUsers && authenticatorIds === null;
  const [warningGen, setWarningGen] = useState(0);
  const [prevWarningPending, setPrevWarningPending] = useState(false);
  if (warningPending !== prevWarningPending) {
    setPrevWarningPending(warningPending);
    if (warningPending) setWarningGen((gen) => gen + 1);
  }
  const [readyGen, setReadyGen] = useState(0);
  useEffect(() => {
    if (!warningPending) return;
    const gen = warningGen;
    const timer = setTimeout(() => setReadyGen(gen), 2500);
    return () => clearTimeout(timer);
  }, [warningPending, warningGen]);
  const authenticatorWarningReady = warningPending && warningGen > 0 && readyGen === warningGen;

  // Modal States
  const [userTypeModalVisible, setUserTypeModalVisible] = useState(false);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [postModalVisible, setPostModalVisible] = useState(false);
  const [commentsModalVisible, setCommentsModalVisible] = useState(false);
  const [selectedPost, setSelectedPost] = useState<CommunityPost | null>(null);

  // Form States
  const [postText, setPostText] = useState('');
  const [selectedMedia, setSelectedMedia] = useState<CommunityMediaSelection | null>(null);
  const [newComment, setNewComment] = useState('');

  const handlePickMedia = async () => {
    try {
      const result = await pickCommunityMedia();
      if (result) setSelectedMedia(result);
    } catch (error) {
      Alert.alert('Media not added', friendlyCommunityMediaError(error));
    }
  };

  const handleCaptureMedia = async (kind: CommunityCameraKind) => {
    try {
      const media = await captureCommunityMedia(kind);
      if (media) setSelectedMedia(media);
    } catch (error) {
      Alert.alert('Media not added', friendlyCommunityMediaError(error));
    }
  };

  const handleCreatePost = async () => {
    if (!hasAdminAccess || !session?.user?.id || isPosting) return;
    if (!isValidAdminCommunityPost(postText, Boolean(selectedMedia))) {
      Alert.alert('Empty post', 'Write something or attach an image/video before posting.');
      return;
    }
    // Close the composer at once: the post already shows in the feed
    // (optimistic) and no waiting box shakes on screen while it saves.
    const draftText = postText;
    const draftMedia = selectedMedia;
    setPostModalVisible(false);
    Keyboard.dismiss();
    setPostText('');
    setSelectedMedia(null);
    const success = await createPost(draftText, draftMedia, session.user.id, {
      name: adminProfile?.name || undefined,
      profilePic: adminProfile?.profile_picture_index ?? 0,
    });
    if (!success) {
      // Draft back, ready to retry (the hook showed the clear reason).
      setPostText(draftText);
      setSelectedMedia(draftMedia);
      setPostModalVisible(true);
    }
  };

  // Role changes are privileged: UserTypeModal already shows the
  // confirm step naming the person and consequence, so no second
  // confirm here. ADMIN is never an option — Student, Peer or Expert.
  const handleRoleChangeRequest = (type: string) => {
    if (!selectedUser || selectedUser.type === type) return;
    const user = selectedUser;
    void handleChangeUserType(user.id, user.name, type)
      .then((confirmed) => { if (confirmed) setUserTypeModalVisible(false); });
  };

  // Authenticator reset: confirm first so a stray tap never strips a
  // user's second factor. The RPC re-checks admin rights server-side.
  const [removingAuthenticatorId, setRemovingAuthenticatorId] = useState<string | null>(null);
  const handleRemoveAuthenticator = (user: AdminUser) => {
    const adminId = session?.user.id;
    if (!hasAdminAccess || !adminId || removingAuthenticatorId) return;
    if (!canRemoveAuthenticator(adminId, user)) {
      Alert.alert('Not allowed', 'This authenticator cannot be removed from here.');
      return;
    }
    Alert.alert(
      'Remove authenticator?',
      `${user.name} will sign in with password only and can set up a new authenticator code again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setRemovingAuthenticatorId(user.id);
            try {
              const result = await removeUserAuthenticator(adminId, user);
              if (!result.ok) {
                Alert.alert('Could not remove', result.error);
              } else if (result.removedCount > 0) {
                markAuthenticatorRemoved(user.id);
                Alert.alert('Done', `${user.name}'s authenticator has been removed. They can now sign in with password only.`);
              } else {
                Alert.alert('Done', `${user.name} had no authenticator set up.`);
              }
            } finally {
              setRemovingAuthenticatorId(null);
            }
          },
        },
      ],
    );
  };


  // Admin panel se password change/reset nahi hota (20 Dec 2026).

  // Delete user: sabse khatarnak action — do baar confirm, reviewer
  // account par extra warning. Khud ko aur ADMIN ko delete kabhi
  // nahi (button hi nahi dikhta, server bhi mana karta hai).
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const handleDeleteUser = (user: AdminUser) => {
    const adminId = session?.user.id;
    if (!hasAdminAccess || !adminId || deletingUserId) return;
    if (!canDeleteUser(adminId, user)) {
      Alert.alert('Not allowed', 'This user cannot be deleted from here.');
      return;
    }
    const reviewerWarning = isReviewerAccount(user)
      ? '\n\nWARNING: This is the Play reviewer account (Test One). Deleting it will break Play review sign-in. Delete only if you are fully sure.'
      : '';
    Alert.alert(
      'Delete this user?',
      `${user.name} (${user.email}, Reg. No. ${user.reg_no || '—'}, ${user.type}) and all their data will be permanently deleted. This cannot be undone.${reviewerWarning}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Are you fully sure?',
              `Permanently delete ${user.name}? Their account, posts, bookings and all saved data will be removed forever.${reviewerWarning}`,
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete permanently',
                  style: 'destructive',
                  onPress: async () => {
                    setDeletingUserId(user.id);
                    try {
                      const result = await deleteUserAsAdmin(adminId, user);
                      if (!result.ok) {
                        Alert.alert('Could not delete', result.error);
                      } else {
                        removeUserFromList(user.id);
                        Alert.alert('Done', `${user.name} has been deleted.`);
                      }
                    } finally {
                      setDeletingUserId(null);
                    }
                  },
                },
              ],
            );
          },
        },
      ],
    );
  };

  const openAuthorPopup = (post: CommunityPost) => {
    if (!post.author_id) return;
    const requestSeq = ++authorSeq.current;
    setAuthorPopup({ id: post.author_id, name: post.author_name || post.author_username, type: post.author_type || 'STUDENT', pic: post.author_profile_pic ?? 0 });
    setAuthorDetails(null);
    setAuthorLoading(true);
    void fetchAuthorDetails(post.author_id).then((details) => {
      if (authorSeq.current !== requestSeq) return;
      setAuthorDetails(details);
      setAuthorLoading(false);
    });
  };

  const messageUser = (id: string, name: string, type: string, pic: number) => {
    router.push({
      pathname: '/admin/chat',
      params: { participantId: id, participantName: name, participantType: type, participantPictureIndex: pic },
    } as never);
  };

  const handleDeletePost = (post: CommunityPost) => {
    Alert.alert('Delete Post', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        if (!await deletePost(post.id)) {
          Alert.alert('Deletion not confirmed', 'Could not delete this post. Please refresh and retry.');
        }
      } }
    ]);
  };

  const handleOpenComments = (post: CommunityPost) => {
    if (!hasAdminAccess) return;
    setSelectedPost(post);
    setNewComment('');
    setCommentsModalVisible(true);
    void fetchComments(post.id);
  };

  const commentSending = useRef(false);
  const handleAddComment = async () => {
    if (commentSending.current) return;
    if (!hasAdminAccess || !selectedPost || !session?.user.id) return;
    commentSending.current = true;
    try {
      const commentText = newComment;
      const saved = await addComment(selectedPost.id, commentText, session.user.id);
      if (saved) {
        setNewComment(current => current === commentText ? '' : current);
      } else {
        Alert.alert('Comment not saved', 'Please try again. Your draft is still available.');
      }
    } finally {
      commentSending.current = false;
    }
  };

  const handleDeleteComment = (commentId: string) => {
    if (!selectedPost || !hasAdminAccess) return;
    const postId = selectedPost.id;
    Alert.alert('Delete Comment', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        if (!await deleteComment(commentId, postId)) {
          Alert.alert('Deletion not confirmed', 'Could not delete the comment. Please try again.');
        }
      } },
    ]);
  };

  const filteredUsers = filterAdminUsers(users, searchQuery, userTypeFilter);

  const renderHomeContent = () => (
    <ScrollView style={styles.scrollContent} contentContainerStyle={{ paddingTop: HOME_TOP_PADDING, paddingBottom: GLASS_TAB_BAR_SPACE }} keyboardShouldPersistTaps="handled">
      <View style={styles.titleRow}>
        <Text style={[styles.title, { flex: 1 }]} numberOfLines={1} adjustsFontSizeToFit>
          {homeSection === 'users' ? 'Safety Log' : 'C.A.L.M Support Team'}
        </Text>
        <TouchableOpacity activeOpacity={0.85}
          onPress={() => setAnnouncementsOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={myAnnouncements.length ? `Announcements, ${myAnnouncements.length}` : 'Announcements'}
          style={styles.bellBtn}
        >
          <Ionicons name="notifications-outline" size={24} color="#5B4BC4" />
          {myAnnouncements.length > 0 && (
            <View style={styles.bellBadge}>
              <Text style={styles.bellBadgeText}>{myAnnouncements.length > 99 ? '99+' : myAnnouncements.length}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      {/* App usage daily wise, Home ke sabse upar. */}
      <AppUsageCard />

      <View style={styles.sectionSwitch}>
        {(['overview', 'users', 'mood'] as const).map((section) => (
          <TouchableOpacity activeOpacity={0.85}
            key={section}
            onPress={() => setHomeSection(section)}
            style={[styles.sectionBtn, homeSection === section && styles.sectionBtnActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: homeSection === section }}
            accessibilityLabel={section === 'overview' ? 'Show overview' : section === 'users' ? 'Show users' : 'Show my mood calendar'}
          >
            <Text style={[styles.sectionText, homeSection === section && styles.sectionTextActive]}>
              {section === 'overview' ? 'Overview' : section === 'users' ? 'Users' : 'Mood'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {homeSection === 'mood' ? (
        <View style={{ alignItems: 'center' }}>
          <MoodCalendar
            moodHistory={moodHistory}
            dailyMoodEntries={dailyMoodEntries}
            todayMoodProgress={todayMoodProgress}
            onUpdateEntry={updateMoodEntry}
            onDeleteEntry={deleteMoodEntry}
          />
        </View>
      ) : homeSection === 'overview' ? (
        <AdminOverview
          onOpenSos={() => router.push('/admin/location')}
          onOpenReports={() => router.push('/admin/admin-setting')}
          announcementSender={(
            <NotificationSender onSend={handleSendNotification} isSending={sendingNotification} />
          )}
        />
      ) : (
      <>
      <View style={styles.safetyTabs}>
        {([['users', 'All Users'], ['escalations', 'Emergency Escalations']] as const).map(([key, label]) => (
          <TouchableOpacity activeOpacity={0.85} key={key} onPress={() => setSafetyTab(key)}
            style={[styles.safetyTab, safetyTab === key && styles.safetyTabActive]}
            accessibilityRole="button" accessibilityLabel={label}
            accessibilityState={{ selected: safetyTab === key }}>
            <Text style={[styles.safetyTabText, safetyTab === key && styles.safetyTabTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {safetyTab === 'escalations' ? (<>
        <TouchableOpacity activeOpacity={0.85} style={styles.escalationCard} onPress={() => router.push('/admin/location')}
          accessibilityRole="button" accessibilityLabel="Review SOS locations">
          <View style={[styles.escalationAvatar, { backgroundColor: '#CDEED3' }]}>
            <Ionicons name="location-outline" size={22} color="#2E7D52" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.escalationTitle}>SOS Locations</Text>
            <Text style={styles.escalationSub}>Students who shared their location for help</Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: '#FBDCE6' }]}>
            <Text style={[styles.statusPillText, { color: '#B3261E' }]}>Critical</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.85} style={styles.escalationCard} onPress={() => router.push('/admin/admin-setting')}
          accessibilityRole="button" accessibilityLabel="Review help messages and user reports">
          <View style={[styles.escalationAvatar, { backgroundColor: '#FDEBD7' }]}>
            <Ionicons name="flag-outline" size={22} color="#C2610C" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.escalationTitle}>Help Messages & Reports</Text>
            <Text style={styles.escalationSub}>Flagged content and help requests</Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: '#FDEBD7' }]}>
            <Text style={[styles.statusPillText, { color: '#C2610C' }]}>Warning</Text>
          </View>
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.85} style={[styles.escalationBtn, { backgroundColor: '#2E6BD8' }]}
          onPress={() => setActiveTab('logs')}
          accessibilityRole="button" accessibilityLabel="Open activity and safety logs">
          <Text style={styles.escalationBtnText}>Account Review</Text>
        </TouchableOpacity>
      </>) : (<>
      <View style={styles.searchContainer}>
        <TextInput
          value={searchQuery}
          onChangeText={(text) => setSearchQuery(stripSearchControlChars(text))}
          placeholder="Search users or ID"
          placeholderTextColor="#6E6A85"
          style={[styles.searchInput, searchQuery.length > 0 && { paddingRight: 88 }]}
          maxLength={INPUT_LIMITS.search}
          returnKeyType="search"
          accessibilityLabel="Search users"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity activeOpacity={0.85} onPress={() => setSearchQuery('')} style={styles.clearBtn} accessibilityRole="button" accessibilityLabel="Clear search">
            <Text style={styles.clearBtnText} numberOfLines={1}>Clear</Text>
          </TouchableOpacity>
        )}
      </View>

      {usersLoadFailed ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>Users could not be loaded. Please check your connection and try again.</Text>
          <AutoRetry onRetry={() => { void retryUsers(); }} />
        </View>
      ) : (
      <>
      <AdminStatsRow
        stats={stats}
        userTypeFilter={userTypeFilter}
        onFilterPress={setUserTypeFilter}
      />

      {authenticatorIds === null && authenticatorWarningReady && filteredUsers.length > 0 ? (
        <Text style={styles.infoText}>Authenticator status is unavailable right now, so the Remove Authenticator button is hidden.</Text>
      ) : null}
      {loadingUsers || (!usersFetchSettled && users.length === 0) ? (
        <ActivityIndicator color="#5B4BC4" accessibilityLabel="Loading users" />
      ) : filteredUsers.length === 0 ? (
        <Text style={styles.infoText}>No users found</Text>
      ) : (
        filteredUsers.slice(0, visibleUserCount).map(user => (
          <AdminUserCard
            key={user.id}
            user={user}
            currentUserId={session?.user.id}
            onChangeTypePress={(u) => { setSelectedUser(u); setUserTypeModalVisible(true); }}
            blocked={blockedIds.has(user.id)}
            onToggleBlockPress={(u) => toggleBlock(u.id, u.name)}
            onRemoveAuthenticatorPress={handleRemoveAuthenticator}
            removingAuthenticator={removingAuthenticatorId === user.id}
            onDeleteUserPress={handleDeleteUser}
            deletingUser={deletingUserId === user.id}
            hasAuthenticator={authenticatorIds ? authenticatorIds.has(user.id) : null}
          />
        ))
      )}
      {filteredUsers.length > visibleUserCount && (
        <TouchableOpacity activeOpacity={0.85} onPress={() => setVisibleUserCount((c) => c + 30)} accessibilityRole="button" accessibilityLabel="Load more users" style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={styles.infoText}>Load more users ({filteredUsers.length - visibleUserCount} remaining)</Text>
        </TouchableOpacity>
      )}
      </>
      )}
      </>)}
      </>
      )}
    </ScrollView>
  );

  const renderCommunityContent = () => (
    <View style={{ flex: 1 }}>
      <View style={styles.communityHeader}>
        <TouchableOpacity activeOpacity={0.85} onPress={() => setActiveTab('home')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          accessibilityRole="button" accessibilityLabel="Back to Support Team dashboard">
          <Ionicons name="arrow-back" size={21} color="#171233" />
        </TouchableOpacity>
        <Text style={styles.communityTitle} numberOfLines={1} adjustsFontSizeToFit>Moderation</Text>
        <TouchableOpacity activeOpacity={0.85} onPress={() => setPostModalVisible(true)} style={styles.addPostBtn} accessibilityRole="button" accessibilityLabel="Create post">
          <Ionicons name="add" size={28} color="#5B4BC4" />
        </TouchableOpacity>
      </View>

      <View style={styles.modTabs}>
        {([['reports', 'Reported Posts'], ['posts', 'Community Posts'], ['experts', 'Experts']] as const).map(([key, label]) => (
          <TouchableOpacity activeOpacity={0.85} key={key} onPress={() => setModerationTab(key)}
            style={[styles.modTab, moderationTab === key && styles.modTabActive]}
            accessibilityRole="button" accessibilityLabel={label}
            accessibilityState={{ selected: moderationTab === key }}>
            <Text style={[styles.modTabText, moderationTab === key && styles.modTabTextActive]} numberOfLines={1}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {moderationTab === 'reports' ? (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: GLASS_TAB_BAR_SPACE }} keyboardShouldPersistTaps="handled">
          <Text style={styles.modHeading}>High Priority Reports</Text>
          <ContentReports />
        </ScrollView>
      ) : moderationTab === 'experts' ? (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: GLASS_TAB_BAR_SPACE }}>
          <View style={styles.expertSignupCard}>
            <Ionicons name="person-add-outline" size={24} color="#2E6BD8" />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.escalationTitle}>
                {usersLoadFailed ? 'Experts could not be loaded' : `${stats.expertCount} Experts`}
              </Text>
              <Text style={styles.escalationSub}>
                {usersLoadFailed ? 'Please check your connection and try again.' : 'Manage expert accounts in User Management'}
              </Text>
            </View>
            {usersLoadFailed ? (
            <AutoRetry onRetry={() => { void retryUsers(); }} />
            ) : (
            <TouchableOpacity activeOpacity={0.85} onPress={() => {
              setUserTypeFilter('EXPERT');
              setSafetyTab('users');
              setSearchQuery('');
              setVisibleUserCount(30);
              setHomeSection('users');
              setActiveTab('home');
            }}
              accessibilityRole="button" accessibilityLabel="Review experts"
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}>
              <Text style={{ color: '#2E6BD8', fontWeight: '800' }}>Review</Text>
            </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      ) : (
      <FlatList
        data={posts}
        keyExtractor={item => item.id}
        renderItem={({ item }) => (
          <CommunityPostCard
            post={item}
            currentUserId={session?.user.id}
            onCommentsPress={handleOpenComments}
            onDeletePress={handleDeletePost}
            onAuthorPress={openAuthorPopup}
            onMessagePress={item.author_id === session?.user.id ? undefined
              : (post) => messageUser(post.author_id, post.author_name || post.author_username, post.author_type || 'STUDENT', post.author_profile_pic ?? 0)}
            blocked={blockedIds.has(item.author_id)}
            onToggleBlockPress={item.author_id === session?.user.id ? undefined
              : (post) => toggleBlock(post.author_id, post.author_name || post.author_username)}
          />
        )}
        refreshing={loadingPosts}
        onRefresh={() => { void fetchPosts(); }}
        onEndReached={loadMorePosts}
        onEndReachedThreshold={0.5}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={7}
        removeClippedSubviews
        contentContainerStyle={{ flexGrow: 1, paddingBottom: GLASS_TAB_BAR_SPACE }}
        ListHeaderComponent={postsError && posts.length > 0 ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{postsError}</Text>
            <AutoRetry onRetry={() => { void fetchPosts(); }} />
          </View>
        ) : undefined}
        ListEmptyComponent={loadingPosts ? (
          <ActivityIndicator color="#5B4BC4" accessibilityLabel="Loading posts" />
        ) : postsError ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{postsError}</Text>
            <AutoRetry onRetry={() => { void fetchPosts(); }} />
          </View>
        ) : (
          <Text style={styles.infoText}>No posts yet</Text>
        )}
      />
      )}
    </View>
  );

  if (!hasAdminAccess) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.infoText}>
          {session?.user.id && checkingAdmin ? 'Checking access...' : 'Support Team access required.'}
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1, paddingBottom: keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <BlurTargetView ref={blurTargetRef} style={styles.content}>
        <SmoothFadeIn style={{ width: '100%' }}>
        <KeepAliveTab active={activeTab === 'home'}>{renderHomeContent()}</KeepAliveTab>
        <KeepAliveTab active={activeTab === 'BuddyConnect'}>{renderCommunityContent()}</KeepAliveTab>
        <KeepAliveTab active={activeTab === 'logs'}>
          <ScrollView style={styles.scrollContent} contentContainerStyle={{ paddingTop: HOME_TOP_PADDING, paddingBottom: GLASS_TAB_BAR_SPACE }} keyboardShouldPersistTaps="handled">
            <ActivityLogs />
          </ScrollView>
        </KeepAliveTab>
        </SmoothFadeIn>
      </BlurTargetView>

      <GlassTabBar
        blurTarget={blurTargetRef}
        items={[
          { key: 'home', label: 'Overview', icon: 'grid-outline', active: activeTab === 'home', onPress: () => { setHomeSection('overview'); setActiveTab('home'); } },
          { key: 'community', label: 'Moderation', icon: 'shield-checkmark-outline', active: activeTab === 'BuddyConnect', badge: communityBadge, onPress: () => { markCommunitySeen(); setActiveTab('BuddyConnect'); } },
          { key: 'logs', label: 'Safety', icon: 'list-outline', active: activeTab === 'logs', onPress: () => setActiveTab('logs') },
          { key: 'messages', label: 'Messages', icon: 'chatbubbles', active: false, badge: unreadMessages, onPress: () => router.push('/admin/message') },
          { key: 'settings', label: 'Settings', icon: 'settings', active: false, onPress: () => router.push('/admin/admin-setting') },
        ]}
      />
      <PermissionRationaleModal
        isVisible={isRationaleVisible}
        onConfirm={() => { void confirmRationale(); }}
        onCancel={cancelRationale}
        title="Notifications"
        description="Calm Space sends notifications for messages, announcements and sessions. You can turn them off anytime in your phone settings."
        iconName="notifications"
        buttonText="Enable"
      />
      </KeyboardAvoidingView>
      </LinearGradient>

      <UserTypeModal
        visible={userTypeModalVisible}
        user={selectedUser}
        changingType={changingType}
        onClose={() => setUserTypeModalVisible(false)}
        onTypeSelect={handleRoleChangeRequest}
      />

      <AuthorProfilePopup
        visible={Boolean(authorPopup)}
        fallbackName={authorPopup?.name ?? ''}
        fallbackType={authorPopup?.type ?? 'STUDENT'}
        fallbackPic={authorPopup?.pic ?? 0}
        details={authorDetails}
        loading={authorLoading}
        onClose={() => { authorSeq.current += 1; setAuthorPopup(null); }}
        onMessage={() => {
          if (!authorPopup || authorPopup.id === session?.user.id) return;
          const author = authorPopup;
          setAuthorPopup(null);
          messageUser(author.id, authorDetails?.name || author.name, authorDetails?.type || author.type, authorDetails?.profile_picture_index ?? author.pic);
        }}
        blocked={authorPopup ? blockedIds.has(authorPopup.id) : false}
        onToggleBlock={authorPopup && authorPopup.id !== session?.user.id
          ? () => toggleBlock(authorPopup.id, authorDetails?.name || authorPopup.name)
          : undefined}
      />

      <Modal statusBarTranslucent navigationBarTranslucent visible={announcementsOpen} animationType="slide" transparent onRequestClose={() => setAnnouncementsOpen(false)}>
        <View style={[styles.sheetOverlay, { paddingBottom: keyboardInset }]}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Announcements</Text>
              <TouchableOpacity activeOpacity={0.85} onPress={() => setAnnouncementsOpen(false)} accessibilityRole="button" accessibilityLabel="Close announcements" style={styles.sheetClose}>
                <Ionicons name="close" size={24} color="#5B4BC4" />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              <AnnouncementManager expertId={session?.user.id} inSheet />
            </ScrollView>
          </View>
        </View>
      </Modal>

      <PostModal
        visible={postModalVisible}
        postText={postText}
        selectedMedia={selectedMedia}
        isPosting={isPosting}
        onClose={() => setPostModalVisible(false)}
        onPostTextChange={setPostText}
        onPickMedia={handlePickMedia}
        onCaptureMedia={handleCaptureMedia}
        onRemoveMedia={() => setSelectedMedia(null)}
        onSubmit={handleCreatePost}
      />

      <CommentsModal
        visible={commentsModalVisible}
        post={selectedPost}
        comments={comments}
        loading={loadingComments}
        error={commentsError}
        onRetry={() => { if (selectedPost) void fetchComments(selectedPost.id); }}
        newComment={newComment}
        onClose={() => {
          setCommentsModalVisible(false);
          setSelectedPost(null);
          setNewComment('');
          clearComments();
        }}
        onNewCommentChange={setNewComment}
        onAddComment={() => { void handleAddComment(); }}
        onDeleteComment={handleDeleteComment}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { flex: 1 },
  scrollContent: { flex: 1, padding: 16 },
  title: { color: '#171233', fontSize: 19, fontWeight: '800', textAlign: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  bellBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: '#D9CFF5' },
  bellBadge: { position: 'absolute', top: 4, right: 4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: '#D64545' },
  bellBadgeText: { color: '#fff', fontSize: 10, fontWeight: 'bold' },
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(23,18,51,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#F7F0FE', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 16, maxHeight: '88%' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: '#171233' },
  sheetClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sectionSwitch: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  sectionBtn: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: '#EFE9FB' },
  sectionBtnActive: { backgroundColor: '#2E6BD8' },
  sectionText: { color: '#5B4BC4', fontWeight: '700', fontSize: 16 },
  sectionTextActive: { color: '#FFFFFF' },
  searchContainer: { marginBottom: 16 },
  searchInput: { backgroundColor: '#F7F0FE', color: '#171233', paddingHorizontal: 20, minHeight: 56, borderRadius: 28, fontSize: 16, borderWidth: 1, borderColor: '#D9CFF5' },
  clearBtn: { position: 'absolute', right: 8, top: 4, minHeight: 44, justifyContent: 'center', backgroundColor: '#FBDCE6', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999 },
  clearBtnText: { color: '#9D174D', fontSize: 12, fontWeight: 'bold' },
  infoText: { color: '#171233', textAlign: 'center', marginTop: 40, paddingHorizontal: 20 },
  errorBox: { alignItems: 'center', paddingHorizontal: 20, paddingVertical: 24 },
  errorText: { color: '#171233', textAlign: 'center', lineHeight: 20 },
  retryBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 999, backgroundColor: '#E7E4FB', marginTop: 12 },
  retryBtnText: { color: '#171233', fontWeight: '700' },
  communityHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: COMMUNITY_TOP_PADDING, paddingBottom: 15 },
  addPostBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  communityTitle: { flex: 1, minWidth: 0, fontSize: 19, fontWeight: '800', color: '#171233', textAlign: 'center' },

  safetyTabs: { flexDirection: 'row', marginBottom: 16, borderBottomWidth: 1, borderBottomColor: '#D9CFF5' },
  safetyTab: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  safetyTabActive: { borderBottomWidth: 3, borderBottomColor: '#2E6BD8' },
  safetyTabText: { fontSize: 15, fontWeight: '700', color: '#4B4560', textAlign: 'center' },
  safetyTabTextActive: { color: '#2E6BD8' },
  escalationCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#F7F0FE', borderRadius: 26, padding: 16, marginBottom: 14, shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
  escalationAvatar: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  escalationTitle: { fontSize: 16, fontWeight: '800', color: '#171233' },
  escalationSub: { fontSize: 13, color: '#4B4560', marginTop: 3, lineHeight: 18 },
  statusPill: { borderRadius: 24, paddingHorizontal: 12, minHeight: 32, justifyContent: 'center' },
  statusPillText: { fontSize: 12, fontWeight: '800' },
  escalationBtn: { minHeight: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', marginTop: 6, marginBottom: 16 },
  escalationBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15 },
  modTabs: { flexDirection: 'row', paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#D9CFF5', marginBottom: 8 },
  modTab: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  modTabActive: { borderBottomWidth: 3, borderBottomColor: '#2E6BD8' },
  modTabText: { fontSize: 14, fontWeight: '700', color: '#4B4560' },
  modTabTextActive: { color: '#2E6BD8' },
  modHeading: { fontSize: 19, fontWeight: '800', color: '#171233', marginTop: 14, marginBottom: 6 },
  expertSignupCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#E3EAFB', borderRadius: 26, padding: 18, marginTop: 14, borderWidth: 1, borderColor: '#C9D8F5' },
});
