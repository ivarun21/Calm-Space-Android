// Registration number 2 se start hota hai (Varun, 25 Dec 2026).
// 2 ke alawa kisi aur se start ho to error "Wrong registration_number".
import { readFileSync } from 'fs';
import { join } from 'path';
import { validateRegistrationNumber } from '../lib/validation';

describe('registration number starts with 2', () => {
  it('2 se start wala sahi hai', () => {
    expect(validateRegistrationNumber('241302259')).toEqual({ ok: true, value: '241302259' });
  });

  it('2 ke alawa start wala galat hai', () => {
    for (const bad of ['9876543210', '12345', '900000101', '341302259']) {
      expect(validateRegistrationNumber(bad)).toEqual({ ok: false, error: 'Wrong registration_number' });
    }
  });

  it('har jagah wahi error dikhta hai', () => {
    const root = join(__dirname, '..');
    for (const file of [
      'components/ProfileDetailsGate.tsx',
      'src/features/auth/screens/LoginScreen.tsx',
    ]) {
      expect(readFileSync(join(root, file), 'utf8')).toContain('Wrong registration_number');
    }
    // Forgot/Recovery PIN aur Help central check ka error seedha
    // dikhate hain. Register page par registration number hi
    // nahi manga jata (Varun, 25 Dec 2026), woh Update Your
    // Profile page par bhara jata hai.
    for (const file of [
      'lib/forgotPassword.ts',
      'lib/helpMessage.ts',
    ]) {
      const src = readFileSync(join(root, file), 'utf8');
      expect(src).toContain('validateRegistrationNumber');
      expect(src).toMatch(/registrationCheck\.error|reg\.error/);
    }
  });
});
