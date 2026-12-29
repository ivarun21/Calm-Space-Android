import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BackHandler, KeyboardAvoidingView, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors } from '@/constants/Colors';
import { supabase } from '@/lib/supabase';
import { withNetworkTimeout } from '@/lib/networkTimeout';
import { profileDetailsComplete, profileDetailsState } from '@/lib/profileDetailsGate';
import { validateDateOfBirth, validatePhone } from '@/lib/validation';
import { legacyProfilePatch } from '@/lib/legacyProfileNormalize';
import { DateField } from '@/components/DateField';
import {
  checkPhoneExists, checkRegistrationNumberExists, useUpdateProfileDetails,
} from '@/api/Profile';
import { useKeyboardSafeScroll } from '@/lib/useComposerPadding';
import { topSafePadding } from '@/lib/topSafePadding';
import { useRouter } from 'expo-router';

type Mode = 'checking' | 'clear' | 'update';

// Login ke baad ka order (Varun, 23 Dec 2026): pehle Security
// PIN page, phir ye profile update page, phir home. PIN gate
// iske upar rehta hai, isliye order hamesha yahi dikhta hai.
// Registration number, phone number ya date of birth missing
// ho to bina update kiye aage nahi badh sakte, kyunki bina
// inke Forgot Password ho hi nahi sakta. Registration number
// mein phone number pada ho to woh bhi missing maana jata
// hai, aur galat format wala saved phone/DOB/registration bhi
// (Batch 4): page dobara khulega, sahi karke hi aage badhega.
// Teeno sahi bhare hon to koi extra screen nahi aati. Sign
// out yahan nahi hai, woh sirf Settings mein hai.
export default function ProfileDetailsGate({ userId, active = true, onClearChange }: {
  userId: string;
  // active false = check peeche chalao, page PIN ke baad hi dikhao.
  active?: boolean;
  // Details confirm ho jayein tabhi Home ke baad mood khulega.
  onClearChange?: (clear: boolean) => void;
}) {
  const [mode, setMode] = useState<Mode>('checking');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [savedRegistration, setSavedRegistration] = useState('');
  const [savedPhone, setSavedPhone] = useState('');
  const [savedDateOfBirth, setSavedDateOfBirth] = useState('');
  // Sirf missing/galat field hi maango (Varun, 28 Dec 2026):
  // jo database mein sahi pada hai woh dobara nahi bharna.
  const [missing, setMissing] = useState({
    registration: true, phone: true, dateOfBirth: true,
  });
  const legacyPatchRef = useRef<ReturnType<typeof legacyProfilePatch>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { mutateAsync: updateDetailsMutate } = useUpdateProfileDetails();
  const router = useRouter();
  const { keyboardInset, scrollRef, onScroll, scrollFocusedIntoView } = useKeyboardSafeScroll();
  // v4: purani details normalize karke ek baar save hoti hain,
  // isliye purana cached clear nahi chalega — har purana user
  // ek baar fresh check se guzrega, phir gate dobara nahi.
  const completeKey = `calm.profileDetailsComplete.v6.${userId}`;
  const onClearChangeRef = useRef(onClearChange);
  useLayoutEffect(() => { onClearChangeRef.current = onClearChange; });
  useEffect(() => {
    onClearChangeRef.current?.(active && mode === 'clear');
  }, [active, mode]);
  useEffect(() => () => { onClearChangeRef.current?.(false); }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      // Pehle se confirm hai ki dono bhare hain to home mat roko,
      // fresh check peeche chalega aur kuch missing nikla to
      // page tab aa jayega.
      const cached = await AsyncStorage.getItem(completeKey).catch(() => null);
      if (!alive) return;
      const cachedClear = cached === '1';
      if (cachedClear) setMode('clear');
      let waitMs = 1000;
      let attempts = 0;
      while (alive) {
        try {
          const { data, error: fetchError } = await withNetworkTimeout(
            supabase.from('profiles')
              .select('id, name, username, type, registration_number, course, phone_number, date_of_birth, email, profile_picture_index, bio')
              .eq('id', userId).maybeSingle(),
            8000, 'Profile details check',
          );
          if (!alive) return;
          if (fetchError || !data) throw new Error('Profile details pending');
          const state = profileDetailsState(data);
          if (!state.missingRegistration && !state.missingPhone && !state.missingDateOfBirth) {
            // Purani details database mein hain, bas format purana
            // hai: ek baar sahi format mein save kar do, phir ye
            // gate hamesha ke liye band (Varun, 28 Dec 2026).
            // Purana user naye user jaisa: phone/reg/DOB ke saath
            // username/faculty bhi naye format mein peeche save.
            // Details complete hain, isliye save ka intezaar kabhi
            // nahi — fail ho tab bhi gate band, data delete nahi.
            const legacyPatch = legacyProfilePatch(data);
            if (state.needsNormalizationSave) {
              void withNetworkTimeout(updateDetailsMutate({
                id: userId,
                registrationNumber: state.registrationNumber,
                phoneNumber: state.phoneNumber,
                dateOfBirth: state.dateOfBirth,
              }), 12000, 'Profile details save').catch(() => null);
            }
            // Username/faculty alag peeche: clash ho to bhi baaki
            // normalize aur gate dono nahi rukenge.
            const defaultsPatch = {
              ...(legacyPatch.username ? { username: legacyPatch.username } : {}),
              ...(legacyPatch.course ? { course: legacyPatch.course } : {}),
            };
            if (Object.keys(defaultsPatch).length) {
              void withNetworkTimeout(updateDetailsMutate({
                id: userId, ...defaultsPatch,
              }), 12000, 'Profile defaults save').catch(() => null);
            }
            void AsyncStorage.setItem(completeKey, '1').catch(() => null);
            setMode('clear');
            return;
          }
          void AsyncStorage.removeItem(completeKey).catch(() => null);
          // Saved phone +91 ke saath pada ho to normalized wala
          // hi asal hai: prefill aur duplicate-check dono usi se,
          // warna apna hi number "dusre account ka" lagega.
          const savedPhoneCheck = validatePhone(state.phoneNumber);
          const savedPhoneValue = savedPhoneCheck.ok
            ? savedPhoneCheck.value : state.phoneNumber;
          legacyPatchRef.current = legacyProfilePatch(data);
          setSavedRegistration(state.registrationNumber);
          setSavedPhone(savedPhoneValue);
          setSavedDateOfBirth(state.dateOfBirth);
          setMissing({
            registration: state.missingRegistration,
            phone: state.missingPhone,
            dateOfBirth: state.missingDateOfBirth,
          });
          setRegistrationNumber(state.registrationNumber);
          setPhoneNumber(savedPhoneValue);
          // Database YYYY-MM-DD rakhta hai, calendar box DD/MM/YYYY.
          setDateOfBirth(state.dateOfBirth
            ? state.dateOfBirth.split('-').reverse().join('/') : '');
          setMode('update');
          return;
        } catch {
          if (!alive) return;
          attempts += 1;
          // Check baar-baar fail ho to khaali screen par kabhi
          // mat atko: form khol do taaki details daalkar aage
          // badh sake. Pehle se clear cached ho to home band
          // nahi hoga, check peeche chalta rahega.
          if (!cachedClear && attempts >= 3) {
            setMissing({ registration: true, phone: true, dateOfBirth: true });
            setError('Your saved details could not be checked. Please enter them once and tap Save and Continue.');
            setMode('update');
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          waitMs = Math.min(waitMs * 2, 15000);
        }
      }
    })();
    return () => { alive = false; };
  }, [userId, completeKey, updateDetailsMutate]);

  // Back dabane par gate bypass nahi hota.
  useEffect(() => {
    if (!active || mode === 'clear') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [mode, active]);

  if (!active || mode === 'clear') return null;
  if (mode === 'checking') return <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 80, elevation: 24, backgroundColor: '#F1E7FA' }} />;

  const submit = async () => {
    if (busy) return;
    // Jo field sahi saved hai woh screen par aaya hi nahi:
    // uski database wali value hi final hai.
    const reg = (missing.registration ? registrationNumber : savedRegistration)
      .replace(/[\s-]/g, '');
    if (!/^\d+$/.test(reg) || !Number.isSafeInteger(Number(reg)) || Number(reg) === 0) {
      setError('Please enter your correct registration number.');
      return;
    }
    // Registration number 2 se start hota hai (Varun, 25 Dec 2026).
    // Pehle se saved 9-start wala (Admin/Test One) bina badle
    // chalega; naya/badla hua, ya galat saved wala bina sudhaare,
    // 2 se start na ho to galat hai.
    if (!reg.startsWith('2') && reg !== savedRegistration) {
      setError('Wrong registration_number');
      return;
    }
    const phoneCheck = validatePhone(missing.phone ? phoneNumber : savedPhone);
    if (!phoneCheck.ok) {
      setError('Enter a valid 10-digit mobile number starting with 6-9.');
      return;
    }
    if (reg === phoneCheck.value) {
      setError('Registration number cannot be your phone number. Please enter your correct registration number.');
      return;
    }
    const dobIso = missing.dateOfBirth
      ? dateOfBirth.split('/').reverse().join('-') : savedDateOfBirth;
    const dobCheck = validateDateOfBirth(dobIso);
    // Pehle se saved sahi DOB umar-jaanch par dobara nahi atkegi.
    if (!dobCheck.ok && missing.dateOfBirth) {
      setError('Please select your correct date of birth.');
      return;
    }
    const dobValue = dobCheck.ok ? dobCheck.value : dobIso;
    setBusy(true);
    setError(null);
    try {
      // Duplicate check sirf pehle bataane ke liye hai: check
      // fail/timeout ho to save nahi rukega, database ka unique
      // niyam asal faisla karega aur error saaf dikhega.
      // Check apne hi saved number ko bhi "hai" bol sakta hai,
      // isliye uspar rukna hi stuck hone ki wajah tha. Asal
      // save hi faisla karega: apna number chalega, dusre ka
      // database saaf error dega.
      try {
        if (reg !== savedRegistration) await checkRegistrationNumberExists(reg);
        if (phoneCheck.value !== savedPhone) await checkPhoneExists(phoneCheck.value);
      } catch { /* save aage badhega */ }
      // Sirf badla hua field bhejo: bina badle registration
      // dobara bhejne se linked record/trigger save rok sakta hai.
      const legacyDefaults = legacyPatchRef.current;
      const patch: Parameters<typeof updateDetailsMutate>[0] = { id: userId };
      if (reg !== savedRegistration) patch.registrationNumber = reg;
      if (phoneCheck.value !== savedPhone) patch.phoneNumber = phoneCheck.value;
      if (dobValue !== savedDateOfBirth) patch.dateOfBirth = dobValue;
      let updated: unknown = null;
      if (Object.keys(patch).length > 1) {
        updated = await withNetworkTimeout(
          updateDetailsMutate(patch), 15000, 'Profile details save',
        );
      }
      // Save ke baad database se wapas padhkar pakka karo.
      if (!profileDetailsComplete(updated as never)) {
        const { data: fresh } = await withNetworkTimeout(
          supabase.from('profiles')
            .select('id, name, username, type, registration_number, course, phone_number, date_of_birth, email, profile_picture_index, bio')
            .eq('id', userId).maybeSingle(),
          8000, 'Profile details check',
        );
        updated = fresh;
      }
      if (!profileDetailsComplete(updated as never)) {
        setError('Your details could not be saved. Please check them and try again.');
        return;
      }
      void AsyncStorage.setItem(completeKey, '1').catch(() => null);
      setMode('clear');
      const defaultsPatch = {
        ...(legacyDefaults.username ? { username: legacyDefaults.username } : {}),
        ...(legacyDefaults.course ? { course: legacyDefaults.course } : {}),
      };
      if (Object.keys(defaultsPatch).length) {
        void updateDetailsMutate({ id: userId, ...defaultsPatch }).catch(() => null);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      // Saaf error: connection sirf tab bolo jab sach mein
      // network/timeout ho, warna asal wajah field ke saath.
      setError(/already used|already taken|could not be saved\. Please check|linked to your old records|session has expired/i.test(message)
        ? message
        : /foreign key|violates|linked/i.test(message)
          ? 'This registration number is linked to your old records and could not be changed. Please contact the support team.'
          : /timeout|network|fetch|connection/i.test(message)
            ? 'Your details could not be saved. Please check your connection and try again.'
            : 'Your details could not be saved. Please check them and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.overlay}>
      <LinearGradient
        colors={Colors.backgroundGradient}
        locations={Colors.backgroundGradientLocations}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={styles.container}
      >
        <KeyboardAvoidingView
          style={[styles.keyboard, { paddingBottom: keyboardInset }]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            ref={scrollRef}
            onScroll={onScroll}
            scrollEventThrottle={16}
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Update Your Profile</Text>
            <Text style={styles.subtitle}>
              Please add your {[
                missing.registration && 'registration number',
                missing.phone && 'phone number',
                missing.dateOfBirth && 'date of birth',
              ].filter(Boolean).join(', ')}. {missing.registration || missing.phone || missing.dateOfBirth
                ? 'These are needed if you ever forget your password.' : ''}
            </Text>
            {missing.registration && <>
            <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Registration No.</Text>
            <TextInput
              style={styles.input}
              placeholder="Registration number"
              placeholderTextColor="#6E6A85"
              value={registrationNumber}
              onChangeText={setRegistrationNumber}
              keyboardType="number-pad"
              maxLength={20}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Registration No."
              onFocus={scrollFocusedIntoView}
            />
            </>}
            {missing.phone && <>
            <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Phone Number</Text>
            <TextInput
              style={styles.input}
              placeholder="Phone number"
              placeholderTextColor="#6E6A85"
              value={phoneNumber}
              onChangeText={setPhoneNumber}
              keyboardType="phone-pad"
              maxLength={16}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Phone Number"
              onFocus={scrollFocusedIntoView}
            />
            </>}
            {missing.dateOfBirth && <>
            <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Date of Birth</Text>
            <DateField label="Date of Birth" value={dateOfBirth}
              onChange={setDateOfBirth} format="DD/MM/YYYY"
              placeholder="DD/MM/YYYY" initialYearsAgo={20} />
            </>}
            {!!error && <Text style={styles.error}>{error}</Text>}
            <TouchableOpacity
              style={[styles.button, busy && { opacity: 0.6 }]}
              onPress={() => { void submit(); }}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Save and Continue"
              accessibilityState={{ disabled: busy, busy }}
            >
              
              <Text style={[styles.buttonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{busy ? 'Saving...' : 'Save and Continue'}</Text>
            </TouchableOpacity>
            {/* Atak jaye to yahin se Help panel khulega aur message
                seedha support team (Admin) ko jayega (Varun, 29 Dec
                2026). Wapas aane par ye page waisa hi milega. */}
            <TouchableOpacity
              style={styles.helpButton}
              onPress={() => router.push('/help' as never)}
              accessibilityRole="button"
              accessibilityLabel="Need Help?"
            >
              <Text style={[styles.helpButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Need Help?</Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    zIndex: 80, elevation: 24, backgroundColor: '#F1E7FA',
  },
  container: { flex: 1 },
  keyboard: { flex: 1 },
  scroll: {
    flexGrow: 1, justifyContent: 'center', paddingHorizontal: 34,
    paddingTop: topSafePadding(60, 36), paddingBottom: 28, maxWidth: 520, width: '100%',
    alignSelf: 'center',
  },
  title: {
    textAlign: 'center', fontSize: 28, fontWeight: '800',
    color: '#171233', marginBottom: 14,
  },
  subtitle: {
    textAlign: 'center', fontSize: 15, color: '#4B4560',
    lineHeight: 21, marginBottom: 18,
  },
  label: { fontSize: 15, color: '#171233', marginBottom: 8, fontWeight: '500' },
  input: {
    backgroundColor: '#F7F0FE', borderRadius: 28, paddingHorizontal: 22,
    paddingVertical: 17, fontSize: 16, marginBottom: 20, color: '#171233',
    borderWidth: 1, borderColor: '#E7E0F5',
  },
  button: {
    backgroundColor: '#5B4BC4', paddingVertical: 18, borderRadius: 32,
    width: '100%', alignItems: 'center', justifyContent: 'center',
    flexDirection: 'row', gap: 8, marginTop: 6, minHeight: 58,
  },
  buttonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  helpButton: {
    width: '100%', alignItems: 'center', justifyContent: 'center',
    minHeight: 52, marginTop: 10, borderRadius: 32,
    backgroundColor: '#EFE9FB', borderWidth: 1, borderColor: '#D9CEF2',
  },
  helpButtonText: { color: '#5B4BC4', fontSize: 16, fontWeight: '700' },
  error: { color: '#B3261E', fontSize: 14, lineHeight: 20, marginBottom: 14, textAlign: 'center' },
});
