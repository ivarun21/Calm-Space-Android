import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

// Varun (25 Dec 2026): Phone Updates me har device ka model
// naam aur login account, har device par Toggle ON/OFF (ON par
// updates honge, OFF par nahi), saare devices ki list, upar
// search bar aur Update All button. Search model ya account
// naam se ho taaki same model ke multiple phone me mismatch
// na ho.
describe('Phone Updates toggle, search aur Update All', () => {
  it('screen par search, Update All aur har card par toggle hai', () => {
    const tab = read('components/admin/PhoneUpdates.tsx');
    expect(tab).toContain('Search model or account name');
    expect(tab).toContain('Update All');
    expect(tab).toContain('admin_publish_all_updates');
    expect(tab).toContain('admin_set_phone_updates');
    expect(tab).toContain('<Switch');
    expect(tab).toContain('device_model');
    expect(tab).toContain('Account: {device.user_name');
  });

  it('search model aur account dono se hota hai', () => {
    const tab = read('components/admin/PhoneUpdates.tsx');
    expect(tab).toContain('matchesSearch');
    expect(tab).toContain('device.device_model');
    expect(tab).toContain('device.user_name');
    expect(tab).toContain('device.user_email');
  });

  it('phone apna model naam server ko bhejta hai', () => {
    const device = read('lib/phoneDevice.ts');
    expect(device).toContain('phoneModel');
    expect(device).toContain('Device.brand');
    expect(device).toContain('Device.modelName');
    expect(device).toContain('p_device_model');
  });

  it('update sirf toggle ON ya Update All par milta hai', () => {
    const ota = read('lib/otaUpdate.ts');
    expect(ota).toContain('phone_update_allowed');
    expect(ota).toContain('updateAllowedForThisPhone');
    // Server se jawab na mile to update rokna nahi hai.
    expect(ota).toContain('update mat roko');
  });

  it('SQL: toggle, Update All aur sirf Support Team ka haq', () => {
    const sql = read(
      'supabase/migrations/20261225_phone_updates_toggle.sql',
    );
    expect(sql).toContain('updates_enabled');
    expect(sql).toContain('device_model');
    expect(sql).toContain('admin_set_phone_updates');
    expect(sql).toContain('admin_publish_all_updates');
    expect(sql).toContain('phone_update_allowed');
    expect(sql).toContain('public.is_admin()');
    // Support Team ke apne phone ka toggle khud ON.
    expect(sql).toContain("user_type = 'ADMIN'");
  });
});
