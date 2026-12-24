import * as fs from 'fs';
import * as path from 'path';
import { Colors } from '@/src/theme/colors';

// Varun's order (20 Dec 2026): Mandala/Doodle drawing area much
// bigger with compact tools, and no white-white pages — every page
// on the lavender-cream gradient with student-panel pastel cards.
// Mandala artwork/paths/palette/logic and the keyboard pattern stay.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('mandala drawing area', () => {
  const src = read('src/features/toolkit/screens/mandala-editor.tsx');

  it('canvas is near-full-width and flexes into spare height', () => {
    // Measured card se sabse bada square; pehle frame par
    // near-full-width fallback
    expect(src).toContain('canvasArea.width - 12');
    expect(src).toContain('windowWidth - 28');
    expect(src).not.toContain('windowWidth - 64');
    expect(src).toMatch(/canvasCard: \{\s*\n\s*flex: 1,/);
    // Canvas box flex nahi: explicit square size (flex se collapse)
    expect(src).toContain('{ width: canvasSize, height: canvasSize }');
    // No outer page scroll stealing canvas height.
    expect(src).not.toContain('styles.scrollContent');
  });

  it('keeps artwork, palette and colouring logic, drops the black card', () => {
    expect(src).toContain('viewBox="5 5 500 500"');
    // Per-part fill: har path apna rang rakhta hai, default wahi purana
    expect(src).toContain('defaultFill={p.defaultFill}');
    expect(src).toContain('fill={fill}');
    for (const hex of ['"#F6C6B8"', '"#FF6B6B"', '"#800080"', '"#808080"']) {
      expect(src).toContain(hex);
    }
    expect(src).not.toContain('#111111');
    expect(src).toContain('Colors.cardLavender');
  });
});

describe('doodle drawing area', () => {
  const src = read('src/features/student/screens/DoodleScreen.tsx');

  it('canvas is near-full-width and taller than the old 55% box', () => {
    expect(src).toContain('const CANVAS_WIDTH = width - 16;');
    expect(src).toContain('height - HEADER_TOP_PADDING - 244');
    expect(src).not.toContain('height * 0.55');
    expect(src).not.toContain('paddingBottom: 80');
  });

  it('keeps the keyboard pattern and white paper for the eraser', () => {
    expect(src).toContain('useKeyboardComposerInset()');
    expect(src).toContain("behavior={Platform.OS === 'ios' ? 'padding' : undefined}");
    expect(src).toContain('paddingBottom: keyboardInset');
    expect(src).toContain("color: brush.isEraser ? \"#fff\" : brush.color");
  });
});

describe('drawing speed (Varun, 22 Dec)', () => {
  it('doodle redraws only the live stroke while drawing', () => {
    const src = read('src/features/student/screens/DoodleScreen.tsx');
    // Finished strokes alag SVG par, live stroke alag SVG par
    expect(src).toContain('const DoodleCanvas = memo(');
    // GestureDetector ka child seedha View: custom component par
    // touch lagta hi nahi tha, work area me draw band tha.
    expect(src).toContain('<View style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }}>');
    expect(src).toContain('.minDistance(0)');
    expect(src).toContain('livePointsRef');
    expect(src).toContain('requestAnimationFrame');
    // Native Skia canvas crash kar raha tha, doodle SVG par hai
    expect(src).not.toContain('@shopify/react-native-skia');
  });

  it('mandala SVG canvas par hai, native Skia crash wala raasta band', () => {
    const src = read('src/features/toolkit/screens/mandala-editor.tsx');
    // Skia 2.14 me path badalna band hai; outline addPath template
    // select karte hi crash kar raha tha ("Something went wrong").
    expect(src).not.toContain('@shopify/react-native-skia');
    expect(src).not.toContain('MakeFromSVGString');
    expect(src).not.toContain('addPath');
    expect(src).toContain('SvgMandalaCanvas');
    expect(src).toContain('<SvgMandalaCanvas');
  });
});

describe('colour sync: no white-white pages', () => {
  it('surface tokens are student-panel pastels, gradient unchanged', () => {
    expect(Colors.backgroundGradient).toEqual(['#F0E7FA', '#E9DFF8', '#EEE3E9', '#F6EAD2']);
    expect(Colors.surface).toBe('#F7F0FE');
    expect(Colors.cardLavender).toBe('#EFE9FB');
    expect(Colors.cardPink).toBe('#FBDCE6');
    expect(Colors.cardBlue).toBe('#E3EAFB');
  });

  it('no stark-white card/button backgrounds outside locked/paper screens', () => {
    // Locked by Varun's standing rule: splash/login/sign-up/help.
    // Student Home is the reference design; mandala/doodle white is
    // the drawing paper itself.
    const allow = new Set([
      'src/features/auth/screens/LoginScreen.tsx',
      'src/features/auth/screens/StudentRegisterScreen.tsx',
      'src/features/auth/screens/ResetPasswordScreen.tsx',
      'src/features/public/screens/HelpScreen.tsx',
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/toolkit/screens/mandala-editor.tsx',
      'src/features/student/screens/DoodleScreen.tsx',
      'components/SplashLogo.tsx',
    ]);
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.tsx')) {
          const rel = path.relative(root, full);
          if (allow.has(rel)) continue;
          const text = fs.readFileSync(full, 'utf8');
          if (/backgroundColor:\s*['"]#(?:FFFFFF|FFF|fff|FDF7FF)['"]/.test(text)) {
            offenders.push(rel);
          }
        }
      }
    };
    walk(path.join(root, 'src'));
    walk(path.join(root, 'components'));
    expect(offenders).toEqual([]);
  });
});
