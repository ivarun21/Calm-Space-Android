import * as fs from 'fs';
import * as path from 'path';

// Varun, 26 Dec 2026: daily check-in box chhota hi chahiye, bas
// arrangement theek ho aur koi text gayab/kata na ho. Change button
// hata diya — usi ki jagah text ko poori width milti hai.
// Yehi box Student/Peer Home par hai aur modal Student, Peer aur
// Expert teeno panels mein aata hai.
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('daily check-in compact, text poora, Change button nahi', () => {
  const home = read('src/features/student/screens/StudentHomeScreen.tsx');
  const uptoSpace = home.slice(home.indexOf('C.checkin'), home.indexOf('Your Space'));
  const card = uptoSpace.slice(0, uptoSpace.lastIndexOf('<Text'));
  const modal = read('components/student/MoodCheckInModal.tsx');
  const grid = read('components/student/MoodGrid.tsx');

  it('home card: compact size, Change button nahi', () => {
    expect(card).toContain("fontSize: 18, lineHeight: 22");
    expect(card).toContain('>Daily Check-in</Text>');
    expect(card).toContain("fontSize: 16, lineHeight: 20");
    expect(card).toContain("fontSize: 13, lineHeight: 17");
    expect(card).not.toContain('Change your saved mood');
    expect(card).not.toContain('>Change</Text>');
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
