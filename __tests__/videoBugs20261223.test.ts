import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

describe('video bugs 23 Dec 2026', () => {
  it('tab ghost: KeepAliveTab absolute, inactive opacity 0, stack opaque', () => {
    const keep = read('components/KeepAliveTab.tsx');
    expect(keep).toContain("position: 'absolute'");
    expect(keep).toContain('opacity: active ? 1 : 0');
    expect(read('app/_layout.tsx')).toContain("backgroundColor: '#F0E7FA'");
    expect(read('app/_layout.tsx')).not.toContain("backgroundColor: 'transparent'");
  });

  it('inbox cache se instant, skeleton sirf pehle load par', () => {
    const msg = read('src/features/student/screens/MessagesScreen.tsx');
    expect(msg).toContain("peekScreenCache<ReceivedMessage[]>(signedInUserId, 'inbox')");
    expect(msg).toContain("saveScreenCache(profileId, 'inbox'");
    const consult = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(consult).toContain("'expert-inbox'");
  });

  it('logout par technical notification cleanup message nahi', () => {
    expect(read('src/features/admin/screens/AdminSettingsScreen.tsx')).not.toContain('Notification cleanup');
    expect(read('api/OtherMethods.ts')).not.toContain('Notification cleanup');
  });

  it('activity logs cache + loading me empty text nahi', () => {
    const logs = read('components/admin/ActivityLogs.tsx');
    expect(logs).toContain("'admin-recent-logs'");
    expect(logs).toContain('recentRows.length === 0 && !recentLoaded');
  });

  it('app update setting cache pehle dikhta hai', () => {
    const section = read('components/admin/AppVersionSettingsSection.tsx');
    expect(section).toContain('readCachedAppVersionConfig');
    expect(section.indexOf('readCachedAppVersionConfig()')).toBeLessThan(
      section.indexOf('fetchAppVersionConfig()', section.indexOf('readCachedAppVersionConfig()')),
    );
  });

  it('app usage aur system health cache persist', () => {
    expect(read('components/admin/AppUsageCard.tsx')).toContain("'admin-app-usage'");
    expect(read('components/admin/AdminOverview.tsx')).toContain('loadScreenCache');
    expect(read('components/admin/AdminOverview.tsx')).toContain('persist: true');
  });
});
