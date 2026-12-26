import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * Profile photo ke chaaron taraf profile-complete progress gola.
 * Jitni information bhari, utna curve; upar percent chip.
 * 100 percent par poora green gola aur green tick badge.
 */
export function ProfileProgressRing({
  percent,
  size = 130,
  children,
}: {
  percent: number;
  size?: number;
  children: React.ReactNode;
}) {
  const stroke = 6;
  const ringSize = size + stroke * 2 + 8;
  const radius = (ringSize - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const complete = clamped >= 100;
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(progress, {
      toValue: clamped,
      duration: 135,
      useNativeDriver: false,
    }).start();
  }, [clamped, progress]);

  const strokeDashoffset = progress.interpolate({
    inputRange: [0, 100],
    outputRange: [circumference, 0],
  });

  return (
    <View
      style={[styles.wrap, { width: ringSize, height: ringSize }]}
      accessibilityLabel={`Profile ${clamped} percent complete`}
    >
      <Svg width={ringSize} height={ringSize} style={styles.ring}>
        <Circle
          cx={ringSize / 2}
          cy={ringSize / 2}
          r={radius}
          stroke="#E7E0F5"
          strokeWidth={stroke}
          fill="none"
        />
        <AnimatedCircle
          cx={ringSize / 2}
          cy={ringSize / 2}
          r={radius}
          stroke={complete ? '#2E9E5B' : '#5B4BC4'}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
        />
      </Svg>
      <View style={[styles.photo, { width: size, height: size, borderRadius: size / 2 }]}>
        {children}
      </View>
      <View style={[styles.badge, complete && styles.badgeComplete]}>
        {complete ? (
          <Ionicons name="checkmark" size={14} color="#FFFFFF" />
        ) : (
          <Text style={[styles.badgeText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{clamped}%</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  ring: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  photo: {
    overflow: 'hidden',
  },
  badge: {
    position: 'absolute',
    top: -4,
    alignSelf: 'center',
    minWidth: 40,
    minHeight: 22,
    borderRadius: 999,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#5B4BC4',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  badgeComplete: {
    backgroundColor: '#2E9E5B',
    minWidth: 26,
    width: 26,
    height: 26,
    borderRadius: 13,
    paddingHorizontal: 0,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
});
