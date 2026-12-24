import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('student profile overlap fix', () => {
  it('Settings/Profile view badle to ScrollView naya banta hai, ghost overlap nahi', () => {
    const screen = read('src/features/student/screens/StudentSettingsScreen.tsx');
    expect(screen).toContain('<ScrollView key={view} removeClippedSubviews={false}');
    // ScrollView ke andar flex:1 container height rok kar
    // lamba content overlap karata tha.
    const container = screen.slice(screen.indexOf('settingContainer: {'));
    expect(container.slice(0, 300)).not.toContain('flex: 1');
  });

  it('Switch my role apne poore View mein, sirf Admin account ko', () => {
    const section = read('components/settings/AdminRoleSwitchSection.tsx');
    expect(section).toContain("width: '100%', alignSelf: 'stretch'");
    expect(section).not.toContain('return (<>');
    expect(section).toContain('if (!userId || !isAdminAccount) return null;');
    // Student Settings ke main view mein hi hai, Profile view mein nahi.
    const screen = read('src/features/student/screens/StudentSettingsScreen.tsx');
    const settingsView = screen.slice(
      screen.indexOf("view === 'settings' &&"),
      screen.indexOf("view === 'profile' &&"),
    );
    expect(settingsView).toContain('AdminRoleSwitchSection');
    const profileView = screen.slice(screen.indexOf("view === 'profile' &&"));
    expect(profileView).not.toContain('AdminRoleSwitchSection');
  });
});
