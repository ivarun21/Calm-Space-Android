import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) =>
  readFileSync(join(process.cwd(), file), 'utf8');

// Varun (25 Dec 2026): toggle button single click me proper
// ON/OFF nahi ho raha. Version me app ka version aana chahiye:
// latest download hai to latest, purana hai to purana.
describe('Phone Updates toggle single click aur app version', () => {
  it('Admin phone ko zabardasti ON nahi dikhaya jata', () => {
    const tab = read('components/admin/PhoneUpdates.tsx');
    expect(tab).toContain('function updatesEnabled');
    expect(tab).not.toContain("user_type === 'ADMIN'");
    // Poori toggle row ek click me badalti hai.
    expect(tab).toContain('onPress={() => onToggle(device, !enabled)}');
    // Refresh purani list se click ko wapas nahi palatta.
    expect(tab).toContain('pendingTogglesRef');
  });

  it('version phone par installed app ka aata hai', () => {
    const device = read('lib/phoneDevice.ts');
    expect(device).toContain('installedAppVersion');
    // Native version pehle, taaki purana APK purana hi dikhe.
    expect(device.indexOf('nativeAppVersion')).toBeLessThan(
      device.indexOf('expoConfig?.version'),
    );
    expect(device).toContain('p_app_version: installedAppVersion()');
    const tab = read('components/admin/PhoneUpdates.tsx');
    expect(tab).toContain('Version: {versionText(device, ownCode)}');
    expect(tab).not.toContain('device.runtime_version ||');
  });

  it('SQL: heartbeat toggle ko khud ON nahi karta', () => {
    const sql = read(
      'supabase/migrations/20261225_phone_toggle_version_fix.sql',
    );
    expect(sql).toContain(
      'updates_enabled = public.phone_devices.updates_enabled,',
    );
    expect(sql).not.toContain("or coalesce(excluded.user_type = 'ADMIN'");
    expect(sql).toContain('admin_set_phone_updates');
    expect(sql).toContain('app_version = coalesce(excluded.app_version,');
  });
});
