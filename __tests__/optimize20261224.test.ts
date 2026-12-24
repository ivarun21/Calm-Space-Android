import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { getGreeting, timeOfDayIcon } from '@/lib/greeting';
import {
  ADMIN_ACCOUNT_EMAIL, isAdminAccount, isAdminAccountEmail,
} from '@/lib/adminAccount';

// 24 Dec 2026 optimize pass: dead code gaya, typing lag aur
// bina-wajah ke fetch/poll kam hue, assets halke hue. Behaviour
// aur UI wahi hai — ye test wahi pakka karta hai ki gaya hua
// code wapas na aaye aur naye raaste bane rahen.
const root = join(__dirname, '..');
const read = (file: string) => readFileSync(join(root, file), 'utf8');

describe('dead files aur exports gaye', () => {
  it('pakka dead files maujood nahi hain', () => {
    for (const file of [
      'src/features/admin/hooks/useAdminDashboard.ts',
      'api/ExpertMessages.ts',
      'src/components/AnimatedBackground.tsx',
      'components/AnimatedBackground.tsx',
      'src/components/ThemedText.tsx',
    ]) {
      expect(existsSync(join(root, file))).toBe(false);
    }
  });

  it('dead exports wapas nahi aaye', () => {
    const utils = read('src/shared/utils.ts');
    for (const name of [
      'uploadMediaToSupabase', 'pickMediaFromGallery',
      'getSupabaseErrorMessage', 'base64ToUint8Array',
      'formatTimeOnly', 'formatSeconds',
    ]) {
      expect(utils).not.toContain(name);
    }
    // Use hone wale helpers bane hain.
    expect(utils).toContain('export const formatTime');
    expect(utils).toContain('export const formatRelativeTime');
    expect(read('api/Profile.ts')).not.toContain('useSaveProfileChanges');
    const refresh = read('constants/RefreshConfig.ts');
    expect(refresh).not.toContain('RefreshModes');
    expect(refresh).not.toContain('getRefreshInterval');
    expect(refresh).toContain('CLIENT_LIST_REFRESH_INTERVAL');
    const globalStyles = read('constants/GlobalStyles.ts');
    expect(globalStyles).not.toContain('withDefaultFont');
    expect(globalStyles).toContain('title:');
    expect(globalStyles).toContain('body:');
  });

  it('unused dependency aur stale doctor exclude gaya', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.dependencies).not.toHaveProperty(
      '@openspacelabs/react-native-zoomable-view');
    expect(JSON.stringify(pkg)).not.toContain('react-native-chart-kit');
    expect(read('package-lock.json')).not.toContain('zoomable-view');
  });
});

describe('performance raaste', () => {
  it('Expert chat rows memo hain, list derivations memo hain', () => {
    const chat = read('src/features/expert/screens/ExpertChatScreen.tsx');
    expect(chat).toContain('const MessageRow = memo(');
    expect(chat).toContain('useMemo(\n        () => withDateSeparators(visibleMessages)');
    expect(chat).toContain('messagesById(visibleMessages), [visibleMessages]');
    expect(chat).toContain('const renderMessageItem = useCallback(');
    expect(chat).toContain('data={listItems}');
    // Realtime asal raasta, poll fallback 60 second.
    expect(chat).toContain('}, 60_000);');
  });

  it('AuthProvider value memo hai', () => {
    const auth = read('src/providers/AuthProvider.tsx');
    expect(auth).toContain(
      'const value = useMemo(() => ({ session, loading }), [session, loading]);');
    expect(auth).toContain('<AuthContext.Provider value={value}>');
  });

  it('expert community feed sirf tab khulne par fetch hoti hai', () => {
    const hook = read('src/features/community/hooks/useCommunity.ts');
    expect(hook).toContain('enabled: Boolean(viewerId) && enabled,');
    const home = read('src/features/expert/screens/ExpertHomeScreen.tsx');
    expect(home).toContain(
      "useCommunity(profile?.registration_number?.toString(), activeTab === 'community')");
  });

  it('community poll fallback 45 second hai, realtime waisa hi', () => {
    for (const file of [
      'src/features/student/screens/BuddyConnectScreen.tsx',
      'components/expert/ExpertCommunityTab.tsx',
      'src/features/admin/hooks/useAdminCommunity.ts',
    ]) {
      const source = read(file);
      expect(source).toContain('45_000');
      expect(source).not.toContain('15_000');
      expect(source).toContain("table: 'community_post'");
    }
  });

  it('journal derived lists memo hain', () => {
    const journal = read('src/features/student/screens/JournalScreen.tsx');
    expect(journal).toContain('const filteredJournal = useMemo(');
    expect(journal).toContain('const filteredGratitude = useMemo(');
    expect(journal).toContain('const entryDates = useMemo(');
    expect(journal).toContain('{sortedGratitude.map(');
  });
});

