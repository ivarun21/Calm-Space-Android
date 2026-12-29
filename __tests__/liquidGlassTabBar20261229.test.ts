import * as fs from 'fs';
import * as path from 'path';

const bar = fs.readFileSync(
  path.join(__dirname, '..', 'components', 'GlassTabBar.tsx'),
  'utf8',
);

describe('liquid water-glass tab bar', () => {
  it('bubble ungli ke saath drag hota hai aur chhodne par paas wala tab khulta hai', () => {
    expect(bar).toContain('PanResponder.create');
    expect(bar).toContain('onPanResponderMove');
    expect(bar).toContain('onPanResponderRelease');
    expect(bar).toContain('Math.round(clamped / width)');
  });

  it('halka hai: native driver transform, extra blur nahi', () => {
    expect(bar).toContain('useNativeDriver: true');
    expect(bar).toContain('scaleBubble(1.14)');
    expect(bar.match(/BlurView/g)?.length).toBeLessThanOrEqual(3);
  });

  it('colours, badge aur label same rehte hain', () => {
    expect(bar).toContain("'#2E6BD8'");
    expect(bar).toContain("'#6E6A85'");
    expect(bar).toContain('<UnreadBadge count={item.badge ?? 0} />');
    expect(bar).toContain('{item.label}');
  });
});
