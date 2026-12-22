import * as fs from 'fs';
import * as path from 'path';
import {
  composerBottomPadding,
  scrollPaddingAboveKeyboard,
  shouldApplyInsetImmediately,
  KEYBOARD_INSET_SETTLE_MS,
} from '@/lib/useComposerPadding';

// Varun ki list (16 Dec 2026) points 1, 2, 7, 12: toolkit ke sab
// section, register password aur chat composer keyboard ke peeche
// chhup jaate the (edge-to-edge Android par window resize nahi hoti,
// sirf KeyboardAvoidingView kaafi nahi), aur authenticator code box
// mein cursor nahi aata tha. Chat wala manual keyboard inset hi
// har jagah lagaya gaya hai.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const TOOLKIT_INPUT_SCREENS = [
  'src/features/toolkit/screens/three-minute-gratitude.tsx',
  'src/features/toolkit/screens/toolkit-grounding.tsx',
  'src/features/toolkit/screens/toolkit-focus.tsx',
];

describe('point 1: toolkit inputs keyboard ke upar', () => {
  it.each(TOOLKIT_INPUT_SCREENS)(
    '%s manual keyboard inset + focus-scroll use karta hai, Android height behavior nahi',
    (rel) => {
      const source = read(rel);
      expect(source).toContain('useKeyboardSafeScroll');
      expect(source).toContain('keyboardInset');
      expect(source).toContain('scrollFocusedIntoView');
      // 'height' edge-to-edge par kaam nahi karta / double-count karta hai
      expect(source).not.toContain("Platform.OS === 'ios' ? 'padding' : 'height'");
      expect(source).toContain("Platform.OS === 'ios' ? 'padding' : undefined");
    },
  );

  it('grounding ke dono modals aur focus ke dono modals inset lagate hain', () => {
    const grounding = read(TOOLKIT_INPUT_SCREENS[1]);
    expect(grounding).toContain('paddingBottom: grounding54321Scroll.keyboardInset');
    expect(grounding).toContain('paddingBottom: describeWorldScroll.keyboardInset');
    // Describe Your World ke 6 inputs par focus-scroll
    expect(grounding.split('describeWorldScroll.scrollFocusedIntoView').length - 1)
      .toBeGreaterThanOrEqual(6);
    const focus = read(TOOLKIT_INPUT_SCREENS[2]);
    expect(focus).toContain('paddingBottom: wordBuilderScroll.keyboardInset');
    expect(focus).toContain('20 + wordBuilderScroll.keyboardInset');
  });
});

describe('point 2: register form (password) keyboard ke upar', () => {
  const register = read('src/features/auth/screens/StudentRegisterScreen.tsx');

  it('container par keyboard inset aur scroll content par extra jagah hai', () => {
    expect(register).toContain('useKeyboardSafeScroll');
    expect(register).toContain('paddingBottom: keyboardInset');
    expect(register).toContain('scrollPaddingAboveKeyboard(30, keyboardInset)');
  });

  it('form ke har input par focus-scroll hai, password/confirm samet', () => {
    // TextInput + Recovery PIN ke PinBoxes, dono focus-scroll karte hain
    const inputs = register.split('<TextInput').length - 1
      + register.split('<PinBoxes').length - 1;
    const focusHandlers = register.split('onFocus={scrollFocusedIntoView}').length - 1;
    expect(inputs).toBeGreaterThanOrEqual(5);
    expect(focusHandlers).toBe(inputs);
  });
});

