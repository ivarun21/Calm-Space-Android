import React, { useRef } from 'react';
import { View, Text, TouchableOpacity, Modal, ScrollView, TextInput, StyleSheet, KeyboardAvoidingView, Platform, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { PostComment, CommunityPost } from '@/types/Community';
import { formatRelativeTime } from '@/lib/utils';
import { FIELD_LIMITS, validateCommunityComment } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';
import { profilePics } from '@/constants/ProfilePhotos';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { AutoRetry } from '@/components/AutoRetry';

interface CommentsModalProps {
  visible: boolean;
  post: CommunityPost | null;
  comments: PostComment[];
  newComment: string;
  onClose: () => void;
  onNewCommentChange: (text: string) => void;
  onAddComment: () => void;
  onDeleteComment: (id: string) => void;
  /** When set, the delete action shows only on this user's comments.
   * Omitted for admin moderation, where every comment can be removed. */
  currentUserId?: string | null;
  /** Expert view: hide commenter name/role, show only photo and date/time. */
  anonymous?: boolean;
  /** Comments are still loading: never show "No comments yet". */
  loading?: boolean;
  /** Plain loading error with a Retry, instead of an empty list. */
  error?: string | null;
  onRetry?: () => void;
}

export const CommentsModal: React.FC<CommentsModalProps> = ({
  visible,
  post,
  comments,
  newComment,
  onClose,
  onNewCommentChange,
  onAddComment,
  onDeleteComment,
  currentUserId,
  anonymous = false,
  loading = false,
  error = null,
  onRetry
}) => {
  const insets = useSafeAreaInsets();
  // Same keyboard fix as the student comments sheet: manual inset on
  // Android instead of KAV behavior="height" (double-shrink/gap).
  const keyboardInset = useKeyboardComposerInset();
  // A fast double-tap must not post/delete the same comment twice.
  const sendingRef = useRef(false);
  const deletingRef = useRef<Set<string>>(new Set());
  if (!post) return null;

  const handleAddComment = () => {
    if (sendingRef.current) return;
    const checked = validateCommunityComment(newComment);
    if (!checked.ok) {
      Alert.alert('Invalid comment', checked.error);
      return;
    }
    sendingRef.current = true;
    onAddComment();
    setTimeout(() => { sendingRef.current = false; }, 1000);
  };
  const handleDeleteComment = (id: string) => {
    if (deletingRef.current.has(id)) return;
    deletingRef.current.add(id);
    onDeleteComment(id);
    setTimeout(() => deletingRef.current.delete(id), 1500);
  };

  return (
    <Modal statusBarTranslucent navigationBarTranslucent
      animationType="fade"
      transparent={true}
      visible={visible}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={[styles.overlay, { paddingBottom: keyboardInset }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Keyboard khula ho to overlay inset hi jagah deta hai;
            safe-area bottom dobara jodne se sheet keyboard se upar
            tairti thi aur neeche gap dikhta tha. */}
        <View style={[styles.container, { paddingBottom: keyboardInset > 0 ? 20 : 20 + insets.bottom }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Comments</Text>
            <TouchableOpacity activeOpacity={0.85}
              onPress={onClose}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel="Close comments"
            >
              <Ionicons name="close" size={28} color="#5B4BC4" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
            {error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
                {!!onRetry && (
                  <AutoRetry onRetry={onRetry} />
                )}
              </View>
            ) : null}
            {comments.length === 0 ? (
              error ? null : loading ? (
                null
              ) : (
                <Text style={styles.emptyText}>No comments yet</Text>
              )
            ) : (
              comments.map((comment) => (
                <View key={comment.id} style={styles.commentItem}>
                  <View style={styles.commentHeader}>
                    {anonymous && (
                      <Image fadeDuration={0} source={profilePics[comment.author_profile_pic ?? 0] ?? profilePics[0]} style={styles.commentAvatar} accessible={false} />
                    )}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      {anonymous ? (
                        <Text style={[styles.commentTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                          {new Date(comment.created_at).toLocaleDateString()} • {new Date(comment.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                        </Text>
                      ) : (
                        <>
                          <Text style={[styles.commentUser, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{comment.author_username}</Text>
                          <Text style={[styles.commentLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{comment.author_type}</Text>
                          <Text style={[styles.commentTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{formatRelativeTime(comment.created_at)}</Text>
                        </>
                      )}
                    </View>
                    {(currentUserId === undefined || comment.author_id === currentUserId) && (
                    <TouchableOpacity activeOpacity={0.85}
                      onPress={() => handleDeleteComment(comment.id)}
                      style={styles.trashBtn}
                      accessibilityRole="button"
                      accessibilityLabel={anonymous ? 'Delete comment' : `Delete comment by ${comment.author_username}`}
                    >
                      <Ionicons name="trash" size={16} color="#C2436B" />
                    </TouchableOpacity>
                    )}
                  </View>
                  <Text style={styles.commentContent}>{comment.content}</Text>
                </View>
              ))
            )}
          </ScrollView>

          <View style={styles.inputContainer}>
            <TextInput
              style={styles.input}
              placeholder="Add a comment..."
              placeholderTextColor="#6E6A85"
              value={newComment}
              onChangeText={onNewCommentChange}
              maxLength={FIELD_LIMITS.communityComment}
              multiline
              accessibilityLabel="Add a comment"
            />
            <TouchableOpacity activeOpacity={0.85}
              onPress={handleAddComment}
              disabled={!newComment.trim()}
              accessibilityRole="button"
              accessibilityLabel="Send comment"
              accessibilityState={{ disabled: !newComment.trim() }}
              style={[
                styles.sendBtn,
                !newComment.trim() && styles.disabledSendBtn
              ]}
            >
              <Ionicons name="send" size={20} color={newComment.trim() ? '#FFFFFF' : '#171233'} />
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(23,18,51,0.45)',
  },
  container: {
    backgroundColor: '#F7F0FE',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    maxHeight: '85%',
  },
  iconBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
  },
  scroll: {
    flexShrink: 1,
    marginBottom: 15,
  },
  emptyText: {
    color: '#171233',
    textAlign: 'center',
    paddingVertical: 20,
  },
  errorBox: {
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 12,
  },
  errorText: {
    color: '#171233',
    textAlign: 'center',
    lineHeight: 20,
  },
  retryBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderRadius: 999,
    backgroundColor: '#E7E4FB',
    marginTop: 10,
  },
  retryBtnText: {
    color: '#171233',
    fontWeight: '700',
  },
  commentItem: {
    backgroundColor: '#EFE9FB',
    padding: 12,
    borderRadius: 20,
    marginBottom: 10,
  },
  commentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  commentAvatar: { width: 36, height: 36, borderRadius: 24, marginRight: 10 },
  commentUser: {
    color: '#171233',
    fontWeight: 'bold',
    fontSize: 14,
  },
  commentLabel: {
    color: '#5B4BC4',
    fontSize: 11,
    fontWeight: '600',
  },
  commentTime: {
    color: '#4B4560',
    fontSize: 11,
  },
  trashBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 5,
  },
  commentContent: {
    color: '#171233',
    marginTop: 8,
    lineHeight: 20,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#D9CFF5',
    padding: 8,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    maxHeight: 120,
    textAlignVertical: 'center',
    color: '#171233',
    padding: 10,
    fontSize: 14,
  },
  sendBtn: {
    backgroundColor: '#2E6BD8',
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 999,
    marginLeft: 8,
  },
  disabledSendBtn: {
    backgroundColor: '#E7E4FB',
  },
  trashIcon: {
    padding: 5,
  }
});
