import { Ionicons } from '@expo/vector-icons';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, StatusBar } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import SplashLogo from '@/components/SplashLogo';
import { Colors } from '@/constants/Colors';
import { supabase } from '@/lib/supabase';
import { FACULTY, facultyCourseValue } from '@/constants/courses';
import { checkPhoneExists, checkUsernameExists, checkRegistrationNumberExists } from "@/api/Profile";
import { dobToIso } from "@/lib/accountSettings";
import {
  validateDateOfBirth, validateEmail, validateEnum, validateName,
  validatePhone, validateRegistrationNumber, validateText,
} from '@/lib/validation';
import Toast from 'react-native-toast-message';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS, validateNewPassword } from '@/lib/inputSafety';
import { friendlyErrorMessage } from '@/lib/userError';
import { Alert } from '@/lib/appAlert';
import { facultyProfilePictureIndex } from '@/lib/profilePhotoStorage';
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
  const [username, setUsername] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [course, setCourse] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [courseModalVisible, setCourseModalVisible] = useState(false);
  const [monthModalVisible, setMonthModalVisible] = useState(false);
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

  // for date of birth selection
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedDay, setSelectedDay] = useState('');
  const [selectedYear, setSelectedYear] = useState('');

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

  // Handler for phone input - only allow 10 digits
  const handlePhoneChange = (text: string) => {
    const numbers = text.replace(/[^0-9]/g, '');
    if (numbers.length <= 10) {
      setPhone(numbers);
    }
  };

  // Handler for username - lowercase without spaces
  const handleUsernameChange = (text: string) => {
    const formatted = text.toLowerCase().replace(/\s/g, '');
    setUsername(formatted);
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
    username: string;
    registrationNumber: string;
    course: string;
    phone: string;
    dob: string;
    email: string;
    password: string;
    confirmPassword: string;
    consentAccepted: boolean;
  }) => {
    if (
      !input.name.trim() || !input.username.trim() ||
      !input.course ||
      !input.phone.trim() || !input.dob || !input.email.trim() ||
      !input.password || !input.confirmPassword
    ) {
      Alert.alert("Missing Fields", "All fields are required.");
      return null;
    }

    const nameCheck = validateName(input.name);
    if (!nameCheck.ok) {
      Alert.alert("Invalid Name", nameCheck.error);
      return null;
    }

    const emailCheck = validateEmail(input.email);
    if (!emailCheck.ok) {
      Alert.alert("Invalid Email", "Please enter a valid email address (e.g., name@example.com).");
      return null;
    }

    // Indian mobile: 10 digits starting 6-9 (same rule Settings uses).
    const phoneCheck = validatePhone(input.phone);
    if (!phoneCheck.ok) {
      Alert.alert("Invalid Phone Number", phoneCheck.error);
      return null;
    }

    const usernameCheck = validateText(input.username, {
      label: 'Username',
      maxLength: INPUT_LIMITS.username,
      minLength: 3,
    });
    if (!usernameCheck.ok || !/^[a-z0-9][a-z0-9._]*$/.test(usernameCheck.value)) {
      Alert.alert(
        "Invalid Username",
        "Username must be at least 3 characters and can only contain lowercase letters, numbers, dots and underscores.",
      );
      return null;
    }

    // Registration number is OPTIONAL (Varun, 16 Dec 2026): khaali
    // chhode to account ban jayega. Daale to numeric check hoga;
    // cap the length well inside exact-integer range: a longer digit
    // string would silently lose precision when converted.
    let registrationValue: string | null = null;
    if (input.registrationNumber.trim()) {
      const registrationCheck = validateRegistrationNumber(input.registrationNumber);
      if (
        !registrationCheck.ok ||
        !/^\d{1,15}$/.test(registrationCheck.value) ||
        /^0+$/.test(registrationCheck.value)
      ) {
        Alert.alert("Invalid Registration Number", "Registration number must contain only numbers.");
        return null;
      }
      registrationValue = registrationCheck.value;
    }

    const courseCheck = validateEnum(input.course, Object.keys(FACULTY), 'Course');
    if (!courseCheck.ok) {
      Alert.alert("Invalid Course", "Please select your course or program.");
      return null;
    }

    // Real calendar date, not in the future, age 16-100.
    const dobIso = dobToIso(input.dob);
    if (!dobIso) {
      Alert.alert("Invalid Date", "Please enter a valid date of birth.");
      return null;
    }
    if (dobIso > new Date().toISOString().slice(0, 10)) {
      Alert.alert("Invalid Date", "Date of birth cannot be in the future.");
      return null;
    }
    const dobCheck = validateDateOfBirth(dobIso);
    if (!dobCheck.ok) {
      Alert.alert("Invalid Date", dobCheck.error);
      return null;
    }

    const passwordCheck = validateNewPassword(input.password);
    if (!passwordCheck.ok) {
      Alert.alert("Invalid Password", passwordCheck.error);
      return null;
    }
    if (input.password !== input.confirmPassword) {
      Alert.alert("Passwords do not match", "Please re-enter the same password in both fields.");
      return null;
    }
    if (!input.consentAccepted) {
      Alert.alert("Consent required", "Please accept the Terms of Service and Privacy Policy to register.");
      return null;
    }

    if (await checkPhoneExists(phoneCheck.value)) {
      Alert.alert("Phone number taken", "This phone number is already registered. Try signing in instead.");
      return null;
    }
    if (await checkUsernameExists(usernameCheck.value)) {
      Alert.alert("Username taken", "Username is already taken. Try another one.");
      return null;
    }
    if (registrationValue && await checkRegistrationNumberExists(registrationValue)) {
      Alert.alert("Registration Number taken", "Registration number is already taken.");
      return null;
    }

    return {
      name: nameCheck.value,
      username: usernameCheck.value,
      registrationNumber: registrationValue,
      course: courseCheck.value,
      phone: phoneCheck.value,
      dobIso: dobCheck.value,
      email: emailCheck.value,
    };
  };

  async function signUpWithEmail() {
    // Double-tap guard first, before any await: validation below does
    // network checks, so claiming the slot only after it would let a
    // second tap start a parallel registration.
    if (registrationRequestInFlight.current) return;
    registrationRequestInFlight.current = true;
    setLoading(true);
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
        name,
        username,
        registrationNumber,
        course,
        phone,
        dob,
        email,
        password,
        confirmPassword,
        consentAccepted
      });
      if (!validated) return;

      logger.info('Attempting registration for email:', { email: validated.email });

      // Step 1: Sign up the user with all profile data in metadata
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email: validated.email,
        password,
        options: {
          data: {
            username: validated.username,
            name: validated.name,
            registration_number: validated.registrationNumber ?? undefined,
            phone_number: validated.phone,
            course: facultyCourseValue(validated.course),
            date_of_birth: validated.dobIso,
            type: "STUDENT",
          },
        }
      });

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
        username: validated.username,
        type: 'STUDENT',
        registration_number: validated.registrationNumber ? Number(validated.registrationNumber) : null,
        phone_number: Number(validated.phone),
        course: facultyCourseValue(validated.course),
        date_of_birth: validated.dobIso,
        // Naya profile: faculty ke hisaab se photo (Engineering -> engineer),
        // baad mein Settings se badal sakte hain.
        profile_picture_index: facultyProfilePictureIndex(validated.course),
      };
      let profileSaved = false;
      for (let attempt = 0; attempt < 2 && !profileSaved; attempt++) {
        try {
          const { error: profileError } = await supabase.from('profiles').upsert(
            profilePayload,
            // Update on conflict: repairs a minimal profile row the
            // signup trigger may have saved when a field clashed.
            { onConflict: 'id' },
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

      if (!profileSaved) {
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

      // Navigate to home - AuthProvider will also handle this via session change
      router.replace('/student/student-home');

    } catch (err: any) {
      logger.error('Registration logic exception', err);
      Alert.alert("Error", "An unexpected error occurred. Please check your connection.");
    } finally {
      registrationRequestInFlight.current = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    if (selectedMonth && selectedDay && selectedYear) {
      const day = selectedDay.padStart(2, '0');
      const month = selectedMonth.toString().padStart(2, '0');
      const formatted = `${day}/${month}/${selectedYear}`;
      setDob(formatted);
    } else {
      setDob(''); // clear if incomplete
    }
  }, [selectedMonth, selectedDay, selectedYear]);


  return (
    <LinearGradient colors={['#FCFAFF', '#F6EAFE', '#F4ECFB']} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.container}>
      <KeyboardAvoidingView style={[styles.flex1, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} style={styles.flex1} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={[styles.scrollContainer, { paddingBottom: scrollPaddingAboveKeyboard(30, keyboardInset) }]}>
            <View style={styles.logoWrap}><SplashLogo size={150} /></View>
            <Text style={styles.title}>Start Your Journey</Text>

            <Text style={styles.label}>Full Name</Text>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.input} value={name} onChangeText={handleNameChange} placeholder="e.g. Alex Smith" placeholderTextColor="#9AA0A6" autoCapitalize="words" maxLength={INPUT_LIMITS.name} accessibilityLabel="Full Name" />

            <Text style={styles.label}>Email-Id</Text>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.input} value={email} onChangeText={handleEmailChange} placeholder="e.g.@example.com" placeholderTextColor="#9AA0A6" keyboardType="email-address" autoCapitalize="none" maxLength={INPUT_LIMITS.email} accessibilityLabel="Email-Id" />

            <Text style={styles.label}>Registration No. (Optional)</Text>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.input} value={registrationNumber} onChangeText={handleRegistrationChange} placeholder="@registration no." placeholderTextColor="#9AA0A6" keyboardType="numeric" maxLength={INPUT_LIMITS.registrationNumber} accessibilityLabel="Registration number, optional" />

            <Text style={styles.label}>Username</Text>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.input} value={username} onChangeText={handleUsernameChange} placeholder="Choose a username" placeholderTextColor="#9AA0A6" autoCapitalize="none" maxLength={INPUT_LIMITS.username} accessibilityLabel="Username" />

            <Text style={styles.label}>Phone Number</Text>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.input} value={phone} onChangeText={handlePhoneChange} placeholder="10-digit phone number" placeholderTextColor="#9AA0A6" keyboardType="phone-pad" maxLength={10} accessibilityLabel="Phone Number" />

            <Text style={styles.label}>Faculty / Course</Text>
            <TouchableOpacity onPress={() => setCourseModalVisible(true)} style={styles.selectButton} accessibilityRole="button" accessibilityLabel="Select faculty or course">
              <Text style={[styles.inputText, { color: course ? '#111111' : '#9AA0A6' }]} numberOfLines={1}>{course ? (FACULTY[course as keyof typeof FACULTY] ?? course.replace(/_/g, ' ')) : 'Select your faculty'}</Text>
              <Ionicons name="chevron-down" size={20} color="#8A8F98" />
            </TouchableOpacity>

            <Text style={styles.label}>Date of Birth</Text>
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 22 }}>
              <View style={{ flex: 2 }}>
                <TouchableOpacity onPress={() => setMonthModalVisible(true)} style={[styles.selectButton, { marginBottom: 0 }]} accessibilityRole="button" accessibilityLabel="Select birth month">
                  <Text style={[styles.inputText, { color: selectedMonth ? '#111111' : '#9AA0A6' }]} numberOfLines={1}>{selectedMonth ? `${selectedMonth.padStart(2, '0')} - ${new Date(2000, Number(selectedMonth) - 1, 1).toLocaleString('default', { month: 'long' })}` : 'Month'}</Text>
                  <Ionicons name="chevron-down" size={20} color="#8A8F98" />
                </TouchableOpacity>
              </View>
              <View style={{ flex: 1 }}>
                <TextInput onFocus={scrollFocusedIntoView} style={styles.dobInput} placeholder="Day" placeholderTextColor="#9AA0A6" value={selectedDay} onChangeText={(text) => setSelectedDay(text.replace(/[^0-9]/g, '').slice(0, 2))} keyboardType="numeric" maxLength={2} accessibilityLabel="Birth day" />
              </View>
              <View style={{ flex: 1.5 }}>
                <TextInput onFocus={scrollFocusedIntoView} style={styles.dobInput} placeholder="Year" placeholderTextColor="#9AA0A6" value={selectedYear} onChangeText={(text) => setSelectedYear(text.replace(/[^0-9]/g, '').slice(0, 4))} keyboardType="numeric" maxLength={4} accessibilityLabel="Birth year" />
              </View>
            </View>

            <Text style={styles.label}>Password</Text>
            <View style={styles.passwordWrapper}>
              <TextInput onFocus={scrollFocusedIntoView} style={styles.passwordInput} value={password} onChangeText={setPassword} placeholder="••••••••" placeholderTextColor="#9AA0A6" secureTextEntry={!passwordVisible} maxLength={INPUT_LIMITS.newPassword} accessibilityLabel="Password" />
              <TouchableOpacity onPress={() => setPasswordVisible(!passwordVisible)} style={styles.passwordToggle} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}>
                <Ionicons name={passwordVisible ? 'eye' : 'eye-off'} size={22} color="#8A8F98" />
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Confirm Password</Text>
            <TextInput onFocus={scrollFocusedIntoView} style={styles.input} value={confirmPassword} onChangeText={setConfirmPassword} placeholder="Re-enter your password" placeholderTextColor="#9AA0A6" secureTextEntry={!passwordVisible} maxLength={INPUT_LIMITS.newPassword} accessibilityLabel="Confirm password" />

            <View style={styles.consentRow}>
              <TouchableOpacity onPress={() => setConsentAccepted((v) => !v)} accessibilityRole="checkbox" accessibilityLabel="Accept Terms and Privacy Policy" accessibilityState={{ checked: consentAccepted }} style={[styles.checkbox, consentAccepted && styles.checkboxChecked]}>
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
            <MedicalDisclaimer />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Course Modal */}
      <Modal visible={courseModalVisible} transparent={true} animationType="slide" onRequestClose={() => setCourseModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Faculty</Text>
              <TouchableOpacity onPress={() => setCourseModalVisible(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Close faculty selection">
                <Ionicons name="close" size={28} color={Colors.primary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: '100%' }}>
              {Object.entries(FACULTY).map(([key, facultyName], index) => (
                <TouchableOpacity
                  key={key}
                  onPress={() => {
                    setCourse(key);
                    setCourseModalVisible(false);
                  }}
                  style={[styles.courseItem, course === key && { backgroundColor: Colors.accentLight }]}
                >
                  <Text style={[styles.courseText, course === key && { color: Colors.primary, fontWeight: 'bold' }]}>
                    {index + 1}. {facultyName}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Month Modal */}
      <Modal visible={monthModalVisible} transparent={true} animationType="slide" onRequestClose={() => setMonthModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Month</Text>
              <TouchableOpacity onPress={() => setMonthModalVisible(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Close month selection">
                <Ionicons name="close" size={28} color={Colors.primary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: '100%' }}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                <TouchableOpacity
                  key={month}
                  onPress={() => {
                    setSelectedMonth(String(month));
                    setMonthModalVisible(false);
                  }}
                  style={[styles.courseItem, selectedMonth === String(month) && { backgroundColor: Colors.accentLight }]}
                >
                  <Text style={[styles.courseText, selectedMonth === String(month) && { color: Colors.primary, fontWeight: 'bold' }]}>
                    {String(month).padStart(2, '0')} - {new Date(2000, month - 1, 1).toLocaleString('default', { month: 'long' })}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex1: { flex: 1 },
  scrollContainer: { paddingHorizontal: 34, paddingTop: HEADER_TOP_PADDING, paddingBottom: 28, maxWidth: 520, width: '100%', alignSelf: 'center' },
  logoWrap: { alignItems: 'center', marginBottom: 24 },
  title: { textAlign: 'center', fontSize: 32, fontWeight: '800', color: '#111111', marginBottom: 40, letterSpacing: 0.2 },
  label: { fontSize: 15, color: '#111111', marginBottom: 8, fontWeight: '500' },
  input: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 22, paddingVertical: 17, fontSize: 16, marginBottom: 22, color: '#111111', borderWidth: 1, borderColor: '#F0E6F7' },
  selectButton: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 22, paddingVertical: 17, marginBottom: 22, borderWidth: 1, borderColor: '#F0E6F7', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  inputText: { fontSize: 16, flex: 1 },
  dobInput: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 14, paddingVertical: 17, fontSize: 16, textAlign: 'center', color: '#111111', borderWidth: 1, borderColor: '#F0E6F7' },
  passwordWrapper: { position: 'relative', marginBottom: 22 },
  passwordInput: { backgroundColor: '#FFFFFF', borderRadius: 28, paddingHorizontal: 22, paddingVertical: 17, paddingRight: 52, fontSize: 16, color: '#111111', borderWidth: 1, borderColor: '#F0E6F7' },
  passwordToggle: { position: 'absolute', right: 18, top: 15, padding: 4 },
  consentRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 22 },
  checkbox: { width: 24, height: 24, borderWidth: 1.5, borderColor: '#D8CBE8', borderRadius: 6, alignItems: 'center', justifyContent: 'center', marginRight: 10, backgroundColor: '#FFFFFF' },
  checkboxChecked: { backgroundColor: '#7452C2', borderColor: '#7452C2' },
  consentText: { flex: 1, color: '#6B7280', fontSize: 14, lineHeight: 20 },
  consentLink: { color: '#111111', textDecorationLine: 'underline' },
  registerButton: { backgroundColor: '#49556B', paddingVertical: 18, borderRadius: 32, width: '100%', alignItems: 'center', justifyContent: 'center', minHeight: 58 },
  registerButtonText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  registerButtonDisabled: { opacity: 0.6 },
  loginRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 28 },
  loginText: { color: '#111111', fontSize: 15 },
  loginLink: { color: '#2563EB', fontSize: 15, fontWeight: '700' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' },
  modalContainer: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '70%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderBottomColor: '#E6DEF2' },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: Colors.primary },
  courseItem: { padding: 16, borderBottomWidth: 1, borderBottomColor: '#FBF8FE', backgroundColor: '#FFFFFF' },
  courseText: { fontSize: 16, color: '#35215E' },
});
