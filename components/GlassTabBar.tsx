import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UnreadBadge } from '@/components/chat/UnreadBadge';

export interface GlassTabItem {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  active: boolean;
  onPress: () => void;
  /** Red unread dot with count on the icon (Messages tab). */
  badge?: number;
}

// Scroll content needs this much bottom room so the last item can
// scroll clear of the floating bar.
export const GLASS_TAB_BAR_SPACE = 104;

/**
 * Floating light pastel glass pill tab bar (#F6F4FD, blue active)
 * matching the student-home design bar, identical for student,
 * expert and admin. It overlays the screen (absolute) so content
 * scrolls behind it, and the pill blurs whatever passes underneath
 * instead of sitting in its own separate section.
 *
 * Bubble indicator (Varun, 21 Dec 2026): a soft bubble sits behind
 * the active tab. Tapping another tab slides the bubble across
 * every tab in between, and the tab action runs immediately on
 * tap while the bubble is still sliding, so the page opens at
 * once. Tapping again mid-slide retargets the bubble and opens
 * that tab at once. The bar itself never moves: tab screens
 * turant badalti hain (see the layouts), koi cross-fade nahi,
 * isliye purani screen ka ghost nayi ke upar nahi dikhta.
 *
 * Android blur needs the content wrapped in a BlurTargetView and
 * handed over as blurTarget. Real blur runs on Android 12+; older
 * phones (Android 10/11) keep the translucent glass gradient, which
 * still shows content moving behind it without the heavy blur cost
 * on weak GPUs. Without a blurTarget the gradient alone is used.
 */
