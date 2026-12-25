// One back button for the whole app: lavender pill, violet arrow + "Back".
// Every screen uses this so the back control looks the same everywhere,
// on light backgrounds and on purple headers alike.
import { StyleSheet, Text, TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native';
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
      // Small visual pill, generous invisible tap area around it.
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
    >
      <Ionicons name="arrow-back" size={17} color="#5B4BC4" />
      <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Back</Text>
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
    // Fixed width: screen titles centre against a same-width spacer
    // on the opposite side, so the title sits at the true centre.
    width: 76,
    height: 'auto',
    minWidth: 36,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 5,
    paddingHorizontal: 10,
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
  label: {
    color: '#171233',
    fontSize: 13,
    fontWeight: '700',
  },
});
