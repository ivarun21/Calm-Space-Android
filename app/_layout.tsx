import { logger } from '@/lib/logger';
import { beginIntentionalSignOut } from '@/lib/sessionBackup';
import type * as React from 'react';
import { useFonts } from 'expo-font';
import { router, Stack, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import { View, AppState, BackHandler, Dimensions, PanResponder, Text, TextInput, TouchableOpacity } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import AppBackground from '@/components/AppBackground';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Colors } from '@/constants/Colors';
import '@/constants/GlobalStyles'; // Import global styles to make Tinos font available
import QueryProvider from '@/providers/QueryProvider';
import AuthProvider, { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { decideNavigationGuard, loginRedirectWaitMs } from '@/lib/navigationGuard';
import { subscribeProfileTypeChange } from '@/lib/adminRoleSwitch';
import toastConfig from '@/components/CustomToast';
import AppAlertHost from '@/components/AppAlertHost';
import OfflineBanner from '@/components/OfflineBanner';
import { FixedTabBar } from '@/components/FixedTabBar';
import AppUpdateGate from '@/components/AppUpdateGate';
import AppErrorBoundary from '@/components/AppErrorBoundary';
import Toast from 'react-native-toast-message';
import { useCallback, useEffect, useRef, useState } from 'react';
import { keepNavigationBarHidden } from '@/lib/immersiveNavigation';
import { decideMfaGate, getMfaState, tokenAssuranceLevel, verifyMfaCode } from '@/lib/mfa';
import { Alert } from '@/lib/appAlert';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { useAutoFocusInput } from '@/lib/useAutoFocusInput';
import RecoveryPinGate from '@/components/RecoveryPinGate';
import ProfileDetailsGate from '@/components/ProfileDetailsGate';
import { setEntryGatesClear } from '@/lib/entryGates';
import PinBoxes from '@/components/PinBoxes';
import { withNetworkTimeout } from '@/lib/networkTimeout';
import { verifyPlayIntegrityOnServer } from '@/lib/playIntegrity';
import { readCachedRole, saveCachedRole } from '@/lib/roleCache';
import { useAppUsageTracking } from '@/lib/appUsage';
import { useScreenActivityLogging } from '@/lib/screenActivity';
import { startOtaUpdates } from '@/lib/ota';
import { signOutCurrentSession } from '@/lib/sessionLogout';
import { topSafePadding } from '@/lib/topSafePadding';
import { MOTION } from '@/lib/motion';
import { fireTabSwipe, hasTabSwipe, isTabSwipeMove, tabSwipeDirection } from '@/lib/tabSwipe';

// Bright theme only: the app is designed for light pastel surfaces, so
// text must stay deep plum even when the phone is in dark mode.
// Without this, inputs without an explicit colour render white text on
// white cards (password and date-of-birth fields were invisible).
const TextDefaults = Text as unknown as { defaultProps?: Record<string, unknown> };
TextDefaults.defaultProps = {
  ...(TextDefaults.defaultProps ?? {}),
  style: { color: Colors.text },
};
const TextInputDefaults = TextInput as unknown as { defaultProps?: Record<string, unknown> };
TextInputDefaults.defaultProps = {
  ...(TextInputDefaults.defaultProps ?? {}),
  style: { color: Colors.text },
  placeholderTextColor: Colors.textLight,
  keyboardAppearance: 'light',
  selectionColor: Colors.primary,
};

/**
 * Navigation guard: protected areas (student/expert/admin) render only for
 * a signed-in user whose profile type matches the area. Logged-out or
 * role-mismatched navigation bounces to login; public routes (login,
 * register, reset-password, help, terms, privacy) always render. While
 * the session/role check resolves, a loader replaces the stack so a
 * protected screen never flashes. A failed role fetch shows retry
 * instead of guessing an area.
 */
function GuardedStack({ reducedMotion }: { reducedMotion: boolean }) {
  const { session, loading: sessionLoading, sessionCheckFailed, retrySessionCheck } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const navigationState = useRootNavigationState();
  const userId = session?.user.id ?? null;
  // App kitna use hua, Support Team panel ke liye naapte raho.
  useAppUsageTracking(userId);
  // Har screen khulne ka log Activity Logs ke liye.
  useScreenActivityLogging(userId);
  // A new access token means a new session assurance level may apply
  // (sign-in, token refresh, MFA verify, or the aal2->aal1 downgrade a
  // password re-sign-in causes), so both the MFA gate and the role are
  // re-checked whenever it changes — not once per user forever.
  const accessToken = session?.access_token ?? null;
  // Role hamesha usi account ke saath bandha rehta hai jiske liye
  // aaya tha: account badle ya sign out ho to purana role render
  // me dikh hi nahi sakta. undefined = is user ke liye abhi
  // fetched nahi; null = fetched, unknown type.
  const [role, setRole] = useState<{ userId: string; type: string | null } | null>(null);
  const profileType = userId && role?.userId === userId ? role.type : undefined;
  const roleForUserRef = useRef<string | null>(null);
  const roleFetchSeqRef = useRef(0);
  const roleCacheRef = useRef<{ userId: string; type: string | null } | null>(null);
  const loginRedirectRef = useRef<{ key: string; at: number } | null>(null);
  const [redirectRetryNonce, setRedirectRetryNonce] = useState(0);
  const [roleCheckFailed, setRoleCheckFailed] = useState(false);
  const [roleRetryNonce, setRoleRetryNonce] = useState(0);
  // Bumped when the app returns to the foreground so a role change or
  // a factor enrolled/removed elsewhere is picked up without restart.
  const [foregroundNonce, setForegroundNonce] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setForegroundNonce((nonce) => nonce + 1);
    });
    return () => sub.remove();
  }, []);
  // MFA gate: a verified authenticator factor means password alone is
  // not enough. The overlay below blocks protected screens while the
  // first check runs, on check failure (fail closed, with retry), and
  // until the code verifies (aal2).
  // Check ka result usi session (user + token + foreground) ke
  // saath bandha hai jiske liye aaya tha. Naya session aate hi
  // status render me hi 'checking' ho jata hai, siwaye us user
  // ke jo pehle clear ho chuka ho: uski background re-check par
  // app dikhta rehta hai (token refresh par loader flash nahi).
  const [mfa, setMfa] = useState<{
    checkKey: string | null;
    status: 'checking' | 'clear' | 'challenge' | 'error';
    factorId: string | null;
    clearedUserId: string | null;
  }>({ checkKey: null, status: 'checking', factorId: null, clearedUserId: null });
  const [mfaRetryNonce, setMfaRetryNonce] = useState(0);
  const [gateSignOutBusy, setGateSignOutBusy] = useState(false);
  const mfaCheckKey = userId
    ? `${userId}:${accessToken ?? ''}:${foregroundNonce}:${mfaRetryNonce}` : null;
  const mfaStatus: 'checking' | 'clear' | 'challenge' | 'error' = !userId
    ? 'clear'
    : mfa.checkKey === mfaCheckKey
      ? mfa.status
      : mfa.clearedUserId === userId
        // Token khud aal2 hai (authenticator pehle hi verify ho
        // chuka hai) to loading overlay ka wait hi nahi: gate
        // peeche phir bhi pakka check karta hai.
        || tokenAssuranceLevel(accessToken) === 'aal2' ? 'clear' : 'checking';
  const mfaFactorId = mfa.checkKey === mfaCheckKey ? mfa.factorId : null;
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);
  const mfaInputRef = useRef<React.ElementRef<typeof TextInput> | null>(null);
  const mfaKeyboardInset = useKeyboardComposerInset();

  // Sign-in ke baad challenge khulte hi keyboard apne aap khule aur
  // cursor seedha code box mein blink kare. Galat code par busy band
  // hote hi ye dobara chalega, isliye keyboard khula rahega aur
  // cursor wapas box mein aa jayega. Authenticator app se wapas
  // aane par bhi hook dobara focus karta hai.
  useAutoFocusInput(mfaInputRef, mfaStatus === 'challenge' && !mfaBusy);

  // Sign out par clear hua user bhi bhool jao: wahi account dobara
  // sign in kare to pehli check phir se gate roke gi.
  const [prevUserId, setPrevUserId] = useState(userId);
  if (prevUserId !== userId) {
    setPrevUserId(userId);
    if (!userId) {
      setMfa({ checkKey: null, status: 'checking', factorId: null, clearedUserId: null });
      setRole(null);
      setRoleCheckFailed(false);
    }
  }

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      // Slow network par check apne aap dobara try karta hai, lekin
      // bandhi baar: pehle ye hamesha ke liye ghoomta rehta tha aur
      // user loader par atka rehta tha, bahar nikalne ka rasta hi
      // nahi tha. Ab kuch try ke baad saaf screen aati hai: Try
      // again ya Sign out. Gate fail-closed hi rehta hai: pakka
      // jawab mile bina protected screen kabhi nahi khulti.
      const timeouts = [8000, 12000, 20000];
      for (let attempt = 0; attempt < timeouts.length && !cancelled; attempt++) {
        const state = await withNetworkTimeout(
          getMfaState(),
          timeouts[Math.min(attempt, timeouts.length - 1)],
          'Authenticator check',
        ).catch(() => ({
          factors: [], needsChallenge: false,
          error: 'Authenticator status could not be loaded.',
        }));
        if (cancelled) return;
        const gate = decideMfaGate(state);
        if (gate.status !== 'error') {
          setMfa({
            checkKey: mfaCheckKey,
            status: gate.status,
            factorId: gate.status === 'challenge' ? gate.factorId : null,
            clearedUserId: gate.status === 'clear' ? userId : null,
          });
          return;
        }
        if (attempt === timeouts.length - 1) {
          setMfa({
            checkKey: mfaCheckKey, status: 'error',
            factorId: null, clearedUserId: null,
          });
          return;
        }
        // Thoda ruk kar dobara: network ko saans lene do, server
        // par bheed bhi na lage.
        await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * 2 ** attempt, 15000)));
      }
    })();
    return () => { cancelled = true; };
  }, [userId, accessToken, foregroundNonce, mfaCheckKey]);

  const submitMfaCode = async (enteredCode = mfaCode) => {
    if (!mfaFactorId || mfaBusy) return;
    setMfaBusy(true);
    setMfaError(null);
    try {
      const result = await verifyMfaCode(mfaFactorId, enteredCode);
      if (!result.ok) { setMfaError(result.error); return; }
      setMfaCode('');
      setMfa({
        checkKey: mfaCheckKey, status: 'clear',
        factorId: null, clearedUserId: userId,
      });
    } finally { setMfaBusy(false); }
  };

  // MFA page se bahar nikalne ka rasta hamesha milega (Varun,
  // 26 Dec 2026): code bina andar nahi, lekin sign out kabhi
  // band nahi. Server sign-out atak jaye to phone wala session
  // bhi khatm karke login par bhejo, user atka na rahe.
  const signOutFromGate = async () => {
    if (gateSignOutBusy) return;
    setGateSignOutBusy(true);
    setMfaCode('');
    setMfaError(null);
    try {
      await signOutCurrentSession();
    } catch {
      beginIntentionalSignOut(); await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    } finally {
      setGateSignOutBusy(false);
    }
  };

  const fetchRole = useCallback(async (forUserId: string, background: boolean) => {
    const seq = ++roleFetchSeqRef.current;
    // Slow network par check sahi time leta hai aur apne aap
    // dobara try karta hai, lekin bandhi baar: pehle cache na ho
    // to ye hamesha ghoomta rehta tha aur user loader par atka
    // rehta tha. Cache wala role ho to home turant khula rehta
    // hai (background refresh), cache na ho aur saari try fail
    // ho jayein to Try again / Sign out wali saaf screen aati
    // hai. Role guess karke koi panel kabhi nahi khulta.
    const timeouts = [8000, 12000, 20000, 30000];
    const maxAttempts = background ? 4 : 3;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const { data, error } = await withNetworkTimeout(
        supabase.from('profiles').select('type').eq('id', forUserId).maybeSingle(),
        timeouts[Math.min(attempt, timeouts.length - 1)],
        'Account check',
      ).catch(() => ({ data: null, error: new Error('Account check failed') }));
      // Account changed mid-fetch, or a newer fetch superseded this one.
      if (roleForUserRef.current !== forUserId || roleFetchSeqRef.current !== seq) return;
      if (!error) {
        const type = typeof data?.type === 'string' ? data.type : null;
        roleCacheRef.current = { userId: forUserId, type };
        void saveCachedRole(forUserId, type);
        setRoleCheckFailed(false);
        setRole({ userId: forUserId, type });
        return;
      }
      logger.warn('Navigation guard role fetch failed, retrying');
      if (attempt === maxAttempts - 1) {
        if (!background) setRoleCheckFailed(true);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * 2 ** attempt, 15000)));
      if (roleForUserRef.current !== forUserId || roleFetchSeqRef.current !== seq) return;
    }
  }, []);

  useEffect(() => {
    roleForUserRef.current = userId;
    // Never carry a role across accounts (or across sign-out/sign-in).
    if (roleCacheRef.current && roleCacheRef.current.userId !== userId) {
      roleCacheRef.current = null;
    }
    if (!userId) return;
    if (roleCacheRef.current?.userId === userId) {
      // Known role pehle se render me dikh raha hai (no loader
      // flash); phir bhi har session/foreground change par
      // background refetch, taaki admin role change cache ke
      // peeche atka na rahe.
      void fetchRole(userId, true);
      return;
    }
    let cancelled = false;
    void (async () => {
      // App dobara khulne par phone par save purana sahi role pehle
      // lagao: slow network par bhi home turant khulega, fresh
      // check peeche chalega. Cache sirf isi user ka lagta hai.
      const cached = await readCachedRole(userId);
      if (cancelled || roleForUserRef.current !== userId) return;
      if (cached) {
        roleCacheRef.current = { userId, type: cached };
        setRole({ userId, type: cached });
        void fetchRole(userId, true);
      } else {
        void fetchRole(userId, false);
      }
    })();
    return () => { cancelled = true; };
  }, [userId, accessToken, foregroundNonce, fetchRole, roleRetryNonce]);

  // Admin account apna role switch kare to guard ka cache usi pal
  // naya type le le. Warna purana type naye panel ko galat area
  // samajhta hai aur screen login-panel ke beech bounce hoti hai.
  useEffect(() => subscribeProfileTypeChange((type) => {
    if (!userId) return;
    roleCacheRef.current = { userId, type };
    void saveCachedRole(userId, type);
    loginRedirectRef.current = null;
    setRole({ userId, type });
  }), [userId]);

  // PIN gate clear ho tabhi profile gate mount hoga (order: PIN,
  // phir profile, phir home). Kis user ke liye clear hai woh saath
  // rakha hai: account badalte hi purana clear naye par nahi lagega.
  const [pinClearUserId, setPinClearUserId] = useState<string | null>(null);
  const [profileClearUserId, setProfileClearUserId] = useState<string | null>(null);

  const decision = decideNavigationGuard({
    segments,
    sessionLoading,
    hasSession: !!userId,
    profileType,
  });

  // Mood tabhi auto khulega jab MFA + PIN + details teeno clear
  // hon aur Home panel me ho. Register ke baad order yahi hai:
  // pehle Security PIN, phir details confirm, phir Home, phir mood.
  const entryGatesClear = !!userId
    && mfaStatus === 'clear'
    && decision.action === 'allow'
    && pinClearUserId === userId
    && profileClearUserId === userId
    && ['student', 'expert', 'admin'].includes(segments[0] ?? '');
  useEffect(() => {
    setEntryGatesClear(userId, entryGatesClear);
    return () => setEntryGatesClear(userId, false);
  }, [userId, entryGatesClear]);

  useEffect(() => {
    if (decision.action !== 'redirect-login' || !navigationState?.key) return;
    // Dedupe only briefly per route+user: repeating replace('/') while
    // the login screen auto-redirects back is what made the login page
    // blink, but the old never-expiring block left the loader stuck
    // when the same route was visited again. The record therefore
    // expires by time (loginRedirectWaitMs), and the timer below
    // re-runs this effect once it has, so a still-blocked route
    // redirects instead of waiting forever. It is deliberately not
    // cleared on leaving the redirect state: the login bounce passes
    // through 'allow', and clearing there would restart the blink loop.
    const redirectKey = `${segments.join('/')}:${userId ?? 'signed-out'}`;
    const waitMs = loginRedirectWaitMs(loginRedirectRef.current, redirectKey, Date.now());
    if (waitMs > 0) {
      const timer = setTimeout(() => setRedirectRetryNonce((nonce) => nonce + 1), waitMs);
      return () => clearTimeout(timer);
    }
    loginRedirectRef.current = { key: redirectKey, at: Date.now() };
    router.replace('/');
  }, [decision.action, navigationState?.key, router, segments, userId, redirectRetryNonce]);

  // Check fail wali saaf screen: loader hamesha nahi ghoomega.
  // Try again wahi check dobara chalata hai; Sign out hamesha
  // milega jahan session hai. Andar ka rasta check pakka hue
  // bina kabhi nahi khulta (fail-closed).
  const gateErrorOverlay = (
    title: string, body: string, onRetry: () => void,
    showSignOut: boolean, zIndex: number,
  ) => (
    <LinearGradient
      colors={Colors.backgroundGradient}
      locations={Colors.backgroundGradientLocations}
      start={{ x: 0, y: 0 }}
      end={{ x: 0, y: 1 }}
      accessibilityViewIsModal
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex, elevation: 28, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F1E7FA', padding: 24, paddingTop: topSafePadding(24, 24) }}
    >
      <Text style={{ color: '#171233', fontSize: 20, fontWeight: 'bold', textAlign: 'center', marginBottom: 8, flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
        {title}
      </Text>
      <Text style={{ color: '#4B4560', fontSize: 15, textAlign: 'center', marginBottom: 20, maxWidth: 340 }}>
        {body}
      </Text>
      <TouchableOpacity
        onPress={onRetry}
        disabled={gateSignOutBusy}
        accessibilityRole="button"
        accessibilityLabel="Try again"
        style={{ backgroundColor: '#5B4BC4', paddingVertical: 14, paddingHorizontal: 40, borderRadius: 25, minHeight: 48, justifyContent: 'center', opacity: gateSignOutBusy ? 0.6 : 1 }}
      >
        <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: 'bold', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Try again</Text>
      </TouchableOpacity>
      {showSignOut ? (
        <TouchableOpacity
          onPress={() => void signOutFromGate()}
          disabled={gateSignOutBusy}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          style={{ minHeight: 48, justifyContent: 'center', marginTop: 8, paddingHorizontal: 24 }}
        >
          <Text style={{ color: '#2E6BD8', fontSize: 15, fontWeight: '600', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            {gateSignOutBusy ? 'Signing out...' : 'Sign out'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </LinearGradient>
  );

  // Finger swipe se tab badle (Varun, 29 Dec 2026): sirf tab
  // screens par handler register hota hai (FixedTabBar), chat
  // par kabhi nahi. Upar-neeche scroll nahi chheen-ta, aur tab
  // bar ke upar shuru hua drag bubble ka hi rehta hai.
  const tabSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (event, gesture) =>
        hasTabSwipe() &&
        event.nativeEvent.pageY < Dimensions.get('window').height - 150 &&
        isTabSwipeMove(gesture.dx, gesture.dy),
      onPanResponderRelease: (_event, gesture) => {
        const direction = tabSwipeDirection(gesture.dx, gesture.dy, gesture.vx);
        if (direction !== 0) fireTabSwipe(direction);
      },
      onPanResponderTerminate: () => {},
    }),
  ).current;

  // The Stack stays mounted under an opaque overlay while the guard
  // decides: unmounting it would lose the navigation state the redirect
  // depends on, and the overlay keeps protected screens from flashing.
  return (
    <View style={{ flex: 1 }} {...tabSwipeResponder.panHandlers}>
      <AppBackground />
      <Stack screenOptions={{ headerShown: false, animation: reducedMotion ? 'none' : 'fade', animationDuration: MOTION.screenMs, gestureEnabled: true, contentStyle: { backgroundColor: '#F0E7FA' } }}>
        {/* Tab screens badalte hi turant aur saaf aati hain,
            koi cross-fade nahi, warna purani screen nayi ke
            upar ghuli hui dikhti hai (Varun, 22 Dec 2026). */}
        <Stack.Screen name="student/(home)/student-home" options={{ animation: 'none' }} />
        <Stack.Screen name="student/(home)/peer-screen" options={{ animation: 'none' }} />
        <Stack.Screen name="student/(community)/buddy-connect" options={{ animation: 'none' }} />
        <Stack.Screen name="student/(settings)/student-setting" options={{ animation: 'none' }} />
        <Stack.Screen name="student/(settings)/student-profile" options={{ animation: 'none' }} />
        <Stack.Screen name="student/(settings)/student-profile-edit" options={{ animation: 'none' }} />
        <Stack.Screen name="student/(support)/emergency" options={{ animation: 'none' }} />
        <Stack.Screen name="expert/(home)/expert-home" options={{ animation: 'none' }} />
        <Stack.Screen name="expert/(settings)/expert-setting" options={{ animation: 'none' }} />
        <Stack.Screen name="expert/(settings)/personal-settings" options={{ animation: 'none' }} />
        <Stack.Screen name="expert/(settings)/personal-settings-edit" options={{ animation: 'none' }} />
        <Stack.Screen name="expert/(support)/emergency" options={{ animation: 'none' }} />
        <Stack.Screen name="admin/(dashboard)/admin-home" options={{ animation: 'none' }} />
        <Stack.Screen name="admin/(messages)/message" options={{ animation: 'none' }} />
        <Stack.Screen name="admin/(settings)/admin-setting" options={{ animation: 'none' }} />
        <Stack.Screen name="student/(chat)/message" options={{ animation: 'none' }} />
        {/* Doodle par swipe-back band: native gesture drawing ki ungli chheen leta tha (Varun, 25 Dec 2026) */}
        <Stack.Screen name="student/(wellbeing)/doodle" options={{ animation: 'none', gestureEnabled: false }} />
        <Stack.Screen name="expert/(wellbeing)/doodle" options={{ animation: 'none', gestureEnabled: false }} />
      </Stack>
      {/* Ek hi fixed tab bar: screen badalne par naya nahi khulta,
          sirf bubble slide hota hai (Varun, 29 Dec 2026). Gate
          overlays iske upar rehte hain. */}
      <FixedTabBar />
      {decision.action !== 'allow' && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#F1E7FA' }} />
      )}
      {!userId && sessionLoading && sessionCheckFailed && gateErrorOverlay(
        'Session check failed',
        'We could not confirm your saved session. You have not been signed out. Check your connection and try again.',
        retrySessionCheck, false, 95,
      )}
      {userId && roleCheckFailed && profileType === undefined && gateErrorOverlay(
        'Account check failed',
        'We could not load your account type. Check your connection and try again, or sign out and sign in again.',
        () => { setRoleCheckFailed(false); setRoleRetryNonce((nonce) => nonce + 1); },
        true, 92,
      )}
      {userId && mfaStatus === 'error' && gateErrorOverlay(
        'Authenticator check failed',
        'We could not confirm your authenticator status, so the app stays locked. Check your connection and try again, or sign out.',
        () => setMfaRetryNonce((nonce) => nonce + 1),
        true, 94,
      )}
      {userId && mfaStatus === 'checking' && decision.action === 'allow' && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 90, elevation: 28, backgroundColor: '#F1E7FA' }} />
      )}
      {userId && mfaStatus === 'challenge' && decision.action === 'allow' && (
        <LinearGradient
          colors={Colors.backgroundGradient}
          locations={Colors.backgroundGradientLocations}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          accessibilityViewIsModal
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 90, elevation: 28, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F1E7FA', padding: 24, paddingTop: topSafePadding(24, 24), paddingBottom: 24 + mfaKeyboardInset }}
        >
          <>
          <Text style={{ color: '#171233', fontSize: 20, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            Authenticator code
          </Text>
          <Text style={{ color: '#4B4560', fontSize: 15, textAlign: 'center', marginBottom: 20 }}>
            Enter the 6-digit code from your authenticator app to continue.
          </Text>
          <View style={{ width: '100%', maxWidth: 340 }}>
            <PinBoxes
              label="Authenticator Code"
              value={mfaCode}
              onChange={setMfaCode}
              autoFocus
              showDigits
              inputRef={mfaInputRef}
              onComplete={(entered) => { void submitMfaCode(entered); }}
            />
          </View>
          {mfaError ? (
            <Text style={{ color: '#B3261E', textAlign: 'center', marginBottom: 12 }}>{mfaError}</Text>
          ) : null}
          <TouchableOpacity
            onPress={() => void submitMfaCode()}
            disabled={mfaBusy || mfaCode.length !== 6}
            accessibilityRole="button"
            accessibilityLabel="Verify authenticator code"
            style={{ backgroundColor: '#5B4BC4', paddingVertical: 14, paddingHorizontal: 40, borderRadius: 25, minHeight: 48, justifyContent: 'center', opacity: mfaBusy || mfaCode.length !== 6 ? 0.6 : 1 }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{mfaBusy ? 'Checking...' : 'Verify'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => void signOutFromGate()}
            disabled={gateSignOutBusy || mfaBusy}
            accessibilityRole="button"
            accessibilityLabel="Cancel and sign out"
            style={{ minHeight: 48, justifyContent: 'center', marginTop: 8, paddingHorizontal: 24 }}
          >
            <Text style={{ color: '#2E6BD8', fontSize: 15, fontWeight: '600', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              {gateSignOutBusy ? 'Signing out...' : 'Cancel and sign out'}
            </Text>
          </TouchableOpacity>
          </>
        </LinearGradient>
      )}
      {userId && (
        <>
          {/* Order dikhne me wahi: pehle MFA, phir Security PIN,
              phir profile update, phir home. Lekin dono gate ke
              check session aate hi peeche parallel chalte hain
              (active=false par page nahi dikhta), warna har gate
              ka network check ek ke baad ek jud kar login ke
              baad home ko 1 second se zyada rokta tha. Dono
              gates userId key ke saath hain: account badle to
              purani gate state naye account par nahi jaati. */}
          <ProfileDetailsGate
            key={`profile-${userId}`}
            userId={userId}
            active={mfaStatus === 'clear' && decision.action === 'allow'
              && pinClearUserId === userId
              && ['student', 'expert', 'admin'].includes(segments[0] ?? '')}
            onClearChange={(clear) => {
              setProfileClearUserId((prev) =>
                clear ? userId : prev === userId ? null : prev);
            }}
          />
          <RecoveryPinGate
            key={`pin-${userId}`}
            userId={userId}
            email={session?.user.email ?? ''}
            active={mfaStatus === 'clear' && decision.action === 'allow'
              && ['student', 'expert', 'admin'].includes(segments[0] ?? '')}
            onClearChange={(clear) => {
              setPinClearUserId((prev) =>
                clear ? userId : prev === userId ? null : prev);
            }}
          />
        </>
      )}
    </View>
  );
}

export default function RootLayout() {
  const reducedMotion = useReducedMotion();
  const [, setIsSecurityCheckPassed] = useState(false);

  // Only Tinos is used anywhere in the app (every fontFamily in the
  // codebase is 'Tinos'); gating splash on the other three fonts
  // (2.2 MB total, Agbalumo alone 1.7 MB) just delayed first paint on
  // old phones. Font files stay in assets, they are simply not
  // loaded until something actually uses them.
  const [fontLoaded, fontError] = useFonts({
    Tinos: require('../assets/fonts/Tinos-Regular.ttf'),
  });

  // Resilient Font Handling: Continue if fonts fail or take too long
  useEffect(() => {
    if (fontError) {
      logger.warn('Font loading failed, falling back to system fonts:', fontError);
    }
  }, [fontError]);

  // Font load latak jaye (purana phone, kharab asset) to splash
  // hamesha ke liye atka rehta tha aur app crash jaisa lagta tha.
  // Ek second baad system font se aage badho, font baad me lag jayega.
  const [, setFontTimedOut] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setFontTimedOut(true), 300);
    return () => clearTimeout(timer);
  }, []);

  // Play Integrity: project number set ho tabhi token banta hai,
  // warna chup-chaap null. App kabhi is par rukta nahi.
  useEffect(() => {
    void verifyPlayIntegrityOnServer().catch(() => null);
  }, []);

  // OTA update: app khulte hi check shuru, har 5 second me
  // peeche check, naya mile to download karke turant lag jaye.
  useEffect(() => startOtaUpdates(), []);

  // Immersive mode: Android navigation buttons stay hidden app-wide,
  // an edge swipe reveals them briefly. Keyboard/dialogs/scrolling on
  // older phones can show them again, so keep putting them back.
  useEffect(() => keepNavigationBarHidden(), []);

  useEffect(() => {
    const checkSecurity = async () => {
      // In development mode, we skip strict security checks to allow testing
      if (__DEV__) {
        logger.debug('Development mode detected: Skipping hardware security checks');
        return true;
      }

      try {
        // Native security module kisi build mein missing ho to
        // top-level import hi app ko khulte hi gira deta tha.
        // Isliye yahan lazy + guarded load hai: module na mile
        // to check chhod kar app normal chalega.
        const [jailMonkeyModule, Device] = await Promise.all([
          import('jail-monkey'), import('expo-device'),
        ]);
        const JailMonkey = jailMonkeyModule.default;
        const isRooted = JailMonkey.isJailBroken();
        const isEmulator = !Device.isDevice;
        const isHooked = JailMonkey.hookDetected();
        // Dev-settings mode ka result kahin use nahi hota tha, phir
        // bhi uska wait (2 second tak) splash ko rokta tha. Woh wait
        // hataya hai; rooted/hooked gate bilkul waisa hi hai.

        // Critical violations: Rooting or Hooking
        if (isRooted || isHooked) {
          Alert.alert(
            "Security Violation",
            "This application cannot run on compromised (rooted/jailbroken) devices for your privacy and data security.",
            [{ text: "Exit App", onPress: () => BackHandler.exitApp() }]
          );
          return false;
        }

        // High risk: Emulators in production (optional blocking)
        if (isEmulator) {
          logger.warn('Emulator detected in non-dev build');
        }
        return true;
      } catch (err) {
        logger.error('Security check failed:', err);
        // Fail-safe: allow if check itself fails, but log it
        return true;
      }
    };

    // Font load ke saath parallel chalao: pehle font ka wait khatam
    // hone ke baad hi security check shuru hota tha, isliye splash
    // dono ka time jod kar rukta tha.
    // Check ka intezaar bandha hai: purane phone par native module
    // load atak jaye to splash hamesha ke liye nahi rukega. Check
    // peeche chalta rehta hai aur rooted/hooked mile to wahi
    // alert + Exit aa jata hai, gate hata nahi hai.
    const securityWork = checkSecurity();
    void Promise.race([
      securityWork,
      new Promise<boolean>((resolve) => {
        setTimeout(() => resolve(true), 900);
      }),
    ]).then((passed) => { if (passed) setIsSecurityCheckPassed(true); });
    // Timeout ke baad peeche wala check rooted/hooked pakde to
    // splash wapas laakar wahi alert dikhao, app aage na chale.
    void securityWork.then((passed) => {
      if (!passed) setIsSecurityCheckPassed(false);
    });
  }, []);


  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Safe-area insets for every screen/modal. Existing react-native
          SafeAreaView screens do not consume this context, so their
          layout is unchanged. */}
      <SafeAreaProvider>
        {/* Outer boundary: a crash in a provider, the offline banner,
            toast or alert host must still show the recovery screen,
            never a blank page. The inner boundary catches screen
            crashes first so providers (and the query cache) survive,
            and its recovery navigates home instead of re-rendering
            the screen that just crashed. */}
        <AppErrorBoundary recoverLabel="Go back">
          <AuthProvider>
            <QueryProvider>
              <AppErrorBoundary
                recoverLabel="Go to home"
                onRecover={() => router.replace('/')}
              >
                <GuardedStack reducedMotion={!!reducedMotion} />
              </AppErrorBoundary>
              <StatusBar style="dark" />
              <AppUpdateGate />
              <OfflineBanner />
              <Toast config={toastConfig} topOffset={topSafePadding(40, 12)} />
              <AppAlertHost />
            </QueryProvider>
          </AuthProvider>
        </AppErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );

}

