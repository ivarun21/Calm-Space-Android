import * as fs from 'fs';
import * as path from 'path';

// Varun 17 Dec 2026: SOS page par back button nahi, neeche wahi tab
// bar rahega jo home par hai. Tab bar ScrollView ke baad render ho
// taaki upar rahe aur dab sake.

const root = path.join(__dirname, '..');

const screens = [
  'src/features/student/screens/StudentEmergencyScreen.tsx',
  'src/features/expert/screens/ExpertEmergencyScreen.tsx',
];

describe('emergency page tab bar', () => {
  it.each(screens)('%s fixed tab bar ke saath, no back button', (file) => {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    const scrollClose = text.indexOf('</ScrollView>');
    expect(scrollClose).toBeGreaterThan(-1);
    // Bar root layout mein fixed hai, screen ke andar alag nahi.
    expect(text).not.toContain('PanelTabBar');
    expect(fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8'))
      .toContain('<FixedTabBar />');
    expect(text).not.toContain('BackButton');
    expect(text).not.toContain('accessibilityLabel="Go back"');
  });
});
