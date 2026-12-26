// Chat ka nickname badalne wala chhota modal, Messages list ke
// three-dots menu se khulta hai. Khali chhodo to nickname hat jata
// hai aur asal naam wapas dikhta hai.
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { validateText } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';

export function ChatNicknameModal({ visible, initialNickname, onClose, onSave }: {
  visible: boolean;
  initialNickname: string;
  onClose: () => void;
  onSave: (nickname: string) => void;
}) {
  const keyboardInset = useKeyboardComposerInset();
  const [value, setValue] = useState(initialNickname);

  const [prevOpen, setPrevOpen] = useState({ visible, initialNickname });
  if (prevOpen.visible !== visible || prevOpen.initialNickname !== initialNickname) {
    setPrevOpen({ visible, initialNickname });
    if (visible) setValue(initialNickname);
  }

  const save = () => {
    const checked = validateText(value, {
      label: 'Display name', maxLength: INPUT_LIMITS.chatAlias, required: false,
    });
    if (!checked.ok) {
      Alert.alert('Invalid name', checked.error);
      return;
    }
    onSave(checked.value);
    onClose();
  };

  return (
    <Modal statusBarTranslucent navigationBarTranslucent
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={onClose}
      hardwareAccelerated
    >
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: 'rgba(46,27,61,0.45)', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: keyboardInset }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={{ backgroundColor: '#F7F0FE', borderRadius: 24, padding: 16, width: '100%', maxWidth: 400, alignSelf: 'center', maxHeight: '88%' }}>
          <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: '#171233', marginBottom: 8 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Change nickname</Text>
            <TextInput
              value={value}
              onChangeText={setValue}
              placeholder="Enter name"
              placeholderTextColor="#6E6A85"
              accessibilityLabel="Nickname"
              style={{
                backgroundColor: '#EFE9FB',
                borderWidth: 1,
                borderColor: '#E7E0F5',
                color: '#171233',
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 12,
                marginBottom: 12,
              }}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={save}
              maxLength={INPUT_LIMITS.chatAlias}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
              <TouchableOpacity
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                style={{ marginRight: 12, minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}
                activeOpacity={0.7}
              >
                <Text style={{ fontSize: 16, color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={save}
                accessibilityRole="button"
                accessibilityLabel="Save nickname"
                style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}
                activeOpacity={0.7}
              >
                <Text style={{ fontSize: 16, fontWeight: '700', color: '#5B4BC4' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Save</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