export function GlassTabBar({
  items,
  blurTarget,
}: {
  items: GlassTabItem[];
  blurTarget?: React.RefObject<React.ElementRef<typeof View> | null>;
}) {
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  // Sirf khuli (focused) screen ka bar dikhe: stack me neeche padi
  // Home screen ka bar Community ke bar ke neeche dusra bar bankar
  // dikh raha tha (Varun, 25 Dec 2026). Focus jaate hi bar gayab,
  // wapas aate hi phir wahi ek bar.
  const [screenFocused, setScreenFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setScreenFocused(true);
      return () => setScreenFocused(false);
    }, []),
  );
  const [barWidth, setBarWidth] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  // -1 on pages with no tab of their own (SOS): no bubble shows
  // until a tab is tapped, then it slides in from the left edge.
  const activeIndex = items.findIndex((item) => item.active);
  const activeKey = items[activeIndex]?.key;
  // What the bubble is on right now. Starts on the active tab and
  // moves the moment a tab is tapped, before the page changes.
  const [selectedKey, setSelectedKey] = useState(activeKey);
  const [bubbleX] = useState(() => new Animated.Value(0));
  const placedRef = useRef(false);
  const targetIndexRef = useRef(activeIndex);
  const pendingTokenRef = useRef(0);
  const pendingRef = useRef(false);
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  // Touch-down aur release dono handlePress bulate hain; dusri
  // baar wahi tap dobara navigation na kare, isliye yaad rakho.
  const lastTapRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  const itemWidth = barWidth > 0 && items.length > 0 ? (barWidth - 16) / items.length : 0;

  // The bar floats over content, so hide it while typing instead of
  // letting it ride up over the keyboard and cover the input.
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (alive) setReducedMotion(enabled);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const slideBubbleTo = useCallback(
    (index: number, onArrive?: () => void) => {
      targetIndexRef.current = index;
      if (!itemWidth || reducedMotion) {
        bubbleX.setValue(index * itemWidth);
        onArrive?.();
        return;
      }
      animationRef.current?.stop();
      // Har doori par ek hi tez time: pehle doori badhne par bubble
      // dheere hota tha (1 se 4 par 415ms), isliye door wala tab
      // lag karta lagta tha (Varun, 23 Dec 2026). Bubble ab bhi
      // beech wale tab paar karke slide hota hai, bas speed
      // doori ke saath badh jaati hai taaki time hamesha utna hi
      // rahe aur screen single click me turant khule.
      // Exact level (Varun, 23 Dec 2026): bubble dikhe bhi aur
      // app fast bhi lage. 48ms (pehle ka 30%) mein slide dikhta hai, par
      // screen pehle hi badal chuki hoti hai, isliye slow kabhi
      // nahi lagta aur bubble peeche bhi nahi rehta.
      const animation = Animated.timing(bubbleX, {
        toValue: index * itemWidth,
        duration: 48,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      animationRef.current = animation;
      animation.start(() => {
        // Animation beech me ruk jaye (screen badal gayi, naya tap
        // aa gaya) tab bhi onArrive chalao: pehle sirf finished par
        // chalta tha, isliye pending hamesha atka rehta tha aur
        // Home khula hone par bhi Community selected dikhta tha
        // (Varun, 25 Dec 2026).
        onArrive?.();
      });
    },
    [bubbleX, itemWidth, reducedMotion],
  );

  // Coming back to this screen (for example returning from
  // Settings) puts the bubble back on the screen's own tab.
  useFocusEffect(
    useCallback(() => {
      // Jo screen khuli hai wahi tab selected dikhe, hamesha.
      // Focus aate hi purana tap/pending bhool jao: pehle pending
      // atka ho to ye sync ruk jata tha aur Home par Community
      // selected dikhta tha (Varun, 25 Dec 2026).
      pendingRef.current = false;
      pendingTokenRef.current += 1;
      setSelectedKey(activeKey);
      targetIndexRef.current = activeIndex;
      if (placedRef.current && itemWidth) slideBubbleTo(activeIndex);
    }, [activeIndex, activeKey, itemWidth, slideBubbleTo]),
  );

  // The page changed the active tab some other way (deep link, tab
  // param): follow it, unless a tap is already travelling.
  useEffect(() => {
    if (pendingRef.current) return;
    setSelectedKey(activeKey);
    if (placedRef.current && itemWidth) slideBubbleTo(activeIndex);
  }, [activeIndex, activeKey, itemWidth, slideBubbleTo]);

  const handlePress = (item: GlassTabItem, index: number, at: number) => {
    // Ek hi tap ke touch-down aur release me se sirf pehla chale.
    const now = at;
    if (lastTapRef.current.key === item.key && now - lastTapRef.current.at < 300) return;
    lastTapRef.current = { key: item.key, at: now };
    if (item.key === selectedKey && !pendingRef.current) {
      item.onPress();
      return;
    }
    // Latest tap wins: the bubble retargets to the tapped tab and
    // the tab action runs immediately, in the same tap, while the
    // bubble slide (same duration/design) plays alongside it.
    // pendingRef only guards the focus/active sync effects until
    // the bubble arrives; it no longer delays navigation.
    const token = pendingTokenRef.current + 1;
    pendingTokenRef.current = token;
    pendingRef.current = true;
    // Pehle screen badlo, phir bubble: bar ka re-render navigation
    // ko ek frame bhi peeche na kare.
    item.onPress();
    setSelectedKey(item.key);
    slideBubbleTo(index, () => {
      if (pendingTokenRef.current !== token) return;
      pendingRef.current = false;
    });
  };

  // Tap chal raha ho tabhi tapped tab selected dikhe; warna khuli
  // screen ka apna tab hi selected hai. Isse purani selected state
  // kabhi galat tab nahi dikha sakti.
  const effectiveSelectedKey = pendingRef.current ? selectedKey : activeKey;

  if (keyboardVisible || !screenFocused) return null;

  return (
    <View
      style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 12) }]}
      pointerEvents="box-none"
    >
      <View style={styles.shadow}>
        <BlurView
          intensity={95}
          tint="light"
          blurMethod="dimezisBlurViewSdk31Plus"
          blurTarget={blurTarget}
          style={styles.bar}
        >
          <LinearGradient
            colors={['rgba(246,244,253,0.55)', 'rgba(233,223,248,0.45)', 'rgba(246,234,210,0.40)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.gradient}
            onLayout={(event) => {
              const width = event.nativeEvent.layout.width;
              if (!width || width === barWidth) return;
              setBarWidth(width);
              // First measure and every resize (rotation, Peer tab
              // appearing): place the bubble straight on its tab.
              const nextItemWidth = items.length > 0 ? (width - 16) / items.length : 0;
              bubbleX.setValue(targetIndexRef.current * nextItemWidth);
              placedRef.current = true;
            }}
          >
            {/* Soft colour blobs inside the glass, app pastel
                colours only, like the reference pill. */}
            <View pointerEvents="none" style={[styles.blob, styles.blobLavender]} />
            <View pointerEvents="none" style={[styles.blob, styles.blobPeach]} />
            <View pointerEvents="none" style={[styles.blob, styles.blobBlue]} />
            <View pointerEvents="none" style={styles.gloss} />
            {itemWidth > 0 && effectiveSelectedKey !== undefined && (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.bubble,
                  { width: itemWidth, transform: [{ translateX: bubbleX }] },
                ]}
              >
                <LinearGradient
                  colors={['rgba(147,197,253,0.60)', 'rgba(196,181,253,0.50)']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.bubbleFill}
                />
              </Animated.View>
            )}
            {items.map((item, index) => {
              const selected = item.key === effectiveSelectedKey;
              return (
                <TouchableOpacity
                  activeOpacity={0.7}
                  key={item.key}
                  delayPressIn={0}
                  onPressIn={(event) => handlePress(item, index, event.nativeEvent.timestamp)}
                  onPress={(event) => handlePress(item, index, event.nativeEvent.timestamp)}
                  accessibilityRole="tab"
                  accessibilityLabel={item.badge ? `${item.label}, ${item.badge} new` : item.label}
                  accessibilityState={{ selected }}
                  style={styles.item}
                >
                  <View style={styles.iconWrap}>
                    <Ionicons
                      name={item.icon}
                      size={22}
                      color={selected ? '#2E6BD8' : '#6E6A85'}
                    />
                    <UnreadBadge count={item.badge ?? 0} />
                  </View>
                  <Text
                    style={[styles.label, selected && styles.labelActive, { flexShrink: 1 }]}
                   numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </LinearGradient>
        </BlurView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 18,
    paddingTop: 6,
    zIndex: 50,
    elevation: 8,
  },
  shadow: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 560,
    borderRadius: 32,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 8,
  },
  bar: {
    borderRadius: 32,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.65)',
  },
  gradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  blob: {
    position: 'absolute',
    borderRadius: 999,
  },
  blobLavender: {
    width: 150,
    height: 150,
    left: -45,
    bottom: -95,
    backgroundColor: 'rgba(196,181,253,0.35)',
  },
  blobPeach: {
    width: 130,
    height: 130,
    right: -35,
    top: -85,
    backgroundColor: 'rgba(253,186,116,0.30)',
  },
  blobBlue: {
    width: 110,
    height: 110,
    right: 90,
    bottom: -80,
    backgroundColor: 'rgba(147,197,253,0.28)',
  },
  gloss: {
    position: 'absolute',
    left: 14,
    right: 14,
    top: 3,
    height: 18,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  bubble: {
    position: 'absolute',
    left: 8,
    top: 8,
    bottom: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.80)',
    overflow: 'hidden',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  bubbleFill: {
    flex: 1,
    borderRadius: 999,
  },
  item: {
    flex: 1,
    minHeight: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    paddingHorizontal: 2,
    zIndex: 1,
  },
  iconWrap: {
    position: 'relative',
  },
  label: {
    fontSize: 11,
    fontWeight: '500',
    color: '#4B4560',
    marginTop: 3,
  },
  labelActive: {
    color: '#2E6BD8',
    fontWeight: '700',
  },
});
