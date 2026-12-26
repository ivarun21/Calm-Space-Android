import {
  buildFcmMessage, isDeadTokenError, isFcmToken, parseServiceAccount,
} from '@/supabase/functions/send-push/fcm';

describe('direct FCM push (Expo push nahi)', () => {
  it('FCM token pehchanta hai, purana Expo token nahi', () => {
    expect(isFcmToken('abcDEF123:APA91b-example_token-1234567890')).toBe(true);
    expect(isFcmToken('ExpoPushToken[abc123]')).toBe(false);
    expect(isFcmToken('chhota')).toBe(false);
    expect(isFcmToken(null)).toBe(false);
  });

  it('message mein sirf fixed text, channel aur data jaata hai', () => {
    const msg = buildFcmMessage('tok', {
      title: 'New message', body: 'You have a new message',
      channelId: 'messages', data: { type: 'message', senderId: 'u1' },
    });
    expect(msg.message.notification.title).toBe('New message');
    expect(msg.message.android.notification.channel_id).toBe('messages');
    expect(msg.message.android.priority).toBe('HIGH');
    expect(JSON.stringify(msg)).not.toContain('ExpoPushToken');
  });

  it('dead token pehchanta hai taaki row hat jaye', () => {
    expect(isDeadTokenError({ error: { status: 'UNREGISTERED' } })).toBe(true);
    expect(isDeadTokenError({
      error: { status: 'INVALID_ARGUMENT', details: [{ errorCode: 'UNREGISTERED' }] },
    })).toBe(true);
    expect(isDeadTokenError({ error: { status: 'UNAVAILABLE' } })).toBe(false);
  });

  it('service account secret sirf sahi shape mein qabool', () => {
    expect(parseServiceAccount(undefined)).toBeNull();
    expect(parseServiceAccount('not-json')).toBeNull();
    expect(parseServiceAccount(JSON.stringify({ project_id: 'p' }))).toBeNull();
    const ok = parseServiceAccount(JSON.stringify({
      project_id: 'calm-space-2093f',
      client_email: 'a@b.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n',
    }));
    expect(ok?.project_id).toBe('calm-space-2093f');
    // Haath se paste ki hui value: double-encoded / fence wali bhi chalegi.
    const inner = JSON.stringify({
      project_id: 'calm-space-2093f',
      client_email: 'a@b.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\\nx\\n-----END PRIVATE KEY-----',
    });
    expect(parseServiceAccount(JSON.stringify(inner))?.project_id).toBe('calm-space-2093f');
    expect(parseServiceAccount('```json\n' + inner + '\n```')?.project_id).toBe('calm-space-2093f');
  });
});
