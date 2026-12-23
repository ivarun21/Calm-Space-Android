import React, { useState } from 'react';
import { ActivityIndicator,
  Modal, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useSignedStorageUrl } from '@/lib/signedStorageUrl';
import { CommunityVideoPlayer } from './CommunityVideoPlayer';

// Community post ka media tap karte hi poore page par khul jata hai.
// Photo pinch karke aur zoom ho sakti hai, double tap par bhi.
// Corner me close button hai, wahi se band hoga.
export function CommunityMediaViewer({ uri, type, visible, onClose }: {
  uri: string;
  type: 'image' | 'video';
  visible: boolean;
  onClose: () => void;
}) {
  const signed = useSignedStorageUrl(uri, 'media', undefined, visible);
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);

  const pinch = Gesture.Pinch()
    .onUpdate((event) => {
      scale.value = Math.min(4, Math.max(1, savedScale.value * event.scale));
    })
    .onEnd(() => {
      savedScale.value = scale.value;
    });
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      const next = scale.value > 1 ? 1 : 2;
      scale.value = withTiming(next, { duration: 200 });
      savedScale.value = next;
    });
  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Modal visible={visible} animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.page}>
        {type === 'image' ? (
          signed ? (
            <GestureDetector gesture={Gesture.Simultaneous(pinch, doubleTap)}>
              <Animated.View style={[styles.full, imageStyle]}>
                <ExpoImage
                  source={{ uri: signed }}
                  style={styles.full}
                  contentFit="contain"
                  cachePolicy="memory-disk"
                  accessibilityLabel="Post image, full screen"
                />
              </Animated.View>
            </GestureDetector>
          ) : (
            <ActivityIndicator color="#FFFFFF" accessibilityLabel="Loading media" />
          )
        ) : signed ? (
          <CommunityVideoPlayer uri={signed} style={styles.video} />
        ) : (
          <ActivityIndicator color="#FFFFFF" accessibilityLabel="Loading media" />
        )}
        <Pressable
          onPress={onClose}
          style={styles.closeButton}
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={12}
        >
          <Ionicons name="close" size={22} color="#FFFFFF" />
        </Pressable>
      </View>
    </Modal>
  );
}

// Media ke upar lagne wala tap area / expand button.
export function useMediaViewer() {
  const [open, setOpen] = useState(false);
  return { open, setOpen };
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  full: {
    width: '100%',
    height: '100%',
  },
  video: {
    width: '100%',
    height: '100%',
    borderRadius: 0,
  },
  loading: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  closeButton: {
    position: 'absolute',
    top: 44,
    right: 18,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
