// Profile edit, notification/reminder prefs, blocked users, data export.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { checkPhoneExists, checkUsernameExists, useUpdateBio, useUpdateProfileDetails } from '@/api/Profile';
import { FACULTY, facultyCourseValue, facultyLabel } from '@/constants/courses';
import { dobToIso } from '@/lib/accountSettings';
import { validateDateOfBirth } from '@/lib/validation';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { supabase } from '@/lib/supabase';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { exportMyData } from '@/lib/dataExport';
import {
  normalizePhone,
  notificationsPrefKey, REMINDER_HOURS, reminderHourKey, reminderNotificationIdKey,
} from '@/lib/accountSettings';
import { validatePhone, validateText } from '@/lib/validation';
import {
  cancelDailyMoodReminder, ensureDailyMoodReminder, registerForPushNotificationsAsync,
  revokeCurrentDevicePushToken, waitForPushRegistration,
} from '@/lib/notificationService';
import type { Profile } from '@/types/Profile';
import { Alert } from '@/lib/appAlert';
import { RecoveryPinSettings } from '@/components/settings/RecoveryPinSettings';
import { isAdminAccountEmail, panelRouteForRole, switchAdminAccountRole, type SwitchableRole } from '@/lib/adminRoleSwitch';

const inputStyle = {
  borderWidth: 1, borderColor: '#E7E0F5', borderRadius: 28, paddingHorizontal: 16,
  minHeight: 56, color: '#171233', backgroundColor: '#F7F0FE', marginBottom: 10,
} as const;
const labelStyle = { color: '#171233', fontWeight: '600' as const, marginBottom: 6 };
const buttonStyle = {
  backgroundColor: '#5B4BC4', borderRadius: 28, minHeight: 56,
  alignItems: 'center' as const, justifyContent: 'center' as const, marginBottom: 16, paddingHorizontal: 12,
};

