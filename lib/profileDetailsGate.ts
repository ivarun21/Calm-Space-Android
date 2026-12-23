// Forgot Password tabhi hota hai jab profile mein registration
// number aur phone number dono saved hon (Varun, 23 Dec 2026).
// Jiske dono mein se kuch missing hai, use login ke baad pehle
// profile update karna hoga, bina update aage nahi badhega.
export interface ProfileDetailsState {
  registrationNumber: string;
  phoneNumber: string;
  missingRegistration: boolean;
  missingPhone: boolean;
}

function clean(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value).trim();
  // Purane accounts mein khaali jagah 0 pada milta hai.
  return text === '0' ? '' : text;
}

export function profileDetailsState(profile: {
  registration_number?: unknown;
  phone_number?: unknown;
} | null | undefined): ProfileDetailsState {
  const registrationNumber = clean(profile?.registration_number);
  const phoneNumber = clean(profile?.phone_number);
  return {
    registrationNumber,
    phoneNumber,
    missingRegistration: !registrationNumber,
    missingPhone: !phoneNumber,
  };
}

export function profileDetailsComplete(profile: {
  registration_number?: unknown;
  phone_number?: unknown;
} | null | undefined): boolean {
  const state = profileDetailsState(profile);
  return !state.missingRegistration && !state.missingPhone;
}
