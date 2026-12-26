import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import type * as React from 'react';
import { logger } from '@/lib/logger';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import Slider from '@react-native-community/slider';
import * as Sharing from 'expo-sharing';
import { useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import Svg, { Path as SvgPath } from 'react-native-svg';
import { doodlePathForCommit } from '@/lib/toolkitLogic';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);


type Stroke = { id: number; d: string; color: string; strokeWidth: number };

// Normal drawing wali smooth line: seedhe tukdo (L L L) ki jagah
// midpoint quadratic curve, taaki line ungli ke peeche jagged na
// lage aur kone na katein. Ek point par chhoti si line, taaki tap
// karte hi dot turant dikhe, ungli uthane ka intezaar na ho.
// Live aur commit dono yahi path use karte hain, isliye ungli
// uthte hi drawing ki shape nahi badalti (Varun, 25 Dec 2026).
const round1 = (n: number) => Math.round(n * 10) / 10;
function doodleSmoothPath(pts: { x: number; y: number }[]): string {
  if (!pts.length) return '';
  const p0 = pts[0];
  if (pts.length === 1) return `M${round1(p0.x)},${round1(p0.y)} L${round1(p0.x + 0.01)},${round1(p0.y)}`;
  let d = `M${round1(p0.x)},${round1(p0.y)}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    d += ` Q${round1(pts[i].x)},${round1(pts[i].y)} ${round1(midX)},${round1(midY)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L${round1(last.x)},${round1(last.y)}`;
  return d;
}

// Zoom text keeps its own state: pinch zoom must not re-render the
// whole screen (palette, slider, canvas) just to update "1.5x".
function ZoomLabel({ onRegister }: {
  onRegister: (setter: ((zoom: number) => void) | null) => void;
}) {
  const [zoom, setZoom] = useState(1);
  useLayoutEffect(() => {
    onRegister(setZoom);
    return () => { onRegister(null); };
  }, [onRegister]);
  return <Text style={{ color: '#5B4BC4', fontSize: 13, fontWeight: '700' }}>{zoom.toFixed(1)}x</Text>;
}

// Two stacked canvases: finished strokes below (redrawn only on
// commit/undo/redo/clear), the live stroke above (the only thing
// redrawn while the finger moves). Memoised so slider/palette
// renders never rebuild the stroke list either.
// Finished strokes alone: colour/brush changes must not rebuild
// this list either, only commit/undo/redo/clear may.
const CommittedStrokes = memo(function CommittedStrokes({ paths, width, height }: { paths: Stroke[]; width: number; height: number }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, width, height }}>
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {paths.map((stroke) => (
        <SvgPath
          key={stroke.id}
          d={stroke.d}
          stroke={stroke.color}
          fill="none"
          strokeWidth={stroke.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
    </View>
  );
});

// Live stroke apni alag state rakhta hai: ungli chalte hi sirf ye
// chhota SVG dobara banta hai, poori screen (palette, slider,
// gesture) nahi. Pehle har frame poori screen render hoti thi aur
// naya drawGesture banta tha, isliye purane phone par cursor
// minuteon tak atka rehta tha (Varun, 25 Dec 2026).
type LiveStrokeApi = {
  setLive: (d: string) => void;
  addChunk: (d: string) => void;
  clear: () => void;
};

function LiveStroke({ liveColor, liveWidth, width, height, onRegister }: {
  liveColor: string; liveWidth: number; width: number; height: number;
  onRegister: (api: LiveStrokeApi | null) => void;
}) {
  const [liveD, setLiveD] = useState('');
  // Lambi line ke purane tukde yahin rehte hain: live path chhota
  // rehta hai, isliye har frame poori lambi line dobara parse
  // nahi hoti aur line ungli ke peeche ruk-ruk kar jump nahi
  // karti (Varun video, 26 Dec 2026). Stroke khatm hone par
  // poori line ek hi committed stroke banti hai, undo waisa hi.
  const [chunks, setChunks] = useState<string[]>([]);
  useLayoutEffect(() => {
    onRegister({
      setLive: setLiveD,
      addChunk: (d: string) => setChunks((prev) => [...prev, d]),
      clear: () => { setChunks([]); setLiveD(''); },
    });
    return () => { onRegister(null); };
  }, [onRegister]);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, width, height }}>
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        {chunks.map((d, i) => (
          <SvgPath
            key={i}
            d={d}
            stroke={liveColor}
            fill="none"
            strokeWidth={liveWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {liveD ? (
          <SvgPath
            d={liveD}
            stroke={liveColor}
            fill="none"
            strokeWidth={liveWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
      </Svg>
    </View>
  );
}

const DoodleCanvas = memo(function DoodleCanvas({ paths, liveColor, liveWidth, width, height, onRegisterLive }: {
  paths: Stroke[]; liveColor: string; liveWidth: number;
  width: number; height: number;
  onRegisterLive: (api: LiveStrokeApi | null) => void;
}) {
  return (
    <View style={{ width: '100%', height: '100%' }}>
      <CommittedStrokes paths={paths} width={width} height={height} />
      <LiveStroke liveColor={liveColor} liveWidth={liveWidth} width={width} height={height} onRegister={onRegisterLive} />
    </View>
  );
});

export default function EnhancedDoodle() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const [isSaving, setIsSaving] = useState(false);

  const [paths, setPaths] = useState<Stroke[]>([]);
  const liveApiRef = useRef<LiveStrokeApi | null>(null);
  const registerLive = useCallback((api: LiveStrokeApi | null) => {
    liveApiRef.current = api;
  }, []);
  const [redoStack, setRedoStack] = useState<Stroke[]>([]);
  const [currentColor, setCurrentColor] = useState<string>('#222222');
  const [brushSize, setBrushSize] = useState<number>(5);
  const [eraserSize, setEraserSize] = useState<number>(10);
  const [isEraser, setIsEraser] = useState<boolean>(false);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [customColor, setCustomColor] = useState('#FF0000');
  const [hue, setHue] = useState(0);
  const [saturation, setSaturation] = useState(100);
  const [lightness, setLightness] = useState(50);
  const canvasRef = useRef<React.ElementRef<typeof View>>(null);
  // Drawing SVG par hai, native Skia canvas par nahi: Skia wala
  // canvas khulte hi poori app crash kar raha tha. SVG poori app
  // me pehle se surakshit chal raha hai.
  const livePointsRef = useRef<{ x: number; y: number }[]>([]);
  // Poore stroke ke points commit ke liye; livePoints sirf
  // current chhota tukda hai jo screen par live banta hai.
  const allPointsRef = useRef<{ x: number; y: number }[]>([]);
  const liveFrameRef = useRef<number | null>(null);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const drawingRef = useRef(false);
  const savingRef = useRef(false);
  const strokeIdRef = useRef(0);
  const zoomRef = useRef(1);
  const zoomLabelRef = useRef<((zoom: number) => void) | null>(null);
  // Touch handlers read the latest brush from refs, so they stay
  // stable and the memoised canvas never rebuilds mid-stroke.
  const brushRef = useRef({ color: '#222222', brushSize: 5, eraserSize: 10, isEraser: false });
  // Live line seedha, usi pal: koi frame ka intezaar nahi.
  // Page khulte hi pehla touch bhi turant dikhna chahiye
  // (Varun, 25 Dec 2026: page dobara banakar pakka karo).
  // Ek frame me ek hi redraw: touch events frame se tez aate
  // hain, har event par SVG dobara banana hi line ko ungli se
  // peeche kar raha tha. Beech ke points judte rehte hain,
  // frame aate hi line seedha ungli tak pahunch jati hai.
  const queueLiveRedraw = useCallback(() => {
    if (liveFrameRef.current !== null) return;
    liveFrameRef.current = requestAnimationFrame(() => {
      liveFrameRef.current = null;
      liveApiRef.current?.setLive(doodleSmoothPath(livePointsRef.current));
    });
  }, []);
  const redrawLiveNow = useCallback(() => {
    if (liveFrameRef.current !== null) {
      cancelAnimationFrame(liveFrameRef.current);
      liveFrameRef.current = null;
    }
    liveApiRef.current?.setLive(doodleSmoothPath(livePointsRef.current));
  }, []);
  const clearLive = useCallback(() => {
    if (liveFrameRef.current !== null) {
      cancelAnimationFrame(liveFrameRef.current);
      liveFrameRef.current = null;
    }
    liveApiRef.current?.clear();
  }, []);

  useLayoutEffect(() => {
    brushRef.current = { color: currentColor, brushSize, eraserSize, isEraser };
  }, [currentColor, brushSize, eraserSize, isEraser]);

  const registerZoomLabel = useCallback(
    (setter: ((zoom: number) => void) | null) => {
      zoomLabelRef.current = setter;
    }, []);

  const colors = ['#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF', '#00FFFF', '#FFA500', '#800080'];

  // Drawing area first: near-full width, and all height left after
  // the compact header/palette/slider/bottom bar (~294px reserved).
  const CANVAS_WIDTH = width - 16;
  const CANVAS_HEIGHT = Math.max(260, height - HEADER_TOP_PADDING - 244);

  // Commit the in-progress stroke (if any). Every touch exit —
  // end, cancel, second finger for zoom — goes through here so a
  // half-drawn stroke is never left floating uncommitted.
  const commitCurrentPath = useCallback(() => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    const d = doodlePathForCommit(doodleSmoothPath(allPointsRef.current));
    if (d) {
      const brush = brushRef.current;
      setPaths((prev) => [...prev, {
        id: ++strokeIdRef.current,
        d,
        color: brush.isEraser ? "#fff" : brush.color,
        strokeWidth: brush.isEraser ? brush.eraserSize : brush.brushSize,
      }]);
      setRedoStack([]);
    }
    livePointsRef.current = [];
    allPointsRef.current = [];
    // Live stroke usi render me saaf ho jisme committed stroke
    // aata hai: ek frame ke liye dohari line ya blink nahi.
    clearLive();
  }, [clearLive]);

  const handleTouchStart = useCallback((locationX: number, locationY: number) => {
    if (drawingRef.current) commitCurrentPath();
    livePointsRef.current = [{ x: locationX, y: locationY }];
    allPointsRef.current = [{ x: locationX, y: locationY }];
    lastPointRef.current = { x: locationX, y: locationY };
    drawingRef.current = true;
    redrawLiveNow();
  }, [commitCurrentPath, redrawLiveNow]);

  const handleTouchMove = useCallback((locationX: number, locationY: number) => {
    if (!drawingRef.current) return;
    const last = lastPointRef.current;
    // Skip points too close to see: the line looks the same and the
    // path stays short. The gap shrinks as the user zooms in, so
    // zoomed-in drawing keeps its detail.
    // 4px se paas ke points dikhte nahi, sirf path lamba karke
    // redraw dheera karte hain. Smooth quadratic curve tez
    // ungli par bhi kone nahi kaatti, beech ke nakli points
    // bharne ki zaroorat nahi.
    const minGap = 4 / zoomRef.current;
    if (last) {
      const dx = locationX - last.x;
      const dy = locationY - last.y;
      if (Math.hypot(dx, dy) < minGap) return;
    }
    lastPointRef.current = { x: locationX, y: locationY };
    livePointsRef.current.push({ x: locationX, y: locationY });
    allPointsRef.current.push({ x: locationX, y: locationY });
    // Live tukda 70 points par band karke purana hissa chunk me
    // rakh do: live path hamesha chhota, redraw hamesha tez,
    // lambi line par bhi ungli ke saath-saath chalegi.
    if (livePointsRef.current.length >= 70) {
      liveApiRef.current?.addChunk(doodleSmoothPath(livePointsRef.current));
      livePointsRef.current = [{ x: locationX, y: locationY }];
    }
    queueLiveRedraw();
  }, [queueLiveRedraw]);

  const handleTouchEnd = useCallback(() => {
    commitCurrentPath();
  }, [commitCurrentPath]);

  const handleTouchCancel = useCallback(() => {
    commitCurrentPath();
  }, [commitCurrentPath]);

  // Drawing seedha React Native touch par hai, gesture-handler par
  // nahi. RNGH ka native handler pehli mount par kabhi-kabhi lagta
  // hi nahi tha: app kholkar seedha Doodle kholo to draw nahi hota
  // tha, back Home jaakar dobara kholo to chal jata tha (Varun,
  // 25 Dec 2026, teen fix ke baad bhi). Plain touch har mount par
  // turant chalta hai. Do ungli ka zoom/pan bhi yahin haath se
  // gin lete hain, isliye canvas par koi native gesture nahi hai.
  const [zoomTransform, setZoomTransform] = useState({ scale: 1, tx: 0, ty: 0 });
  const zoomTransformRef = useRef(zoomTransform);
  const pinchRef = useRef<null | {
    startDist: number; startScale: number;
    startTx: number; startTy: number; startMidX: number; startMidY: number;
  }>(null);
  const applyZoom = useCallback((next: { scale: number; tx: number; ty: number }) => {
    zoomTransformRef.current = next;
    zoomRef.current = next.scale;
    setZoomTransform(next);
    zoomLabelRef.current?.(next.scale);
  }, []);

  // Bahar wale safed dabbe ke touch ko canvas ke point me badlo:
  // zoom beech se hota hai, isliye center se hisaab lagta hai.
  const toCanvasPoint = useCallback((locationX: number, locationY: number) => {
    const { scale, tx, ty } = zoomTransformRef.current;
    const cx = CANVAS_WIDTH / 2;
    const cy = CANVAS_HEIGHT / 2;
    return {
      x: cx + (locationX - cx - tx) / scale,
      y: cy + (locationY - cy - ty) / scale,
    };
  }, [CANVAS_WIDTH, CANVAS_HEIGHT]);

  const onCanvasTouchStart = useCallback((event: any) => {
    const touches = event.nativeEvent.touches;
    if (touches.length >= 2) {
      commitCurrentPath();
      const [a, b] = touches;
      const { scale, tx, ty } = zoomTransformRef.current;
      pinchRef.current = {
        startDist: Math.hypot(b.locationX - a.locationX, b.locationY - a.locationY) || 1,
        startScale: scale, startTx: tx, startTy: ty,
        startMidX: (a.locationX + b.locationX) / 2,
        startMidY: (a.locationY + b.locationY) / 2,
      };
      return;
    }
    const t = touches[0];
    const pt = toCanvasPoint(t.locationX, t.locationY);
    handleTouchStart(pt.x, pt.y);
  }, [commitCurrentPath, handleTouchStart, toCanvasPoint]);

  const onCanvasTouchMove = useCallback((event: any) => {
    const touches = event.nativeEvent.touches;
    if (touches.length >= 2 && pinchRef.current) {
      const [a, b] = touches;
      const pinch = pinchRef.current;
      const dist = Math.hypot(b.locationX - a.locationX, b.locationY - a.locationY) || 1;
      const scale = Math.min(5.5, Math.max(1, pinch.startScale * dist / pinch.startDist));
      const midX = (a.locationX + b.locationX) / 2;
      const midY = (a.locationY + b.locationY) / 2;
      // Zoom ungliyon ke beech wale point par anchor ho: jo hissa
      // ungliyon ke neeche tha wahi neeche rahe, canvas beech se
      // uchhal kar door na jaye. Pan ki had canvas ke size se hai,
      // taaki kinara dabbe ke kinare par hi ruke, khaali jagah na
      // dikhe.
      const cx = CANVAS_WIDTH / 2;
      const cy = CANVAS_HEIGHT / 2;
      const limitX = (scale - 1) * cx;
      const limitY = (scale - 1) * cy;
      const anchoredTx = midX - cx - (scale / pinch.startScale) * (pinch.startMidX - cx - pinch.startTx);
      const anchoredTy = midY - cy - (scale / pinch.startScale) * (pinch.startMidY - cy - pinch.startTy);
      const tx = scale <= 1 ? 0 : Math.min(limitX, Math.max(-limitX, anchoredTx));
      const ty = scale <= 1 ? 0 : Math.min(limitY, Math.max(-limitY, anchoredTy));
      applyZoom({ scale, tx, ty });
      return;
    }
    if (touches.length === 1 && !pinchRef.current) {
      const t = touches[0];
      const pt = toCanvasPoint(t.locationX, t.locationY);
      handleTouchMove(pt.x, pt.y);
    }
  }, [applyZoom, handleTouchMove, toCanvasPoint, CANVAS_WIDTH, CANVAS_HEIGHT]);

  const onCanvasTouchEnd = useCallback((event: any) => {
    if (event.nativeEvent.touches.length === 0) {
      pinchRef.current = null;
      handleTouchEnd();
    } else if (event.nativeEvent.touches.length < 2) {
      pinchRef.current = null;
    }
  }, [handleTouchEnd]);

  // Canvas ka touch seedha onTouch par hai, PanResponder par bhi
  // nahi: responder ki ladai me navigation/gesture ungli chheen
  // leta tha aur work area me kuch banta hi nahi tha, update
  // download hone ke baad bhi (Varun, 25 Dec 2026). onTouch
  // har touch par seedha yahin aata hai, koi beech wala nahi.

  const handleUndo = () => {
    if (paths.length > 0) {
      const newPaths = [...paths];
      const popped = newPaths.pop(); // remove last stroke
      if (popped) {
        setRedoStack((prev) => [...prev, popped]);
      }
      setPaths(newPaths);
    }
  };

  const handleRedo = () => {
    if (redoStack.length > 0) {
      const newRedoStack = [...redoStack];
      const restored = newRedoStack.pop();
      if (restored) {
        setPaths((prev) => [...prev, restored]);
      }
      setRedoStack(newRedoStack);
    }
  };


  const handleClose = useCallback(() => {
    if (paths.length === 0 && !drawingRef.current) { router.back(); return; }
    Alert.alert('Discard doodle?', 'Your drawing will be lost.', [
      { text: 'Keep drawing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => router.back() },
    ]);
  }, [paths, router]);

  // Hardware back asks before throwing the drawing away, same as
  // the on-screen back button.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      handleClose();
      return true;
    });
    return () => subscription.remove();
  }, [handleClose]);

  const handleClear = () => {
    if (paths.length === 0 && !drawingRef.current) return;
    Alert.alert('Clear Doodle', 'Remove the whole drawing? This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => {
        setPaths([]);
        setRedoStack([]);
        livePointsRef.current = [];
        allPointsRef.current = [];
        lastPointRef.current = null;
        drawingRef.current = false;
        clearLive();
      } },
    ]);
  };

  const handleColorSelect = (color: string) => {
    setCurrentColor(color);
    setIsEraser(false);
  };

  const toggleEraser = () => {
    setIsEraser(!isEraser);
  };

  // Color picker functions
  // Optimized HSL to Hex conversion with memoization
  const hslToHex = useCallback((h: number, s: number, l: number) => {
    l /= 100;
    const a = s * Math.min(l, 1 - l) / 100;
    const f = (n: number) => {
      const k = (n + h / 30) % 12;
      const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }, []);

  const hexToHsl = useCallback((hex: string) => {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;

    if (max === min) {
      h = s = 0;
    } else {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
        default: h = 0;
      }
      h /= 6;
    }

    return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
  }, []);

  const openColorPicker = useCallback(() => {
    const [h, s, l] = hexToHsl(currentColor);
    setHue(h);
    setSaturation(s);
    setLightness(l);
    setCustomColor(currentColor);
    setShowColorPicker(true);
  }, [currentColor, hexToHsl]);

  const applyCustomColor = useCallback(() => {
    setCurrentColor(customColor);
    setIsEraser(false);
    setShowColorPicker(false);
  }, [customColor]);

  const saveToGallery = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setIsSaving(true);
    try {
      if (canvasRef.current) {
        // Capture the canvas as an image
        const uri = await captureRef(canvasRef.current, {
          format: 'png',
          quality: 1.0,
        });

        // Use Sharing to avoid media permissions
        const isAvailable = await Sharing.isAvailableAsync();
        if (isAvailable) {
          await Sharing.shareAsync(uri, {
            mimeType: 'image/png',
            dialogTitle: 'Share Doodle',
            UTI: 'public.png',
          });
        } else {
          Alert.alert("Error", "Sharing is not available on this device");
        }
      }
    } catch {
      logger.warn('Doodle share failed');
      Alert.alert('Error', 'Failed to share your doodle. Please try again.');
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {/* Compact header: back + title share one row, canvas keeps the space */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 12, marginBottom: 8 }}>
        <View style={{ width: 48, alignItems: 'flex-start' }}>
          <BackButton onPress={handleClose} accessibilityLabel="Go back" />
        </View>
        <Text style={{ color: '#171233', fontSize: 24, fontWeight: 'bold', flex: 1, textAlign: 'center' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>
          Digital Doodle
        </Text>
        <View style={{ width: 48, alignItems: 'flex-end' }}>
          <ZoomLabel onRegister={registerZoomLabel} />
        </View>
      </View>

      {/* Color Palette - Pastel Colors */}
      <View style={{ marginBottom: 8, marginHorizontal: 16, backgroundColor: Colors.cardLavender, borderRadius: 20, borderWidth: 1, borderColor: '#E2D5F0', paddingVertical: 8, paddingHorizontal: 6 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center' }}>
        {colors.map((color, idx) => (
          <TouchableOpacity
            key={color}
            onPress={() => handleColorSelect(color)}
            hitSlop={{ top: 10, bottom: 10, left: 2, right: 2 }}
            accessibilityRole="button"
            accessibilityLabel={`Brush color ${color}`}
            accessibilityState={{ selected: currentColor === color && !isEraser }}
            style={{
              width: 30,
              height: 30,
              borderRadius: 24,
              backgroundColor: color,
              marginHorizontal: 4,
              borderWidth: currentColor === color && !isEraser ? 3 : 1,
              borderColor: currentColor === color && !isEraser ? '#5B4BC4' : '#D9CFF5',
              elevation: 2,
              shadowColor: '#8B7AC8',
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: 0.12,
              shadowRadius: 2,
            }}
          />
        ))}
        {/* Eraser Button */}
        <TouchableOpacity activeOpacity={0.85}
          onPress={toggleEraser}
          hitSlop={{ top: 10, bottom: 10, left: 2, right: 2 }}
          accessibilityRole="button"
          accessibilityLabel="Eraser"
          accessibilityState={{ selected: isEraser }}
          style={{
            width: 30,
            height: 30,
            borderRadius: 24,
            backgroundColor: Colors.surface,
            marginHorizontal: 4,
            borderWidth: isEraser ? 3 : 1,
            borderColor: isEraser ? '#5B4BC4' : '#D9CFF5',
            justifyContent: 'center',
            alignItems: 'center',
            elevation: 2,
            shadowColor: '#8B7AC8',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.12,
            shadowRadius: 2,
          }}
        >
          <Text style={{ color: '#5B4BC4', fontWeight: 'bold', fontSize: 12 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>E</Text>
        </TouchableOpacity>

        {/* Custom Color Picker Button */}
        <TouchableOpacity activeOpacity={0.85}
          onPress={openColorPicker}
          hitSlop={{ top: 10, bottom: 10, left: 2, right: 2 }}
          accessibilityRole="button"
          accessibilityLabel="Custom color picker"
          style={{
            width: 30,
            height: 30,
            borderRadius: 24,
            backgroundColor: Colors.cardCream,
            marginHorizontal: 4,
            borderWidth: 2,
            borderColor: '#5B4BC4',
            justifyContent: 'center',
            alignItems: 'center',
            elevation: 2,
            shadowColor: '#8B7AC8',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.12,
            shadowRadius: 2,
          }}
        >
          <Text style={{ color: '#7C6BD9', fontWeight: 'bold', fontSize: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+</Text>
        </TouchableOpacity>
        </ScrollView>
      </View>

      {/* Brush/Eraser Size Controls */}
      <View style={{ marginHorizontal: 16, marginBottom: 8, backgroundColor: Colors.cardBlue, borderRadius: 20, borderWidth: 1, borderColor: '#E2D5F0', paddingHorizontal: 14, paddingVertical: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ color: '#5B4BC4', fontSize: 14, width: 80, fontWeight: '600' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            {isEraser ? 'Eraser' : 'Brush'} Size:
          </Text>
          <Text style={{ color: '#7C6BD9', fontSize: 14, fontWeight: 'bold', width: 30 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            {isEraser ? eraserSize : brushSize}
          </Text>
          <Slider
            style={{ flex: 1, marginLeft: 10 }}
            minimumValue={1}
            maximumValue={isEraser ? 30 : 20}
            value={isEraser ? eraserSize : brushSize}
            onValueChange={(value) => {
              if (isEraser) {
                setEraserSize(Math.round(value));
              } else {
                setBrushSize(Math.round(value));
              }
            }}
            minimumTrackTintColor="#8A72D6"
            maximumTrackTintColor="#E2D5F0"
            thumbTintColor="#5B4BC4"
          />
        </View>
      </View>

      {/* Canvas with two-finger zoom. No scroll layer around it:
          it only competed with the drawing touches. */}
      {/* Padding 8: canvas width-16 hai, 16 padding par kinare
          screen se bahar kat jate the. */}
      <View style={{ flex: 1, paddingHorizontal: 8, paddingBottom: 8, alignItems: 'center', justifyContent: 'center' }}>
        <View
          ref={canvasRef}
          collapsable={false}
          onTouchStart={onCanvasTouchStart}
          onTouchMove={onCanvasTouchMove}
          onTouchEnd={onCanvasTouchEnd}
          onTouchCancel={onCanvasTouchEnd}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          style={{
            // White paper on purpose: the eraser paints white, so the
            // sheet must stay white; only the frame is themed.
            backgroundColor: '#fff',
            borderRadius: 20,
            overflow: 'hidden',
            width: CANVAS_WIDTH,
            height: CANVAS_HEIGHT,
            elevation: 4,
            shadowColor: '#8B7AC8',
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.12,
            shadowRadius: 4,
            borderWidth: 2,
            borderColor: '#D9CFF5',
          }}
        >
          <View
            style={{
              width: CANVAS_WIDTH,
              height: CANVAS_HEIGHT,
              transform: [
                { translateX: zoomTransform.tx },
                { translateY: zoomTransform.ty },
                { scale: zoomTransform.scale },
              ],
            }}
            pointerEvents="none"
          >
            <DoodleCanvas
              paths={paths}
              liveColor={isEraser ? '#fff' : currentColor}
              liveWidth={isEraser ? eraserSize : brushSize}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              onRegisterLive={registerLive}
            />
          </View>
        </View>
      </View>

      {/* Bottom Controls */}
      <View style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginBottom: 18,
        marginHorizontal: 8,
        justifyContent: 'space-between',
        paddingHorizontal: 10,
        paddingVertical: 10,
        backgroundColor: Colors.cardLavender,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: '#E2D5F0',
      }}>
        <TouchableOpacity
          onPress={handleClear}
          accessibilityRole="button"
          accessibilityLabel="Clear doodle"
          style={{
            backgroundColor: '#FCA5A5',
            flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 16,
            elevation: 2,
            shadowColor: '#8B7AC8',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.12,
            shadowRadius: 2,
          }}
        >
          <Ionicons name="trash-outline" size={20} color="#C2436B" /><Text style={{ fontSize: 11, fontWeight: '700', color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Clear</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={saveToGallery}
          disabled={isSaving || paths.length === 0}
          accessibilityRole="button"
          accessibilityLabel="Share doodle"
          accessibilityState={{ disabled: isSaving || paths.length === 0, busy: isSaving }}
          style={{
            backgroundColor: paths.length === 0 ? Colors.surface : isSaving ? '#6EE7B7' : '#A7F3D0',
            opacity: isSaving ? 0.65 : 1,
            flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 16,
            elevation: 2,
            shadowColor: '#8B7AC8',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.12,
            shadowRadius: 2,
          }}
        >
          <Ionicons name={isSaving ? 'hourglass-outline' : 'share-outline'} size={20} color="#5B4BC4" style={{ opacity: paths.length === 0 ? 0.3 : 1 }} /><Text style={{ fontSize: 11, fontWeight: '700', color: '#171233', opacity: paths.length === 0 ? 0.3 : 1 }}>{isSaving ? 'Sharing…' : 'Share'}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleUndo}
          accessibilityRole="button"
          accessibilityLabel="Undo stroke"
          disabled={paths.length === 0}
          style={{
            backgroundColor: paths.length === 0 ? Colors.surface : "#FDE68A",
            flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 16,
          }}
        >
          <Ionicons name="arrow-undo-outline" size={20} color="#171233" style={{ opacity: paths.length === 0 ? 0.3 : 1 }} /><Text style={{ fontSize: 11, fontWeight: '700', color: '#171233', opacity: paths.length === 0 ? 0.3 : 1 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Undo</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handleRedo}
          accessibilityRole="button"
          accessibilityLabel="Redo stroke"
          disabled={redoStack.length === 0}
          style={{
            backgroundColor: redoStack.length === 0 ? Colors.surface : "#BFDBFE",
            flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 16,
          }}
        >
          <Ionicons name="arrow-redo-outline" size={20} color="#171233" style={{ opacity: redoStack.length === 0 ? 0.3 : 1 }} /><Text style={{ fontSize: 11, fontWeight: '700', color: '#171233', opacity: redoStack.length === 0 ? 0.3 : 1 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Redo</Text>
        </TouchableOpacity>

      </View>

      {/* VS Code Style Color Picker Modal */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showColorPicker}
        transparent={true}
        animationType="none"
        onRequestClose={() => setShowColorPicker(false)}
      >
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: 'rgba(23, 18, 51, 0.45)', paddingBottom: keyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 20 }} keyboardShouldPersistTaps="handled">
          <View style={{
            backgroundColor: Colors.surface,
            borderRadius: 24,
            borderWidth: 1,
            borderColor: '#E2D5F0',
            padding: 24,
            width: '100%',
            maxWidth: 350,
            elevation: 4,
            shadowColor: '#8B7AC8',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.12,
            shadowRadius: 8,
          }}>
            <Text style={{
              fontSize: 20,
              fontWeight: 'bold',
              color: '#171233',
              textAlign: 'center',
              marginBottom: 20, flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              <Ionicons name="color-palette-outline" size={20} color="#171233" /> Custom Color Picker
            </Text>

            {/* Color Preview */}
            <View style={{
              alignItems: 'center',
              marginBottom: 20,
            }}>
              <View style={{
                width: 80,
                height: 80,
                borderRadius: 40,
                backgroundColor: customColor,
                borderWidth: 3,
                borderColor: '#D9CFF5',
                elevation: 4,
                shadowColor: '#8B7AC8',
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.12,
                shadowRadius: 4,
              }} />
              <Text style={{
                fontSize: 16,
                fontWeight: 'bold',
                color: '#171233',
                marginTop: 8, flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                {customColor.toUpperCase()}
              </Text>
            </View>

            {/* Hue Slider */}
            <View style={{ marginBottom: 16 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#171233', marginBottom: 8 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                Hue: {hue}°
              </Text>
              <Slider
                style={{ width: '100%', height: 40 }}
                minimumValue={0}
                maximumValue={360}
                value={hue}
                onValueChange={(value) => {
                  const newHue = Math.round(value);
                  setHue(newHue);
                  setCustomColor(hslToHex(newHue, saturation, lightness));
                }}
                minimumTrackTintColor="#FF0000"
                maximumTrackTintColor="#CCCCCC"
                thumbTintColor="#5B4BC4"
                step={1}
              />
            </View>

            {/* Saturation Slider */}
            <View style={{ marginBottom: 16 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#171233', marginBottom: 8 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                Saturation: {saturation}%
              </Text>
              <Slider
                style={{ width: '100%', height: 40 }}
                minimumValue={0}
                maximumValue={100}
                value={saturation}
                onValueChange={(value) => {
                  const newSaturation = Math.round(value);
                  setSaturation(newSaturation);
                  setCustomColor(hslToHex(hue, newSaturation, lightness));
                }}
                minimumTrackTintColor="#CCCCCC"
                maximumTrackTintColor="#5B4BC4"
                thumbTintColor="#5B4BC4"
                step={1}
              />
            </View>

            {/* Lightness Slider */}
            <View style={{ marginBottom: 20 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#5B4BC4', marginBottom: 8 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                Lightness: {lightness}%
              </Text>
              <Slider
                style={{ width: '100%', height: 40 }}
                minimumValue={0}
                maximumValue={100}
                value={lightness}
                onValueChange={(value) => {
                  const newLightness = Math.round(value);
                  setLightness(newLightness);
                  setCustomColor(hslToHex(hue, saturation, newLightness));
                }}
                minimumTrackTintColor="#000"
                maximumTrackTintColor="#fff"
                thumbTintColor="#5B4BC4"
                step={1}
              />
            </View>

            {/* Hex Input */}
            <View style={{ marginBottom: 20 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#171233', marginBottom: 8 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                Hex Code:
              </Text>
              <TextInput
                style={{
                  borderWidth: 2,
                  borderColor: '#D9CFF5',
                  borderRadius: 12,
                  padding: 12,
                  fontSize: 16,
                  color: '#171233',
                  backgroundColor: Colors.cardLavender,
                }}
                value={customColor}
                onChangeText={(text) => {
                  const upperText = text.toUpperCase();
                  if (/^#[0-9A-F]{0,6}$/i.test(upperText)) {
                    setCustomColor(upperText);
                    if (upperText.length === 7) {
                      const [h, s, l] = hexToHsl(upperText);
                      setHue(h);
                      setSaturation(s);
                      setLightness(l);
                    }
                  }
                }}
                placeholder="#FF0000"
                maxLength={7}
                autoCapitalize="characters"
              />
            </View>

            {/* Action Buttons */}
            <View style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              gap: 12,
            }}>
              <TouchableOpacity
                onPress={() => setShowColorPicker(false)}
                style={{
                  flex: 1,
                  backgroundColor: '#FCA5A5',
                  paddingVertical: 12,
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#C2436B', fontSize: 16, fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={applyCustomColor}
                disabled={customColor.length !== 7}
                accessibilityState={{ disabled: customColor.length !== 7 }}
                style={{
                  flex: 1,
                  opacity: customColor.length !== 7 ? 0.5 : 1,
                  backgroundColor: '#A7F3D0',
                  paddingVertical: 12,
                  borderRadius: 12,
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#059669', fontSize: 16, fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Apply</Text>
              </TouchableOpacity>
            </View>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

    </View>
  );
}
