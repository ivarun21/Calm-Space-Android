import { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { profilePics } from '@/constants/ProfilePhotos';
import {
  genderForProfilePictureIndex,
  profilePictureIndicesForGender,
  type ProfilePhotoGender,
} from '@/lib/profilePhotoStorage';

type Props = {
  visible: boolean;
  selectedIndex: number;
  onSelect: (index: number) => void;
  onClose: () => void;
};

// Shared by student/peer and expert settings so every panel picks the same way.
export function ProfilePhotoChooser({ visible, selectedIndex, onSelect, onClose }: Props) {
  const [gender, setGender] = useState<ProfilePhotoGender>(() =>
    genderForProfilePictureIndex(selectedIndex));

  // Open on the side the current photo belongs to.
  const [prevOpen, setPrevOpen] = useState({ visible, selectedIndex });
  if (prevOpen.visible !== visible || prevOpen.selectedIndex !== selectedIndex) {
    setPrevOpen({ visible, selectedIndex });
    if (visible) setGender(genderForProfilePictureIndex(selectedIndex));
  }

  const indices = profilePictureIndicesForGender(gender);

  // Fixed square size for every photo: 3 small circles per row on any
  // phone. Percentage width + aspectRatio stretched photos into tall
  // pills on device, so width and height are set explicitly here.
  const { width: windowWidth } = useWindowDimensions();
  const contentWidth = Math.min(windowWidth * 0.92, 340) - 48;
  const circleSize = Math.max(64, Math.min(84, Math.floor((contentWidth - 32) / 3)));

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.content}>
          <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Choose Profile Photo</Text>
          <View style={styles.toggle} accessibilityRole="tablist">
            {(['male', 'female'] as const).map((side) => (
              <Pressable
                key={side}
                style={[styles.toggleBtn, gender === side && styles.toggleBtnActive]}
                onPress={() => setGender(side)}
                accessibilityRole="tab"
                accessibilityLabel={side === 'male' ? 'Male photos' : 'Female photos'}
                accessibilityState={{ selected: gender === side }}
              >
                <Text style={[styles.toggleText, gender === side && styles.toggleTextActive]}>
                  {side === 'male' ? 'Male' : 'Female'}
                </Text>
              </Pressable>
            ))}
          </View>
          <ScrollView style={styles.gridScroll} contentContainerStyle={styles.gridContainer} showsVerticalScrollIndicator={false}>
            {Array.from({ length: Math.ceil(indices.length / 3) }).map((_, rowIdx) => (
              <View key={rowIdx} style={styles.gridRow}>
                {indices.slice(rowIdx * 3, rowIdx * 3 + 3).map((index) => (
                  <Pressable
                    key={index}
                    style={styles.picPressable}
                    onPress={() => onSelect(index)}
                    accessibilityRole="button"
                    accessibilityLabel={`Profile photo ${index + 1}`}
                    accessibilityState={{ selected: selectedIndex === index }}
                  >
                    <View
                      style={[
                        styles.picCircle,
                        { width: circleSize, height: circleSize, borderRadius: circleSize / 2 },
                        selectedIndex === index && styles.selectedPicCircle,
                      ]}
                    >
                      <Image fadeDuration={0}
                        source={profilePics[index]}
                        style={styles.picImage}
                        resizeMode="cover"
                      />
                    </View>
                  </Pressable>
                ))}
              </View>
            ))}
          </ScrollView>
          <TouchableOpacity activeOpacity={0.85} onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Cancel">
            <Text style={[styles.closeText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(23,18,51,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  content: {
    backgroundColor: '#F7F0FE',
    borderRadius: 28,
    padding: 24,
    alignItems: 'center',
    width: '92%',
    maxWidth: 340,
    maxHeight: '85%',
    borderWidth: 1,
    borderColor: '#D9CFF5',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 10,
  },
  title: {
    color: '#171233',
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 16,
    textAlign: 'center',
  },
  toggle: {
    flexDirection: 'row',
    width: '100%',
    backgroundColor: '#E7E4FB',
    borderRadius: 999,
    padding: 4,
    marginBottom: 8,
  },
  toggleBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
  },
  toggleBtnActive: {
    backgroundColor: '#2E6BD8',
  },
  toggleText: {
    color: '#5B4BC4',
    fontSize: 16,
    fontWeight: '600',
  },
  toggleTextActive: {
    color: '#FFFFFF',
  },
  gridScroll: {
    width: '100%',
    flexShrink: 1,
  },
  gridContainer: {
    width: '100%',
    alignItems: 'center',
    marginVertical: 16,
  },
  gridRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    width: '100%',
    marginBottom: 16,
  },
  picPressable: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Proper circle: explicit equal width/height (set inline from the
  // screen width), clipped so the square photo fills the circle and
  // face plus clothes/profession stay clearly visible.
  picCircle: {
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#D9CFF5',
    backgroundColor: '#E7E4FB',
  },
  picImage: {
    width: '100%',
    height: '100%',
  },
  selectedPicCircle: {
    borderColor: '#2E6BD8',
    borderWidth: 3,
  },
  closeBtn: {
    minHeight: 44,
    justifyContent: 'center',
    marginTop: 8,
    backgroundColor: '#EFE9FB',
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 26,
  },
  closeText: {
    color: '#5B4BC4',
    fontSize: 16,
    fontWeight: '600',
  },
});
