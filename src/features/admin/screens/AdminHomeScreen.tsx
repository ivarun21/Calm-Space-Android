import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, SafeAreaView, StatusBar, View, Text, TextInput, TouchableOpacity, ScrollView, FlatList, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { isVerifiedAdminAccount } from '@/lib/adminAccountSafety';
import { pickMediaFromGallery } from '@/lib/utils';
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

const stripSearchControlChars = (text: string) => text.replace(/[\u0000-\u001F\u007F]/g, '');
import { isValidAdminCommunityPost } from '@/lib/adminCommunitySafety';
import { BlurTargetView } from 'expo-blur';
import { GLASS_TAB_BAR_SPACE, GlassTabBar } from '@/components/GlassTabBar';
import { ActivityLogs } from '@/components/admin/ActivityLogs';
import { AnnouncementManager } from '@/components/expert/AnnouncementManager';
import { NotificationSender } from '@/components/expert/NotificationSender';
import type { AnnouncementForm } from '@/components/expert/NotificationSender';
import { useInsertNotification } from '@/api/Notifications';
import Toast from 'react-native-toast-message';
import { Alert } from '@/lib/appAlert';
import { useHomeNotifications } from '@/lib/useHomeNotifications';
import { useUnreadMessageCount } from '@/lib/unreadMessages';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import SmoothFadeIn from '@/components/SmoothFadeIn';


// SafeAreaView gives no top inset on Android; grow the existing offsets past the status bar.
const HOME_TOP_PADDING = Math.max(16, (StatusBar.currentHeight ?? 0) + 20);
const COMMUNITY_TOP_PADDING = Math.max(20, (StatusBar.currentHeight ?? 0) + 20);

