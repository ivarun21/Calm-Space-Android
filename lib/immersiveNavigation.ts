// Immersive Android navigation bar.
// Hidden by default; an edge swipe reveals it briefly (overlay-swipe),
// then Android hides it again on its own.
import { AppState, Keyboard, Platform } from 'react-native';
import * as NavigationBar from 'expo-navigation-bar';

export async function hideNavigationBar(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    // Bright theme only: white bar with dark buttons even when the
    // phone is in dark mode (edge swipe reveals it briefly).
    await NavigationBar.setBackgroundColorAsync('#FFFFFF');
    await NavigationBar.setButtonStyleAsync('dark');
    await NavigationBar.setBehaviorAsync('overlay-swipe');
    await NavigationBar.setVisibilityAsync('hidden');
  } catch {
    // Older devices / Expo Go may reject this; the bar simply stays visible.
  }
}

// Keyboard, dialogs, pickers, camera and scrolling can make Android
// show the bar again,
// mostly on older phones. Keep putting it back: right away after the
// keyboard closes, and shortly after anything reveals it, so an edge
// swipe still shows it for a moment before it hides itself.
export function keepNavigationBarHidden(): () => void {
  if (Platform.OS !== 'android') return () => {};

  let timer: ReturnType<typeof setTimeout> | null = null;
  const hideSoon = (delay: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void hideNavigationBar(), delay);
  };

  void hideNavigationBar();
  const subs = [
    AppState.addEventListener('change', (state) => {
      if (state === 'active') hideSoon(50);
    }),
    Keyboard.addListener('keyboardDidShow', () => hideSoon(350)),
    Keyboard.addListener('keyboardDidHide', () => hideSoon(50)),
  ];
  try {
    subs.push(
      NavigationBar.addVisibilityListener(({ visibility }) => {
        if (visibility === 'visible') hideSoon(1200);
      }),
    );
  } catch {
    // Visibility events are a bonus; the listeners above still cover it.
  }

  return () => {
    if (timer) clearTimeout(timer);
    subs.forEach((sub) => sub.remove());
  };
}
