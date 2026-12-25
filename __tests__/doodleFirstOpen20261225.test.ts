import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const doodle = fs.readFileSync(
  path.join(root, 'src/features/student/screens/DoodleScreen.tsx'), 'utf8');
const pinch = fs.readFileSync(
  path.join(root, 'components/PinchZoomView.tsx'), 'utf8');

// Varun, 25 Dec 2026: app kholkar seedha Doodle kholo to draw nahi
// hota tha, back Home jaakar dobara kholo to chal jata tha.
describe('doodle first open', () => {
  it('draw gesture nested detector me nahi, zoom wale ek hi detector me hai', () => {
    expect(doodle).not.toContain('<GestureDetector');
    expect(doodle).toContain('drawGesture={drawGesture}');
    expect(pinch).toContain('Gesture.Simultaneous(drawGesture, pinch, pan)');
  });

  it('canvas khulne ke baad ek baar khud remount hota hai', () => {
    expect(doodle).toContain('key={canvasEpoch}');
    expect(doodle).toContain('setCanvasEpoch(1)');
  });

  it('remount ungli chalte hue nahi hota', () => {
    expect(doodle).toContain('if (drawingRef.current)');
  });
});
