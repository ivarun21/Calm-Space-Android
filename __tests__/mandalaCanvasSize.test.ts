// Mandala canvas must keep an explicit square pixel size. The
// zoomable view sizes itself to its content, so flex/percentage
// sizing collapses the canvas to zero height: no template shows
// and taps never land. Artwork, palette and logic stay untouched.
import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const editor = fs.readFileSync(
  path.join(root, 'src/features/toolkit/screens/mandala-editor.tsx'),
  'utf8',
);

describe('mandala canvas size', () => {
  it('sizes box, zoomable view, capture view and Svg explicitly', () => {
    expect(editor).toContain('width: canvasSize, height: canvasSize');
    expect(editor).toContain('contentWidth={canvasSize}');
    expect(editor).toContain('contentHeight={canvasSize}');
    expect(editor).toContain('width={canvasSize}');
    expect(editor).toContain('height={canvasSize}');
  });

  it('never sizes the canvas by flex or percentage again', () => {
    expect(editor).not.toContain('canvasWidth');
    const canvasBox = editor.slice(editor.indexOf('canvasBox: {'));
    expect(canvasBox.slice(0, 200)).not.toContain('flex: 1');
  });

  it('keeps the artwork, viewBox and palette as they were', () => {
    expect(editor).toContain('viewBox="5 5 500 500"');
    expect(editor).toContain('mandalaTemplates');
    expect(editor).toContain('selectedTemplate.path.map');
    expect(editor).toContain('fill={pathColors[p.id] || p.defaultFill}');
  });
});
