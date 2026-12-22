import { Ionicons } from '@expo/vector-icons';
import { logger } from '@/lib/logger';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { ReactNativeZoomableView } from '@openspacelabs/react-native-zoomable-view';
import Slider from '@react-native-community/slider';
import * as Sharing from 'expo-sharing';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, TouchableWithoutFeedback, useWindowDimensions, View, StatusBar } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { doodlePathForCommit } from '@/lib/toolkitLogic';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

// Conditional import: drawing library may be unavailable
let Canvas: any = null;
let Path: any = null;
let SkiaApi: any = null;

try {
  const Skia = require('@shopify/react-native-skia');
  Canvas = Skia.Canvas;
  Path = Skia.Path;
  SkiaApi = Skia.Skia;
} catch (error) {
  logger.warn('Skia not available in this environment:', error instanceof Error ? error.message : String(error));
}


export default function EnhancedDoodle() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const [isSaving, setIsSaving] = useState(false);

  const [paths, setPaths] = useState<{ d: string; color: string; strokeWidth: number }[]>([]);
  const [redoStack, setRedoStack] = useState<{ d: string; color: string; strokeWidth: number }[]>([]);
  const [zoomLevel, setZoomLevel] = useState(1);

  const [currentPath, setCurrentPath] = useState<string>('');
  const [currentColor, setCurrentColor] = useState<string>('#222222');
  const [brushSize, setBrushSize] = useState<number>(5);
  const [eraserSize, setEraserSize] = useState<number>(10);
  const [isEraser, setIsEraser] = useState<boolean>(false);
  const [drawing, setDrawing] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [customColor, setCustomColor] = useState('#FF0000');
  const [hue, setHue] = useState(0);
  const [saturation, setSaturation] = useState(100);
  const [lightness, setLightness] = useState(50);
  const canvasRef = useRef<View>(null);
  // Refs mirror the in-progress stroke so touch handlers never act on
  // stale state (the source of ghost strokes), and guard saving
  // synchronously against double-taps before state re-renders.
  const currentPathRef = useRef('');
  // Live stroke lives in a Skia path object, not React state: moving
  // the finger only extends the path and redraws the canvas, so the
  // whole screen does not re-render on every touch point.
  const livePathRef = useRef<any>(null);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const skiaCanvasRef = useRef<any>(null);
  const drawingRef = useRef(false);
  const savingRef = useRef(false);
  const scrollViewRef = useRef<ScrollView>(null);

  const colors = ['#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF', '#00FFFF', '#FFA500', '#800080'];

  // Drawing area first: near-full width, and all height left after
  // the compact header/palette/slider/bottom bar (~294px reserved).
  const CANVAS_WIDTH = width - 16;
  const CANVAS_HEIGHT = Math.max(260, height - HEADER_TOP_PADDING - 244);

  // Commit the in-progress stroke (if any) and clear the ghost path.
  // Every touch exit — end, cancel, second finger for zoom — goes
  // through here so a half-drawn stroke is never left floating
  // uncommitted on the canvas.
  const commitCurrentPath = () => {
    const committed = doodlePathForCommit(currentPathRef.current);
    currentPathRef.current = '';
    livePathRef.current = null;
    lastPointRef.current = null;
    drawingRef.current = false;
    setCurrentPath('');
    setDrawing(false);
    if (committed) {
      setPaths((prev) => [
        ...prev,
        {
          d: committed,
          color: isEraser ? "#fff" : currentColor,
          strokeWidth: isEraser ? eraserSize : brushSize,
        },
      ]);
      setRedoStack([]);
    }
  };

  const handleTouchStart = (e: any) => {
    // Only start drawing if exactly one finger; a second finger means
    // zoom, so commit what was drawn instead of leaving a ghost.
    if (e.nativeEvent.touches.length === 1) {
      if (currentPathRef.current) commitCurrentPath();
      const { locationX, locationY } = e.nativeEvent;
      currentPathRef.current = `M${locationX.toFixed(1)},${locationY.toFixed(1)}`;
      const live = SkiaApi?.Path?.Make?.();
      if (live) {
        live.moveTo(locationX, locationY);
        live.lineTo(locationX + 0.01, locationY);
      }
      livePathRef.current = live ?? null;
      lastPointRef.current = { x: locationX, y: locationY };
      drawingRef.current = true;
      setCurrentPath(currentPathRef.current);
      setDrawing(true);
    } else {
      commitCurrentPath();
    }
  };

  const handleTouchMove = (e: any) => {
    if (!drawingRef.current) return;
    if (e.nativeEvent.touches.length !== 1) return; // ignore if multi-touch
    const { locationX, locationY } = e.nativeEvent;
    const last = lastPointRef.current;
    // Skip points closer than a pixel: the line looks the same and
    // the path stays short on slow phones.
    if (last && Math.abs(locationX - last.x) < 1 && Math.abs(locationY - last.y) < 1) return;
    lastPointRef.current = { x: locationX, y: locationY };
    currentPathRef.current += ` L${locationX.toFixed(1)},${locationY.toFixed(1)}`;
    if (livePathRef.current) {
      livePathRef.current.lineTo(locationX, locationY);
      skiaCanvasRef.current?.redraw?.();
    } else {
      setCurrentPath(currentPathRef.current);
    }
  };

  const handleTouchEnd = () => {
    commitCurrentPath();
  };

  const handleTouchCancel = () => {
    commitCurrentPath();
  };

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


  const handleClose = () => {
    if (paths.length === 0 && !currentPathRef.current) { router.back(); return; }
    Alert.alert('Discard doodle?', 'Your drawing will be lost.', [
      { text: 'Keep drawing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => router.back() },
    ]);
  };

  // Hardware back asks before throwing the drawing away, same as
  // the on-screen back button.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      handleClose();
      return true;
    });
    return () => subscription.remove();
    // handleClose reads the latest paths via this dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paths]);

  const handleClear = () => {
    if (paths.length === 0 && !currentPath) return;
    Alert.alert('Clear Doodle', 'Remove the whole drawing? This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => {
        setPaths([]);
        setRedoStack([]);
        currentPathRef.current = '';
        livePathRef.current = null;
        lastPointRef.current = null;
        drawingRef.current = false;
        setCurrentPath('');
        setDrawing(false);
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
    } catch (error) {
      logger.warn('Doodle share failed');
      Alert.alert('Error', 'Failed to share your doodle. Please try again.');
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  // Fallback UI if the drawing library is not available
  if (!Canvas || !Path) {
    return (
      <View style={{ flex: 1, backgroundColor: 'transparent', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
        <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
        <View style={{ backgroundColor: Colors.cardLavender, borderRadius: 24, borderWidth: 1, borderColor: '#E2D5F0', padding: 24, alignItems: 'center', maxWidth: 420 }}>
        <Text style={{ fontSize: 24, fontWeight: 'bold', marginBottom: 20, textAlign: 'center', color: '#171233' }}>
          <Ionicons name="color-palette-outline" size={22} color="#171233" /> Doodle Feature
        </Text>
        <Text style={{ fontSize: 16, marginBottom: 30, textAlign: 'center', color: '#4B4560' }}>
          Drawing is not available on this device right now. Please try again later.
        </Text>
        <BackButton onPress={() => router.back()} accessibilityLabel="Go back" />
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {/* Compact header: back + title share one row, canvas keeps the space */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 12, marginBottom: 8 }}>
        <BackButton onPress={handleClose} accessibilityLabel="Go back" />
        <Text style={{ color: '#171233', fontSize: 24, fontWeight: 'bold', flex: 1 }} numberOfLines={1} adjustsFontSizeToFit>
          Digital Doodle
        </Text>
        <Text style={{ color: '#5B4BC4', fontSize: 13, fontWeight: '700' }}>{zoomLevel.toFixed(1)}x</Text>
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
          <Text style={{ color: '#5B4BC4', fontWeight: 'bold', fontSize: 12 }}>E</Text>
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
          <Text style={{ color: '#7C6BD9', fontWeight: 'bold', fontSize: 14 }}>+</Text>
        </TouchableOpacity>
        </ScrollView>
      </View>

      {/* Brush/Eraser Size Controls */}
      <View style={{ marginHorizontal: 16, marginBottom: 8, backgroundColor: Colors.cardBlue, borderRadius: 20, borderWidth: 1, borderColor: '#E2D5F0', paddingHorizontal: 14, paddingVertical: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ color: '#5B4BC4', fontSize: 14, width: 80, fontWeight: '600' }}>
            {isEraser ? 'Eraser' : 'Brush'} Size:
          </Text>
          <Text style={{ color: '#7C6BD9', fontSize: 14, fontWeight: 'bold', width: 30 }}>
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

      {/* Enhanced Canvas Area with Two-Finger Zoom */}
      <View style={{ flex: 1, paddingHorizontal: 16, paddingBottom: 8 }}>
        <ScrollView
          ref={scrollViewRef}
          style={{ flex: 1 }}
          contentContainerStyle={{
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '100%',
          }}
          minimumZoomScale={1}
          maximumZoomScale={3}
          bouncesZoom={true}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          pinchGestureEnabled={true}
          scrollEnabled={false}
          centerContent={true}

        >
          <View
            ref={canvasRef}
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
            <TouchableWithoutFeedback>
              <View style={{ width: '100%', height: '100%', }}>
                <ReactNativeZoomableView
                  maxZoom={5.5}
                  minZoom={1}
                  zoomStep={0.5}
                  initialZoom={1}
                  bindToBorders={true}
                  panEnabled={false}
                  style={{flex: 1, display: 'flex',  width: "100%"}}
                  onZoomAfter={(event, gestureState, zoomableViewEventObject) => {
                    setZoomLevel(zoomableViewEventObject.zoomLevel);
                  }}
                >
                <Canvas
                  ref={skiaCanvasRef}
                  style={{ width: '100%', height: '100%', }}
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                  onTouchCancel={handleTouchCancel}
                >
                  {paths.map((p, i) => (
                    <Path
                      key={i}
                      path={p.d}
                      color={p.color}
                      style="stroke"
                      strokeWidth={p.strokeWidth}
                      strokeCap="round"
                      strokeJoin="round"
                    />
                  ))}
                  {drawing && currentPath ? (
                    <Path
                      path={livePathRef.current ?? doodlePathForCommit(currentPath) ?? currentPath}
                      color={isEraser ? '#fff' : currentColor}
                      style="stroke"
                      strokeWidth={isEraser ? eraserSize : brushSize}
                      strokeCap="round"
                      strokeJoin="round"
                    />
                  ) : null}
                </Canvas>
                </ReactNativeZoomableView>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </ScrollView>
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
          <Ionicons name="trash-outline" size={20} color="#C2436B" /><Text style={{ fontSize: 11, fontWeight: '700', color: '#171233' }}>Clear</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={saveToGallery}
          disabled={isSaving || (paths.length === 0 && !currentPath)}
          accessibilityRole="button"
          accessibilityLabel="Share doodle"
          accessibilityState={{ disabled: isSaving || (paths.length === 0 && !currentPath), busy: isSaving }}
          style={{
            backgroundColor: paths.length === 0 && !currentPath ? Colors.surface : isSaving ? '#6EE7B7' : '#A7F3D0',
            opacity: isSaving ? 0.65 : 1,
            flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, borderRadius: 16,
            elevation: 2,
            shadowColor: '#8B7AC8',
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.12,
            shadowRadius: 2,
          }}
        >
          <Ionicons name={isSaving ? 'hourglass-outline' : 'share-outline'} size={20} color="#5B4BC4" style={{ opacity: paths.length === 0 && !currentPath ? 0.3 : 1 }} /><Text style={{ fontSize: 11, fontWeight: '700', color: '#171233', opacity: paths.length === 0 && !currentPath ? 0.3 : 1 }}>{isSaving ? 'Sharing…' : 'Share'}</Text>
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
          <Ionicons name="arrow-undo-outline" size={20} color="#171233" style={{ opacity: paths.length === 0 ? 0.3 : 1 }} /><Text style={{ fontSize: 11, fontWeight: '700', color: '#171233', opacity: paths.length === 0 ? 0.3 : 1 }}>Undo</Text>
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
          <Ionicons name="arrow-redo-outline" size={20} color="#171233" style={{ opacity: redoStack.length === 0 ? 0.3 : 1 }} /><Text style={{ fontSize: 11, fontWeight: '700', color: '#171233', opacity: redoStack.length === 0 ? 0.3 : 1 }}>Redo</Text>
        </TouchableOpacity>

      </View>

      {/* VS Code Style Color Picker Modal */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showColorPicker}
        transparent={true}
        animationType="fade"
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
              marginBottom: 20,
            }}>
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
                marginTop: 8,
              }}>
                {customColor.toUpperCase()}
              </Text>
            </View>

            {/* Hue Slider */}
            <View style={{ marginBottom: 16 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#171233', marginBottom: 8 }}>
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
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#171233', marginBottom: 8 }}>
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
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#5B4BC4', marginBottom: 8 }}>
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
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#171233', marginBottom: 8 }}>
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
                <Text style={{ color: '#C2436B', fontSize: 16, fontWeight: 'bold' }}>Cancel</Text>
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
                <Text style={{ color: '#059669', fontSize: 16, fontWeight: 'bold' }}>Apply</Text>
              </TouchableOpacity>
            </View>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

    </View>
  );
}
