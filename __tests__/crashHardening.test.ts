import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) =>
  fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

// 21 Dec 2026: app khulte hi baar baar crash. Startup path par
// koi bhi native module missing/mismatch ho to woh poori app
// nahi gira sakta — notification, network banner aur security
// check sab guarded rahenge, aur font latke to splash nahi atkega.
describe('crash hardening: startup native modules guarded', () => {
  it('notification module load kabhi throw nahi karta', () => {
    for (const file of [
      'lib/notificationService.ts',
      'lib/sessionReminders.ts',
      'lib/useAppPermissions.ts',
    ]) {
      const src = read(file);
      expect(src).toContain("try {\n    return require('expo-notifications')");
      expect(src).toContain('catch {\n    return null;');
    }
  });

  it('notification handler top-level par guarded hai', () => {
    const src = read('lib/notificationService.ts');
    expect(src).toContain('try {\n  getNotificationsModule()?.setNotificationHandler({');
  });

  it('NetInfo subscription guarded hai', () => {
    const src = read('lib/networkStatus.ts');
    expect(src).toContain('try {\n  NetInfo.addEventListener');
  });

  it('jail-monkey/device top-level import nahi, lazy guarded hai', () => {
    const src = read('app/_layout.tsx');
    expect(src).not.toContain("from 'jail-monkey'");
    expect(src).not.toContain("from 'expo-device'");
    expect(src).toContain("require('jail-monkey')");
  });

  it('font latke to splash timeout se aage badhta hai', () => {
    const src = read('app/_layout.tsx');
    expect(src).toContain('fontTimedOut');
    expect(src).toContain('setTimeout(() => setFontTimedOut(true), 3000)');
  });

  it('R8 keep rules native libraries ko strip nahi karte', () => {
    const src = read('proguard-rules.pro');
    for (const cls of [
      'com.reactnativecommunity.netinfo.**',
      'com.reactnativecommunity.asyncstorage.**',
      'com.reactnativecommunity.slider.**',
      'com.horcrux.svg.**',
    ]) {
      expect(src).toContain(`-keep,allowoptimization class ${cls}`);
    }
  });
});
