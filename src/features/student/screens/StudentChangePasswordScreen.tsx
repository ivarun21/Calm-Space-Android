import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { supabase } from '@/lib/supabase';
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

export default function ChangePasswordScreen() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const { session } = useAuth();
  const { data: profile } = useProfile(session?.user.id);

  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitInFlight = useRef(false);

  const email = session?.user?.email;
  const displayName = profile?.id === session?.user.id ? profile?.name?.trim() : '';

  // While the change is in flight, Android back must not leave the
  // screen halfway through.
  useEffect(() => {
    if (!isSubmitting) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [isSubmitting]);

  async function signInWithEmail() {
    if (submitInFlight.current) return;
    if (!email) {
      Alert.alert("Error", "Email not found in session");
      return;
    }

    // Local validation first: never spend a re-auth attempt (or leak
    // whether the current password was right) on a form that is
    // already invalid.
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
      Alert.alert("Error", "New password cannot be the same as the current password.");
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

      setPassword("");
      setNewPassword("");
      setConfirmPassword("");
      if (reencryptFailed) {
        // The password is already changed; warn plainly and log out
        // only after the user has read it.
        Alert.alert('Password changed', REENCRYPT_FAILURE_WARNING, [
          { text: 'OK', onPress: () => { void handleLogout(); } },
        ]);
      } else {
        // Alert, not a toast: logging out right away buried the toast
        // before it could be read. Log out only after OK.
        Alert.alert('Password updated', 'Your password has been changed. You will now be logged out. Please log in again with your new password.', [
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

  // Profile query par screen nahi rokte: form turant khulta
  // hai, naam aate hi bhar jata hai.

  return (
    <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" disabled={isSubmitting} />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Change Password</Text>
        <View style={styles.headerSpacer} />
      </View>

      {/* Main Content */}
      <KeyboardAvoidingView style={{ flex: 1, paddingBottom: keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.welcomeText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{displayName ? `Hello, ${displayName}!` : 'Hello!'}</Text>
        <Text style={styles.warningText}>Please note: as soon as your password is changed, you will be logged out. You will need to log in again with your new password.</Text>

        {/* Current Password */}
        <View style={styles.inputContainer}>
          <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Current Password</Text>
          <View style={styles.passwordWrapper}>
            <TextInput
              style={styles.textInput}
              secureTextEntry={!showCurrentPassword}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter current password"
              placeholderTextColor={'#4B4560'}
              maxLength={INPUT_LIMITS.existingPassword}
            />
            <TouchableOpacity
              style={styles.eyeIcon}
              onPress={() => setShowCurrentPassword(!showCurrentPassword)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel={showCurrentPassword ? 'Hide current password' : 'Show current password'}
            >
              <Ionicons
                name={showCurrentPassword ? "eye-off-outline" : "eye-outline"}
                size={24}
                color={'#5B4BC4'}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* New Password */}
        <View style={styles.inputContainer}>
          <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>New Password</Text>
          <View style={styles.passwordWrapper}>
            <TextInput
              style={styles.textInput}
              secureTextEntry={!showNewPassword}
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="Enter new password"
              placeholderTextColor={'#4B4560'}
              maxLength={INPUT_LIMITS.newPassword}
            />
            <TouchableOpacity
              style={styles.eyeIcon}
              onPress={() => setShowNewPassword(!showNewPassword)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel={showNewPassword ? 'Hide new password' : 'Show new password'}
            >
              <Ionicons
                name={showNewPassword ? "eye-off-outline" : "eye-outline"}
                size={24}
                color={'#5B4BC4'}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Confirm New Password */}
        <View style={styles.inputContainer}>
          <Text style={[styles.inputLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Confirm New Password</Text>
          <View style={styles.passwordWrapper}>
            <TextInput
              style={styles.textInput}
              secureTextEntry={!showConfirmPassword}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Confirm new password"
              placeholderTextColor={'#4B4560'}
              maxLength={INPUT_LIMITS.newPassword}
            />
            <TouchableOpacity
              style={styles.eyeIcon}
              onPress={() => setShowConfirmPassword(!showConfirmPassword)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
            >
              <Ionicons
                name={showConfirmPassword ? "eye-off-outline" : "eye-outline"}
                size={24}
                color={'#5B4BC4'}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Change Password Button */}
        <TouchableOpacity style={[styles.changePasswordBtn, isSubmitting && { opacity: 0.6 }]} onPress={signInWithEmail} disabled={isSubmitting} accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}>
          <Ionicons name="key-outline" size={20} color={'#FFFFFF'} />
          <Text style={[styles.changePasswordText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{isSubmitting ? 'Changing...' : 'Change Password'}</Text>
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
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 16,
    backgroundColor: '#F7F0FE',
    borderBottomWidth: 1,
    borderBottomColor: '#E7E0F5',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 5,
  },
  backButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#F7F0FE',
    borderRadius: 22,
    borderWidth: 2,
    borderColor: '#5B4BC4',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
  },
  backButtonText: { color: '#5B4BC4', fontSize: 16, fontWeight: 'bold' },
  headerTitle: { color: '#171233', fontSize: 24, fontWeight: 'bold', flex: 1, textAlign: 'center' },
  headerSpacer: { width: 80 },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 40, paddingBottom: 24, alignItems: 'center' },
  welcomeText: { color: '#171233', fontSize: 22, fontWeight: 'bold', marginBottom: 16, textAlign: 'center' },
  warningText: { color: '#4B4560', fontSize: 15, lineHeight: 21, marginBottom: 32, textAlign: 'center' },

  inputContainer: { width: '100%', marginBottom: 24 },
  inputLabel: { color: '#171233', fontSize: 16, fontWeight: '600', marginBottom: 8 },

  passwordWrapper: {
    position: 'relative',
  },
  textInput: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    paddingVertical: 14,
    paddingHorizontal: 16,
    fontSize: 16,
    borderWidth: 1,
    borderColor: '#E7E0F5',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    paddingRight: 50, // Make space for eye icon
  },
  eyeIcon: {
    position: 'absolute',
    right: 14,
    top: 14,
    zIndex: 1,
  },

  changePasswordBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#5B4BC4',
    borderRadius: 28,
    paddingVertical: 14,
    paddingHorizontal: 40,
    marginTop: 30,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 8,
  },
  changePasswordText: { color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' },

  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: '#171233', fontSize: 18, fontWeight: '500' },
});