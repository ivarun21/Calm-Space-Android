import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type * as React from 'react';
import {
  Dimensions, Keyboard, Platform, UIManager, useWindowDimensions,
  type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Bottom padding for a chat composer so its background touches the
// very bottom of the screen and the input/send button sit just above
// the gesture/navigation area. While the keyboard is open the window
// already shrinks (Android resize mode), so only the small breathing
// gap stays — keeping the full inset would float the composer above
// the keyboard with a dead strip under it.
export const COMPOSER_MIN_BOTTOM_GAP = 14;

export function composerBottomPadding(insetsBottom: number, keyboardVisible: boolean): number {
  const safeInset = Number.isFinite(insetsBottom) ? Math.max(0, insetsBottom) : 0;
  if (keyboardVisible) {
    // Keyboard khula ho to bhi composer thoda upar rakho taaki har phone
    // par poora input + Send dikhe. Safe-area inset ka hissa bhi rakho
    // (gesture bar wale phone), lekin poora inset nahi: 3-button nav
    // wale phone par keyboard nav bar ke upar baithta hai, poora inset
    // composer ko keyboard se bahut upar tairta chhod dega.
    // Varun (20 Dec, nayi APK phone test): input/send box keyboard ke
    // neeche aa raha tha, thoda aur upar chahiye taaki clear dikhe.
    return Math.max(18, Math.min(safeInset, 24));
  }
  return Math.max(safeInset, COMPOSER_MIN_BOTTOM_GAP);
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
  keyboardTopY?: number;
}): number {
  const { keyboardHeight, baselineHeight, currentHeight, keyboardTopY } = input;
  if (!Number.isFinite(keyboardHeight) || keyboardHeight <= 0) return 0;
  // Samsung (One UI) par keyboard ki reported height aur window resize
  // ka hisaab aksar mismatch hota hai: suggestion/toolbar strip height
  // mein nahi aati, ya resize keyboard se zyada/kaam hota hai, isliye
  // height-baseline wala inset kam pad jaata tha aur input/send button
  // keyboard ke peeche chhup jaata tha. Keyboard ka top (screenY)
  // seedha naap hai: container ke neeche se keyboard top tak jitni
  // jagah keyboard gher raha hai, utna hi inset chahiye. Resize ho
  // gaya ho to ye lagbhag 0 aata hai, overlay ho to poori unchai.
  const alreadyResized = Math.max(0, baselineHeight - currentHeight);
  const byHeight = Math.max(0, Math.round(keyboardHeight - alreadyResized));
  if (typeof keyboardTopY === 'number' && Number.isFinite(keyboardTopY) && keyboardTopY > 0) {
    // Dono hisaab mein se bada lo: kisi phone par height wala sahi
    // hota hai, Samsung par top wala. Chhota lene se input phir
    // keyboard ke peeche reh sakta hai.
    const obstruction = Math.round(currentHeight - keyboardTopY);
    return Math.min(Math.max(byHeight, obstruction), Math.round(keyboardHeight) + 96);
  }
  return byHeight;
}

// Keyboard ki reported unchai kuch phone par suggestion strip jitni
// kam aati hai, composer ka neeche wala hissa keyboard ke peeche reh
// jaata tha (Varun, 20 Dec phone test). Itna extra lift har jagah
// input ko keyboard ke upar saaf dikhata hai.
export const KEYBOARD_COMPOSER_LIFT = 8;

// Keyboard khulte samay window resize aur keyboard event alag-alag
// pal par aate hain: beech mein inset ek pal poori keyboard unchai,
// agle pal lagbhag 0 ho jaata tha. Sheet/input usi ke saath uchhalta
// tha, peeche ki feed dikh jaati thi aur do input jaise lagte the
// (Varun ka comments video, 19 Dec, phir 21 Dec). Isliye keyboard
// khula rehte hue naya inset thoda ruk kar (settle hokar) lagta hai;
// keyboard band hone par inset turant 0 hota hai taaki input apni
// asal jagah par wapas aa jaye.
export const KEYBOARD_INSET_SETTLE_MS = 90;

export function shouldApplyInsetImmediately(keyboardHeight: number): boolean {
  // Sirf keyboard band hone par turant; khula rehte hue har badlav
  // settle hokar lagega, chahe woh 0 ki taraf hi kyun na ho (window
  // resize beech mein inset ko 0 karke phir wapas la sakta hai).
  return keyboardHeight <= 0;
}

