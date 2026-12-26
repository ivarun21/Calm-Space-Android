import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('Admin Personal Settings locked details (Varun, 26 Dec 2026)', () => {
  it('Admin page locks details', () => {
    const screen = read('src/features/admin/screens/AdminPersonalSettingsScreen.tsx');
    expect(screen).toContain('lockedDetails');
  });
  it('locked: no Export, no Save, fields not editable', () => {
    const section = read('components/settings/AccountSettingsSection.tsx');
    expect(section).toContain('if (detailsLocked) return;');
    expect(section).toContain('editable={!detailsLocked}');
    expect(section).toContain('disabled={detailsLocked}');
    // Export aur Save dono locked par chhupe hain
    expect(section.match(/\{!lockedDetails && \(/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
