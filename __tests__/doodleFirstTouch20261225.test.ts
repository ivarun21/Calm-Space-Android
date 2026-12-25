import * as fs from 'fs';
import * as path from 'path';

const screen = fs.readFileSync(
  path.join(__dirname, '..', 'src/features/student/screens/DoodleScreen.tsx'),
  'utf8',
);

describe('Digital Doodle pehla touch', () => {
  it('canvas PanResponder capture se touch leta hai', () => {
    expect(screen).toContain('PanResponder.create');
    expect(screen).toContain('onStartShouldSetPanResponderCapture: () => true');
    expect(screen).toContain('{...canvasPanResponder.panHandlers}');
  });

  it('purane onTouch handlers nahi bache', () => {
    expect(screen).not.toContain('onTouchStart=');
    expect(screen).not.toContain('onTouchMove=');
  });

  it('live line frame ka intezaar nahi karti', () => {
    expect(screen).not.toContain('requestAnimationFrame');
  });
});
