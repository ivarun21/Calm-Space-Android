import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, BackHandler, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import Toast from 'react-native-toast-message';
import { INPUT_LIMITS, validateNewPassword } from '@/lib/inputSafety';
import {
  checkInAppResetOtp,
  inAppOtpMessage,
  requestInAppResetOtp,
  resetPasswordWithInAppOtp,
  validateForgotPasswordDetails,
  validateForgotSecurityDetails,
} from '@/lib/forgotPassword';
import { markKeyRecoveryNeeded } from '@/lib/privateData';
import PinBoxes from '@/components/PinBoxes';
import { topSafePadding } from '@/lib/topSafePadding';
import { DateField } from '@/components/DateField';
import { scrollPaddingAboveKeyboard, useKeyboardSafeScroll } from '@/lib/useComposerPadding';

type Step = 'details' | 'email' | 'otp' | 'password' | 'done';

// Forgot Password kram (Varun, 23 Dec 2026): pehle security
// details (registration, DOB, phone) ke sawal -> phir email ->
// saare sawal aur email account se theek match hon tabhi OTP
// banta hai, table mein save hota hai aur app mein dikhta hai ->
// user neeche wale box mein wahi OTP daalta hai -> OTP sahi ho
// to New Password aur Confirm Password aata hai -> woh screen
// poori karne par hi password badalta hai, back karne par purana
// password hi rehta hai. Login par app Security PIN ek baar
// maangta hai, aur PIN bhool jaye to wahi Forgot PIN aata hai.
// Data delete kabhi nahi.
// Asli component: pehle ye render ke beech function call tha, isliye
// onPress handler (jo in-flight ref padhta hai) render me chalta hua
// lagta tha. Component me onPress sirf dabane par chalta hai.
function SubmitButton({ label, onPress, isLoading }: {
  label: string; onPress: () => void; isLoading: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.button, isLoading && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={isLoading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isLoading, busy: isLoading }}
    >
      {isLoading && <ActivityIndicator size="small" color="#FFFFFF" />}
      <Text style={[styles.buttonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{isLoading ? 'Please wait...' : label}</Text>
    </TouchableOpacity>
  );
}

export default function ForgotPasswordScreen() {
  const router = useRouter();
  // Email box aur Get OTP keyboard ke upar rahen: manual inset +
  // focus-scroll, Login/Register wala hi pattern.
  const { keyboardInset, scrollRef, onScroll, scrollFocusedIntoView } = useKeyboardSafeScroll();
  const [step, setStep] = useState<Step>('details');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [shownOtp, setShownOtp] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [newPasswordVisible, setNewPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const inFlight = useRef(false);

  const run = useCallback(async (work: () => Promise<void>) => {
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
  }, []);

  // Pehle security sawal, phir email. Pehle page par sirf format
  // check hota hai; account se match email wale page par Get OTP
  // dabane par hota hai, aur OTP tabhi dikhta hai jab match ho.
  const submitDetails = useCallback(() => run(async () => {
    const checked = validateForgotSecurityDetails({
      registrationNumber, dateOfBirth, phoneNumber,
    });
    if (!checked.ok) {
      Toast.show({ type: 'error', text1: checked.error });
      return;
    }
    setStep('email');
  }), [run, registrationNumber, dateOfBirth, phoneNumber]);

  const submitEmail = useCallback(() => run(async () => {
    const checked = validateForgotPasswordDetails({
      email, registrationNumber, dateOfBirth, phoneNumber,
    });
    if (!checked.ok) {
      Toast.show({ type: 'error', text1: checked.error });
      return;
    }
    const result = await requestInAppResetOtp(checked.value);
    if (result.status === 'rate_limited') {
      Toast.show({
        type: 'error',
        text1: 'Too many tries.',
        text2: 'Please wait for some time and try again.',
      });
      return;
    }
    if (result.status === 'not_ready' || result.status === 'error') {
      Toast.show({
        type: 'error',
        text1: inAppOtpMessage(result.status),
      });
      return;
    }
    if (result.status !== 'ok') {
      Toast.show({
        type: 'error',
        text1: 'Those details do not match this account.',
        text2: 'Check your registration number, date of birth, phone saved in your profile, and the email you log in with.',
      });
      return;
    }
    setShownOtp(result.otp);
    setOtp('');
    setStep('otp');
  }), [run, email, registrationNumber, dateOfBirth, phoneNumber]);

  const resendOtp = useCallback(() => run(async () => {
    const checked = validateForgotPasswordDetails({
      email, registrationNumber, dateOfBirth, phoneNumber,
    });
    if (!checked.ok) {
      Toast.show({ type: 'error', text1: checked.error });
      return;
    }
    const result = await requestInAppResetOtp(checked.value);
    if (result.status !== 'ok') {
      Toast.show({
        type: 'error',
        text1: result.status === 'rate_limited'
          ? 'Too many tries. Please wait for some time and try again.'
          : result.status === 'mismatch'
            ? 'Those details do not match this account.'
            : inAppOtpMessage(result.status),
      });
      return;
    }
    setShownOtp(result.otp);
    setOtp('');
    Toast.show({ type: 'success', text1: 'A new OTP is shown above.' });
  }), [run, email, registrationNumber, dateOfBirth, phoneNumber]);

  const submitOtp = useCallback((enteredOtp = otp) => run(async () => {
    const status = await checkInAppResetOtp(email, enteredOtp);
    if (status !== 'ok') {
      Toast.show({ type: 'error', text1: inAppOtpMessage(status) });
      return;
    }
    setStep('password');
  }), [run, email, otp]);

  const submitPassword = useCallback(() => run(async () => {
    const check = validateNewPassword(newPassword);
    if (!check.ok) {
      Toast.show({ type: 'error', text1: check.error });
      return;
    }
    if (newPassword !== confirmPassword) {
      Toast.show({ type: 'error', text1: 'Passwords do not match' });
      return;
    }
    // Password sirf yahan badalta hai, New Password screen poori
    // karke Update dabane par. Isse pehle back karne par purana
    // password hi rehta hai.
    const result = await resetPasswordWithInAppOtp(email, otp, newPassword);
    if (result.status !== 'ok') {
      Toast.show({
        type: 'error',
        text1: result.status === 'weak_password'
          ? 'Please choose a stronger password.'
          : inAppOtpMessage(result.status),
      });
      if (result.status === 'expired' || result.status === 'too_many_attempts') {
        setOtp('');
        setStep('otp');
      }
      return;
    }
    // Login par Security PIN ek baar poochha jaye, purana niyam.
    if (result.userId) await markKeyRecoveryNeeded(result.userId);
    setStep('done');
  }), [run, email, otp, newPassword, confirmPassword]);

  // Password badal gaya, ab naye password se login karo. Login
  // par app Security PIN ek baar maangega; PIN bhool jaye to wahi
  // Forgot PIN milega, yahan nahi.
  const goToAccount = useCallback(() => router.replace('/'), [router]);
  const finish = useCallback(() => {
    // Back karne par password nahi badalta, purana password hi
    // rehta hai. Yahan koi session banta hi nahi.
    router.replace('/');
  }, [router]);

  // Phone ka back button bhi wahi kare: New Password screen se
  // back matlab password change nahi hua.
  useEffect(() => {
    if (step !== 'otp' && step !== 'password') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      finish();
      return true;
    });
    return () => subscription.remove();
  }, [step, finish]);

  const field = (
    label: string, value: string, set: (v: string) => void,
    placeholder: string, extra: object = {},
  ) => (
    <>
      <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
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

  // Varun (26 Dec 2026): Forgot Password screen par eye button,
  // taaki password visible ho sake. Dono field ka apna toggle.
  const passwordField = (
    label: string, value: string, set: (v: string) => void,
    placeholder: string, visible: boolean, setVisible: (v: boolean) => void,
    showLabel: string, hideLabel: string,
  ) => (
    <>
      <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
      <View style={styles.passwordWrap}>
        <TextInput
          style={styles.passwordInput}
          placeholder={placeholder}
          placeholderTextColor="#6E6A85"
          value={value}
          onChangeText={set}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={label}
          onFocus={scrollFocusedIntoView}
          secureTextEntry={!visible}
          maxLength={INPUT_LIMITS.newPassword}
        />
        <TouchableOpacity
          onPress={() => setVisible(!visible)}
          style={styles.eyeIcon}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel={visible ? hideLabel : showLabel}
        >
          <Ionicons name={visible ? 'eye-off' : 'eye'} size={22} color="#6E6A85" />
        </TouchableOpacity>
      </View>
    </>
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
          <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Forgot Password</Text>

          {step === 'email' && (
            <>
              <Text style={styles.subtitle}>
                Now enter the email you use to log in. Tap Get OTP, and
                your 6-digit OTP will be shown in the app only after
                your security details match this account.
              </Text>
              {field('Email-Id', email, setEmail, 'Your email address', {
                keyboardType: 'email-address', maxLength: INPUT_LIMITS.loginId,
              })}
              <SubmitButton label="Get OTP" onPress={submitEmail} isLoading={isLoading} />
              <TouchableOpacity
                style={styles.backWrap}
                onPress={() => setStep('details')}
                disabled={isLoading}
                accessibilityRole="button"
                accessibilityLabel="Back to Security Questions"
              >
                <Text style={[styles.backText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Back to Security Questions</Text>
              </TouchableOpacity>
            </>
          )}

          {step === 'otp' && (
            <>
              <Text style={styles.subtitle}>
                Your details matched. Your OTP is shown below. Enter
                the same OTP in the box. The OTP works for 5 minutes
                and only once.
              </Text>
              <View style={styles.codeCard}>
                <Text style={[styles.codeLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Your OTP</Text>
                <Text style={[styles.codeText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{shownOtp}</Text>
              </View>
              <PinBoxes
                label="Enter OTP"
                value={otp}
                onChange={setOtp}
                autoFocus
                showDigits
                onFocus={scrollFocusedIntoView}
                onComplete={(entered) => { void submitOtp(entered); }}
              />
              <SubmitButton label="Verify OTP" onPress={() => { void submitOtp(); }} isLoading={isLoading} />
              <TouchableOpacity
                style={styles.backWrap}
                onPress={resendOtp}
                disabled={isLoading}
                accessibilityRole="button"
                accessibilityLabel="Get a New OTP"
              >
                <Text style={[styles.backText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  Get a New OTP
                </Text>
              </TouchableOpacity>
            </>
          )}

          {step === 'details' && (
            <>
              <Text style={styles.subtitle}>
                First answer these security questions. Then we will ask
                for your email, and your OTP will be shown only after
                these details match your account.
              </Text>
              {field('Registration No.', registrationNumber, setRegistrationNumber,
                'Registration number', { keyboardType: 'number-pad', maxLength: 20 })}
              <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Date of Birth</Text>
              <DateField label="Date of Birth" value={dateOfBirth}
                onChange={setDateOfBirth} format="DD/MM/YYYY"
                placeholder="DD/MM/YYYY" initialYearsAgo={20} />
              {field('Phone Number', phoneNumber, setPhoneNumber,
                'Phone number saved in your profile', {
                  keyboardType: 'phone-pad', maxLength: 16,
                })}
              <SubmitButton label="Continue" onPress={submitDetails} isLoading={isLoading} />
            </>
          )}

          {step === 'password' && (
            <>
              <Text style={[styles.subtitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Choose a new password.</Text>
              {passwordField('New Password', newPassword, setNewPassword,
                'Enter new password', newPasswordVisible,
                setNewPasswordVisible,
                'Show new password', 'Hide new password')}
              {passwordField('Confirm New Password', confirmPassword,
                setConfirmPassword, 'Confirm new password',
                confirmPasswordVisible, setConfirmPasswordVisible,
                'Show confirm password', 'Hide confirm password')}
              <SubmitButton label="Update Password" onPress={submitPassword} isLoading={isLoading} />
            </>
          )}

          {step === 'done' && (
            <View style={styles.doneCard}>
              <Text style={[styles.doneText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Your password has been updated.</Text>
              <Text style={styles.doneText}>
                Log in with your new password. The app will ask for
                your security PIN once to open your older locked
                journal entries and private messages. Forgot the PIN
                too? The Forgot PIN option is right there in the same
                box. Your private data comes back and nothing is
                deleted.
              </Text>
              <SubmitButton label="Go to Log-In" onPress={goToAccount} isLoading={isLoading} />
            </View>
          )}

          <TouchableOpacity
            style={styles.backWrap}
            onPress={finish}
            accessibilityRole="button"
            accessibilityLabel="Back to Log-In"
          >
            <Text style={[styles.backText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Back to Log-In</Text>
          </TouchableOpacity>

          {step === 'details' && (
            <View style={styles.noteCard}>
              <Text style={[styles.noteTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>A small note</Text>
              <Text style={styles.noteText}>
                After the reset, log in with your new password. The
                app will ask for your security PIN once, so your older
                locked journal entries and private messages open again.
                Forgot the PIN too? The Forgot PIN option is right
                there in the same box.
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
    paddingTop: topSafePadding(60, 36), paddingBottom: 28, maxWidth: 520, width: '100%',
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
  passwordWrap: { position: 'relative', marginBottom: 20 },
  passwordInput: {
    backgroundColor: '#F7F0FE', borderRadius: 28, paddingHorizontal: 22,
    paddingRight: 56, paddingVertical: 17, fontSize: 16, color: '#171233',
    borderWidth: 1, borderColor: '#E7E0F5',
  },
  eyeIcon: {
    position: 'absolute', right: 12, top: 0, bottom: 0,
    justifyContent: 'center', paddingHorizontal: 6,
  },
  button: {
    backgroundColor: '#5B4BC4', paddingVertical: 18, borderRadius: 32,
    width: '100%', alignItems: 'center', justifyContent: 'center',
    flexDirection: 'row', gap: 8, marginTop: 6, minHeight: 58,
  },
  buttonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  codeCard: {
    backgroundColor: '#F7F0FE', borderRadius: 24, padding: 18,
    borderWidth: 1, borderColor: '#E7E0F5', alignItems: 'center',
    marginBottom: 18,
  },
  codeLabel: { fontSize: 14, color: '#4B4560', marginBottom: 4 },
  codeText: {
    fontSize: 34, fontWeight: '800', color: '#171233',
    letterSpacing: 6,
  },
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
  backWrap: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', marginTop: 18 },
  backText: { color: '#2E6BD8', fontSize: 15, fontWeight: '600' },
});
