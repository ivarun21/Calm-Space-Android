import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, StatusBar } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import SplashLogo from '@/components/SplashLogo';
import { BackButton } from '@/components/BackButton';
import { supabase } from '@/lib/supabase';
import { checkRegistrationNumberExists } from "@/api/Profile";
import { validateEmail, validateName, validateRegistrationNumber } from '@/lib/validation';
import Toast from 'react-native-toast-message';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS, validateNewPassword } from '@/lib/inputSafety';
import { friendlyErrorMessage } from '@/lib/userError';
import { Alert } from '@/lib/appAlert';
import { unlockPrivateData } from '@/lib/privateData';
import {
  isValidRecoveryPin, saveRecoveryPinInBackground,
} from '@/lib/recoveryPin';
import PinBoxes from '@/components/PinBoxes';
import { AUTH_TIMEOUTS, isNetworkTimeoutError, withNetworkTimeout, yieldToUi } from '@/lib/networkTimeout';
import { scrollPaddingAboveKeyboard, useKeyboardSafeScroll } from '@/lib/useComposerPadding';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function StudentRegister() {
  const router = useRouter();
  // Password/confirm form ke sabse neeche hain: manual keyboard inset
  // se poora form keyboard ke upar rehta hai aur focus par field
  // scroll hokar dikhta hai (edge-to-edge Android par window resize
  // nahi hoti, isliye sirf KeyboardAvoidingView kaafi nahi tha).
  const { keyboardInset, scrollRef, onScroll, scrollFocusedIntoView } = useKeyboardSafeScroll();
  const [name, setName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryPin, setRecoveryPinValue] = useState('');
  const [confirmRecoveryPin, setConfirmRecoveryPin] = useState('');
  // Account banne ke baad PIN screen: form mein PIN nahi poochhte.
  const [pinSetup, setPinSetup] = useState<{ userId: string; email: string; profileSaved: boolean } | null>(null);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [loading, setLoading] = useState<boolean>(false);
  // Set only when Supabase rate-limits us; a normal failed attempt
  // (validation, taken username, ...) must not lock the form for 60s.
  const [rateLimitedUntil, setRateLimitedUntil] = useState<number>(0);
  const registrationRequestInFlight = useRef(false);

  const isCaptchaAuthError = (message?: string) => {
    const text = (message || '').toLowerCase();
    return (
      text.includes('captcha') ||
      text.includes('bot protection') ||
      text.includes('verification required')
    );
  };

  const getAuthErrorDetails = (message?: string, fallback = 'Registration failed') => {
    if (isCaptchaAuthError(message)) {
      return {
        title: 'Security check required',
        message: 'A security check is required right now. Please try again in a little while.',
      };
    }

    return {
      title: fallback,
      message: friendlyErrorMessage(
        { message },
        'We could not create your account. Please check your details and try again.',
      ),
    };
  };

  // Helper function to capitalize first letter of each word
  const capitalizeWords = (text: string) => {
    return text.replace(/\b\w/g, (char) => char.toUpperCase());
  };


  // Handler for name input - capitalize first letter of each word
  const handleNameChange = (text: string) => {
    const capitalized = capitalizeWords(text);
    setName(capitalized);
  };

  // Handler for email input - enforce lowercase and validate format
  const handleEmailChange = (text: string) => {
    setEmail(text.toLowerCase().trim());
  };

  // Handler for registration number - only numbers
  const handleRegistrationChange = (text: string) => {
    const numbers = text.replace(/[^0-9]/g, '');
    setRegistrationNumber(numbers);
  };

  // Local validation first (format, length, real calendar date), the
  // network uniqueness checks only after everything local passes.
  // Returns the trimmed/normalized values to store, or null after
  // showing one plain message. Nothing raw or untrimmed is saved.
  const validateStudentData = async (input: {
    name: string;
    registrationNumber: string;
    email: string;
    password: string;
    confirmPassword: string;
    consentAccepted: boolean;
  }) => {
    if (!input.name.trim() || !input.email.trim() || !input.registrationNumber.trim() || !input.password || !input.confirmPassword) {
      Alert.alert("Missing Fields", "All fields are required.");
      return null;
    }
    const nameCheck = validateName(input.name);
    if (!nameCheck.ok) { Alert.alert("Invalid Name", nameCheck.error); return null; }
    const emailCheck = validateEmail(input.email);
    if (!emailCheck.ok) {
      Alert.alert("Invalid Email", "Please enter a valid email address (e.g., name@example.com).");
      return null;
    }
    // Registration number compulsory hai. Username, phone, faculty
    // aur date of birth Settings se baad mein bhare ja sakte hain.
    const registrationCheck = validateRegistrationNumber(input.registrationNumber);
    if (!registrationCheck.ok || !/^\d{1,15}$/.test(registrationCheck.value) || /^0+$/.test(registrationCheck.value)) {
      Alert.alert("Invalid Registration Number", "Registration number must contain only numbers.");
      return null;
    }
    const registrationValue = registrationCheck.value;
    const passwordCheck = validateNewPassword(input.password);
    if (!passwordCheck.ok) { Alert.alert("Invalid Password", passwordCheck.error); return null; }
    if (input.password !== input.confirmPassword) {
      Alert.alert("Passwords do not match", "Please re-enter the same password in both fields.");
      return null;
    }
    if (!input.consentAccepted) {
      Alert.alert("Consent required", "Please accept the Terms of Service and Privacy Policy to register.");
      return null;
    }
    let registrationTaken: boolean;
    try {
      registrationTaken = await checkRegistrationNumberExists(registrationValue);
    } catch (err) {
      Alert.alert(
        "Could not verify",
        isNetworkTimeoutError(err)
          ? "Checking your registration number is taking too long. Please check your connection and tap Create Account again."
          : "We could not verify your registration number. Please check your connection and try again.",
      );
      return null;
    }
    if (registrationTaken) {
      Alert.alert("Registration Number taken", "Registration number is already taken.");
      return null;
    }
    return { name: nameCheck.value, registrationNumber: registrationValue, email: emailCheck.value };
  };

  async function signUpWithEmail() {
    // Double-tap guard first, before any await: validation below does
    // network checks, so claiming the slot only after it would let a
    // second tap start a parallel registration.
    if (registrationRequestInFlight.current) return;
    registrationRequestInFlight.current = true;
    setLoading(true);
    // Let the "Creating account..." state paint before any heavy or
    // network work, so the button never looks frozen on old phones.
    await yieldToUi();
    try {
      const remainingMs = rateLimitedUntil - Date.now();
      if (remainingMs > 0) {
        Alert.alert(
          "Please wait",
          `Please wait ${Math.ceil(remainingMs / 1000)} seconds before trying again to avoid rate limits.`
        );
        return;
      }

      const validated = await validateStudentData({
        name, registrationNumber, email, password, confirmPassword, consentAccepted
      });
      if (!validated) return;

      logger.info('Attempting registration for email:', { email: validated.email });

      // Step 1: Sign up the user with all profile data in metadata
      const { data: authData, error: authError } = await withNetworkTimeout(
        supabase.auth.signUp({
          email: validated.email,
          password,
          options: {
            data: {
              name: validated.name,
              registration_number: validated.registrationNumber,
              type: "STUDENT",
            },
          },
        }),
        AUTH_TIMEOUTS.authMs,
        'Account creation',
      );

      if (authError) {
        logger.error('Registration auth failure', authError);

        if (isCaptchaAuthError(authError.message)) {
          const authErrorDetails = getAuthErrorDetails(authError.message);
          Alert.alert(authErrorDetails.title, authErrorDetails.message);
          setLoading(false);
          return;
        }

        // Handle specific Supabase errors
        const msg = authError.message.toLowerCase();
        if (msg.includes('rate limit') || authError.status === 429) {
          setRateLimitedUntil(Date.now() + 60000);
          Alert.alert("Please wait", "Too many attempts. Please wait a few minutes and try again.");
        } else if (msg.includes('already registered') || msg.includes('exists')) {
          Alert.alert("Account exists", "This email is already registered. Please login instead.", [
            { text: "Go to Login", onPress: () => router.replace('/') }
          ]);
        } else {
          Alert.alert("Registration Failed", friendlyErrorMessage(authError, "We could not create your account. Please check your details and try again."));
        }
        setLoading(false);
        return;
      }

      if (!authData?.user) {
        Alert.alert("Error", "Account creation returned no data. Please try again.");
        setLoading(false);
        return;
      }

      logger.info('Auth account created successfully', { userId: authData.user.id });

      // If email confirmation is required, the session might be null
      if (!authData.session) {
        Alert.alert(
          "Verify your email",
          "Account created! Please check your inbox and verify your email address before logging in.",
          [{ text: "OK", onPress: () => router.replace('/') }]
        );
        setLoading(false);
        return;
      }

      // If we reach here, we have a session. Wait for trigger to complete just in case.
      await new Promise(resolve => setTimeout(resolve, 500));

      // Safety net: make sure the profile row exists even if the
      // automatic profile creation hit a clash with older details.
      // Supabase reports failures in the returned error (it does not
      // throw), so check it, retry once, and be honest if the profile
      // details still did not save — the account itself exists either
      // way, so this must not block entering the app.
      const profilePayload = {
        id: authData.user.id,
        email: validated.email,
        name: validated.name,
        // Trigger wala hi default username, Settings se badal sakte hain.
        username: `u_${authData.user.id.slice(0, 8)}`,
        type: 'STUDENT',
        registration_number: Number(validated.registrationNumber),
        phone_number: null,
        course: null,
        date_of_birth: null,
        profile_picture_index: Math.floor(Math.random() * 20),
      };
      // Session wala user wahi ho tabhi profile likho. Session
      // na mile ya id alag ho (purana/deleted account) to upsert
      // profiles_id_fkey todta hai, isliye pehle pakka karo aur
      // row pehle se ho to dobara insert ki koshish hi mat karo.
      let profileSaved = false;
      const { data: sessionCheck } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      if (sessionCheck.session?.user?.id === authData.user.id) {
        const { data: existingProfile } = await supabase
          .from('profiles').select('id').eq('id', authData.user.id).maybeSingle()
          .then((r) => r, () => ({ data: null }));
        profileSaved = !!existingProfile;
      } else {
        profileSaved = true;
      }
      for (let attempt = 0; attempt < 2 && !profileSaved; attempt++) {
        try {
          const { error: profileError } = await withNetworkTimeout(
            supabase.from('profiles').upsert(
              profilePayload,
              // Update on conflict: repairs a minimal profile row the
              // signup trigger may have saved when a field clashed.
              { onConflict: 'id' },
            ),
            AUTH_TIMEOUTS.profileMs,
            'Profile creation',
          );
          if (!profileError) {
            profileSaved = true;
          } else {
            logger.warn('Profile safety-net save failed', { code: profileError.code, attempt });
          }
        } catch {
          logger.warn('Profile safety-net save was skipped', { attempt });
        }
        if (!profileSaved && attempt === 0) {
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }

      // Naye account ki private key password se banti hai aur public
      // key publish hoti hai, taaki pehla message bhi encrypted jaye.
      // Derivation is chunked (UI stays alive) and the whole step is
      // time-bounded and non-blocking: the account already exists, so
      // a slow/failed key publish must not hang or fail registration;
      // the next login retries the publish.
      try {
        await yieldToUi();
        await withNetworkTimeout(
          unlockPrivateData(authData.user.id, validated.email, password),
          AUTH_TIMEOUTS.unlockMs,
          'Private key setup',
        );
      } catch {
        logger.warn('Private key setup deferred to next login');
      }
      // Account ban gaya, ab PIN set karne ki screen aayegi.
      setPinSetup({ userId: authData.user.id, email: validated.email, profileSaved });

    } catch (err: any) {
      logger.error('Registration logic exception', err);
      if (isNetworkTimeoutError(err)) {
        // A timed-out sign-up may still have created the account
        // server-side. Send the user to login first (login rebuilds a
        // missing profile from signup metadata); registering again is
        // only needed if login says the account does not exist.
        Alert.alert(
          "This is taking too long",
          "Account creation did not finish in time. Your account may already be created, so please try signing in with the same email and password first. If sign-in says the account does not exist, check your connection and register again.",
          [
            { text: "Go to Login", onPress: () => router.replace('/') },
            { text: "Try Again", style: "cancel" },
          ],
        );
      } else {
        Alert.alert("Error", "An unexpected error occurred. Please check your connection and try again.");
      }
    } finally {
      registrationRequestInFlight.current = false;
      setLoading(false);
    }
  }


  const submitRecoveryPin = () => {
    if (!pinSetup) return;
    if (!isValidRecoveryPin(recoveryPin) || recoveryPin !== confirmRecoveryPin) {
      Alert.alert("Recovery PIN", "Set the same 6-digit recovery PIN twice. It brings your private data back if you forget your password.");
      return;
    }
    // PIN save peeche chalta rahega, user turant home par jayega.
    // Save fail ho to gate PIN page saaf message ke saath wapas
    // layega, isliye yahan wait karne ki zaroorat nahi.
    saveRecoveryPinInBackground(pinSetup.userId, pinSetup.email, recoveryPin);
    if (!pinSetup.profileSaved) {
      Alert.alert(
        'Account created',
        'Your account was created, but your profile details could not be saved yet. Please check them in Settings after signing in, and contact support if any details are missing.',
        [{ text: 'Continue', onPress: () => router.replace('/student/student-home') }],
      );
      return;
    }
    Toast.show({
      type: 'success',
      text1: 'Registration successful!',
      text2: 'Welcome to CALM Space',
      position: 'top',
      visibilityTime: 2000,
    });
    router.replace('/student/student-home');
  };

  if (pinSetup) {
    return (
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.container}>
        <KeyboardAvoidingView style={[styles.flex1, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} style={styles.flex1} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" bounces={false} overScrollMode="never">
            <View style={[styles.scrollContainer, { paddingBottom: scrollPaddingAboveKeyboard(30, keyboardInset) }]}>
              <View style={styles.logoWrap}><SplashLogo size={150} /></View>
              <Text style={styles.title}>Set Your Recovery PIN</Text>
              <Text style={styles.noticeText}>Your account is ready. Keep this PIN safe. If you forget your password, this PIN brings your private journal entries and messages back.</Text>
              <PinBoxes label="Recovery PIN" value={recoveryPin} onChange={setRecoveryPinValue} onFocus={scrollFocusedIntoView} />
              <PinBoxes label="Confirm Recovery PIN" value={confirmRecoveryPin} onChange={setConfirmRecoveryPin} onFocus={scrollFocusedIntoView} />
              <TouchableOpacity style={styles.registerButton} onPress={submitRecoveryPin} accessibilityRole="button" accessibilityLabel="Save PIN and Continue">
                <Text style={styles.registerButtonText}>Save PIN and Continue</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </LinearGradient>
    );
  }

  return (
    <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.container}>
      <KeyboardAvoidingView style={[styles.flex1, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} style={styles.flex1} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" bounces={false} overScrollMode="never">
          <View style={[styles.scrollContainer, { paddingBottom: scrollPaddingAboveKeyboard(30, keyboardInset) }]}>
            <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
            <View style={styles.logoWrap}><SplashLogo size={150} /></View>
            <Text style={styles.title}>Start Your Journey</Text>
            <Text style={styles.noticeText}>Please fill the form carefully. Multiple registration attempts may trigger a security cooldown.</Text>

            <Text style={styles.label}>Full Name</Text>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.input} value={name} onChangeText={handleNameChange} placeholder="e.g. Alex Smith" placeholderTextColor="#6E6A85" autoCapitalize="words" maxLength={INPUT_LIMITS.name} accessibilityLabel="Full Name" />

            <Text style={styles.label}>Email-Id</Text>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.input} value={email} onChangeText={handleEmailChange} placeholder="e.g.@example.com" placeholderTextColor="#6E6A85" keyboardType="email-address" autoCapitalize="none" maxLength={INPUT_LIMITS.email} accessibilityLabel="Email-Id" />

            <Text style={styles.label}>Registration No.</Text>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.input} value={registrationNumber} onChangeText={handleRegistrationChange} placeholder="@registration no." placeholderTextColor="#6E6A85" keyboardType="numeric" maxLength={INPUT_LIMITS.registrationNumber} accessibilityLabel="Registration number" />

            <Text style={styles.label}>Password</Text>
            <View style={styles.passwordWrapper}>
              <TextInput onFocus={scrollFocusedIntoView} style={styles.passwordInput} value={password} onChangeText={setPassword} placeholder="••••••••" placeholderTextColor="#6E6A85" secureTextEntry={!passwordVisible} maxLength={INPUT_LIMITS.newPassword} accessibilityLabel="Password" />
              <TouchableOpacity onPress={() => setPasswordVisible(!passwordVisible)} style={styles.passwordToggle} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}>
                <Ionicons name={passwordVisible ? 'eye' : 'eye-off'} size={22} color="#6E6A85" />
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Confirm Password</Text>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.input} value={confirmPassword} onChangeText={setConfirmPassword} placeholder="Re-enter your password" placeholderTextColor="#6E6A85" secureTextEntry={!passwordVisible} maxLength={INPUT_LIMITS.newPassword} accessibilityLabel="Confirm password" />

            <View style={styles.consentRow}>
              <TouchableOpacity onPress={() => setConsentAccepted((v) => !v)} hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }} accessibilityRole="checkbox" accessibilityLabel="Accept Terms and Privacy Policy" accessibilityState={{ checked: consentAccepted }} style={[styles.checkbox, consentAccepted && styles.checkboxChecked]}>
                {consentAccepted && <Ionicons name="checkmark" size={16} color="#fff" />}
              </TouchableOpacity>
              <Text style={styles.consentText}>
                I agree to the{' '}
                <Text style={styles.consentLink} onPress={() => router.push('/term')}>Terms</Text>
                {' '}and{' '}
                <Text style={styles.consentLink} onPress={() => router.push('/settings/privacy')}>Privacy Policy</Text>
              </Text>
            </View>

            <TouchableOpacity style={[styles.registerButton, loading && styles.registerButtonDisabled]} onPress={signUpWithEmail} disabled={loading} accessibilityRole="button" accessibilityLabel="Create Account" accessibilityState={{ disabled: loading, busy: loading }}>
              <Text style={styles.registerButtonText}>{loading ? 'Creating account...' : 'Create Account'}</Text>
            </TouchableOpacity>

            <View style={styles.loginRow}>
              <Text style={styles.loginText}>Already have an account? </Text>
              <TouchableOpacity onPress={() => router.replace('/')} accessibilityRole="button" accessibilityLabel="Log In">
                <Text style={styles.loginLink}>Log In</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex1: { flex: 1 },
  scrollContainer: { paddingHorizontal: 34, paddingTop: HEADER_TOP_PADDING, paddingBottom: 28, maxWidth: 520, width: '100%', alignSelf: 'center' },
  backButton: { alignSelf: 'flex-start', marginBottom: 8 },
  logoWrap: { alignItems: 'center', marginBottom: 24 },
  noticeText: { textAlign: 'center', fontSize: 13, color: '#4B4560', lineHeight: 18, marginTop: -24, marginBottom: 28, paddingHorizontal: 8 },
  title: { textAlign: 'center', fontSize: 32, fontWeight: '800', color: '#171233', marginBottom: 40, letterSpacing: 0.2 },
  label: { fontSize: 15, color: '#171233', marginBottom: 8, fontWeight: '500' },
  input: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 22, paddingVertical: 17, fontSize: 16, marginBottom: 22, color: '#171233', borderWidth: 1, borderColor: '#E7E0F5' },
  selectButton: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 22, paddingVertical: 17, marginBottom: 22, borderWidth: 1, borderColor: '#E7E0F5', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  inputText: { fontSize: 16, flex: 1 },
  dobInput: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 14, paddingVertical: 17, fontSize: 16, textAlign: 'center', color: '#171233', borderWidth: 1, borderColor: '#E7E0F5' },
  passwordWrapper: { position: 'relative', marginBottom: 22 },
  passwordInput: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 22, paddingVertical: 17, paddingRight: 52, fontSize: 16, color: '#171233', borderWidth: 1, borderColor: '#E7E0F5' },
  passwordToggle: { position: 'absolute', right: 18, top: 15, padding: 4 },
  consentRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 22 },
  checkbox: { width: 24, height: 24, borderWidth: 1.5, borderColor: '#C9BEEA', borderRadius: 6, alignItems: 'center', justifyContent: 'center', marginRight: 10, backgroundColor: '#FFFFFF' },
  checkboxChecked: { backgroundColor: '#5B4BC4', borderColor: '#5B4BC4' },
  consentText: { flex: 1, color: '#4B4560', fontSize: 14, lineHeight: 20 },
  consentLink: { color: '#171233', textDecorationLine: 'underline' },
  registerButton: { backgroundColor: '#5B4BC4', paddingVertical: 18, borderRadius: 32, width: '100%', alignItems: 'center', justifyContent: 'center', minHeight: 58 },
  registerButtonText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  registerButtonDisabled: { opacity: 0.6 },
  loginRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 28 },
  loginText: { color: '#171233', fontSize: 15 },
  loginLink: { color: '#2E6BD8', fontSize: 15, fontWeight: '700' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' },
  modalContainer: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '70%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderBottomColor: '#E7E0F5' },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#5B4BC4' },
  courseItem: { padding: 16, borderBottomWidth: 1, borderBottomColor: '#F8F1FC', backgroundColor: '#FFFFFF' },
  courseText: { fontSize: 16, color: '#171233' },
});
