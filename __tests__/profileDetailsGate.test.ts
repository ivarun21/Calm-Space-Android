import { readFileSync } from 'fs';
import { join } from 'path';
import { profileDetailsComplete, profileDetailsState } from '@/lib/profileDetailsGate';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

describe('compulsory profile details gate', () => {
  it('missing registration or phone means update is compulsory', () => {
    expect(profileDetailsComplete({ registration_number: 241300001, phone_number: 9000000002 })).toBe(true);
    expect(profileDetailsComplete({ registration_number: null, phone_number: 9000000002 })).toBe(false);
    expect(profileDetailsComplete({ registration_number: 241300001, phone_number: null })).toBe(false);
    expect(profileDetailsComplete({ registration_number: 0, phone_number: 0 })).toBe(false);
    expect(profileDetailsState(null).missingRegistration).toBe(true);
  });

  it('order is Security PIN, then profile update, then home', () => {
    const layout = read('app/_layout.tsx');
    expect(layout.indexOf('<ProfileDetailsGate')).toBeLessThan(layout.indexOf('<RecoveryPinGate'));
    const gate = read('components/ProfileDetailsGate.tsx');
    expect(gate).toContain('zIndex: 80');
    expect(read('components/RecoveryPinGate.tsx')).toContain('zIndex: 85');
    expect(gate).not.toContain('>Sign out<');
    expect(gate).toContain('checkRegistrationNumberExists');
    expect(gate).toContain('checkPhoneExists');
  });

  it('restore page is skippable only after a clear warning', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('Skip restore');
    expect(gate).toContain('your old private data will be deleted');
    expect(gate).toContain('Yes, Delete My Old Data');
    expect(gate).toContain('startFreshPrivateData');
  });

  it('notification text is English in the app and send-push', () => {
    const local = read('lib/notificationService.ts');
    const server = read('supabase/functions/send-push/index.ts');
    expect(local).toContain("body: 'Sent you a message'");
    expect(local).toContain("title: 'Mood check-in'");
    expect(server).toContain("title: 'New message'");
    expect(server).toContain("title = 'New announcement'");
    expect(server).toContain("title = 'New community post'");
    expect(/[\u0900-\u097F]/.test(local + server)).toBe(false);
  });
});
