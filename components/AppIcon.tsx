import React, { useEffect, useState } from 'react';
import { Animated, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

// Own vector icons, theme colours only (violet, lavender, cream).
// Replaces the small PNG images that sat in icon spots.
const GLYPHS = {
  toolkit: 'briefcase-outline',
  calm: 'moon-outline',
  support: 'hand-left-outline',
  messages: 'chatbubbles-outline',
  library: 'library-outline',
  sos: 'alert-circle-outline',
  learning: 'school-outline',
  playlist: 'musical-notes-outline',
  help: 'help-buoy-outline',
  grounding: 'leaf-outline',
  breathing: 'pulse-outline',
  mandala: 'flower-outline',
  movement: 'walk-outline',
  focus: 'locate-outline',
  gratitude: 'heart-outline',
  community: 'people-outline',
  calendar: 'calendar-outline',
  connect: 'heart-circle-outline',
} as const;

export type AppIconName = keyof typeof GLYPHS;

export function AppIcon({ name, size = 46 }: { name: AppIconName; size?: number }) {
  const [float] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: -2, duration: 700, useNativeDriver: true }),
        Animated.timing(float, { toValue: 0, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [float]);
  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: '#EFE9FB',
        borderWidth: 1,
        borderColor: '#D9CFF5',
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ translateY: float }],
      }}
      accessible={false}
    >
      <View
        style={{
          position: 'absolute',
          top: size * 0.12,
          right: size * 0.14,
          width: size * 0.16,
          height: size * 0.16,
          borderRadius: size * 0.08,
          backgroundColor: '#F6D67C',
        }}
      />
      <Ionicons name={GLYPHS[name]} size={size * 0.52} color="#5B4BC4" />
    </Animated.View>
  );
}
