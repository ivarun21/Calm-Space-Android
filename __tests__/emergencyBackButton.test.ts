import * as fs from 'fs';
import * as path from 'path';

// Regression guard: the Emergency Support back button stopped responding
// on device because it was rendered before (student) or inside (expert)
// the ScrollView, so the scroll view covered it / it scrolled away.
// It must render after the ScrollView as an overlay with zIndex, and
// fall back to a home/support route when there is no back stack.

const root = path.join(__dirname, '..');

const screens = [
  {
    file: 'src/features/student/screens/StudentEmergencyScreen.tsx',
    fallback: '/student/student-home',
  },
  {
    file: 'src/features/expert/screens/ExpertEmergencyScreen.tsx',
    fallback: '/expert/support',
  },
];

describe('emergency back button', () => {
  it.each(screens)('$file renders back button above the ScrollView', ({ file, fallback }) => {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    const scrollClose = text.indexOf('</ScrollView>');
    const backButton = text.indexOf('accessibilityLabel="Go back"');
    expect(scrollClose).toBeGreaterThan(-1);
    expect(backButton).toBeGreaterThan(scrollClose);
    expect(text).toContain('zIndex: 10');
    expect(text).toContain('router.canGoBack()');
    expect(text).toContain(`router.replace('${fallback}')`);
  });
});