describe('duplicate helpers ek jagah', () => {
  it('greeting aur icon dono home screens shared lib se lete hain', () => {
    for (const file of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
    ]) {
      const source = read(file);
      expect(source).toContain(
        "import { getGreeting, timeOfDayIcon } from '@/lib/greeting';");
      expect(source).not.toContain('function getGreeting()');
      expect(source).not.toContain('function timeOfDayIcon()');
    }
    expect(getGreeting(new Date(2026, 11, 24, 9))).toBe('Morning Calm');
    expect(getGreeting(new Date(2026, 11, 24, 13))).toBe('Afternoon Calm');
    expect(getGreeting(new Date(2026, 11, 24, 18))).toBe('Evening Calm');
    expect(getGreeting(new Date(2026, 11, 24, 22))).toBe('Night Calm');
    expect(timeOfDayIcon(new Date(2026, 11, 24, 6)).name)
      .toBe('weather-sunset-up');
    expect(timeOfDayIcon(new Date(2026, 11, 24, 12)).name)
      .toBe('weather-sunny');
    expect(timeOfDayIcon(new Date(2026, 11, 24, 18)).name)
      .toBe('weather-sunset-down');
    expect(timeOfDayIcon(new Date(2026, 11, 24, 23)).name)
      .toBe('weather-night');
  });

  it('admin email sirf lib/adminAccount me likha hai', () => {
    for (const file of [
      'lib/adminUserManage.ts', 'lib/adminUpdates.ts',
      'lib/adminAccountSafety.ts', 'lib/adminRoleSwitch.ts',
      'src/providers/AuthProvider.tsx',
    ]) {
      expect(read(file)).not.toContain(ADMIN_ACCOUNT_EMAIL);
    }
    expect(isAdminAccountEmail(ADMIN_ACCOUNT_EMAIL)).toBe(true);
    expect(isAdminAccountEmail('student@sgtuniversity.org')).toBe(false);
    expect(isAdminAccountEmail(null)).toBe(false);
    expect(isAdminAccount({ email: ADMIN_ACCOUNT_EMAIL, type: 'STUDENT' }))
      .toBe(true);
    expect(isAdminAccount({ email: 'a@b.c', type: 'ADMIN' })).toBe(true);
    expect(isAdminAccount({ email: 'a@b.c', type: 'STUDENT' })).toBe(false);
    expect(isAdminAccount(null)).toBe(false);
  });
});

describe('assets halke hue', () => {
  it('lofi wahi file reference hoti hai', () => {
    expect(existsSync(join(root, 'assets/sounds/lofi.mp3'))).toBe(true);
    expect(read('src/features/toolkit/screens/toolkit-breathing.tsx'))
      .toContain('assets/sounds/lofi.mp3');
  });

  it('profile par 20 profile photos hain, app logo nahi', () => {
    const list = read('constants/ProfilePhotos.ts');
    expect(list).toContain('assets/images/profile/pic1.png');
    expect(list).toContain('assets/images/profile/pic20.png');
    expect(list).not.toContain('logo2.png');
    expect(existsSync(join(root, 'assets/images/profile/pic1.png'))).toBe(true);
  });

  it('breathing ka logo wind lines hai, toolkit cards par logo/icon', () => {
    const icon = read('components/AppIcon.tsx');
    expect(icon).toContain("name === 'breathing'");
    expect(icon).toContain('M4 22h34a7 7 0 1 1-7 7');
    const modal = read('components/student/ToolkitModal.tsx');
    expect(modal).toContain('<AppIcon');
    expect(modal).not.toContain('assets/images');
  });
});
