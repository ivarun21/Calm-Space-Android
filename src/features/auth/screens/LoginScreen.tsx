import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import SplashLogo from '@/components/SplashLogo';
import { useRouter } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View, StyleSheet } from 'react-native';
import { supabase } from '@/lib/supabase';
import { beginIntentionalSignOut } from '@/lib/sessionBackup';
import Toast from 'react-native-toast-message';
import { useAuth } from '@/providers/AuthProvider';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { validateEmail, validateRegistrationNumber } from '@/lib/validation';
import { resolveLoginEmail } from '@/lib/loginEmail';
import { AUTH_TIMEOUTS, isNetworkTimeoutError, withNetworkTimeout, yieldToUi } from '@/lib/networkTimeout';
import { ensureOwnProfile } from '@/lib/ensureProfile';
import { readCachedRole, saveCachedRole } from '@/lib/roleCache';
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
import { clearSavedLoginIdentifier, readSavedLoginIdentifier, saveLoginIdentifier } from '@/lib/loginAutofill';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(60, 20);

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
  const [isRedirecting, setIsRedirecting] = useState(false);
  // Synchronous guards prevent duplicate auth requests before React rerenders.
  const loginRequestInFlight = useRef(false);
  // Login slow lagne ki badi wajah: registration lookup aur
  // login-block check button dabane ke baad ek ke baad ek network
  // par jate the, phir sign-in, phir blocked check, tab toast.
  // Ab identifier sahi likhte hi pehle do check peeche taiyaar ho
  // jate hain; button par sirf asal sign-in ka wait rehta hai.
  const loginPrepareRef = useRef<{
    key: string;
    startedAt: number;
    work: Promise<{
      email: string | null;
      lookupFailed: boolean;
      block: Awaited<ReturnType<typeof checkLoginBlock>>;
    }>;
  } | null>(null);
  // User ne box mein khud likha ho to saved identifier us par
  // nahi chadhna chahiye (autofill sirf khaali box bharta hai).
  const loginEditedRef = useRef(false);
  const redirectedForUserRef = useRef<string | null>(null);
  const { session, loading } = useAuth();
  // Redirect effect ke guard refs se padhe jate hain: state deps me
  // daalne se effect dobara chalta aur chalta hua redirect cancel ho jata.
  const isRedirectingRef = useRef(isRedirecting);
  const isProfileLoadingRef = useRef(isProfileLoading);
  useLayoutEffect(() => {
    isRedirectingRef.current = isRedirecting;
    isProfileLoadingRef.current = isProfileLoading;
  }, [isRedirecting, isProfileLoading]);
  // Session user object bhi ref se: token refresh par naya object
  // aane se redirect effect dobara nahi chalna chahiye, sirf user
  // id badalne par chale.
  const sessionUserId = session?.user?.id;
  const sessionUserRef = useRef(session?.user);
  useLayoutEffect(() => {
    sessionUserRef.current = session?.user;
  }, [session?.user]);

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

  // Autofill: aakhri safal login ka email/registration number
  // pehle se bhara mile. User badalna chahe to box mein likh
  // de, wahi chalega; password phone ka apna autofill bharega.
  useEffect(() => {
    let active = true;
    void readSavedLoginIdentifier().then((saved) => {
      if (active && saved && !loginEditedRef.current) {
        setLoginInput((current) => (current ? current : saved));
      }
    });
    return () => { active = false; };
  }, []);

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
    // Server session-guard blocked account ka login yahin rok de to
    // generic galti ki jagah saaf blocked message dikhao.
    if (lowerMessage.includes('account blocked')) {
      return {
        title: 'Account blocked',
        message: ADMIN_BLOCKED_MESSAGE,
      };
    }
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

  // Sign-in format check: anything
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

  const prepareLogin = (parsedInput: NonNullable<ReturnType<typeof parseLoginInput>>) => {
    const key = `${parsedInput.kind}:${parsedInput.value}`;
    const cached = loginPrepareRef.current;
    if (cached?.key === key && Date.now() - cached.startedAt < 30_000) {
      return cached.work;
    }
    const work = (async () => {
      let email: string | null = parsedInput.value;
      let lookupFailed = false;
      if (parsedInput.kind === 'registration') {
        const resolved = await resolveLoginEmail(parsedInput.value);
        email = resolved.email?.trim().toLowerCase() ?? null;
        lookupFailed = resolved.lookupFailed;
      }
      const block = email && !lookupFailed
        ? await checkLoginBlock(email)
        : { blocked: false } as Awaited<ReturnType<typeof checkLoginBlock>>;
      return { email, lookupFailed, block };
    })();
    loginPrepareRef.current = { key, startedAt: Date.now(), work };
    return work;
  };

  // Password likhne ke time mein lookup/block check peeche ho
  // jaye. Sirf sahi identifier par, thoda ruk kar, taaki har
  // akshar par network call na jaye.
  useEffect(() => {
    const parsedInput = parseLoginInput();
    if (!parsedInput) return;
    const timer = setTimeout(() => { void prepareLogin(parsedInput); }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loginInput]);

useEffect(() => {
  let cancelled = false;
  const redirectUser = async () => {
    if (loading) return;

    const sessionUser = sessionUserRef.current;
    if (!sessionUserId || !sessionUser) {
      redirectedForUserRef.current = null;
      setIsRedirecting(false);
      return;
    }

    // One redirect loop per signed-in user. Re-running on every
    // session refresh bounced login <-> home and made the login
    // page blink.
    if (redirectedForUserRef.current === sessionUserId) return;
    redirectedForUserRef.current = sessionUserId;

    if (isRedirectingRef.current || isProfileLoadingRef.current) return;

    setIsRedirecting(true);
    setIsProfileLoading(true);

    const routeHome = (profileType: string) => {
      switch (profileType) {
        case 'STUDENT':
        case 'PEER':
          router.replace('/student/student-home');
          return true;
        case 'EXPERT':
          router.replace('/expert/expert-home');
          return true;
        case 'ADMIN':
          router.replace('/admin/admin-home');
          return true;
        default:
          return false;
      }
    };

    try {
      // Purana sahi role cache me ho to home turant kholo: slow
      // network par profile check ka wait hi woh error lata tha
      // jisme app atak jata tha. Guard peeche fresh check karke
      // role badla ho to sahi panel par le jata hai, account
      // delete/block ho gaya ho to AuthProvider bahar nikal kar
      // saaf message dikhata hai.
      const cachedRole = await readCachedRole(sessionUserId);
      if (cancelled) return;
      if (cachedRole && routeHome(cachedRole)) return;

      // Cache nahi hai: check apne aap dobara try karta rahega,
      // tab tak sirf loading circle dikhega. Error screen kabhi
      // nahi aati, user ko Retry dabana nahi padta.
      for (let attempt = 0; !cancelled; attempt++) {
        // Blocked check aur profile check saath-saath chalao:
        // pehle dono ek ke baad ek network par jate the aur Home
        // dono ka time jod kar rukta tha. Blocked account phir
        // bhi andar nahi jayega, chahe login kisi bhi raaste se
        // hua ho (password/passkey/purana session).
        const [blocked, profileType] = await Promise.all([
          fetchAdminBlockedStatus(sessionUserId),
          // Self-heal a missing profile row from signup metadata
          // and normalize the role case (legacy/web rows may be
          // lowercase): both used to leave a correct login stuck
          // on this screen.
          ensureOwnProfile(sessionUser),
        ]);
        if (blocked) {
          beginIntentionalSignOut(); await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
          Alert.alert('Account blocked', ADMIN_BLOCKED_MESSAGE);
          setIsRedirecting(false);
          return;
        }
        if (cancelled) return;

        if (profileType === 'ACCOUNT_NOT_FOUND') {
          beginIntentionalSignOut(); await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
          Alert.alert(ACCOUNT_NOT_FOUND_MESSAGE);
          setIsRedirecting(false);
          return;
        }

        // Never guess a destination: only a verified type routes home.
        if (profileType && routeHome(profileType)) {
          void saveCachedRole(sessionUserId, profileType);
          return;
        }

        logger.warn('Profile check did not finish, retrying');
        await new Promise((resolve) => setTimeout(resolve, Math.min(2000 * 2 ** attempt, 15000)));
      }
    } catch (err) {
      logger.error('Redirect exception', err);
      setIsRedirecting(false);
    } finally {
      if (!cancelled) setIsProfileLoading(false);
    }
  };

  void redirectUser();
  return () => { cancelled = true; };
}, [sessionUserId, loading, router]);

  async function signInWithEmail() {
    if (loginRequestInFlight.current) return;
    if (!loginInput.trim() || !password) {
      Toast.show({ type: 'error', text1: 'Enter your email or registration number and password' });
      return;
    }
    const parsedInput = parseLoginInput();
    if (!parsedInput) {
      const trimmedLogin = loginInput.trim();
      Toast.show({
        type: 'error',
        text1: /^\d+$/.test(trimmedLogin) && !trimmedLogin.startsWith('2')
          ? 'Wrong registration_number'
          : 'Enter a valid email or registration number',
      });
      return;
    }
    loginRequestInFlight.current = true;
    setIsLoading(true);
    // Let the loading state paint before network/key work starts.
    await yieldToUi();

    try {
      // Validated above: emails arrive trimmed/lowercased, registration
      // numbers are digits only.
      const prepared = await prepareLogin(parsedInput);
      if (parsedInput.kind === 'registration' && prepared.lookupFailed) {
        Toast.show({
          type: 'error',
          text1: 'Registration-number login unavailable',
          text2: 'Please sign in with your email address instead.',
          position: 'top',
          visibilityTime: 3000
        });
        return;
      }
      if (!prepared.email) {
        logger.info('Login attempt with non-existent registration number');
        Toast.show({
          type: 'error',
          text1: ACCOUNT_NOT_FOUND_MESSAGE,
          position: 'top',
          visibilityTime: 2000
        });
        return;
      }
      const email = prepared.email;
      if (prepared.block.blocked) {
        Toast.show({
          type: 'error',
          text1: 'Please wait a minute',
          text2: loginBlockMessage(prepared.block.secondsLeft),
          position: 'top',
          visibilityTime: 3000,
        });
        return;
      }

      // Login with email and password
      const { data: signInData, error } = await withNetworkTimeout(
        supabase.auth.signInWithPassword({ email, password }),
        AUTH_TIMEOUTS.authMs,
        'Sign in',
      );
      if (error) {
        loginPrepareRef.current = null;
        // Galti ka toast turant; attempt record peeche. Record se
        // 1-minute pause lage to woh sandesh uske baad aayega.
        void recordLoginAttempt(email, false).then((after) => {
          if (after.blocked) {
            Toast.show({
              type: 'error',
              text1: 'Please wait a minute',
              text2: loginBlockMessage(after.secondsLeft),
              position: 'top',
              visibilityTime: 3000,
            });
          }
        });
        const authError = getAuthErrorDetails(error, 'Login failed');
        Toast.show({
          type: 'error',
          text1: authError.title,
          text2: authError.message,
          position: 'top',
          visibilityTime: authError.title === 'Account blocked' ? 4000 : 2000,
        });
        return;
      }

      loginPrepareRef.current = null;
      // Agli baar ke liye ye email/registration number yaad
      // rakho (password kabhi nahi).
      void saveLoginIdentifier(parsedInput.value);
      // Success toast sign-in pakka hote hi turant. Blocked
      // check peeche chalta hai (AuthProvider bhi wahi jaanch
      // karta hai); blocked nikle to turant bahar + saaf sandesh.
      // Pehle toast is network check ke baad aata tha, isliye
      // login ho jaane par bhi der se dikhta tha.
      Toast.hide();
      Toast.show({ type: 'success', text1: 'Login successful', position: 'top', visibilityTime: 2000 });
      if (signInData.user?.id) {
        const signedInUserId = signInData.user.id;
        void fetchAdminBlockedStatus(signedInUserId).then(async (blocked) => {
          if (!blocked) return;
          beginIntentionalSignOut();
          await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
          Alert.alert('Account blocked', ADMIN_BLOCKED_MESSAGE);
        }).catch(() => undefined);
      }
      // Password se private key banti hai: dusre phone par wahi login
      // se messages/journal khul jate hain. Purane booking reason
      // plain hain to encrypt migration bhi yahin se chalta hai.
      if (signInData.user?.id) {
        // Private key banana bhaari kaam hai. Pehle ye Home khulne
        // se pehle await hota tha, isliye login ke baad app atka
        // aur slow lagta tha. Ab ye peeche chalta hai: Home turant
        // khulta hai, key bante hi messages/journal khul jate
        // hain, aur slow/failed publish agle login par retry hota
        // hai. User pehle se signed in hai, isliye isse login
        // fail nahi hona chahiye.
        const userId = signInData.user.id;
        // Unlock ka promise yahin turant register ho jata hai taaki
        // chat/inbox ko pata rahe key ban rahi hai aur woh "Private"
        // cache na karein. Sirf bhaari derive 100ms rukta hai:
        // toast aur Home ka pehla frame pehle saaf chal jaye, warna
        // wohi kaam toast ko atak-atak ke lata tha (Varun, 23 Dec).
        void (async () => {
          try {
            await withNetworkTimeout(
              unlockPrivateData(userId, email, password, {
                beforeDerive: () => new Promise<void>((resolve) => {
                  setTimeout(resolve, 100);
                }),
              }),
              AUTH_TIMEOUTS.unlockMs,
              'Private key setup',
            );
          } catch {
            logger.warn('Private key setup deferred to next login');
          }
          void migratePlainBookingReasons(userId);
        })();
      }
      void recordLoginAttempt(email, true);
      void recordAudit('auth.login', 'auth', signInData.user?.id ?? null);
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


  return (
    <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.container}>
      <TouchableOpacity onPress={() => router.push('/help')} style={styles.helpButton} accessibilityRole="button" accessibilityLabel="Help">
        <Text style={[styles.helpButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Help</Text>
      </TouchableOpacity>
      <KeyboardAvoidingView style={[styles.keyboard, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false} overScrollMode="never">
          <View style={styles.logoWrap}><SplashLogo size={190} /></View>
          <Text style={[styles.welcomeTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Welcome Back</Text>

          <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Email-Id / Registration No.</Text>
          <View style={styles.loginInputContainer}>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.input} placeholder="Email or registration number" placeholderTextColor="#6E6A85" value={loginInput} onChangeText={(text) => { loginEditedRef.current = true; setLoginInput(text); }} autoCapitalize="none" autoCorrect={false} keyboardType="default" autoComplete="username" textContentType="username" importantForAutofill="yes" returnKeyType="next" maxLength={INPUT_LIMITS.loginId} accessibilityLabel="Email-Id or Registration Number" />
            {loginInput ? (
              <TouchableOpacity onPress={() => { loginEditedRef.current = true; setLoginInput(''); void clearSavedLoginIdentifier(); }} style={styles.clearIcon} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Clear email or registration number">
                <Ionicons name="close-circle" size={22} color="#6E6A85" />
              </TouchableOpacity>
            ) : null}
          </View>

          <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Password</Text>
          <View style={styles.passwordContainer}>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.passwordInput} placeholder="••••••••" placeholderTextColor="#6E6A85" value={password} onChangeText={setPassword} secureTextEntry={!passwordVisible} autoCapitalize="none" autoCorrect={false} autoComplete="current-password" textContentType="password" importantForAutofill="yes" returnKeyType="done" onSubmitEditing={() => { void signInWithEmail(); }} maxLength={INPUT_LIMITS.newPassword} accessibilityLabel="Password" />
            <TouchableOpacity onPress={() => setPasswordVisible(!passwordVisible)} style={styles.eyeIcon} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}>
              <Ionicons name={passwordVisible ? 'eye' : 'eye-off'} size={22} color="#6E6A85" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.forgotWrap} onPress={() => router.push('/forgot-password')} accessibilityRole="button" accessibilityLabel="Forgot Password">
            <Text style={[styles.forgotText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Forgot Password?</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.loginButton, isLoading && { opacity: 0.6 }]} onPress={signInWithEmail} disabled={isLoading} accessibilityRole="button" accessibilityLabel="Log-In" accessibilityState={{ disabled: isLoading, busy: isLoading }}>
            
            <Text style={[styles.loginButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{isLoading ? 'Logging in...' : 'Log-In'}</Text>
          </TouchableOpacity>

          {isPasskeyAvailable() ? (
            <TouchableOpacity style={styles.passkeyWrap} disabled={isLoading} onPress={() => { void (async () => { try { const r = await withNetworkTimeout(signInWithPasskey(), AUTH_TIMEOUTS.authMs, 'Passkey sign in'); if (!r.ok) Toast.show({ type: 'error', text1: r.error }); } catch { Toast.show({ type: 'error', text1: 'This is taking too long', text2: 'Please sign in with your password instead.' }); } })(); }} accessibilityRole="button" accessibilityLabel="Sign in with passkey">
              <Text style={[styles.passkeyText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Sign in with passkey</Text>
            </TouchableOpacity>
          ) : null}

          <View style={styles.signupRow}>
            <Text style={[styles.signupText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Create an account? </Text>
            <TouchableOpacity onPress={() => router.push('/student-register')} accessibilityRole="button" accessibilityLabel="Sign-Up">
              <Text style={[styles.signupLink, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Sign-Up</Text>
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
  loginInputContainer: { position: 'relative', marginBottom: 22 },
  input: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 22, paddingRight: 52, paddingVertical: 17, fontSize: 16, color: '#171233', borderWidth: 1, borderColor: '#E7E0F5' },
  passwordContainer: { position: 'relative', marginBottom: 6 },
  passwordInput: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 22, paddingVertical: 17, paddingRight: 52, fontSize: 16, color: '#171233', borderWidth: 1, borderColor: '#E7E0F5' },
  clearIcon: { position: 'absolute', right: 18, top: 15, padding: 4 },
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
