import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { subscribeOnline, useOnline } from '@/lib/networkStatus';

// App-wide no-internet sign: soft pink bar while offline, soft
// green "Back online" bar on reconnect, then it hides and data
// refreshes. Light Evening Calm colours, ink text.
export default function OfflineBanner() {
  const online = useOnline();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [backOnline, setBackOnline] = useState(false);
  const wasOffline = useRef(false);
  const backOnlineTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slide = useRef(new Animated.Value(-80)).current;
  const visible = !online || backOnline;

  // The hide timer lives in a ref and is cleared on every state
  // change and on unmount. (Returning a cleanup from the subscribe
  // callback did nothing: subscribeOnline ignores return values.)
  useEffect(() => {
    const clearTimer = () => {
      if (backOnlineTimer.current) clearTimeout(backOnlineTimer.current);
      backOnlineTimer.current = null;
    };
    const unsubscribe = subscribeOnline((isOnline) => {
      clearTimer();
      if (!isOnline) {
        wasOffline.current = true;
        setBackOnline(false);
        return;
      }
      if (wasOffline.current) {
        wasOffline.current = false;
        setBackOnline(true);
        // Back online: refresh all data.
        void queryClient.invalidateQueries();
        backOnlineTimer.current = setTimeout(() => {
          backOnlineTimer.current = null;
          setBackOnline(false);
        }, 2200);
      }
    });
    return () => { clearTimer(); unsubscribe(); };
  }, [queryClient]);

  useEffect(() => {
    const anim = Animated.timing(slide, {
      toValue: visible ? 0 : -80,
      duration: 260,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [visible, slide]);

  if (!visible) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.banner,
        online ? styles.bannerOnline : styles.bannerOffline,
        { paddingTop: insets.top + 8, transform: [{ translateY: slide }] },
      ]}
      accessibilityRole="alert"
      accessibilityLabel={online ? 'Back online' : 'No internet connection'}
    >
      <View style={styles.row}>
        <Ionicons
          name={online ? 'wifi' : 'cloud-offline-outline'}
          size={18}
          color={online ? '#2E7D52' : '#9D174D'}
        />
        <Text style={[styles.text, online ? styles.textOnline : styles.textOffline]}>
          {online
            ? 'Back online'
            : 'No internet connection. Check your connection.'}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    elevation: 12,
    paddingBottom: 10,
    paddingHorizontal: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  bannerOffline: { backgroundColor: '#FBDCE6' },
  bannerOnline: { backgroundColor: '#DDF0E2' },
  text: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  textOffline: { color: '#9D174D' },
  textOnline: { color: '#2E7D52' },
});
