import * as fs from 'fs';
import * as path from 'path';

// Emoji UI se bahar: har jagah saaf vector icon (Ionicons).
// Mood wale emoji sirf data key hain (purane entries unhi se pehchane
// jaate hain); screen par genuine yellow MoodIcon hi dikhta hai.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const EMOJI = /[\u{1F000}-\u{1FAFF}\u2600-\u27BF\u2B00-\u2BFF\u23F0-\u23FF]/u;
const MOOD_KEYS = /[😄🙂😐😔😡😰😖🥱]/gu;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(rel);
    return /\.(ts|tsx)$/.test(entry.name) ? [rel] : [];
  });
}

describe('emoji ki jagah vector icons', () => {
  it('app/components/src/lib mein koi emoji nahi bacha', () => {
    const offenders: string[] = [];
    for (const dir of ['app', 'components', 'src', 'lib']) {
      for (const file of sourceFiles(dir)) {
        read(file).split('\n').forEach((line, index) => {
          if (line.includes('LOCKED_TEXT_LEGACY')) return;
          if (EMOJI.test(line.replace(MOOD_KEYS, ''))) {
            offenders.push(`${file}:${index + 1}`);
          }
        });
      }
    }
    expect(offenders).toEqual([]);
  });

  it('online session, countries aur world par globe icon hai', () => {
    expect(read('src/features/expert/screens/ExpertClientsScreen.tsx')).toContain('globe-outline');
    expect(read('src/features/toolkit/screens/toolkit-focus.tsx')).toContain('globe-outline');
    expect(read('src/features/toolkit/screens/toolkit-grounding.tsx')).toContain('globe-outline');
  });

  it('locked placeholder saaf text hai, purana roop bhi pehchana jata hai', () => {
    const crypto = read('lib/privateDataCrypto.ts');
    expect(crypto).toContain("export const LOCKED_TEXT = 'Private';");
    expect(crypto).toContain('isLockedText');
  });
});

describe('self-help toolkit list', () => {
  it('Breathing toolkit list mein nahi, Home button waise hi hai', () => {
    expect(read('components/student/ToolkitModal.tsx')).not.toContain("name: 'Breathing'");
    expect(read('src/features/student/screens/StudentHomeScreen.tsx')).toContain('/student/toolkit-breathing');
  });
});
