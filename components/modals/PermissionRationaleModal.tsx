import React, { useEffect, useRef } from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface PermissionRationaleModalProps {
  isVisible: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  title: string;
  description: string;
  iconName: keyof typeof Ionicons.glyphMap;
  buttonText?: string;
}

export const PermissionRationaleModal: React.FC<PermissionRationaleModalProps> = ({
  isVisible,
  onConfirm,
  onCancel,
  title,
  description,
  iconName,
  buttonText = "I Understand",
}) => {
  // A double-tap must not fire the permission request twice.
  const confirmingRef = useRef(false);
  useEffect(() => { if (isVisible) confirmingRef.current = false; }, [isVisible]);
  const handleConfirm = () => {
    if (confirmingRef.current) return;
    confirmingRef.current = true;
    onConfirm();
  };

  return (
    <Modal statusBarTranslucent navigationBarTranslucent
      visible={isVisible}
      transparent={true}
      animationType="none"
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <View style={styles.modalContainer}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.iconContainer} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Ionicons name={iconName} size={48} color={'#5B4BC4'} />
            </View>
            <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{title}</Text>
            <Text style={styles.description}>{description}</Text>
            
            <TouchableOpacity activeOpacity={0.85} style={styles.confirmButton} onPress={handleConfirm} accessibilityRole="button" accessibilityLabel={buttonText}>
              <Text style={[styles.confirmButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{buttonText}</Text>
            </TouchableOpacity>
            
            <TouchableOpacity activeOpacity={0.85} style={styles.cancelButton} onPress={onCancel} accessibilityRole="button" accessibilityLabel="Not now">
              <Text style={[styles.cancelButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Not Now</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(23,18,51,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContainer: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#F7F0FE',
    borderRadius: 28,
    maxHeight: '80%',
    overflow: 'hidden',
  },
  content: {
    padding: 24,
    alignItems: 'center',
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#E7E4FB',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#171233',
    textAlign: 'center',
    marginBottom: 12,
  },
  description: {
    fontSize: 16,
    color: '#4B4560',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  confirmButton: {
    width: '100%',
    minHeight: 50,
    justifyContent: 'center',
    backgroundColor: '#2E6BD8',
    paddingVertical: 14,
    borderRadius: 999,
    alignItems: 'center',
    marginBottom: 12,
  },
  confirmButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  cancelButton: {
    width: '100%',
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: 14,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: '#4B4560',
    fontSize: 16,
  },
});
