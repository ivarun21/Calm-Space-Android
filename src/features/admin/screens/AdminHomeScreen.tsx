import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, SafeAreaView, StatusBar, View, Text, TextInput, TouchableOpacity, ScrollView, FlatList, StyleSheet, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { isVerifiedAdminAccount } from '@/lib/adminAccountSafety';
import { pickMediaFromGallery } from '@/lib/utils';
import { useAdminUsers } from '@/hooks/admin/useAdminUsers';
import { useAdminCommunity } from '@/hooks/admin/useAdminCommunity';
import { AdminStatsRow } from '@/components/admin/AdminStatsRow';
import { AdminUserCard } from '@/components/admin/AdminUserCard';
import { CommunityPostCard } from '@/components/admin/CommunityPostCard';
import { UserTypeModal } from '@/components/admin/modals/UserTypeModal';
import { PostModal } from '@/components/admin/modals/PostModal';
import { CommentsModal } from '@/components/admin/modals/CommentsModal';
import { AdminUser } from '@/types/Admin';
import { CommunityPost } from '@/types/Community';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { isValidAdminCommunityPost } from '@/lib/adminCommunitySafety';


// SafeAreaView gives no top inset on Android; grow the existing offsets past the status bar.
const HOME_TOP_PADDING = Math.max(16, (StatusBar.currentHeight ?? 0) + 20);
const COMMUNITY_TOP_PADDING = Math.max(20, (StatusBar.currentHeight ?? 0) + 20);

export default function AdminHome() {
  const router = useRouter();
  const { session } = useAuth();
  const { data: adminProfile, isLoading: checkingAdmin } = useProfile(session?.user.id);
  const hasAdminAccess = isVerifiedAdminAccount(session?.user.id, session?.user.id, adminProfile);
  const [activeTab, setActiveTab] = useState<'home' | 'BuddyConnect'>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [userTypeFilter, setUserTypeFilter] = useState<string | null>(null);

  // Hooks
  const { users, loadingUsers, stats, changingType, handleChangeUserType } = useAdminUsers(activeTab);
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
    <ScrollView style={styles.scrollContent} contentContainerStyle={{ paddingTop: HOME_TOP_PADDING, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
      <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>Admin Home</Text>

      <View style={styles.searchContainer}>
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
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
          />
        ))
      )}
      {filteredUsers.length > visibleUserCount && (
        <TouchableOpacity onPress={() => setVisibleUserCount((c) => c + 30)} accessibilityRole="button" accessibilityLabel="Load more users" style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={styles.infoText}>Load more users ({filteredUsers.length - visibleUserCount} remaining)</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );

  const renderCommunityContent = () => (
    <View style={{ flex: 1 }}>
      <View style={styles.communityHeader}>
        <Text style={styles.communityTitle} numberOfLines={1} adjustsFontSizeToFit>Community</Text>
        <TouchableOpacity onPress={() => setPostModalVisible(true)} style={styles.addPostBtn} accessibilityRole="button" accessibilityLabel="Create post">
          <Ionicons name="add" size={28} color="#EC407A" />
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
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}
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
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={styles.content}>
        {activeTab === 'home' && renderHomeContent()}
        {activeTab === 'BuddyConnect' && renderCommunityContent()}
      </View>

      <View style={styles.tabBar}>
        <TabItem icon="🏠" label="Home" active={activeTab === 'home'} onPress={() => setActiveTab('home')} />
        <TabItem icon="⚙️" label="Settings" active={false} onPress={() => router.push('/admin/admin-setting')} />
        <TabItem icon="👥" label="Community" active={activeTab === 'BuddyConnect'} onPress={() => setActiveTab('BuddyConnect')} />
      </View>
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

interface TabItemProps {
  icon: string;
  label: string;
  active: boolean;
  onPress: () => void;
}

const TabItem: React.FC<TabItemProps> = ({ icon, label, active, onPress }) => (
  <TouchableOpacity style={styles.tabItem} onPress={onPress} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: active }}>
    <Text style={[styles.tabIcon, active && styles.activeTabIcon]}>{icon}</Text>
    <Text style={[styles.tabLabel, active && styles.activeTabLabel]} numberOfLines={1}>{label}</Text>
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'black' },
  content: { flex: 1 },
  scrollContent: { flex: 1, padding: 16 },
  title: { color: '#EC407A', fontSize: 28, fontWeight: 'bold', marginBottom: 16, textAlign: 'center' },
  searchContainer: { marginBottom: 16 },
  searchInput: { backgroundColor: '#FFFFFF', color: '#2E1B3D', padding: 14, minHeight: 52, borderRadius: 12, fontSize: 16, borderWidth: 1, borderColor: '#E1BEE7' },
  clearBtn: { position: 'absolute', right: 8, top: 4, minHeight: 44, justifyContent: 'center', backgroundColor: '#e74c3c', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  clearBtnText: { color: 'white', fontSize: 12, fontWeight: 'bold' },
  infoText: { color: '#888', textAlign: 'center', marginTop: 40, paddingHorizontal: 20 },
  communityHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: COMMUNITY_TOP_PADDING, paddingBottom: 15 },
  addPostBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  communityTitle: { flex: 1, minWidth: 0, fontSize: 24, fontWeight: 'bold', color: '#EC407A' },
  tabBar: { flexDirection: 'row', backgroundColor: '#4A148C', borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingVertical: 15, paddingBottom: 25 },
  tabItem: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 4 },
  tabIcon: { fontSize: 24, marginBottom: 4, color: 'white' },
  activeTabIcon: { color: '#EC407A' },
  tabLabel: { fontSize: 12, color: 'white', fontWeight: '500' },
  activeTabLabel: { color: '#EC407A', fontWeight: 'bold' },
});
