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
    dateOfBirth,
    missingRegistration: !registrationNumber,
    missingPhone: !phoneNumber,
    missingDateOfBirth: !dateOfBirth,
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
