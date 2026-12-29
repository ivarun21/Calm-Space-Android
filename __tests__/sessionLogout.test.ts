import { clearLocalAccountData, signOutCurrentSession } from '@/lib/sessionLogout';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearChatCacheForUser } from '@/lib/chatMessageCache';
import { clearScreenCacheForUser } from '@/lib/screenDataCache';
import { clearPrivateDataKeys } from '@/lib/privateData';
import { supabase } from '@/lib/supabase';
import {
  beginPushLogout,
  endPushLogout,
  waitForPushRegistration,
  revokeCurrentDevicePushToken,
  cancelMotivationalQuoteSchedule,
  clearLocalNotificationsAfterLogout,
  registerForPushNotificationsAsync,
} from '@/lib/notificationService';

jest.mock('@/lib/chatMessageCache', () => ({
  clearChatCacheForUser: jest.fn(async () => undefined),
}));

jest.mock('@/lib/screenDataCache', () => ({
  clearScreenCacheForUser: jest.fn(async () => undefined),
}));

jest.mock('@/lib/privateData', () => ({
  clearPrivateDataKeys: jest.fn(async () => undefined),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getAllKeys: jest.fn(async () => []),
    multiRemove: jest.fn(async () => undefined),
  },
}));

jest.mock('@/lib/supabase', () => ({
  supabase: { auth: { getUser: jest.fn(), getSession: jest.fn(), signOut: jest.fn() } },
}));

jest.mock('@/lib/notificationService', () => ({
  beginPushLogout: jest.fn(),
  endPushLogout: jest.fn(),
  waitForPushRegistration: jest.fn(),
  revokeCurrentDevicePushToken: jest.fn(),
  cancelMotivationalQuoteSchedule: jest.fn(),
  clearLocalNotificationsAfterLogout: jest.fn(),
  registerForPushNotificationsAsync: jest.fn(),
}));

describe('account-safe logout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (supabase.auth.getUser as jest.Mock).mockResolvedValue({
      data: { user: { id: 'account-a' } }, error: null,
    });
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({
      data: { session: { user: { id: 'account-a' } } }, error: null,
    });
    (supabase.auth.signOut as jest.Mock).mockResolvedValue({ error: null });
    (waitForPushRegistration as jest.Mock).mockResolvedValue(undefined);
    (revokeCurrentDevicePushToken as jest.Mock).mockResolvedValue(true);
    (cancelMotivationalQuoteSchedule as jest.Mock).mockResolvedValue(true);
    (clearLocalNotificationsAfterLogout as jest.Mock).mockResolvedValue(true);
  });

  it('waits for registration before revoking the current device and signing out', async () => {
    const order: string[] = [];
    (waitForPushRegistration as jest.Mock).mockImplementation(async () => { order.push('wait'); });
    (revokeCurrentDevicePushToken as jest.Mock).mockImplementation(async () => {
      order.push('revoke');
      return true;
    });
    (supabase.auth.signOut as jest.Mock).mockImplementation(async () => {
      order.push('signout');
      return { error: null };
    });
    const result = await signOutCurrentSession();
    expect(result).toEqual({ pushTokenRemoved: true, localNotificationsCleared: true });
    expect(order).toEqual(['wait', 'revoke', 'signout']);
    expect(beginPushLogout).toHaveBeenCalledWith('account-a');
    expect(endPushLogout).toHaveBeenCalledWith('account-a');
  });

  it('does not claim push-token cleanup success when revocation is unconfirmed', async () => {
    (revokeCurrentDevicePushToken as jest.Mock).mockResolvedValue(false);
    const result = await signOutCurrentSession();
    expect(result.pushTokenRemoved).toBe(false);
    expect(supabase.auth.signOut).toHaveBeenCalled();
  });

  it('never signs out a different account after an account switch', async () => {
    (supabase.auth.getSession as jest.Mock)
      .mockResolvedValueOnce({
        data: { session: { user: { id: 'account-a' } } }, error: null,
      })
      .mockResolvedValueOnce({
        data: { session: { user: { id: 'account-b' } } }, error: null,
      });
    await expect(signOutCurrentSession()).rejects.toThrow('account changed');
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(endPushLogout).toHaveBeenCalledWith('account-a');
  });

  it('does not clear local notifications if sign-out fails', async () => {
    (supabase.auth.signOut as jest.Mock).mockResolvedValue({ error: { message: 'Network' } });
    await expect(signOutCurrentSession()).rejects.toThrow('Sign-out');
    expect(cancelMotivationalQuoteSchedule).not.toHaveBeenCalled();
    expect(clearLocalNotificationsAfterLogout).not.toHaveBeenCalled();
    // SignOut fail par local data (private key/cache) saaf nahi hoga.
    expect(clearPrivateDataKeys).not.toHaveBeenCalled();
    expect(clearChatCacheForUser).not.toHaveBeenCalled();
    expect(registerForPushNotificationsAsync).toHaveBeenCalledWith('account-a');
  });

  it('clears local notifications after a successful signout', async () => {
    await signOutCurrentSession();
    expect(cancelMotivationalQuoteSchedule).toHaveBeenCalledWith('account-a');
    expect(clearLocalNotificationsAfterLogout).toHaveBeenCalledTimes(1);
  });

  it('do baar ek saath logout ek hi kaam share karta hai', async () => {
    let release: (value: { error: null }) => void = () => undefined;
    (supabase.auth.signOut as jest.Mock).mockImplementation(
      () => new Promise((resolve) => { release = resolve; }),
    );
    const first = signOutCurrentSession();
    const second = signOutCurrentSession();
    expect(second).toBe(first);
    // signOut tak pahunchne do, phir chhodo.
    await new Promise((resolve) => setTimeout(resolve, 0));
    release({ error: null });
    await expect(first).resolves.toEqual({
      pushTokenRemoved: true, localNotificationsCleared: true,
    });
    expect(supabase.auth.signOut).toHaveBeenCalledTimes(1);
  });

  it('clearLocalAccountData removes journal, gratitude, prefs and keys', async () => {
    (AsyncStorage.getAllKeys as jest.Mock).mockResolvedValue([
      'chat.alias.v2.account-a.contact-1',
      'chat.clear.v1.account-a.contact-1',
      'settings.v1.account-a.notifications',
      'focus_word-builder_123',
      'journal.v2.other-account.journal_text',
      'admin_blocked_notice',
    ]);
    await clearLocalAccountData('account-a');
    expect(clearChatCacheForUser).toHaveBeenCalledWith('account-a');
    expect(clearScreenCacheForUser).toHaveBeenCalledWith('account-a');
    expect(clearPrivateDataKeys).toHaveBeenCalledWith('account-a');
    const removed = (AsyncStorage.multiRemove as jest.Mock).mock.calls[0][0] as string[];
    for (const key of [
      'journal.v3.account-a.entries',
      'journal.v2.account-a.gratitude_entries',
      'gratitude.v2.account-a.entries',
      'settings.v1.account-a.notifications',
      'settings.v1.account-a.reminder_hour',
      'chat.alias.v2.account-a.contact-1',
      'chat.clear.v1.account-a.contact-1',
      'blocked_users:account-a',
      'profilePic_account-a',
      'journal_text',
      'focus_word-builder_123',
    ]) expect(removed).toContain(key);
    // Another account's data and the blocked notice survive.
    expect(removed).not.toContain('journal.v2.other-account.journal_text');
    expect(removed).not.toContain('admin_blocked_notice');
  });
});
