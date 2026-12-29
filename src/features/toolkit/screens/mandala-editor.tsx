import { topSafePadding } from '@/lib/topSafePadding';
import { ScreenHeader } from '@/components/ScreenHeader';
import { memo, useCallback, useEffect, useLayoutEffect, useState, useRef } from "react";
import type * as React from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { BackHandler, View, Text, ScrollView, TouchableOpacity, StyleSheet, Image, useWindowDimensions } from "react-native";
import * as Sharing from "expo-sharing";
import Svg, { Path } from "react-native-svg";
import { mandalaTemplates } from "@/constants/data/mandala-data";
import { MandalaTemplate } from "@/types/MandalaTemplateType";
import ColorPickerModal from "@/components/ColorPicker";
import { captureRef } from "react-native-view-shot";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/Colors";
import { useRouter } from "expo-router";

import { PinchZoomView } from "@/components/PinchZoomView";
import { Alert } from '@/lib/appAlert';

// Surrounding UI only (header, template strip, colour tray, canvas card,
// action buttons) in the app's yellowish + purple forced-light theme.
// The mandala artwork, its paths, the colour palette and the colouring
// logic below are unchanged.
// Mandala SVG canvas par banta hai. Native Skia canvas template
// select karte hi crash kar raha tha ("Something went wrong"):
// Skia 2.14 me path badalna (addPath) band ho gaya hai, aur outline
// wahi kar raha tha. Doodle bhi isi wajah se SVG par hai. Har part
// memoised hai, rang sirf tap wale part ka badalta hai.

// Hint text keeps its own zoom state: pinch zoom must not
// re-render the whole screen just to update "1.5x".
const CanvasHint = memo(function CanvasHint({ register }: {
  register: (setZoom: ((zoom: number) => void) | null) => void;
}) {
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    register(setZoom);
    return () => { register(null); };
  }, [register]);
  return (
    <Text style={styles.canvasHint}>
      Tap a part to colour it · Pinch to zoom{zoom > 1 ? ` · ${zoom.toFixed(1)}x` : ''}
    </Text>
  );
});

// One SVG path with its own fill state: a colour tap updates only
// the tapped part, so the other paths (up to ~1206) and the whole
// screen skip re-rendering on old phones. Artwork/palette/logic
// unchanged.
const MandalaPath = memo(function MandalaPath({ id, d, defaultFill, strokeWidth, onPress, register }: {
  id: number; d: string; defaultFill: string; strokeWidth: number;
  onPress: (id: number) => void;
  register: (id: number, setFill: (fill: string) => void, defaultFill: string) => () => void;
}) {
  const [fill, setFill] = useState(defaultFill);
  useEffect(() => register(id, setFill, defaultFill), [id, defaultFill, register]);
  return (
    <Path
      d={d}
      onPressIn={() => onPress(id)}
      fill={fill}
      stroke="black"
      strokeWidth={strokeWidth}
    />
  );
});

// The full mandala, memoised so colour taps and zoom text changes
// never rebuild the path list.
const SvgMandalaCanvas = memo(function SvgMandalaCanvas({ template, size, onPress, register }: {
  template: MandalaTemplate; size: number;
  onPress: (id: number) => void;
  register: (id: number, setFill: (fill: string) => void, defaultFill: string) => () => void;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="5 5 500 500"
      preserveAspectRatio="xMidYMid meet"
    >
      {template.path.map((p) => (
        <MandalaPath
          key={`${template.id}-${p.id}`}
          id={p.id}
          d={p.d}
          onPress={onPress}
          register={register}
          defaultFill={p.defaultFill}
          strokeWidth={template.strokeWidth}
        />
      ))}
    </Svg>
  );
});

