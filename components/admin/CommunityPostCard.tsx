import React, { useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CommunityPost } from '@/types/Community';
import { formatRelativeTime } from '@/lib/utils';
import { profilePics } from '@/constants/ProfilePhotos';
import { SignedCommunityImage, SignedCommunityVideo } from '@/components/community/SignedCommunityMedia';

interface CommunityPostCardProps {
  post: CommunityPost;
  onCommentsPress: (post: CommunityPost) => void;
  onDeletePress: (post: CommunityPost) => void;
  /** Expert community jaisa: author tap par detail popup. */
  onAuthorPress?: (post: CommunityPost) => void;
  onMessagePress?: (post: CommunityPost) => void;
  blocked?: boolean;
  onToggleBlockPress?: (post: CommunityPost) => void;
  /** Signed-in user: their own post gets no Message/Block actions. */
  currentUserId?: string | null;
}

export const CommunityPostCard: React.FC<CommunityPostCardProps> = React.memo(({
  post,
  onCommentsPress,
  onDeletePress,
  onAuthorPress,
  onMessagePress,
  blocked,
  onToggleBlockPress,
  currentUserId,
}) => {
  const isOwnPost = Boolean(currentUserId) && post.author_id === currentUserId;
  const [menuOpen, setMenuOpen] = useState(false);
  // Broken/expired media URLs fall back to a placeholder instead of a blank box.
  const [failedMediaUri, setFailedMediaUri] = useState<string | null>(null);
  const mediaFailed = !!post.media_url && failedMediaUri === post.media_url;
  // Older rows can carry a null media_type: recognise the kind from
  // the file extension instead of treating every such file as video.
  const mediaKind = post.media_type ?? (() => {
    const ext = String(post.media_url ?? '').split(/[?#]/)[0]
      .match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
    if (ext && ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif'].includes(ext)) return 'image';
    if (ext && ['mp4', 'mov', 'm4v', 'webm', '3gp'].includes(ext)) return 'video';
    return null;
  })();
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <TouchableOpacity activeOpacity={0.85}
          style={styles.authorBtn}
          onPress={() => onAuthorPress?.(post)}
          disabled={!onAuthorPress}
          accessibilityRole="button"
          accessibilityLabel={`View profile of ${post.author_username}`}
        >
          <Image fadeDuration={0}
            source={profilePics[post.author_profile_pic ?? 0] ?? profilePics[0]}
            style={styles.avatar}
            accessible={false}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.username, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{post.author_username}</Text>
            <Text style={[styles.time, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              {post.author_type ? `${post.author_type} \u00b7 ` : ''}{formatRelativeTime(post.created_at)}
            </Text>
          </View>
        </TouchableOpacity>
        {!post.pending && (
        <TouchableOpacity activeOpacity={0.85}
          onPress={() => setMenuOpen((open) => !open)}
          style={styles.deleteBtn}
          accessibilityRole="button"
          accessibilityLabel={`Post options for ${post.author_username}`}
          accessibilityState={{ expanded: menuOpen }}
        >
          <Ionicons name="ellipsis-vertical" size={20} color="#5B4BC4" />
        </TouchableOpacity>
        )}
      </View>

      {menuOpen && !post.pending && (
        <View style={styles.menu}>
          {onMessagePress && !isOwnPost && (
            <TouchableOpacity activeOpacity={0.85}
              style={styles.menuItem}
              onPress={() => { setMenuOpen(false); onMessagePress(post); }}
              accessibilityRole="button"
              accessibilityLabel={`Message ${post.author_username}`}
            >
              <Ionicons name="chatbubble-outline" size={18} color="#5B4BC4" />
              <Text style={[styles.menuText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Message</Text>
            </TouchableOpacity>
          )}
          {onToggleBlockPress && !isOwnPost && (
            <TouchableOpacity activeOpacity={0.85}
              style={styles.menuItem}
              onPress={() => { setMenuOpen(false); onToggleBlockPress(post); }}
              accessibilityRole="button"
              accessibilityLabel={blocked ? `Unblock ${post.author_username}` : `Block ${post.author_username}`}
            >
              <Ionicons name={blocked ? 'checkmark-circle-outline' : 'ban-outline'} size={18} color="#9D174D" />
              <Text style={[styles.menuText, { color: '#9D174D' }]}>{blocked ? 'Unblock User' : 'Block User'}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity activeOpacity={0.85}
            style={styles.menuItem}
            onPress={() => { setMenuOpen(false); onDeletePress(post); }}
            accessibilityRole="button"
            accessibilityLabel={`Delete post by ${post.author_username}`}
          >
            <Ionicons name="trash-outline" size={18} color="#9D174D" />
            <Text style={[styles.menuText, { color: '#9D174D' }]}>Delete Post</Text>
          </TouchableOpacity>
        </View>
      )}

      {post.pending && <Text style={[styles.pendingChip, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Posting...</Text>}

      {!!post.content && (
        <Text style={styles.content}>{post.content}</Text>
      )}

      {!!post.media_url && (
        <View style={styles.mediaContainer}>
          {mediaKind === 'image' && !mediaFailed ? (
            <SignedCommunityImage
              uri={post.media_url}
              style={styles.media}
              onError={() => setFailedMediaUri(post.media_url ?? null)}
            />
          ) : mediaKind === 'image' ? (
            <View style={styles.videoPlaceholder} accessibilityLabel="Post image could not be loaded">
              <Ionicons name="image-outline" size={48} color="white" />
              <Text style={[styles.videoText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Image unavailable</Text>
            </View>
          ) : mediaKind === 'video' ? (
            <SignedCommunityVideo uri={post.media_url} style={styles.video} />
          ) : (
            <View style={styles.videoPlaceholder} accessibilityLabel="Post media could not be shown">
              <Ionicons name="document-outline" size={48} color="white" />
              <Text style={[styles.videoText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Media unavailable</Text>
            </View>
          )}
        </View>
      )}

      <TouchableOpacity activeOpacity={0.85}
        style={[styles.commentsBtn, post.pending && styles.commentsBtnDisabled]}
        onPress={() => onCommentsPress(post)}
        disabled={Boolean(post.pending)}
        accessibilityRole="button"
        accessibilityLabel={post.pending ? 'Comments available once this post is posted' : `View comments on post by ${post.author_username}`}
        accessibilityState={{ disabled: Boolean(post.pending), busy: Boolean(post.pending) }}
      >
        <Ionicons name="chatbubble-outline" size={16} color={post.pending ? '#171233' : '#5B4BC4'} />
        <Text style={[styles.commentsText, post.pending && styles.commentsTextDisabled]}>Comments</Text>
      </TouchableOpacity>
    </View>
  );
});
CommunityPostCard.displayName = 'CommunityPostCard';

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#F7F0FE',
    margin: 10,
    borderRadius: 26,
    padding: 16,
    shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3,
  },
  authorBtn: {
    flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', minHeight: 44,
  },
  menu: {
    backgroundColor: '#EFE9FB', borderRadius: 18, padding: 6, marginBottom: 10,
  },
  menuItem: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48,
    paddingHorizontal: 12, borderRadius: 14,
  },
  menuText: { color: '#171233', fontSize: 15, fontWeight: '600' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 24,
    marginRight: 10,
    borderWidth: 2,
    borderColor: '#D9CFF5',
  },
  username: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#171233',
  },
  time: {
    fontSize: 12,
    color: '#4B4560',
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
    color: '#171233',
    marginBottom: 10,
    lineHeight: 22,
  },
  mediaContainer: {
    marginBottom: 10,
  },
  media: {
    width: '78%',
    aspectRatio: 1,
    alignSelf: 'center',
    borderRadius: 20,
    backgroundColor: '#EFE9FB',
  },
  videoPlaceholder: {
    width: '78%',
    aspectRatio: 1,
    alignSelf: 'center',
    backgroundColor: '#000',
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoText: {
    color: 'white',
    marginTop: 10,
    fontSize: 14,
  },
  pendingChip: {
    alignSelf: 'flex-start', backgroundColor: '#FDEBD7', color: '#C2610C',
    fontSize: 12, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: 999, overflow: 'hidden', marginBottom: 8,
  },
  video: { aspectRatio: 16 / 10, height: undefined, maxHeight: 320, borderRadius: 18 },
  commentsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#E7E4FB',
    borderRadius: 999,
    alignSelf: 'flex-start',
    marginTop: 5,
  },
  commentsText: {
    marginLeft: 5,
    color: '#5B4BC4',
    fontSize: 14,
    fontWeight: '600',
  },
  commentsBtnDisabled: {
    opacity: 0.65,
  },
  commentsTextDisabled: {
    color: '#171233',
  },
});
