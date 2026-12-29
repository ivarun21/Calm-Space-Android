import { readFileSync } from 'fs';
import { join } from 'path';
import {
  legacyProfilePatch, normalizeLegacyDob, normalizeLegacyPhone,
  normalizeLegacyProfile, normalizeLegacyRegistration,
} from '@/lib/legacyProfileNormalize';
import {
  normalizeLegacyNotificationSetting, normalizeLegacyReminderHour,
} from '@/lib/accountSettings';
import { normalizeSlotDate } from '@/lib/bookingSlots';
import { profileCompletionPercent } from '@/lib/profileCompletion';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

describe('purana user naye format par (29 Dec 2026)', () => {
  it('phone, registration aur DOB har purane format se normalize', () => {
    expect(normalizeLegacyPhone('+91 90000 00002')).toBe('9000000002');
    expect(normalizeLegacyPhone('09000000002')).toBe('9000000002');
    expect(normalizeLegacyRegistration('2413-00001')).toBe('241300001');
    expect(normalizeLegacyDob('04/02/1998')).toBe('1998-02-04');
    expect(normalizeLegacyDob('1998/2/4')).toBe('1998-02-04');
    expect(normalizeLegacyDob('31/02/1998')).toBe('');
  });

  it('profile defaults naye user jaise, asal data delete nahi', () => {
    const profile = normalizeLegacyProfile({
      id: 'abcdef12-3456', name: '  Old   User ', username: 'Old User',
      type: 'expert', registration_number: '21625',
      course: 'Faculty of Engineering Technology',
      phone_number: '+919000000002', date_of_birth: '04/02/1998',
      email: 'OLD@EXAMPLE.COM', profile_picture_index: null, bio: '  hi  ',
    });
    expect(profile.name).toBe('Old User');
    expect(profile.username).toBe('olduser');
    expect(profile.type).toBe('EXPERT');
    expect(profile.course).toBe('FACULTY_OF_ENGINEERING_TECHNOLOGY');
    expect(profile.phone_number).toBe(9000000002);
    expect(profile.date_of_birth).toBe('1998-02-04');
    expect(profile.profile_picture_index).toBe(0);
    expect(profile.bio).toBe('hi');
  });

  it('patch sirf pehchani value badalta hai, khaali ko nahi chhuta', () => {
    expect(legacyProfilePatch({
      id: 'abcdef12', username: 'Old User', course: 'engineering-technology',
      registration_number: '2413 00001', phone_number: '919000000002',
      date_of_birth: '15/01/2004',
    })).toEqual({
      registrationNumber: '241300001', phoneNumber: '9000000002',
      dateOfBirth: '2004-01-15', username: 'olduser',
      course: 'FACULTY_OF_ENGINEERING_TECHNOLOGY',
    });
    expect(legacyProfilePatch({ id: 'abcdef12' })).toEqual({ username: 'u_abcdef12' });
  });

  it('settings aur slot purani value naye default par', () => {
    expect(normalizeLegacyNotificationSetting('off')).toBe(false);
    expect(normalizeLegacyNotificationSetting('')).toBe(true);
    expect(normalizeLegacyReminderHour(3)).toBe(8);
    expect(normalizeLegacyReminderHour(18)).toBe(18);
    expect(normalizeSlotDate('29-12-2026')).toBe('2026-12-29');
    expect(normalizeSlotDate('2026-12-29T00:00:00Z')).toBe('2026-12-29');
  });

  it('completion purana format gin-ta hai, 0 nahi', () => {
    expect(profileCompletionPercent({
      bio: 'hi', phone_number: '+919000000002', username: 'old',
      course: 'ENGINEERING_TECHNOLOGY', date_of_birth: '04/02/1998',
    })).toBe(100);
    expect(profileCompletionPercent({ phone_number: 0, date_of_birth: '0' })).toBe(0);
  });

  it('gate peeche normalize karta hai, migration delete nahi karti', () => {
    const gate = read('components/ProfileDetailsGate.tsx');
    expect(gate).toContain('legacyProfilePatch(data)');
    expect(gate).toContain('calm.profileDetailsComplete.v6.');
    const migration = read('supabase/migrations/20261229_old_user_normalize.sql');
    expect(migration.toLowerCase()).not.toContain('delete from');
    expect(migration).toContain('is_available = false');
  });
});