const SampleMandala = () => {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  // Drawing area first: the canvas is the biggest square that fits
  // the card. It must be an explicit pixel size, never flex or a
  // percentage: the zoomable view sizes itself to its content, so a
  // flex/percentage child collapses to zero height and the mandala
  // neither shows nor takes taps (every template looked broken).
  const [canvasArea, setCanvasArea] = useState<{ width: number; height: number } | null>(null);
  const canvasSize = Math.max(
    240,
    Math.min(
      canvasArea ? canvasArea.width - 12 : windowWidth - 28,
      canvasArea ? canvasArea.height - 40 : windowWidth - 28,
    ),
  );
  const [selectedTemplate, setSelectedTemplate] = useState<MandalaTemplate | null>(null);
  const [hasColouring, setHasColouring] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const zoomHintRef = useRef<((zoom: number) => void) | null>(null);
  const registerZoomHint = useCallback((setZoom: ((zoom: number) => void) | null) => {
    zoomHintRef.current = setZoom;
  }, []);

  const [showColorPicker, setShowColorPicker] = useState(false);
  const [selectedColor, setSelectedColor] = useState<string>("#DDA0DD");

  const predefinedColors = [
    "#F6C6B8", "#F9DCC4", "#DCE8C8", "#BFE3D0", "#C9D6E8", "#F3C6C6",
    "#FFC0CB", "#DDA0DD", "#FFEAA7", "#96CEB4", "#45B7D1", "#4ECDC4",
    "#FF6B6B", "#FFA500", "#FF0000", "#800080", "#0000FF", "#000000",
    "#00FF00", "#FFFF00", "#FF00FF", "#00FFFF", "#A52A2A", "#808080",
  ];

  const [isSharing, setIsSharing] = useState(false);
  const sharingRef = useRef(false);

  // Switching template, clearing or closing throws the colouring
  // away, so confirm first whenever anything is coloured.
  const confirmDiscard = useCallback((action: () => void) => {
    if (!hasColouring) { action(); return; }
    Alert.alert('Discard colouring?', 'Your current colouring will be lost.', [
      { text: 'Keep colouring', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: action },
    ]);
  }, [hasColouring]);

  // Hardware back asks before throwing the colouring away, same as
  // the on-screen close button.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      confirmDiscard(() => router.back());
      return true;
    });
    return () => subscription.remove();
  }, [confirmDiscard, router]);

  // Stable tap handler (refs, not deps) so memoised paths do not
  // re-render when the selected colour/template changes either.
  const selectedColorRef = useRef(selectedColor);
  useLayoutEffect(() => { selectedColorRef.current = selectedColor; }, [selectedColor]);
  const selectedTemplateRef = useRef(selectedTemplate);
  useLayoutEffect(() => { selectedTemplateRef.current = selectedTemplate; }, [selectedTemplate]);
  // Fill setters of the mounted paths, so a tap recolours one part
  // directly without re-rendering the screen.
  const fillSettersRef = useRef(new Map<number, { setFill: (fill: string) => void; defaultFill: string }>());
  const pathColorsRef = useRef<Record<number, string>>({});
  const registerPath = useCallback((id: number, setFill: (fill: string) => void, defaultFill: string) => {
    fillSettersRef.current.set(id, { setFill, defaultFill });
    return () => {
      if (fillSettersRef.current.get(id)?.setFill === setFill) {
        fillSettersRef.current.delete(id);
      }
    };
  }, []);
  // Undo/redo: har rang-badal ek kadam hai (purana rang ya
  // undefined = template ka asal rang). Artwork/logic waisa hi.
  type ColourStep = { id: number; prev: string | undefined; next: string };
  const undoStackRef = useRef<ColourStep[]>([]);
  const redoStackRef = useRef<ColourStep[]>([]);
  const syncHistoryButtons = useCallback(() => {
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(redoStackRef.current.length > 0);
  }, []);
  const resetHistory = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    syncHistoryButtons();
  }, [syncHistoryButtons]);
  const applyColour = useCallback((id: number, colour: string | undefined) => {
    const entry = fillSettersRef.current.get(id);
    if (colour === undefined) {
      delete pathColorsRef.current[id];
      if (entry) entry.setFill(entry.defaultFill);
    } else {
      pathColorsRef.current[id] = colour;
      entry?.setFill(colour);
    }
    setHasColouring(Object.keys(pathColorsRef.current).length > 0);
  }, []);
  const undoColour = useCallback(() => {
    const step = undoStackRef.current.pop();
    if (!step) return;
    redoStackRef.current.push(step);
    applyColour(step.id, step.prev);
    syncHistoryButtons();
  }, [applyColour, syncHistoryButtons]);
  const redoColour = useCallback(() => {
    const step = redoStackRef.current.pop();
    if (!step) return;
    undoStackRef.current.push(step);
    applyColour(step.id, step.next);
    syncHistoryButtons();
  }, [applyColour, syncHistoryButtons]);
  const clearColours = useCallback(() => {
    Object.keys(pathColorsRef.current).forEach((key) => {
      const entry = fillSettersRef.current.get(Number(key));
      if (entry) entry.setFill(entry.defaultFill);
    });
    pathColorsRef.current = {};
    resetHistory();
    setHasColouring(false);
  }, [resetHistory]);
  const handlePress = useCallback((id: number) => {
    if (!selectedTemplateRef.current) return;
    const prev = pathColorsRef.current[id];
    if (prev === selectedColorRef.current) return;
    undoStackRef.current.push({ id, prev, next: selectedColorRef.current });
    redoStackRef.current = [];
    syncHistoryButtons();
    pathColorsRef.current[id] = selectedColorRef.current;
    fillSettersRef.current.get(id)?.setFill(selectedColorRef.current);
    setHasColouring(true);
  }, [syncHistoryButtons]);

  // inside your component
  const svgRef = useRef<React.ElementRef<typeof View> | null>(null);

  // This opens the share sheet (no gallery permission is requested),
  // so every label says Share, not Save.
  const saveSvgToGallery = async () => {
    if (sharingRef.current) return; // double-tap guard
    sharingRef.current = true;
    setIsSharing(true);
    try {
      if (svgRef.current) {
        // Capture the SVG as an image
        const uri = await captureRef(svgRef.current, {
          format: "png",
          quality: 1,
        });

        // Use Sharing to avoid broad media permissions
        const isAvailable = await Sharing.isAvailableAsync();
        if (isAvailable) {
          await Sharing.shareAsync(uri, {
            mimeType: 'image/png',
            dialogTitle: 'Share Mandala',
            UTI: 'public.png',
          });
        } else {
          Alert.alert("Error", "Sharing is not available on this device");
        }
      }
    } catch {
      Alert.alert("Error", "Failed to share your mandala. Please try again.");
    } finally {
      sharingRef.current = false;
      setIsSharing(false);
    }
  };

  return (
    <View style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={styles.content}>
        {/* Mandala top app bar: X close, share (custom colour sirf colour tray mein) */}
        <ScreenHeader compact topPadding={12} style={{ marginHorizontal: -8, marginBottom: 4 }}>
        <View style={styles.topBar}>
          <TouchableOpacity onPress={() => confirmDiscard(() => router.back())} style={styles.topCircle}
            accessibilityRole="button" accessibilityLabel="Close mandala colouring">
            <Ionicons name="close" size={20} color="#171233" />
          </TouchableOpacity>
          <Text style={[styles.subtitle, { flexShrink: 1 }]} numberOfLines={2} maxFontSizeMultiplier={1.15}>{'Pick a design, choose a colour,\ntap a part to fill it.'}</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TouchableOpacity onPress={() => { if (selectedTemplate) void saveSvgToGallery(); }}
              disabled={!selectedTemplate || isSharing} style={[styles.topCircle, (!selectedTemplate || isSharing) && { opacity: 0.45 }]}
              accessibilityRole="button" accessibilityLabel="Share image"
              accessibilityState={{ disabled: !selectedTemplate || isSharing, busy: isSharing }}>
              <Ionicons name="share-outline" size={20} color="#171233" />
            </TouchableOpacity>
          </View>
        </View>
        </ScreenHeader>
        {/* Template selection (compact strip, canvas keeps the space) */}
        <View style={styles.card}>
          <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Choose a template</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.stripScroll} contentContainerStyle={styles.templateRow}>
            {mandalaTemplates.map((template) => (
              <TouchableOpacity
                key={template.id}
                style={[
                  styles.templateItem,
                  selectedTemplate?.id === template.id && styles.selectedTemplate,
                ]}
                onPress={() => {
                  if (selectedTemplate?.id === template.id) return;
                  confirmDiscard(() => {
                    pathColorsRef.current = {};
                    resetHistory();
                    setHasColouring(false);
                    setSelectedTemplate(template);
                  });
                }}
                accessibilityRole="button"
                accessibilityLabel={`Template ${template.name}`}
                accessibilityState={{ selected: selectedTemplate?.id === template.id }}
              >
                <View style={styles.templatePreview}>
                  <Image fadeDuration={0}
                    source={template.image_url}
                    style={styles.previewCanvas}
                    resizeMode="contain"
                  />
                </View>
                <Text style={[styles.templateName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{template.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Colour tray */}
        <View style={styles.card}>
          <View style={styles.trayHeader}>
            <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Colours</Text>
            <View style={styles.selectedColourWrap}>
              <View style={[styles.selectedColourDot, { backgroundColor: selectedColor }]} />
              <Text style={[styles.selectedColourText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Selected</Text>
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.stripScroll} contentContainerStyle={styles.colourRow}>
            {predefinedColors.map((color) => (
              <TouchableOpacity
                key={color}
                hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                onPress={() => setSelectedColor(color)}
                style={[
                  styles.colorCircle,
                  { backgroundColor: color },
                  selectedColor === color && styles.selectedColorCircle,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Colour ${color}`}
                accessibilityState={{ selected: selectedColor === color }}
              >
                {selectedColor === color ? (
                  <Ionicons name="checkmark" size={17} color="#171233" />
                ) : null}
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
              onPress={() => setShowColorPicker(true)}
              style={[styles.colorCircle, styles.addColorCircle]}
              accessibilityRole="button"
              accessibilityLabel="Custom colour"
            >
              <Ionicons name="add" size={20} color={'#5B4BC4'} />
            </TouchableOpacity>
          </ScrollView>
        </View>

        {/* Canvas */}
        <View
          style={styles.canvasCard}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setCanvasArea((prev) =>
              prev && Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
                ? prev
                : { width, height },
            );
          }}
        >
          {selectedTemplate ? (
            <>
              <View style={[styles.canvasBox, { width: canvasSize, height: canvasSize }]}>
                <PinchZoomView
                  maxZoom={5}
                  onZoomEnd={(zoom) => zoomHintRef.current?.(zoom)}
                >
                  <View
                    ref={svgRef}
                    collapsable={false} // <-- very important for captureRef to work
                    style={{
                      width: canvasSize,
                      height: canvasSize,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: "#FFFFFF",
                    }}
                  >
                    <SvgMandalaCanvas
                      template={selectedTemplate}
                      size={canvasSize}
                      onPress={handlePress}
                      register={registerPath}
                    />
                  </View>
                </PinchZoomView>
              </View>
              <CanvasHint register={registerZoomHint} />
            </>
          ) : (
            <View style={[styles.emptyCanvas, { width: canvasSize, height: canvasSize }]}>
              <Ionicons name="flower-outline" size={44} color={'#B3A6E6'} />
              <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Your mandala will appear here</Text>
              <Text style={styles.emptyText}>Select a template above to start colouring.</Text>
            </View>
          )}
        </View>

        {/* Actions */}
        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.historyButton, !canUndo && styles.buttonDisabled]}
            disabled={!canUndo}
            onPress={undoColour}
            accessibilityRole="button"
            accessibilityLabel="Undo"
            accessibilityState={{ disabled: !canUndo }}
          >
            <Ionicons name="arrow-undo-outline" size={20} color={'#5B4BC4'} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.historyButton, !canRedo && styles.buttonDisabled]}
            disabled={!canRedo}
            onPress={redoColour}
            accessibilityRole="button"
            accessibilityLabel="Redo"
            accessibilityState={{ disabled: !canRedo }}
          >
            <Ionicons name="arrow-redo-outline" size={20} color={'#5B4BC4'} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.saveButton, (!selectedTemplate || isSharing) && styles.buttonDisabled]}
            disabled={!selectedTemplate || isSharing}
            onPress={() => {
              void saveSvgToGallery();
            }}
            accessibilityRole="button"
            accessibilityLabel="Share image"
            accessibilityState={{ disabled: !selectedTemplate || isSharing, busy: isSharing }}
          >
            <Ionicons name="share-outline" size={18} color={'#FFFFFF'} />
            <Text style={[styles.saveButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Share image</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.clearButton, (!selectedTemplate || !hasColouring) && styles.buttonDisabled]}
            onPress={() => confirmDiscard(() => {
              // Clear removes only the colours; the chosen template
              // stays so the user can colour it again right away.
              clearColours();
            })}
            disabled={!selectedTemplate || !hasColouring}
            accessibilityRole="button"
            accessibilityLabel="Clear colours"
            accessibilityState={{ disabled: !selectedTemplate || !hasColouring }}
          >
            <Ionicons name="refresh-outline" size={18} color={'#5B4BC4'} />
            <Text style={[styles.clearButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Clear</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Custom color modal */}
      <ColorPickerModal
        visible={showColorPicker}
        initialColor={selectedColor}
        onApply={(color) => setSelectedColor(color)}
        onClose={() => setShowColorPicker(false)}
      />
    </View>
  );
};

export default SampleMandala;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  // Full-height column: compact tools top/bottom, canvas flexes into
  // all remaining space so drawing gets most of the screen.
  content: {
    flex: 1,
    paddingTop: topSafePadding(36, 10),
    paddingHorizontal: 8,
    paddingBottom: 14,
    gap: 8,
  },
  subtitle: {
    flex: 1,
    fontSize: 15,
    lineHeight: 19,
    fontWeight: '600',
    color: '#171233',
    textAlign: 'center',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.cardLavender,
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#E2D5F0',
  },
  sectionTitle: {
    width: 58,
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: "700",
    color: '#171233',
  },
  stripScroll: {
    flex: 1,
  },
  templateRow: {
    gap: 8,
    paddingRight: 4,
    alignItems: 'center',
  },
  templateItem: {
    alignItems: "center",
    padding: 5,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: '#E2D5F0',
    width: 62,
  },
  selectedTemplate: {
    borderColor: '#5B4BC4',
    backgroundColor: Colors.sunGlowSoft,
  },
  templatePreview: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    marginBottom: 3,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: '#E2D5F0',
  },
  previewCanvas: {
    width: "100%",
    height: "100%",
  },
  templateName: {
    fontSize: 10.5,
    lineHeight: 12,
    color: '#4B4560',
    textAlign: "center",
    fontWeight: "600",
    maxWidth: 54,
  },
  trayHeader: {
    width: 58,
    gap: 4,
  },
  selectedColourWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  selectedColourDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#E2D5F0',
  },
  selectedColourText: {
    fontSize: 11,
    fontWeight: "700",
    color: '#171233',
  },
  colourRow: {
    alignItems: "center",
    gap: 8,
    paddingVertical: 2,
    paddingRight: 4,
  },
  colorCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 3,
    elevation: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  selectedColorCircle: {
    borderWidth: 3,
    borderColor: '#5B4BC4',
    transform: [{ scale: 1.12 }],
  },
  addColorCircle: {
    backgroundColor: Colors.sunGlowSoft,
    borderWidth: 1.5,
    borderColor: '#5B4BC4',
    borderStyle: "dashed",
  },
  // Pastel lavender frame (student-panel card colour); the paper
  // inside stays white so the artwork itself is unchanged.
  canvasCard: {
    flex: 1,
    backgroundColor: Colors.cardLavender,
    borderRadius: 24,
    padding: 6,
    alignItems: "center",
    borderWidth: 1,
    borderColor: '#E2D5F0',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 3,
  },
  canvasBox: {
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2D5F0',
  },
  canvasHint: {
    marginTop: 6,
    marginBottom: 2,
    fontSize: 11.5,
    color: "#4B4560",
    textAlign: "center",
  },
  emptyCanvas: {
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 24,
    borderRadius: 20,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: '#D9CFF5',
    backgroundColor: Colors.surface,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: '#171233',
    textAlign: "center",
  },
  emptyText: {
    fontSize: 13,
    lineHeight: 18,
    color: '#4B4560',
    textAlign: "center",
  },
  actions: {
    flexDirection: "row",
    gap: 8,
  },
  saveButton: {
    flex: 1.4,
    minWidth: 0,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.buttonPrimary,
    borderRadius: 20,
    paddingHorizontal: 14,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 4,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: "700",
    flexShrink: 1,
  },
  clearButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.cardPink,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#E2D5F0',
    paddingHorizontal: 14,
  },
  clearButtonText: {
    color: '#5B4BC4',
    fontSize: 15,
    fontWeight: "700",
    flexShrink: 1,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  historyButton: {
    width: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.cardLavender,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: '#E2D5F0',
  },

  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, paddingVertical: 2 },
  topCircle: { width: 42, height: 42, borderRadius: 21, backgroundColor: Colors.cardLavender, borderWidth: 1, borderColor: '#E2D5F0', alignItems: "center", justifyContent: "center" },
});
