// Forgot Password tabhi hota hai jab profile mein registration
// number, phone number aur date of birth teeno saved hon
// (Varun, 23 Dec 2026; DOB 25 Dec 2026). Jiske inmein se kuch
// missing hai, use login ke baad pehle profile update karna
// hoga, bina update aage nahi badhega.
//
// Kuch users ke registration number mein unka phone number hi
// pada milta hai (Varun, 25 Dec 2026): woh asal registration
// number nahi hai, isliye use missing maana jata hai aur user
// ko sahi registration number bharna padta hai.
//
// Galat saved details bhi missing hi hain (Batch 4, 26 Dec
// 2026): pehle sirf khaali check hota tha, isliye galat format
// wala phone (5 se start, kam digit), na-mumkin DOB
// (30 Feb, future, age 16 se kam/100 se zyada) ya galat
// registration gate clear kar deta tha aur Forgot Password
// baad mein fail hota tha. Ab saved value wahi validation
// pass kare jo Update Your Profile submit par lagti hai,
// warna page dobara khulega. Ek chhoot: pehle se saved
// 9-start registration (Admin/Test One) bina badle chalega,
// naya/badla hua registration 2 se hi start hoga.
import { validateDateOfBirth, validatePhone } from './validation';

export interface ProfileDetailsState {
  registrationNumber: string;
  phoneNumber: string;
  dateOfBirth: string;
  missingRegistration: boolean;
  missingPhone: boolean;
  missingDateOfBirth: boolean;
  registrationIsPhone: boolean;
}

function clean(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value).trim();
  // Purane accounts mein khaali jagah 0 pada milta hai.
  return text === '0' ? '' : text;
}

function cleanDob(value: unknown): string {
  const text = clean(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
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
  const phoneNumber = clean(profile?.phone_number);
  const rawRegistration = clean(profile?.registration_number);
  const registrationIsPhone = !!rawRegistration && rawRegistration === phoneNumber;
  const registrationNumber = registrationIsPhone ? '' : rawRegistration;
  const dateOfBirth = cleanDob(profile?.date_of_birth);
  return {
    registrationNumber,
    phoneNumber,
    // Galat DOB calendar mein prefill nahi hogi: khaali box se
    // sahi date chunna padega, galat date chupke se save nahi
    // hogi.
    dateOfBirth: validateDateOfBirth(dateOfBirth).ok ? dateOfBirth : '',
    missingRegistration: !isSavedRegistrationValid(registrationNumber),
    missingPhone: !validatePhone(phoneNumber).ok,
    missingDateOfBirth: !validateDateOfBirth(dateOfBirth).ok,
    registrationIsPhone,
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
