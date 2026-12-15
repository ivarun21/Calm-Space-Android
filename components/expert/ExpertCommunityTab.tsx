import React, { useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Image, StyleSheet, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { profilePics } from '@/constants/ProfilePhotos';
import { formatRelativeTime } from '@/lib/utils';
import type { CommunityPost as CommunityPostType } from '@/types/Community';
import { CommunityVideoPlayer } from '@/components/community/CommunityVideoPlayer';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';

const CommunityPost = ({ item, isOwnPost, onDeletePost, onOpenComments, onOpenPostMenu }: {
  item: CommunityPostType;
  isOwnPost: boolean;
  onDeletePost: (post: CommunityPostType) => void;
  onOpenComments: (post: CommunityPostType) => void;
  onOpenPostMenu: (post: CommunityPostType) => void;
  onEndReached?: () => void;
}) => {
  const [failedMediaUri, setFailedMediaUri] = useState<string | null>(null);
  const mediaFailed = !!item.media_url && failedMediaUri === item.media_url;
  const isVideo = item.media_type === 'video' ||
    (!item.media_type && /\.(mp4|mov|webm)(\?|$)/i.test(item.media_url ?? ''));
  const authorName = item.author_name || item.author_username || 'User';
  return (
    <View style={styles.postCard}>
      <View style={styles.postHeader}>
        <Image source={profilePics[item.author_profile_pic ?? 0] ?? profilePics[0]} style={styles.avatar} accessible={false} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.username} numberOfLines={1}>{authorName}</Text>
          <Text style={styles.userLabel} numberOfLines={1}>{item.author_type}</Text>
          <Text style={styles.time} numberOfLines={1}>{formatRelativeTime(item.created_at)}</Text>
        </View>
        {isOwnPost ? (
          <TouchableOpacity
            onPress={() => onDeletePost(item)}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel="Delete your post"
          >
            <Ionicons name="trash" size={20} color={Colors.error} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => onOpenPostMenu(item)}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel={`Report or block ${authorName}`}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={Colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      {!!item.content && <Text style={styles.content}>{item.content}</Text>}

      {!!item.media_url && isVideo && (
        <CommunityVideoPlayer uri={item.media_url} style={styles.video} />
      )}
      {!!item.media_url && !isVideo && !mediaFailed && (
        <Image
          source={{ uri: item.media_url }}
          style={styles.media}
          resizeMode="cover"
          onError={() => setFailedMediaUri(item.media_url)}
          accessibilityLabel="Post image"
        />
      )}
      {!!item.media_url && !isVideo && mediaFailed && (
        <View style={styles.mediaFallback} accessibilityLabel="Post image could not be loaded">
          <Ionicons name="image-outline" size={40} color={Colors.textSecondary} />
          <Text style={styles.mediaFallbackText}>Image unavailable</Text>
        </View>
      )}

      <TouchableOpacity
        style={styles.commentButton}
        onPress={() => onOpenComments(item)}
        accessibilityRole="button"
        accessibilityLabel={`View comments on post by ${authorName}`}
      >
        <Ionicons name="chatbubble-outline" size={16} color={Colors.primary} />
        <Text style={styles.commentText}>Comments</Text>
      </TouchableOpacity>
    </View>
  );
};

interface ExpertCommunityTabProps {
  posts: CommunityPostType[];
  loadingPosts: boolean;
  currentUserId: string | null;
  onAddPost: () => void;
  onDeletePost: (post: CommunityPostType) => void;
  onOpenComments: (post: CommunityPostType) => void;
  onOpenPostMenu: (post: CommunityPostType) => void;
  onEndReached?: () => void;
}

export const ExpertCommunityTab = ({
  posts,
  loadingPosts,
  currentUserId,
  onAddPost,
  onDeletePost,
  onOpenComments,
  onOpenPostMenu,
  onEndReached
}: ExpertCommunityTabProps) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      <View style={[styles.header, { paddingTop: Math.max(50, insets.top + 15) }]}>
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Expert Community</Text>
        <TouchableOpacity
          style={styles.addButton}
          onPress={onAddPost}
          accessibilityRole="button"
          accessibilityLabel="Create post"
        >
          <Ionicons name="add" size={28} color={Colors.white} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={posts}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        keyExtractor={(item, index) => String(item.id ?? index)}
        renderItem={({ item }) => (
          <CommunityPost
            item={item}
            isOwnPost={Boolean(currentUserId) && item.author_id === currentUserId}
            onDeletePost={onDeletePost}
            onOpenComments={onOpenComments}
            onOpenPostMenu={onOpenPostMenu}
          />
        )}
        contentContainerStyle={{ paddingBottom: GLASS_TAB_BAR_SPACE + insets.bottom, flexGrow: 1 }}
        ListEmptyComponent={
          loadingPosts ? (
            <View style={styles.emptyWrap}>
              <ActivityIndicator color={Colors.primary} accessibilityLabel="Loading posts" />
              <Text style={styles.emptyText}>Loading...</Text>
            </View>
          ) : (
            <Text style={styles.emptyText}>No posts yet</Text>
          )
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 50, paddingBottom: 15, backgroundColor: Colors.primary },
  headerTitle: { fontSize: 24, fontWeight: 'bold', color: Colors.white, flex: 1, minWidth: 0, marginRight: 8 },
  addButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', padding: 8 },
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  postCard: { backgroundColor: Colors.surface, margin: 10, borderRadius: 15, padding: 15, elevation: 3 },
  postHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, marginRight: 10, borderWidth: 2, borderColor: Colors.primary },
  username: { fontSize: 14, fontWeight: 'bold', color: Colors.text },
  userLabel: { fontSize: 11, color: Colors.primary, fontWeight: '600' },
  time: { fontSize: 12, color: Colors.textSecondary },
  content: { fontSize: 16, color: Colors.text, marginBottom: 10 },
  media: { width: '100%', aspectRatio: 16 / 10, maxHeight: 320, borderRadius: 10, marginBottom: 10 },
  video: { aspectRatio: 16 / 10, height: undefined, maxHeight: 320, marginBottom: 10 },
  mediaFallback: { width: '100%', aspectRatio: 16 / 10, maxHeight: 320, borderRadius: 10, marginBottom: 10, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center' },
  mediaFallbackText: { color: Colors.textSecondary, marginTop: 8, fontSize: 14 },
  commentButton: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: Colors.background, borderRadius: 8, alignSelf: 'flex-start' },
  commentText: { marginLeft: 5, color: Colors.primary, fontSize: 14, fontWeight: '600' },
  emptyWrap: { alignItems: 'center', marginTop: 50, gap: 10 },
  emptyText: { textAlign: 'center', marginTop: 50, color: Colors.textSecondary, paddingHorizontal: 20 }
});
