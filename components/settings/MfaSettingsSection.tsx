// Settings section: opt-in authenticator-app MFA (TOTP).
// Enroll -> scan QR (or type the secret) -> enter 6-digit code to turn
// on. Turning off needs the account password and a fresh 6-digit code.
import * as Clipboard from 'expo-clipboard';
import React, { useCallback, useRef, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { recordAudit } from '@/lib/integrity';
import { supabase } from '@/lib/supabase';
import {
  disableMfa, getMfaState, startMfaEnrollment, verifyMfaCode,
  type MfaEnrollment, type MfaFactor,
} from '@/lib/mfa';
import { useFocusEffect } from 'expo-router';
import { Alert } from '@/lib/appAlert';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { scheduleAutoFocus, useAutoFocusInput } from '@/lib/useAutoFocusInput';
import PinBoxes from '@/components/PinBoxes';
import { AutoRetry } from '@/components/AutoRetry';
import { useAuth } from '@/providers/AuthProvider';
import { isAdminAccountEmail } from '@/lib/adminAccount';

const inputStyle = {
  borderWidth: 1, borderColor: '#E7E0F5', borderRadius: 28, paddingHorizontal: 16,
  minHeight: 56, color: '#171233', backgroundColor: '#F7F0FE', marginBottom: 10,
  fontSize: 18, letterSpacing: 4, textAlign: 'center' as const,
};
const buttonStyle = {
  backgroundColor: '#5B4BC4', borderRadius: 28, minHeight: 56,
  alignItems: 'center' as const, justifyContent: 'center' as const, marginBottom: 12, paddingHorizontal: 12,
};
const ghostButtonStyle = {
  ...buttonStyle, backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#E7E0F5',
};

// Aakhri pakki haalat yaad rakho taaki Settings dobara khulne par
// purana button hi dikhe aur refresh background mein ho jaye.
// Screen par loading wala koi text nahi aata (Varun, 26 Dec 2026).
let cachedFactors: { email: string; factors: MfaFactor[] } | null = null;

export function MfaSettingsSection() {
  const { session } = useAuth();
  // Admin account mein Authenticator setup system nahi hai
  // (Varun, 26 Dec 2026): Admin Settings se section hata diya,
  // aur Admin role-switch karke Student/Expert panel mein jaaye
  // to wahan bhi setup nahi dikhega. Normal Student/Expert ke
  // liye section waisa hi hai. Pehle se enrolled factor yahan se
  // delete nahi hota; login gate use pehle jaisa hi maangega.
  const isAdminAccount = isAdminAccountEmail(session?.user.email);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [factors, setFactors] = useState<MfaFactor[]>(() =>
    cachedFactors && cachedFactors.email === session?.user.email ? cachedFactors.factors : []);
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState('');
  const [showDisable, setShowDisable] = useState(false);
  const [password, setPassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const enrollCodeRef = useRef<React.ElementRef<typeof TextInput> | null>(null);
  const disablePasswordRef = useRef<React.ElementRef<typeof TextInput> | null>(null);
  const disableCodeRef = useRef<React.ElementRef<typeof TextInput> | null>(null);
  // Turn-off mein aakhri focus wala box yaad rakho: authenticator
  // app se code lekar wapas aane par cursor code box mein hi rahe,
  // password par wapas na jaaye.
  const [disableFocusTarget, setDisableFocusTarget] = useState<'password' | 'code'>('password');

  // Setup/turn-off khulte hi keyboard apne aap khule aur cursor
  // seedha pehle box mein blink kare. Authenticator app se wapas
  // aane par bhi hook dobara focus karta hai.
  useAutoFocusInput(enrollCodeRef, Boolean(enrollment));
  useAutoFocusInput(
    disableFocusTarget === 'code' ? disableCodeRef : disablePasswordRef,
    showDisable,
  );

  const applyMfaState = useCallback(
    (state: Awaited<ReturnType<typeof getMfaState>>) => {
      if (state.error) {
        // Keep any factors already known and surface the failure: an
        // unknown status must not render as "no authenticator, set one
        // up" when a verified factor may already exist.
        setLoadError(state.error);
      } else {
        setLoadError(null);
        setFactors(state.factors);
        if (session?.user.email) cachedFactors = { email: session.user.email, factors: state.factors };
      }
      setLoading(false);
    }, [session?.user.email]);

  // Settings must load the factor list itself (true): without it the
  // state comes back empty whenever no login challenge is pending, so
  // an account that already has a verified authenticator still saw
  // "Set up authenticator app", and tapping it failed at Supabase.
  const refresh = useCallback(async () => {
    if (isAdminAccount) return;
    applyMfaState(await getMfaState(true));
  }, [applyMfaState, isAdminAccount]);

  // Screen khulte hi aur wapas aate hi taaza state: authenticator
  // dusre phone par on/off hua ho to yahan purana haal na dikhe.
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  if (isAdminAccount) return null;

  const verified = factors.find((f) => f.status === 'verified');

  const beginEnroll = async () => {
    // Haalat pakki hue bina setup shuru nahi hoga.
    if (busy || loading) return;
    setBusy(true);
    try {
      const result = await startMfaEnrollment();
      if (!result.ok) { void refresh(); Alert.alert('Authenticator', result.error); return; }
      setEnrollment(result.enrollment);
      setCode('');
    } finally { setBusy(false); }
  };

  const confirmEnroll = async (enteredCode = code) => {
    if (!enrollment || busy) return;
    setBusy(true);
    try {
      const result = await verifyMfaCode(enrollment.factorId, enteredCode);
      if (!result.ok) {
        // Galat code wala popup band hote hi keyboard + cursor code
        // box mein wapas, taaki naya code turant dala ja sake.
        Alert.alert('Check code', result.error, [{
          text: 'OK',
          onPress: () => scheduleAutoFocus(() => enrollCodeRef.current?.focus()),
        }]);
        return;
      }
      void recordAudit('mfa.enroll', 'auth_factor', enrollment.factorId);
      setEnrollment(null);
      setCode('');
      await refresh();
      Alert.alert('Authenticator on', 'From now on, signing in will also ask for the 6-digit code.');
    } finally { setBusy(false); }
  };

  const confirmDisable = async (enteredCode = disableCode) => {
    if (!verified || busy || !password.trim()) return;
    setBusy(true);
    try {
      const { data } = await supabase.auth.getUser();
      const email = data.user?.email;
      if (!email) { Alert.alert('Authenticator', 'Please sign in again.'); return; }
      const result = await disableMfa({ email, password, factorId: verified.id, code: enteredCode });
      if (!result.ok) {
        Alert.alert('Authenticator', result.error, [{
          text: 'OK',
          onPress: () => scheduleAutoFocus(() => disableCodeRef.current?.focus()),
        }]);
        return;
      }
      void recordAudit('mfa.unenroll', 'auth_factor', verified.id);
      setShowDisable(false);
      setPassword('');
      setDisableCode('');
      await refresh();
      Alert.alert('Authenticator off', 'Signing in will only ask for your password.');
    } finally { setBusy(false); }
  };

  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={{ color: '#171233', fontWeight: '700', fontSize: 16, marginBottom: 6 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
        Authenticator app (extra security)
      </Text>
      <Text style={{ color: '#4B4560', marginBottom: 12, lineHeight: 20 }}>
        Add a 6-digit code from an authenticator app (Google Authenticator, Microsoft
        Authenticator, etc.) on top of your password when you sign in.
      </Text>

      {loading && !verified && !enrollment ? (
        <TouchableOpacity key="mfa-loading" style={buttonStyle} disabled
          accessibilityRole="button" accessibilityLabel="Set up authenticator app"
          accessibilityState={{ disabled: true, busy: true }}>
          <Text style={{ color: '#FFFFFF', fontWeight: '700', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Set up authenticator app</Text>
        </TouchableOpacity>
      ) : verified && !enrollment ? (
        <>
          <Text style={{ color: '#2E7D5B', fontWeight: '600', marginBottom: 12 }}>
            Authenticator is ON for this account.
          </Text>
          {loadError ? (
            <Text style={{ color: '#B3261E', marginBottom: 12, lineHeight: 20 }}>{loadError}</Text>
          ) : null}
          {showDisable ? (
            <>
              <TextInput
                ref={disablePasswordRef}
                autoFocus
                showSoftInputOnFocus
                returnKeyType="next"
                onFocus={() => setDisableFocusTarget('password')}
                onSubmitEditing={() => {
                  if (disableCode.length === 6) void confirmDisable();
                  else disableCodeRef.current?.focus();
                }}
                cursorColor={'#5B4BC4'}
                style={{ ...inputStyle, letterSpacing: 0, textAlign: 'left', fontSize: 16 }}
                placeholder="Enter your password to turn it off"
                placeholderTextColor={'#8A84A3'}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                maxLength={INPUT_LIMITS.existingPassword}
                accessibilityLabel="Password to turn off authenticator"
              />
              <PinBoxes
                label="Authenticator Code"
                value={disableCode}
                onChange={setDisableCode}
                showDigits
                inputRef={disableCodeRef}
                onFocus={() => setDisableFocusTarget('code')}
                onComplete={(entered) => {
                  if (password.trim()) void confirmDisable(entered);
                  else disablePasswordRef.current?.focus();
                }}
              />
              <TouchableOpacity key="mfa-turn-off-confirm" style={buttonStyle} disabled={busy || !password.trim() || disableCode.length !== 6}
                onPress={() => void confirmDisable()}
                accessibilityRole="button" accessibilityLabel="Confirm turning off authenticator">
                <Text style={{ color: '#FFFFFF', fontWeight: '700', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Turn off authenticator</Text>
              </TouchableOpacity>
              <TouchableOpacity style={ghostButtonStyle} disabled={busy}
                onPress={() => { setShowDisable(false); setPassword(''); setDisableCode(''); setDisableFocusTarget('password'); }}
                accessibilityRole="button" accessibilityLabel="Cancel">
                <Text style={{ color: '#5B4BC4', fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity key="mfa-turn-off" style={ghostButtonStyle} disabled={busy} onPress={() => { setDisableFocusTarget('password'); setShowDisable(true); }}
              accessibilityRole="button" accessibilityLabel="Turn off authenticator">
              <Text style={{ color: '#B3261E', fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Turn off authenticator</Text>
            </TouchableOpacity>
          )}
        </>
      ) : enrollment ? (
        <>
          <Text style={{ color: '#171233', marginBottom: 10, lineHeight: 20 }}>
            1. Scan this QR code with your authenticator app, or type the secret key below.
            {'\n'}2. Enter the 6-digit code it shows.
          </Text>
          <View style={{ alignItems: 'center', marginBottom: 12 }}>
            <SvgXml xml={enrollment.qrCodeSvg} width={180} height={180} />
          </View>
          <TouchableOpacity
            onPress={() => { void Clipboard.setStringAsync(enrollment.secret); Alert.alert('Copied', 'Secret key copied.'); }}
            accessibilityRole="button" accessibilityLabel="Copy secret key"
            style={{ marginBottom: 12 }}>
            <Text style={{ color: '#4B4560', textAlign: 'center' }}>Secret key (tap to copy)</Text>
            <Text selectable style={{ color: '#171233', fontWeight: '700', textAlign: 'center', letterSpacing: 1 }}>
              {enrollment.secret}
            </Text>
          </TouchableOpacity>
          <PinBoxes
            label="Authenticator Code"
            value={code}
            onChange={setCode}
            autoFocus
            showDigits
            inputRef={enrollCodeRef}
            onComplete={(entered) => { void confirmEnroll(entered); }}
          />
          <TouchableOpacity key="mfa-verify" style={buttonStyle} disabled={busy || code.length !== 6}
            onPress={() => void confirmEnroll()}
            accessibilityRole="button" accessibilityLabel="Verify code and turn on authenticator">
            <Text style={{ color: '#FFFFFF', fontWeight: '700', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Verify and turn on</Text>
          </TouchableOpacity>
          <TouchableOpacity style={ghostButtonStyle} disabled={busy}
            onPress={() => { setEnrollment(null); setCode(''); }}
            accessibilityRole="button" accessibilityLabel="Cancel authenticator setup">
            <Text style={{ color: '#5B4BC4', fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          {loadError && !loading ? (
            <Text style={{ color: '#B3261E', marginBottom: 12, lineHeight: 20 }}>
              {loadError} Your authenticator may already be on — the button below checks first, so no duplicate setup will start.
            </Text>
          ) : null}
          {loadError ? <AutoRetry onRetry={() => { void refresh(); }} /> : null}
          <TouchableOpacity key="mfa-setup" style={buttonStyle} disabled={busy} onPress={() => void beginEnroll()}
            accessibilityRole="button" accessibilityLabel="Set up authenticator app">
            <Text style={{ color: '#FFFFFF', fontWeight: '700', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Set up authenticator app</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}
