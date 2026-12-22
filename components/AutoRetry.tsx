import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleProp, Text, TextStyle, View, ViewStyle } from 'react-native';

// Load fail ho to Retry button nahi dikhta (Varun, 22 Dec 2026):
// app khud ruk-ruk kar dobara try karta rehta hai jab tak data
// na aa jaye, user ko kuch dabana nahi padta.
export function AutoRetry({
  onRetry,
  style,
  textStyle,
}: {
  onRetry?: (() => void) | null | undefined;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const retryRef = useRef(onRetry);
  retryRef.current = onRetry;

  useEffect(() => {
    if (!retryRef.current) return;
    let waitMs = 2000;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      retryRef.current?.();
      waitMs = Math.min(waitMs * 2, 15000);
      timer = setTimeout(tick, waitMs);
    };
    timer = setTimeout(tick, waitMs);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, justifyContent: 'center' }, style]}
      accessibilityLabel="Loading"
    >
      <ActivityIndicator size="small" color="#5B4BC4" />
      <Text style={[{ color: '#5B4BC4', fontWeight: '700' }, textStyle]}>Loading...</Text>
    </View>
  );
}
