// Sab panels ka ek hi header style (Varun, 26 Dec 2026):
// Admin Settings wala lavender-to-pink gradient band, neeche
// gol corner, beech mein icon ke saath bada title. Back aur
// right-side button apni jagah rehte hain, dono taraf barabar
// jagah taaki title asal centre par rahe.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { topSafePadding } from '@/lib/topSafePadding';

interface ScreenHeaderProps {
  title?: string;
  icon?: string;
  subtitle?: string | null;
  left?: ReactNode;
  right?: ReactNode;
  /** Dono taraf ki barabar jagah; New Chat jaise chaude button par bada rakho. */
  sideWidth?: number;
  /** Canvas wali screens (Doodle/Mandala) ke liye halka chhota band. */
  compact?: boolean;
  topPadding?: number;
  style?: StyleProp<ViewStyle>;
  /** Home greeting / chat participant jaisi khaas header content. */
  children?: ReactNode;
}

export function ScreenHeader({
  title,
  icon,
  subtitle,
  left,
  right,
  sideWidth = 48,
  compact = false,
  topPadding,
  style,
  children,
}: ScreenHeaderProps) {
  return (
    <LinearGradient
      colors={['#E7E4FB', '#FBDCE6']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.band,
        {
          paddingTop: topPadding ?? topSafePadding(46, 14),
          paddingBottom: compact ? 10 : 14,
        },
        style,
      ]}
    >
      {children ?? (
        <View style={styles.row}>
          <View style={[styles.side, { width: sideWidth, alignItems: 'flex-start' }]}>{left}</View>
          <View style={styles.center}>
            <View style={styles.titleRow}>
              {!!icon && <Ionicons name={icon as never} size={compact ? 22 : 26} color="#5B4BC4" />}
              <Text
                style={[styles.title, compact && styles.titleCompact]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.55}
                maxFontSizeMultiplier={1.15}
              >
                {title}
              </Text>
            </View>
            {!!subtitle && (
              <Text
                style={styles.subtitle}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.55}
                maxFontSizeMultiplier={1.15}
              >
                {subtitle}
              </Text>
            )}
          </View>
          <View style={[styles.side, { width: sideWidth, alignItems: 'flex-end' }]}>{right}</View>
        </View>
      )}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  band: {
    paddingHorizontal: 20,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  side: {
    minHeight: 44,
    justifyContent: 'center',
    flexShrink: 0,
  },
  center: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    maxWidth: '100%',
  },
  title: {
    flexShrink: 1,
    fontSize: 26,
    fontWeight: '800',
    color: '#171233',
    textAlign: 'center',
  },
  titleCompact: {
    fontSize: 22,
    fontWeight: '800',
  },
  subtitle: {
    flexShrink: 1,
    marginTop: 2,
    fontSize: 13,
    fontWeight: '600',
    color: '#4B4560',
    textAlign: 'center',
  },
});
