import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ElementRef } from 'react';
import {
  BackHandler, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { withNetworkTimeout } from '@/lib/networkTimeout';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/constants/Colors';
import {
  bindRestoredKeyToPassword, bindRestoredKeyToPasswordWhenReady,
  clearKeyRecoveryNeeded, getKeyRecoveryNeeded, getOwnKeyPair,
  isPinBindPending, isPinVerified, isPrivateKeyUnlockInFlight,
  isPinRestoreSkipped, keepOldPrivateDataAfterSkip, markPinVerified,
  onPrivateKeyUnlockSettled, ownKeyMatchesPublished,
  resumePendingPasswordWrapSave,
} from '@/lib/privateData';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ensureAccountRecoveryWrap, hasRecoveryPin, isRecoveryPinSavePending,
  isValidRecoveryPin, resumePendingRecoveryPinSave,
  restoreKeyPairWithDetails, restoreKeyPairWithPin,
  saveRecoveryPinInBackground,
} from '@/lib/recoveryPin';
import PinBoxes from '@/components/PinBoxes';
import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { useKeyboardSafeScroll } from '@/lib/useComposerPadding';
import { DateField } from '@/components/DateField';
import {
  maskEmail, resetOtpErrorMessage, sendResetOtpDetailed,
  validateForgotPasswordDetails,
  verifyResetDetails,
  verifyResetOtp,
} from '@/lib/forgotPassword';

type Mode =
  | 'checking' | 'clear' | 'set' | 'restore'
  | 'forgot-otp' | 'forgot-details' | 'forgot-newpin' | 'skip-confirm';

