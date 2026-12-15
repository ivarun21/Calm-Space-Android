import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/constants/Colors';

export interface GlassTabItem {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  active: boolean;
  onPress: () => void;
}

/**
 * Floating crystal-glass pill tab bar, identical for student, expert
 * and admin. Translucent white with a soft gradient sheen, rounded
 * ends and a gentle shadow — content shows faintly through it.
 */
export function GlassTabBar({ items }: { items: GlassTabItem[] }) {
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <LinearGradient
        colors={['rgba(255,255,255,0.92)', 'rgba(255,241,230,0.78)', 'rgba(255,228,236,0.82)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.bar}
      >
        {items.map((item) => (
          <TouchableOpacity
            key={item.key}
            onPress={item.onPress}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: item.active }}
            style={[styles.item, item.active && styles.itemActive]}
          >
            <Ionicons
              name={item.icon}
              size={24}
              color={item.active ? Colors.brandViolet : Colors.textSecondary}
            />
            <Text
              numberOfLines={1}
              style={[styles.label, item.active && styles.labelActive]}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        ))}
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 14,
    backgroundColor: 'transparent',
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    width: '100%',
    maxWidth: 560,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    paddingVertical: 8,
    paddingHorizontal: 10,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 18,
    elevation: 10,
  },
  item: {
    flex: 1,
    minHeight: 52,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  itemActive: {
    backgroundColor: 'rgba(142,107,191,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(232,127,165,0.35)',
  },
  label: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  labelActive: {
    color: Colors.brandViolet,
    fontWeight: 'bold',
  },
});
