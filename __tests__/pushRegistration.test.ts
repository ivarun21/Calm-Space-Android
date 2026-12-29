import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { supabase } from '@/lib/supabase';
import { REMINDER_HOURS } from '../lib/accountSettings';
import {
  cancelDailyMoodReminder, ensureDailyMoodReminder, registerForPushNotificationsAsync,
} from '@/lib/notificationService';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    appOwnership: 'standalone',
    executionEnvironment: 'standalone',
    expoConfig: { extra: { expoPushProjectId: 'test-project' } },
  },
}));
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getDevicePushTokenAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  cancelScheduledNotificationAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(),
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
  AndroidImportance: { MAX: 5 },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() },
}));
jest.mock('@/lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: jest.fn() },
    from: jest.fn(),
  },
}));

describe('push token registration', () => {
  const channel = Notifications.setNotificationChannelAsync as jest.Mock;
  const getPermissions = Notifications.getPermissionsAsync as jest.Mock;
  const getToken = Notifications.getDevicePushTokenAsync as jest.Mock;
  const authGetUser = supabase.auth.getUser as jest.Mock;
  const from = supabase.from as jest.Mock;
  const upsert = jest.fn();
  const storageGet = AsyncStorage.getItem as jest.Mock;
  const storageSet = AsyncStorage.setItem as jest.Mock;
  const storageRemove = AsyncStorage.removeItem as jest.Mock;
  const schedule = Notifications.scheduleNotificationAsync as jest.Mock;
  const cancelScheduled = Notifications.cancelScheduledNotificationAsync as jest.Mock;
  const getAllScheduled = Notifications.getAllScheduledNotificationsAsync as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    channel.mockResolvedValue(undefined);
    getPermissions.mockResolvedValue({ granted: true });
    // Asal phone par type 'android' aata hai (27 Dec 2026).
    getToken.mockResolvedValue({ type: 'android', data: 'fcm-device-token-1234567890' });
    authGetUser.mockResolvedValue({ data: { user: { id: 'user-one' } }, error: null });
    from.mockReturnValue({ upsert });
    upsert.mockResolvedValue({ error: null });
    storageGet.mockResolvedValue(null);
    storageSet.mockResolvedValue(undefined);
    storageRemove.mockResolvedValue(undefined);
    schedule.mockResolvedValue('reminder-id');
    cancelScheduled.mockResolvedValue(undefined);
    getAllScheduled.mockResolvedValue([]);
  });

  it('creates the Android channel before checking permission', async () => {
    expect(await registerForPushNotificationsAsync('user-one')).toBe('fcm-device-token-1234567890');
    expect(channel.mock.invocationCallOrder[0]).toBeLessThan(getPermissions.mock.invocationCallOrder[0]);
    expect(getPermissions.mock.invocationCallOrder[0]).toBeLessThan(getToken.mock.invocationCallOrder[0]);
  });

  it('permission na mili ho to dobara maang kar token save karta hai', async () => {
    getPermissions.mockResolvedValue({ granted: false, status: 'undetermined', canAskAgain: true });
    (Notifications.requestPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
    expect(await registerForPushNotificationsAsync('user-one')).toBe('fcm-device-token-1234567890');
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalled();
  });

  it('direct FCM device token leta hai, Expo project ID nahi chahiye', async () => {
    await registerForPushNotificationsAsync('user-one');
    expect(getToken).toHaveBeenCalledWith();
  });

  it("token type 'android' accept karke platform android save karta hai", async () => {
    expect(await registerForPushNotificationsAsync('user-one')).toBe('fcm-device-token-1234567890');
    expect(upsert).toHaveBeenCalledWith(
      { user_id: 'user-one', push_token: 'fcm-device-token-1234567890', platform: 'android' },
      { onConflict: 'user_id,push_token' },
    );
  });

  it("token type 'fcm' bhi accept karta hai", async () => {
    getToken.mockResolvedValue({ type: 'fcm', data: 'fcm-device-token-1234567890' });
    expect(await registerForPushNotificationsAsync('user-one')).toBe('fcm-device-token-1234567890');
    expect(upsert).toHaveBeenCalled();
  });

  it('does not report a token as registered when database persistence fails', async () => {
    upsert.mockResolvedValue({ error: { message: 'RLS denied' } });
    expect(await registerForPushNotificationsAsync('user-one')).toBeNull();
  });

  it('does not register the token after an account switch', async () => {
    authGetUser.mockResolvedValue({ data: { user: { id: 'user-two' } }, error: null });
    expect(await registerForPushNotificationsAsync('user-one')).toBeNull();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('purani off setting par bhi register karta hai, toggle hat gaya', async () => {
    // Varun (22 Dec 2026): app ke andar notification on/off nahi hai,
    // band karna ho to phone ki app settings se hoga.
    storageGet.mockImplementation(async (key: string) =>
      key.endsWith('.notifications') ? 'false' : null);
    expect(await registerForPushNotificationsAsync('user-one')).not.toBeNull();
    expect(getToken).toHaveBeenCalled();
  });

  it('mood reminder ke 6 slots subah 8 se raat 9 se pehle hain', async () => {
    expect([...REMINDER_HOURS]).toEqual([8, 11, 14, 16, 18, 20]);
  });


  it('mood reminder by-default saare 6 slots par schedule hota hai', async () => {
    await ensureDailyMoodReminder('user-one');
    expect(schedule).toHaveBeenCalledTimes(6);
    for (const hour of [8, 11, 14, 16, 18, 20]) {
      expect(schedule).toHaveBeenCalledWith(expect.objectContaining({
        trigger: expect.objectContaining({ hour, minute: 0, channelId: 'reminders_v2' }),
      }));
    }
    expect(storageSet).toHaveBeenCalledWith(
      'settings.v1.user-one.reminder_id',
      JSON.stringify(Array(6).fill('reminder-id')));
  });

  it('reschedules when the stored reminder ID is stale', async () => {
    storageGet.mockImplementation(async (key: string) =>
      key.endsWith('.reminder_id') ? 'stale-id' : null);
    getAllScheduled.mockResolvedValue([]);
    await ensureDailyMoodReminder('user-one');
    expect(schedule).toHaveBeenCalledTimes(6);
  });

  it('keeps already scheduled 6 slots instead of duplicating them', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    storageGet.mockImplementation(async (key: string) =>
      key.endsWith('.reminder_id') ? JSON.stringify(ids) : null);
    getAllScheduled.mockResolvedValue(ids.map((identifier) => ({ identifier })));
    await ensureDailyMoodReminder('user-one');
    expect(schedule).not.toHaveBeenCalled();
    expect(storageRemove).not.toHaveBeenCalled();
  });

  it('clears the stored reminder ID when cancelling the reminder', async () => {
    storageGet.mockResolvedValue('reminder-id');
    expect(await cancelDailyMoodReminder('user-one')).toBe(true);
    expect(cancelScheduled).toHaveBeenCalledWith('reminder-id');
    expect(storageRemove).toHaveBeenCalledWith('settings.v1.user-one.reminder_id');
  });

  it('keeps the stored reminder ID when cancelling fails', async () => {
    storageGet.mockResolvedValue('reminder-id');
    cancelScheduled.mockRejectedValue(new Error('native failure'));
    expect(await cancelDailyMoodReminder('user-one')).toBe(false);
    expect(storageRemove).not.toHaveBeenCalled();
  });
});

