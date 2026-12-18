import * as fs from 'fs';
import * as path from 'path';

const src = fs.readFileSync(
  path.join(__dirname, '..', 'src/features/student/screens/StudentHomeScreen.tsx'),
  'utf8',
);

describe('home design icons (Varun screenshot)', () => {
  it('tab bar uses plain real icons, no circle backgrounds', () => {
    expect(src).toContain("icon: 'home-outline'");
    expect(src).toContain("icon: 'bar-chart'");
    expect(src).toContain("icon: 'people'");
    expect(src).toContain("icon: 'settings-outline'");
    expect(src).toContain('Plain icon only, no circle background');
  });

  it('Breathe, Journal and Create cards render their icons', () => {
    expect(src).toContain('<BreatheIcon />');
    expect(src).toContain('<JournalIcon />');
    expect(src).toContain('<CreateIcon />');
  });

  it('below buttons and announcements are on home', () => {
    for (const label of ['Toolkit', 'CALM Support', 'Support', 'Messages']) {
      expect(src).toContain(`label="${label}"`);
    }
    expect(src).toContain('<AnnouncementsCard');
  });
});
