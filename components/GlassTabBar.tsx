import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Keyboard,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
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

export const GLASS_TAB_BAR_SPACE = 104;

/**
 * Floating pastel glass pill, same colours/routes for every panel.
 * Liquid water-glass bubble (Varun, 29 Dec 2026): tap par bubble
 * slide hota hai, ungli ghaseetne par bubble ungli ke saath bada
 * hokar chalta hai aur chhodne par sabse paas wale tab par baith
 * kar wahi tab kholta hai. Bar khud kabhi nahi hilta. Halka rakha
 * hai: sirf native-driver transform, koi extra blur nahi, taaki
 * purane phone par bhi smooth chale.
 */
/**
 * Selected tab ka icon halka sa uchhal kar bada hota hai
 * (Varun, 29 Dec 2026). Sirf native-driver transform hai,
 * purane phone par bhi halka rahega. Reduced motion par
 * seedha bada dikhta hai, animation nahi.
 */
function AnimatedTabIcon({
  item,
  selected,
  reducedMotion,
}: {
  item: GlassTabItem;
  selected: boolean;
  reducedMotion: boolean;
}) {
  const [scale] = useState(() => new Animated.Value(selected ? 1.12 : 1));
  const [lift] = useState(() => new Animated.Value(selected ? -2 : 0));
  const firstRef = useRef(true);
  useEffect(() => {
    if (firstRef.current) {
      firstRef.current = false;
      scale.setValue(selected ? 1.12 : 1);
      lift.setValue(selected ? -2 : 0);
      return;
    }
    if (reducedMotion) {
      scale.setValue(selected ? 1.12 : 1);
      lift.setValue(selected ? -2 : 0);
      return;
    }
    Animated.parallel([
      Animated.sequence([
        Animated.timing(scale, {
          toValue: selected ? 1.28 : 0.94,
          duration: 110,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(scale, {
          toValue: selected ? 1.12 : 1,
          friction: 6,
          tension: 180,
          useNativeDriver: true,
        }),
      ]),
      Animated.spring(lift, {
        toValue: selected ? -2 : 0,
        friction: 7,
        tension: 180,
        useNativeDriver: true,
      }),
    ]).start();
  }, [selected, reducedMotion, scale, lift]);
  return (
    <Animated.View
      style={[
        styles.iconWrap,
        { transform: [{ scale }, { translateY: lift }] },
      ]}
    >
      <Ionicons
        name={item.icon}
        size={22}
        color={selected ? '#2E6BD8' : '#6E6A85'}
      />
      <UnreadBadge count={item.badge ?? 0} />
    </Animated.View>
  );
}

export function GlassTabBar({
  items,
  blurTarget,
  hidden = false,
}: {
  items: GlassTabItem[];
  blurTarget?: React.RefObject<React.ElementRef<typeof View> | null>;
  /** Bar mounted rehta hai, sirf dikhta nahi (bubble jagah yaad). */
  hidden?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [barWidth, setBarWidth] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [dragKey, setDragKey] = useState<string | undefined>(undefined);

  const activeIndex = items.findIndex((item) => item.active);
  const activeKey = items[activeIndex]?.key;
  const [selectedKey, setSelectedKey] = useState(activeKey);
  const [bubbleX] = useState(() => new Animated.Value(0));
  const [bubbleScale] = useState(() => new Animated.Value(1));
  const placedRef = useRef(false);
  const targetIndexRef = useRef(activeIndex);
  const pendingTokenRef = useRef(0);
  const pendingRef = useRef(false);
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  const lastTapRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const draggingRef = useRef(false);

  const itemWidth = barWidth > 0 && items.length > 0 ? (barWidth - 16) / items.length : 0;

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

  const scaleBubble = useCallback(
    (to: number) => {
      Animated.timing(bubbleScale, {
        toValue: reducedMotion ? 1 : to,
        duration: 110,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    },
    [bubbleScale, reducedMotion],
  );

  const slideBubbleTo = useCallback(
    (index: number, onArrive?: () => void) => {
      targetIndexRef.current = index;
      if (!itemWidth || reducedMotion) {
        bubbleX.setValue(index * itemWidth);
        onArrive?.();
        return;
      }
      animationRef.current?.stop();
      const animation = Animated.timing(bubbleX, {
        toValue: index * itemWidth,
        duration: 160,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      animationRef.current = animation;
      animation.start(() => onArrive?.());
    },
    [bubbleX, itemWidth, reducedMotion],
  );

  // Screen badli (ya bar wapas dikha): purana pending tap bhool
  // jao, bubble naye active tab par slide ho — bar wahi ek hai.
  useEffect(() => {
    if (hidden) return;
    pendingRef.current = false;
    pendingTokenRef.current += 1;
    setSelectedKey(activeKey);
    targetIndexRef.current = activeIndex;
    if (placedRef.current && itemWidth) slideBubbleTo(activeIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden]);

  useEffect(() => {
    if (pendingRef.current || draggingRef.current) return;
    setSelectedKey(activeKey);
    if (placedRef.current && itemWidth) slideBubbleTo(activeIndex);
  }, [activeIndex, activeKey, itemWidth, slideBubbleTo]);

  const handlePress = useCallback(
    (item: GlassTabItem, index: number, at: number, force = false) => {
      const now = at;
      if (!force && lastTapRef.current.key === item.key && now - lastTapRef.current.at < 300) return;
      lastTapRef.current = { key: item.key, at: now };
      if (item.key === selectedKey && !pendingRef.current && !force) {
        item.onPress();
        return;
      }
      const token = pendingTokenRef.current + 1;
      pendingTokenRef.current = token;
      pendingRef.current = true;
      item.onPress();
      setSelectedKey(item.key);
      slideBubbleTo(index, () => {
        if (pendingTokenRef.current !== token) return;
        pendingRef.current = false;
      });
    },
    [selectedKey, slideBubbleTo],
  );

  // PanResponder ek baar banta hai; latest values ref se padhta hai.
  const dragStateRef = useRef({ items, itemWidth, handlePress, scaleBubble, slideBubbleTo });
  dragStateRef.current = { items, itemWidth, handlePress, scaleBubble, slideBubbleTo };
  const dragStartXRef = useRef(0);
  const [panResponder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_event, gesture) =>
        Math.abs(gesture.dx) > 7 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderGrant: () => {
        draggingRef.current = true;
        dragStartXRef.current = targetIndexRef.current * dragStateRef.current.itemWidth;
        animationRef.current?.stop();
        dragStateRef.current.scaleBubble(1.14);
      },
      onPanResponderMove: (_event, gesture) => {
        const { items: tabs, itemWidth: width } = dragStateRef.current;
        if (!width || tabs.length === 0) return;
        const x = dragStartXRef.current + gesture.dx;
        const clamped = Math.max(0, Math.min(x, (tabs.length - 1) * width));
        bubbleX.setValue(clamped);
        const nearest = Math.round(clamped / width);
        setDragKey(tabs[nearest]?.key);
      },
      onPanResponderRelease: (event, gesture) => {
        const { items: tabs, itemWidth: width, handlePress: press, scaleBubble: scale } =
          dragStateRef.current;
        draggingRef.current = false;
        setDragKey(undefined);
        scale(1);
        if (!width || tabs.length === 0) return;
        const x = dragStartXRef.current + gesture.dx;
        const clamped = Math.max(0, Math.min(x, (tabs.length - 1) * width));
        const nearest = Math.round(clamped / width);
        const item = tabs[nearest];
        if (item) press(item, nearest, event.nativeEvent.timestamp, true);
      },
      onPanResponderTerminate: () => {
        draggingRef.current = false;
        setDragKey(undefined);
        dragStateRef.current.scaleBubble(1);
        dragStateRef.current.slideBubbleTo(targetIndexRef.current);
      },
    }),
  );

  const effectiveSelectedKey = dragKey ?? (pendingRef.current ? selectedKey : activeKey);

  if (keyboardVisible || hidden) return null;

  return (
    <View
      style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 14) }]}
      pointerEvents="box-none"
    >
      <View style={styles.shadow}>
        <BlurView
          intensity={55}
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
              const nextItemWidth = items.length > 0 ? (width - 16) / items.length : 0;
              bubbleX.setValue(targetIndexRef.current * nextItemWidth);
              placedRef.current = true;
            }}
            {...panResponder.panHandlers}
          >
            <View pointerEvents="none" style={[styles.blob, styles.blobLavender]} />
            <View pointerEvents="none" style={[styles.blob, styles.blobPeach]} />
            <View pointerEvents="none" style={[styles.blob, styles.blobBlue]} />
            <View pointerEvents="none" style={styles.gloss} />
            {itemWidth > 0 && effectiveSelectedKey !== undefined && (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.bubble,
                  {
                    width: itemWidth,
                    transform: [
                      { translateX: bubbleX },
                      { scaleX: bubbleScale },
                      { scaleY: bubbleScale },
                    ],
                  },
                ]}
              >
                <LinearGradient
                  colors={[
                    'rgba(255,255,255,0.72)',
                    'rgba(147,197,253,0.42)',
                    'rgba(196,181,253,0.46)',
                  ]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.bubbleFill}
                >
                  <View pointerEvents="none" style={styles.bubbleGloss} />
                  <View pointerEvents="none" style={styles.bubbleEdge} />
                </LinearGradient>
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
                  <AnimatedTabIcon
                    item={item}
                    selected={selected}
                    reducedMotion={reducedMotion}
                  />
                  <Text
                    style={[styles.label, selected && styles.labelActive, { flexShrink: 1 }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.55}
                    maxFontSizeMultiplier={1.15}
                  >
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
    paddingHorizontal: 20,
    paddingTop: 6,
    zIndex: 50,
    elevation: 8,
  },
  shadow: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 560,
    borderRadius: 999,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 8,
  },
  bar: {
    borderRadius: 999,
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
    top: 4,
    bottom: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.90)',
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
  bubbleGloss: {
    position: 'absolute',
    left: 10,
    right: 18,
    top: 3,
    height: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  bubbleEdge: {
    position: 'absolute',
    left: 4,
    right: 4,
    bottom: 3,
    height: 10,
    borderRadius: 999,
    borderBottomWidth: 2,
    borderBottomColor: 'rgba(147,197,253,0.55)',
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
