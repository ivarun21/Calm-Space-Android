import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { FIELD_LIMITS, validateCommunityPost } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';
import { CommunityMediaPreview } from '@/components/community/CommunityMediaPreview';
import type { CommunityCameraKind, CommunityMediaSelection } from '@/lib/communityMedia';
import { CommunityMediaSourceButtons } from '@/components/community/CommunityMediaSourceButtons';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';

interface PostModalProps {
  visible: boolean;
  isEdit?: boolean;
  postText: string;
  selectedMedia: CommunityMediaSelection | null;
  isPosting: boolean;
  onClose: () => void;
  onPostTextChange: (text: string) => void;
  onPickMedia: () => void;
  onCaptureMedia: (kind: CommunityCameraKind) => void;
  onRemoveMedia: () => void;
  onSubmit: () => void;
}

export const PostModal: React.FC<PostModalProps> = ({
  visible,
  isEdit = false,
  postText,
  selectedMedia,
  isPosting,
  onClose,
  onPostTextChange,
  onPickMedia,
  onCaptureMedia,
  onRemoveMedia,
  onSubmit
}) => {
  const keyboardInset = useKeyboardComposerInset();
  // A stuck save must not lock this sheet forever: after a long
  // wait it unlocks with the draft kept, so the admin can close
  // it or try again instead of force-closing the app.
  const [postingTimedOut, setPostingTimedOut] = useState(false);
  if (postingTimedOut && (!visible || !isPosting)) setPostingTimedOut(false);
  useEffect(() => {
    if (!visible || !isPosting) return;
    const timer = setTimeout(() => {
      setPostingTimedOut(true);
      Alert.alert(
        'Taking longer than usual',
        'Your post is taking a long time to save. Your draft is still here. Please check your connection, then try again.',
      );
    }, 45000);
    return () => clearTimeout(timer);
  }, [visible, isPosting]);
  const busy = isPosting && !postingTimedOut;
  const handleSubmit = () => {
    if (busy) return;
    const checked = validateCommunityPost(postText);
    if (!checked.ok) {
      Alert.alert('Invalid post', checked.error);
      return;
    }
    if (!checked.value && !selectedMedia) {
      Alert.alert('Invalid post', 'Add text or media to your post.');
      return;
    }
    onSubmit();
  };

  return (
    <Modal statusBarTranslucent navigationBarTranslucent
      animationType="none"
      transparent={true}
      visible={visible}
      onRequestClose={() => { if (!busy) onClose(); }}
    >
      <KeyboardAvoidingView
        style={[styles.overlay, { paddingBottom: 16 + keyboardInset }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.container}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            {isEdit ? 'Edit Post' : 'Create New Post'}
          </Text>

          <TextInput
            style={styles.input}
            placeholder="Share your thoughts..."
            placeholderTextColor="#6E6A85"
            multiline
            value={postText}
            onChangeText={onPostTextChange}
            maxLength={FIELD_LIMITS.communityPost}
            accessibilityLabel={isEdit ? 'Edit post text' : 'Post text'}
          />

          {selectedMedia && (
            <CommunityMediaPreview
              media={selectedMedia}
              onRemove={onRemoveMedia}
              disabled={busy}
            />
          )}

          <CommunityMediaSourceButtons
            onGallery={onPickMedia}
            onCamera={onCaptureMedia}
            disabled={busy}
          />
          <View style={styles.actions}>
            <TouchableOpacity activeOpacity={0.85}
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              accessibilityState={{ disabled: busy }}
            >
              <Text style={[styles.cancelBtnText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity activeOpacity={0.85}
              style={[styles.submitBtn, busy && styles.disabledBtn]}
              onPress={handleSubmit}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={isEdit ? 'Update post' : 'Publish post'}
              accessibilityState={{ disabled: busy, busy }}
            >
              <Text style={[styles.submitBtnText, busy && styles.disabledSubmitBtnText]}>
                {busy ? (isEdit ? 'Updating...' : 'Posting...') : (isEdit ? 'Update' : 'Post')}
              </Text>
            </TouchableOpacity>
          </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(23,18,51,0.45)',
    paddingVertical: 16,
  },
  container: {
    backgroundColor: '#F7F0FE',
    borderRadius: 28,
    padding: 20,
    width: '90%',
    maxWidth: 560,
    maxHeight: '90%',
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 16,
    textAlign: 'center',
  },
  input: {
    borderWidth: 1,
    borderColor: '#D9CFF5',
    borderRadius: 20,
    padding: 15,
    fontSize: 16,
    color: '#171233',
    minHeight: 100,
    maxHeight: 220,
    textAlignVertical: 'top',
    marginBottom: 16,
    backgroundColor: '#F7F0FE',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    minHeight: 48,
    justifyContent: 'center',
    backgroundColor: '#EFE9FB',
    padding: 15,
    borderRadius: 999,
    alignItems: 'center',
  },
  cancelBtnText: {
    color: '#171233',
    fontWeight: 'bold',
  },
  submitBtn: {
    flex: 1,
    minHeight: 48,
    justifyContent: 'center',
    backgroundColor: '#2E6BD8',
    padding: 15,
    borderRadius: 999,
    alignItems: 'center',
  },
  disabledBtn: {
    backgroundColor: '#E7E4FB',
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  disabledSubmitBtnText: {
    color: '#171233',
  },
});
