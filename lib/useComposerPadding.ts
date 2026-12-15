import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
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
