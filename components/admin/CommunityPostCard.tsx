import React, { useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CommunityPost } from '@/types/Community';
import { formatRelativeTime } from '@/lib/utils';
import { profilePics } from '@/constants/ProfilePhotos';

interface CommunityPostCardProps {
  post: CommunityPost;
  onCommentsPress: (post: CommunityPost) => void;
  onDeletePress: (post: CommunityPost) => void;
}

export const CommunityPostCard: React.FC<CommunityPostCardProps> = ({
  post,
  onCommentsPress,
  onDeletePress
}) => {
  // Broken/expired media URLs fall back to a placeholder instead of a blank box.
  const [failedMediaUri, setFailedMediaUri] = useState<string | null>(null);
  const mediaFailed = !!post.media_url && failedMediaUri === post.media_url;
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Image
          source={profilePics[post.author_profile_pic ?? 0] ?? profilePics[0]}
          style={styles.avatar}
          accessible={false}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.username} numberOfLines={1}>{post.author_username}</Text>
          <Text style={styles.time} numberOfLines={1}>{formatRelativeTime(post.created_at)}</Text>
        </View>
        <TouchableOpacity
          onPress={() => onDeletePress(post)}
          style={styles.deleteBtn}
          accessibilityRole="button"
          accessibilityLabel={`Delete post by ${post.author_username}`}
        >
          <Ionicons name="trash-outline" size={20} color="#e74c3c" />
        </TouchableOpacity>
      </View>

      {post.content && (
        <Text style={styles.content}>{post.content}</Text>
      )}

      {post.media_url && (
        <View style={styles.mediaContainer}>
          {post.media_type === 'image' && !mediaFailed ? (
            <Image
              source={{ uri: post.media_url }}
              style={styles.media}
              resizeMode="cover"
              onError={() => setFailedMediaUri(post.media_url ?? null)}
              accessibilityLabel="Post image"
            />
          ) : post.media_type === 'image' ? (
            <View style={styles.videoPlaceholder} accessibilityLabel="Post image could not be loaded">
              <Ionicons name="image-outline" size={48} color="white" />
              <Text style={styles.videoText}>Image unavailable</Text>
            </View>
          ) : (
            <View style={styles.videoPlaceholder}>
              <Ionicons name="videocam" size={48} color="white" />
              <Text style={styles.videoText}>Video</Text>
            </View>
          )}
        </View>
      )}

      <TouchableOpacity
        style={styles.commentsBtn}
        onPress={() => onCommentsPress(post)}
        accessibilityRole="button"
        accessibilityLabel={`View comments on post by ${post.author_username}`}
      >
        <Ionicons name="chatbubble-outline" size={16} color="#EC407A" />
        <Text style={styles.commentsText}>Comments</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#222',
    margin: 10,
    borderRadius: 15,
    padding: 15,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 10,
    borderWidth: 2,
    borderColor: '#EC407A',
  },
  username: {
    fontSize: 14,
    fontWeight: 'bold',
    color: 'white',
  },
  time: {
    fontSize: 12,
    color: '#888',
  },
  deleteBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  content: {
    fontSize: 16,
    color: 'white',
    marginBottom: 10,
    lineHeight: 22,
  },
  mediaContainer: {
    marginBottom: 10,
  },
  media: {
    width: '100%',
    aspectRatio: 16 / 10,
    maxHeight: 320,
    borderRadius: 10,
  },
  videoPlaceholder: {
    width: '100%',
    aspectRatio: 16 / 10,
    maxHeight: 320,
    backgroundColor: '#000',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoText: {
    color: 'white',
    marginTop: 10,
    fontSize: 14,
  },
  commentsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#111',
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginTop: 5,
  },
  commentsText: {
    marginLeft: 5,
    color: '#EC407A',
    fontSize: 14,
    fontWeight: '600',
  },
});
