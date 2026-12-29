import {
  effectiveAppVersion,
  PLAY_STORE_MARKET_URL,
  PLAY_STORE_WEB_URL,
  UPDATE_SNOOZE_MS,
  cacheAppVersionConfig,
  decideAppUpdate,
  isUpdateSnoozed,
  parseAppVersionConfig,
  resolveNativeAppVersion,
  readCachedAppVersionConfig,
  validateAppVersionInput,
} from '@/lib/appUpdate';

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStorage.set(key, value);
  }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn() } }));
jest.mock('expo-application', () => ({
  nativeBuildVersion: '24', nativeApplicationVersion: '2.0.4',
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { nativeBuildVersion: null, nativeApplicationVersion: null },
}));

const config = {
  latestVersionCode: 23,
  minSupportedVersionCode: 20,
  updateMessage: 'Naya version aa gaya hai.',
};

describe('app update check', () => {
  it('parses a database row and trims the message', () => {
    expect(parseAppVersionConfig({
      latest_version_code: 23,
      min_supported_version_code: 20,
      update_message: '  Update kar lo  ',
    })).toEqual({ ...config, updateMessage: 'Update kar lo' });
    expect(parseAppVersionConfig({
      latest_version_code: '23',
      min_supported_version_code: '20',
      update_message: null,
    })).toEqual({ ...config, updateMessage: null });
  });

  it('galat ya ulti setting par kabhi block nahi hota', () => {
    expect(parseAppVersionConfig(null)).toBeNull();
    expect(parseAppVersionConfig({})).toBeNull();
    expect(parseAppVersionConfig({
      latest_version_code: 0, min_supported_version_code: 0,
    })).toBeNull();
    expect(parseAppVersionConfig({
      latest_version_code: 20, min_supported_version_code: 23,
    })).toBeNull();
    expect(decideAppUpdate(20, null)).toEqual({ kind: 'none' });
    expect(decideAppUpdate(0, config)).toEqual({ kind: 'none' });
  });

  it('naya version ho to optional, bahut purana ho to force', () => {
    expect(decideAppUpdate(23, config)).toEqual({ kind: 'none' });
    expect(decideAppUpdate(24, config)).toEqual({ kind: 'none' });
    expect(decideAppUpdate(22, config).kind).toBe('optional');
    expect(decideAppUpdate(20, config).kind).toBe('optional');
    expect(decideAppUpdate(19, config).kind).toBe('force');
    expect(decideAppUpdate(16, config).kind).toBe('force');
  });

  it('abhi ke 2.0.0 / code 20 par seed setting se koi block nahi', () => {
    const seed = parseAppVersionConfig({
      latest_version_code: 20,
      min_supported_version_code: 16,
      update_message: 'Calm Space ka naya version aa gaya hai.',
    });
    expect(decideAppUpdate(20, seed)).toEqual({ kind: 'none' });
    expect(decideAppUpdate(16, seed).kind).toBe('optional');
  });

  it('agla security update compulsory, phir normal, zyada purana phir force', () => {
    // Agla Play version code 21: latest aur minimum dono 21.
    const compulsory = {
      latestVersionCode: 21, minSupportedVersionCode: 21, updateMessage: null,
    };
    expect(decideAppUpdate(20, compulsory).kind).toBe('optional');
    expect(decideAppUpdate(19, compulsory).kind).toBe('force');
    expect(decideAppUpdate(16, compulsory).kind).toBe('force');
    expect(decideAppUpdate(21, compulsory)).toEqual({ kind: 'none' });
    // Uske baad sirf latest badha: normal banner, Later chalega.
    const normal = {
      latestVersionCode: 24, minSupportedVersionCode: 21, updateMessage: null,
    };
    expect(decideAppUpdate(21, normal).kind).toBe('optional');
    expect(decideAppUpdate(23, normal).kind).toBe('optional');
    expect(decideAppUpdate(24, normal)).toEqual({ kind: 'none' });
    // Latest/min dono 24: pichhla 23 soft banner (atkega nahi,
    // Play par update der se dikhta hai), 22 se purana force.
    const tooOld = {
      latestVersionCode: 24, minSupportedVersionCode: 24, updateMessage: null,
    };
    expect(decideAppUpdate(23, tooOld).kind).toBe('optional');
    expect(decideAppUpdate(22, tooOld).kind).toBe('force');
    expect(decideAppUpdate(24, tooOld)).toEqual({ kind: 'none' });
  });

  it('setting phone mein save rehti hai, network na ho tab bhi force', async () => {
    mockStorage.clear();
    expect(await readCachedAppVersionConfig()).toBeNull();
    const compulsory = {
      latestVersionCode: 21, minSupportedVersionCode: 21, updateMessage: null,
    };
    await cacheAppVersionConfig(compulsory);
    const cached = await readCachedAppVersionConfig();
    expect(cached).toEqual(compulsory);
    expect(decideAppUpdate(19, cached).kind).toBe('force');
  });

  it('version OTA/Firebase se nahi badhta, sirf native Play build', () => {
    expect(effectiveAppVersion({ code: 23, name: '2.0.3' }, true))
      .toEqual({ code: 23, name: '2.0.3' });
    expect(effectiveAppVersion({ code: 23, name: '2.0.3' }, false))
      .toEqual({ code: 23, name: '2.0.3' });
    expect(effectiveAppVersion({ code: 24, name: '2.0.4' }, false))
      .toEqual({ code: 24, name: '2.0.4' });
    const latest24 = { latestVersionCode: 24, minSupportedVersionCode: 24, updateMessage: null };
    expect(decideAppUpdate(23, latest24).kind).toBe('optional');
    expect(decideAppUpdate(24, latest24)).toEqual({ kind: 'none' });
  });

  it('Settings version 0 nahi: OTA mein Constants khaali ho to asal native', () => {
    // Wajah: OTA bundle mein Constants.nativeBuildVersion null aaya,
    // purana code use 0 bana kar dikha raha tha.
    expect(resolveNativeAppVersion({
      applicationCode: '24', applicationName: '2.0.4',
      constantsCode: null, constantsName: null,
    })).toEqual({ code: 24, name: '2.0.4' });
    expect(resolveNativeAppVersion({
      applicationCode: null, applicationName: null,
      constantsCode: '23', constantsName: '2.0.3',
    })).toEqual({ code: 23, name: '2.0.3' });
    const footer = fs.readFileSync(
      path.join(__dirname, '..', 'components/settings/AppVersionFooter.tsx'), 'utf8',
    );
    expect(footer).toContain('version.code > 0');
  });

  it('Later dabane par wahi update ek din chup, naya version phir dikhega', () => {
    const now = 1_000_000_000;
    expect(isUpdateSnoozed({ versionCode: 23, at: now }, 23, now + 1000)).toBe(true);
    expect(isUpdateSnoozed({ versionCode: 23, at: now }, 24, now + 1000)).toBe(false);
    expect(isUpdateSnoozed({ versionCode: 23, at: now }, 23, now + UPDATE_SNOOZE_MS)).toBe(false);
    expect(isUpdateSnoozed(null, 23, now)).toBe(false);
  });

  it('Update button seedha Play Store le jata hai', () => {
    expect(PLAY_STORE_MARKET_URL).toBe('market://details?id=com.calmspace.helpdeskapp');
    expect(PLAY_STORE_WEB_URL)
      .toBe('https://play.google.com/store/apps/details?id=com.calmspace.helpdeskapp');
  });

  it('admin setting jaanch: galat number aur khud ko band karna mana hai', () => {
    const base = { updateMessage: '', currentVersionCode: 20 };
    expect(validateAppVersionInput({ ...base, latestVersionCode: '', minSupportedVersionCode: '16' }).ok)
      .toBe(false);
    expect(validateAppVersionInput({ ...base, latestVersionCode: '23', minSupportedVersionCode: '24' }).ok)
      .toBe(false);
    // Admin ke phone se bada minimum use khud force screen par fasa dega.
    const selfBlock = validateAppVersionInput({
      ...base, latestVersionCode: '23', minSupportedVersionCode: '21',
    });
    expect(selfBlock.ok).toBe(false);
    expect(validateAppVersionInput({
      latestVersionCode: '23',
      minSupportedVersionCode: '20',
      updateMessage: '  Update kar lo  ',
      currentVersionCode: 20,
    })).toEqual({
      ok: true,
      config: { latestVersionCode: 23, minSupportedVersionCode: 20, updateMessage: 'Update kar lo' },
    });
  });

  it('gate app mein laga hai aur force screen par helpline hai', () => {
    const root = path.join(__dirname, '..');
    const layout = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
    const gate = fs.readFileSync(path.join(root, 'components/AppUpdateGate.tsx'), 'utf8');
    const adminSettings = fs.readFileSync(
      path.join(root, 'src/features/admin/screens/AdminSettingsScreen.tsx'), 'utf8',
    );
    expect(layout).toContain('<AppUpdateGate />');
    expect(gate).toContain('Please update Calm Space');
    expect(gate).toContain('CRISIS_HELPLINES');
    expect(gate).toContain('Update Now');
    expect(gate).toContain('BackHandler');
    expect(gate).toContain('readCachedAppVersionConfig');
    expect(gate).toContain('Later');
    expect(adminSettings).toContain('<AppVersionSettingsSection />');
  });

  it('migration: ek row, padhna khula, badalna sirf admin, seed 20/16', () => {
    const sql = fs.readFileSync(
      path.join(__dirname, '..', 'supabase/migrations/20261217_app_version.sql'), 'utf8',
    );
    expect(sql).toContain('create table if not exists public.app_version');
    expect(sql).toContain('latest_version_code');
    expect(sql).toContain('min_supported_version_code');
    expect(sql).toContain('true, 20, 16');
    expect(sql).toContain('to anon, authenticated');
    expect(sql).toContain('with check (public.is_admin())');
    expect(sql).toContain('using (public.is_admin())');
  });
});
