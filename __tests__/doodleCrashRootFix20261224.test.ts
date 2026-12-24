import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Doodle khulte hi poori app crash ho rahi thi. Screen native
// Skia canvas par thi aur uska fallback hooks ke baad tha, isliye
// kabhi chal hi nahi sakta tha. Root fix: drawing SVG par hai,
// jo poori app me pehle se surakshit chal raha hai. Student aur
// Expert dono panel yahi ek screen use karte hain.
describe('doodle crash root fix', () => {
  const src = read('src/features/student/screens/DoodleScreen.tsx');

  it('doodle native Skia canvas use nahi karta', () => {
    expect(src).not.toContain('@shopify/react-native-skia');
    expect(src).not.toContain('SkiaApi');
    expect(src).toContain("from 'react-native-svg'");
  });

  it('drawing, undo/redo, clear, share sab SVG strokes par hai', () => {
    expect(src).toContain('doodlePathForCommit');
    expect(src).toContain('livePointsRef');
    expect(src).toContain('handleUndo');
    expect(src).toContain('handleRedo');
    expect(src).toContain('collapsable={false}');
  });

  it('Student aur Expert dono panel yahi screen kholte hain', () => {
    expect(existsSync(join(process.cwd(), 'app/student/(wellbeing)/doodle.tsx'))).toBe(true);
    expect(existsSync(join(process.cwd(), 'app/expert/(wellbeing)/doodle.tsx'))).toBe(true);
    expect(read('app/student/(wellbeing)/doodle.tsx')).toContain('DoodleScreen');
    expect(read('app/expert/(wellbeing)/doodle.tsx')).toContain('DoodleScreen');
  });
});
