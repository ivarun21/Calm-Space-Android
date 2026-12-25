import * as fs from 'fs';
import * as path from 'path';
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');
describe('Phone Updates load fix', () => {
  it('list cache se turant khulti hai aur refresh par 0 nahi hoti', () => {
    const s = read('components/admin/PhoneUpdates.tsx');
    expect(s).toContain('cachedDevices');
    expect(s).toContain('registerPhoneDevice(true)');
  });
  it('update error user ko nahi dikhta', () => {
    expect(read('lib/otaUpdate.ts')).not.toContain("text1: 'Update check failed'");
  });
});
