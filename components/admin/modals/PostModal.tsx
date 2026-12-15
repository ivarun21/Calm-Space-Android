import React from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FIELD_LIMITS, validateCommunityPost } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';

interface PostModalProps {
  visible: boolean;
  isEdit?: boolean;
  postText: string;
  selectedMedia: { uri: string; type: 'image' | 'video' } | null;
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
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={() => { if (!isPosting) onClose(); }}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.container}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text style={styles.title}>
            {isEdit ? 'Edit Post' : 'Create New Post'}
          </Text>

          <TextInput
            style={styles.input}
            placeholder="Share your thoughts..."
            placeholderTextColor="#888"
            multiline
            value={postText}
            onChangeText={onPostTextChange}
            maxLength={FIELD_LIMITS.communityPost}
            editable={!isPosting}
            accessibilityLabel={isEdit ? 'Edit post text' : 'Post text'}
          />

          {selectedMedia && (
            <View style={styles.mediaPreview}>
              <Text style={styles.mediaLabel}>
                Selected {selectedMedia.type}:
              </Text>
              <Text style={styles.mediaName} numberOfLines={1}>
                {selectedMedia.uri.split('/').pop()}
              </Text>
              <TouchableOpacity
                style={styles.removeMediaBtn}
                onPress={onRemoveMedia}
                disabled={isPosting}
                accessibilityRole="button"
                accessibilityLabel="Remove selected media"
                accessibilityState={{ disabled: isPosting }}
              >
                <Ionicons name="close" size={20} color="#C94F6D" />
              </TouchableOpacity>
            </View>
          )}

          <TouchableOpacity
            style={styles.pickMediaBtn}
            onPress={onPickMedia}
            disabled={isPosting}
            accessibilityRole="button"
            accessibilityLabel={isEdit ? 'Change image or video' : 'Select image or video'}
            accessibilityState={{ disabled: isPosting }}
          >
            <Ionicons name="images" size={24} color="#A589E8" />
            <Text style={styles.pickMediaText}>
              {isEdit ? 'Change Image/Video' : 'Select Image/Video'}
            </Text>
          </TouchableOpacity>

          <View style={styles.actions}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={isPosting}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              accessibilityState={{ disabled: isPosting }}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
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
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingVertical: 16,
  },
  container: {
    backgroundColor: '#222',
    borderRadius: 20,
    padding: 20,
    width: '90%',
    maxWidth: 560,
    maxHeight: '90%',
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#A589E8',
    marginBottom: 20,
    textAlign: 'center',
  },
  input: {
    borderWidth: 1,
    borderColor: '#444',
    borderRadius: 10,
    padding: 15,
    fontSize: 16,
    color: 'white',
    minHeight: 100,
    maxHeight: 220,
    textAlignVertical: 'top',
    marginBottom: 20,
    backgroundColor: '#111',
  },
  mediaPreview: {
    marginBottom: 20,
    padding: 10,
    backgroundColor: '#111',
    borderRadius: 10,
    alignItems: 'center',
  },
  mediaLabel: {
    color: 'white',
    fontSize: 14,
    marginBottom: 10,
  },
  mediaName: {
    color: '#aaa',
    fontSize: 12,
    maxWidth: '100%',
  },
  removeMediaBtn: {
    marginTop: 6,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 5,
  },
  pickMediaBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 64,
    padding: 15,
    backgroundColor: '#111',
    borderRadius: 15,
    marginBottom: 20,
  },
  pickMediaText: {
    color: 'white',
    marginTop: 5,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    minHeight: 48,
    justifyContent: 'center',
    backgroundColor: '#444',
    padding: 15,
    borderRadius: 10,
    alignItems: 'center',
  },
  cancelBtnText: {
    color: 'white',
    fontWeight: 'bold',
  },
  submitBtn: {
    flex: 1,
    minHeight: 48,
    justifyContent: 'center',
    backgroundColor: '#A589E8',
    padding: 15,
    borderRadius: 10,
    alignItems: 'center',
  },
  disabledBtn: {
    backgroundColor: '#666',
  },
  submitBtnText: {
    color: '#222',
    fontWeight: 'bold',
  },
});
