import React from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FIELD_LIMITS, validateCommunityPost } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';
import { CommunityMediaPreview } from '@/components/community/CommunityMediaPreview';
import type { CommunityMediaSelection } from '@/lib/communityMedia';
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
  onRemoveMedia,
  onSubmit
}) => {
  const keyboardInset = useKeyboardComposerInset();
  const handleSubmit = () => {
    if (isPosting) return;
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
    <Modal
      animationType="none"
      transparent={true}
      visible={visible}
      onRequestClose={() => { if (!isPosting) onClose(); }}
    >
      <KeyboardAvoidingView
        style={[styles.overlay, { paddingBottom: 16 + keyboardInset }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.container}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text style={styles.title}>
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
              disabled={isPosting}
            />
          )}

          <TouchableOpacity activeOpacity={0.85}
            style={styles.pickMediaBtn}
            onPress={onPickMedia}
            disabled={isPosting}
            accessibilityRole="button"
            accessibilityLabel={isEdit ? 'Change image or video' : 'Select image or video'}
            accessibilityState={{ disabled: isPosting }}
          >
            <Ionicons name="images" size={24} color="#5B4BC4" />
            <Text style={styles.pickMediaText}>
              {isEdit ? 'Change Photo/Video' : 'Add Photo/Video'}
            </Text>
            <Text style={styles.pickMediaHint}>
              Photo up to 10 MB • Video up to 50 MB, 3 minutes
            </Text>
          </TouchableOpacity>

          <View style={styles.actions}>
            <TouchableOpacity activeOpacity={0.85}
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={isPosting}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              accessibilityState={{ disabled: isPosting }}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity activeOpacity={0.85}
              style={[styles.submitBtn, isPosting && styles.disabledBtn]}
              onPress={handleSubmit}
              disabled={isPosting}
              accessibilityRole="button"
              accessibilityLabel={isEdit ? 'Update post' : 'Publish post'}
              accessibilityState={{ disabled: isPosting, busy: isPosting }}
            >
              <Text style={styles.submitBtnText}>
                {isPosting ? (isEdit ? 'Updating...' : 'Posting...') : (isEdit ? 'Update' : 'Post')}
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
  pickMediaBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 64,
    padding: 15,
    backgroundColor: '#EFE9FB',
    borderRadius: 24,
    marginBottom: 20,
  },
  pickMediaText: {
    color: '#5B4BC4',
    fontWeight: '600',
    marginTop: 5,
  },
  pickMediaHint: {
    color: '#4B4560',
    fontSize: 12,
    marginTop: 3,
    textAlign: 'center',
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
});
