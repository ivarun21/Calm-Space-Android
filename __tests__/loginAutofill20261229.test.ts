import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

// Varun, 29 Dec 2026: login screen par email/registration
// autofill ho. Aakhri safal login wala identifier surakshit
// khaane se pehle se bhara aaye, password phone ke apne
// autofill se aaye, user badal sake.
describe('Login autofill', () => {
  it('identifier SecureStore mein yaad rehta hai, password kabhi nahi', () => {
    const lib = read('lib/loginAutofill.ts');
    expect(lib).toContain('SecureStore.getItemAsync');
    expect(lib).toContain('SecureStore.setItemAsync');
    expect(lib).not.toContain('AsyncStorage');
    expect(lib).not.toMatch(/save.*password/i);
  });

  it('login screen khulte hi saved identifier bhar jata hai, typing par nahi chadhta', () => {
    const login = read('src/features/auth/screens/LoginScreen.tsx');
    expect(login).toContain('readSavedLoginIdentifier()');
    expect(login).toContain('loginEditedRef');
    expect(login).toContain('saveLoginIdentifier(parsedInput.value)');
  });

  it('Android/iOS autofill hint username aur current-password ke hain', () => {
    const login = read('src/features/auth/screens/LoginScreen.tsx');
    expect(login).toContain('autoComplete="username"');
    expect(login).toContain('textContentType="username"');
    expect(login).toContain('autoComplete="current-password"');
    expect(login).toContain('textContentType="password"');
    expect(login.match(/importantForAutofill="yes"/g)?.length).toBe(2);
  });

  it('cross dabane par box aur saved autofill dono clear hote hain', () => {
    const lib = read('lib/loginAutofill.ts');
    const login = read('src/features/auth/screens/LoginScreen.tsx');
    expect(lib).toContain('clearSavedLoginIdentifier');
    expect(lib).toContain('SecureStore.deleteItemAsync');
    expect(login).toContain('name="close-circle"');
    expect(login).toContain("setLoginInput('')");
    expect(login).toContain('clearSavedLoginIdentifier()');
  });
});
