import * as fs from 'fs';
import * as path from 'path';

const doodle = fs.readFileSync(
  path.join(__dirname, '..', 'src/features/student/screens/DoodleScreen.tsx'),
  'utf8',
);
const pinch = fs.readFileSync(
  path.join(__dirname, '..', 'components/PinchZoomView.tsx'),
  'utf8',
);

describe('doodle cursor turant chale', () => {
  it('live stroke ki state poori screen par nahi hai', () => {
    expect(doodle).toContain('function LiveStroke');
    expect(doodle).not.toContain('liveD={liveD}');
  });

  it('draw gesture har render par naya nahi banta', () => {
    expect(doodle).toContain('const drawGesture = useMemo');
  });

  it('pinch/pan gesture har render par naya nahi banta', () => {
    expect(pinch).toContain('const gesture = useMemo');
    expect(pinch).toContain('gesture={gesture}');
  });
});
