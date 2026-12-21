import React from 'react';
import { Image, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useSignedStorageUrl } from '@/lib/signedStorageUrl';
import { CommunityVideoPlayer } from './CommunityVideoPlayer';

export function SignedCommunityImage({ uri, style, expo, onError }: {
  uri: string;
  style: StyleProp<ImageStyle>;
  expo?: boolean;
  onError?: () => void;
}) {
  const signed = useSignedStorageUrl(uri, 'media');
  if (!signed) return null;
  if (expo) {
    return (
      <ExpoImage
        source={{ uri: signed }}
        style={style as any}
        contentFit="contain"
        cachePolicy="memory-disk"
        transition={200}
        onError={onError}
      />
    );
  }
  return (
    <Image
      source={{ uri: signed }}
      style={style}
      resizeMode="contain"
      onError={onError}
      accessibilityLabel="Post image"
    />
  );
}

export function SignedCommunityVideo({ uri, style }: {
  uri: string;
  style?: StyleProp<ViewStyle>;
}) {
  const signed = useSignedStorageUrl(uri, 'media');
  if (!signed) return null;
  return <CommunityVideoPlayer uri={signed} style={style} />;
}
