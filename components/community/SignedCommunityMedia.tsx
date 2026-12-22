import React, { useState } from 'react';
import { Dimensions, PixelRatio, Pressable, StyleSheet, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { parseStorageUrl, useSignedStorageUrl } from '@/lib/signedStorageUrl';
import { CommunityVideoPlayer } from './CommunityVideoPlayer';
import { CommunityMediaViewer } from './CommunityMediaViewer';
import { Ionicons } from '@expo/vector-icons';

// Feed mein photo screen se zyada chaudi kabhi dikhti hi nahi, isliye
// server se utni hi chaudi preview maango. Asal photo 10 MB tak ki
// hoti hai; poori download karne se photo der se aati thi.
export const COMMUNITY_IMAGE_WIDTH = Math.min(
  900,
  Math.round(Math.min(Dimensions.get('window').width, 520) * PixelRatio.get()),
);

export function SignedCommunityImage({ uri, style, onError }: {
  uri: string;
  style: StyleProp<ImageStyle>;
  // Purana prop: ab har jagah cached ExpoImage hi chalta hai.
  expo?: boolean;
  onError?: () => void;
}) {
  const [previewFailed, setPreviewFailed] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const preview = useSignedStorageUrl(uri, 'media', COMMUNITY_IMAGE_WIDTH, !previewFailed);
  // Preview (transform) kisi wajah se na chale to asal photo par
  // wapas jao, purani photo ka link kabhi toote nahi.
  const original = useSignedStorageUrl(uri, 'media', undefined, previewFailed);
  const signed = previewFailed ? original : preview;
  // Signed URL har ghante badalta hai; cache ki pehchan file ke path
  // se rakho taaki photo dobara download na ho.
  const path = parseStorageUrl(uri)?.path ?? uri;
  const cacheKey = 'community:' + path + ':' + (previewFailed ? 'full' : COMMUNITY_IMAGE_WIDTH);
  // Signed URL aane tak utni hi jagah rakho, layout jump na ho.
  if (!signed) return <View style={[style as ViewStyle, { backgroundColor: '#EFE9FB' }]} />;
  return (
    <>
    <Pressable onPress={() => setViewerOpen(true)} accessibilityRole="button" accessibilityLabel="Open photo full screen">
    <ExpoImage
      source={{ uri: signed, cacheKey }}
      style={style as any}
      contentFit="contain"
      cachePolicy="memory-disk"
      priority="high"
      transition={120}
      accessibilityLabel="Post image"
      onError={() => {
        if (!previewFailed && parseStorageUrl(uri)) setPreviewFailed(true);
        else onError?.();
      }}
    />
    </Pressable>
    <CommunityMediaViewer uri={uri} type="image" visible={viewerOpen} onClose={() => setViewerOpen(false)} />
    </>
  );
}

export function SignedCommunityVideo({ uri, style }: {
  uri: string;
  style?: StyleProp<ViewStyle>;
}) {
  const signed = useSignedStorageUrl(uri, 'media');
  const [viewerOpen, setViewerOpen] = useState(false);
  if (!signed) {
    return <View style={[{ width: '100%', height: 200, borderRadius: 10, backgroundColor: '#EFE9FB' }, style]} />;
  }
  return (
    <View>
      <CommunityVideoPlayer uri={signed} style={style} />
      <Pressable
        onPress={() => setViewerOpen(true)}
        style={styles.expandButton}
        accessibilityRole="button"
        accessibilityLabel="Open video full screen"
        hitSlop={10}
      >
        <Ionicons name="expand" size={17} color="#FFFFFF" />
      </Pressable>
      <CommunityMediaViewer uri={uri} type="video" visible={viewerOpen} onClose={() => setViewerOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  expandButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
