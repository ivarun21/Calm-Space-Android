import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { supabase } from '@/lib/supabase';
import { registerForPushNotificationsAsync } from '@/lib/notificationService';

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
  getExpoPushTokenAsync: jest.fn(),
  AndroidImportance: { MAX: 5 },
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
  const getToken = Notifications.getExpoPushTokenAsync as jest.Mock;
  const authGetUser = supabase.auth.getUser as jest.Mock;
  const from = supabase.from as jest.Mock;
  const upsert = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    channel.mockResolvedValue(undefined);
    getPermissions.mockResolvedValue({ granted: true });
    getToken.mockResolvedValue({ data: 'ExpoPushToken[test-token]' });
    authGetUser.mockResolvedValue({ data: { user: { id: 'user-one' } }, error: null });
    from.mockReturnValue({ upsert });
    upsert.mockResolvedValue({ error: null });
  });

  it('creates the Android channel before checking permission', async () => {
    expect(await registerForPushNotificationsAsync('user-one')).toBe('ExpoPushToken[test-token]');
    expect(channel.mock.invocationCallOrder[0]).toBeLessThan(getPermissions.mock.invocationCallOrder[0]);
    expect(getPermissions.mock.invocationCallOrder[0]).toBeLessThan(getToken.mock.invocationCallOrder[0]);
  });

  it('passes the explicit Expo Push project ID without requiring an EAS build', async () => {
    await registerForPushNotificationsAsync('user-one');
    expect(getToken).toHaveBeenCalledWith({ projectId: 'test-project' });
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
});
