import { readFileSync } from 'fs';
import { join } from 'path';
import { profileDetailsComplete, profileDetailsState } from '@/lib/profileDetailsGate';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

describe('compulsory profile details gate', () => {
  it('missing registration or phone means update is compulsory', () => {
    expect(profileDetailsComplete({ registration_number: 241300001, phone_number: 9000000002, date_of_birth: '2004-01-15' })).toBe(true);
    expect(profileDetailsComplete({ registration_number: null, phone_number: 9000000002, date_of_birth: '2004-01-15' })).toBe(false);
    expect(profileDetailsComplete({ registration_number: 241300001, phone_number: null, date_of_birth: '2004-01-15' })).toBe(false);
    expect(profileDetailsComplete({ registration_number: 241300001, phone_number: 9000000002 })).toBe(false);
    expect(profileDetailsState({ registration_number: 241300001, phone_number: 9000000002 }).missingDateOfBirth).toBe(true);
    expect(profileDetailsComplete({ registration_number: 0, phone_number: 0 })).toBe(false);
    expect(profileDetailsState(null).missingRegistration).toBe(true);
  });

  it('registration number mein phone number pada ho to missing maana jata hai', () => {
    const state = profileDetailsState({
      registration_number: 9000000002, phone_number: 9000000002, date_of_birth: '2004-01-15',
    });
    expect(state.registrationIsPhone).toBe(true);
    expect(state.missingRegistration).toBe(true);
    expect(state.registrationNumber).toBe('');
    expect(state.phoneNumber).toBe('9000000002');
    expect(profileDetailsComplete({
      registration_number: 9000000002, phone_number: 9000000002, date_of_birth: '2004-01-15',
    })).toBe(false);
    const gate = read('components/ProfileDetailsGate.tsx');
    expect(gate).toContain('Date of Birth');
    expect(gate).toContain('patch.dateOfBirth = dobValue');
    expect(gate).toContain('Registration number cannot be your phone number');
  });

  it('purani details alag format mein hon to missing nahi, ek baar normalize save (28 Dec 2026)', () => {
    const state = profileDetailsState({
      registration_number: '2413 00001', phone_number: '+91 90000 00002',
      date_of_birth: '15/01/2004',
    });
    expect(state.registrationNumber).toBe('241300001');
    expect(state.phoneNumber).toBe('9000000002');
    expect(state.dateOfBirth).toBe('2004-01-15');
    expect(state.missingRegistration).toBe(false);
    expect(state.missingPhone).toBe(false);
    expect(state.missingDateOfBirth).toBe(false);
    expect(state.needsNormalizationSave).toBe(true);
    expect(profileDetailsComplete({
      registration_number: '2413-00001', phone_number: '919000000002',
      date_of_birth: '15-01-2004',
    })).toBe(true);
    // Sahi format pehle se ho to dobara save/gate nahi.
    expect(profileDetailsState({
      registration_number: 241300001, phone_number: 9000000002,
      date_of_birth: '2004-01-15',
    }).needsNormalizationSave).toBe(false);
    // Admin/Test One ka saved 9-start bina badle chalega.
    expect(profileDetailsComplete({
      registration_number: 900000001, phone_number: 9000000002,
      date_of_birth: '2004-01-15',
    })).toBe(true);
    // Purana saved employee number 2 se start na ho tab bhi
    // asal details hain, gate dobara maangkar nahi atkega.
    expect(profileDetailsState({
      registration_number: 123456789, phone_number: 9000000002,
      date_of_birth: '2004-01-15',
    }).missingRegistration).toBe(false);
    // 0-wala phone aur YYYY/MM/DD DOB bhi complete hain.
    expect(profileDetailsComplete({
      registration_number: 21625, phone_number: '09000000002',
      date_of_birth: '1998/02/04',
    })).toBe(true);
  });

  it('gate sirf missing/galat field maangta hai, sahi saved dobara nahi', () => {
    const gate = read('components/ProfileDetailsGate.tsx');
    expect(gate).toContain('{missing.registration && <>');
    expect(gate).toContain('{missing.phone && <>');
    expect(gate).toContain('{missing.dateOfBirth && <>');
    expect(gate).toContain('needsNormalizationSave');
    expect(gate).toContain('profileDetailsComplete(updated as never)');
    expect(gate).toContain('calm.profileDetailsComplete.v6.');
    expect(gate).not.toContain('Please wait');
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

  it('restore skip par purana data delete kabhi nahi (26 Dec 2026)', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('Skip restore');
    expect(gate).toContain('will not be deleted');
    expect(gate).toContain('Continue Without Restoring');
    expect(gate).toContain('keepOldPrivateDataAfterSkip');
    expect(gate).not.toContain('Delete My Old Data');
    expect(gate).not.toContain('startFreshPrivateData');
  });

  it('notification text is English in the app and send-push', () => {
    const local = read('lib/notificationService.ts');
    const server = read('supabase/functions/send-push/index.ts');
    expect(local).toContain("body: 'Sent you a message'");
    expect(local).toContain("title: 'Mood check-in'");
    expect(server).toContain("title: senderName || 'New message'");
    expect(server).toContain("body: 'Sent you a message'");
    expect(server).toContain("title = 'New announcement'");
    expect(server).toContain("title = 'New community post'");
    expect(/[\u0900-\u097F]/.test(local + server)).toBe(false);
  });
});

describe('profile gate kabhi stuck nahi (29 Dec 2026)', () => {
  it('normalization save fail, check fail aur duplicate check fail gate nahi rokte', () => {
    const gate = read('components/ProfileDetailsGate.tsx');
    expect(gate).toContain('fail ho tab bhi gate band');
    expect(gate).toContain('attempts >= 3');
    expect(gate).toContain('save aage badhega');
    expect(gate).toContain('Sirf badla hua field bhejo');
    expect(gate).toContain('updateDetailsMutate(patch), 15000');
  });
});

describe('profile save fail fix (29 Dec 2026)', () => {
  it('phone text jata hai, identity local session se, ek field fail baaki nahi rokta', () => {
    const api = read('api/Profile.ts');
    expect(api).toContain('phone_number: String(data.phoneNumber)');
    expect(api).not.toContain('phone_number = Number(data.phoneNumber)');
    expect(api).toContain('supabase.auth.getSession()');
    expect(api).toContain('ek-ek karke save karo');
    expect(api).toContain('Koi user/data delete nahi hota');
    const gate = read('components/ProfileDetailsGate.tsx');
    expect(gate).toContain('connection sirf tab bolo');
    expect(gate).toContain('Please check them and try again');
  });
});

describe('profile save session restore (29 Dec 2026)', () => {
  it('backup restore/refresh pehle, expired sirf sab fail par', () => {
    const api = read('api/Profile.ts');
    expect(api).toContain('ensureProfileSession');
    expect(api).toContain('readSessionBackup()');
    expect(api).toContain('supabase.auth.setSession');
    expect(api).toContain('supabase.auth.refreshSession');
    expect(api).toContain('turant expired mat bolo');
    expect(api).toContain('wahi save dobara try karo');
  });
});

describe('session expired + Need Help (29 Dec 2026)', () => {
  it('ek hi shared restore, maujooda session pehle, token dobara nahi', () => {
    const ensure = read('lib/ensureSession.ts');
    expect(ensure).toContain('ek samay par ek hi try');
    expect(ensure).toContain('Maujooda session hi sabse naya hai');
    expect(ensure).toContain('backup.refresh_token !== current?.refresh_token');
    expect(ensure).toContain('wahi refresh token dobara use karna');
    expect(read('api/Profile.ts')).toContain('ensureSession(userId)');
    expect(read('src/providers/AuthProvider.tsx')).toContain('ensureSession(');
    expect(read('lib/ensureProfile.ts')).toContain('ensureSession(user.id)');
  });

  it('Update Profile ke neeche Need Help, help panel Admin ko jata hai', () => {
    const gate = read('components/ProfileDetailsGate.tsx');
    expect(gate).toContain('Need Help?');
    expect(gate).toContain("router.push('/help' as never)");
    expect(gate.indexOf('Save and Continue')).toBeLessThan(gate.indexOf('Need Help?'));
    const help = read('src/features/public/screens/HelpScreen.tsx');
    expect(help).toContain('ensureSession()');
    expect(help).toContain("requestEventPush('help_request', helpId)");
  });
});
