import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Text, View, KeyboardAvoidingView, Platform, Pressable, StyleSheet, ScrollView } from 'react-native';
import { MoodGrid } from '@/components/student/MoodGrid';

import { Alert } from '@/lib/appAlert';

interface MoodCheckInModalProps {
  visible: boolean;
  onClose: () => void;
  // Sirf "Skip for now" button hi slot ko skipped mark karta
  // hai. Backdrop/back se band karna sirf band karna hai —
  // slot handled nahi hota, isliye wohi slot dobara poochha
  // jayega (Varun, Batch 4, 26 Dec 2026).
  onSkip?: () => void;
  onSelectMood: (mood: string, note?: string) => void | Promise<string | boolean | void>;
  // Kept in the props contract for existing callers; the one-tap flow
  // below no longer needs a note-update / undo / support second step.
  onUpdateMoodNote?: (id: string, mood: string, note: string) => Promise<boolean>;
  onUndoMood?: (id: string) => Promise<boolean>;
  onOpenSupport?: () => void;
  onOpenToolkit?: () => void;
  studentName: string;
  currentPromptInfo: { timeLabel: string, scheduleKey: string } | null;
  todayMoodProgress: { completed: number, total: number };
  missedPromptsQueue: any[];
}

export const MoodCheckInModal = ({
  visible,
  onClose,
  onSkip,
  onSelectMood,
  studentName,
  currentPromptInfo,
  todayMoodProgress,
  missedPromptsQueue,
}: MoodCheckInModalProps) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selected, setSelected] = useState<{ emoji: string; label: string } | null>(null);
    const submissionInFlight = useRef(false);

  const resetAndClose = () => {
    setSelected(null);
    onClose();
  };

  const skipAndClose = () => {
    onSkip?.();
    resetAndClose();
  };

  // One tap is the whole flow: tapping a mood saves it and the popup
  // closes by itself — no Done button, no second step. A note typed
  // before tapping goes with the entry. Only a failed save keeps the
  // popup open so the user can tap again.
  const submitMood = async (mood: { emoji: string; label: string }) => {
    if (submissionInFlight.current) return;
    setSelected(mood);
    submissionInFlight.current = true;
    setIsSubmitting(true);
    try {
      const result = await onSelectMood(mood.emoji, '');
      if (result === false) { setSelected(null); return; }
      resetAndClose();
    } catch {
      setSelected(null);
      Alert.alert('Save failed', 'Unable to save your mood. Please try again.');
    } finally {
      submissionInFlight.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={visible} animationType="none" transparent onRequestClose={resetAndClose}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(23, 18, 51, 0.45)', }}>
        {/* Backdrop / back only close the popup, even while saving:
            they never mark the slot skipped. Skipping is the explicit
            "Skip for now" button below. */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={resetAndClose}
          accessibilityRole="button"
          accessibilityLabel="Close mood check-in"
        />
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={{
              backgroundColor: '#F7F0FE',
              borderRadius: 28,
              padding: 14,
              alignItems: 'center',
              width: '90%',
              maxWidth: 360,
              maxHeight: '85%',
              shadowColor: '#8B7AC8',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.12,
              shadowRadius: 8,
              elevation: 4,
              borderWidth: 1,
              borderColor: '#E7E4FB'
            }}
          >
            <ScrollView
              style={{ width: '100%', flexShrink: 1 }}
              contentContainerStyle={{ alignItems: 'center', paddingBottom: 8 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
            <Text style={{ fontSize: 22, lineHeight: 27, marginBottom: 2, color: '#171233', fontWeight: 'bold', textAlign: 'center', maxWidth: '100%', flexShrink: 1 }} numberOfLines={2}>
              Mood Check-In
            </Text>

            {currentPromptInfo && (
              <View style={{ width: '100%', marginBottom: 4 }}>
                <Text style={{ fontSize: 16, lineHeight: 21, color: '#5B4BC4', textAlign: 'center', fontWeight: 'bold', marginBottom: 4, flexShrink: 1 }} numberOfLines={2}>
                  {currentPromptInfo.timeLabel}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', marginBottom: 2 }}>
                  {[1, 2, 3, 4, 5, 6].map((num) => (
                    <View
                      key={num}
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 20,
                        backgroundColor: todayMoodProgress.completed >= num ? '#5B4BC4' : '#FFFFFF',
                        marginHorizontal: 3,
                        justifyContent: 'center',
                        alignItems: 'center',
                        borderWidth: 2,
                        borderColor: currentPromptInfo.scheduleKey === `slot_${num}` ? '#B3A6E6' : 'transparent'
                      }}
                    >
                      <Text style={{ color: todayMoodProgress.completed >= num ? '#FFFFFF' : '#4B4560', fontSize: 13, fontWeight: 'bold' }}>
                        {num}
                      </Text>
                    </View>
                  ))}
                </View>
                <Text style={{ fontSize: 14, lineHeight: 19, color: '#4B4560', textAlign: 'center' }} numberOfLines={2}>
                  Check-in {todayMoodProgress.completed + 1} of 6 today
                </Text>
                {missedPromptsQueue.length > 1 && (
                  <Text style={{ fontSize: 14, lineHeight: 19, color: '#9A6A1F', fontWeight: '600', textAlign: 'center', marginTop: 2 }} numberOfLines={2}>
                    {missedPromptsQueue.length} pending check-ins
                  </Text>
                )}
              </View>
            )}

            <Text style={{ fontSize: 17, lineHeight: 24, color: '#4B4560', textAlign: 'center', marginBottom: 6 }} numberOfLines={2}>
              Hi {studentName}! How are you feeling right now?
            </Text>

            <View style={{ width: '100%', marginBottom: 8 }}>
              <MoodGrid
                selectedEmoji={selected?.emoji}
                disabled={isSubmitting}
                onSelect={(mood) => { void submitMood(mood); }}
              />
            </View>
            <Text style={{ fontSize: 15, lineHeight: 21, color: '#4B4560', textAlign: 'center', marginBottom: 4 }} numberOfLines={2}>
              Tap a mood — it saves and closes by itself.
            </Text>
            {isSubmitting && <ActivityIndicator size="small" color={'#5B4BC4'} accessibilityLabel="Saving mood" />}
            <Pressable
              onPress={skipAndClose}
              accessibilityRole="button"
              accessibilityLabel="Skip for now"
              style={{ minHeight: 48, minWidth: 160, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, borderRadius: 999, borderWidth: 1, borderColor: '#D9CFF5', backgroundColor: '#EFE9FB', marginTop: 6 }}
            >
              <Text style={{ color: '#5B4BC4', fontSize: 16, lineHeight: 21, fontWeight: '700' }} numberOfLines={2}>Skip for now</Text>
            </Pressable>
            </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};
