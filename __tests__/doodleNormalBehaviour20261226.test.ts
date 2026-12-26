import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun video 26 Dec 2026: Doodle line ungli ke peeche ruk-ruk
// kar jump karti thi, sab panels me. Wajah: har touch event par
// poori lambi SVG line dobara banti/parse hoti thi. Student,
// Peer aur Expert ek hi DoodleScreen use karte hain.
describe('doodle normal behaviour 2026-12-26', () => {
  const s = read('src/features/student/screens/DoodleScreen.tsx');

  it('ek frame me ek hi live redraw, touch event par nahi', () => {
    expect(s).toContain('requestAnimationFrame');
    expect(s).toContain('if (liveFrameRef.current !== null) return;');
    expect(s).toContain('cancelAnimationFrame(liveFrameRef.current)');
  });

  it('live path chhota rehta hai, purana hissa chunk me', () => {
    expect(s).toContain('livePointsRef.current.length >= 70');
    expect(s).toContain('addChunk(doodleSmoothPath(livePointsRef.current))');
    // Commit poora stroke ek hi banta hai, undo waisa hi.
    expect(s).toContain('doodlePathForCommit(doodleSmoothPath(allPointsRef.current))');
  });

  it('canvas touch apne paas rakhta hai, beech me nahi chhinta', () => {
    expect(s).toContain('onStartShouldSetResponder={() => true}');
    expect(s).toContain('onMoveShouldSetResponder={() => true}');
    expect(s).toContain('onResponderTerminationRequest={() => false}');
    expect(s).toContain('onTouchStart={onCanvasTouchStart}');
    expect(s).not.toContain('PanResponder.create');
    expect(s).not.toContain('GestureDetector');
  });

  it('Student aur Expert ek hi screen, fix sab panels par', () => {
    expect(read('app/student/(wellbeing)/doodle.tsx')).toContain('DoodleScreen');
    expect(read('app/expert/(wellbeing)/doodle.tsx')).toContain('DoodleScreen');
  });
});
