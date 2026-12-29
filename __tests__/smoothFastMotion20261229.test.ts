import * as fs from 'fs';
import * as path from 'path';

const read = (file: string) =>
  fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

describe('smooth fast motion', () => {
  it('screen transition chhota fade hai, tab screen turant badalti hai', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain("animation: reducedMotion ? 'none' : 'fade'");
    expect(layout).toContain('animationDuration: MOTION.screenMs');
    expect(layout).toContain('name="student/(home)/student-home" options={{ animation: \'none\' }}');
    expect(read('lib/motion.ts')).toContain('screenMs: 160');
  });

  it('tab bubble tez hai aur blur halka hai', () => {
    const bar = read('components/GlassTabBar.tsx');
    expect(bar).toContain('duration: 160');
    expect(bar).toContain('duration: 110');
    expect(bar).toContain('intensity={55}');
    expect(bar).toContain('useNativeDriver: true');
  });

  it('icon par hamesha chalne wala loop nahi hai', () => {
    const icon = read('components/AppIcon.tsx');
    expect(icon).not.toContain('Animated.loop');
    expect(icon).not.toContain('Animated.timing');
  });
});
