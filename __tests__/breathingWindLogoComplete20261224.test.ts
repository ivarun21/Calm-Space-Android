import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Wind logo ka upar wala curl viewBox se bahar ja raha tha
// (arc ka top y=-2 tha), isliye logo kata hua dikhta tha.
// Ab saari lines stroke samet viewBox ke andar hain.
describe('breathing wind logo complete dikhta hai', () => {
  it('Student aur Expert home par curl viewBox ke andar hai', () => {
    for (const p of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
    ]) {
      const s = read(p);
      expect(s).toContain('viewBox="0 0 48 36"');
      expect(s).toContain('M5 14h21a6 6 0 1 0-6-6');
      expect(s).toContain('M3 22h29a6 6 0 1 1-6 6');
      expect(s).not.toContain('M4 10h22a6 6 0 1 0-6-6');
    }
  });

  it('Breathing screen aur AppIcon par bhi curl kata nahi hai', () => {
    for (const p of [
      'src/features/toolkit/screens/toolkit-breathing.tsx',
      'components/AppIcon.tsx',
    ]) {
      const s = read(p);
      expect(s).toContain('viewBox="0 0 52 40"');
      expect(s).toContain('M5 14h24a6 6 0 1 0-6-6');
      expect(s).toContain('M5 24h32a6 6 0 1 1-6 6');
      expect(s).not.toContain('a7 7 0 1');
    }
  });
});
