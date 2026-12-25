import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

function tsxFiles(dir: string): string[] {
  return readdirSync(join(process.cwd(), dir)).flatMap((name) => {
    const rel = join(dir, name);
    return statSync(join(process.cwd(), rel)).isDirectory()
      ? tsxFiles(rel)
      : rel.endsWith('.tsx') ? [rel] : [];
  });
}

// Varun (25 Dec 2026): Security PIN page ka cross upar wali bar
// ke upar aa raha tha. Complete app mein har phone par button/
// data bar se neeche rahe, background colour upar tak rahe, aur
// koi aur cheez bhi upar tak ja rahi ho to woh bhi ruke.
describe('upar wali bar se neeche, har phone par', () => {
  it('topSafePadding phone ki asal upar wali jagah ginta hai', () => {
    const lib = read('lib/topSafePadding.ts');
    expect(lib).toContain('initialWindowMetrics?.insets.top');
    expect(lib).toContain('StatusBar.currentHeight');
  });

  it('PIN cross scroll ke bahar bar se neeche hai, top 0 nahi', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('top: topSafePadding(44, 12)');
    expect(gate).not.toContain("position: 'absolute', top: 0, right: 0");
    // Background gradient poori screen par upar tak waisa hi hai.
    expect(gate).toContain('styles.container');
  });

  it('koi screen purane StatusBar-only hisaab par nahi bachi', () => {
    const files = [...tsxFiles('src'), ...tsxFiles('components')];
    const stale = files.filter((f) => read(f).includes('StatusBar.currentHeight'));
    expect(stale).toEqual([]);
  });
});
