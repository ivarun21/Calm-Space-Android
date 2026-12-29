import * as fs from 'fs';
import * as path from 'path';
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 29 Dec 2026: Skip for now button nahi; box ke bahar
// click se band; pending raha to agli login par phir poochho.
describe('mood no-skip 2026-12-29', () => {
  it('modal me Skip nahi, backdrop band karta hai', () => {
    const modal = read('components/student/MoodCheckInModal.tsx');
    expect(modal).not.toContain('Skip for now');
    expect(modal).toContain('style={StyleSheet.absoluteFill}');
    expect(modal).toContain('onPress={resetAndClose}');
  });
  it('band karna pending rakhta hai, sirf isi login chup', () => {
    const hook = read('src/features/mood/hooks/useMoodTracking.ts');
    expect(hook).toContain('dismissedThisLogin.current.keys.add');
    expect(hook).not.toContain("'skipped')");
  });
});
