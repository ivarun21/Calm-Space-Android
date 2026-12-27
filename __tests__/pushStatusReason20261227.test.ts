import { pushStatusReason } from '../lib/pushStatusReason';
import * as fs from 'fs';
import * as path from 'path';

describe('notification asal wajah status mein (27 Dec 2026)', () => {
  it('Firebase file na mili ho to wahi wajah', () => {
    expect(pushStatusReason(new Error(
      'Default FirebaseApp is not initialized in this process',
    ))).toBe('Firebase file missing');
  });

  it('API key ruki ho to wahi wajah', () => {
    expect(pushStatusReason({ code: 'FIS_AUTH_ERROR', message: '403' }))
      .toBe('API key blocked');
  });

  it('Google service band ho to wahi wajah', () => {
    expect(pushStatusReason({ code: 'SERVICE_NOT_AVAILABLE' }))
      .toBe('Google service unavailable');
  });

  it('anjaan wajah par error code dikhta hai, token kabhi nahi', () => {
    expect(pushStatusReason({ code: 'ERR_SOMETHING_NEW' }))
      .toBe('ERR_SOMETHING_NEW');
    expect(pushStatusReason(null)).toBe('unknown');
  });

  it('registration har rukne par wajah ke saath haalat likhta hai', () => {
    const service = fs.readFileSync(
      path.join(__dirname, '..', 'lib', 'notificationService.ts'), 'utf8',
    );
    expect(service).toContain('pushStatusReason(lastTokenError)');
    expect(service).toContain('module missing');
    expect(service).toContain('empty token');
    expect(service).not.toContain(
      "recordPushStatus('Notifications setup pending')",
    );
  });
});
