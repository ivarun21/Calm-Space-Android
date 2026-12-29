// Profile edit, SOS/help, data export. Blocked users ab
// BlockedUsersSection me hai, Logout ke upar.
import { recordAudit } from '@/lib/integrity';
import { useRef, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { checkPhoneExists, checkUsernameExists, useUpdateBio, useUpdateProfileDetails } from '@/api/Profile';
import { FACULTY, facultyCourseValue, facultyLabel } from '@/constants/courses';
import { dobToIso , normalizePhone } from '@/lib/accountSettings';
import { validateDateOfBirth , validatePhone, validateText } from '@/lib/validation';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { exportMyData } from '@/lib/dataExport';
import type { Profile } from '@/types/Profile';
import { Alert } from '@/lib/appAlert';
import { isAdminAccountEmail } from '@/lib/adminRoleSwitch';
import { AdminRoleSwitchSection } from '@/components/settings/AdminRoleSwitchSection';
import { DateField } from '@/components/DateField';
import { normalizeLegacyDob, normalizeLegacyPhone, normalizeLegacyUsername } from '@/lib/legacyProfileNormalize';

const inputStyle = {
  borderWidth: 1, borderColor: '#E7E0F5', borderRadius: 28, paddingHorizontal: 16,
  minHeight: 56, color: '#171233', backgroundColor: '#F7F0FE', marginBottom: 10,
} as const;
const labelStyle = { color: '#171233', fontWeight: '600' as const, marginBottom: 6 };
const buttonStyle = {
  backgroundColor: '#5B4BC4', borderRadius: 28, minHeight: 56,
  alignItems: 'center' as const, justifyContent: 'center' as const, marginBottom: 16, paddingHorizontal: 12,
};

function facultyKeyFor(profile: Profile | null): string {
  const label = profile ? facultyLabel(profile.course) : null;
  if (!label) return '';
  return Object.keys(FACULTY).find(
    (k) => FACULTY[k as keyof typeof FACULTY] === label) ?? '';
}

function dobForForm(profile: Profile | null): string {
  const iso = normalizeLegacyDob(profile?.date_of_birth);
  return iso ? iso.split('-').reverse().join('/') : '';
}

export function AccountSettingsSection({ profile, userId, section = 'all', hideHelpSos = false, lockedDetails = false, hideRoleSwitch = false, onSaved }: { profile: Profile | null; userId: string | null; section?: 'all' | 'edit' | 'prefs'; hideHelpSos?: boolean; lockedDetails?: boolean; hideRoleSwitch?: boolean; onSaved?: () => void | Promise<void> }) {
  const router = useRouter();
  // SOS Settings ke andar (Varun): helplines/location flow same route.
  const sosRoute = profile?.type === 'ADMIN' ? '/admin/location' : profile?.type === 'EXPERT' ? '/expert/emergency' : '/student/emergency';
  const updateDetails = useUpdateProfileDetails();
  const updateBio = useUpdateBio();
  const [phone, setPhone] = useState(
    () => normalizeLegacyPhone(profile?.phone_number));
  const [username, setUsername] = useState(() => normalizeLegacyUsername(profile?.username, profile?.id));
  const [faculty, setFaculty] = useState(() => facultyKeyFor(profile));
  const [showFaculty, setShowFaculty] = useState(false);
  const [dob, setDob] = useState(() => dobForForm(profile));
  const [bio, setBio] = useState(() => profile?.bio ?? '');
  const [busy, setBusy] = useState(false);
  const saveInFlight = useRef(false);

  // Profile ke ye fields badle (naya account, ya server se taaza
  // copy) to form unhi se bharo; user ki typing tab tak nahi
  // mit ti jab tak asal field na badle.
  const detailsKey = JSON.stringify([
    profile?.id, profile?.phone_number, profile?.username,
    profile?.course, profile?.date_of_birth,
  ]);
  const [prevDetailsKey, setPrevDetailsKey] = useState(detailsKey);
  if (prevDetailsKey !== detailsKey) {
    setPrevDetailsKey(detailsKey);
    if (profile) {
      setPhone(normalizeLegacyPhone(profile.phone_number));
      setUsername(normalizeLegacyUsername(profile.username, profile.id));
      setFaculty(facultyKeyFor(profile));
      setDob(dobForForm(profile));
    }
  }
  const bioKey = JSON.stringify([profile?.id, profile?.bio]);
  const [prevBioKey, setPrevBioKey] = useState(bioKey);
  if (prevBioKey !== bioKey) {
    setPrevBioKey(bioKey);
    if (profile) setBio(profile.bio ?? '');
  }

  if (!userId || !profile) return null;
  // Admin account ki details permanent: role switch karke bhi app se edit nahi.
  const detailsLocked = lockedDetails || isAdminAccountEmail(profile.email);

  const saveDetails = async () => {
    // Admin details permanent hain (Varun, 26 Dec): app se edit nahi.
    if (detailsLocked) return;
    // Claim the save slot before any await: the username/phone
    // checks below are network calls, and setting busy only after
    // them let a double-tap start two parallel saves.
    if (busy || saveInFlight.current) return;
    saveInFlight.current = true;
    setBusy(true);
    try {
      const isAdmin = isAdminAccountEmail(profile.email);
      const bioCheck = validateText(bio, { label: 'Bio', maxLength: 300, required: false });
      const bioChanged = bio.trim() !== (profile.bio ?? '').trim();
      const patch: { id: string; phoneNumber?: string; username?: string; course?: string; dateOfBirth?: string } = { id: userId };
      const problems: string[] = [];

      // An invalid bio is reported, never silently skipped under a
      // "Saved" message.
      if (bioChanged && !bioCheck.ok) problems.push(bioCheck.error);

      const cleanUsername = username.trim().toLowerCase().replace(/\s/g, '');
      const ownUsername = normalizeLegacyUsername(profile.username, profile.id);
      if (!isAdmin && cleanUsername !== ownUsername) {
        if (cleanUsername.length < 3 || cleanUsername.length > INPUT_LIMITS.username || !/^[a-z0-9][a-z0-9._]*$/.test(cleanUsername)) {
          problems.push('Username must be at least 3 characters with lowercase letters, numbers, dots or underscores.');
        } else {
          try {
            if (await checkUsernameExists(cleanUsername)) {
              problems.push('This username is already taken. Please choose another one.');
            } else patch.username = cleanUsername;
          } catch {
            problems.push('We could not verify the username. Please check your connection and try again.');
          }
        }
      } else if (!isAdmin && cleanUsername && cleanUsername !== (profile.username ?? '')) {
        // Same username, only the case differs: normalize it instead
        // of reporting the user's own username as taken.
        patch.username = cleanUsername;
      }
      const existingPhone = normalizePhone(String(profile.phone_number ?? ''));
      if (phone.trim() && normalizePhone(phone) !== existingPhone) {
        const phoneCheck = validatePhone(phone);
        if (!phoneCheck.ok) problems.push('Enter a valid 10-digit mobile number starting with 6-9.');
        else {
          try {
            if (await checkPhoneExists(phoneCheck.value)) problems.push('This phone number is already used by another account.');
            else patch.phoneNumber = phoneCheck.value;
          } catch {
            problems.push('We could not verify the phone number. Please check your connection and try again.');
          }
        }
      }
      const currentFacultyLabel = facultyLabel(profile.course);
      if (faculty && FACULTY[faculty as keyof typeof FACULTY] !== currentFacultyLabel) {
        patch.course = facultyCourseValue(faculty);
      }
      const rawDob = normalizeLegacyDob(profile.date_of_birth);
      if (dob.trim()) {
        const iso = dobToIso(dob.trim());
        if (!iso || iso > new Date().toISOString().slice(0, 10)) problems.push('Please pick your correct date of birth from the calendar.');
        else {
          const dobCheck = validateDateOfBirth(iso);
          if (!dobCheck.ok) problems.push(dobCheck.error);
          else if (iso !== rawDob) patch.dateOfBirth = iso;
        }
      }
      const detailsChanged = Object.keys(patch).length > 1;
      const bioSavable = bioChanged && bioCheck.ok;
      if (!detailsChanged && !bioSavable) {
        if (!problems.length && onSaved) await onSaved();
        else Alert.alert(problems.length ? 'Check details' : 'No changes', problems.join(' ') || 'Your profile details are already up to date.');
        return;
      }
      let saved = false; let bioSaved = false;
      try {
        if (detailsChanged) { await updateDetails.mutateAsync(patch); saved = true; }
        if (bioChanged && bioCheck.ok) { await updateBio.mutateAsync({ id: userId, bio: bioCheck.value }); bioSaved = true; }
      } catch (err) {
        problems.push(err instanceof Error && err.message ? err.message : 'Your details could not be saved. Please try again.');
      }
      if (saved || bioSaved) void recordAudit('settings.update', 'profiles', userId, {});
      if ((saved || bioSaved) && !problems.length) {
        // Edit Profile se save matlab wapas Profile/Personal
        // Settings, updated information ke saath (Varun).
        if (onSaved) await onSaved();
        else Alert.alert('Saved', 'Your profile details were updated.');
      }
      else if (saved || bioSaved) Alert.alert('Partly saved', problems.join(' '));
      else Alert.alert('Save failed', problems.join(' ') || 'Please try again.');
    } finally {
      saveInFlight.current = false;
      setBusy(false);
    }
  };

  const exportData = async () => {
    setBusy(true);
    try { await exportMyData(userId, profile); }
    catch { Alert.alert('Export failed', 'Your data could not be exported. Please try again.'); }
    finally { setBusy(false); }
  };

  const dark = section === 'edit';
  const inStyle = dark
    ? { ...inputStyle, backgroundColor: '#F7F0FE', borderColor: '#E7E0F5', color: '#171233', borderRadius: 26, paddingHorizontal: 22 }
    : inputStyle;
  const labStyle = dark ? { ...labelStyle, color: '#4B4560', fontSize: 13 } : labelStyle;
  return (
    <View style={{ width: '100%', marginTop: 8 }}>
      {section !== 'edit' && <Text style={{ fontSize: 17, fontWeight: 'bold', color: '#5B4BC4', marginBottom: 10 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Profile & Preferences</Text>}
      {section !== 'prefs' && (<>
      <Text style={labStyle}>Bio</Text>
      <TextInput value={bio} onChangeText={setBio} editable={!detailsLocked} multiline maxLength={300}
        placeholder="Write a short bio about yourself" placeholderTextColor={dark ? '#8A84A3' : undefined}
        accessibilityLabel="Bio" style={[inStyle, { minHeight: 96, paddingTop: 16, textAlignVertical: 'top', borderRadius: 24 }]} />
      <Text style={labStyle}>Phone number</Text>
      <TextInput value={phone} onChangeText={setPhone} editable={!detailsLocked} keyboardType="phone-pad" maxLength={15}
        accessibilityLabel="Phone number" style={inStyle} placeholderTextColor={dark ? '#8A84A3' : undefined} />
      <Text style={labStyle}>Username</Text>
      <TextInput value={username} onChangeText={(t) => setUsername(t.toLowerCase().replace(/\s/g, ''))}
        editable={!detailsLocked && !isAdminAccountEmail(profile.email)} autoCapitalize="none" maxLength={INPUT_LIMITS.username}
        placeholder="Choose a username" placeholderTextColor={dark ? '#8A84A3' : undefined} accessibilityLabel="Username" style={inStyle} />
      <Text style={labStyle}>Faculty / Course</Text>
      <TouchableOpacity onPress={() => setShowFaculty((v) => !v)} disabled={detailsLocked} accessibilityRole="button" accessibilityLabel="Select faculty or course"
        style={[inStyle, { justifyContent: 'center' }]}>
        <Text style={{ color: faculty ? '#171233' : '#4B4560' }}>
          {faculty ? FACULTY[faculty as keyof typeof FACULTY] : 'Select your faculty'}
        </Text>
      </TouchableOpacity>
      {!detailsLocked && showFaculty && Object.entries(FACULTY).map(([key, label]) => (
        <TouchableOpacity key={key} onPress={() => { setFaculty(key); setShowFaculty(false); }}
          accessibilityRole="button" accessibilityLabel={label}
          style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, marginBottom: 6, borderRadius: 24,
            backgroundColor: faculty === key ? '#EFE9FB' : '#FFFFFF', borderWidth: 1, borderColor: '#E7E0F5' }}>
          <Text style={{ color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
        </TouchableOpacity>
      ))}
      <Text style={labStyle}>Date of Birth</Text>
      {detailsLocked ? (
        <View style={[inStyle, { justifyContent: 'center' }]} accessibilityLabel="Date of Birth">
          <Text style={{ color: '#171233' }}>{dob || 'DD/MM/YYYY'}</Text>
        </View>
      ) : (
        <DateField label="Date of Birth" value={dob} onChange={setDob}
          format="DD/MM/YYYY" placeholder="DD/MM/YYYY" initialYearsAgo={20} />
      )}
      {!detailsLocked && (
      <TouchableOpacity onPress={() => { void saveDetails(); }} disabled={busy}
        accessibilityRole="button" accessibilityLabel="Save profile details" style={buttonStyle}>
        <Text style={{ color: '#FFFFFF', fontWeight: 'bold' }}>{dark ? 'Save Changes' : 'Save details'}</Text>
      </TouchableOpacity>
      )}

      </>)}
      {section !== 'edit' && (<>
      {!hideHelpSos && (<>
      <TouchableOpacity onPress={() => router.push(sosRoute as never)}
        accessibilityRole="button" accessibilityLabel="SOS emergency"
        style={{ backgroundColor: '#FBDCE6', borderRadius: 28, minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16, paddingHorizontal: 12 }}>
        <Ionicons name="alert-circle" size={24} color="#B3261E" />
        <Text style={{ color: '#B3261E', fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>SOS</Text>
      </TouchableOpacity>

      <TouchableOpacity onPress={() => router.push('/help' as never)}
        accessibilityRole="button" accessibilityLabel="Need Help?"
        style={{ backgroundColor: '#EFE9FB', borderRadius: 28, minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16, paddingHorizontal: 12 }}>
        <Ionicons name="help-circle-outline" size={24} color={'#5B4BC4'} />
        <Text style={{ color: '#5B4BC4', fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Need Help?</Text>
      </TouchableOpacity>
      </>)}


      {/* Admin Personal Settings mein Switch role nahi hai;
          wo Admin Settings page par Personal Settings button
          ke neeche hai (Varun, 26 Dec 2026). Expert panel mein
          wapas Admin banne ke liye yahan waisa hi rahega. */}
      {!hideRoleSwitch && <AdminRoleSwitchSection profile={profile} userId={userId} />}

      {!detailsLocked && (
      <TouchableOpacity onPress={() => { void exportData(); }} disabled={busy}
        accessibilityRole="button" accessibilityLabel="Export my data" style={buttonStyle}>
        <Text style={{ color: '#FFFFFF', fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Export my data</Text>
      </TouchableOpacity>
      )}
      </>)}
    </View>
  );
}