export function AccountSettingsSection({ profile, userId, section = 'all' }: { profile: Profile | null; userId: string | null; section?: 'all' | 'edit' | 'prefs' }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  // SOS Settings ke andar (Varun): helplines/location flow same route.
  const sosRoute = profile?.type === 'ADMIN' ? '/admin/location' : profile?.type === 'EXPERT' ? '/expert/emergency' : '/student/emergency';
  const updateDetails = useUpdateProfileDetails();
  const updateBio = useUpdateBio();
  const { blockedIds, unblock } = useBlockedUsers(userId);
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [faculty, setFaculty] = useState('');
  const [showFaculty, setShowFaculty] = useState(false);
  const [dob, setDob] = useState('');
  const [bio, setBio] = useState('');
  const [notificationsOn, setNotificationsOn] = useState(true);
  const [reminderHour, setReminderHour] = useState<number>(18);
  const [blockedNames, setBlockedNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const saveInFlight = useRef(false);

  useEffect(() => {
    if (profile) {
      setPhone(profile.phone_number ? String(profile.phone_number) : '');
      setUsername(profile.username ?? '');
      const label = facultyLabel(profile.course);
      const key = label ? Object.keys(FACULTY).find((k) => FACULTY[k as keyof typeof FACULTY] === label) : '';
      setFaculty(key ?? '');
      const rawDob = profile.date_of_birth ? String(profile.date_of_birth).slice(0, 10) : '';
      const parts = rawDob.split('-');
      setDob(parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : '');
    }
  }, [profile?.id, profile?.phone_number, profile?.username, profile?.course, profile?.date_of_birth]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (profile) { setBio(profile.bio ?? ''); }
  }, [profile?.id, profile?.bio]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!userId) return;
    void (async () => {
      const [pref, hour] = await AsyncStorage.multiGet([notificationsPrefKey(userId), reminderHourKey(userId)])
        .then((rows) => rows.map(([, v]) => v));
      setNotificationsOn(pref !== 'false');
      const parsed = Number(hour);
      if (REMINDER_HOURS.includes(parsed as typeof REMINDER_HOURS[number])) setReminderHour(parsed);
    })();
  }, [userId]);

  useEffect(() => {
    const ids = [...blockedIds];
    if (!ids.length) { setBlockedNames({}); return; }
    void (async () => {
      const { data } = await supabase.from('public_profiles').select('id, name').in('id', ids);
      const names: Record<string, string> = {};
      (data ?? []).forEach((row: { id: string; name: string }) => { names[row.id] = row.name; });
      setBlockedNames(names);
    })();
  }, [blockedIds]);

  if (!userId || !profile) return null;

  const saveDetails = async () => {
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
      const ownUsername = (profile.username ?? '').toLowerCase();
      if (!isAdmin && cleanUsername !== ownUsername) {
        if (cleanUsername.length < 3 || cleanUsername.length > INPUT_LIMITS.username || !/^[a-z0-9][a-z0-9._]*$/.test(cleanUsername)) {
          problems.push('Username must be at least 3 characters with lowercase letters, numbers, dots or underscores.');
        } else {
          try {
            if (await checkUsernameExists(cleanUsername)) {
              problems.push('Username is already taken. Try another one.');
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
            if (await checkPhoneExists(phoneCheck.value)) problems.push('This phone number is already registered.');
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
      const rawDob = profile.date_of_birth ? String(profile.date_of_birth).slice(0, 10) : '';
      if (dob.trim()) {
        const iso = dobToIso(dob.trim());
        if (!iso || iso > new Date().toISOString().slice(0, 10)) problems.push('Enter a valid date of birth as DD/MM/YYYY.');
        else {
          const dobCheck = validateDateOfBirth(iso);
          if (!dobCheck.ok) problems.push(dobCheck.error);
          else if (iso !== rawDob) patch.dateOfBirth = iso;
        }
      }
      const detailsChanged = Object.keys(patch).length > 1;
      const bioSavable = bioChanged && bioCheck.ok;
      if (!detailsChanged && !bioSavable) {
        Alert.alert(problems.length ? 'Check details' : 'No changes', problems.join(' ') || 'Your profile details are already up to date.');
        return;
      }
      let saved = false; let bioSaved = false;
      try {
        if (detailsChanged) { await updateDetails.mutateAsync(patch); saved = true; }
        if (bioChanged && bioCheck.ok) { await updateBio.mutateAsync({ id: userId, bio: bioCheck.value }); bioSaved = true; }
      } catch {
        problems.push('Some details could not be saved. Please try again.');
      }
      if ((saved || bioSaved) && !problems.length) Alert.alert('Saved', 'Your profile details were updated.');
      else if (saved || bioSaved) Alert.alert('Partly saved', problems.join(' '));
      else Alert.alert('Save failed', problems.join(' ') || 'Please try again.');
    } finally {
      saveInFlight.current = false;
      setBusy(false);
    }
  };

  const toggleNotifications = async (value: boolean) => {
    if (busy) return;
    setNotificationsOn(value);
    setBusy(true);
    let prefSaved = false;
    try {
      // Save the preference first: registration checks it before
      // persisting a token, so an in-flight registration cannot undo
      // turning notifications off.
      await AsyncStorage.setItem(notificationsPrefKey(userId), String(value));
      prefSaved = true;
      if (!value) {
        await waitForPushRegistration(userId).catch(() => {});
        const revoked = await revokeCurrentDevicePushToken(userId);
        const reminderCancelled = await cancelDailyMoodReminder(userId);
        const failures = [
          ...(revoked ? [] : ['removal of this device\'s push token could not be confirmed']),
          ...(reminderCancelled ? [] : ['the daily reminder could not be cancelled']),
        ];
        if (failures.length) {
          Alert.alert('Notifications off',
            `Notifications are off, but ${failures.join(' and ')}. Please turn notifications on and off again to retry.`);
        }
      } else {
        // Let any registration started while off settle first, otherwise
        // the deduplicated in-flight job would swallow this re-register.
        await waitForPushRegistration(userId).catch(() => {});
        const token = await registerForPushNotificationsAsync(userId);
        await ensureDailyMoodReminder(userId);
        if (!token) {
          Alert.alert('Notifications on',
            'Notifications are on, but this device could not be registered for push yet. Check notification permission in your phone settings, then turn notifications off and on again.');
        }
      }
    } catch {
      if (!prefSaved) setNotificationsOn(!value);
      Alert.alert('Notifications',
        prefSaved
          ? 'Your notification setting was saved, but it could not be fully applied. Please turn notifications off and on again to retry.'
          : 'Your notification setting could not be saved. Please try again.');
    } finally { setBusy(false); }
  };

  const chooseReminder = async (hour: number) => {
    if (busy) return;
    if (!(REMINDER_HOURS as readonly number[]).includes(hour)) return;
    const previousHour = reminderHour;
    setBusy(true);
    try {
      if (notificationsOn) {
        // Check permission before touching the existing reminder or the
        // saved hour, so a denied permission leaves both as they were.
        const permission = await Notifications.getPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Notifications off', 'Allow notifications in your phone settings to get the daily reminder.');
          return;
        }
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('reminders', {
            name: 'Reminders',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#5B4BC4',
          });
        }
        // Schedule the replacement before cancelling the old reminder, so
        // a scheduling failure never leaves the user with no reminder.
        const id = await Notifications.scheduleNotificationAsync({
          content: { title: '😊 Mood check-in', body: 'How are you feeling right now?', data: { type: 'mood_reminder' }, sound: true },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute: 0, channelId: 'reminders' },
        });
        const oldId = await AsyncStorage.getItem(reminderNotificationIdKey(userId));
        try {
          await AsyncStorage.multiSet([
            [reminderHourKey(userId), String(hour)],
            [reminderNotificationIdKey(userId), id],
          ]);
        } catch (error) {
          // Roll back the new reminder; the old one is still scheduled
          // and its stored ID/hour still describe it.
          await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
          throw error;
        }
        setReminderHour(hour);
        if (oldId && oldId !== id) {
          await Notifications.cancelScheduledNotificationAsync(oldId).catch(() => {});
        }
      } else {
        // Notifications are off: just remember the hour for when they
        // are turned back on; ensureDailyMoodReminder will use it.
        await AsyncStorage.setItem(reminderHourKey(userId), String(hour));
        setReminderHour(hour);
      }
    } catch {
      setReminderHour(previousHour);
      Alert.alert('Reminder not updated', 'Your daily reminder could not be updated. Please try again.');
    } finally { setBusy(false); }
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
      {section !== 'edit' && <Text style={{ fontSize: 17, fontWeight: 'bold', color: '#5B4BC4', marginBottom: 10 }}>Profile & Preferences</Text>}
      {section !== 'prefs' && (<>
      <Text style={labStyle}>Bio</Text>
      <TextInput value={bio} onChangeText={setBio} multiline maxLength={300}
        placeholder="Write a short bio about yourself" placeholderTextColor={dark ? '#8A84A3' : undefined}
        accessibilityLabel="Bio" style={[inStyle, { minHeight: 96, paddingTop: 16, textAlignVertical: 'top', borderRadius: 24 }]} />
      <Text style={labStyle}>Phone number</Text>
      <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={15}
        accessibilityLabel="Phone number" style={inStyle} placeholderTextColor={dark ? '#8A84A3' : undefined} />
      <Text style={labStyle}>Username</Text>
      <TextInput value={username} onChangeText={(t) => setUsername(t.toLowerCase().replace(/\s/g, ''))}
        editable={!isAdminAccountEmail(profile.email)} autoCapitalize="none" maxLength={INPUT_LIMITS.username}
        placeholder="Choose a username" placeholderTextColor={dark ? '#8A84A3' : undefined} accessibilityLabel="Username" style={inStyle} />
      <Text style={labStyle}>Faculty / Course</Text>
      <TouchableOpacity onPress={() => setShowFaculty((v) => !v)} accessibilityRole="button" accessibilityLabel="Select faculty or course"
        style={[inStyle, { justifyContent: 'center' }]}>
        <Text style={{ color: faculty ? '#171233' : '#4B4560' }}>
          {faculty ? FACULTY[faculty as keyof typeof FACULTY] : 'Select your faculty'}
        </Text>
      </TouchableOpacity>
      {showFaculty && Object.entries(FACULTY).map(([key, label]) => (
        <TouchableOpacity key={key} onPress={() => { setFaculty(key); setShowFaculty(false); }}
          accessibilityRole="button" accessibilityLabel={label}
          style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, marginBottom: 6, borderRadius: 24,
            backgroundColor: faculty === key ? '#EFE9FB' : '#FFFFFF', borderWidth: 1, borderColor: '#E7E0F5' }}>
          <Text style={{ color: '#171233' }}>{label}</Text>
        </TouchableOpacity>
      ))}
      <Text style={labStyle}>Date of Birth</Text>
      <TextInput value={dob} onChangeText={setDob} keyboardType="numeric" maxLength={10}
        placeholder="DD/MM/YYYY" placeholderTextColor={dark ? '#8A84A3' : undefined} accessibilityLabel="Date of Birth" style={inStyle} />
      <TouchableOpacity onPress={() => { void saveDetails(); }} disabled={busy}
        accessibilityRole="button" accessibilityLabel="Save profile details" style={buttonStyle}>
        <Text style={{ color: '#FFFFFF', fontWeight: 'bold' }}>{dark ? 'Save Changes' : 'Save details'}</Text>
      </TouchableOpacity>

      </>)}
      {section !== 'edit' && (<>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, marginBottom: 8 }}>
        <Text style={{ color: '#171233', fontWeight: '600', flex: 1 }}>Notifications</Text>
        <Switch value={notificationsOn} onValueChange={(v) => { void toggleNotifications(v); }}
          disabled={busy} accessibilityLabel="Notifications"
          trackColor={{ false: '#E7E4FB', true: '#5B4BC4' }} thumbColor="#FFFFFF" />
      </View>
      <Text style={labelStyle}>Daily mood reminder</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 16 }}>
        {REMINDER_HOURS.map((hour) => (
          <TouchableOpacity key={hour} onPress={() => { void chooseReminder(hour); }} disabled={busy}
            accessibilityRole="button" accessibilityLabel={`Reminder at ${hour}:00`}
            accessibilityState={{ selected: reminderHour === hour }}
            style={{ borderWidth: 2, borderColor: '#5B4BC4', borderRadius: 999, minHeight: 48, minWidth: 64, alignItems: 'center', justifyContent: 'center', marginRight: 8, marginBottom: 8, backgroundColor: reminderHour === hour ? '#EFE9FB' : '#FFFFFF' }}>
            <Text style={{ color: '#5B4BC4', fontWeight: 'bold' }}>{hour}:00</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={labelStyle}>Blocked users</Text>
      {blockedIds.size === 0 ? (
        <Text style={{ color: '#4B4560', marginBottom: 16 }}>You have not blocked anyone.</Text>
      ) : [...blockedIds].map((id) => (
        <View key={id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, marginBottom: 6 }}>
          <Text style={{ color: '#171233', flex: 1 }} numberOfLines={1}>{blockedNames[id] ?? 'Blocked user'}</Text>
          <TouchableOpacity onPress={() => { void unblock(id); }} accessibilityRole="button"
            accessibilityLabel={`Unblock ${blockedNames[id] ?? 'user'}`} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}>
            <Text style={{ color: '#5B4BC4', fontWeight: 'bold' }}>Unblock</Text>
          </TouchableOpacity>
        </View>
      ))}

      <TouchableOpacity onPress={() => router.push(sosRoute as never)}
        accessibilityRole="button" accessibilityLabel="SOS emergency"
        style={{ backgroundColor: '#FBDCE6', borderRadius: 28, minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16, paddingHorizontal: 12 }}>
        <Ionicons name="alert-circle" size={24} color="#B3261E" />
        <Text style={{ color: '#B3261E', fontWeight: 'bold' }}>SOS</Text>
      </TouchableOpacity>

      <TouchableOpacity onPress={() => router.push('/help' as never)}
        accessibilityRole="button" accessibilityLabel="Need Help"
        style={{ backgroundColor: '#EFE9FB', borderRadius: 28, minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16, paddingHorizontal: 12 }}>
        <Ionicons name="help-circle-outline" size={24} color={'#5B4BC4'} />
        <Text style={{ color: '#5B4BC4', fontWeight: 'bold' }}>Need Help</Text>
      </TouchableOpacity>


      {isAdminAccountEmail(profile.email) && (<>
      <Text style={labelStyle}>Switch my role</Text>
      <Text style={{ color: '#4B4560', marginBottom: 10 }}>
        Only this admin account can switch its own role to check another panel, and switch back to Admin any time.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 16 }}>
        {(['ADMIN', 'EXPERT', 'PEER', 'STUDENT'] as SwitchableRole[]).map((role) => {
          const current = String(profile.type).toUpperCase() === role;
          return (
            <TouchableOpacity key={role} disabled={busy || current}
              onPress={() => Alert.alert('Switch role', `Switch this account to ${role}?`, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Switch', onPress: () => { void (async () => {
                  setBusy(true);
                  const result = await switchAdminAccountRole(role);
                  setBusy(false);
                  if (!result.ok) { Alert.alert('Role not changed', result.error ?? 'Please try again.'); return; }
                  // Purana profile cache naye panel mein purana
                  // role na dikhaye; guard ko switch function pehle
                  // hi naya type bata chuka hai.
                  await queryClient.invalidateQueries({ queryKey: ['profile', userId] });
                  router.replace(panelRouteForRole(role) as never);
                })(); } },
              ])}
              accessibilityRole="button" accessibilityLabel={`Switch my role to ${role}`}
              accessibilityState={{ selected: current }}
              style={{ borderWidth: 2, borderColor: '#5B4BC4', borderRadius: 999, minHeight: 48,
                paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center',
                marginRight: 8, marginBottom: 8,
                backgroundColor: current ? '#5B4BC4' : '#FFFFFF' }}>
              <Text style={{ color: current ? '#FFFFFF' : '#5B4BC4', fontWeight: 'bold' }}>
                {role === 'ADMIN' ? 'Admin' : role === 'EXPERT' ? 'Expert' : role === 'PEER' ? 'Peer' : 'Student'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      </>)}

      <RecoveryPinSettings userId={userId} />

      <TouchableOpacity onPress={() => { void exportData(); }} disabled={busy}
        accessibilityRole="button" accessibilityLabel="Export my data" style={buttonStyle}>
        <Text style={{ color: '#FFFFFF', fontWeight: 'bold' }}>Export my data</Text>
      </TouchableOpacity>
      </>)}
    </View>
  );
}
