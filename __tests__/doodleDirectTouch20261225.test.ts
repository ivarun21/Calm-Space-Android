import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('Digital Doodle work area seedha touch (Varun, 25 Dec 2026)', () => {
  const screen = read('src/features/student/screens/DoodleScreen.tsx');
  it('canvas onTouch par hai, PanResponder/gesture-handler nahi', () => {
    expect(screen).toContain('onTouchStart={onCanvasTouchStart}');
    expect(screen).toContain('onTouchMove={onCanvasTouchMove}');
    expect(screen).toContain('onTouchEnd={onCanvasTouchEnd}');
    expect(screen).not.toContain('PanResponder.create');
    expect(screen).not.toContain('GestureDetector');
  });
  it('doodle screens par swipe-back band hai', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('name="student/(wellbeing)/doodle"');
    expect(layout).toContain('name="expert/(wellbeing)/doodle"');
    expect(layout.match(/gestureEnabled: false/g)?.length).toBeGreaterThanOrEqual(2);
  });
  it('doodle prefetch nahi hota', () => {
    expect(read('src/features/student/screens/StudentHomeScreen.tsx')).not.toContain("'/student/doodle',");
    expect(read('src/features/expert/screens/ExpertHomeScreen.tsx')).not.toContain("'/expert/doodle'");
  });
});
