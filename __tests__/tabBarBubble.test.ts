import { readFileSync } from 'fs';
import { join } from 'path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

// Varun (21 Dec 2026): screenshot jaisa glass pill effect, app ke
// apne pastel colour, tab bar ek jagah fixed, bubble click ke saath
// chale aur jahan ruke wahi tab khule.
describe('glass tab bar bubble', () => {
  const bar = read('components/GlassTabBar.tsx');

  it('bubble slides across tabs and the action runs when it stops', () => {
    expect(bar).toContain('styles.bubble');
    expect(bar).toContain('Animated.timing(bubbleX');
    expect(bar).toContain('slideBubbleTo(index, () => {');
    expect(bar).toContain('item.onPress();');
    // Latest tap wins, only the stopping tab opens.
    expect(bar).toContain('pendingTokenRef');
    expect(bar).toContain('if (pendingTokenRef.current !== token) return;');
  });

  it('door wala tab bhi utna hi tez hai, bubble time doori se nahi badhta', () => {
    // 1 se 4 par pehle 415ms lagta tha, wahi lag lagta tha.
    expect(bar).toContain('duration: 180');
    expect(bar).not.toContain('190 + 75 * steps');
    expect(bar).not.toContain('Math.min(420');
  });

  it('keeps the app pastel colours, no screenshot colours copied', () => {
    expect(bar).toContain('rgba(246,244,253,0.55)');
    expect(bar).toContain('rgba(147,197,253,0.60)');
    expect(bar).toContain("'#2E6BD8'");
    expect(bar).not.toContain('#FF2E88');
  });

  it('student home uses the same shared bar as every panel', () => {
    const student = read('src/features/student/screens/StudentHomeScreen.tsx');
    expect(student).toContain("import { GlassTabBar } from '@/components/GlassTabBar';");
    expect(student).toContain('<GlassTabBar');
    expect(student).not.toContain('BlurView');
  });

  it('tab screens turant badalti hain, purani screen ka ghost nahi dikhta', () => {
    const root = read('app/_layout.tsx');
    for (const name of [
      'student/(home)/student-home',
      'student/(home)/peer-screen',
      'student/(community)/buddy-connect',
      'student/(settings)/student-setting',
      'student/(support)/emergency',
    ]) {
      expect(root).toContain(`name="${name}" options={{ animation: 'none'`);
    }
    const expert = read('app/expert/_layout.tsx');
    expect(expert).toContain('name="(home)/expert-home" options={{ animation: \'none\'');
    expect(expert).toContain('name="(settings)/expert-setting" options={{ animation: \'none\'');
    const admin = read('app/admin/_layout.tsx');
    expect(admin).toContain('name="(dashboard)/admin-home" options={{ animation: \'none\'');
    expect(admin).toContain('name="(settings)/admin-setting" options={{ animation: \'none\'');
    expect(admin).toContain('name="(messages)/message" options={{ animation: \'none\'');
    expect(admin).toContain('name="(settings)/location" options={{ animation: \'none\'');
    expect(expert).toContain('name="(support)/emergency" options={{ animation: \'none\'');
    // Cross-fade kahin bacha nahi: wahi purani screen ko nayi
    // ke upar ghula kar dikhata tha.
    expect(root).not.toContain("animation: 'fade'");
    expect(expert).not.toContain("animation: 'fade'");
    expect(admin).not.toContain("animation: 'fade'");
  });
});
