import * as fs from 'fs';
import * as path from 'path';

// Varun, 26 Dec 2026: daily check-in box ke text bahut chhote the.
// Text gayab/shrink nahi hoga — size bada, wrap sirf do row tak.
// Yehi box Student/Peer Home par hai aur modal Student, Peer aur
// Expert teeno panels mein aata hai.
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('daily check-in text bada aur do row tak wrap', () => {
  const home = read('src/features/student/screens/StudentHomeScreen.tsx');
  const uptoSpace = home.slice(home.indexOf('C.checkin'), home.indexOf('Your Space'));
  const card = uptoSpace.slice(0, uptoSpace.lastIndexOf('<Text'));
  const modal = read('components/student/MoodCheckInModal.tsx');
  const grid = read('components/student/MoodGrid.tsx');

  it('home card: heading, sawal aur mood naam bade hain', () => {
    expect(card).toContain("fontSize: 20, lineHeight: 25");
    expect(card).toContain('>Daily Check-in</Text>');
    expect(card).toContain("fontSize: 17, lineHeight: 23");
    expect(card).toContain("fontSize: 13, lineHeight: 16");
    expect(card).toContain("fontSize: 15, lineHeight: 20");
  });

  it('home card: text do row tak wrap, aadha shrink nahi', () => {
    expect(card).not.toContain('minimumFontScale={0.55}');
    expect(card).toContain('numberOfLines={2}');
  });

  it('modal: koi text 13 se chhota ya shrink wala nahi', () => {
    expect(modal).not.toContain('adjustsFontSizeToFit');
    expect(modal).not.toMatch(/fontSize: 1[12][, }]/);
    expect(modal).toContain("fontSize: 17, lineHeight: 24");
    expect(modal).toContain('numberOfLines={2}');
  });

  it('mood grid naam bade, do row tak wrap', () => {
    expect(grid).toContain("fontSize: 14, lineHeight: 18");
    expect(grid).toContain('numberOfLines={2}');
    expect(grid).not.toContain('adjustsFontSizeToFit');
  });
});