// App entry ka gate (20 Dec 2026, Varun ki safai):
// Forgot Password ke andar PIN nahi maanga jata. Password ho
// jane ke baad account mein entry par yahi gate security PIN
// maangta hai.
// - PIN set nahi hai (purane user) to pehle PIN set karo, phir aage.
// - Password reset ke baad purani key band hai to recovery PIN daalo,
//   sahi PIN par purana encrypted data wapas khul jata hai.
// - Forgot PIN ka option pehle nahi dikhta: PIN ek baar galat
//   daale tabhi dikhta hai. Phir security details confirm karke
//   6-digit code
//   email par jata hai, app mein code kabhi nahi dikhta. Code
//   match par naya PIN banta hai aur band copy se data wapas aata
//   hai. Data delete kabhi nahi.
// Varun (21 Dec 2026): PIN screen sirf naye account par, PIN set
// na ho tab, ya Forgot Password ke baad app entry par dikhegi.
// Settings mein PIN change option nahi hoga, login se pehle PIN
// kabhi nahi maanga jayega, aur PIN set/restore kiye bina aage
// koi tab nahi khulega: back ya network fail par bypass nahi,
// network fail par app khud dobara try karta rahega.
export default function RecoveryPinGate({ userId, email, onClearChange, active = true }: {
  userId: string;
  email: string;
  // active false = sirf peeche check chalao (MFA/role ke saath
  // parallel), page tabhi dikhao jab order me iski baari aaye.
  active?: boolean;
  // Profile gate tabhi mount hoga jab PIN ka faisla clear ho:
  // order hamesha PIN, phir profile, phir home.
  onClearChange?: (clear: boolean) => void;
}) {
  const [mode, setMode] = useState<Mode>('checking');
  // Pichhli baar pakka clear hua gate phone par yaad rakho:
  // app khulte hi network check ka wait home ko rokta tha.
  // Cache sirf tab lagta hai jab recovery flag na ho aur apni
  // key phone par khuli ho; pakka server check peeche chalta
  // hai aur kuch galat nikle to gate wapas aa jata hai.
  const clearCacheKey = `calm.pinGateClear.${userId}`;
  const saveClearCache = useCallback(() => {
    void AsyncStorage.setItem(clearCacheKey, '1').catch(() => null);
  }, [clearCacheKey]);
  const modeRef = useRef<Mode>('checking');
  const [pin, setPin] = useState('');
  const pinRef = useRef('');
  useLayoutEffect(() => {
    modeRef.current = mode;
    pinRef.current = pin;
  }, [mode, pin]);
  const [confirmPin, setConfirmPin] = useState('');
  // Set PIN page par blue box sirf ek row mein (Varun,
  // 26 Dec 2026): pehle upar wali PIN row, woh poori ho
  // jaye tab Confirm row. Confirm par pehle tap kar dein
  // to bhi number upar wali row ke first box se shuru hoga.
  const [pinRow, setPinRow] = useState<'pin' | 'confirm'>('pin');
  const pinInputRef = useRef<ElementRef<typeof TextInput> | null>(null);
  const confirmPinRef = useRef<ElementRef<typeof TextInput> | null>(null);
  const [otp, setOtp] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [skippedRestore, setSkippedRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  const { keyboardInset, scrollRef, onScroll, scrollFocusedIntoView } = useKeyboardSafeScroll();
  const onClearChangeRef = useRef(onClearChange);
  useLayoutEffect(() => { onClearChangeRef.current = onClearChange; });
  useEffect(() => {
    onClearChangeRef.current?.(active && mode === 'clear');
  }, [mode, active]);
  useEffect(() => () => { onClearChangeRef.current?.(false); }, []);

  useEffect(() => {
    let alive = true;
    // Naye password wali band copy database mein save hona
    // baki ho to peeche save shuru kar do: PIN ek hi baar
    // aayega, Forget ke baad (Varun, 26 Dec 2026).
    void resumePendingPasswordWrapSave(userId);
    void (async () => {
      // Slow network par PIN check fail ho to Try Again wali
      // screen kabhi nahi aati (Varun, 22 Dec 2026). App khud
      // ruk-ruk kar dobara try karta rehta hai, tab tak sirf
      // ek loading screen par circle ghumta hai. Jawab milte
      // hi PIN page, PIN set page ya home, jo sahi ho woh khulta
      // hai. PIN set/restore kiye bina aage nahi ja sakte.
      // Password reset ke baad wala flag phone par hi hota hai:
      // woh milte hi PIN page turant dikhao, server ke jawab ka
      // wait page ko der se laata tha. PIN set hi na ho to
      // peeche wala check page ko details par le jayega, lekin
      // user ne PIN daalna shuru kar diya ho to beech mein
      // page nahi badlega.
      const [recoveryNeeded, cachedClear] = await Promise.all([
        getKeyRecoveryNeeded(userId),
        AsyncStorage.getItem(clearCacheKey).catch(() => null),
      ]);
      if (!alive) return;
      const fastClear = !recoveryNeeded && cachedClear === '1';
      if (fastClear) setMode('clear');
      // Pichhli baar PIN daala tha par database mein save nahi
      // ho paya tha: woh PIN phone par rakha hai, peeche save
      // phir shuru kar do aur page dobara mat dikhao (Varun,
      // 25 Dec 2026). Internet aate hi apne aap save ho jayega.
      if (!recoveryNeeded
        && await resumePendingRecoveryPinSave(userId)) {
        if (alive) { saveClearCache(); setMode('clear'); }
        return;
      }
      if (recoveryNeeded) {
        if (!alive) return;
        // Restore pehle skip kar chuke hain aur naya PIN set hai:
        // PIN page har login par wapas nahi aayega. Purana data
        // band hi dikhega, delete/overwrite kabhi nahi hoga;
        // naya Forgot aane par hi PIN page ek baar phir aayega.
        if (await isPinRestoreSkipped(userId)) {
          if (!alive) return;
          setSkippedRestore(true);
          saveClearCache();
          setMode('clear');
          return;
        }
        // PIN pehle hi verify ho chuka hai (bind pending
        // nishan) aur asal key phone par khuli hai: PIN page
        // dobara mat dikhao, flag saaf karke seedha Home.
        // PIN sirf Register ke baad set karne, ya Forgot ke
        // baad ek baar aayega (Varun, 26 Dec 2026).
        if ((isPinVerified(userId) || await isPinBindPending(userId))
          && (await getOwnKeyPair(userId)) !== null) {
          if (!alive) return;
          await clearKeyRecoveryNeeded(userId);
          saveClearCache();
          setMode('clear');
          return;
        }
        if (!alive) return;
        setMode('restore');
        const hasPin = await withNetworkTimeout(
          hasRecoveryPin(), 8000, 'Recovery PIN check',
        ).catch(() => null);
        if (alive && hasPin === false && modeRef.current === 'restore'
          && !pinRef.current) {
          setMode('forgot-details');
        }
        return;
      }
      // Unlock chal raha ho to gate clear nahi hoga: pehle uska
      // faisla, phir key khuli hai ya PIN chahiye woh pakka check.
      // Bandha intezaar hai taaki atka unlock gate hamesha na roke.
      const waitForUnlock = async () => {
        if (!isPrivateKeyUnlockInFlight(userId)) return;
        let off: () => void = () => undefined;
        await Promise.race([
          new Promise<void>((resolve) => {
            off = onPrivateKeyUnlockSettled((settledUserId) => {
              if (settledUserId === userId) resolve();
            });
          }),
          new Promise<void>((resolve) => { setTimeout(resolve, 60_000); }),
        ]);
        off();
      };
      let waitMs = 1000;
      while (alive) {
        try {
          const hasPin = await withNetworkTimeout(
            hasRecoveryPin(), 8000, 'Recovery PIN check',
          ).catch(() => null);
          if (!alive) return;
          // PIN save peeche chal raha hai (register ya yahin se):
          // set screen dobara mat dikhao, seedha aage jaane do.
          if (isRecoveryPinSavePending(userId)) {
            await waitForUnlock();
            if (alive) { saveClearCache(); setMode('clear'); }
            return;
          }
          if (hasPin === null) throw new Error('PIN check pending');
          if (!hasPin) {
            void AsyncStorage.removeItem(clearCacheKey).catch(() => null);
            // Set PIN screen turant dikhao. Key login ke saath peeche
            // banti rehti hai; PIN save wala kaam background me key
            // ready hone ka intezaar karke khud retry karta hai.
            setMode('set');
            return;
          }
          // Key band ho (password forgot ke baad purani key is
          // phone par nahi, ya published key se nahi milti) to
          // sahi PIN daalne par hi asal chat khulegi. Unlock chal
          // raha ho to gate clear mat karo: uske khatm hone ka
          // intezaar karke phir pakka check karo, warna Home khul
          // jaata tha aur PIN page beech me wapas aata tha. Galat
          // PIN par data band hi rahega, chat "Private" dikhegi,
          // delete kabhi nahi hoga.
          // PIN hai aur recovery flag nahi: home turant kholo.
          // Key khuli hai ya nahi, ye pakka check peeche chalega;
          // band nikli to restore page wapas aayega aur private
          // data tab tak encrypted hi rahega (chat "Private").
          // Pehle yahin unlock (650ms delay + PBKDF2 derive) ka
          // intezaar home ko 1 second se zyada rokta tha.
          saveClearCache();
          setMode('clear');
          await waitForUnlock();
          if (!alive) return;
          if (await getKeyRecoveryNeeded(userId)) {
            void AsyncStorage.removeItem(clearCacheKey).catch(() => null);
            if (modeRef.current === 'clear' && !pinRef.current) setMode('restore');
            return;
          }
          const open = await ownKeyMatchesPublished(userId)
            && (await getOwnKeyPair(userId)) !== null;
          if (!alive) return;
          if (!open) {
            // Skip kar chuke hain: band data safe hai, PIN page
            // har entry par wapas nahi aayega.
            if (await isPinRestoreSkipped(userId)) {
              setSkippedRestore(true);
              return;
            }
            void AsyncStorage.removeItem(clearCacheKey).catch(() => null);
            if (modeRef.current === 'clear' && !pinRef.current) setMode('restore');
            return;
          }
          // PIN hai aur data khula hai: dusri band copy na ho to bana do.
          void ensureAccountRecoveryWrap(userId);
          return;
        } catch {
          if (!alive) return;
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          waitMs = Math.min(waitMs * 2, 15000);
        }
      }
    })();
    return () => { alive = false; };
  }, [userId, clearCacheKey, saveClearCache]);

  // Login wala unlock Home ke peeche chalta hai. Gate pehle clear
  // ho gaya ho aur unlock ke baad pata chale ki key band hai
  // (password forgot ke baad nayi password wali key purani chat
  // nahi kholti), to PIN page yahin se wapas lao: sahi PIN par
  // asal chat khulegi, galat PIN par "Private" hi rahega. User
  // pehle se PIN page par ho to use beech mein mat badlo.
  useEffect(() => onPrivateKeyUnlockSettled((settledUserId) => {
    if (settledUserId !== userId) return;
    // PIN page pehle khul gaya ho aur peeche unlock se key
    // database wali key se mil jaye (same key login, ya pehle
    // PIN se band copy khul jaye) to PIN mat maango: page band
    // karke Home (Varun, 29 Dec 2026). User PIN daalna shuru
    // kar chuka ho to beech mein page nahi badlega.
    if ((modeRef.current === 'restore' || modeRef.current === 'checking')
      && !pinRef.current) {
      void (async () => {
        if (await getKeyRecoveryNeeded(userId)) return;
        const open = await ownKeyMatchesPublished(userId)
          && (await getOwnKeyPair(userId)) !== null;
        if (open && !pinRef.current
          && (modeRef.current === 'restore' || modeRef.current === 'checking')) {
          saveClearCache();
          setMode('clear');
        }
      })();
      return;
    }
    if (modeRef.current !== 'clear') return;
    void (async () => {
      // Local flag milte hi PIN page turant, server check peeche.
      // Lekin PIN verify ho chuka ho (bind pending + key khuli)
      // to page wapas kabhi nahi aayega.
      if (await getKeyRecoveryNeeded(userId)) {
        if (modeRef.current !== 'clear') return;
        // Skip kar chuke hain to PIN page wapas mat lao: purana
        // data band aur safe hai, page sirf naye Forgot par aayega.
        if (await isPinRestoreSkipped(userId)) return;
        if ((isPinVerified(userId) || await isPinBindPending(userId))
          && (await getOwnKeyPair(userId)) !== null) {
          await clearKeyRecoveryNeeded(userId);
          saveClearCache();
          return;
        }
        if (modeRef.current !== 'clear') return;
        setMode('restore');
        const hasPin = await withNetworkTimeout(
          hasRecoveryPin(), 8000, 'Recovery PIN check',
        ).catch(() => null);
        const currentMode: string = modeRef.current;
        if (hasPin === false && currentMode === 'restore'
          && !pinRef.current) {
          setMode('forgot-details');
        }
        return;
      }
      const hasPin = await withNetworkTimeout(
        hasRecoveryPin(), 8000, 'Recovery PIN check',
      ).catch(() => null);
      if (modeRef.current !== 'clear') return;
      if (hasPin !== true) return;
      const open = await ownKeyMatchesPublished(userId)
        && (await getOwnKeyPair(userId)) !== null;
      if (!open && !isPinVerified(userId) && modeRef.current === 'clear'
        && !(await isPinRestoreSkipped(userId))) setMode('restore');
    })();
  }), [userId, saveClearCache]);

  // Background PIN save fail ho jaye to bhi PIN page wapas
  // nahi aata (Varun, 25 Dec 2026): PIN phone par rakha hai,
  // app peeche try karta rehta hai aur internet aate hi
  // database mein apne aap save ho jata hai.

  // Back dabane par PIN gate bypass nahi hota (Varun, 21 Dec
  // 2026): PIN set/restore kiye bina aage koi tab nahi khulega.
  // Sign out sirf Settings se hota hai, PIN screen par koi
  // escape button nahi (Varun, 22 Dec 2026).
  useEffect(() => {
    if (!active || mode === 'clear') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [mode, active]);

  if (!active || mode === 'clear') return null;
  // PIN check par bhi wahi ek loading screen jo app open par dikhti hai.
  if (mode === 'checking') return <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 85, elevation: 26, backgroundColor: '#F1E7FA' }} />;

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch {
      setError('Something went wrong. Please check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const submitSet = (enteredPin = pin, enteredConfirm = confirmPin) => {
    if (busy) return;
    if (!isValidRecoveryPin(enteredPin) || enteredPin !== enteredConfirm) {
      setError('Enter the same 6-digit PIN twice.');
      return;
    }
    setError(null);
    // PIN pehle phone par rakh liya jata hai, save peeche
    // chalta rahega, user turant home par jayega. Save fail
    // ho to bhi page wapas nahi aayega; internet aate hi
    // database mein apne aap save ho jayega.
    saveRecoveryPinInBackground(userId, email, enteredPin);
    // Fresh start / details-restore ke baad wali key bhi naye
    // password se band ho jaye, warna agle login par PIN phir
    // maangega. Register par pending key nahi hoti, kuch nahi hota.
    void bindRestoredKeyToPasswordWhenReady(userId).catch(() => false);
    saveClearCache();
    setMode('clear');
  };

  const submitRestore = (enteredPin = pin) => run(async () => {
    if (!isValidRecoveryPin(enteredPin) && !/^\d{4}$/.test(enteredPin)) {
      setError('Enter your 6-digit Security PIN.');
      return;
    }
    const ok = await restoreKeyPairWithPin(userId, email, enteredPin).catch(() => false);
    if (!ok) {
      setError('That PIN did not open your saved data. Try again, or use Forgot PIN below.');
      return;
    }
    // PIN ek baar verify ho gaya: asal key ko naye password se
    // band kar do, taaki aage usi password se login par data
    // aaye aur PIN har baar na maange (Varun, 24 Dec 2026).
    // Pehle yahin login-unlock khatm hone ka intezaar hota tha
    // (dusri bhaari key + network check), isliye sahi PIN ke
    // baad bhi Home der se khulta tha (Varun, 25 Dec 2026).
    // Ab sirf phone ke andar wala turant bind/pending-nishan
    // yahin lagta hai, baaki bind peeche chalta hai aur Home
    // PIN verify hote hi khul jata hai. Nishan laga ho to
    // unlock khatm hote hi band copy khud ban jati hai, isliye
    // PIN dobara maangne wala purana race wapas nahi aata.
    // Nishan turant, Home turant: band copy banana aur
    // database save peeche chalega. Pehle bind ke disk write
    // khatm hone ke baad hi Home khulta tha, isliye sahi PIN
    // ke baad bhi kai der lagti thi (Varun, 26 Dec 2026).
    markPinVerified(userId);
    saveClearCache();
    setMode('clear');
    void bindRestoredKeyToPassword(userId).catch(() => false);
    void bindRestoredKeyToPasswordWhenReady(userId).catch(() => false);
  });

  // Restore skip kar sakte hain (Varun, 26 Dec 2026), lekin
  // purana private data delete kabhi nahi hoga: server rows,
  // purani band copy aur published key, sab waise hi rehte
  // hain. Purana data purana PIN ya details restore kiye bina
  // nahi khulega. Naya Security PIN phir bhi compulsory hai;
  // woh purani band copy ko tab tak overwrite nahi karega jab
  // tak purana data khul na jaye.
  const submitSkipRestore = () => run(async () => {
    await keepOldPrivateDataAfterSkip(userId);
    setSkippedRestore(true);
    setPin('');
    setConfirmPin('');
    setPinRow('pin');
    setMode('set');
  });

  const startForgotPin = () => run(async () => {
    setMode('forgot-details');
  });

  // Security sawal sahi hon tabhi code email par jata hai, app
  // mein code kabhi nahi dikhta.
  const submitForgotDetails = () => run(async () => {
    const checked = validateForgotPasswordDetails({
      email, registrationNumber, dateOfBirth, phoneNumber,
    });
    if (!checked.ok) { setError(checked.error); return; }
    const matched = await verifyResetDetails(checked.value);
    if (matched === 'rate_limited') {
      setError('Too many tries. Please wait for some time and try again.');
      return;
    }
    if (matched === 'error') {
      setError('We could not check your details right now. Please check your connection and try again.');
      return;
    }
    if (matched !== 'matched') {
      setError('Those details do not match this account. Check your registration number, date of birth and phone saved in your profile.');
      return;
    }
    const result = await sendResetOtpDetailed(email);
    if (!result.sent) {
      setError(resetOtpErrorMessage(result));
      return;
    }
    setOtp('');
    setMode('forgot-otp');
  });

  const resendOtp = () => run(async () => {
    const result = await sendResetOtpDetailed(email);
    if (!result.sent) {
      setError(resetOtpErrorMessage(result));
      return;
    }
    setOtp('');
    setError(null);
  });

  const submitForgotOtp = (enteredOtp = otp) => run(async () => {
    const ok = await verifyResetOtp(email, enteredOtp).catch(() => false);
    if (!ok) {
      setError('That code is not valid. Check the code, or ask for a new code.');
      return;
    }
    const checked = validateForgotPasswordDetails({
      email, registrationNumber, dateOfBirth, phoneNumber,
    });
    if (!checked.ok) { setError(checked.error); return; }
    // Data is phone par khula hai to nayi PIN wahi key band karegi.
    // Band hai to dusri band copy se key wapas laakar phir PIN set hoga.
    const open = await ownKeyMatchesPublished(userId)
      && (await getOwnKeyPair(userId)) !== null;
    if (!open) {
      const restored = await restoreKeyPairWithDetails(userId, {
        registrationNumber: checked.value.registrationNumber,
        dateOfBirth: checked.value.dateOfBirth,
        phoneNumber: checked.value.phoneNumber,
      }).catch(() => false);
      if (!restored) {
        setError(
          'Your older private data could not be opened yet. It is safe and has not been deleted. Please contact the university help desk.',
        );
        return;
      }
    }
    setPin('');
    setConfirmPin('');
    setPinRow('pin');
    setMode('forgot-newpin');
  });

  const field = (
    label: string, value: string, set: (v: string) => void,
    placeholder: string, extra: object = {},
  ) => (
    <>
      <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
      <TextInput
        style={styles.input}
        placeholder={placeholder}
        placeholderTextColor="#6E6A85"
        value={value}
        onChangeText={set}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={label}
        onFocus={scrollFocusedIntoView}
        {...extra}
      />
    </>
  );

  const button = (label: string, onPress: () => void) => (
    <TouchableOpacity
      style={[styles.button, busy && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
    >
      
      <Text style={[styles.buttonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{busy ? 'Saving...' : label}</Text>
    </TouchableOpacity>
  );

  const link = (label: string, onPress: () => void) => (
    <TouchableOpacity
      style={styles.linkWrap}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={[styles.linkText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.overlay}>
      <LinearGradient
        colors={Colors.backgroundGradient}
        locations={Colors.backgroundGradientLocations}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={styles.container}
      >
        <KeyboardAvoidingView
          style={[styles.keyboard, { paddingBottom: keyboardInset }]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            ref={scrollRef}
            onScroll={onScroll}
            scrollEventThrottle={16}
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {(mode === 'set' || mode === 'forgot-newpin') && (
              <>
                <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {mode === 'set' ? 'Set Your Security PIN' : 'Set a New Security PIN'}
                </Text>
                <Text style={styles.subtitle}>
                  {skippedRestore
                    ? 'Your old private data is safe and has not been deleted. It will not open until you restore it with your old PIN or your details. This new PIN will not replace your old PIN protection until your old data is opened.'
                    : 'This 6-digit PIN protects your private data. Keep it safe and do not share it.'}
                </Text>
                <PinBoxes label="Security PIN" value={pin} autoFocus showDigits inputRef={pinInputRef}
                  active={pinRow === 'pin'}
                  onChange={(v) => { setPinRow('pin'); setPin(v); }}
                  onRowPress={() => { setPinRow('pin'); return false; }}
                  onFocus={(e) => { setPinRow('pin'); scrollFocusedIntoView(e); }}
                  onComplete={(entered) => {
                    if (confirmPin.length === 6) submitSet(entered, confirmPin);
                    else { setPinRow('confirm'); confirmPinRef.current?.focus(); }
                  }} />
                <PinBoxes label="Confirm PIN" value={confirmPin} showDigits
                  inputRef={confirmPinRef}
                  active={pinRow === 'confirm' && pin.length === 6}
                  onChange={(v) => {
                    // Upar wala PIN poora na ho to Confirm mein
                    // number nahi jayega: pehle first row se shuru.
                    if (pin.length < 6) { setPinRow('pin'); pinInputRef.current?.focus(); return; }
                    setPinRow('confirm'); setConfirmPin(v);
                  }}
                  onRowPress={() => {
                    if (pin.length < 6) {
                      setPinRow('pin');
                      pinInputRef.current?.blur();
                      setTimeout(() => pinInputRef.current?.focus(), 50);
                      return true;
                    }
                    setPinRow('confirm');
                    return false;
                  }}
                  onFocus={(e) => {
                    if (pin.length < 6) { setPinRow('pin'); pinInputRef.current?.focus(); return; }
                    setPinRow('confirm'); scrollFocusedIntoView(e);
                  }}
                  onComplete={(entered) => {
                    if (pin.length === 6) submitSet(pin, entered);
                    else { setPinRow('pin'); pinInputRef.current?.focus(); }
                  }} />
                {!!error && <Text style={styles.error}>{error}</Text>}
                {button('Save PIN and Continue', () => submitSet())}
              </>
            )}

            {mode === 'skip-confirm' && (
              <>
                <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Skip Restore?</Text>
                <Text style={styles.subtitle}>
                  If you skip, your old private data will stay saved
                  and will not be deleted. It will not open until you
                  restore it with your old Security PIN or your
                  details. You will set a new Security PIN to continue.
                </Text>
                {!!error && <Text style={styles.error}>{error}</Text>}
                {button('Continue Without Restoring', submitSkipRestore)}
                {link('Go Back', () => { setError(null); setMode('restore'); })}
              </>
            )}

            {mode === 'restore' && (
              <>
                <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Enter Your Security PIN</Text>
                <Text style={styles.subtitle}>
                  Enter your 6-digit Security PIN to open your private data again.
                </Text>
                <PinBoxes label="Security PIN" value={pin} onChange={setPin} autoFocus showDigits onFocus={scrollFocusedIntoView}
                  onComplete={(entered) => { void submitRestore(entered); }} />
                {!!error && <Text style={styles.error}>{error}</Text>}
                {button('Restore My Data', () => { void submitRestore(); })}
                {link('Forgot PIN?', startForgotPin)}
              </>
            )}

            {mode === 'forgot-otp' && (
              <>
                <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Forgot PIN</Text>
                <Text style={[styles.subtitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  Your details matched. A 6-digit code has been sent to
                  your email {maskEmail(email)}. Open your email app,
                  see the code there and enter it below. The code works
                  for 5 minutes and only once.
                </Text>
                <PinBoxes label="Email Code" value={otp} onChange={setOtp} autoFocus showDigits onFocus={scrollFocusedIntoView}
                  onComplete={(entered) => { void submitForgotOtp(entered); }} />
                {!!error && <Text style={styles.error}>{error}</Text>}
                {button('Verify Code', () => { void submitForgotOtp(); })}
                {link('Send a New Code', resendOtp)}
              </>
            )}

            {mode === 'forgot-details' && (
              <>
                <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Confirm Your Details</Text>
                <Text style={styles.subtitle}>
                  Answer these security questions. Your code will be
                  sent to your email only after these match. Then you
                  can set a new PIN
                  and your private data comes back. Nothing is deleted.
                </Text>
                {field('Registration No.', registrationNumber, setRegistrationNumber,
                  'Registration number', { keyboardType: 'number-pad', maxLength: 20 })}
                <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Date of Birth</Text>
                <DateField label="Date of Birth" value={dateOfBirth}
                  onChange={setDateOfBirth} format="DD/MM/YYYY"
                  placeholder="DD/MM/YYYY" initialYearsAgo={20} />
                {field('Phone Number', phoneNumber, setPhoneNumber,
                  'Phone number saved in your profile', { keyboardType: 'phone-pad', maxLength: 16 })}
                {!!error && <Text style={styles.error}>{error}</Text>}
                {button('Confirm Details', submitForgotDetails)}
              </>
            )}

          </ScrollView>
        </KeyboardAvoidingView>
        {(mode === 'restore' || mode === 'forgot-details') && (
          <TouchableOpacity
            style={styles.closeButton}
            onPress={() => { setError(null); setMode('skip-confirm'); }}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Skip restore"
          >
            <Ionicons name="close" size={26} color="#4B4560" />
          </TouchableOpacity>
        )}
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    zIndex: 85, elevation: 26, backgroundColor: '#F1E7FA',
  },
  container: { flex: 1 },
  keyboard: { flex: 1 },
  scroll: {
    flexGrow: 1, justifyContent: 'center', paddingHorizontal: 34,
    paddingTop: topSafePadding(60, 36), paddingBottom: 28, maxWidth: 520, width: '100%',
    alignSelf: 'center',
  },
  title: {
    textAlign: 'center', fontSize: 28, fontWeight: '800',
    color: '#171233', marginBottom: 14,
  },
  subtitle: {
    textAlign: 'center', fontSize: 15, color: '#4B4560',
    lineHeight: 21, marginBottom: 18,
  },
  label: { fontSize: 15, color: '#171233', marginBottom: 8, fontWeight: '500' },
  input: {
    backgroundColor: '#F7F0FE', borderRadius: 28, paddingHorizontal: 22,
    paddingVertical: 17, fontSize: 16, marginBottom: 20, color: '#171233',
    borderWidth: 1, borderColor: '#E7E0F5',
  },
  boxes: { flexDirection: 'row', justifyContent: 'center', gap: 12, marginBottom: 18 },
  box: {
    width: 44, height: 56, borderRadius: 16, backgroundColor: '#F7F0FE',
    borderWidth: 1, borderColor: '#E7E0F5', alignItems: 'center',
    justifyContent: 'center',
  },
  boxActive: { borderColor: '#5B4BC4', borderWidth: 2 },
  boxText: { fontSize: 20, color: '#171233' },
  button: {
    backgroundColor: '#5B4BC4', paddingVertical: 18, borderRadius: 32,
    width: '100%', alignItems: 'center', justifyContent: 'center',
    flexDirection: 'row', gap: 8, marginTop: 6, minHeight: 58,
  },
  buttonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  error: { color: '#B3261E', fontSize: 14, lineHeight: 20, marginBottom: 14, textAlign: 'center' },
  // Cross upar wali bar se neeche rahega, har phone par
  // (Varun, 25 Dec 2026). Background upar tak waisa hi hai.
  closeButton: {
    position: 'absolute', top: topSafePadding(44, 12), right: 16,
    width: 44, height: 44, zIndex: 2,
    alignItems: 'center', justifyContent: 'center',
  },
  linkWrap: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', marginTop: 14 },
  linkText: { color: '#2E6BD8', fontSize: 15, fontWeight: '600' },
});
