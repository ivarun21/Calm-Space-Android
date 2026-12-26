/**
 * Batch 4 (26 Dec 2026): Help Resolved state, galat saved
 * profile details par gate dobara, mood popup backdrop/skip.
 * Supabase/AsyncStorage mock hain: live data nahi chhoota.
 */
import * as fs from 'fs';
import * as path from 'path';

import {
  isHelpResolved,
  isMissingHelpStatusColumn,
  sortHelpByResolved,
  unresolvedHelpCount,
} from '@/lib/helpResolved';
import {
  isSavedRegistrationValid,
  profileDetailsComplete,
  profileDetailsState,
} from '@/lib/profileDetailsGate';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: { from: jest.fn() },
  SUPABASE_URL: 'https://example.supabase.co',
}));

const read = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('batch4 help resolved state', () => {
  it('resolved sirf status resolved par, column na ho to sab open', () => {
    expect(isHelpResolved({ status: 'resolved' })).toBe(true);
    expect(isHelpResolved({ status: 'open' })).toBe(false);
    expect(isHelpResolved({ status: null })).toBe(false);
    expect(isHelpResolved({})).toBe(false);
    expect(isMissingHelpStatusColumn({ code: '42703' })).toBe(true);
    expect(isMissingHelpStatusColumn({ code: 'PGRST204' })).toBe(true);
    expect(isMissingHelpStatusColumn({ code: '42501' })).toBe(false);
  });

  it('badge ginti unresolved ki, list mein unresolved pehle', () => {
    const rows = [
      { id: '1', status: 'resolved' },
      { id: '2', status: 'open' },
      { id: '3', status: null },
      { id: '4', status: 'resolved' },
    ];
    expect(unresolvedHelpCount(rows)).toBe(2);
    expect(sortHelpByResolved(rows).map((row) => row.id))
      .toEqual(['2', '3', '1', '4']);
  });

  it('client taiyaar hai, DB na ho to purana behaviour', () => {
    const help = read('components/admin/AdminHelpMessages.tsx');
    expect(help).toContain('Mark resolved');
    expect(help).toContain('Mark unresolved');
    expect(help).toContain('helpStatusAvailable');
    expect(help).toContain('isMissingHelpStatusColumn(result.error)');
    // Report fallback rows Help mein nahi, Reports mein hi.
    expect(help).toContain('isContentReportFallbackMessage(row.message)');
    const badges = read('lib/useAdminBadges.ts');
    expect(badges).toContain("status.is.null,status.neq.resolved");
    expect(badges).toContain("headCount('help',");
    expect(badges).toContain('CONTENT_REPORT_FALLBACK_PATTERN');
  });
});

describe('batch4 galat saved profile details par gate dobara', () => {
  const good = {
    registration_number: 241300001,
    phone_number: 9000000002,
    date_of_birth: '2004-01-15',
  };

  it('sahi details clear, 9-start saved registration bhi clear', () => {
    expect(profileDetailsComplete(good)).toBe(true);
    expect(profileDetailsComplete({
      ...good, registration_number: 900000001,
    })).toBe(true);
    expect(profileDetailsComplete({
      ...good, registration_number: 900000101,
    })).toBe(true);
    expect(isSavedRegistrationValid('241302259')).toBe(true);
    expect(isSavedRegistrationValid('900000001')).toBe(true);
  });

  it('galat saved phone gate clear nahi karta', () => {
    for (const phone of ['12345', '5123456789', 'abcdefghij', '900000000']) {
      expect(profileDetailsState({ ...good, phone_number: phone })
        .missingPhone).toBe(true);
      expect(profileDetailsComplete({ ...good, phone_number: phone }))
        .toBe(false);
    }
    // +91 wala sahi saved phone chalega.
    expect(profileDetailsComplete({
      ...good, phone_number: '+919000000002',
    })).toBe(true);
  });

  it('galat saved DOB gate clear nahi karta, prefill bhi nahi', () => {
    for (const dob of ['2004-02-30', '2999-01-01', '2020-01-01', '1900-01-01', '15/01/2004']) {
      const state = profileDetailsState({ ...good, date_of_birth: dob });
      expect(state.missingDateOfBirth).toBe(true);
      expect(state.dateOfBirth).toBe('');
    }
  });

  it('galat saved registration gate clear nahi karta', () => {
    for (const reg of ['12345', '341302259', '24AB0259', '0']) {
      expect(profileDetailsState({ ...good, registration_number: reg })
        .missingRegistration).toBe(true);
    }
    // Registration mein phone pada ho to woh bhi missing.
    expect(profileDetailsState({
      ...good, registration_number: good.phone_number,
    }).registrationIsPhone).toBe(true);
  });

  it('gate order PIN, details, Home, mood waisa hi; cache v3', () => {
    const gate = read('components/ProfileDetailsGate.tsx');
    expect(gate).toContain('calm.profileDetailsComplete.v3.');
    expect(gate).toContain('Wrong registration_number');
    expect(gate).toContain("reg.startsWith('9')");
    expect(gate).toContain('<DateField');
    const layout = read('app/_layout.tsx');
    expect(layout.indexOf('<ProfileDetailsGate'))
      .toBeLessThan(layout.indexOf('<RecoveryPinGate'));
  });
});

describe('batch4 mood backdrop sirf band, Skip hi skipped', () => {
  it('modal: backdrop/back onClose, Skip button hi onSkip', () => {
    const modal = read('components/student/MoodCheckInModal.tsx');
    expect(modal).toContain('onRequestClose={resetAndClose}');
    expect(modal).toContain('onPress={resetAndClose}');
    expect(modal).toContain('onPress={skipAndClose}');
    expect(modal).toContain('Skip for now');
    // Comment code se milta hai, ulta nahi bolta.
    expect(modal).not.toContain('Closing without choosing skips');
    expect(modal).toContain('dobara poochha');
    // Change button wapas nahi aaya.
    expect(modal).not.toContain('>Change<');
  });

  it('hook: skipped mark sirf dismiss (Skip button) par', () => {
    const hook = read('src/features/mood/hooks/useMoodTracking.ts');
    expect(hook).toContain(
      "recordMoodSlotHandled(userId, getTodayKey(), scheduleKey, 'skipped')");
    expect(hook).not.toContain(
      'Closing the popup without choosing is a skip');
    expect(hook).toContain('dobara poochha jayega');
  });
});
