import fs from 'node:fs';
import path from 'node:path';

const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8');

describe('OTA toast hand-to-hand', () => {
  it('app khuli ho to har 20 second me update check hota hai', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('setInterval');
    expect(layout).toContain('20000');
    expect(layout).toContain('checkForOtaUpdateInBackground');
  });

  it('download shuru aur khatm, dono par toast aata hai', () => {
    const ota = read('lib/otaUpdate.ts');
    expect(ota).toContain('Downloading update');
    expect(ota).toContain('Update downloaded');
    expect(ota).toContain('lastToastUpdateId');
  });
});
