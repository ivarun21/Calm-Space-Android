import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { INPUT_LIMITS, validateNewPassword } from '@/lib/inputSafety';
import { supabase } from '@/lib/supabase';
import {
  createResetOtpRow,
  revealResetOtp,
  maskEmail,
  resetPasswordWithOtp,
  validateForgotPasswordDetails,
  verifyTableResetOtp,
} from '@/lib/forgotPassword';
import PinBoxes from '@/components/PinBoxes';
import { scrollPaddingAboveKeyboard, useKeyboardSafeScroll } from '@/lib/useComposerPadding';
import { hasRecoveryPin, isValidRecoveryPin, restoreKeyPairWithPin } from '@/lib/recoveryPin';

type Step = 'email' | 'details' | 'otp' | 'password' | 'pin' | 'done';

// Forgot Password kram: email -> Send Code dabate hi OTP table
// mein nayi row -> security details (registration, DOB, phone)
// ke sawal -> sawal sahi hon tabhi code app mein email jaisa
// dikhta hai masked email ke saath (5 minute, ek baar) -> code
// match -> new password -> recovery PIN hai to purana locked
// data wapas.
export default function ForgotPasswordScreen() {
  const router = useRouter();
  // Email box aur Send Code keyboard ke upar rahen: manual inset +
  // focus-scroll, Login/Register wala hi pattern.
  const { keyboardInset, scrollRef, onScroll, scrollFocusedIntoView } = useKeyboardSafeScroll();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pin, setPin] = useState('');
  const [pinAvailable, setPinAvailable] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [shownCode, setShownCode] = useState('');
  const inFlight = useRef(false);

  const run = async (work: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setIsLoading(true);
    try {
      await work();
    } catch {
      Toast.show({ type: 'error', text1: 'Something went wrong. Please try again.' });
    } finally {
      inFlight.current = false;
      setIsLoading(false);
    }
  };

  // Send Code dabate hi OTP row ban jati hai, sawal uske baad.
  const submitEmail = () => run(async () => {
    if (!email.includes('@')) {
      Toast.show({ type: 'error', text1: 'Enter a valid email address.' });
      return;
    }
    const made = await createResetOtpRow(email);
    if (!made) {
      Toast.show({
        type: 'error',
        text1: 'Too many codes were asked for. Please wait a while and try again.',
      });
      return;
    }
    setStep('details');
  });

  // Security sawal sahi hon tabhi code dikhta hai, email jaisa
  // card mein, masked email ke saath.
  const submitDetails = () => run(async () => {
    const checked = validateForgotPasswordDetails({
      email, registrationNumber, dateOfBirth, phoneNumber,
    });
    if (!checked.ok) {
      Toast.show({ type: 'error', text1: checked.error });
      return;
    }
    const code = await revealResetOtp(checked.value);
    if (!code) {
      Toast.show({
        type: 'error',
        text1: 'Those details do not match, or too many codes were asked for. Please check, wait a while, and try again.',
      });
      return;
    }
    setShownCode(code);
    setOtp('');
    setStep('otp');
  });

  const resendOtp = () => run(async () => {
    const checked = validateForgotPasswordDetails({
      email, registrationNumber, dateOfBirth, phoneNumber,
    });
    if (!checked.ok) return;
    const made = await createResetOtpRow(email);
    const code = made ? await revealResetOtp(checked.value) : null;
    if (!code) {
      Toast.show({
        type: 'error',
        text1: 'A new code could not be made. Please wait a while and try again.',
      });
      return;
    }
    setShownCode(code);
    setOtp('');
    Toast.show({ type: 'success', text1: 'A new code is ready.' });
  });

  const submitOtp = () => run(async () => {
    const ok = await verifyTableResetOtp(email, otp).catch(() => false);
    if (!ok) {
      Toast.show({ type: 'error', text1: 'That code is not valid. Check the code and try again.' });
      return;
    }
    setStep('password');
  });

  const submitPassword = () => run(async () => {
    const check = validateNewPassword(newPassword);
    if (!check.ok) {
      Toast.show({ type: 'error', text1: check.error });
      return;
    }
    if (newPassword !== confirmPassword) {
      Toast.show({ type: 'error', text1: 'Passwords do not match' });
      return;
    }
    const ok = await resetPasswordWithOtp(email, otp, newPassword);
    if (!ok) {
      Toast.show({ type: 'error', text1: 'That code is not valid any more. Please ask for a new code and try again.' });
      setStep('otp');
      return;
    }
    // Naye password se login karke session lo, taaki recovery PIN
    // se purana locked data wapas khul sake.
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password: newPassword,
    });
    const hasPin = !signInError && (await hasRecoveryPin()) === true;
    setPinAvailable(hasPin);
    setStep(hasPin ? 'pin' : 'done');
  });

  const submitPin = () => run(async () => {
    if (!isValidRecoveryPin(pin) && !/^\d{4}$/.test(pin)) {
      Toast.show({ type: 'error', text1: 'Enter your 6-digit recovery PIN.' });
      return;
    }
    const { data } = await supabase.auth.getUser();
    const userId = data.user?.id;
    const ok = userId
      ? await restoreKeyPairWithPin(userId, email, pin).catch(() => false)
      : false;
    if (!ok) {
      Toast.show({ type: 'error', text1: 'That PIN did not open your saved data. Try again or skip.' });
      return;
    }
    Toast.show({ type: 'success', text1: 'Your saved private data is back.' });
    setStep('done');
  });

  // Password badal gaya aur session chalu hai to seedha account par
  // jao, login screen role ke hisaab se home bhej degi. PIN wala
  // gate wahan phir poochhega agar yahan skip kiya tha.
  const goToAccount = () => router.replace('/');
  const finish = async () => {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    router.replace('/');
  };

  const field = (
    label: string, value: string, set: (v: string) => void,
    placeholder: string, extra: object = {},
  ) => (
    <>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput
        style={styles.input}
        placeholder={placeholder}
        placeholderTextColor="#8A84A3"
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
      style={[styles.button, isLoading && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={isLoading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isLoading, busy: isLoading }}
    >
      {isLoading && <ActivityIndicator size="small" color="#FFFFFF" />}
      <Text style={styles.buttonText}>{isLoading ? 'Please wait...' : label}</Text>
    </TouchableOpacity>
  );

  return (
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
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: scrollPaddingAboveKeyboard(28, keyboardInset) },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
        >
          <Text style={styles.title}>Forgot Password</Text>

          {step === 'email' && (
            <>
              <Text style={styles.subtitle}>
                Enter your email and tap Send Code. Then answer a few security questions to see your 6-digit code.
              </Text>
              {field('Email-Id', email, setEmail, 'Your email address', {
                keyboardType: 'email-address', maxLength: INPUT_LIMITS.loginId,
              })}
              {button('Send Code', submitEmail)}
            </>
          )}

          {step === 'otp' && (
            <>
              <Text style={styles.subtitle}>
                Your details matched. Here is your code for {maskEmail(email)}.
                Enter it below. The code works for 5 minutes and only once.
              </Text>
              <View style={styles.codeCard}>
                <Text style={styles.codeCardLabel}>Code for {maskEmail(email)}</Text>
                <Text style={styles.codeCardCode}>{shownCode}</Text>
              </View>
              <PinBoxes
                label="Email Code"
                value={otp}
                onChange={setOtp}
                autoFocus
                showDigits
                onFocus={scrollFocusedIntoView}
              />
              {button('Verify Code', submitOtp)}
              <TouchableOpacity
                style={styles.backWrap}
                onPress={resendOtp}
                disabled={isLoading}
                accessibilityRole="button"
                accessibilityLabel="Send a New Code"
              >
                <Text style={styles.backText}>
                  Send a New Code
                </Text>
              </TouchableOpacity>
            </>
          )}

          {step === 'details' && (
            <>
              <Text style={styles.subtitle}>
                Answer these security questions. Your code is shown only after these match.
              </Text>
              {field('Registration No.', registrationNumber, setRegistrationNumber,
                'Registration number', { keyboardType: 'number-pad', maxLength: 20 })}
              {field('Date of Birth', dateOfBirth, setDateOfBirth, 'YYYY-MM-DD', {
                keyboardType: 'numbers-and-punctuation', maxLength: 10,
              })}
              {field('Phone Number', phoneNumber, setPhoneNumber,
                'Phone number saved in your profile', {
                  keyboardType: 'phone-pad', maxLength: 15,
                })}
              {button('Confirm Details', submitDetails)}
            </>
          )}

          {step === 'password' && (
            <>
              <Text style={styles.subtitle}>Choose a new password.</Text>
              {field('New Password', newPassword, setNewPassword,
                'Enter new password', {
                  secureTextEntry: true, maxLength: INPUT_LIMITS.newPassword,
                })}
              {field('Confirm New Password', confirmPassword, setConfirmPassword,
                'Confirm new password', {
                  secureTextEntry: true, maxLength: INPUT_LIMITS.newPassword,
                })}
              {button('Update Password', submitPassword)}
            </>
          )}

          {step === 'pin' && (
            <>
              <Text style={styles.subtitle}>
                Your password is updated. Enter your 6-digit recovery PIN
                to open your older locked journal entries and private
                messages again.
              </Text>
              <PinBoxes label="Recovery PIN" value={pin} onChange={setPin} autoFocus onFocus={scrollFocusedIntoView} />
              {button('Restore My Data', submitPin)}
              <TouchableOpacity
                style={styles.backWrap}
                onPress={() => setStep('done')}
                accessibilityRole="button"
                accessibilityLabel="Skip for now"
              >
                <Text style={styles.backText}>Skip for now</Text>
              </TouchableOpacity>
            </>
          )}

          {step === 'done' && (
            <View style={styles.doneCard}>
              <Text style={styles.doneText}>Your password has been updated.</Text>
              <Text style={styles.doneText}>
                {pinAvailable
                  ? 'Go to your account. If you skipped the PIN, the app will ask for it there. Forgot the PIN too? Use Forgot PIN there with an email code and your details, your private data comes back and nothing is deleted.'
                  : 'You had no recovery PIN, so older locked journal entries and private messages cannot be opened with the new password yet. They are safe and have not been deleted. The app will ask you to set a recovery PIN to protect your data.'}
              </Text>
              {button('Go to My Account', goToAccount)}
            </View>
          )}

          <TouchableOpacity
            style={styles.backWrap}
            onPress={() => { void finish(); }}
            accessibilityRole="button"
            accessibilityLabel="Back to Log-In"
          >
            <Text style={styles.backText}>Back to Log-In</Text>
          </TouchableOpacity>

          {step === 'email' && (
            <View style={styles.noteCard}>
              <Text style={styles.noteTitle}>A small note</Text>
              <Text style={styles.noteText}>
                If you set a recovery PIN, your older locked journal
                entries and private messages can be opened again after
                the reset. Without a PIN, that older private data
                cannot be opened with the new password.
              </Text>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  keyboard: { flex: 1 },
  scrollContent: {
    flexGrow: 1, justifyContent: 'center', paddingHorizontal: 34,
    paddingTop: 60, paddingBottom: 28, maxWidth: 520, width: '100%',
    alignSelf: 'center',
  },
  title: {
    textAlign: 'center', fontSize: 30, fontWeight: '800',
    color: '#171233', marginBottom: 14,
  },
  subtitle: {
    textAlign: 'center', fontSize: 15, color: '#4B4560',
    lineHeight: 21, marginBottom: 18,
  },
  noteCard: {
    backgroundColor: '#F7F0FE', borderRadius: 24, padding: 18,
    borderWidth: 1, borderColor: '#E7E0F5', marginTop: 10,
  },
  noteTitle: {
    fontSize: 15, fontWeight: '700', color: '#171233', marginBottom: 6,
  },
  noteText: { fontSize: 14, color: '#4B4560', lineHeight: 20 },
  inputLabel: { fontSize: 15, color: '#171233', marginBottom: 8, fontWeight: '500' },
  input: {
    backgroundColor: '#F7F0FE', borderRadius: 28, paddingHorizontal: 22,
    paddingVertical: 17, fontSize: 16, marginBottom: 20, color: '#171233',
    borderWidth: 1, borderColor: '#E7E0F5',
  },
  button: {
    backgroundColor: '#5B4BC4', paddingVertical: 18, borderRadius: 32,
    width: '100%', alignItems: 'center', justifyContent: 'center',
    flexDirection: 'row', gap: 8, marginTop: 6, minHeight: 58,
  },
  buttonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  doneCard: {
    backgroundColor: '#F7F0FE', borderRadius: 24, padding: 20,
    borderWidth: 1, borderColor: '#E7E0F5',
  },
  doneText: { fontSize: 15, color: '#171233', lineHeight: 22, marginBottom: 8 },
  boxes: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 18 },
  box: {
    width: 44, height: 54, borderRadius: 14, backgroundColor: '#F7F0FE',
    borderWidth: 1, borderColor: '#E7E0F5', alignItems: 'center',
    justifyContent: 'center',
  },
  boxActive: { borderColor: '#5B4BC4', borderWidth: 2 },
  boxText: { fontSize: 20, fontWeight: '700', color: '#171233' },
  codeCard: {
    backgroundColor: '#F7F0FE', borderRadius: 24, padding: 18,
    borderWidth: 1, borderColor: '#E7E0F5', marginBottom: 18,
    alignItems: 'center',
  },
  codeCardLabel: { fontSize: 14, color: '#4B4560', marginBottom: 6 },
  codeCardCode: {
    fontSize: 34, fontWeight: '800', color: '#171233', letterSpacing: 6,
  },
  backWrap: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', marginTop: 18 },
  backText: { color: '#2E6BD8', fontSize: 15, fontWeight: '600' },
});
