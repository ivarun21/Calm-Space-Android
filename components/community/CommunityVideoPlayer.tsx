import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

/**
 * Inline player for community video posts (expo-video is already a
 * dependency + config plugin). Paused until the user taps play;
 * native controls handle play/pause/fullscreen.
 */
export const CommunityVideoPlayer: React.FC<{
  uri: string;
  style?: StyleProp<ViewStyle>;
}> = ({ uri, style }) => {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false;
    // Poora video buffer hone ka intezaar na ho: thoda sa aage ka
    // buffer rakh kar play turant shuru ho jata hai.
    instance.bufferOptions = { preferredForwardBufferDuration: 5 };
  });
  const [failed, setFailed] = useState(false);
  const [prevSource, setPrevSource] = useState({ player, uri });
  if (prevSource.player !== player || prevSource.uri !== uri) {
    setPrevSource({ player, uri });
    setFailed(false);
  }
  useEffect(() => {
    const sub = (player as any).addListener?.('statusChange', (event: any) => {
      if (event?.status === 'error') setFailed(true);
    });
    return () => { sub?.remove?.(); };
  }, [player, uri]);
  // Video load fail ho to app khud dobara try karta hai,
  // tap karne wala Retry button nahi dikhta.
  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => {
      setFailed(false);
      (player as any).replace?.(uri);
    }, 3000);
    return () => clearTimeout(timer);
  }, [failed, player, uri]);
  return (
    <View style={[styles.container, style]}>
      <VideoView
        player={player}
        style={styles.video}
        nativeControls
        contentFit="contain"
        accessibilityLabel="Post video"
      />
      {failed && (
        <View style={styles.retry} accessibilityLabel="Loading video">
          <ActivityIndicator color="#FFFFFF" />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: 200,
    backgroundColor: '#000',
    borderRadius: 10,
    overflow: 'hidden',
  },
  video: {
    flex: 1,
  },
  retry: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
    textAlign: 'center',
  },
});