export default function AdminHome() {
  const blurTargetRef = useRef<View>(null);
  const router = useRouter();
  const { session } = useAuth();
  const unreadMessages = useUnreadMessageCount();
  const { data: adminProfile, isLoading: checkingAdmin } = useProfile(session?.user.id);
  const hasAdminAccess = isVerifiedAdminAccount(session?.user.id, session?.user.id, adminProfile);
  const { isRationaleVisible, confirmRationale, cancelRationale } =
    useHomeNotifications({
      userId: hasAdminAccess ? session?.user.id : null,
      onMessageTap: (senderId) => router.push({
        pathname: '/admin/message',
        params: { participantId: senderId },
      } as never),
      onMoodTap: () => {},
      onEventTap: () => setActiveTab('logs'),
    });
  const [activeTab, setActiveTab] = useState<'home' | 'BuddyConnect' | 'logs'>('home');
  const [homeSection, setHomeSection] = useState<'overview' | 'users'>('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [sendingNotification, setSendingNotification] = useState(false);
  const notificationInFlight = useRef(false);
  const { mutateAsync: insertNotification } = useInsertNotification();
  const handleSendNotification = async (formData: AnnouncementForm): Promise<boolean> => {
    if (notificationInFlight.current) return false;
    if (!session?.user.id || !hasAdminAccess || adminProfile?.id !== session.user.id) {
      Toast.show({ type: 'error', text1: 'Sign in as an admin to save an announcement' });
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
  const { users, loadingUsers, stats, changingType, handleChangeUserType } = useAdminUsers(activeTab, homeSection === 'users');
  const [visibleUserCount, setVisibleUserCount] = useState(30);
  const {
    posts, loadingPosts, isPosting, comments,
    fetchPosts, loadMorePosts, createPost, deletePost, fetchComments, clearComments, addComment, deleteComment
  } = useAdminCommunity(activeTab);

  // Modal States
  const [userTypeModalVisible, setUserTypeModalVisible] = useState(false);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [postModalVisible, setPostModalVisible] = useState(false);
  const [commentsModalVisible, setCommentsModalVisible] = useState(false);
  const [selectedPost, setSelectedPost] = useState<CommunityPost | null>(null);

  // Form States
  const [postText, setPostText] = useState('');
  const [selectedMedia, setSelectedMedia] = useState<{ uri: string; type: 'image' | 'video' } | null>(null);
  const [newComment, setNewComment] = useState('');

  const handlePickMedia = async () => {
    const result = await pickMediaFromGallery();
    if (result) setSelectedMedia(result);
  };

  const handleCreatePost = async () => {
    if (!hasAdminAccess || !session?.user?.id || isPosting) return;
    if (!isValidAdminCommunityPost(postText, Boolean(selectedMedia))) {
      Alert.alert('Empty post', 'Write something or attach an image/video before posting.');
      return;
    }
    const success = await createPost(postText, selectedMedia, session.user.id);
    if (success) {
      setPostModalVisible(false);
      setPostText('');
      setSelectedMedia(null);
      Alert.alert('Success', 'Post created successfully!');
    } else {
      Alert.alert('Post not saved', 'Your post could not be published. Please try again.');
    }
  };

  // Role changes are privileged: always confirm, with a stronger warning
  // when granting (or removing) ADMIN access.
  const handleRoleChangeRequest = (type: string) => {
    if (!selectedUser || selectedUser.type === type) return;
    const user = selectedUser;
    const warning = type === 'ADMIN'
      ? `\n\n⚠️ ADMIN gives ${user.name} full admin access, including user management and student locations.`
      : user.type === 'ADMIN'
        ? `\n\n⚠️ ${user.name} will lose full admin access.`
        : '';
    Alert.alert(
      'Change user type?',
      `Change ${user.name} from ${user.type} to ${type}?${warning}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: type === 'ADMIN' ? 'Make ADMIN' : 'Change type',
          style: type === 'ADMIN' || user.type === 'ADMIN' ? 'destructive' : 'default',
          onPress: () => {
            void handleChangeUserType(user.id, user.name, type)
              .then((confirmed) => { if (confirmed) setUserTypeModalVisible(false); });
          },
        },
      ],
    );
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

  const handleAddComment = async () => {
    if (!hasAdminAccess || !selectedPost || !session?.user.id) return;
    const commentText = newComment;
    const saved = await addComment(selectedPost.id, commentText, session.user.id);
    if (saved) {
      setNewComment(current => current === commentText ? '' : current);
    } else {
      Alert.alert('Comment not saved', 'Please try again. Your draft is still available.');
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

  const filteredUsers = users
    .filter(u => !userTypeFilter || u.type === userTypeFilter)
    .filter(u => {
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase().trim();
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.reg_no.toString().includes(q);
    });

  const renderHomeContent = () => (
    <ScrollView style={styles.scrollContent} contentContainerStyle={{ paddingTop: HOME_TOP_PADDING, paddingBottom: GLASS_TAB_BAR_SPACE }} keyboardShouldPersistTaps="handled">
      <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>Admin Home</Text>

      <View style={styles.sectionSwitch}>
        {(['overview', 'users'] as const).map((section) => (
          <TouchableOpacity
            key={section}
            onPress={() => setHomeSection(section)}
            style={[styles.sectionBtn, homeSection === section && styles.sectionBtnActive]}
            accessibilityRole="button"
            accessibilityState={{ selected: homeSection === section }}
            accessibilityLabel={section === 'overview' ? 'Show overview' : 'Show users'}
          >
            <Text style={[styles.sectionText, homeSection === section && styles.sectionTextActive]}>
              {section === 'overview' ? 'Overview' : 'Users'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {homeSection === 'overview' ? (
        <AdminOverview
          onOpenSos={() => router.push('/admin/location')}
          onOpenAnnouncements={() => setActiveTab('logs')}
          onOpenMessages={() => router.push('/admin/message')}
          onOpenReports={() => router.push('/admin/admin-setting')}
        />
      ) : (
      <>
      <View style={styles.searchContainer}>
        <TextInput
          value={searchQuery}
          onChangeText={(text) => setSearchQuery(stripSearchControlChars(text))}
          placeholder="Search users..."
          placeholderTextColor="#888"
          style={[styles.searchInput, searchQuery.length > 0 && { paddingRight: 88 }]}
          maxLength={INPUT_LIMITS.search}
          returnKeyType="search"
          accessibilityLabel="Search users"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} style={styles.clearBtn} accessibilityRole="button" accessibilityLabel="Clear search">
            <Text style={styles.clearBtnText} numberOfLines={1}>Clear</Text>
          </TouchableOpacity>
        )}
      </View>

      <AdminStatsRow
        stats={stats}
        userTypeFilter={userTypeFilter}
        onFilterPress={setUserTypeFilter}
      />

      {loadingUsers ? (
        <Text style={styles.infoText}>Loading users...</Text>
      ) : filteredUsers.length === 0 ? (
        <Text style={styles.infoText}>No users found</Text>
      ) : (
        filteredUsers.slice(0, visibleUserCount).map(user => (
          <AdminUserCard
            key={user.id}
            user={user}
            onChangeTypePress={(u) => { setSelectedUser(u); setUserTypeModalVisible(true); }}
            onRemoveAuthenticatorPress={handleRemoveAuthenticator}
            removingAuthenticator={removingAuthenticatorId === user.id}
          />
        ))
      )}
      {filteredUsers.length > visibleUserCount && (
        <TouchableOpacity onPress={() => setVisibleUserCount((c) => c + 30)} accessibilityRole="button" accessibilityLabel="Load more users" style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={styles.infoText}>Load more users ({filteredUsers.length - visibleUserCount} remaining)</Text>
        </TouchableOpacity>
      )}
      </>
      )}
    </ScrollView>
  );

  const renderCommunityContent = () => (
    <View style={{ flex: 1 }}>
      <View style={styles.communityHeader}>
        <Text style={styles.communityTitle} numberOfLines={1} adjustsFontSizeToFit>Community</Text>
        <TouchableOpacity onPress={() => setPostModalVisible(true)} style={styles.addPostBtn} accessibilityRole="button" accessibilityLabel="Create post">
          <Ionicons name="add" size={28} color="#7452C2" />
        </TouchableOpacity>
      </View>

      <FlatList
        data={posts}
        keyExtractor={item => item.id}
        renderItem={({ item }) => (
          <CommunityPostCard
            post={item}
            onCommentsPress={handleOpenComments}
            onDeletePress={handleDeletePost}
          />
        )}
        refreshing={loadingPosts}
        onRefresh={() => { void fetchPosts(); }}
        onEndReached={loadMorePosts}
        onEndReachedThreshold={0.5}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: GLASS_TAB_BAR_SPACE }}
        ListEmptyComponent={(
          <Text style={styles.infoText}>{loadingPosts ? 'Loading posts...' : 'No posts yet'}</Text>
        )}
      />
    </View>
  );

  if (!hasAdminAccess) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.infoText}>
          {session?.user.id && checkingAdmin ? 'Checking admin access...' : 'Admin access required.'}
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <BlurTargetView ref={blurTargetRef} style={styles.content}>
        <SmoothFadeIn key={activeTab} style={{ width: '100%' }}>
        {activeTab === 'home' && renderHomeContent()}
        {activeTab === 'BuddyConnect' && renderCommunityContent()}
        {activeTab === 'logs' && (
          <ScrollView style={styles.scrollContent} contentContainerStyle={{ paddingTop: HOME_TOP_PADDING, paddingBottom: GLASS_TAB_BAR_SPACE }} keyboardShouldPersistTaps="handled">
            <ActivityLogs />
            <NotificationSender onSend={handleSendNotification} isSending={sendingNotification} />
            <AnnouncementManager expertId={session?.user.id} />
          </ScrollView>
        )}
        </SmoothFadeIn>
      </BlurTargetView>

      <GlassTabBar
        blurTarget={blurTargetRef}
        items={[
          { key: 'home', label: 'Home', icon: 'home', active: activeTab === 'home', onPress: () => setActiveTab('home') },
          { key: 'community', label: 'Community', icon: 'people', active: activeTab === 'BuddyConnect', onPress: () => setActiveTab('BuddyConnect') },
          { key: 'logs', label: 'Logs', icon: 'list', active: activeTab === 'logs', onPress: () => setActiveTab('logs') },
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

      <UserTypeModal
        visible={userTypeModalVisible}
        user={selectedUser}
        changingType={changingType}
        onClose={() => setUserTypeModalVisible(false)}
        onTypeSelect={handleRoleChangeRequest}
      />

      <PostModal
        visible={postModalVisible}
        postText={postText}
        selectedMedia={selectedMedia}
        isPosting={isPosting}
        onClose={() => setPostModalVisible(false)}
        onPostTextChange={setPostText}
        onPickMedia={handlePickMedia}
        onRemoveMedia={() => setSelectedMedia(null)}
        onSubmit={handleCreatePost}
      />

      <CommentsModal
        visible={commentsModalVisible}
        post={selectedPost}
        comments={comments}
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
  container: { flex: 1, backgroundColor: '#F7F2FC' },
  content: { flex: 1 },
  scrollContent: { flex: 1, padding: 16 },
  title: { color: '#7452C2', fontSize: 28, fontWeight: 'bold', marginBottom: 16, textAlign: 'center' },
  sectionSwitch: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  sectionBtn: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: '#EFE6FA' },
  sectionBtnActive: { backgroundColor: '#7452C2' },
  sectionText: { color: '#5C389E', fontWeight: '700', fontSize: 16 },
  sectionTextActive: { color: '#FFFFFF' },
  searchContainer: { marginBottom: 16 },
  searchInput: { backgroundColor: '#FBF8FE', color: '#35215E', padding: 14, minHeight: 52, borderRadius: 12, fontSize: 16, borderWidth: 1, borderColor: '#E2D5F0' },
  clearBtn: { position: 'absolute', right: 8, top: 4, minHeight: 44, justifyContent: 'center', backgroundColor: '#C94F6D', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  clearBtnText: { color: 'white', fontSize: 12, fontWeight: 'bold' },
  infoText: { color: '#888', textAlign: 'center', marginTop: 40, paddingHorizontal: 20 },
  communityHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: COMMUNITY_TOP_PADDING, paddingBottom: 15 },
  addPostBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  communityTitle: { flex: 1, minWidth: 0, fontSize: 24, fontWeight: 'bold', color: '#7452C2' },
});
