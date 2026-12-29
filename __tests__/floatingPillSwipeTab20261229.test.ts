import * as fs from 'fs';
import * as path from 'path';
import {
  fireTabSwipe,
  hasTabSwipe,
  isTabSwipeMove,
  registerTabSwipe,
  tabSwipeDirection,
} from '../lib/tabSwipe';

const read = (file: string) =>
  fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

describe('floating pill + animated icon + swipe tabs', () => {
  it('bar kinaro se detached capsule hai', () => {
    const bar = read('components/GlassTabBar.tsx');
    expect(bar).toContain('paddingHorizontal: 20');
    expect(bar).toContain('borderRadius: 999');
    expect(bar).toContain('position: \'absolute\'');
  });

  it('selected icon animate hota hai, halka native driver', () => {
    const bar = read('components/GlassTabBar.tsx');
    expect(bar).toContain('AnimatedTabIcon');
    expect(bar).toContain('Animated.spring(scale');
    expect(bar).toContain('useNativeDriver: true');
    expect(bar).toContain('<UnreadBadge count={item.badge ?? 0} />');
  });

  it('swipe sirf saaf dayein-bayein chaal par pakda jata hai', () => {
    expect(isTabSwipeMove(-80, 10)).toBe(true);
    expect(isTabSwipeMove(10, -80)).toBe(false);
    expect(isTabSwipeMove(-40, 30)).toBe(false);
    expect(tabSwipeDirection(-90, 5, -0.2)).toBe(1);
    expect(tabSwipeDirection(90, 5, 0.2)).toBe(-1);
    expect(tabSwipeDirection(-30, 5, -0.1)).toBe(0);
    expect(tabSwipeDirection(-90, 80, -0.5)).toBe(0);
  });

  it('handler na ho to swipe kuch nahi karta (chat screens)', () => {
    registerTabSwipe(null);
    expect(hasTabSwipe()).toBe(false);
    expect(() => fireTabSwipe(1)).not.toThrow();
    const seen: number[] = [];
    registerTabSwipe((direction) => seen.push(direction));
    fireTabSwipe(1);
    fireTabSwipe(-1);
    expect(seen).toEqual([1, -1]);
    registerTabSwipe(null);
  });

  it('chat/message par swipe register nahi hota, bar fixed rehta hai', () => {
    const fixed = read('components/FixedTabBar.tsx');
    expect(fixed).toContain("active !== 'messages'");
    expect(fixed).toContain("active !== 'sos'");
    expect(fixed).toContain('<GlassTabBar items={items} hidden={!route} />');
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('tabSwipeResponder.panHandlers');
    expect(layout).toContain('<FixedTabBar />');
  });
});
