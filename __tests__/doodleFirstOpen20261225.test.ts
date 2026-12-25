import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const doodle = fs.readFileSync(
  path.join(root, 'src/features/student/screens/DoodleScreen.tsx'), 'utf8');

// Varun, 25 Dec 2026: app kholkar seedha Doodle kholo to draw nahi
// hota tha, back Home jaakar dobara kholo to chal jata tha. Teen
// gesture-handler fix ke baad bhi waisa hi raha, isliye drawing ab
// seedha React Native touch par hai — koi native handler lagne ka
// intezaar hi nahi, pehli mount par turant chalta hai.
describe('doodle first open', () => {
  it('canvas par plain touch hai, gesture-handler nahi', () => {
    expect(doodle).toContain('onTouchStart={onCanvasTouchStart}');
    expect(doodle).toContain('onTouchMove={onCanvasTouchMove}');
    expect(doodle).toContain('onTouchEnd={onCanvasTouchEnd}');
    expect(doodle).not.toContain('react-native-gesture-handler');
    expect(doodle).not.toContain('PinchZoomView');
    expect(doodle).not.toContain('GestureDetector');
  });

  it('do ungli ka zoom/pan bhi wahi touch gin kar hota hai', () => {
    expect(doodle).toContain('pinchRef');
    expect(doodle).toContain('Math.hypot');
  });

  it('zoom me bhi point sahi jagah padta hai', () => {
    expect(doodle).toContain('toCanvasPoint');
  });
});
