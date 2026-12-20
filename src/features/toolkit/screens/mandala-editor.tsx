import { memo, useCallback, useState, useRef } from "react";
import { LinearGradient } from 'expo-linear-gradient';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Image, StatusBar, useWindowDimensions } from "react-native";
import * as Sharing from "expo-sharing";
import Svg, { Path } from "react-native-svg";
import { mandalaTemplates } from "@/constants/data/mandala-data";
import { MandalaTemplate } from "@/types/MandalaTemplateType";
import ColorPickerModal from "@/components/ColorPicker";
import { captureRef } from "react-native-view-shot";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/Colors";
import { useRouter } from "expo-router";

import { ReactNativeZoomableView } from "@openspacelabs/react-native-zoomable-view";
import { Alert } from '@/lib/appAlert';

// Surrounding UI only (header, template strip, colour tray, canvas card,
// action buttons) in the app's yellowish + purple forced-light theme.
// The mandala artwork, its paths, the colour palette and the colouring
// logic below are unchanged.
// One memoised SVG path: a colour tap changes only the tapped
// path's fill prop, so the other paths (up to ~1206) skip
// re-rendering on old phones. Artwork/palette/logic unchanged.
const MandalaPath = memo(function MandalaPath({ id, d, fill, strokeWidth, onPress }: {
  id: number; d: string; fill: string; strokeWidth: number;
  onPress: (id: number) => void;
}) {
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

const SampleMandala = () => {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  // Canvas fits the phone instead of a fixed 400px box overflowing it.
  const canvasSize = Math.max(240, Math.min(400, windowWidth - 64));
  const [selectedTemplate, setSelectedTemplate] = useState<MandalaTemplate | null>(null);
  const [pathColors, setPathColors] = useState<Record<number, string>>({});
  const [zoomLevel, setZoomLevel] = useState(1);

  const [showColorPicker, setShowColorPicker] = useState(false);
  const [selectedColor, setSelectedColor] = useState<string>("#FF0000");

  const predefinedColors = [
    "#F6C6B8", "#F9DCC4", "#DCE8C8", "#BFE3D0", "#C9D6E8", "#F3C6C6",
    "#FFC0CB", "#DDA0DD", "#FFEAA7", "#96CEB4", "#45B7D1", "#4ECDC4",
    "#FF6B6B", "#FFA500", "#FF0000", "#800080", "#0000FF", "#000000",
    "#00FF00", "#FFFF00", "#FF00FF", "#00FFFF", "#A52A2A", "#808080",
  ];

  const [isSharing, setIsSharing] = useState(false);
  const sharingRef = useRef(false);
  const hasColouring = Object.keys(pathColors).length > 0;

  // Switching template, clearing or closing throws the colouring
  // away, so confirm first whenever anything is coloured.
  const confirmDiscard = (action: () => void) => {
    if (!hasColouring) { action(); return; }
    Alert.alert('Discard colouring?', 'Your current colouring will be lost.', [
      { text: 'Keep colouring', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: action },
    ]);
  };

  // Stable tap handler (refs, not deps) so memoised paths do not
  // re-render when the selected colour/template changes either.
  const selectedColorRef = useRef(selectedColor);
  selectedColorRef.current = selectedColor;
  const selectedTemplateRef = useRef(selectedTemplate);
  selectedTemplateRef.current = selectedTemplate;
  const handlePress = useCallback((id: number) => {
    if (!selectedTemplateRef.current) return;
    setPathColors((prev) => (prev[id] === selectedColorRef.current
      ? prev
      : { ...prev, [id]: selectedColorRef.current }));
  }, []);

  // inside your component
  const svgRef = useRef<View | null>(null);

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
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Mandala top app bar (design): X close, pencil custom colour, check save */}
        <View style={styles.topBar}>
          <TouchableOpacity onPress={() => confirmDiscard(() => router.back())} style={styles.topCircle}
            accessibilityRole="button" accessibilityLabel="Close mandala colouring">
            <Ionicons name="close" size={20} color="#171233" />
          </TouchableOpacity>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <TouchableOpacity onPress={() => setShowColorPicker(true)} style={styles.topCircle}
              accessibilityRole="button" accessibilityLabel="Custom colour">
              <Ionicons name="pencil-outline" size={19} color="#171233" />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { if (selectedTemplate) void saveSvgToGallery(); }}
              disabled={!selectedTemplate || isSharing} style={[styles.topCircle, (!selectedTemplate || isSharing) && { opacity: 0.45 }]}
              accessibilityRole="button" accessibilityLabel="Share image"
              accessibilityState={{ disabled: !selectedTemplate || isSharing, busy: isSharing }}>
              <Ionicons name="share-outline" size={20} color="#171233" />
            </TouchableOpacity>
          </View>
        </View>
        <Text style={styles.subtitle}>Pick a design, choose a colour, tap a part to fill it.</Text>

        {/* Template selection */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Choose a template</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.templateRow}>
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
                    setSelectedTemplate(template);
                    setPathColors({});
                  });
                }}
                accessibilityRole="button"
                accessibilityLabel={`Template ${template.name}`}
                accessibilityState={{ selected: selectedTemplate?.id === template.id }}
              >
                <View style={styles.templatePreview}>
                  <Image
                    source={template.image_url}
                    style={styles.previewCanvas}
                    resizeMode="contain"
                  />
                </View>
                <Text style={styles.templateName} numberOfLines={2}>{template.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Colour tray */}
        <View style={styles.card}>
          <View style={styles.trayHeader}>
            <Text style={styles.sectionTitle}>Colours</Text>
            <View style={styles.selectedColourWrap}>
              <View style={[styles.selectedColourDot, { backgroundColor: selectedColor }]} />
              <Text style={styles.selectedColourText}>{selectedColor}</Text>
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.colourRow}>
            {predefinedColors.map((color) => (
              <TouchableOpacity
                key={color}
                onPress={() => setSelectedColor(color)}
                style={[
                  styles.colorCircle,
                  { backgroundColor: color },
                  selectedColor === color && styles.selectedColorCircle,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Colour ${color}`}
                accessibilityState={{ selected: selectedColor === color }}
              />
            ))}
            <TouchableOpacity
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
        <View style={styles.canvasCard}>
          {selectedTemplate ? (
            <>
              <View
                style={[
                  styles.canvasBox,
                  { width: canvasSize, height: canvasSize },
                ]}
              >
                <ReactNativeZoomableView
                  maxZoom={5}
                  minZoom={1}
                  zoomStep={0.5}
                  initialZoom={1}
                  bindToBorders={true}
                  style={styles.zoomable}
                  onZoomAfter={(event, gestureState, zoomableViewEventObject) => {
                    setZoomLevel(zoomableViewEventObject.zoomLevel);
                  }}
                >
                  <View
                    ref={svgRef}
                    collapsable={false} // <-- very important for captureRef to work
                    style={{
                      width: canvasSize,
                      height: canvasSize,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Svg
                      width="100%"
                      height="100%"
                      viewBox="5 5 500 500"
                      preserveAspectRatio="xMidYMid meet"
                    >
                      {selectedTemplate.path.map((p) => (
                        <MandalaPath
                          key={p.id}
                          id={p.id}
                          d={p.d}
                          onPress={handlePress}
                          fill={pathColors[p.id] || p.defaultFill}
                          strokeWidth={selectedTemplate.strokeWidth}
                        />
                      ))}
                    </Svg>
                  </View>
                </ReactNativeZoomableView>
              </View>
              <Text style={styles.canvasHint}>
                Tap a part to colour it · Pinch to zoom{zoomLevel > 1 ? ` · ${zoomLevel.toFixed(1)}x` : ''}
              </Text>
            </>
          ) : (
            <View style={[styles.emptyCanvas, { width: canvasSize, minHeight: Math.min(canvasSize, 280) }]}>
              <Ionicons name="flower-outline" size={44} color={'#B3A6E6'} />
              <Text style={styles.emptyTitle}>Your mandala will appear here</Text>
              <Text style={styles.emptyText}>Select a template above to start colouring.</Text>
            </View>
          )}
        </View>

        {/* Actions */}
        <View style={styles.actions}>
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
            <Text style={styles.saveButtonText} numberOfLines={1}>Share image</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.clearButton, !selectedTemplate && styles.buttonDisabled]}
            onPress={() => confirmDiscard(() => {
              setSelectedTemplate(null);
              setPathColors({});
            })}
            disabled={!selectedTemplate}
            accessibilityRole="button"
            accessibilityLabel="Clear template"
            accessibilityState={{ disabled: !selectedTemplate }}
          >
            <Ionicons name="refresh-outline" size={18} color={'#5B4BC4'} />
            <Text style={styles.clearButtonText} numberOfLines={1}>Clear</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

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
    backgroundColor: '#FDF7FF',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: Math.max(40, (StatusBar.currentHeight ?? 0) + 16),
    paddingHorizontal: 16,
    paddingBottom: 28,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "rgba(255,255,255,0.94)",
    borderRadius: 26,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#EFE9FB',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 20,
    fontWeight: "800",
    color: '#171233',
  },
  subtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: '#4B4560',
    marginTop: 2,
  },
  sunDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#F2B25C',
    flexShrink: 0,
  },
  card: {
    backgroundColor: "#F0E4FA",
    borderRadius: 24,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#EFE9FB',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 3,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: '#171233',
    marginBottom: 10,
  },
  templateRow: {
    gap: 10,
    paddingRight: 4,
  },
  templateItem: {
    alignItems: "center",
    padding: 10,
    borderRadius: 24,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#EFE9FB',
    width: 92,
    minHeight: 112,
  },
  selectedTemplate: {
    borderColor: '#5B4BC4',
    backgroundColor: Colors.sunGlowSoft,
  },
  templatePreview: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    marginBottom: 8,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: '#EFE9FB',
  },
  previewCanvas: {
    width: "100%",
    height: "100%",
  },
  templateName: {
    fontSize: 11,
    lineHeight: 14,
    color: '#4B4560',
    textAlign: "center",
    fontWeight: "600",
    maxWidth: 76,
  },
  trayHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  selectedColourWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: '#FDF7FF',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#EFE9FB',
    paddingVertical: 4,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  selectedColourDot: {
    width: 16,
    height: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EFE9FB',
  },
  selectedColourText: {
    fontSize: 12,
    fontWeight: "700",
    color: '#4B4560',
  },
  colourRow: {
    alignItems: "center",
    gap: 10,
    paddingVertical: 4,
    paddingRight: 4,
  },
  colorCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: '#EFE9FB',
    alignItems: "center",
    justifyContent: "center",
  },
  selectedColorCircle: {
    borderWidth: 3,
    borderColor: '#5B4BC4',
  },
  addColorCircle: {
    backgroundColor: Colors.sunGlowSoft,
    borderWidth: 1.5,
    borderColor: '#5B4BC4',
    borderStyle: "dashed",
  },
  canvasCard: {
    backgroundColor: "#111111",
    borderRadius: 24,
    padding: 16,
    alignItems: "center",
    borderWidth: 1,
    borderColor: '#EFE9FB',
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
    backgroundColor: "#111111",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#EFE9FB',
  },
  zoomable: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  canvasHint: {
    marginTop: 10,
    fontSize: 12,
    color: "#EFE9FB",
    textAlign: "center",
  },
  emptyCanvas: {
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 24,
    borderRadius: 24,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: '#D9CFF5',
    backgroundColor: '#FFFFFF',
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
    gap: 12,
  },
  saveButton: {
    flex: 1.4,
    minWidth: 0,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.buttonPrimary,
    borderRadius: 24,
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
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#EFE9FB',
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

  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingVertical: 6 },
  topCircle: { width: 46, height: 46, borderRadius: 23, backgroundColor: "#EFE9FB", alignItems: "center", justifyContent: "center" },
});
