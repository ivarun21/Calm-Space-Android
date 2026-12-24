import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// Digital Doodle ka work area kaam nahi kar raha tha (Varun,
// 24 Dec 2026). Drawing SVG par aane ke baad touch parent View
// par chale gaye the aur upar ki SVG layers ungli ke touch rok
// rahi thi. Fix: SVG layers pointerEvents none, aur ek ungli ka
// stroke PanResponder khud leta hai.
describe('doodle work area touch', () => {
  const src = read('src/features/student/screens/DoodleScreen.tsx');

  it('canvas PanResponder se stroke leta hai', () => {
    expect(src).toContain('PanResponder.create');
    expect(src).toContain('onStartShouldSetPanResponder: () => true');
    expect(src).toContain('onPanResponderGrant: handleTouchStart');
    expect(src).toContain('onPanResponderMove: handleTouchMove');
    expect(src).toContain('panHandlers={panResponderRef.current.panHandlers}');
  });

  it('SVG layers touch nahi rokti', () => {
    expect(src.match(/pointerEvents="none"/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('title center aur drawing function waise hi hain', () => {
    expect(src).toContain("textAlign: 'center'");
    expect(src).toContain('doodlePathForCommit');
    expect(src).toContain('handleUndo');
    expect(src).toContain('handleRedo');
  });
});
