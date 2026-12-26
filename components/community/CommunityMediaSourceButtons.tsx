import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { CommunityCameraKind } from '@/lib/communityMedia';

/**
 * Create New Post media choices (Varun, 20 Dec 2026): gallery ke
 * saath camera bhi — photo click karke ya video bana kar seedha
 * post mein lag sakta hai. Same buttons har role ke composer mein.
 */
export const CommunityMediaSourceButtons: React.FC<{
  onGallery: () => void;
  onCamera: (kind: CommunityCameraKind) => void;
  disabled?: boolean;
}> = ({ onGallery, onCamera, disabled }) => (
  <View style={styles.wrap}>
    <View style={styles.row}>
      <TouchableOpacity
        activeOpacity={0.85}
        style={styles.btn}
        onPress={onGallery}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Choose photo or video from gallery"
        accessibilityState={{ disabled: Boolean(disabled) }}
      >
        <Ionicons name="images" size={26} color="#5B4BC4" />
        <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Gallery</Text>
      </TouchableOpacity>
      <TouchableOpacity
        activeOpacity={0.85}
        style={styles.btn}
        onPress={() => onCamera('photo')}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Take a photo with camera"
        accessibilityState={{ disabled: Boolean(disabled) }}
      >
        <Ionicons name="camera" size={26} color="#5B4BC4" />
        <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Camera Photo</Text>
      </TouchableOpacity>
      <TouchableOpacity
        activeOpacity={0.85}
        style={styles.btn}
        onPress={() => onCamera('video')}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Record a video with camera"
        accessibilityState={{ disabled: Boolean(disabled) }}
      >
        <Ionicons name="videocam" size={26} color="#5B4BC4" />
        <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Camera Video</Text>
      </TouchableOpacity>
    </View>
  </View>
);

const styles = StyleSheet.create({
  wrap: { marginBottom: 20 },
  row: { flexDirection: 'row', gap: 10 },
  btn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 76,
    paddingVertical: 12,
    paddingHorizontal: 6,
    backgroundColor: '#EFE9FB',
    borderRadius: 20,
  },
  label: {
    color: '#5B4BC4',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 6,
    textAlign: 'center',
  },
  hint: {
    color: '#4B4560',
    fontSize: 12,
    marginTop: 8,
    textAlign: 'center',
  },
});
