// Mandala: upar wala pencil colour-picker button hata, undo/redo
// neeche actions mein. Artwork/paths/logic waisa hi.
import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const editor = fs.readFileSync(
  path.join(root, 'src/features/toolkit/screens/mandala-editor.tsx'),
  'utf8',
);

describe('mandala undo redo', () => {
  it('top bar mein pencil colour-picker button nahi hai', () => {
    expect(editor).not.toContain('pencil-outline');
    // Custom colour colour tray ke + button se ab bhi khulta hai.
    expect(editor).toContain('setShowColorPicker(true)');
  });

  it('undo/redo buttons aur history hai', () => {
    expect(editor).toContain('accessibilityLabel="Undo"');
    expect(editor).toContain('accessibilityLabel="Redo"');
    expect(editor).toContain('undoStackRef');
    expect(editor).toContain('redoStackRef');
    // Naya rang lagte hi redo saaf, undo purana rang wapas laata hai.
    expect(editor).toContain('redoStackRef.current = []');
    expect(editor).toContain('applyColour(step.id, step.prev)');
    expect(editor).toContain('applyColour(step.id, step.next)');
  });

  it('template badalne/clear par history saaf hoti hai', () => {
    expect(editor.match(/resetHistory\(\)/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
