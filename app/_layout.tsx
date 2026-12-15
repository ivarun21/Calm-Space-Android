import { logger } from '@/lib/logger';
import { useFonts } from 'expo-font';
import { Stack, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View, AppState, BackHandler, Text, TextInput, TouchableOpacity } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Colors } from '@/constants/Colors';
import '@/constants/GlobalStyles'; // Import global styles to make Tinos font available
import QueryProvider from '@/providers/QueryProvider';
import AuthProvider, { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { decideNavigationGuard } from '@/lib/navigationGuard';
import toastConfig from '@/components/CustomToast';
import AppAlertHost from '@/components/AppAlertHost';
import AppErrorBoundary from '@/components/AppErrorBoundary';
import Toast from 'react-native-toast-message';
import * as Device from 'expo-device';
import JailMonkey from 'jail-monkey';
import { useCallback, useEffect, useRef, useState } from 'react';
import { hideNavigationBar } from '@/lib/immersiveNavigation';
import { getMfaState, verifyMfaCode } from '@/lib/mfa';
import { Alert } from '@/lib/appAlert';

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
  const { session, loading: sessionLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const navigationState = useRootNavigationState();
  const userId = session?.user.id ?? null;
  // undefined = not fetched for this user yet; null = fetched, unknown type.
  const [profileType, setProfileType] = useState<string | null | undefined>(undefined);
  const [roleFetchFailed, setRoleFetchFailed] = useState(false);
  const [roleRetryNonce, setRoleRetryNonce] = useState(0);
  const roleForUserRef = useRef<string | null>(null);
  const roleCacheRef = useRef<{ userId: string; type: string | null } | null>(null);
  const loginRedirectRef = useRef<string | null>(null);
  // MFA gate: a verified authenticator factor means password alone is
  // not enough. Checked once per signed-in user; the OTP overlay below
  // blocks protected screens until the code verifies (aal2).
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);
  const mfaCheckedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!userId) { mfaCheckedForRef.current = null; setMfaFactorId(null); return; }
    if (mfaCheckedForRef.current === userId) return;
    mfaCheckedForRef.current = userId;
    void (async () => {
      let state = await getMfaState();
      if (state.error) state = await getMfaState(); // one retry: a transient failure must not skip the OTP gate
      if (state.error) logger.warn('MFA status check failed after retry');
      if (mfaCheckedForRef.current !== userId) return;
      const verified = state.factors.find((f) => f.status === 'verified');
      setMfaFactorId(state.needsChallenge && verified ? verified.id : null);
    })();
  }, [userId]);

  const submitMfaCode = async () => {
    if (!mfaFactorId || mfaBusy) return;
    setMfaBusy(true);
    setMfaError(null);
    try {
      const result = await verifyMfaCode(mfaFactorId, mfaCode);
      if (!result.ok) { setMfaError(result.error); return; }
      setMfaCode('');
      setMfaFactorId(null);
    } finally { setMfaBusy(false); }
  };

  const fetchRole = useCallback(async (forUserId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('type')
      .eq('id', forUserId)
      .maybeSingle();
    if (roleForUserRef.current !== forUserId) return; // account changed mid-fetch
    if (error) {
      logger.warn('Navigation guard role fetch failed');
      setRoleFetchFailed(true);
      return;
    }
    setRoleFetchFailed(false);
    const type = typeof data?.type === 'string' ? data.type : null;
    roleCacheRef.current = { userId: forUserId, type };
    setProfileType(type);
  }, []);

  useEffect(() => {
    roleForUserRef.current = userId;
    setRoleFetchFailed(false);
    // Keep the known role for this user instead of flashing the loader
    // again on every session refresh.
    if (userId && roleCacheRef.current?.userId === userId) {
      setProfileType(roleCacheRef.current.type);
      return;
    }
    setProfileType(undefined);
    if (userId) void fetchRole(userId);
  }, [userId, roleRetryNonce, fetchRole]);

  const decision = decideNavigationGuard({
    segments,
    sessionLoading,
    hasSession: !!userId,
    profileType,
    roleFetchFailed,
  });

  useEffect(() => {
    if (decision.action !== 'redirect-login' || !navigationState?.key) return;
    // Redirect once per route+user. Repeating replace('/') while the login
    // screen auto-redirects back is what made the login page blink.
    const redirectKey = `${segments.join('/')}:${userId ?? 'signed-out'}`;
    if (loginRedirectRef.current === redirectKey) return;
    loginRedirectRef.current = redirectKey;
    router.replace('/');
  }, [decision.action, navigationState?.key, router, segments, userId]);

  // The Stack stays mounted under an opaque overlay while the guard
  // decides: unmounting it would lose the navigation state the redirect
  // depends on, and the overlay keeps protected screens from flashing.
  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false, animation: reducedMotion ? 'none' : 'slide_from_right' }} />
      {decision.action !== 'allow' && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', alignItems: 'center', backgroundColor: '#FBF8FE', padding: 24 }}>
          {decision.action === 'role-error' ? (
            <>
              <Text style={{ color: Colors.text, fontSize: 16, textAlign: 'center', marginBottom: 16 }}>
                We could not verify your account type. Please check your connection and try again.
              </Text>
              <TouchableOpacity
                onPress={() => setRoleRetryNonce((nonce) => nonce + 1)}
                accessibilityRole="button"
                accessibilityLabel="Retry account check"
                style={{ backgroundColor: Colors.primary, paddingVertical: 12, paddingHorizontal: 28, borderRadius: 25, minHeight: 44, justifyContent: 'center' }}
              >
                <Text style={{ color: '#FBF8FE', fontSize: 16, fontWeight: 'bold' }}>Retry</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.replace('/')}
                accessibilityRole="button"
                accessibilityLabel="Go to login"
                style={{ paddingVertical: 12, paddingHorizontal: 28, minHeight: 44, justifyContent: 'center', marginTop: 8 }}
              >
                <Text style={{ color: Colors.primary, fontSize: 16, fontWeight: 'bold' }}>Go to Login</Text>
              </TouchableOpacity>
            </>
          ) : (
            <ActivityIndicator size="large" color={Colors.primary} accessibilityLabel="Checking your session" />
          )}
        </View>
      )}
      {mfaFactorId && decision.action === 'allow' && (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', alignItems: 'center', backgroundColor: '#FBF8FE', padding: 24 }}>
          <Text style={{ color: Colors.text, fontSize: 20, fontWeight: 'bold', textAlign: 'center', marginBottom: 8 }}>
            Authenticator code
          </Text>
          <Text style={{ color: Colors.textSecondary, fontSize: 15, textAlign: 'center', marginBottom: 20 }}>
            Enter the 6-digit code from your authenticator app to continue.
          </Text>
          <TextInput
            value={mfaCode}
            onChangeText={(t) => setMfaCode(t.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="6-digit code"
            placeholderTextColor={Colors.textLight}
            accessibilityLabel="Authenticator code"
            style={{ borderWidth: 2, borderColor: Colors.primary, borderRadius: 16, padding: 14, fontSize: 20, letterSpacing: 6, textAlign: 'center', color: Colors.text, backgroundColor: Colors.white, width: '100%', maxWidth: 320, marginBottom: 12 }}
          />
          {mfaError ? (
            <Text style={{ color: Colors.error, textAlign: 'center', marginBottom: 12 }}>{mfaError}</Text>
          ) : null}
          <TouchableOpacity
            onPress={() => void submitMfaCode()}
            disabled={mfaBusy || mfaCode.length !== 6}
            accessibilityRole="button"
            accessibilityLabel="Verify authenticator code"
            style={{ backgroundColor: Colors.primary, paddingVertical: 14, paddingHorizontal: 40, borderRadius: 25, minHeight: 48, justifyContent: 'center', opacity: mfaBusy || mfaCode.length !== 6 ? 0.6 : 1 }}
          >
            <Text style={{ color: '#FBF8FE', fontSize: 16, fontWeight: 'bold' }}>{mfaBusy ? 'Checking...' : 'Verify'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => { void supabase.auth.signOut({ scope: 'local' }); }}
            accessibilityRole="button"
            accessibilityLabel="Sign out instead"
            style={{ paddingVertical: 12, paddingHorizontal: 28, minHeight: 44, justifyContent: 'center', marginTop: 8 }}
          >
            <Text style={{ color: Colors.primary, fontSize: 15, fontWeight: 'bold' }}>Sign out instead</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

export default function RootLayout() {
  const reducedMotion = useReducedMotion();
  const [isSecurityCheckPassed, setIsSecurityCheckPassed] = useState(false);

  const [fontLoaded, fontError] = useFonts({
    Tinos: require('../assets/fonts/Tinos-Regular.ttf'),
    IrishGrover: require('../assets/fonts/IrishGrover-Regular.ttf'),
    Roboto: require('../assets/fonts/Roboto.ttf'),
    Agbalumo: require('../assets/fonts/Agbalumo-Regular.ttf'),
  });

  // Resilient Font Handling: Continue if fonts fail or take too long
  useEffect(() => {
    if (fontError) {
      logger.warn('⚠️ Font loading failed, falling back to system fonts:', fontError);
    }
  }, [fontError]);

  const isReady = fontLoaded || fontError;

  // Immersive mode: hide the Android navigation bar (edge swipe reveals
  // it briefly). Re-hide whenever the app returns to the foreground,
  // since dialogs/keyboard can make Android show it again.
  useEffect(() => {
    void hideNavigationBar();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void hideNavigationBar();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const checkSecurity = async () => {
      // In development mode, we skip strict security checks to allow testing
      if (__DEV__) {
        logger.debug('🛠️ Development mode detected: Skipping hardware security checks');
        setIsSecurityCheckPassed(true);
        return;
      }

      try {
        const isRooted = JailMonkey.isJailBroken();
        const isEmulator = !Device.isDevice;
        const isHooked = JailMonkey.hookDetected();
        await JailMonkey.isDevelopmentSettingsMode();

        // Critical violations: Rooting or Hooking
        if (isRooted || isHooked) {
          Alert.alert(
            "Security Violation",
            "This application cannot run on compromised (rooted/jailbroken) devices for your privacy and data security.",
            [{ text: "Exit App", onPress: () => BackHandler.exitApp() }]
          );
          return;
        }

        // High risk: Emulators in production (optional blocking)
        if (isEmulator) {
          logger.warn('⚠️ Emulator detected in non-dev build');
          // For now we allow emulators but could block them here if needed for strict production
          setIsSecurityCheckPassed(true);
        } else {
          setIsSecurityCheckPassed(true);
        }
      } catch (err) {
        logger.error('Security check failed:', err);
        // Fail-safe: allow if check itself fails, but log it
        setIsSecurityCheckPassed(true);
      }
    };

    if (isReady) {
      checkSecurity();
    }
  }, [isReady]);

  if (!isReady || !isSecurityCheckPassed) {
    return (
      <SafeAreaProvider>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#FBF8FE', padding: 24 }}>
          <ActivityIndicator size="large" color={Colors.primary} accessibilityLabel="Loading Calm Space" />
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Safe-area insets for every screen/modal. Existing react-native
          SafeAreaView screens do not consume this context, so their
          layout is unchanged. */}
      <SafeAreaProvider>
        <AuthProvider>
          <QueryProvider>
            <AppErrorBoundary recoverLabel="Try again">
              <GuardedStack reducedMotion={!!reducedMotion} />
            </AppErrorBoundary>
            <StatusBar style="dark" />
            <Toast config={toastConfig}/>
            <AppAlertHost />
          </QueryProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );

}

