import { topSafePadding } from '@/lib/topSafePadding';
// File: app/admin/change-password.tsx

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, StatusBar } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { supabase } from '@/lib/supabase';
import Toast from 'react-native-toast-message';
import { handleLogout } from '@/api/OtherMethods';
import { INPUT_LIMITS, validateNewPassword } from '@/lib/inputSafety';
import { friendlyErrorMessage } from '@/lib/userError';
import { changePasswordWithCurrent, REENCRYPT_FAILURE_WARNING } from '@/lib/changePassword';
import { reencryptPrivateDataForNewPassword } from '@/lib/privateData';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

export default function AdminChangePassword() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const { session } = useAuth();
  const { data: profile } = useProfile(session?.user.id);

  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitInFlight = useRef(false);
  const submitGeneration = useRef(0);
  const logoutStarted = useRef(false);

  // One logout only, and the form is unlocked first so a
  // dismissed message can never leave it stuck on "Changing...".
  const forceLogout = () => {
    submitInFlight.current = false;
    setIsSubmitting(false);
    if (logoutStarted.current) return;
    logoutStarted.current = true;
    void handleLogout();
  };

  const email = session?.user?.email;

  const signInWithEmail = async () => {
    if (submitInFlight.current) return;
    if (!email) {
      Alert.alert('Error', 'Session expired. Please log in again.');
      return;
    }

    // Local validation first, re-authentication only after it passes.
    if (!password.trim()) {
      Alert.alert('Error', 'Enter your current password.');
      return;
    }
    const passwordCheck = validateNewPassword(newPassword);
    if (!passwordCheck.ok) {
      Alert.alert('Weak Password', passwordCheck.error);
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Invalid', 'New password and confirmation do not match.');
      return;
    }
    if (password === newPassword) {
      Alert.alert('Invalid', 'New password cannot be the same as your current one.');
      return;
    }

    submitInFlight.current = true;
    setIsSubmitting(true);
    let succeeded = false;
    let timedOut = false;
    const generation = ++submitGeneration.current;
    // "Changing..." must never stick forever on a hung request:
    // unlock and say so plainly. If the change still finishes
    // later, the success path below signs out as usual.
    const submitTimer = setTimeout(() => {
      if (submitGeneration.current !== generation || succeeded) return;
      timedOut = true;
      submitInFlight.current = false;
      setIsSubmitting(false);
      Alert.alert(
        'Taking longer than usual',
        'Your password change is taking a long time. Please wait a little, then try signing in again. If your new password does not work, try your current password.',
      );
    }, 45000);
    try {
      const { error: updateError } = await changePasswordWithCurrent(supabase.auth, password, newPassword);
      if (updateError) {
        if (!timedOut) {
          Alert.alert('Update Failed', friendlyErrorMessage(updateError, 'Your password could not be updated. Please try again.'));
        }
        return;
      }

      // Purana private data nayi password-key se dobara encrypt,
      // warna password badalte hi woh band ho jata.
      let reencryptFailed = false;
      if (session?.user?.id && email) {
        try {
          await reencryptPrivateDataForNewPassword(
            session.user.id, email, password, newPassword,
          );
        } catch {
          reencryptFailed = true;
        }
      } else {
        reencryptFailed = true;
      }

      succeeded = true;
      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (timedOut && !reencryptFailed) {
        // Already told the admin it was taking long; the change
        // did finish, so sign out now without a second message.
        forceLogout();
      } else if (reencryptFailed) {
        // Not dismissable by tapping outside or Back; if the
        // system still dismisses it, onDismiss signs out and
        // unlocks instead of leaving a locked form behind.
        Alert.alert('Password changed', REENCRYPT_FAILURE_WARNING, [
          { text: 'OK', onPress: forceLogout },
        ], { cancelable: false, onDismiss: forceLogout });
        // In-app alert host ignores the options above, so also
        // sign out on a timer: the form can never stay locked
        // behind a dismissed warning.
        setTimeout(forceLogout, 10000);
      } else {
        Toast.show({
          type: 'success',
          text1: 'Password Changed!',
          text2: 'You have been logged out for security.',
          position: 'bottom',
        });
        setTimeout(forceLogout, 1500);
      }
    } catch {
      if (!timedOut) {
        Alert.alert("Error", "Your password could not be updated. Please check your connection and try again.");
      }
    } finally {
      clearTimeout(submitTimer);
      // Stay locked during the delayed logout so the form cannot
      // resubmit; a timed-out submit was already unlocked above.
      if (!succeeded && !timedOut) {
        submitInFlight.current = false;
        setIsSubmitting(false);
      }
    }
  };


  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* Header */}
      <LinearGradient
        colors={['#E7E4FB', '#FBDCE6']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.header}
      >
        <View style={styles.headerContent}>
          <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />

          <View style={styles.headerTitleContainer}>
            <Ionicons name="key-outline" size={28} color="#5B4BC4" />
            <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Change Password</Text>
          </View>

          <View style={{ width: 76 }} />
        </View>
      </LinearGradient>

      <KeyboardAvoidingView style={{ flex: 1, paddingBottom: keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Greeting */}
        <Text style={styles.greeting} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Hello, {profile?.name || 'Support Team'}!</Text>

        {/* Current Password */}
        <View style={styles.inputCard}>
          <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Current Password</Text>
          <View style={styles.passwordWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showCurrent}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter your current password"
              placeholderTextColor="#6E6A85"
              maxLength={INPUT_LIMITS.existingPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowCurrent(!showCurrent)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showCurrent ? 'Hide current password' : 'Show current password'}>
              <Ionicons
                name={showCurrent ? 'eye-off-outline' : 'eye-outline'}
                size={24}
                color={'#5B4BC4'}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* New Password */}
        <View style={styles.inputCard}>
          <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>New Password</Text>
          <View style={styles.passwordWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showNew}
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="Enter your new password"
              placeholderTextColor="#6E6A85"
              maxLength={INPUT_LIMITS.newPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowNew(!showNew)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showNew ? 'Hide new password' : 'Show new password'}>
              <Ionicons
                name={showNew ? 'eye-off-outline' : 'eye-outline'}
                size={24}
                color={'#5B4BC4'}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Confirm New Password */}
        <View style={styles.inputCard}>
          <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Confirm New Password</Text>
          <View style={styles.passwordWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showConfirm}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Confirm new password"
              placeholderTextColor="#6E6A85"
              maxLength={INPUT_LIMITS.newPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowConfirm(!showConfirm)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showConfirm ? 'Hide confirm password' : 'Show confirm password'}>
              <Ionicons
                name={showConfirm ? 'eye-off-outline' : 'eye-outline'}
                size={24}
                color={'#5B4BC4'}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Change Password Button */}
        <TouchableOpacity style={[styles.changeButton, isSubmitting && { opacity: 0.6 }]} onPress={signInWithEmail} disabled={isSubmitting} accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}>
          <Ionicons name="shield-checkmark" size={24} color="white" />
          <Text style={[styles.changeButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{isSubmitting ? 'Changing...' : 'Change Password'}</Text>
        </TouchableOpacity>
      </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  header: {
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 24,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 8,
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleContainer: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 8,
  },
  headerTitle: {
    flexShrink: 1,
    fontSize: 28,
    fontWeight: 'bold',
    color: '#171233',
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 32,
    paddingBottom: 24,
  },
  greeting: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#171233',
    textAlign: 'center',
    marginBottom: 32,
  },
  inputCard: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 20,
    marginBottom: 20,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  inputLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#171233',
    marginBottom: 12,
  },
  passwordWrapper: {
    position: 'relative',
  },
  passwordInput: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    paddingVertical: 16,
    paddingHorizontal: 16,
    fontSize: 16,
    color: '#171233',
    paddingRight: 56,
    borderWidth: 1,
    borderColor: '#F6EEFC',
  },
  eyeIcon: {
    position: 'absolute',
    right: 16,
    top: 16,
  },
  changeButton: {
    minHeight: 44,
    backgroundColor: '#5B4BC4',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingVertical: 18,
    borderRadius: 28,
    marginTop: 20,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 10,
  },
  changeButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
  },
});