describe('point 7: authenticator code box mein cursor', () => {
  it('MFA gate sign-in ke baad keyboard auto kholta hai, galat code par bhi', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('mfaInputRef');
    expect(layout).toContain('autoFocus');
    // Busy band hote hi hook dobara chalta hai: galat code ke baad
    // bhi keyboard khula aur cursor code box mein wapas.
    expect(layout).toContain(
      "useAutoFocusInput(mfaInputRef, mfaStatus === 'challenge' && !mfaBusy)",
    );
    // Code box ab shared PinBoxes hai: keyboard kholna aur
    // oneTimeCode usi ke hidden input par hai
    expect(layout).toContain('<PinBoxes');
    const pinBoxes = read('components/PinBoxes.tsx');
    expect(pinBoxes).toContain('showSoftInputOnFocus');
    expect(pinBoxes).toContain('textContentType="oneTimeCode"');
    expect(pinBoxes).toContain('autoFocus={autoFocus}');
    // Overlay bhi keyboard ke upar rehta hai
    expect(layout).toContain('paddingBottom: 24 + mfaKeyboardInset');
  });

  it('auto-focus hook transition aur foreground return dono sambhalta hai', () => {
    const hook = read('lib/useAutoFocusInput.ts');
    expect(hook).toContain('InteractionManager.runAfterInteractions');
    expect(hook).toContain('AUTO_FOCUS_DELAYS_MS = [0, 150, 400, 800]');
    expect(hook).toContain("AppState.addEventListener('change'");
    expect(hook).toContain("state === 'active'");
  });

  it('settings mein enroll code aur disable flow focus karte hain', () => {
    const section = read('components/settings/MfaSettingsSection.tsx');
    expect(section).toContain('useAutoFocusInput(enrollCodeRef, Boolean(enrollment))');
    expect(section).toContain(
      "disableFocusTarget === 'code' ? disableCodeRef : disablePasswordRef",
    );
    expect(section).toContain("onFocus={() => setDisableFocusTarget('code')}");
    // Password ke baad Next dabane par cursor code box mein
    expect(section).toContain('disableCodeRef.current?.focus()');
    // Galat code popup band hote hi cursor code box mein wapas
    expect(section).toContain(
      'scheduleAutoFocus(() => enrollCodeRef.current?.focus())',
    );
    expect(section).toContain(
      'scheduleAutoFocus(() => disableCodeRef.current?.focus())',
    );
    expect(section.split('autoFocus').length - 1).toBeGreaterThanOrEqual(2);
    // Password TextInput par showSoftInputOnFocus yahin hai; enroll aur
    // disable code PinBoxes hain, unka keyboard PinBoxes kholta hai
    expect(section.split('<PinBoxes').length - 1).toBe(2);
    expect(section).toContain('showSoftInputOnFocus');
    expect(read('components/PinBoxes.tsx')).toContain('showSoftInputOnFocus');
  });
});

describe('point 12: chat composer har phone par poora dikhe', () => {
  it('composer keyboard ke upar thoda sa upar rehta hai, safe-area ke saath', () => {
    // Keyboard band: safe area ya kam se kam 14
    expect(composerBottomPadding(0, false)).toBe(14);
    expect(composerBottomPadding(34, false)).toBe(34);
    // Keyboard khula: Varun 20 Dec phone test ke baad kam se kam 18,
    // gesture inset ka hissa cap 24 tak, taaki input/send clear dikhe
    expect(composerBottomPadding(0, true)).toBe(18);
    expect(composerBottomPadding(16, true)).toBe(18);
    expect(composerBottomPadding(48, true)).toBe(24);
    // Kharab value par bhi safe gap
    expect(composerBottomPadding(NaN, true)).toBe(18);
  });

  it('keyboard unchai badalne (emoji panel) par inset update hota hai', () => {
    const lib = read('lib/useComposerPadding.ts');
    expect(lib).toContain('keyboardDidChangeFrame');
    expect(lib).toContain('useKeyboardSafeScroll');
  });

  it('scroll padding base + inset hai, kharab value par base hi rehta hai', () => {
    expect(scrollPaddingAboveKeyboard(30, 280)).toBe(310);
    expect(scrollPaddingAboveKeyboard(30, 0)).toBe(30);
    expect(scrollPaddingAboveKeyboard(30, NaN)).toBe(30);
  });
});

describe('community comments sheet keyboard (19 Dec video bug)', () => {
  it.each([
    'src/features/student/screens/BuddyConnectScreen.tsx',
    'components/admin/modals/CommentsModal.tsx',
    'components/admin/modals/PostModal.tsx',
    'components/settings/DeleteAccountGate.tsx',
    'components/student/modals/BookingModal.tsx',
    'src/components/ColorPicker.tsx',
    'src/features/admin/screens/AdminHomeScreen.tsx',
    'src/features/expert/screens/ExpertHomeScreen.tsx',
    'src/features/expert/screens/ExpertScheduleScreen.tsx',
    'src/features/public/screens/HelpScreen.tsx',
    'src/features/shared/screens/LearningSupportScreen.tsx',
    'src/features/student/screens/DoodleScreen.tsx',
    'src/features/student/screens/JournalScreen.tsx',
    'src/features/student/screens/PeerScheduleScreen.tsx',
    'src/features/admin/screens/AdminChangePasswordScreen.tsx',
    'src/features/expert/screens/ConsultationScreen.tsx',
    'src/features/expert/screens/ExpertChangePasswordScreen.tsx',
    'src/features/expert/screens/ExpertClientsScreen.tsx',
    'src/features/student/screens/StudentChangePasswordScreen.tsx',
  ])('%s manual keyboard inset use karta hai, Android height behavior nahi', (rel) => {
    const source = read(rel);
    expect(source).toContain('useKeyboardComposerInset');
    expect(source).not.toContain("Platform.OS === 'ios' ? 'padding' : 'height'");
  });

  it('student comments sheet inset ko container paddingBottom mein lagati hai', () => {
    const buddy = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(buddy).toContain('paddingBottom: commentsKeyboardInset');
    const admin = read('components/admin/modals/CommentsModal.tsx');
    expect(admin).toContain('paddingBottom: keyboardInset');
  });
});

