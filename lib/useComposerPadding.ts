import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Bottom padding for a chat composer so its background touches the
// very bottom of the screen and the input/send button sit just above
// the gesture/navigation area. While the keyboard is open the window
// already shrinks (Android resize mode), so only the small breathing
// gap stays — keeping the full inset would float the composer above
// the keyboard with a dead strip under it.
export function composerBottomPadding(insetsBottom: number, keyboardVisible: boolean): number {
  if (keyboardVisible) return 10;
  return Math.max(insetsBottom, 10);
}

export function useComposerBottomPadding(): number {
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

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

  return composerBottomPadding(insets.bottom, keyboardVisible);
}

/**
 * Keyboard ke upar composer kitna uthana hai.
 * Naye Android (edge-to-edge) mein window keyboard se chhoti nahi hoti,
 * isliye composer keyboard ke peeche chhup jaata tha. Purane Android
 * mein resize mode window ko khud chhota kar deta hai. Dono haal mein
 * sahi unchai: keyboard ki unchai minus window jitni pehle hi chhoti
 * ho chuki hai. Resize ho gaya to 0, nahi hua to poori keyboard unchai.
 */
export function keyboardComposerInset(input: {
  keyboardHeight: number;
  baselineHeight: number;
  currentHeight: number;
}): number {
  const { keyboardHeight, baselineHeight, currentHeight } = input;
  if (!Number.isFinite(keyboardHeight) || keyboardHeight <= 0) return 0;
  const alreadyResized = Math.max(0, baselineHeight - currentHeight);
  return Math.max(0, Math.round(keyboardHeight - alreadyResized));
}

/** Android par composer ko keyboard ke theek upar rakho; keyboard
 *  band hote hi wapas neeche. iOS par KeyboardAvoidingView padding
 *  ye kaam karta hai, isliye wahan 0. */
export function useKeyboardComposerInset(): number {
  const { height: windowHeight } = useWindowDimensions();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const baselineRef = useRef(windowHeight);

  useEffect(() => {
    if (keyboardHeight === 0) baselineRef.current = windowHeight;
  }, [keyboardHeight, windowHeight]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboardHeight(event.endCoordinates?.height ?? 0);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardHeight(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  if (Platform.OS !== 'android') return 0;
  return keyboardComposerInset({
    keyboardHeight,
    baselineHeight: baselineRef.current,
    currentHeight: windowHeight,
  });
}
