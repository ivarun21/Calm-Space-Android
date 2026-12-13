import React, { useEffect, useRef } from 'react';
import { Modal, View, Text, TouchableOpacity, Image, StyleSheet, Pressable } from 'react-native';
import { Colors } from '@/constants/Colors';
import { useRouter, type Href } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';

interface ToolkitModalProps {
  visible: boolean;
  onClose: () => void;
  registration: string | undefined;
}

export const ToolkitModal = ({ visible, onClose, registration }: ToolkitModalProps) => {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const navigationInProgress = useRef(false);

  useEffect(() => {
    if (visible) navigationInProgress.current = false;
  }, [visible]);

  // Absolute URLs remain valid after reorganizing Expo Router route groups.
  const toolkitItems = [
    { name: 'Grounding', icon: require('@/assets/images/grounding.png'), route: '/student/toolkit-grounding' },
    { name: 'Breathing', icon: require('@/assets/images/breathing.png'), route: '/student/toolkit-breathing' },
    { name: 'Mandala', icon: require('@/assets/images/mandala.png'), route: '/student/mandala-editor' },
    { name: 'Movement', icon: require('@/assets/images/movement.png'), route: '/student/toolkit-movement' },
    { name: 'Focus', icon: require('@/assets/images/focus.png'), route: '/student/toolkit-focus' },
  ];

  const openToolkit = (route: string) => {
    if (navigationInProgress.current) return;
    navigationInProgress.current = true;
    onClose();
    const href = registration ? `${route}?registration=${encodeURIComponent(registration)}` : route;
    router.push(href as Href);
  };

  return (
    <Modal visible={visible} animationType={reducedMotion ? 'none' : 'fade'} transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFillObject}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close self-help toolkit"
        />
        <View style={styles.container}>
          <View style={styles.header}>
            <Text style={styles.title}>Self-help Toolkit</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Text style={{ fontWeight: 'bold' }}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.grid}>
            {toolkitItems.map((item) => (
              <TouchableOpacity
                key={item.route}
                style={styles.item}
                onPress={() => openToolkit(item.route)}
                accessibilityRole="button"
                accessibilityLabel={item.name}
              >
                <Image source={item.icon} style={styles.icon} />
                <Text style={styles.itemText}>{item.name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.7)' },
  container: { backgroundColor: Colors.background, borderRadius: 25, padding: 20, width: '90%', maxWidth: 400 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  title: { fontSize: 20, fontWeight: 'bold', color: Colors.text },
  closeButton: { padding: 10, backgroundColor: Colors.white, borderRadius: 15, borderWidth: 1, borderColor: Colors.border },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  item: { width: '45%', height: 100, borderRadius: 20, justifyContent: 'center', alignItems: 'center', margin: 5, backgroundColor: Colors.white, borderWidth: 2, borderColor: Colors.primary },
  icon: { width: 50, height: 50, marginBottom: 5, resizeMode: 'contain' },
  itemText: { fontSize: 12, fontWeight: 'bold', color: Colors.primary }
});
