import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { profilePics } from '@/constants/ProfilePhotos';
import { initialsForName, resolveProfilePictureIndex } from '@/lib/chatAvatar';
import { AVATAR_FONTS, decodeCustomAvatar } from '@/lib/avatarCustom';

type Props = {
  name?: string | null;
  pictureIndex: unknown;
  size?: number;
  style?: StyleProp<ViewStyle>;
  // Anonymous community: monogram shows Aa, never real initials.
  anonymous?: boolean;
};

// One DP everywhere: preset photo, emoji avatar, or monogram.
export function ProfileAvatar({ name, pictureIndex, size = 44, style, anonymous }: Props) {
  const frame = { width: size, height: size, borderRadius: size / 2 };
  const custom = decodeCustomAvatar(pictureIndex);
  if (custom) {
    const glyph = custom.kind === 'emoji' ? custom.emoji : anonymous ? 'Aa' : initialsForName(name);
    const font = custom.kind === 'monogram' ? AVATAR_FONTS[custom.font] : null;
    return (
      <LinearGradient
        colors={[...custom.colors]}
        style={[styles.frame, frame, style]}
        accessibilityLabel={name ? `${name} profile photo` : 'Profile photo'}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.55}
          maxFontSizeMultiplier={1.15}
          style={{
            color: '#FFFFFF',
            fontSize: Math.max(11, size * (custom.kind === 'emoji' ? 0.52 : 0.38)),
            fontFamily: font?.fontFamily,
            fontWeight: (custom.kind === 'monogram' ? custom.weight : '400') as never,
            flexShrink: 1,
          }}
        >
          {glyph}
        </Text>
      </LinearGradient>
    );
  }
  const index = resolveProfilePictureIndex(pictureIndex, profilePics.length);
  if (index !== null) {
    return (
      <Image
        source={profilePics[index]}
        fadeDuration={0}
        style={[styles.frame, frame, style] as never}
        accessibilityLabel={name ? `${name} profile photo` : 'Profile photo'}
      />
    );
  }
  return (
    <View style={[styles.initials, frame, style]} accessibilityLabel="Profile photo">
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.55}
        maxFontSizeMultiplier={1.15}
        style={[styles.initialsText, { fontSize: Math.max(11, size * 0.36), flexShrink: 1 }]}
      >
        {anonymous ? 'Aa' : initialsForName(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initials: {
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    backgroundColor: '#E7E4FB', borderWidth: 2, borderColor: '#D9CFF5',
  },
  initialsText: { color: '#5B4BC4', fontWeight: 'bold' },
});
