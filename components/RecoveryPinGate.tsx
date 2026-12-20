import { useEffect, useState } from 'react';
import {
  ActivityIndicator, BackHandler, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { AUTH_TIMEOUTS, withNetworkTimeout } from '@/lib/networkTimeout';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/constants/Colors';
import { supabase } from '@/lib/supabase';
import {
  getKeyRecoveryNeeded, getOwnKeyPair, ownKeyMatchesPublished,
} from '@/lib/privateData';
import {
  ensureAccountRecoveryWrap, hasRecoveryPin, isValidRecoveryPin,
  restoreKeyPairWithDetails, restoreKeyPairWithPin, setRecoveryPin,
} from '@/lib/recoveryPin';
import PinBoxes from '@/components/PinBoxes';
import {
  createResetOtpRow, maskEmail, revealResetOtp,
  validateForgotPasswordDetails,
  verifyTableResetOtp,
} from '@/lib/forgotPassword';

type Mode =
  | 'checking' | 'clear' | 'set' | 'restore'
  | 'forgot-otp' | 'forgot-details' | 'forgot-newpin';

// Login ke baad ka gate (20 Dec 2026):
// - PIN set nahi hai (purane user) to pehle PIN set karo, phir aage.
// - Password reset ke baad purani key band hai to recovery PIN daalo,
//   sahi PIN par purana encrypted data wapas khul jata hai.
// - PIN bhool gaye to security details confirm karke OTP table ka
//   code milta hai, code match par naya PIN banta hai aur band copy
//   se data wapas aata hai. Data delete kabhi nahi.
// Network/migration pending ho to gate user ko rokta nahi.
export default function RecoveryPinGate({ userId, email }: {
  userId: string;
  email: string;
}) {
  const [mode, setMode] = useState<Mode>('checking');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [otp, setOtp] = useState('');
  const [shownCode, setShownCode] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        // Check kabhi loading par atke nahi: network latke ya error
        // aaye to gate hat jata hai aur account ka home page dikhta
        // hai. PIN set/restore agli baar phir check hoga, data
        // delete nahi hota.
        const [hasPin, recoveryNeeded] = await withNetworkTimeout(
          Promise.all([hasRecoveryPin(), getKeyRecoveryNeeded(userId)]),
          AUTH_TIMEOUTS.guardMs,
          'Recovery PIN check',
        );
        if (!alive) return;
        if (hasPin === null) { setMode('clear'); return; }
        if (recoveryNeeded) { if (hasPin) { setMode('restore'); } else {
          // Send Code wala kram: pehle OTP row, phir sawal.
          void createResetOtpRow(email);
          setMode('forgot-details');
        } return; }
        if (!hasPin) {
          // Key is phone par khuli ho tabhi PIN band sakta hai. Key na
          // ho (purana session) to rokna galat hoga, agli login par
          // phir check hoga.
          const pair = await withNetworkTimeout(
            getOwnKeyPair(userId), AUTH_TIMEOUTS.guardMs, 'Recovery PIN check',
          );
          if (!alive) return;
          setMode(pair ? 'set' : 'clear');
          return;
        }
        // PIN hai aur data khula hai: dusri band copy na ho to bana do.
        void ensureAccountRecoveryWrap(userId);
        setMode('clear');
      } catch {
        if (alive) setMode('clear');
      }
    })();
    return () => { alive = false; };
  }, [userId]);

  // Back dabane par gate ke neeche wali screen nahi khulti aur app
  // loading par nahi atkta: gate band hokar seedha account ka home
  // page dikhta hai. PIN wala kaam agli baar phir aayega.
  useEffect(() => {
    if (mode === 'clear') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setMode('clear');
      return true;
    });
    return () => subscription.remove();
  }, [mode]);

  if (mode === 'clear') return null;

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

  const submitSet = () => run(async () => {
    if (!isValidRecoveryPin(pin) || pin !== confirmPin) {
      setError('Enter the same 6-digit PIN twice.');
      return;
    }
    const ok = await setRecoveryPin(userId, email, pin);
    if (!ok) {
      setError('The PIN could not be saved. Please try again.');
      return;
    }
    setMode('clear');
  });

  const submitRestore = () => run(async () => {
    if (!isValidRecoveryPin(pin) && !/^\d{4}$/.test(pin)) {
      setError('Enter your 6-digit recovery PIN.');
      return;
    }
    const ok = await restoreKeyPairWithPin(userId, email, pin).catch(() => false);
    if (!ok) {
      setError('That PIN did not open your saved data. Try again, or use Forgot PIN below.');
      return;
    }
    setMode('clear');
  });

  const startForgotPin = () => run(async () => {
    // Pehle OTP row banti hai, security sawal uske baad.
    const made = await createResetOtpRow(email);
    if (!made) {
      setError('Too many codes were asked for. Please wait a while and try again.');
      return;
    }
    setMode('forgot-details');
  });

  // Security sawal sahi hon tabhi code dikhta hai, email jaisa
  // card mein, masked email ke saath.
  const submitForgotDetails = () => run(async () => {
    const checked = validateForgotPasswordDetails({
      email, registrationNumber, dateOfBirth, phoneNumber,
    });
    if (!checked.ok) { setError(checked.error); return; }
    const code = await revealResetOtp(checked.value);
    if (!code) {
      setError('Those details do not match, or too many codes were asked for. Please check, wait a while, and try again.');
      return;
    }
    setShownCode(code);
    setOtp('');
    setMode('forgot-otp');
  });

  const resendOtp = () => run(async () => {
    const checked = validateForgotPasswordDetails({
      email, registrationNumber, dateOfBirth, phoneNumber,
    });
    if (!checked.ok) return;
    const made = await createResetOtpRow(email);
    const code = made ? await revealResetOtp(checked.value) : null;
    if (!code) {
      setError('A new code could not be made. Please wait a while and try again.');
      return;
    }
    setShownCode(code);
    setOtp('');
    setError(null);
  });

  const submitForgotOtp = () => run(async () => {
    const ok = await verifyTableResetOtp(email, otp).catch(() => false);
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
    setMode('forgot-newpin');
  });

  const field = (
    label: string, value: string, set: (v: string) => void,
    placeholder: string, extra: object = {},
  ) => (
    <>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        placeholder={placeholder}
        placeholderTextColor="#8A84A3"
        value={value}
        onChangeText={set}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={label}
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
      {busy && <ActivityIndicator size="small" color="#FFFFFF" />}
      <Text style={styles.buttonText}>{busy ? 'Please wait...' : label}</Text>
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
      <Text style={styles.linkText}>{label}</Text>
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
          style={styles.keyboard}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {mode === 'checking' && (
              <ActivityIndicator size="large" color="#5B4BC4" />
            )}

            {(mode === 'set' || mode === 'forgot-newpin') && (
              <>
                <Text style={styles.title}>
                  {mode === 'set' ? 'Set Your Recovery PIN' : 'Set a New Recovery PIN'}
                </Text>
                <Text style={styles.subtitle}>
                  This 6-digit PIN protects your private journal entries,
                  gratitude notes and messages. If you ever forget your
                  password, this PIN brings your private data back.
                  Keep it safe and do not share it.
                </Text>
                <PinBoxes label="Recovery PIN" value={pin} onChange={setPin} autoFocus />
                <PinBoxes label="Confirm PIN" value={confirmPin} onChange={setConfirmPin} />
                {!!error && <Text style={styles.error}>{error}</Text>}
                {button('Save PIN and Continue', submitSet)}
              </>
            )}

            {mode === 'restore' && (
              <>
                <Text style={styles.title}>Enter Your Recovery PIN</Text>
                <Text style={styles.subtitle}>
                  You signed in with a new password. Enter the 6-digit
                  recovery PIN you set earlier to open your older private
                  journal entries, gratitude notes and messages again.
                </Text>
                <PinBoxes label="Recovery PIN" value={pin} onChange={setPin} autoFocus />
                {!!error && <Text style={styles.error}>{error}</Text>}
                {button('Restore My Data', submitRestore)}
                {link('Forgot PIN?', startForgotPin)}
              </>
            )}

            {mode === 'forgot-otp' && (
              <>
                <Text style={styles.title}>Forgot PIN</Text>
                <Text style={styles.subtitle}>
                  Your details matched. Here is your code for {maskEmail(email)}.
                  Enter it below. The code works for 5 minutes and only once.
                </Text>
                <View style={styles.codeCard}>
                  <Text style={styles.codeCardLabel}>Code for {maskEmail(email)}</Text>
                  <Text style={styles.codeCardCode}>{shownCode}</Text>
                </View>
                <PinBoxes label="Email Code" value={otp} onChange={setOtp} autoFocus showDigits />
                {!!error && <Text style={styles.error}>{error}</Text>}
                {button('Verify Code', submitForgotOtp)}
                {link('Send a New Code', resendOtp)}
              </>
            )}

            {mode === 'forgot-details' && (
              <>
                <Text style={styles.title}>Confirm Your Details</Text>
                <Text style={styles.subtitle}>
                  Answer these security questions. Your code is shown
                  only after these match. Then you can set a new PIN
                  and your private data comes back. Nothing is deleted.
                </Text>
                {field('Registration No.', registrationNumber, setRegistrationNumber,
                  'Registration number', { keyboardType: 'number-pad', maxLength: 20 })}
                {field('Date of Birth', dateOfBirth, setDateOfBirth, 'YYYY-MM-DD',
                  { keyboardType: 'numbers-and-punctuation', maxLength: 10 })}
                {field('Phone Number', phoneNumber, setPhoneNumber,
                  'Phone number saved in your profile', { keyboardType: 'phone-pad', maxLength: 15 })}
                {!!error && <Text style={styles.error}>{error}</Text>}
                {button('Confirm Details', submitForgotDetails)}
              </>
            )}

            {mode !== 'checking' && link('Sign Out', () => {
              void supabase.auth.signOut({ scope: 'local' });
            })}
          </ScrollView>
        </KeyboardAvoidingView>
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 60 },
  container: { flex: 1 },
  keyboard: { flex: 1 },
  scroll: {
    flexGrow: 1, justifyContent: 'center', paddingHorizontal: 34,
    paddingTop: 60, paddingBottom: 28, maxWidth: 520, width: '100%',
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
  codeCard: {
    backgroundColor: '#F7F0FE', borderRadius: 24, padding: 18,
    borderWidth: 1, borderColor: '#E7E0F5', marginBottom: 18,
    alignItems: 'center',
  },
  codeCardLabel: { fontSize: 14, color: '#4B4560', marginBottom: 6 },
  codeCardCode: {
    fontSize: 34, fontWeight: '800', color: '#171233', letterSpacing: 6,
  },
  linkWrap: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', marginTop: 14 },
  linkText: { color: '#2E6BD8', fontSize: 15, fontWeight: '600' },
});
