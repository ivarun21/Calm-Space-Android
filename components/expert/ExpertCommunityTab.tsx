import React, { useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, Image, StyleSheet, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { profilePics } from '@/constants/ProfilePhotos';
import { formatRelativeTime } from '@/lib/utils';

const CommunityPost = ({ item, onDeletePost, onOpenComments }: { item: any; onDeletePost: (post: any) => void; onOpenComments: (post: any) => void }) => {
  const [failedMediaUri, setFailedMediaUri] = useState<string | null>(null);
  const mediaFailed = !!item.media_url && failedMediaUri === item.media_url;
  return (
    <View style={styles.postCard}>
      <View style={styles.postHeader}>
        <Image source={profilePics[item.profilePicIndex ?? 0] ?? profilePics[0]} style={styles.avatar} accessible={false} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.username} numberOfLines={1}>{item.username}</Text>
          <Text style={styles.userLabel} numberOfLines={1}>{item.userLabel}</Text>
          <Text style={styles.time} numberOfLines={1}>{formatRelativeTime(item.created_at)}</Text>
        </View>
        <TouchableOpacity
          onPress={() => onDeletePost(item)}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel={`Delete post by ${item.username}`}
        >
          <Ionicons name="trash" size={20} color={Colors.error} />
        </TouchableOpacity>
      </View>

      {!!item.content && <Text style={styles.content}>{item.content}</Text>}

      {!!item.media_url && !mediaFailed && (
        <Image
          source={{ uri: item.media_url }}
          style={styles.media}
          resizeMode="cover"
          onError={() => setFailedMediaUri(item.media_url)}
          accessibilityLabel="Post image"
        />
      )}
      {!!item.media_url && mediaFailed && (
        <View style={styles.mediaFallback} accessibilityLabel="Post image could not be loaded">
          <Ionicons name="image-outline" size={40} color={Colors.textSecondary} />
          <Text style={styles.mediaFallbackText}>Image unavailable</Text>
        </View>
      )}

      <TouchableOpacity
        style={styles.commentButton}
        onPress={() => onOpenComments(item)}
        accessibilityRole="button"
        accessibilityLabel={`View comments on post by ${item.username}`}
      >
        <Ionicons name="chatbubble-outline" size={16} color={Colors.primary} />
        <Text style={styles.commentText}>Comments</Text>
      </TouchableOpacity>
    </View>
  );
};

interface ExpertCommunityTabProps {
  posts: any[];
  loadingPosts: boolean;
  onAddPost: () => void;
  onDeletePost: (post: any) => void;
  onOpenComments: (post: any) => void;
}

export const ExpertCommunityTab = ({
  posts,
  loadingPosts,
  onAddPost,
  onDeletePost,
  onOpenComments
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
        keyExtractor={(item, index) => String(item.id ?? index)}
        renderItem={({ item }) => (
          <CommunityPost item={item} onDeletePost={onDeletePost} onOpenComments={onOpenComments} />
        )}
        contentContainerStyle={{ paddingBottom: 16 + insets.bottom, flexGrow: 1 }}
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
  mediaFallback: { width: '100%', aspectRatio: 16 / 10, maxHeight: 320, borderRadius: 10, marginBottom: 10, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center' },
  mediaFallbackText: { color: Colors.textSecondary, marginTop: 8, fontSize: 14 },
  commentButton: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: Colors.background, borderRadius: 8, alignSelf: 'flex-start' },
  commentText: { marginLeft: 5, color: Colors.primary, fontSize: 14, fontWeight: '600' },
  emptyWrap: { alignItems: 'center', marginTop: 50, gap: 10 },
  emptyText: { textAlign: 'center', marginTop: 50, color: Colors.textSecondary, paddingHorizontal: 20 }
});
