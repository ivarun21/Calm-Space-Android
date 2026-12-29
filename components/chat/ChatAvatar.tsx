import { ProfileAvatar } from '@/components/ProfileAvatar';
import type { StyleProp, ViewStyle } from 'react-native';

interface Props {
  name: string | null | undefined;
  pictureIndex: unknown;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

// Real DP: preset photo, emoji avatar, or monogram from the saved index.
export function ChatAvatar({ name, pictureIndex, size = 44, style }: Props) {
  return <ProfileAvatar name={name} pictureIndex={pictureIndex} size={size} style={style} />;
}
