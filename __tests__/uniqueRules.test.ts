import { duplicateMessage } from '@/lib/accountSettings';
import { courseValueFromList } from '@/constants/courses';
import { profileSeedFromUser } from '@/lib/ensureProfile';

describe('unique aur list wale niyam', () => {
  it('duplicate par aasan English message milta hai', () => {
    expect(duplicateMessage({ code: '23505', message: 'duplicate key profiles_username_unique_idx' }))
      .toBe('This username is already taken. Please choose another one.');
    expect(duplicateMessage({ code: '23505', details: 'Key (phone_number)=(9999999999) already exists' }))
      .toBe('This phone number is already used by another account.');
    expect(duplicateMessage({ code: '23505', details: 'Key (registration_number)=(123) already exists' }))
      .toBe('This registration number is already used by another account.');
    expect(duplicateMessage({ code: '23505', details: 'Key (email)=(a@b.com) already exists' }))
      .toBe('This email is already registered. Please log in instead.');
    expect(duplicateMessage({ code: '42501', message: 'permission denied' })).toBeNull();
  });

  it('course sirf list se hi chuna jata hai', () => {
    expect(courseValueFromList('ENGINEERING_TECHNOLOGY')).toBe('FACULTY_OF_ENGINEERING_TECHNOLOGY');
    expect(courseValueFromList('Faculty of Law')).toBe('FACULTY_OF_LAW');
    expect(courseValueFromList('B.Tech CSE')).toBeNull();
    expect(courseValueFromList('')).toBeNull();
  });

  it('galat DOB, phone aur list ke bahar ka course save nahi hota', () => {
    const seed = profileSeedFromUser({
      id: '12345678-1234-1234-1234-123456789abc',
      email: 'a@b.com',
      user_metadata: {
        registration_number: '12345',
        phone_number: '1234567890',
        course: 'My Own Course',
        date_of_birth: '31/02/2004',
      },
    });
    expect(seed?.phone_number).toBeUndefined();
    expect(seed?.course).toBeUndefined();
    expect(seed?.date_of_birth).toBeUndefined();
  });
});
