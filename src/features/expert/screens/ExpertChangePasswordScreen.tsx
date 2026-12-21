// File: app/expert/change-password.tsx  (or wherever your expert routes are)

import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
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
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

export default function ExpertChangePassword() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const { session } = useAuth();
  const { data: profile, isLoading } = useProfile(session?.user.id);

  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitInFlight = useRef(false);

  const email = session?.user?.email;

  async function signInWithEmail() {
    if (submitInFlight.current) return;
    if (!email) {
      Alert.alert("Error", "Please sign in again and try.");
      return;
    }

    // Local validation first, re-authentication only after it passes.
    if (!password.trim()) {
      Alert.alert("Error", "Enter your current password.");
      return;
    }
    const passwordCheck = validateNewPassword(newPassword);
    if (!passwordCheck.ok) {
      Alert.alert("Invalid Password", passwordCheck.error);
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert("Error", "New password and confirmation do not match.");
      return;
    }
    if (password === newPassword) {
      Alert.alert("Error", "New password cannot be the same as the current one.");
      return;
    }

    submitInFlight.current = true;
    setIsSubmitting(true);
    try {
      const { error: updateError } = await changePasswordWithCurrent(supabase.auth, password, newPassword);
      if (updateError) {
        Alert.alert("Error", friendlyErrorMessage(updateError, "Your password could not be updated. Please try again."));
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

      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (reencryptFailed) {
        Alert.alert('Password changed', REENCRYPT_FAILURE_WARNING, [
          { text: 'OK', onPress: () => { void handleLogout(); } },
        ]);
      } else {
        // Logout toast success ko daba deta tha; pehle saaf batao,
        // OK par hi logout ho.
        Alert.alert('Password changed', 'Your password has been changed. Please sign in with your new password.', [
          { text: 'OK', onPress: () => { void handleLogout(); } },
        ]);
      }
    } catch {
      Alert.alert("Error", "Your password could not be updated. Please check your connection and try again.");
    } finally {
      submitInFlight.current = false;
      setIsSubmitting(false);
    }
  }

  if (isLoading) {
    return (
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={styles.container}>
        <View style={styles.header}>
          <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Change Password</Text>
          <View style={styles.refreshButton} />
        </View>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 }}>
          <ActivityIndicator color={'#5B4BC4'} accessibilityLabel="Loading" />
          <Text style={{ color: '#171233', fontSize: 18 }}>Loading...</Text>
        </View>
      </LinearGradient>
    );
  }

  return (
    <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" disabled={isSubmitting} />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Change Password</Text>
        <View style={styles.refreshButton} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1, paddingBottom: keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.settingContainer} keyboardShouldPersistTaps="handled">
        {/* Greeting */}
        {profile?.name ? (
          <Text style={styles.greetingText} numberOfLines={1} adjustsFontSizeToFit>Hello, {profile.name}!</Text>
        ) : null}

        {/* Current Password */}
        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>Current Password</Text>
          <View style={styles.passwordInputWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showCurrent}
              editable={!isSubmitting}
              autoCapitalize="none"
              autoCorrect={false}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter current password"
              placeholderTextColor="#6E6A85"
              maxLength={INPUT_LIMITS.existingPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowCurrent(!showCurrent)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showCurrent ? 'Hide current password' : 'Show current password'}>
              <Ionicons name={showCurrent ? "eye-off-outline" : "eye-outline"} size={24} color={'#5B4BC4'} />
            </TouchableOpacity>
          </View>
        </View>

        {/* New Password */}
        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>New Password</Text>
          <View style={styles.passwordInputWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showNew}
              editable={!isSubmitting}
              autoCapitalize="none"
              autoCorrect={false}
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="Enter new password"
              placeholderTextColor="#6E6A85"
              maxLength={INPUT_LIMITS.newPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowNew(!showNew)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showNew ? 'Hide new password' : 'Show new password'}>
              <Ionicons name={showNew ? "eye-off-outline" : "eye-outline"} size={24} color={'#5B4BC4'} />
            </TouchableOpacity>
          </View>
        </View>

        <Text style={{ color: '#4B4560', fontSize: 13, marginTop: -8, marginBottom: 20, paddingHorizontal: 4 }}>Use at least 8 characters with letters, numbers and a special character.</Text>

        {/* Confirm New Password */}
        <View style={styles.inputCard}>
          <Text style={styles.inputLabel}>Confirm New Password</Text>
          <View style={styles.passwordInputWrapper}>
            <TextInput
              style={styles.passwordInput}
              secureTextEntry={!showConfirm}
              editable={!isSubmitting}
              autoCapitalize="none"
              autoCorrect={false}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Confirm new password"
              placeholderTextColor="#6E6A85"
              maxLength={INPUT_LIMITS.newPassword}
            />
            <TouchableOpacity style={styles.eyeIcon} onPress={() => setShowConfirm(!showConfirm)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={showConfirm ? 'Hide confirm password' : 'Show confirm password'}>
              <Ionicons name={showConfirm ? "eye-off-outline" : "eye-outline"} size={24} color={'#5B4BC4'} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Change Password Button */}
        <TouchableOpacity style={[styles.changePasswordBtn, isSubmitting && { opacity: 0.6 }]} onPress={signInWithEmail} disabled={isSubmitting} accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}>
          <Ionicons name="key-outline" size={22} color="#FFFFFF" style={{ marginRight: 10 }} />
          <Text style={styles.changePasswordText} numberOfLines={1}>{isSubmitting ? 'Changing...' : 'Change Password'}</Text>
        </TouchableOpacity>
      </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    backgroundColor: 'rgba(247, 240, 254, 0.9)',
    borderBottomWidth: 1,
    borderBottomColor: '#E7E0F5',
  },
  backButton: { padding: 8, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  backButtonText: { color: '#5B4BC4', fontSize: 16, fontWeight: '600' },
  headerTitle: { color: '#171233', fontSize: 20, fontWeight: 'bold', flex: 1, textAlign: 'center', paddingHorizontal: 8 },
  refreshButton: { width: 44, height: 44 }, // placeholder to balance layout

  settingContainer: {
    padding: 20,
    flexGrow: 1,
  },
  greetingText: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#171233',
    textAlign: 'center',
    marginBottom: 30,
  },

  inputCard: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 20,
    marginBottom: 20,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  inputLabel: {
    color: '#5B4BC4',
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
  },
  passwordInputWrapper: {
    position: 'relative',
  },
  passwordInput: {
    backgroundColor: '#F7F0FE',
    borderWidth: 1,
    borderColor: '#E7E0F5',
    borderRadius: 24,
    paddingVertical: 16,
    paddingHorizontal: 16,
    fontSize: 16,
    color: '#171233',
    paddingRight: 50,
  },
  eyeIcon: {
    position: 'absolute',
    right: 16,
    top: 16,
  },

  changePasswordBtn: {
    minHeight: 44,
    backgroundColor: '#5B4BC4',
    borderRadius: 28,
    paddingVertical: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  changePasswordText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '600',
  },
});