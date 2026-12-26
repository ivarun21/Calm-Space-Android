import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('Admin Personal Settings corner DP (Varun, 26 Dec 2026)', () => {
  it('header corner par DP nahi hai, main DP neeche hai', () => {
    const screen = read('src/features/admin/screens/AdminPersonalSettingsScreen.tsx');
    expect(screen).not.toContain('cornerDp');
    expect(screen).toContain('ProfileProgressRing');
    expect(screen).toContain('<View style={{ width: 48 }} />');
  });
});
