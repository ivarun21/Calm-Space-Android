// One back button for the whole app: lavender circle, sirf violet arrow.
// Every screen uses this so the back control looks the same everywhere,
// on light backgrounds and on purple headers alike.
import { StyleSheet, TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useSegments, type Href } from 'expo-router';

interface BackButtonProps {
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  accessibilityLabel?: string;
}

export function BackButton({ onPress, style, disabled, accessibilityLabel = 'Go back' }: BackButtonProps) {
  const router = useRouter();
  // Typed as string[]: generated route types can narrow segments to
  // never[] on some machines, which breaks includes() checks below.
  const segments = useSegments() as string[];
  // Deep link / first screen: there is nothing to go back to, so
  // router.back() would do nothing and trap the user. Fall back to
  // the home screen of the area this route belongs to.
  const handlePress = () => {
    // A custom onPress always wins, even on a deep link with no
    // history: screens use it for discard confirms / flush-then-leave,
    // and skipping it silently dropped that work.
    if (onPress) { onPress(); return; }
    if (router.canGoBack()) {
      router.back();
      return;
    }
    const home = segments.includes('admin')
      ? '/admin/admin-home'
      : segments.includes('expert')
        ? '/expert/expert-home'
        : segments.includes('student')
          ? '/student/student-home'
          : '/';
    router.replace(home as Href);
  };
  return (
    <TouchableOpacity activeOpacity={0.85}
      onPress={handlePress}
      disabled={disabled}
      // The caller's style keeps only placement (position, margins);
      // the fixed look below wins over any old per-screen button style.
      style={[styles.button, style, styles.fixedLook, disabled && styles.disabled]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
    >
      <Ionicons name="arrow-back" size={24} color="#5B4BC4" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  fixedLook: {
    // Sirf arrow, ek fixed 48x48 circle poori app mein (Varun,
    // 26 Dec 2026). Touch area hitSlop se har taraf 14 bahar tak
    // hai, matlab dikhne wale circle se halka bahar tap bhi chalega.
    // flexShrink 0 so a tight header row can never squeeze it, and
    // screen titles centre against a same-width (48) spacer opposite.
    width: 48,
    height: 48,
    minWidth: 48,
    minHeight: 48,
    flexShrink: 0,
    flexGrow: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    // Specific padding bhi zero: React Native mein paddingHorizontal/
    // paddingVertical, padding: 0 se jeet jata hai. Kuch screens ka
    // purana pill style (Expert chat mein paddingHorizontal: 20) isiliye
    // 48 ke circle ke andar arrow ko daba raha tha, proper nahi dikhta tha.
    padding: 0,
    paddingHorizontal: 0,
    paddingVertical: 0,
    paddingTop: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    paddingRight: 0,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#D9CFF5',
    backgroundColor: 'rgba(247, 240, 254, 0.94)',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 3,
  },
  disabled: { opacity: 0.5 },
});
