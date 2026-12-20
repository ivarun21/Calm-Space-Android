import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, Image, StyleSheet, Pressable, ScrollView } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon, type AppIconName } from '@/components/AppIcon';

interface ToolkitModalProps {
  visible: boolean;
  onClose: () => void;
  registration: string | undefined;
}

export const ToolkitModal = ({ visible, onClose, registration }: ToolkitModalProps) => {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const navigationInProgress = useRef(false);
  const [failedIcons, setFailedIcons] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (visible) navigationInProgress.current = false;
  }, [visible]);

  // Absolute URLs remain valid after reorganizing Expo Router route groups.
  const toolkitItems = [
    { name: 'Grounding', icon: 'grounding' as AppIconName, route: '/student/toolkit-grounding' },
    { name: 'Breathing', icon: 'breathing' as AppIconName, route: '/student/toolkit-breathing' },
    { name: 'Mandala', icon: 'mandala' as AppIconName, route: '/student/mandala-editor' },
    { name: 'Movement', icon: 'movement' as AppIconName, route: '/student/toolkit-movement' },
    { name: 'Focus', icon: 'focus' as AppIconName, route: '/student/toolkit-focus' },
    { name: '3-Minute Gratitude', icon: 'gratitude' as AppIconName, route: '/student/three-minute-gratitude' },
  ];

  const openToolkit = (route: string) => {
    if (navigationInProgress.current) return;
    navigationInProgress.current = true;
    onClose();
    const href = registration ? `${route}?registration=${encodeURIComponent(registration)}` : route;
    router.push(href as Href);
  };

  const mandala = toolkitItems.find((i) => i.name === 'Mandala')!;
  const others = toolkitItems.filter((i) => i.name !== 'Mandala');
  const renderIcon = (item: typeof toolkitItems[number], size: number) => <AppIcon name={item.icon} size={Math.min(size, 72)} />;

  return (
    <Modal visible={visible} animationType={reducedMotion ? 'none' : 'fade'} transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFillObject} onPress={onClose}
          accessibilityRole="button" accessibilityLabel="Close self-help toolkit" />
        <View style={styles.container}>
          <View style={styles.header}>
            <TouchableOpacity onPress={onClose} style={styles.backBtn}
              accessibilityRole="button" accessibilityLabel="Close self-help toolkit">
              <Ionicons name="arrow-back" size={20} color="#171233" />
            </TouchableOpacity>
            <Text style={styles.title} numberOfLines={1}>Self-help Toolkit</Text>
            <View style={{ width: 44 }} />
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.suggestion}>
              <Ionicons name="sparkles-outline" size={18} color="#5B4BC4" />
              <Text style={styles.suggestionText}>Suggestion: Try Mandala Coloring for deep focus.</Text>
            </View>

            <Text style={styles.sectionTitle}>Mindful Tools</Text>

            <View style={styles.mandalaCard}>
              <View style={styles.mandalaArt}>{renderIcon(mandala, 150)}</View>
              <View style={styles.mandalaRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.cardTitle}>Mandala Coloring</Text>
                  <Text style={styles.cardSub}>Intricate patterns for deep focus</Text>
                </View>
                <TouchableOpacity onPress={() => openToolkit(mandala.route)} style={styles.startBtn}
                  accessibilityRole="button" accessibilityLabel="Mandala">
                  <Text style={styles.startBtnText}>Start</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.doodleCard}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.cardTitle}>Free Doodling</Text>
                <Text style={styles.cardSub}>Express your emotions on a blank canvas</Text>
                <TouchableOpacity onPress={() => openToolkit('/student/doodle')} style={styles.openCanvasBtn}
                  accessibilityRole="button" accessibilityLabel="Open canvas">
                  <Ionicons name="brush-outline" size={16} color="#4B4560" />
                  <Text style={styles.openCanvasText}>Open Canvas</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.doodleArt}>
                <Ionicons name="color-palette-outline" size={44} color="#5B4BC4" />
              </View>
            </View>

            <Text style={styles.sectionTitle}>Self-help Toolkit</Text>
            <View style={styles.grid}>
              {others.map((item) => (
                <TouchableOpacity key={item.route} style={styles.item}
                  onPress={() => openToolkit(item.route)}
                  accessibilityRole="button" accessibilityLabel={item.name}>
                  {renderIcon(item, 50)}
                  <Text style={styles.itemText} numberOfLines={2}>{item.name}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(23, 18, 51, 0.45)' },
  container: { backgroundColor: '#F0E7FA', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 22, width: '100%', maxWidth: 560, height: '94%' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  title: { fontSize: 17, fontWeight: '800', color: '#171233', flex: 1, textAlign: 'center' },
  closeButton: { padding: 10, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0, backgroundColor: '#F7F0FE', borderRadius: 20, borderWidth: 1, borderColor: '#E7E4FB' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  item: { width: '45%', minHeight: 100, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 24, justifyContent: 'center', alignItems: 'center', margin: 5, backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#E7E4FB', shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  icon: { width: 50, height: 50, marginBottom: 5, resizeMode: 'contain' },
  itemText: { fontSize: 12, fontWeight: 'bold', color: '#171233', textAlign: 'center' },
  iconFallback: { borderRadius: 25, backgroundColor: '#F7F0FE', alignItems: 'center', justifyContent: 'center' },
  iconFallbackText: { fontSize: 22, fontWeight: 'bold', color: '#5B4BC4' },
  backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#EFE9FB', borderRadius: 24, paddingVertical: 14, paddingHorizontal: 18, marginBottom: 22 },
  suggestionText: { flex: 1, fontSize: 14, color: '#4B4560', lineHeight: 19 },
  sectionTitle: { fontSize: 20, fontWeight: '800', color: '#171233', marginBottom: 14 },
  mandalaCard: { backgroundColor: '#F7F0FE', borderRadius: 24, padding: 16, marginBottom: 16, shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  mandalaArt: { height: 170, borderRadius: 24, backgroundColor: '#F7F0FE', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  mandalaRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  cardTitle: { fontSize: 17, fontWeight: '800', color: '#171233' },
  cardSub: { fontSize: 13, color: '#4B4560', lineHeight: 18, marginTop: 3 },
  startBtn: { backgroundColor: '#2E6BD8', borderRadius: 26, paddingHorizontal: 26, minHeight: 46, justifyContent: 'center' },
  startBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  doodleCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#F7F0FE', borderRadius: 24, padding: 18, marginBottom: 24, shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  doodleArt: { width: 84, height: 84, borderRadius: 42, backgroundColor: '#FDEBD7', alignItems: 'center', justifyContent: 'center' },
  openCanvasBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', backgroundColor: '#EFE9FB', borderRadius: 24, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center', marginTop: 12 },
  openCanvasText: { fontSize: 14, fontWeight: '700', color: '#4B4560' },
});
