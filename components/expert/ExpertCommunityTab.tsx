import React, { useEffect, useState } from 'react';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { View, Text, FlatList, TouchableOpacity, Image, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { profilePics } from '@/constants/ProfilePhotos';
import type { CommunityPost as CommunityPostType } from '@/types/Community';
import { SignedCommunityImage, SignedCommunityVideo } from '@/components/community/SignedCommunityMedia';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { authorRoleLabel } from '@/lib/expertCommunityAuthor';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { AutoRetry } from '@/components/AutoRetry';

const CommunityPost = React.memo(({ item, isOwnPost, onDeletePost, onOpenComments, onOpenPostMenu, onOpenAuthor }: {
  item: CommunityPostType;
  isOwnPost: boolean;
  onDeletePost: (post: CommunityPostType) => void;
  onOpenComments: (post: CommunityPostType) => void;
  onOpenPostMenu: (post: CommunityPostType) => void;
  onOpenAuthor: (post: CommunityPostType) => void;
  onEndReached?: () => void;
}) => {
  const [failedMediaUri, setFailedMediaUri] = useState<string | null>(null);
  const mediaFailed = !!item.media_url && failedMediaUri === item.media_url;
  const isVideo = item.media_type === 'video' ||
    (!item.media_type && /\.(mp4|mov|webm)(\?|$)/i.test(item.media_url ?? ''));
  // Expert community shows who posted: name, user type and date/time.
  // Student/peer community stays anonymous.
  const when = new Date(item.created_at);
  const dateTime = Number.isNaN(when.getTime()) ? '' :
    `${when.toLocaleDateString()} • ${when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  return (
    <View style={styles.postCard}>
      <View style={styles.postHeader}>
        <TouchableOpacity
          style={styles.authorPress}
          onPress={() => onOpenAuthor(item)}
          accessibilityRole="button"
          accessibilityLabel={`View profile of ${item.author_name || 'this user'}`}
        >
          <Image fadeDuration={0} source={profilePics[item.author_profile_pic ?? 0] ?? profilePics[0]} style={styles.avatar} accessible={false} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.authorName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{item.author_name || 'User'}</Text>
            <Text style={[styles.time, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              {authorRoleLabel(item.author_type)}{dateTime ? ` • ${dateTime}` : ''}
            </Text>
          </View>
        </TouchableOpacity>
        {item.pending ? null : isOwnPost ? (
          <TouchableOpacity
            onPress={() => onDeletePost(item)}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel="Delete your post"
          >
            <Ionicons name="trash" size={20} color={'#C94F6D'} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => onOpenPostMenu(item)}
            style={styles.iconBtn}
            accessibilityRole="button"
            accessibilityLabel="Post options"
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={'#4B4560'} />
          </TouchableOpacity>
        )}
      </View>

      {!!item.pending && <Text style={[styles.pendingChip, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Posting...</Text>}
      {!!item.content && <Text style={styles.content}>{item.content}</Text>}

      {!!item.media_url && isVideo && (
        <SignedCommunityVideo uri={item.media_url} style={styles.video} />
      )}
      {!!item.media_url && !isVideo && !mediaFailed && (
        <SignedCommunityImage
          uri={item.media_url}
          style={styles.media}
          onError={() => setFailedMediaUri(item.media_url)}
        />
      )}
      {!!item.media_url && !isVideo && mediaFailed && (
        <View style={styles.mediaFallback} accessibilityLabel="Post image could not be loaded">
          <Ionicons name="image-outline" size={40} color={'#4B4560'} />
          <Text style={[styles.mediaFallbackText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Image unavailable</Text>
        </View>
      )}

      <TouchableOpacity
        style={styles.commentButton}
        onPress={() => onOpenComments(item)}
        accessibilityRole="button"
        accessibilityLabel="View comments on this post"
      >
        <Ionicons name="chatbubble-outline" size={16} color={'#5B4BC4'} />
        <Text style={[styles.commentText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Comments</Text>
      </TouchableOpacity>
    </View>
  );
});
CommunityPost.displayName = 'CommunityPost';

interface ExpertCommunityTabProps {
  posts: CommunityPostType[];
  loadingPosts: boolean;
  postsError?: boolean;
  onRetryPosts?: () => void;
  currentUserId: string | null;
  onAddPost: () => void;
  onDeletePost: (post: CommunityPostType) => void;
  onOpenComments: (post: CommunityPostType) => void;
  onOpenPostMenu: (post: CommunityPostType) => void;
  onOpenAuthor: (post: CommunityPostType) => void;
  onEndReached?: () => void;
  // KeepAlive tab peeche pada rehta hai: poll/realtime sirf
  // active tab par chalega.
  active?: boolean;
}

export const ExpertCommunityTab = ({
  posts,
  loadingPosts,
  postsError,
  onRetryPosts,
  currentUserId,
  onAddPost,
  onDeletePost,
  onOpenComments,
  onOpenPostMenu,
  onOpenAuthor,
  onEndReached,
  active = true
}: ExpertCommunityTabProps) => {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  // New/edited/deleted posts from anyone refresh this feed live,
  // same debounced invalidate the student community uses.
  useEffect(() => {
    if (!currentUserId || !active) return;
    const viewerId = currentUserId;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const stopRealtime = subscribeWithResubscribe(
      () => supabase
        .channel(uniqueChannelName('expert_community_posts_' + viewerId))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'community_post' },
          () => {
            if (refreshTimer) clearTimeout(refreshTimer);
            refreshTimer = setTimeout(() => {
              void queryClient.invalidateQueries({ queryKey: ['community_posts', viewerId] });
            }, 800);
          }),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        // Reconnect par beech ke post changes ke liye ek baar refresh.
        if (status === 'SUBSCRIBED') {
          void queryClient.invalidateQueries({ queryKey: ['community_posts', viewerId] });
        }
      },
    );
    // Realtime kabhi band/miss ho jaye to bhi nayi post apne aap
    // aa jaye: tab khula ho tab har 45 second me ek baar peeche
    // se refresh, user ko kuch dabana nahi padta.
    const pollTimer = setInterval(() => {
      void queryClient.invalidateQueries({ queryKey: ['community_posts', viewerId] });
    }, 45_000);
    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      clearInterval(pollTimer);
      stopRealtime();
    };
  }, [currentUserId, queryClient, active]);
  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <ScreenHeader
        title="Expert Community"
        icon="people-outline"
        right={(
          <TouchableOpacity
            style={styles.addButton}
            onPress={onAddPost}
            accessibilityRole="button"
            accessibilityLabel="Create post"
          >
            <Ionicons name="add" size={28} color={'#5B4BC4'} />
          </TouchableOpacity>
        )}
      />

      <FlatList updateCellsBatchingPeriod={16}
        data={posts}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        keyExtractor={(item, index) => String(item.id ?? index)}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={7}
        removeClippedSubviews
        renderItem={({ item }) => (
          <CommunityPost
            item={item}
            isOwnPost={Boolean(currentUserId) && item.author_id === currentUserId}
            onDeletePost={onDeletePost}
            onOpenComments={onOpenComments}
            onOpenPostMenu={onOpenPostMenu}
            onOpenAuthor={onOpenAuthor}
          />
        )}
        contentContainerStyle={{ paddingBottom: GLASS_TAB_BAR_SPACE + insets.bottom, flexGrow: 1 }}
        ListHeaderComponent={postsError && posts.length > 0 ? (
          <View style={styles.errorWrap}>
            <Text style={styles.errorText}>Posts could not be refreshed.</Text>
            <AutoRetry onRetry={onRetryPosts} />
          </View>
        ) : undefined}
        ListEmptyComponent={
          loadingPosts ? (
            <View />
          ) : postsError ? (
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyText}>Could not load posts. Check your connection and try again.</Text>
              <AutoRetry onRetry={onRetryPosts} />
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 50, paddingBottom: 15, backgroundColor: 'transparent' },
  headerTitle: { fontSize: 20, fontWeight: 'bold', color: '#171233', flex: 1, minWidth: 0, marginRight: 8 },
  addButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#EFE9FB', alignItems: 'center', justifyContent: 'center' },
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  postCard: { backgroundColor: '#F7F0FE', marginHorizontal: 16, marginTop: 12, borderRadius: 24, padding: 16, elevation: 2, borderWidth: 1, borderColor: '#D9CFF5', shadowColor: '#8B7AC8', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.12, shadowRadius: 6 },
  postHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  authorPress: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 44, minWidth: 0 },
  authorName: { fontSize: 15, fontWeight: 'bold', color: '#171233' },
  avatar: { width: 40, height: 40, borderRadius: 24, marginRight: 10, borderWidth: 2, borderColor: '#5B4BC4' },
  time: { fontSize: 12, color: '#4B4560' },
  content: { fontSize: 15, color: '#171233', lineHeight: 21, marginBottom: 12 },
  pendingChip: { alignSelf: 'flex-start', backgroundColor: '#FBDCE6', color: '#9D174D', fontSize: 12, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden', marginBottom: 8 },
  media: { width: '78%', aspectRatio: 1, alignSelf: 'center', borderRadius: 20, marginBottom: 10, backgroundColor: '#EFE9FB' },
  video: { aspectRatio: 16 / 10, height: undefined, maxHeight: 320, marginBottom: 10 },
  mediaFallback: { width: '78%', aspectRatio: 1, alignSelf: 'center', borderRadius: 20, marginBottom: 10, backgroundColor: '#EFE9FB', alignItems: 'center', justifyContent: 'center' },
  mediaFallbackText: { color: '#4B4560', marginTop: 8, fontSize: 14 },
  commentButton: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#EFE9FB', borderRadius: 999, alignSelf: 'flex-start' },
  commentText: { marginLeft: 5, color: '#5B4BC4', fontSize: 14, fontWeight: '600' },
  emptyWrap: { alignItems: 'center', marginTop: 50, gap: 10 },
  emptyText: { textAlign: 'center', marginTop: 50, color: '#4B4560', paddingHorizontal: 20 },
  errorWrap: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 16, marginTop: 12, padding: 12, borderRadius: 20, backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#D9CFF5' },
  errorText: { flex: 1, color: '#4B4560', fontSize: 14 },
  retryButton: { minHeight: 44, minWidth: 72, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, backgroundColor: '#5B4BC4' },
  retryText: { color: '#FFFFFF', fontWeight: '600' }
});
