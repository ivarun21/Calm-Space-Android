import * as fs from 'fs';
import * as path from 'path';

// One back button everywhere: screens use the shared BackButton
// (sirf arrow) instead of their own '<', '← Back' or icon-only
// variants. The mandala editor is excluded on purpose (artwork area
// is never touched without separate approval).
const root = path.join(__dirname, '..');

function tsxFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(full);
    return entry.name.endsWith('.tsx') ? [full] : [];
  });
}

describe('back button sync', () => {
  const files = ['src', 'components', 'app']
    .flatMap((d) => tsxFiles(path.join(root, d)))
    .filter((f) => !f.includes('mandala'));

  it('no screen renders its own back glyph', () => {
    const offenders = files.filter((f) => {
      const text = fs.readFileSync(f, 'utf8');
      return text.includes('← Back') || text.includes("{'<'}") || text.includes("'< Back'");
    });
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });

  it('every Go back control is the shared BackButton', () => {
    const offenders = files.filter((f) => {
      if (f.endsWith('components/BackButton.tsx')) return false;
      const text = fs.readFileSync(f, 'utf8');
      return text.includes('accessibilityLabel="Go back"') && !text.includes('<BackButton');
    });
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });

  it('back circle ek hi size hai, squeeze nahi hota', () => {
    const btn = fs.readFileSync(path.join(root, 'components/BackButton.tsx'), 'utf8');
    expect(btn).toContain('width: 48');
    expect(btn).toContain('height: 48');
    expect(btn).toContain('hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}');
    expect(btn).not.toContain('>Back</Text>');
    expect(btn).toContain('flexShrink: 0');
  });

  it('purana pill padding arrow ko nahi dabata (Expert chat)', () => {
    const btn = fs.readFileSync(path.join(root, 'components/BackButton.tsx'), 'utf8');
    // padding: 0 akela kaafi nahi: screen ka paddingHorizontal usse
    // jeet jata hai, isliye specific padding bhi zero hona chahiye.
    expect(btn).toContain('paddingHorizontal: 0');
    expect(btn).toContain('paddingVertical: 0');
    const expertChat = fs.readFileSync(
      path.join(root, 'src/features/expert/screens/ExpertChatScreen.tsx'), 'utf8');
    const style = expertChat.match(/backButton: \{([^}]*)\}/)?.[1] ?? '';
    expect(style).not.toContain('padding');
    expect(style).toContain('marginBottom: 15');
  });

  it('koi screen apna icon-only back nahi banati', () => {
    const offenders = files.filter((f) => {
      if (f.endsWith('components/BackButton.tsx')) return false;
      const text = fs.readFileSync(f, 'utf8');
      return text.includes('accessibilityLabel="Back"')
        || text.includes('‹ Activity Logs');
    });
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });

  it('mood grid shows all moods in 3 + 3 + 2 rows', () => {
    const grid = fs.readFileSync(path.join(root, 'components/student/MoodGrid.tsx'), 'utf8');
    expect(grid).toContain('MOOD_EMOJIS.slice(0, 3)');
    expect(grid).toContain('MOOD_EMOJIS.slice(3, 6)');
    expect(grid).toContain('MOOD_EMOJIS.slice(6, 8)');
    const modal = fs.readFileSync(path.join(root, 'components/student/MoodCheckInModal.tsx'), 'utf8');
    expect(modal).toContain('<MoodGrid');
    const calendar = fs.readFileSync(path.join(root, 'components/student/MoodCalendar.tsx'), 'utf8');
    expect(calendar).toContain('<MoodGrid');
    expect(calendar).not.toContain('More…');
  });
});
