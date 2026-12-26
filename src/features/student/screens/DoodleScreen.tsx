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
import { ScreenHeader } from '@/components/ScreenHeader';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import Svg, { Path as SvgPath } from 'react-native-svg';
import { doodlePathForCommit } from '@/lib/toolkitLogic';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);


type Stroke = { id: number; d: string; color: string; strokeWidth: number; fill?: string };
type ShapeKind = 'line' | 'rect' | 'circle' | 'triangle' | 'star' | 'heart';

// Shape ka path start aur current point ke dabbe se banta hai.
function doodleShapePath(kind: ShapeKind, a: {x:number;y:number}, b: {x:number;y:number}): string {
  const x1=Math.min(a.x,b.x), x2=Math.max(a.x,b.x), y1=Math.min(a.y,b.y), y2=Math.max(a.y,b.y);
  const cx=(x1+x2)/2, cy=(y1+y2)/2, rx=Math.max(1,(x2-x1)/2), ry=Math.max(1,(y2-y1)/2);
  if (kind==='line') return `M${round1(a.x)},${round1(a.y)} L${round1(b.x)},${round1(b.y)}`;
  if (kind==='rect') return `M${round1(x1)},${round1(y1)} L${round1(x2)},${round1(y1)} L${round1(x2)},${round1(y2)} L${round1(x1)},${round1(y2)} Z`;
  if (kind==='circle') return `M${round1(cx-rx)},${round1(cy)} A${round1(rx)},${round1(ry)} 0 1,0 ${round1(cx+rx)},${round1(cy)} A${round1(rx)},${round1(ry)} 0 1,0 ${round1(cx-rx)},${round1(cy)} Z`;
  if (kind==='triangle') return `M${round1(cx)},${round1(y1)} L${round1(x2)},${round1(y2)} L${round1(x1)},${round1(y2)} Z`;
  if (kind==='star') { let d=''; for(let i=0;i<10;i++){const r=i%2?0.45:1; const t=-Math.PI/2+i*Math.PI/5; d+=`${i?'L':'M'}${round1(cx+rx*r*Math.cos(t))},${round1(cy+ry*r*Math.sin(t))} `;} return d+'Z'; }
  const w=x2-x1,h=y2-y1;
  return `M${round1(cx)},${round1(y1+h*0.92)} C${round1(x1-w*0.08)},${round1(y1+h*0.55)} ${round1(x1)},${round1(y1+h*0.18)} ${round1(x1+w*0.28)},${round1(y1+h*0.16)} C${round1(x1+w*0.43)},${round1(y1+h*0.15)} ${round1(cx)},${round1(y1+h*0.3)} ${round1(cx)},${round1(y1+h*0.38)} C${round1(cx)},${round1(y1+h*0.3)} ${round1(x1+w*0.57)},${round1(y1+h*0.15)} ${round1(x1+w*0.72)},${round1(y1+h*0.16)} C${round1(x2)},${round1(y1+h*0.18)} ${round1(x2+w*0.08)},${round1(y1+h*0.55)} ${round1(cx)},${round1(y1+h*0.92)} Z`;
}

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
          fill={stroke.fill ?? 'none'}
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
  const [shape, setShape] = useState<ShapeKind | null>(null);
  const [isFill, setIsFill] = useState(false);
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
  const brushRef = useRef({ color: '#222222', brushSize: 5, eraserSize: 10, isEraser: false, shape: null as ShapeKind | null, isFill: false });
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
    brushRef.current = { color: currentColor, brushSize, eraserSize, isEraser, shape, isFill };
  }, [currentColor, brushSize, eraserSize, isEraser, shape, isFill]);

  const registerZoomLabel = useCallback(
    (setter: ((zoom: number) => void) | null) => {
      zoomLabelRef.current = setter;
    }, []);

  // Mandala wale pastel rang hi Doodle ke default rang hain.
  const colors = [
    '#F6C6B8', '#F9DCC4', '#DCE8C8', '#BFE3D0', '#C9D6E8', '#F3C6C6',
    '#FFC0CB', '#DDA0DD', '#FFEAA7', '#96CEB4', '#45B7D1', '#4ECDC4',
  ];

  // Drawing area first: near-full width, and all height left after
  // the compact header/palette/slider/bottom bar (~294px reserved).
  const CANVAS_WIDTH = width - 16;
  const CANVAS_HEIGHT = Math.max(240, height - HEADER_TOP_PADDING - 292);

  // Commit the in-progress stroke (if any). Every touch exit —
  // end, cancel, second finger for zoom — goes through here so a
  // half-drawn stroke is never left floating uncommitted.
  const commitCurrentPath = useCallback(() => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    const brush0 = brushRef.current;
    const pts = allPointsRef.current;
    const d = brush0.shape && pts.length > 1
      ? doodleShapePath(brush0.shape, pts[0], pts[pts.length - 1])
      : doodlePathForCommit(doodleSmoothPath(pts));
    if (d) {
      const brush = brushRef.current;
      setPaths((prev) => [...prev, {
        id: ++strokeIdRef.current,
        d,
        color: brush.isEraser && !brush.shape ? "#fff" : brush.color,
        strokeWidth: brush.isEraser && !brush.shape ? brush.eraserSize : brush.brushSize,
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
    if (brushRef.current.isFill) {
      // Band jagah ke andar tap: sabse upar wali band drawing ke
      // neeche usi rang ki bhari copy, taaki kinare upar dikhein.
      setPaths((prev) => {
        for (let i = prev.length - 1; i >= 0; i -= 1) {
          const nums = prev[i].d.match(/-?\d+\.?\d*/g)?.map(Number) ?? [];
          if (nums.length < 4) continue;
          const closedShape = prev[i].d.trim().endsWith('Z');
          const startEndGap = Math.hypot(nums[0]-nums[nums.length-2], nums[1]-nums[nums.length-1]);
          if (!closedShape && startEndGap > 40) continue;
          const xs = nums.filter((_, j) => j % 2 === 0); const ys = nums.filter((_, j) => j % 2 === 1);
          if (locationX >= Math.min(...xs) && locationX <= Math.max(...xs) && locationY >= Math.min(...ys) && locationY <= Math.max(...ys)) {
            const closed = prev[i].d.trim().endsWith('Z') ? prev[i].d : `${prev[i].d} Z`;
            const fillStroke: Stroke = { id: ++strokeIdRef.current, d: closed, color: brushRef.current.color, strokeWidth: 0.01, fill: brushRef.current.color };
            const next = [...prev]; next.splice(i, 0, fillStroke); return next;
          }
        }
        return prev;
      });
      setRedoStack([]);
      return;
    }
    if (drawingRef.current) commitCurrentPath();
    livePointsRef.current = [{ x: locationX, y: locationY }];
    allPointsRef.current = [{ x: locationX, y: locationY }];
    lastPointRef.current = { x: locationX, y: locationY };
    drawingRef.current = true;
    redrawLiveNow();
  }, [commitCurrentPath, redrawLiveNow]);

  const handleTouchMove = useCallback((locationX: number, locationY: number) => {
    if (!drawingRef.current) return;
    if (brushRef.current.shape && allPointsRef.current.length) {
      allPointsRef.current.push({ x: locationX, y: locationY });
      liveApiRef.current?.setLive(doodleShapePath(brushRef.current.shape, allPointsRef.current[0], { x: locationX, y: locationY }));
      return;
    }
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

  const selectBrush = () => { setIsEraser(false); setShape(null); setIsFill(false); };
  const toggleEraser = () => { setIsEraser(true); setShape(null); setIsFill(false); };
  const selectFill = () => { setIsFill(true); setIsEraser(false); setShape(null); };
  const selectShape = (kind: ShapeKind) => { setShape(kind); setIsEraser(false); setIsFill(false); };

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
      {/* Compact header band: canvas keeps the space */}
      <ScreenHeader
        compact
        title="Digital Doodle"
        icon="brush-outline"
        style={{ marginBottom: 8 }}
        left={<BackButton onPress={handleClose} accessibilityLabel="Go back" />}
        right={<ZoomLabel onRegister={registerZoomLabel} />}
      />

      {/* Colors alag, tools alag: ek hi compact card, do saaf row */}
      <View style={{ marginBottom: 6, marginHorizontal: 12, backgroundColor: Colors.cardLavender, borderRadius: 18, borderWidth: 1, borderColor: '#E2D5F0', paddingVertical: 7, paddingHorizontal: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center', paddingRight: 4 }}>
            {colors.map((color) => (
              <TouchableOpacity key={color} onPress={() => handleColorSelect(color)} hitSlop={{ top: 8, bottom: 8, left: 2, right: 2 }}
                accessibilityRole="button" accessibilityLabel={`Brush color ${color}`}
                accessibilityState={{ selected: currentColor === color && !isEraser }}
                style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: color, marginHorizontal: 3,
                  borderWidth: currentColor === color && !isEraser ? 3 : 1,
                  borderColor: currentColor === color && !isEraser ? '#5B4BC4' : '#D9CFF5' }} />
            ))}
          </ScrollView>
          <TouchableOpacity activeOpacity={0.85} onPress={openColorPicker} hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
            accessibilityRole="button" accessibilityLabel="Custom color picker"
            style={{ width: 34, height: 34, borderRadius: 17, marginLeft: 6, backgroundColor: currentColor,
              borderWidth: 2, borderColor: '#5B4BC4', justifyContent: 'center', alignItems: 'center' }}>
            <Ionicons name="color-palette" size={18} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
        <View style={{ height: 1, backgroundColor: '#E2D5F0', marginVertical: 7 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
          {([
            { key: 'brush', icon: 'brush-outline', label: 'Brush', active: !isEraser && !shape && !isFill, onPress: selectBrush },
            { key: 'eraser', icon: 'bandage-outline', label: 'Eraser', active: isEraser, onPress: toggleEraser },
            { key: 'fill', icon: 'color-fill-outline', label: 'Fill', active: isFill, onPress: selectFill },
            { key: 'line', icon: 'remove-outline', label: 'Line', active: shape === 'line', onPress: () => selectShape('line') },
            { key: 'rect', icon: 'square-outline', label: 'Square', active: shape === 'rect', onPress: () => selectShape('rect') },
            { key: 'circle', icon: 'ellipse-outline', label: 'Circle', active: shape === 'circle', onPress: () => selectShape('circle') },
            { key: 'triangle', icon: 'triangle-outline', label: 'Triangle', active: shape === 'triangle', onPress: () => selectShape('triangle') },
            { key: 'star', icon: 'star-outline', label: 'Star', active: shape === 'star', onPress: () => selectShape('star') },
            { key: 'heart', icon: 'heart-outline', label: 'Heart', active: shape === 'heart', onPress: () => selectShape('heart') },
          ] as const).map((tool) => (
            <TouchableOpacity key={tool.key} onPress={tool.onPress} activeOpacity={0.85}
              accessibilityRole="button" accessibilityLabel={tool.label} accessibilityState={{ selected: tool.active }}
              style={{ flex: 1, maxWidth: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
                backgroundColor: tool.active ? '#5B4BC4' : Colors.surface,
                borderWidth: 1, borderColor: tool.active ? '#5B4BC4' : '#D9CFF5' }}>
              <Ionicons name={tool.icon as any} size={19} color={tool.active ? '#FFFFFF' : '#5B4BC4'} />
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Brush/Eraser Size Controls */}
      <View style={{ marginHorizontal: 12, marginBottom: 6, backgroundColor: Colors.cardBlue, borderRadius: 16, borderWidth: 1, borderColor: '#E2D5F0', paddingHorizontal: 12, paddingVertical: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ width: Math.max(6, Math.min(22, (isEraser ? eraserSize : brushSize) + 4)), height: Math.max(6, Math.min(22, (isEraser ? eraserSize : brushSize) + 4)), borderRadius: 11, backgroundColor: isEraser ? '#FFFFFF' : currentColor, borderWidth: 1, borderColor: '#D9CFF5', marginRight: 8 }} />
          <Text style={{ color: '#171233', fontSize: 13, width: 74, fontWeight: '600', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            {isEraser ? 'Eraser' : isFill ? 'Fill' : shape ? 'Shape' : 'Brush'} Size:
          </Text>
          <Text style={{ color: '#5B4BC4', fontSize: 13, fontWeight: 'bold', width: 26, flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
            {isEraser ? eraserSize : brushSize}
          </Text>
          <Slider style={{ flex: 1, marginLeft: 6 }} minimumValue={1} maximumValue={isEraser ? 30 : 20}
            value={isEraser ? eraserSize : brushSize}
            onValueChange={(value) => { if (isEraser) setEraserSize(Math.round(value)); else setBrushSize(Math.round(value)); }}
            minimumTrackTintColor="#8A72D6" maximumTrackTintColor="#E2D5F0" thumbTintColor="#5B4BC4" />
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
        marginBottom: 12,
        marginHorizontal: 12,
        justifyContent: 'space-between',
        paddingHorizontal: 8,
        paddingVertical: 7,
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
            flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 16,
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
            flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 16,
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
            flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 16,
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
            flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 16,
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
            padding: 18,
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
                width: 56,
                height: 56,
                borderRadius: 28,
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

                        {/* Halke-gehre shade ek tap par */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 }}>
              {[85, 70, 55, 40, 25].map((l) => {
                const shade = hslToHex(hue, saturation, l);
                return (
                  <TouchableOpacity key={l} accessibilityRole="button" accessibilityLabel={`Shade ${l}`}
                    onPress={() => { setLightness(l); setCustomColor(shade); }}
                    style={{ width: 42, height: 30, borderRadius: 10, backgroundColor: shade, borderWidth: lightness === l ? 3 : 1, borderColor: lightness === l ? '#5B4BC4' : '#D9CFF5' }} />
                );
              })}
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
