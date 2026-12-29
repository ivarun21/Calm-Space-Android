import { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { profilePics } from '@/constants/ProfilePhotos';
import {
  genderForProfilePictureIndex,
  profilePictureIndicesForGender,
  type ProfilePhotoGender,
} from '@/lib/profilePhotoStorage';
import {
  AVATAR_COLORS, AVATAR_EMOJIS, AVATAR_FONTS, AVATAR_SUGGESTIONS,
  decodeCustomAvatar, emojiBackgroundIndex, encodeEmojiAvatar,
  encodeMonogramAvatar, suggestionBackgroundIndex, type CustomAvatar,
} from '@/lib/avatarCustom';
import { initialsForName } from '@/lib/chatAvatar';

type Props = {
  visible: boolean;
  selectedIndex: number;
  name?: string | null;
  onSelect: (index: number) => void;
  onClose: () => void;
};

// Shared by student/peer and expert settings. Photo tab = preset DPs,
// Avatar tab = Apple-style emoji/monogram with colour (reference HTML).
export function ProfilePhotoChooser({ visible, selectedIndex, name, onSelect, onClose }: Props) {
  const [tab, setTab] = useState<'photo' | 'avatar'>('photo');
  const [gender, setGender] = useState<ProfilePhotoGender>(() =>
    genderForProfilePictureIndex(selectedIndex));
  const [draft, setDraft] = useState<CustomAvatar>(() =>
    decodeCustomAvatar(selectedIndex) ?? {
      kind: 'emoji', emoji: AVATAR_EMOJIS[0].emoji, emojiIndex: 0,
      backgroundIndex: emojiBackgroundIndex(0), colors: AVATAR_EMOJIS[0].colors,
    });

  const [prevOpen, setPrevOpen] = useState({ visible, selectedIndex });
  if (prevOpen.visible !== visible || prevOpen.selectedIndex !== selectedIndex) {
    setPrevOpen({ visible, selectedIndex });
    if (visible) {
      const custom = decodeCustomAvatar(selectedIndex);
      setTab(custom ? 'avatar' : 'photo');
      setGender(genderForProfilePictureIndex(selectedIndex));
      if (custom) setDraft(custom);
    }
  }

  const indices = profilePictureIndicesForGender(gender);
  const { width: windowWidth } = useWindowDimensions();
  const contentWidth = Math.min(windowWidth * 0.92, 340) - 48;
  const circleSize = Math.max(64, Math.min(84, Math.floor((contentWidth - 32) / 3)));
  const smallCircle = Math.floor((contentWidth - 36) / 4);
  const draftCode = draft.kind === 'emoji'
    ? encodeEmojiAvatar(draft.emojiIndex, draft.backgroundIndex)
    : encodeMonogramAvatar(draft.font, draft.weight, draft.backgroundIndex);

  const pickColor = (backgroundIndex: number, colors: readonly [string, string]) =>
    setDraft({ ...draft, backgroundIndex, colors });

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.content}>
          <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Choose Profile Photo</Text>
          <View style={styles.toggle} accessibilityRole="tablist">
            {(['photo', 'avatar'] as const).map((side) => (
              <Pressable
                key={side}
                style={[styles.toggleBtn, tab === side && styles.toggleBtnActive]}
                onPress={() => setTab(side)}
                accessibilityRole="tab"
                accessibilityLabel={side === 'photo' ? 'Photo' : 'Avatar'}
                accessibilityState={{ selected: tab === side }}
              >
                <Text style={[styles.toggleText, tab === side && styles.toggleTextActive]}>
                  {side === 'photo' ? 'Photo' : 'Avatar'}
                </Text>
              </Pressable>
            ))}
          </View>

          {tab === 'photo' ? (
            <>
              <View style={[styles.toggle, { marginTop: 8 }]} accessibilityRole="tablist">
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
                        <View style={[styles.picCircle, { width: circleSize, height: circleSize, borderRadius: circleSize / 2 }, selectedIndex === index && styles.selectedPicCircle]}>
                          <Image source={profilePics[index]} style={styles.picImage} resizeMode="cover" fadeDuration={0} />
                        </View>
                      </Pressable>
                    ))}
                  </View>
                ))}
              </ScrollView>
            </>
          ) : (
            <ScrollView style={styles.gridScroll} contentContainerStyle={styles.avatarContainer} showsVerticalScrollIndicator={false}>
              <LinearGradient colors={['#0c5729', '#08401e']} style={styles.previewCard}>
                <LinearGradient colors={[...draft.colors]} style={styles.preview}>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.55}
                    style={{
                      color: '#FFFFFF', flexShrink: 1,
                      fontSize: draft.kind === 'emoji' ? 64 : 46,
                      fontFamily: draft.kind === 'monogram' ? AVATAR_FONTS[draft.font].fontFamily : undefined,
                      fontWeight: (draft.kind === 'monogram' ? draft.weight : '400') as never,
                    }}
                  >
                    {draft.kind === 'emoji' ? draft.emoji : initialsForName(name)}
                  </Text>
                </LinearGradient>
                <View style={styles.controls}>
                  <Pressable
                    style={styles.controlBtn}
                    accessibilityRole="button" accessibilityLabel="Monogram"
                    onPress={() => setDraft({ kind: 'monogram', font: 0, weight: '700', backgroundIndex: draft.backgroundIndex, colors: draft.colors })}
                  >
                    <Text style={styles.controlText}>Aa</Text>
                  </Pressable>
                  <Pressable
                    style={styles.controlBtn}
                    accessibilityRole="button" accessibilityLabel="Emoji"
                    onPress={() => setDraft({ kind: 'emoji', emoji: AVATAR_EMOJIS[0].emoji, emojiIndex: 0, backgroundIndex: draft.backgroundIndex, colors: draft.colors })}
                  >
                    <Text style={styles.controlText}>{AVATAR_EMOJIS[0].emoji}</Text>
                  </Pressable>
                  <View style={[styles.controlDot, { backgroundColor: draft.colors[1] }]} />
                </View>
              </LinearGradient>

              <Text style={styles.section}>Background Color</Text>
              <View style={styles.smallGrid}>
                {AVATAR_COLORS.map((color, i) => (
                  <Pressable
                    key={color.name}
                    onPress={() => pickColor(i, color.colors)}
                    accessibilityRole="button" accessibilityLabel={`${color.name} background`}
                    accessibilityState={{ selected: draft.backgroundIndex === i }}
                    style={styles.smallPressable}
                  >
                    <LinearGradient
                      colors={[...color.colors]}
                      style={[styles.smallCircle, { width: smallCircle, height: smallCircle, borderRadius: smallCircle / 2 }, draft.backgroundIndex === i && styles.selectedSmall]}
                    />
                  </Pressable>
                ))}
              </View>

              <Text style={styles.section}>Emoji</Text>
              <View style={styles.smallGrid}>
                {AVATAR_EMOJIS.map((item, i) => (
                  <Pressable
                    key={item.emoji}
                    onPress={() => setDraft({ kind: 'emoji', emoji: item.emoji, emojiIndex: i, backgroundIndex: emojiBackgroundIndex(i), colors: item.colors })}
                    accessibilityRole="button" accessibilityLabel={`Use emoji ${item.emoji}`}
                    accessibilityState={{ selected: draft.kind === 'emoji' && draft.emojiIndex === i }}
                    style={styles.smallPressable}
                  >
                    <LinearGradient
                      colors={[...item.colors]}
                      style={[styles.smallCircle, styles.center, { width: smallCircle, height: smallCircle, borderRadius: smallCircle / 2 }, draft.kind === 'emoji' && draft.emojiIndex === i && styles.selectedSmall]}
                    >
                      <Text style={{ fontSize: 30 }}>{item.emoji}</Text>
                    </LinearGradient>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.section}>Font</Text>
              <View style={styles.fontRow}>
                {AVATAR_FONTS.map((font, i) => (
                  <Pressable
                    key={font.name}
                    onPress={() => setDraft({ kind: 'monogram', font: i, weight: font.fontWeight, backgroundIndex: draft.backgroundIndex, colors: draft.colors })}
                    accessibilityRole="button" accessibilityLabel={`${font.name} font`}
                    accessibilityState={{ selected: draft.kind === 'monogram' && draft.font === i }}
                    style={[styles.fontBtn, draft.kind === 'monogram' && draft.font === i && styles.fontBtnActive]}
                  >
                    <Text style={{ fontFamily: font.fontFamily, fontWeight: font.fontWeight as never, fontSize: 22, color: '#171233' }}>Ab</Text>
                    <Text style={styles.fontName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>{font.name}</Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.section}>Suggestions</Text>
              <View style={styles.smallGrid}>
                {AVATAR_SUGGESTIONS.map((sug, i) => (
                  <Pressable
                    key={i}
                    onPress={() => setDraft({ kind: 'monogram', font: sug.font, weight: sug.weight, backgroundIndex: suggestionBackgroundIndex(i), colors: sug.colors })}
                    accessibilityRole="button" accessibilityLabel={`Suggestion ${i + 1}`}
                    style={styles.smallPressable}
                  >
                    <LinearGradient
                      colors={[...sug.colors]}
                      style={[styles.smallCircle, styles.center, { width: smallCircle, height: smallCircle, borderRadius: smallCircle / 2 }]}
                    >
                      <Text
                        numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}
                        style={{ color: '#FFFFFF', fontSize: 24, flexShrink: 1, fontFamily: AVATAR_FONTS[sug.font].fontFamily, fontWeight: sug.weight as never }}
                      >
                        {initialsForName(name)}
                      </Text>
                    </LinearGradient>
                  </Pressable>
                ))}
              </View>

              <TouchableOpacity activeOpacity={0.85} onPress={() => onSelect(draftCode)} style={styles.chooseBtn} accessibilityRole="button" accessibilityLabel="Choose avatar">
                <Text style={styles.chooseText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Choose</Text>
              </TouchableOpacity>
            </ScrollView>
          )}

          <TouchableOpacity activeOpacity={0.85} onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Cancel">
            <Text style={[styles.closeText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(23,18,51,0.55)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 24 },
  content: { backgroundColor: '#F7F0FE', borderRadius: 28, padding: 24, alignItems: 'center', width: '92%', maxWidth: 340, maxHeight: '88%', borderWidth: 1, borderColor: '#D9CFF5', shadowColor: '#8B7AC8', shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.12, shadowRadius: 10, elevation: 10 },
  title: { color: '#171233', fontSize: 22, fontWeight: 'bold', marginBottom: 16, textAlign: 'center' },
  toggle: { flexDirection: 'row', width: '100%', backgroundColor: '#E7E4FB', borderRadius: 999, padding: 4, marginBottom: 8 },
  toggleBtn: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  toggleBtnActive: { backgroundColor: '#2E6BD8' },
  toggleText: { color: '#5B4BC4', fontSize: 16, fontWeight: '600' },
  toggleTextActive: { color: '#FFFFFF' },
  gridScroll: { width: '100%', flexShrink: 1 },
  gridContainer: { width: '100%', alignItems: 'center', marginVertical: 16 },
  gridRow: { flexDirection: 'row', justifyContent: 'center', width: '100%', marginBottom: 16 },
  picPressable: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  picCircle: { overflow: 'hidden', borderWidth: 2, borderColor: '#D9CFF5', backgroundColor: '#E7E4FB' },
  picImage: { width: '100%', height: '100%' },
  selectedPicCircle: { borderColor: '#2E6BD8', borderWidth: 3 },
  avatarContainer: { width: '100%', alignItems: 'center', paddingVertical: 12 },
  previewCard: { width: '100%', borderRadius: 32, paddingVertical: 22, alignItems: 'center' },
  preview: { width: 132, height: 132, borderRadius: 66, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  controls: { flexDirection: 'row', gap: 8, marginTop: 18, alignItems: 'center' },
  controlBtn: { width: 72, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  controlText: { color: '#FFFFFF', fontSize: 19, fontWeight: '600' },
  controlDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: 'rgba(255,255,255,0.5)' },
  section: { alignSelf: 'flex-start', color: '#171233', fontSize: 17, fontWeight: '700', marginTop: 22, marginBottom: 10 },
  smallGrid: { flexDirection: 'row', flexWrap: 'wrap', width: '100%' },
  smallPressable: { width: '25%', minHeight: 44, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  smallCircle: { overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  selectedSmall: { borderWidth: 3, borderColor: '#2E6BD8' },
  fontRow: { flexDirection: 'row', width: '100%', gap: 8 },
  fontBtn: { flex: 1, minHeight: 64, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EFE9FB', borderWidth: 2, borderColor: 'transparent', paddingHorizontal: 2 },
  fontBtnActive: { borderColor: '#2E6BD8' },
  fontName: { color: '#4B4560', fontSize: 11, fontWeight: '600', marginTop: 2 },
  chooseBtn: { minHeight: 50, borderRadius: 25, paddingHorizontal: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2E6BD8', marginTop: 20 },
  chooseText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  closeBtn: { minHeight: 44, justifyContent: 'center', marginTop: 8, backgroundColor: '#EFE9FB', borderRadius: 999, paddingVertical: 10, paddingHorizontal: 26 },
  closeText: { color: '#5B4BC4', fontSize: 16, fontWeight: '600' },
});
