// Forgot Password tabhi hota hai jab profile mein registration
// number, phone number aur date of birth teeno saved hon
// (Varun, 23 Dec 2026; DOB 25 Dec 2026). Jiske inmein se kuch
// missing hai, use login ke baad pehle profile update karna
// hoga, bina update aage nahi badhega.
//
// Purane users ki details database mein alag format mein mil
// sakti hain (Varun, 28 Dec 2026): phone +91 ke saath, DOB
// DD/MM/YYYY mein, registration mein space/hyphen. Woh asal
// details hain, missing nahi — pehle normalize karo, ek baar
// sahi format mein save kar do, phir gate dobara nahi aayega.
// Sirf jo asal mein missing/galat hai, wahi dobara maango.
//
// Kuch users ke registration number mein unka phone number hi
// pada milta hai (Varun, 25 Dec 2026): woh asal registration
// number nahi hai, isliye use missing maana jata hai aur user
// ko sahi registration number bharna padta hai.
//
// Galat saved details bhi missing hi hain (Batch 4, 26 Dec
// 2026): galat format wala phone (5 se start, kam digit),
// na-mumkin DOB (30 Feb, future, age 16 se kam/100 se zyada)
// ya galat registration gate clear nahi karega. Ek chhoot:
// pehle se saved 9-start registration (Admin/Test One) bina
// badle chalega, naya/badla hua registration 2 se hi start
// hoga.
import { validateDateOfBirth, validatePhone } from './validation';

export interface ProfileDetailsState {
  registrationNumber: string;
  phoneNumber: string;
  dateOfBirth: string;
  missingRegistration: boolean;
  missingPhone: boolean;
  missingDateOfBirth: boolean;
  registrationIsPhone: boolean;
  /** Teeno sahi hain par database format purana hai: ek baar
   * normalized save karke hamesha ke liye theek kar do. */
  needsNormalizationSave: boolean;
}

function clean(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value).trim();
  // Purane accounts mein khaali jagah 0 pada milta hai.
  return text === '0' ? '' : text;
}

/** Registration: space/hyphen hatao, numeric column ka ".0" bhi. */
function cleanRegistration(value: unknown): string {
  return clean(value).replace(/[\s-]/g, '').replace(/\.0+$/, '');
}

/** Phone: sahi ho to normalized 10-digit, warna prefill ke liye
 * saaf kiya hua purana value. */
function cleanPhone(value: unknown): string {
  const raw = clean(value).replace(/\.0+$/, '');
  const check = validatePhone(raw);
  return check.ok ? check.value : raw.replace(/[\s()-]/g, '').replace(/^\+91/, '');
}

/** DOB purane formaton se ISO (YYYY-MM-DD) mein badlo. */
function cleanDob(value: unknown): string {
  const text = clean(value);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${month}-${day}`;
  }
  return '';
}

/**
 * Saved registration sahi hai ya nahi: sirf digit, zero nahi,
 * aur 2 se start — ya pehle se saved 9-start wala (Admin/Test
 * One) bina badle. Phone number wala registration yahan nahi
 * aata, woh pehle hi missing maana ja chuka hota hai.
 */
export function isSavedRegistrationValid(value: string): boolean {
  if (!/^\d+$/.test(value)) return false;
  if (!Number.isSafeInteger(Number(value)) || Number(value) === 0) {
    return false;
  }
  return value.startsWith('2') || value.startsWith('9');
}

export function profileDetailsState(profile: {
  registration_number?: unknown;
  phone_number?: unknown;
  date_of_birth?: unknown;
} | null | undefined): ProfileDetailsState {
  const phoneNumber = cleanPhone(profile?.phone_number);
  const rawRegistration = cleanRegistration(profile?.registration_number);
  const registrationIsPhone = !!rawRegistration && rawRegistration === phoneNumber;
  const registrationNumber = registrationIsPhone ? '' : rawRegistration;
  const dateOfBirth = cleanDob(profile?.date_of_birth);
  const missingRegistration = !isSavedRegistrationValid(registrationNumber);
  const missingPhone = !validatePhone(phoneNumber).ok;
  const missingDateOfBirth = !validateDateOfBirth(dateOfBirth).ok;
  const complete = !missingRegistration && !missingPhone && !missingDateOfBirth;
  return {
    registrationNumber,
    phoneNumber,
    // Galat DOB calendar mein prefill nahi hogi: khaali box se
    // sahi date chunna padega, galat date chupke se save nahi
    // hogi.
    dateOfBirth: missingDateOfBirth ? '' : dateOfBirth,
    missingRegistration,
    missingPhone,
    missingDateOfBirth,
    registrationIsPhone,
    needsNormalizationSave: complete && (
      clean(profile?.registration_number) !== registrationNumber
      || clean(profile?.phone_number) !== phoneNumber
      || clean(profile?.date_of_birth).slice(0, 10) !== dateOfBirth
    ),
  };
}

export function profileDetailsComplete(profile: {
  registration_number?: unknown;
  phone_number?: unknown;
  date_of_birth?: unknown;
} | null | undefined): boolean {
  const state = profileDetailsState(profile);
  return !state.missingRegistration && !state.missingPhone && !state.missingDateOfBirth;
}
