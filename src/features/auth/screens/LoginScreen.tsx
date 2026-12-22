import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import SplashLogo from '@/components/SplashLogo';
import AppLoadingScreen from '@/components/AppLoadingScreen';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View, StyleSheet, ActivityIndicator, StatusBar } from 'react-native';
import { supabase } from '@/lib/supabase';
import Toast from 'react-native-toast-message';
import { useAuth } from '@/providers/AuthProvider';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { validateEmail, validateRegistrationNumber } from '@/lib/validation';
import { resolveLoginEmail } from '@/lib/loginEmail';
import { AUTH_TIMEOUTS, isNetworkTimeoutError, withNetworkTimeout, yieldToUi } from '@/lib/networkTimeout';
import { ensureOwnProfile } from '@/lib/ensureProfile';
import { recordAudit } from '@/lib/integrity';
import { migratePlainBookingReasons, unlockPrivateData } from '@/lib/privateData';
import { checkLoginBlock, loginBlockMessage, recordLoginAttempt } from '@/lib/loginGuard';
import { isPasskeyAvailable, signInWithPasskey } from '@/lib/passkey';
import { Alert } from '@/lib/appAlert';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ACCOUNT_NOT_FOUND_NOTICE_KEY, ADMIN_BLOCKED_MESSAGE,
  ADMIN_BLOCKED_NOTICE_KEY, fetchAdminBlockedStatus,
} from '@/lib/adminUpdates';
import { ACCOUNT_NOT_FOUND_MESSAGE } from '@/lib/userError';
import { useKeyboardSafeScroll } from '@/lib/useComposerPadding';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(60, (StatusBar.currentHeight ?? 0) + 20);