describe('Varun 20 Dec phone test: comments input wapas, messages composer upar', () => {
  const lib = read('lib/useComposerPadding.ts');

  it('keyboard band hone ke baad changeFrame inset zinda nahi karta', () => {
    // Band hone ke baad aane wala chhota changeFrame comments input ko
    // halka sa upar chhod deta tha; visible guard use rokta hai aur
    // hide par inset pakka 0 hota hai.
    expect(lib).toContain('keyboardVisibleRef');
    expect(lib).toContain('if (!keyboardVisibleRef.current) return;');
    expect(lib).toContain('keyboardVisibleRef.current = false;');
    expect(lib).toContain('setKeyboardHeight(0);');
  });

  it('keyboard band hote hi inset turant 0 hota hai, animation nahi', () => {
    expect(shouldApplyInsetImmediately(0)).toBe(true);
    expect(lib).toContain('setAppliedInset(0)');
    expect(lib).not.toContain('Animated.timing');
  });

  it('keyboard ke upar extra lift hai taaki messages box clear dikhe', () => {
    expect(lib).toContain('KEYBOARD_COMPOSER_LIFT = 8');
    expect(lib).toContain('rawInset + KEYBOARD_COMPOSER_LIFT');
  });
});

describe('comments sheet flicker / do input (Varun video 19 + 21 Dec)', () => {
  it('keyboard khula rehte hue inset settle hokar lagta hai, uchhalta nahi', () => {
    // Window resize aur keyboard event alag pal par aane se inset
    // poori unchai <-> 0 flip hota tha; sheet uchhalti thi aur
    // peeche ki feed dikh kar do input jaise lagte the.
    expect(shouldApplyInsetImmediately(300)).toBe(false);
    expect(KEYBOARD_INSET_SETTLE_MS).toBeGreaterThan(0);
    const lib = read('lib/useComposerPadding.ts');
    expect(lib).toContain('KEYBOARD_INSET_SETTLE_MS');
    expect(lib).toContain('setTimeout(() => setAppliedInset(targetInset), KEYBOARD_INSET_SETTLE_MS)');
  });

  it('har transparent modal poori screen cover karta hai', () => {
    // Bina translucent ke modal window keyboard par shrink ho jaati
    // thi aur sheet ke neeche bright feed dikhti thi.
    const modalFiles = [
      'components/AppAlertHost.tsx',
      'components/DatePickerModal.tsx',
      'components/PostMenuSheet.tsx',
      'components/admin/modals/CommentsModal.tsx',
      'components/admin/modals/PostModal.tsx',
      'components/admin/modals/UserTypeModal.tsx',
      'components/chat/ProfileBioSheet.tsx',
      'components/expert/AuthorProfilePopup.tsx',
      'components/modals/PermissionRationaleModal.tsx',
      'components/modals/ReportReasonHost.tsx',
      'components/settings/DeleteAccountGate.tsx',
      'components/settings/ProfilePhotoChooser.tsx',
      'components/student/MoodCalendar.tsx',
      'components/student/MoodCheckInModal.tsx',
      'components/student/ToolkitModal.tsx',
      'components/student/modals/BookingModal.tsx',
      'src/components/ColorPicker.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
      'src/features/expert/screens/ExpertScheduleScreen.tsx',
      'src/features/shared/screens/LearningSupportScreen.tsx',
      'src/features/student/screens/BuddyConnectScreen.tsx',
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/student/screens/DoodleScreen.tsx',
      'src/features/student/screens/JournalScreen.tsx',
      'src/features/student/screens/PeerClientsScreen.tsx',
      'src/features/student/screens/PeerScheduleScreen.tsx',
      'src/features/toolkit/screens/toolkit-focus.tsx',
      'src/features/toolkit/screens/toolkit-grounding.tsx',
      'src/features/toolkit/screens/toolkit-movement.tsx',
    ];
    for (const rel of modalFiles) {
      const source = read(rel);
      const modals = source.split('<Modal').length - 1;
      const translucent = source.split('<Modal statusBarTranslucent navigationBarTranslucent').length - 1;
      expect({ rel, modals, translucent }).toEqual({ rel, modals, translucent: modals });
    }
  });

  it('comments input navigation bar ke upar rehta hai', () => {
    const buddy = read('src/features/student/screens/BuddyConnectScreen.tsx');
    // Floating input box: side padding, keyboard band ho to
    // navigation bar ke upar safe inset, khula ho to inset ke upar 12
    expect(buddy).toContain('marginHorizontal: 18');
    expect(buddy).toContain('marginBottom: commentsKeyboardInset > 0 ? 12 : Math.max(safeInsets.bottom, 12)');
    expect(buddy).toContain('keyboardShouldPersistTaps="handled"');
    const admin = read('components/admin/modals/CommentsModal.tsx');
    expect(admin).toContain('keyboardInset > 0 ? 20 : 20 + insets.bottom');
  });
});
