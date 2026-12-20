import * as fs from 'fs';
import * as path from 'path';
import { Colors } from '@/src/theme/colors';

// Varun's order (20 Dec 2026): the old Home background — lavender on
// top, soft pink in the middle, cream at the bottom — on every screen.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('app background theme', () => {
  it('keeps the sampled gradient as the shared token', () => {
    expect(Colors.backgroundGradient).toEqual(['#F0E7FA', '#E9DFF8', '#EEE3E9', '#F6EAD2']);
    expect(Colors.backgroundGradientLocations).toEqual([0, 0.45, 0.68, 1]);
  });

  it('renders the shared background behind the whole stack', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('<AppBackground />');
    expect(layout).toContain("contentStyle: { backgroundColor: 'transparent' }");
    expect(read('components/AppBackground.tsx')).toContain('Colors.backgroundGradient');
  });

  it('does not bring back the old pale screen gradients', () => {
    const dirs = ['app', 'components', 'src'];
    const old = ["'#FDF7FF', '#F1E7FA'", "'#FDF7FF', '#F6EEFC', '#F1E7FA'"];
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.tsx')) {
          const text = fs.readFileSync(full, 'utf8');
          if (old.some((pattern) => text.includes(pattern))) offenders.push(full);
        }
      }
    };
    dirs.forEach((dir) => walk(path.join(root, dir)));
    expect(offenders).toEqual([]);
  });
});