export default function FrontPage() {
  const router = useRouter();
  // Keyboard khulte hi screen upar khiske: edge-to-edge Android par
  // window resize nahi hoti, isliye manual keyboard inset se poora
  // form keyboard ke upar rehta hai aur focus wala box (email ya
  // password) scroll hokar saaf dikhta hai, Log-In button ke saath.
  const { keyboardInset, scrollRef, onScroll, scrollFocusedIntoView } = useKeyboardSafeScroll();
  const [loginInput, setLoginInput] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [isForgotPasswordLoading, setIsForgotPasswordLoading] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [profileFetchFailed, setProfileFetchFailed] = useState(false);
  const [profileRetryNonce, setProfileRetryNonce] = useState(0);
  // Synchronous guards prevent duplicate auth requests before React rerenders.
  const loginRequestInFlight = useRef(false);
  const redirectedForUserRef = useRef<string | null>(null);
  const passwordResetInFlight = useRef(false);
  const { session, loading } = useAuth();

  // Admin ne chalu session mein block kiya ho to AuthProvider bahar
  // nikal kar ye notice chhodta hai; login screen par saaf dikhao.
  useEffect(() => {
    if (loading || session?.user?.id) return;
    let active = true;
    void (async () => {
      const deleted = await AsyncStorage.getItem(ACCOUNT_NOT_FOUND_NOTICE_KEY)
        .catch(() => null);
      if (deleted) {
        await AsyncStorage.removeItem(ACCOUNT_NOT_FOUND_NOTICE_KEY)
          .catch(() => undefined);
        if (active) Alert.alert(ACCOUNT_NOT_FOUND_MESSAGE);
        return;
      }
      const notice = await AsyncStorage.getItem(ADMIN_BLOCKED_NOTICE_KEY)
        .catch(() => null);
      if (!active || !notice) return;
      await AsyncStorage.removeItem(ADMIN_BLOCKED_NOTICE_KEY).catch(() => undefined);
      if (active) {
        Alert.alert('Account blocked', ADMIN_BLOCKED_MESSAGE);
      }
    })();
    return () => { active = false; };
  }, [loading, session?.user?.id]);

  const isCaptchaAuthError = (error: { message?: string } | null | undefined) => {
    const message = (error?.message || '').toLowerCase();
    return (
      message.includes('captcha') ||
      message.includes('bot protection') ||
      message.includes('verification required')
    );
  };

  const getAuthErrorDetails = (error: { message?: string } | null | undefined, fallback: string) => {
    if (isCaptchaAuthError(error)) {
      return {
        title: 'Security check required',
        message:
          'A security check is required right now. Please try again in a little while.',
      };
    }

    const message = error?.message || fallback;

    // Sanitize error messages for production to prevent user enumeration
    const lowerMessage = message.toLowerCase();
    if (
      lowerMessage.includes('invalid login credentials') ||
      lowerMessage.includes('email not confirmed') ||
      lowerMessage.includes('user not found') ||
      lowerMessage.includes('registration number not found')
    ) {
      return {
        title: 'Authentication failed',
        message: 'Unable to sign in. Please check your credentials and try again.',
      };
    }

    if (lowerMessage.includes('network') || lowerMessage.includes('fetch')) {
      return {
        title: 'Network error',
        message: 'Please check your internet connection and try again.',
      };
    }

    return {
      title: 'Authentication failed',
      message: 'An unexpected error occurred. Please try again.',
    };
  };

  // One format check for both sign-in and forgot-password: anything
  // with '@' must be a real email, anything else must be this app's
  // numeric registration number. Malformed input (inner spaces,
  // symbols, an over-long number) is rejected here with a plain
  // message instead of reaching the lookup/auth calls and coming
  // back as a misleading "check your credentials".
  const parseLoginInput = ():
    | { kind: 'email'; value: string }
    | { kind: 'registration'; value: string }
    | null => {
    const trimmed = loginInput.trim();
    if (trimmed.includes('@')) {
      const checked = validateEmail(trimmed);
      return checked.ok ? { kind: 'email', value: checked.value } : null;
    }
    const checked = validateRegistrationNumber(trimmed);
    return checked.ok && /^\d+$/.test(checked.value)
      ? { kind: 'registration', value: checked.value }
      : null;
  };

  const handleForgotPassword = async () => {
  if (passwordResetInFlight.current || loginRequestInFlight.current) return;
  if (!loginInput.trim()) {
    Toast.show({ type: 'error', text1: 'Enter your email or registration number first' });
    return;
  }
  const parsedInput = parseLoginInput();
  if (!parsedInput) {
    Toast.show({ type: 'error', text1: 'Enter a valid email or registration number' });
    return;
  }

  passwordResetInFlight.current = true;
  setIsForgotPasswordLoading(true);
  // Neutral response either way: never reveal whether an account exists
  // for the typed email/registration number (enumeration).
  const showNeutralMessage = () => {
    Toast.show({
      type: 'success',
      text1: 'Check your email',
      text2: 'If an account exists for those details, a password reset link has been sent.',
    });
  };
  try {
    let emailToUse = parsedInput.value;
    if (parsedInput.kind === 'registration') {
      const { email: resolvedEmail } = await resolveLoginEmail(parsedInput.value);
      if (!resolvedEmail) {
        showNeutralMessage();
        return;
      }
      emailToUse = resolvedEmail.trim().toLowerCase();
    }

    const { error } = await withNetworkTimeout(
      supabase.auth.resetPasswordForEmail(emailToUse, {
        redirectTo: 'calmspace://reset-password',
      }),
      AUTH_TIMEOUTS.authMs,
      'Password reset email',
    );

    if (error) {
      // Rate-limit/captcha errors are safe to surface; anything that could
      // distinguish "no such account" stays behind the neutral message.
      const lowerMessage = (error.message || '').toLowerCase();
      if (isCaptchaAuthError(error) || lowerMessage.includes('rate limit') || error.status === 429) {
        const authError = getAuthErrorDetails(error, 'Failed to send reset email');
        Toast.show({ type: 'error', text1: authError.title, text2: authError.message });
      } else {
        showNeutralMessage();
      }
    } else {
      showNeutralMessage();
    }
  } catch {
    Toast.show({
      type: 'error',
      text1: 'Network error',
      text2: 'Please check your internet connection'
    });
  } finally {
    passwordResetInFlight.current = false;
    setIsForgotPasswordLoading(false);
  }
};

useEffect(() => {
  const redirectUser = async () => {
    if (loading) return;

    if (!session?.user?.id) {
      redirectedForUserRef.current = null;
      setIsRedirecting(false);
      setProfileFetchFailed(false);
      return;
    }

    // One redirect attempt per signed-in user (Retry bumps the nonce).
    // Re-running on every session refresh bounced login <-> home and
    // made the login page blink.
    if (redirectedForUserRef.current === session.user.id && profileRetryNonce === 0) return;
    redirectedForUserRef.current = session.user.id;

    if (isRedirecting || isProfileLoading) return;

    setIsRedirecting(true);
    setIsProfileLoading(true);
    setProfileFetchFailed(false);

    try {
      // Admin-blocked account andar nahi jayega, chahe login kisi
      // bhi raaste se hua ho (password/passkey/purana session).
      if (await fetchAdminBlockedStatus(session.user.id)) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        Alert.alert('Account blocked', ADMIN_BLOCKED_MESSAGE);
        setIsRedirecting(false);
        return;
      }
      // Self-heal a missing profile row from signup metadata and
      // normalize the role case (legacy/web rows may be lowercase):
      // both used to leave a correct login stuck on this screen.
      const profileType = await ensureOwnProfile(session.user);

      if (profileType === 'ACCOUNT_NOT_FOUND') {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        Alert.alert(ACCOUNT_NOT_FOUND_MESSAGE);
        setIsRedirecting(false);
        return;
      }

      // Never guess a destination: only a verified type routes home.
      if (!profileType) {
        logger.error('Profile fetch error during redirect');
        setProfileFetchFailed(true);
        setIsRedirecting(false);
        return;
      }

      switch (profileType) {
        case 'STUDENT':
        case 'PEER':
          router.replace('/student/student-home');
          break;
        case 'EXPERT':
          router.replace('/expert/expert-home');
          break;
        case 'ADMIN':
          router.replace('/admin/admin-home');
          break;
        default:
          logger.error('Unknown profile type during redirect');
          setProfileFetchFailed(true);
          setIsRedirecting(false);
      }
    } catch (err) {
      logger.error('Redirect exception', err);
      setProfileFetchFailed(true);
      setIsRedirecting(false);
    } finally {
      setIsProfileLoading(false);
    }
  };

  redirectUser();
  // isRedirecting/isProfileLoading are guards, not triggers.
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [session?.user?.id, loading, profileRetryNonce]);

  async function signInWithEmail() {
    if (loginRequestInFlight.current || passwordResetInFlight.current) return;
    if (!loginInput.trim() || !password) {
      Toast.show({ type: 'error', text1: 'Enter your email or registration number and password' });
      return;
    }
    const parsedInput = parseLoginInput();
    if (!parsedInput) {
      Toast.show({ type: 'error', text1: 'Enter a valid email or registration number' });
      return;
    }
    loginRequestInFlight.current = true;
    setIsLoading(true);
    // Let the loading state paint before network/key work starts.
    await yieldToUi();

    try {
      // Validated above: emails arrive trimmed/lowercased, registration
      // numbers are digits only.
      let email = parsedInput.value;

      if (parsedInput.kind === 'registration') {
        // Find user by registration number
        const { email: resolvedEmail, lookupFailed } =
          await resolveLoginEmail(parsedInput.value);
        const profileData = resolvedEmail ? { email: resolvedEmail } : null;
        const profileError = lookupFailed ? new Error('lookup failed') : null;
        
        if (profileError) {
          logger.error('Profile lookup error during login', profileError);
          Toast.show({
            type: 'error',
            text1: 'Registration-number login unavailable',
            text2: 'Please sign in with your email address instead.',
            position: 'top',
            visibilityTime: 3000
          });
          setIsLoading(false);
          return;
        }
        
        if (!profileData) {
          logger.info('Login attempt with non-existent registration number');
          Toast.show({
            type: 'error',
            text1: ACCOUNT_NOT_FOUND_MESSAGE,
            position: 'top',
            visibilityTime: 2000
          });
          setIsLoading(false);
          return;
        }
        
        email = profileData.email.trim().toLowerCase();
      }
      
      // 1-minute pause after repeated wrong attempts (account + IP,
      // counted server-side). Fail-open if the guard is not live yet.
      const block = await checkLoginBlock(email);
      if (block.blocked) {
        Toast.show({
          type: 'error',
          text1: 'Please wait a minute',
          text2: loginBlockMessage(block.secondsLeft),
          position: 'top',
          visibilityTime: 3000,
        });
        setIsLoading(false);
        return;
      }

      // Login with email and password
      const { data: signInData, error } = await withNetworkTimeout(
        supabase.auth.signInWithPassword({ email, password }),
        AUTH_TIMEOUTS.authMs,
        'Sign in',
      );
      if (error) {
        const after = await recordLoginAttempt(email, false);
        if (after.blocked) {
          Toast.show({
            type: 'error',
            text1: 'Please wait a minute',
            text2: loginBlockMessage(after.secondsLeft),
            position: 'top',
            visibilityTime: 3000,
          });
          setIsLoading(false);
          return;
        }
        const authError = getAuthErrorDetails(error, 'Login failed');
        Toast.show({
          type: 'error',
          text1: authError.title,
          text2: authError.message,
          position: 'top',
          visibilityTime: 2000,
        });
        setIsLoading(false);
        return;
      }
      
      // Admin-blocked hai to success dikhaye bina hi bahar rakho.
      if (signInData.user?.id &&
          await fetchAdminBlockedStatus(signInData.user.id)) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        setPassword('');
        setIsLoading(false);
        Alert.alert('Account blocked', ADMIN_BLOCKED_MESSAGE);
        return;
      }
      Toast.show({ type: 'success', text1: 'Login successful', position: 'top', visibilityTime: 2000 });
      // Password se private key banti hai: dusre phone par wahi login
      // se messages/journal khul jate hain. Purane booking reason
      // plain hain to encrypt migration bhi yahin se chalta hai.
      if (signInData.user?.id) {
        // Chunked derivation keeps the UI alive on old phones; the
        // step is time-bounded and non-blocking because the user is
        // already signed in — a slow key publish retries next login
        // and must not turn a good login into a network error.
        try {
          await yieldToUi();
          await withNetworkTimeout(
            unlockPrivateData(signInData.user.id, email, password),
            AUTH_TIMEOUTS.unlockMs,
            'Private key setup',
          );
        } catch {
          logger.warn('Private key setup deferred to next login');
        }
        void migratePlainBookingReasons(signInData.user.id);
      }
      void recordLoginAttempt(email, true);
      void recordAudit('auth.login', 'auth', signInData.user?.id ?? null);
      setLoginInput('');
      setPassword('');
      setIsLoading(false);
      // useEffect will automatically redirect when session updates
    } catch (err) {
      Toast.show({
        type: 'error',
        text1: isNetworkTimeoutError(err) ? 'This is taking too long' : 'Network error',
        text2: isNetworkTimeoutError(err)
          ? 'Sign-in did not finish in time. Please check your connection and try again.'
          : 'Please check your internet connection',
        position: 'top',
        visibilityTime: 3000
      });
      setIsLoading(false);
    } finally {
      loginRequestInFlight.current = false;
      setIsLoading(false);
    }
  }

  // Half-deleted account (profile gone, login bacha): let the user
  // finish deleting from here instead of being stuck at login.
  const finishDeletingAccount = () => {
    Alert.alert(
      'Delete this account?',
      'Your profile could not be found. If you had asked to delete your account, this finishes deleting it permanently.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const { data, error } = await withNetworkTimeout(
                supabase.rpc('delete_my_account'),
                AUTH_TIMEOUTS.authMs,
                'Account deletion',
              ).catch(() => ({ data: null, error: new Error('timeout') }));
              if (error || data !== true) {
                Alert.alert('Deletion failed', 'Your account could not be deleted. Please try again or contact the university help desk.');
                return;
              }
              await supabase.auth.signOut({ scope: 'local' });
              setProfileFetchFailed(false);
              Alert.alert('Account deleted', 'Your account and associated data have been deleted.');
            })();
          },
        },
      ],
    );
  };

  if (profileFetchFailed && session?.user?.id) {
    return (
      <View style={[styles.loaderContainer, { padding: 24 }]}>
        <Text style={{ color: '#5B4BC4', fontSize: 16, textAlign: 'center', marginBottom: 16, fontFamily: 'Tinos' }}>
          We could not load your profile. Please check your connection and try again.
        </Text>
        <TouchableOpacity
          style={[styles.loginButton, { width: 'auto', paddingHorizontal: 40 }]}
          onPress={() => setProfileRetryNonce((nonce) => nonce + 1)}
          accessibilityRole="button"
          accessibilityLabel="Retry loading profile"
        >
          <Text style={styles.loginButtonText}>Retry</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={{ paddingVertical: 12, paddingHorizontal: 28, minHeight: 44, justifyContent: 'center', marginTop: 8 }}
          onPress={() => { void supabase.auth.signOut({ scope: 'local' }); }}
          accessibilityRole="button"
          accessibilityLabel="Back to login"
        >
          <Text style={{ color: '#5B4BC4', fontSize: 16, fontWeight: 'bold', fontFamily: 'Tinos' }}>Back to login</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={{ paddingVertical: 12, paddingHorizontal: 28, minHeight: 44, justifyContent: 'center' }}
          onPress={finishDeletingAccount}
          accessibilityRole="button"
          accessibilityLabel="Delete this account"
        >
          <Text style={{ color: '#B3261E', fontSize: 16, fontWeight: 'bold', fontFamily: 'Tinos' }}>Delete This Account</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // App khulte hi sirf ek loading screen (AppLoadingScreen):
  // guard/MFA/PIN check par bhi wahi dikhti hai, koi text nahi.
  if (loading || isRedirecting || isProfileLoading) {
    return <AppLoadingScreen />;
  }

  return (
    <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.container}>
      <TouchableOpacity onPress={() => router.push('/help')} style={styles.helpButton} accessibilityRole="button" accessibilityLabel="Help">
        <Text style={styles.helpButtonText}>Help</Text>
      </TouchableOpacity>
      <KeyboardAvoidingView style={[styles.keyboard, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false} overScrollMode="never">
          <View style={styles.logoWrap}><SplashLogo size={190} /></View>
          <Text style={styles.welcomeTitle}>Welcome Back</Text>

          <Text style={styles.inputLabel}>Email-Id / Registration No.</Text>
          <TextInput onFocus={scrollFocusedIntoView} style={styles.input} placeholder="Email or registration number" placeholderTextColor="#6E6A85" value={loginInput} onChangeText={setLoginInput} autoCapitalize="none" autoCorrect={false} keyboardType="default" maxLength={INPUT_LIMITS.loginId} accessibilityLabel="Email-Id or Registration Number" />

          <Text style={styles.inputLabel}>Password</Text>
          <View style={styles.passwordContainer}>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.passwordInput} placeholder="••••••••" placeholderTextColor="#6E6A85" value={password} onChangeText={setPassword} secureTextEntry={!passwordVisible} maxLength={INPUT_LIMITS.newPassword} accessibilityLabel="Password" />
            <TouchableOpacity onPress={() => setPasswordVisible(!passwordVisible)} style={styles.eyeIcon} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}>
              <Ionicons name={passwordVisible ? 'eye' : 'eye-off'} size={22} color="#6E6A85" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.forgotWrap} onPress={() => router.push('/forgot-password')} accessibilityRole="button" accessibilityLabel="Forgot Password">
            <Text style={styles.forgotText}>Forgot Password?</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.loginButton, (isLoading || isForgotPasswordLoading) && { opacity: 0.6 }]} onPress={signInWithEmail} disabled={isLoading || isForgotPasswordLoading} accessibilityRole="button" accessibilityLabel="Log-In" accessibilityState={{ disabled: isLoading || isForgotPasswordLoading, busy: isLoading }}>
            {isLoading && <ActivityIndicator size="small" color="#FFFFFF" />}
            <Text style={styles.loginButtonText}>{isLoading ? 'Logging in...' : 'Log-In'}</Text>
          </TouchableOpacity>

          {isPasskeyAvailable() ? (
            <TouchableOpacity style={styles.passkeyWrap} disabled={isLoading} onPress={() => { void (async () => { try { const r = await withNetworkTimeout(signInWithPasskey(), AUTH_TIMEOUTS.authMs, 'Passkey sign in'); if (!r.ok) Toast.show({ type: 'error', text1: r.error }); } catch { Toast.show({ type: 'error', text1: 'This is taking too long', text2: 'Please sign in with your password instead.' }); } })(); }} accessibilityRole="button" accessibilityLabel="Sign in with passkey">
              <Text style={styles.passkeyText}>Sign in with passkey</Text>
            </TouchableOpacity>
          ) : null}

          <View style={styles.signupRow}>
            <Text style={styles.signupText}>Create an account? </Text>
            <TouchableOpacity onPress={() => router.push('/student-register')} accessibilityRole="button" accessibilityLabel="Sign-Up">
              <Text style={styles.signupLink}>Sign-Up</Text>
            </TouchableOpacity>
          </View>
          <MedicalDisclaimer />
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  loaderContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F6EEFC' },
  container: { flex: 1 },
  keyboard: { flex: 1 },
  scrollContent: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 34, paddingTop: HEADER_TOP_PADDING, paddingBottom: 28, maxWidth: 520, width: '100%', alignSelf: 'center' },
  logoWrap: { alignItems: 'center', marginBottom: 28 },
  welcomeTitle: { textAlign: 'center', fontSize: 32, fontWeight: '800', color: '#171233', marginBottom: 52, letterSpacing: 0.2 },
  inputLabel: { fontSize: 15, color: '#171233', marginBottom: 8, fontWeight: '500' },
  input: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 22, paddingVertical: 17, fontSize: 16, marginBottom: 22, color: '#171233', borderWidth: 1, borderColor: '#E7E0F5' },
  passwordContainer: { position: 'relative', marginBottom: 6 },
  passwordInput: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 22, paddingVertical: 17, paddingRight: 52, fontSize: 16, color: '#171233', borderWidth: 1, borderColor: '#E7E0F5' },
  eyeIcon: { position: 'absolute', right: 18, top: 15, padding: 4 },
  forgotWrap: { alignSelf: 'flex-end', minHeight: 36, justifyContent: 'center', paddingHorizontal: 6 },
  forgotText: { color: '#4B4560', fontSize: 13, fontWeight: '600' },
  loginButton: { backgroundColor: '#5B4BC4', paddingVertical: 18, borderRadius: 32, width: '100%', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 14, minHeight: 58 },
  loginButtonText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  passkeyWrap: { alignSelf: 'center', minHeight: 40, justifyContent: 'center', marginTop: 8 },
  passkeyText: { color: '#4B4560', fontSize: 14, fontWeight: '600' },
  signupRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 30 },
  signupText: { color: '#171233', fontSize: 15 },
  signupLink: { color: '#2E6BD8', fontSize: 15, fontWeight: '500' },
  helpButton: { position: 'absolute', top: HEADER_TOP_PADDING, right: 20, zIndex: 100, backgroundColor: '#5B4BC4', paddingVertical: 10, paddingHorizontal: 20, borderRadius: 25, minHeight: 44, justifyContent: 'center' },
  helpButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
