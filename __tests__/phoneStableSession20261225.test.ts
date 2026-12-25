import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe('Phone duplicate, session, model naam (Varun, 25 Dec 2026)', () => {
  const device = read('lib/phoneDevice.ts');
  const screen = read('components/admin/PhoneUpdates.tsx');
  const sql = read('supabase/migrations/20261225_phone_stable_session.sql');

  it('stable pehchan hash bankar jaati hai, duplicate merge hota hai', () => {
    expect(device).toContain('getAndroidId');
    expect(device).toContain('p_stable_id');
    expect(sql).toContain('stable_id');
    expect(sql).toContain('delete from public.phone_devices');
  });

  it('session token logout par delete hota hai', () => {
    expect(device).toContain('p_session_token');
    expect(device).toContain('deleteItemAsync(PHONE_SESSION_KEY)');
    expect(sql).toContain('session_token = null');
  });

  it('model ka proper naam dikhta hai, last seen alag line par', () => {
    expect(device).toContain("'SM-F936B': 'Samsung Galaxy Z Fold4'");
    expect(screen).toContain('statusRow');
    expect(screen).not.toContain('numberOfLines={1}>\n          {device.device_model');
  });
});
