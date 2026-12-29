import { Ionicons } from '@expo/vector-icons';
import { beginIntentionalSignOut } from '@/lib/sessionBackup';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View, StyleSheet } from 'react-native';
import { supabase } from '@/lib/supabase';
import Toast from 'react-native-toast-message';
import { INPUT_LIMITS, validateNewPassword } from '@/lib/inputSafety';
import { friendlyErrorMessage } from '@/lib/userError';
import { markKeyRecoveryNeeded } from '@/lib/privateData';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';

export default function ResetPassword() {
  const router = useRouter();
  const keyboardInset = useKeyboardComposerInset();
  const params = useLocalSearchParams();
  const accessTokenParam = params.access_token;
  const refreshTokenParam = params.refresh_token;
  const codeParam = params.code;
  const typeParam = params.type;

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isChecking, setIsChecking] = useState(true);
  const [isRecoverySession, setIsRecoverySession] = useState(false);
  const resetInFlight = useRef(false);
  const exchangeStarted = useRef(false);

  // A reset is only possible with a recovery credential from the email
  // link: fragment tokens (forwarded by the deep-link sanitizer as
  // access_token/refresh_token with type=recovery) or a PKCE ?code=.
  // An ordinary signed-in session must never reset a password here --
  // that path is change-password, which re-authenticates first.
  useEffect(() => {
    if (exchangeStarted.current) return;
    exchangeStarted.current = true;

    const firstParam = (value: string | string[] | undefined) =>
      Array.isArray(value) ? value[0] : value;
    const accessToken = firstParam(accessTokenParam);
    const refreshToken = firstParam(refreshTokenParam);
    const code = firstParam(codeParam);
    const isRecoveryLink = typeParam === 'recovery' && !!accessToken && !!refreshToken;

    const fail = () => {
      Toast.show({ type: 'error', text1: 'Invalid or expired link' });
      router.replace('/');
    };

    const exchange = async () => {
      try {
        if (isRecoveryLink) {
          const { data, error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error || !data.session) return fail();
        } else if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error || !data.session) return fail();
        } else {
          return fail();
        }
        setIsRecoverySession(true);
      } catch {
        return fail();
      } finally {
        setIsChecking(false);
      }
    };
    void exchange();
    // The credential is single-use: exchangeStarted keeps later param
    // changes from exchanging it again.
  }, [accessTokenParam, refreshTokenParam, codeParam, typeParam, router]);

  // Hardware back and unmount must end the recovery session too,
  // not just Cancel/success: a recovery session left signed in is a
  // general login anyone holding the phone could walk into.
  const recoveryEstablished = useRef(false);
  useEffect(() => {
    if (isRecoverySession) recoveryEstablished.current = true;
  }, [isRecoverySession]);
  useEffect(() => () => {
    if (recoveryEstablished.current) {
      beginIntentionalSignOut(); void supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    }
  }, []);

  // Leaving this screen (cancel or success) ends the recovery session so
  // it cannot be reused as a general login.
  const leaveWithSignOut = async () => {
    try {
      beginIntentionalSignOut(); await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Local sign-out is best-effort; still leave the reset screen.
    }
    router.replace('/');
  };

  const leaveRef = useRef(leaveWithSignOut);
  useLayoutEffect(() => {
    leaveRef.current = leaveWithSignOut;
  });
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      void leaveRef.current();
      return true;
    });
    return () => subscription.remove();
  }, []);

  const handleResetPassword = async () => {
    if (resetInFlight.current || !isRecoverySession) return;
    const passwordCheck = validateNewPassword(newPassword);
    if (!passwordCheck.ok) {
      Toast.show({ type: 'error', text1: passwordCheck.error });
      return;
    }
    if (newPassword !== confirmPassword) {
      Toast.show({ type: 'error', text1: 'Passwords do not match' });
      return;
    }

    resetInFlight.current = true;
    setIsLoading(true);
    try {
      const { data, error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        Toast.show({ type: 'error', text1: friendlyErrorMessage(error, 'Unable to update password. Please try again.') });
        return;
      }
      // Password badal gaya: agli login par ek baar security PIN
      // maanga jayega, taaki purana private data wapas khul jaye.
      if (data.user?.id) await markKeyRecoveryNeeded(data.user.id);
      Toast.show({ type: 'success', text1: 'Password updated successfully!' });
      await leaveWithSignOut();
    } catch {
      Toast.show({ type: 'error', text1: 'Unable to update password. Please try again.' });
    } finally {
      resetInFlight.current = false;
      setIsLoading(false);
    }
  };

  if (isChecking) {
    return (
      <View style={styles.container} />
    );
  }

  return (
    <KeyboardAvoidingView style={[styles.container, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
      <View style={styles.modalContainer}>
        <Text style={[styles.modalTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Reset Password</Text>
        <Text style={styles.warningText}>
          Please note: after a password reset, your older encrypted journal
          entries and private messages cannot be opened with the new
          password. If you still remember your old password, sign in with
          it and change your password from Settings instead.
        </Text>

        <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>New Password</Text>
        <View style={styles.passwordContainer}>
          <TextInput
            style={styles.passwordInput}
            placeholder="Enter new password"
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry={!passwordVisible}
            autoCapitalize="none"
            maxLength={INPUT_LIMITS.newPassword}
          />
          <TouchableOpacity onPress={() => setPasswordVisible(!passwordVisible)} style={styles.eyeIcon} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={passwordVisible ? 'Hide new password' : 'Show new password'}>
            <Ionicons name={passwordVisible ? 'eye-off' : 'eye'} size={24} color="#5B4BC4" />
          </TouchableOpacity>
        </View>

        <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Confirm New Password</Text>
        <View style={styles.passwordContainer}>
          <TextInput
            style={styles.passwordInput}
            placeholder="Confirm new password"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry={!confirmVisible}
            autoCapitalize="none"
            maxLength={INPUT_LIMITS.newPassword}
          />
          <TouchableOpacity onPress={() => setConfirmVisible(!confirmVisible)} style={styles.eyeIcon} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={confirmVisible ? 'Hide confirm password' : 'Show confirm password'}>
            <Ionicons name={confirmVisible ? 'eye-off' : 'eye'} size={24} color="#5B4BC4" />
          </TouchableOpacity>
        </View>

        <View style={styles.modalButtonsRow}>
          <TouchableOpacity style={[styles.cancelButton, isLoading && { opacity: 0.5 }]} onPress={() => { void leaveWithSignOut(); }} disabled={isLoading}>
            <Text style={[styles.cancelButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.confirmButton, isLoading && { opacity: 0.6 }]} onPress={handleResetPassword} disabled={isLoading} accessibilityState={{ disabled: isLoading, busy: isLoading }}>
            <Text style={[styles.confirmButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              {isLoading ? 'Updating...' : 'Update Password'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  scrollContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 24 },
  modalContainer: { backgroundColor: '#FFFFFF', borderRadius: 28, padding: 30, width: '90%', maxWidth: 400, shadowColor: '#8B7AC8', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 8, elevation: 10 },
  modalTitle: { fontSize: 24, fontWeight: 'bold', color: '#5B4BC4', textAlign: 'center', marginBottom: 12, fontFamily: 'Tinos' },
  warningText: { fontSize: 14, color: '#8A5A00', backgroundColor: '#FFF4D6', borderRadius: 20, padding: 12, marginBottom: 20, lineHeight: 20, fontFamily: 'Tinos' },
  inputLabel: { fontSize: 16, color: '#4B4560', marginBottom: 8, fontFamily: 'Tinos' },
  passwordContainer: { position: 'relative', marginBottom: 20 },
  passwordInput: { borderWidth: 1, borderColor: '#E7E0F5', backgroundColor: '#FFFFFF', borderRadius: 24, padding: 12, paddingRight: 45, fontSize: 16, fontFamily: 'Tinos', color: '#171233' },
  eyeIcon: { position: 'absolute', right: 12, top: 12, padding: 4 },
  modalButtonsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  cancelButton: { backgroundColor: 'transparent', borderWidth: 2, borderColor: '#5B4BC4', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 28, flex: 0.45 },
  cancelButtonText: { color: '#5B4BC4', fontSize: 16, fontWeight: 'bold', textAlign: 'center', fontFamily: 'Tinos' },
  confirmButton: { backgroundColor: '#5B4BC4', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 28, flex: 0.45 },
  confirmButtonText: { color: 'white', fontSize: 16, fontWeight: 'bold', textAlign: 'center', fontFamily: 'Tinos' },
});