// Profile edit, notification/reminder prefs, blocked users, data export.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, { useEffect, useState } from 'react';
import { Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { useUpdateBio, useUpdateProfileDetails } from '@/api/Profile';
import { supabase } from '@/lib/supabase';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { exportMyData } from '@/lib/dataExport';
import {
  isValidPhone, normalizePhone,
  notificationsPrefKey, REMINDER_HOURS, reminderHourKey, reminderNotificationIdKey,
} from '@/lib/accountSettings';
import type { Profile } from '@/types/Profile';
import { Alert } from '@/lib/appAlert';

const inputStyle = {
  borderWidth: 1, borderColor: Colors.border, borderRadius: 16, paddingHorizontal: 16,
  minHeight: 56, color: Colors.text, backgroundColor: Colors.white, marginBottom: 10,
} as const;
const labelStyle = { color: Colors.text, fontWeight: '600' as const, marginBottom: 6 };
const buttonStyle = {
  backgroundColor: Colors.buttonPrimary, borderRadius: 16, minHeight: 56,
  alignItems: 'center' as const, justifyContent: 'center' as const, marginBottom: 16, paddingHorizontal: 12,
};

export function AccountSettingsSection({ profile, userId }: { profile: Profile | null; userId: string | null }) {
  const updateDetails = useUpdateProfileDetails();
  const updateBio = useUpdateBio();
  const { blockedIds, unblock } = useBlockedUsers(userId);
  const [phone, setPhone] = useState('');
  const [bio, setBio] = useState('');
  const [notificationsOn, setNotificationsOn] = useState(true);
  const [reminderHour, setReminderHour] = useState<number>(18);
  const [blockedNames, setBlockedNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (profile) { setPhone(String(profile.phone_number ?? '')); }
  }, [profile?.id, profile?.phone_number]); // eslint-disable-line react-hooks/exhaustive-deps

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
    if (!isValidPhone(phone)) { Alert.alert('Check phone', 'Enter a valid 10-digit mobile number.'); return; }
    setBusy(true);
    try {
      await updateDetails.mutateAsync({ id: userId, phoneNumber: normalizePhone(phone) });
      try {
        await updateBio.mutateAsync({ id: userId, bio });
      } catch {
        Alert.alert('Saved', 'Phone saved. Bio could not be saved yet, please try again.');
        return;
      }
      Alert.alert('Saved', 'Your profile details were updated.');
    } catch {
      Alert.alert('Save failed', 'Your details could not be saved. Please try again.');
    } finally { setBusy(false); }
  };

  const toggleNotifications = async (value: boolean) => {
    setNotificationsOn(value);
    await AsyncStorage.setItem(notificationsPrefKey(userId), String(value));
    if (!value) {
      const id = await AsyncStorage.getItem(reminderNotificationIdKey(userId));
      if (id) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
    }
  };

  const chooseReminder = async (hour: number) => {
    setReminderHour(hour);
    await AsyncStorage.setItem(reminderHourKey(userId), String(hour));
    const oldId = await AsyncStorage.getItem(reminderNotificationIdKey(userId));
    if (oldId) await Notifications.cancelScheduledNotificationAsync(oldId).catch(() => {});
    if (!notificationsOn) return;
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Notifications off', 'Allow notifications in your phone settings to get the daily reminder.');
      return;
    }
    const id = await Notifications.scheduleNotificationAsync({
      content: { title: '😊 Mood check-in', body: 'How are you feeling right now?', data: { type: 'mood_reminder' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute: 0 },
    });
    await AsyncStorage.setItem(reminderNotificationIdKey(userId), id);
  };

  const exportData = async () => {
    setBusy(true);
    try { await exportMyData(userId, profile); }
    catch { Alert.alert('Export failed', 'Your data could not be exported. Please try again.'); }
    finally { setBusy(false); }
  };

  return (
    <View style={{ width: '100%', marginTop: 8 }}>
      <Text style={{ fontSize: 17, fontWeight: 'bold', color: Colors.primary, marginBottom: 10 }}>Profile & Preferences</Text>
      <Text style={labelStyle}>Bio</Text>
      <TextInput value={bio} onChangeText={setBio} multiline maxLength={300}
        placeholder="Write a short bio about yourself"
        accessibilityLabel="Bio" style={[inputStyle, { minHeight: 84, paddingTop: 14, textAlignVertical: 'top' }]} />
      <Text style={labelStyle}>Phone number</Text>
      <TextInput value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={15}
        accessibilityLabel="Phone number" style={inputStyle} />
      <TouchableOpacity onPress={() => { void saveDetails(); }} disabled={busy}
        accessibilityRole="button" accessibilityLabel="Save profile details" style={buttonStyle}>
        <Text style={{ color: Colors.white, fontWeight: 'bold' }}>Save details</Text>
      </TouchableOpacity>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, marginBottom: 8 }}>
        <Text style={{ color: Colors.text, fontWeight: '600', flex: 1 }}>Notifications</Text>
        <Switch value={notificationsOn} onValueChange={(v) => { void toggleNotifications(v); }}
          accessibilityLabel="Notifications" />
      </View>
      <Text style={labelStyle}>Daily mood reminder</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 16 }}>
        {REMINDER_HOURS.map((hour) => (
          <TouchableOpacity key={hour} onPress={() => { void chooseReminder(hour); }}
            accessibilityRole="button" accessibilityLabel={`Reminder at ${hour}:00`}
            accessibilityState={{ selected: reminderHour === hour }}
            style={{ borderWidth: 2, borderColor: Colors.primary, borderRadius: 16, minHeight: 48, minWidth: 64, alignItems: 'center', justifyContent: 'center', marginRight: 8, marginBottom: 8, backgroundColor: reminderHour === hour ? Colors.accentLight : Colors.white }}>
            <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>{hour}:00</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={labelStyle}>Blocked users</Text>
      {blockedIds.size === 0 ? (
        <Text style={{ color: Colors.textSecondary, marginBottom: 16 }}>You have not blocked anyone.</Text>
      ) : [...blockedIds].map((id) => (
        <View key={id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, marginBottom: 6 }}>
          <Text style={{ color: Colors.text, flex: 1 }} numberOfLines={1}>{blockedNames[id] ?? 'Blocked user'}</Text>
          <TouchableOpacity onPress={() => { void unblock(id); }} accessibilityRole="button"
            accessibilityLabel={`Unblock ${blockedNames[id] ?? 'user'}`} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}>
            <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>Unblock</Text>
          </TouchableOpacity>
        </View>
      ))}

      <TouchableOpacity onPress={() => { void exportData(); }} disabled={busy}
        accessibilityRole="button" accessibilityLabel="Export my data" style={buttonStyle}>
        <Text style={{ color: Colors.white, fontWeight: 'bold' }}>Export my data</Text>
      </TouchableOpacity>
    </View>
  );
}
