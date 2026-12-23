import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { subscribeOnline, useConnectionQuality } from '@/lib/networkStatus';

// App-wide internet sign: upar chhoti si bar hi dikhti hai, poori
// screen kabhi nahi rukti aur app peeche chalta rehta hai
// (Varun, 22 Dec 2026). Offline par soft pink, slow internet
// (2G/3G) par soft amber, wapas online par soft green "Back
// online" thodi der, phir bar gayab aur data refresh.
export default function OfflineBanner() {
  const quality = useConnectionQuality();
  const online = quality !== 'offline';
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [backOnline, setBackOnline] = useState(false);
  const wasOffline = useRef(false);
  const backOnlineTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [slide] = useState(() => new Animated.Value(-80));
  const visible = quality !== 'online' || backOnline;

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
        backOnline && online
          ? styles.bannerOnline
          : quality === 'slow'
            ? styles.bannerSlow
            : styles.bannerOffline,
        { paddingTop: insets.top + 8, transform: [{ translateY: slide }] },
      ]}
      accessibilityRole="alert"
      accessibilityLabel={backOnline && online ? 'Back online' : quality === 'slow' ? 'Slow internet connection' : 'No internet connection'}
    >
      <View style={styles.row}>
        <Ionicons
          name={backOnline && online ? 'wifi' : quality === 'slow' ? 'wifi-outline' : 'cloud-offline-outline'}
          size={18}
          color={backOnline && online ? '#2E7D52' : quality === 'slow' ? '#92400E' : '#9D174D'}
        />
        <Text style={[styles.text, backOnline && online ? styles.textOnline : quality === 'slow' ? styles.textSlow : styles.textOffline]}>
          {backOnline && online
            ? 'Back online'
            : quality === 'slow'
              ? 'Slow internet connection'
              : 'No internet connection'}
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
  bannerSlow: { backgroundColor: '#FDEBD3' },
  bannerOnline: { backgroundColor: '#DDF0E2' },
  text: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  textOffline: { color: '#9D174D' },
  textSlow: { color: '#92400E' },
  textOnline: { color: '#2E7D52' },
});
