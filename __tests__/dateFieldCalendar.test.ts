import * as fs from 'fs';
import * as path from 'path';
import {
  formatDateFieldValue,
  parseDateFieldValue,
} from '@/components/DateField';

const read = (rel: string) =>
  fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

// Varun (21 Dec 2026): jahan bhi date daalna aaye, input box par
// click karte hi calendar open hona chahiye.
describe('date input par click = calendar', () => {
  it('format/parse dono format mein sahi hai', () => {
    const date = new Date(2004, 0, 5);
    expect(formatDateFieldValue(date, 'DD/MM/YYYY')).toBe('05/01/2004');
    expect(formatDateFieldValue(date, 'YYYY-MM-DD')).toBe('2004-01-05');
    expect(parseDateFieldValue('05/01/2004', 'DD/MM/YYYY')?.getFullYear()).toBe(2004);
    expect(parseDateFieldValue('2004-01-05', 'YYYY-MM-DD')?.getDate()).toBe(5);
    expect(parseDateFieldValue('31/02/2004', 'DD/MM/YYYY')).toBeNull();
    expect(parseDateFieldValue('', 'YYYY-MM-DD')).toBeNull();
  });

  it('teeno date jagah DateField use karti hain, type wala box nahi', () => {
    const settings = read('components/settings/AccountSettingsSection.tsx');
    expect(settings).toContain('<DateField label="Date of Birth"');
    expect(settings).not.toContain('placeholder="DD/MM/YYYY" placeholderTextColor');

    const forgot = read('src/features/auth/screens/ForgotPasswordScreen.tsx');
    expect(forgot).toContain('<DateField label="Date of Birth"');
    expect(forgot).not.toContain("field('Date of Birth'");

    const pinGate = read('components/RecoveryPinGate.tsx');
    expect(pinGate).toContain('<DateField label="Date of Birth"');
    expect(pinGate).not.toContain("field('Date of Birth'");
  });

  it('calendar mein saal aage-peeche ja sakte hain', () => {
    const picker = read('components/DatePickerModal.tsx');
    expect(picker).toContain('accessibilityLabel="Previous year"');
    expect(picker).toContain('accessibilityLabel="Next year"');
  });
});
