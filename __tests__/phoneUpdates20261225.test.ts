import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

// Varun (25 Dec 2026): Moderation me Reported Posts tab ke side me
// "Phone Updates" tab. Jo bhi login kare, phone ka naam, IP
// address, phone ka code aur kaunsa account login hai — list
// bane. Dusra section: jo user abhi online hain. Code system
// har kisi ko pata na ho.
describe('Phone Updates tab', () => {
  it('Moderation me Reported Posts ke side me Phone Updates tab hai', () => {
    const admin = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(admin).toContain("['reports', 'Reported Posts'], ['phones', 'Phone Updates']");
    expect(admin).toContain("moderationTab === 'phones'");
    expect(admin).toContain('<PhoneUpdates />');
  });

  it('list me phone naam, code, IP aur login account dikhta hai', () => {
    const tab = read('components/admin/PhoneUpdates.tsx');
    expect(tab).toContain('admin_phone_devices');
    expect(tab).toContain('device_name');
    expect(tab).toContain('Code: {device.device_code}');
    expect(tab).toContain('IP: {device.ip_address');
    expect(tab).toContain('Account: {device.user_name');
    expect(tab).toContain('Online Now');
    expect(tab).toContain('All Phones');
  });

  it('phone code khud banta hai, user ko kahin nahi dikhta', () => {
    const device = read('lib/phoneDevice.ts');
    expect(device).toContain('SecureStore');
    expect(device).toContain('record_phone_device');
    // Code sirf Phone Updates tab me dikhe; Settings jaisi aam
    // jagah par "Phone Code" nahi hona chahiye.
    const settings = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(settings).not.toContain('Phone Code');
  });

  it('login aur har heartbeat par phone register hota hai', () => {
    const usage = read('lib/appUsage.ts');
    expect(usage).toContain('registerPhoneDevice');
  });

  it('SQL: IP server pakadta hai, list sirf Support Team ko', () => {
    const sql = read('supabase/migrations/20261225_phone_devices.sql');
    expect(sql).toContain('x-forwarded-for');
    expect(sql).toContain('public.is_admin()');
    expect(sql).toContain('revoke all on table public.phone_devices from anon, authenticated');
  });
});
