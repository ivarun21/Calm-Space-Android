import { useEffect, useLayoutEffect, useRef } from 'react';
import type { StyleProp, TextStyle, ViewStyle } from 'react-native';

// Load fail ho to Retry button nahi dikhta (Varun, 22 Dec 2026):
// app khud ruk-ruk kar dobara try karta rehta hai jab tak data
// na aa jaye, user ko kuch dabana nahi padta.
export function AutoRetry({
  onRetry,
}: {
  onRetry?: (() => void) | null | undefined;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const retryRef = useRef(onRetry);
  useLayoutEffect(() => { retryRef.current = onRetry; }, [onRetry]);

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

  // Error par bhi spinner nahi: retry peeche chalta hai, cache/
  // shell screen par rehta hai aur data aate hi bhar jata hai.
  return null;
}
