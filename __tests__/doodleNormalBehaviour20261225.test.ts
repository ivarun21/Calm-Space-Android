import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('doodle normal behaviour 2026-12-25', () => {
  const screen = () => read('src/features/student/screens/DoodleScreen.tsx');

  it('smooth line: live aur commit ek hi quadratic path, tap par dot turant', () => {
    const s = screen();
    expect(s).toContain('function doodleSmoothPath');
    expect(s).toContain('doodleSmoothPath(livePointsRef.current)');
    expect(s).toContain('doodlePathForCommit(doodleSmoothPath(allPointsRef.current))');
    // Ek point par bhi line banti hai, dot ungli uthane se pehle dikhta hai.
    expect(s).toContain('pts.length === 1');
  });

  it('nakli beech points nahi, smooth curve kone nahi kaatti', () => {
    const s = screen();
    // 26 Dec 2026 video: nakli points path lamba karke line ko
    // ungli se peeche kar rahe the. Ab sirf asal points hain.
    expect(s).not.toContain('Math.floor(dist / 12)');
    expect(s).toContain('const minGap = 4 / zoomRef.current;');
  });

  it('pinch ungliyon ke beech anchor, pan had canvas size se', () => {
    const s = screen();
    expect(s).toContain('anchoredTx');
    expect(s).toContain('const limitX = (scale - 1) * cx');
    expect(s).not.toContain('220 * (scale - 1)');
  });

  it('canvas kinare nahi katte aur touch beech stroke me nahi chhinta', () => {
    const s = screen();
    expect(s).toContain('paddingHorizontal: 8, paddingBottom: 8');
    expect(s).toContain('onStartShouldSetResponder={() => true}');
    expect(s).toContain('onResponderTerminationRequest={() => false}');
  });
});
