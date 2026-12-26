import { profileCompletionPercent } from '@/lib/profileCompletion';

describe('profile completion percent', () => {
  it('har bhari information ke 20 percent', () => {
    expect(profileCompletionPercent(null)).toBe(0);
    expect(profileCompletionPercent({})).toBe(0);
    expect(profileCompletionPercent({ bio: 'Hello' })).toBe(20);
    expect(profileCompletionPercent({
      bio: 'Hello', phone_number: 9999999999, username: 'varun',
    })).toBe(60);
    expect(profileCompletionPercent({
      bio: 'Hello', phone_number: '9999999999', username: 'varun',
      course: 'FACULTY_OF_ENGINEERING', date_of_birth: '2004-02-01',
    })).toBe(100);
  });

  it('khali jagah wali information nahi ginti', () => {
    expect(profileCompletionPercent({
      bio: '   ', phone_number: '', username: null,
      course: undefined, date_of_birth: '',
    })).toBe(0);
  });
});