/** Android par composer ko keyboard ke theek upar rakho; keyboard
 *  band hote hi wapas neeche. iOS par KeyboardAvoidingView padding
 *  ye kaam karta hai, isliye wahan 0. */
export function useKeyboardComposerInset(): number {
  const { height: windowHeight } = useWindowDimensions();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [keyboardTopY, setKeyboardTopY] = useState(0);
  const [baselineHeight, setBaselineHeight] = useState(windowHeight);
  // Keyboard band hone ke baad bhi kuch phone par changeFrame event
  // chhoti unchai ke saath baad mein aata hai; bina is guard ke woh
  // inset ko phir se chhota sa upar kar deta tha aur comments input
  // apni asal jagah par wapas nahi aata tha (Varun, 20 Dec).
  const keyboardVisibleRef = useRef(false);

  // Baseline sirf sabse badi window height rakho. Keyboard khulne par
  // resize mode window chhoti kar deta hai; woh chhoti height baseline
  // ban jaaye to inset poori keyboard height jitna ho jaata tha aur
  // input kabhi zyada upar, kabhi neeche reh jaata tha (Varun, 20 Dec).
  // Render ke dauraan hi badi height pakad lo (prev-value pattern):
  // isi render ka inset sahi baseline se banta hai, ref padhna nahi padta.
  if (keyboardHeight === 0 && windowHeight > baselineHeight) {
    setBaselineHeight(windowHeight);
  }

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (event) => {
      keyboardVisibleRef.current = true;
      setKeyboardHeight(event.endCoordinates?.height ?? 0);
      setKeyboardTopY(event.endCoordinates?.screenY ?? 0);
    });
    // Emoji panel / suggestion bar khulne se keyboard ki unchai badal
    // jaati hai; bina iske composer nayi unchai ke peeche chhup jaata tha.
    // Sirf tab jab keyboard khula ho: band hone ke baad aane wala
    // changeFrame inset ko zinda nahi karega.
    const changeFrame = Keyboard.addListener('keyboardDidChangeFrame', (event) => {
      if (!keyboardVisibleRef.current) return;
      const height = event.endCoordinates?.height ?? 0;
      if (height > 0) {
        // Keyboard khulte samay beech ki heights baar-baar aati hain;
        // har chhota badlav lene se input jhatke khaata tha aur poori
        // chat screen baar-baar render hoti thi. Sirf saaf farq lo.
        setKeyboardHeight((prev) => (Math.abs(prev - height) > 24 ? height : prev));
        const topY = event.endCoordinates?.screenY ?? 0;
        if (topY > 0) setKeyboardTopY((prev) => (Math.abs(prev - topY) > 24 ? topY : prev));
      } else {
        keyboardVisibleRef.current = false;
        setKeyboardHeight(0);
        setKeyboardTopY(0);
      }
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      keyboardVisibleRef.current = false;
      setKeyboardHeight(0);
      setKeyboardTopY(0);
    });
    return () => {
      show.remove();
      changeFrame.remove();
      hide.remove();
    };
  }, []);

  const rawInset = Platform.OS !== 'android' ? 0 : keyboardComposerInset({
    keyboardHeight,
    baselineHeight,
    currentHeight: windowHeight,
    keyboardTopY,
  });
  const targetInset = rawInset > 0 ? rawInset + KEYBOARD_COMPOSER_LIFT : 0;

  // Settle karke lagao (upar KEYBOARD_INSET_SETTLE_MS wali wajah):
  // keyboard khula rehte hue target baar-baar badle to sirf aakhri
  // sthir value lagti hai, sheet beech mein uchhalti nahi. Keyboard
  // band hote hi 0 turant lagta hai. Animation nahi hai, isliye
  // har frame render wala purana slow wala masla bhi nahi aata.
  const [appliedInset, setAppliedInset] = useState(0);
  // Keyboard band hote hi inset isi render mein 0 (prev-value pattern),
  // taaki dobara khulne par purana inset ek pal ke liye na dikhe.
  if (shouldApplyInsetImmediately(keyboardHeight) && appliedInset !== 0) {
    setAppliedInset(0);
  }
  useEffect(() => {
    if (shouldApplyInsetImmediately(keyboardHeight)) return undefined;
    if (targetInset === appliedInset) return undefined;
    const timer = setTimeout(() => setAppliedInset(targetInset), KEYBOARD_INSET_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [targetInset, keyboardHeight, appliedInset]);

  return appliedInset;
}

/** Scroll content ke neeche kitni jagah chhodo taaki aakhri field bhi
 *  keyboard ke upar tak scroll ho sake. */
export function scrollPaddingAboveKeyboard(basePadding: number, keyboardInset: number): number {
  const base = Number.isFinite(basePadding) ? Math.max(0, basePadding) : 0;
  const inset = Number.isFinite(keyboardInset) ? Math.max(0, keyboardInset) : 0;
  return base + inset;
}

/**
 * Form/toolkit screens ke liye keyboard-safe scroll.
 *
 * Edge-to-edge Android par window keyboard se chhoti nahi hoti, isliye
 * sirf KeyboardAvoidingView (behavior height/undefined) se input
 * keyboard ke peeche chhup jaata tha — chat mein jo manual inset kaam
 * karta hai wahi yahan hai:
 *  - `keyboardInset` ko screen/modal container ke paddingBottom mein
 *    lagao: poora scroll area keyboard ke upar aa jaata hai, badi
 *    keyboard height par bhi.
 *  - ScrollView ko `scrollRef` + `onScroll` do aur har TextInput ke
 *    onFocus par `scrollFocusedIntoView` bulao: focus wala field
 *    keyboard khulne ke baad naap kar scroll se upar laaya jaata hai,
 *    taaki password jaisa neeche wala field bhi turant dikhe.
 * iOS par KeyboardAvoidingView padding viewport chhota karta hai,
 * inset 0 rehta hai, lekin focus-scroll wahan bhi kaam karta hai.
 */
export function useKeyboardSafeScroll() {
  const keyboardInset = useKeyboardComposerInset();
  const scrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const offsetRef = useRef(0);
  const insetRef = useRef(keyboardInset);
  useLayoutEffect(() => {
    insetRef.current = keyboardInset;
  });
  const keyboardHeightRef = useRef(0);
  const keyboardVisibleRef = useRef(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (event) => {
      keyboardVisibleRef.current = true;
      keyboardHeightRef.current = event.endCoordinates?.height ?? 0;
    });
    const changeFrame = Keyboard.addListener('keyboardDidChangeFrame', (event) => {
      // Band hone ke baad aane wala changeFrame unchai zinda na kare.
      if (!keyboardVisibleRef.current) return;
      const height = event.endCoordinates?.height ?? 0;
      if (height > 0) keyboardHeightRef.current = height;
      else {
        keyboardVisibleRef.current = false;
        keyboardHeightRef.current = 0;
      }
    });
    const hide = Keyboard.addListener(hideEvent, () => {
      keyboardVisibleRef.current = false;
      keyboardHeightRef.current = 0;
    });
    return () => {
      show.remove();
      changeFrame.remove();
      hide.remove();
    };
  }, []);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offsetRef.current = event.nativeEvent.contentOffset.y;
  }, []);

  const scrollFocusedIntoView = useCallback((event: { target?: unknown }) => {
    const target = event?.target;
    if (typeof target !== 'number') return;
    // Keyboard khulne + inset lagne ke baad naapo; turant naapne par
    // field abhi purani jagah par hota hai.
    setTimeout(() => {
      try {
        UIManager.measureInWindow(target, (_x, y, _width, height) => {
          const windowHeight = Dimensions.get('window').height;
          // Neeche keyboard kitni jagah gher raha hai: Android par
          // manual inset (resize ho gaya ho to 0, window khud chhoti
          // hai), iOS par poori keyboard unchai.
          const obstruction = Platform.OS === 'ios'
            ? keyboardHeightRef.current
            : insetRef.current;
          const visibleBottom = windowHeight - obstruction - 16;
          const fieldBottom = y + height;
          if (fieldBottom > visibleBottom) {
            scrollRef.current?.scrollTo({
              y: Math.max(0, offsetRef.current + (fieldBottom - visibleBottom) + 24),
              animated: true,
            });
          }
        });
      } catch {
        // Naap fail ho to bhi container padding field ko keyboard ke
        // upar rakhta hai; user scroll kar sakta hai. Raw error nahi.
      }
    }, 380);
  }, []);

  return { keyboardInset, scrollRef, onScroll, scrollFocusedIntoView };
}
