import React, { useRef, useState } from 'react';
import { Alert, ActivityIndicator, Modal, Text, TextInput, View, TouchableOpacity, KeyboardAvoidingView, Platform, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { Colors } from '@/constants/Colors';
import { MOOD_EMOJIS } from '@/hooks/useMoodTracking';
import { moodNeedsSupport } from '@/lib/moodSafety';

interface MoodCheckInModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectMood: (mood: string, note?: string) => void | Promise<string | boolean | void>;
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
  onSelectMood,
  studentName,
  currentPromptInfo,
  todayMoodProgress,
  missedPromptsQueue, onUndoMood, onOpenSupport, onOpenToolkit
}: MoodCheckInModalProps) => {
  const reducedMotion = useReducedMotion();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selected, setSelected] = useState<{ emoji: string; label: string } | null>(null);
  const [note, setNote] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);
  const submissionInFlight = useRef(false);

  const resetAndClose = () => { setSelected(null); setNote(''); setSavedId(null); onClose(); };
  const submitMood = async () => {
    if (!selected || submissionInFlight.current) return;
    submissionInFlight.current = true;
    setIsSubmitting(true);
    try {
      const result = await onSelectMood(selected.emoji, note);
      if (result === false) return;
      if (typeof result === 'string' && moodNeedsSupport(selected.label)) setSavedId(result);
      else if (!moodNeedsSupport(selected.label)) resetAndClose();
      else setSavedId('saved');
    } catch {
      Alert.alert('Save failed', 'Unable to save your mood. Please try again.');
    } finally {
      submissionInFlight.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType={reducedMotion ? 'none' : 'fade'} transparent onRequestClose={() => { if (!isSubmitting) resetAndClose(); }}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.primaryOverlay }}>
        <Pressable
          style={StyleSheet.absoluteFillObject}
          onPress={() => { if (!isSubmitting) resetAndClose(); }}
          accessibilityRole="button"
          accessibilityLabel="Close mood check-in"
        />
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{
              backgroundColor: Colors.white,
              borderRadius: 25,
              padding: 16,
              alignItems: 'center',
              width: '90%',
              maxWidth: 360,
              maxHeight: '85%',
              shadowColor: Colors.shadow,
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.3,
              shadowRadius: 8,
              elevation: 10,
              borderWidth: 2,
              borderColor: Colors.accent
            }}
          >
            <ScrollView
              style={{ width: '100%' }}
              contentContainerStyle={{ alignItems: 'center', paddingBottom: 8 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
            <Text style={{ fontSize: 28, marginBottom: 10, color: Colors.text, fontWeight: 'bold', textAlign: 'center', maxWidth: '100%' }} numberOfLines={2}>
              🌟 Mood Check-In
            </Text>

            {currentPromptInfo && (
              <View style={{ width: '100%', marginBottom: 15 }}>
                <Text style={{ fontSize: 14, color: Colors.primary, textAlign: 'center', fontWeight: 'bold', marginBottom: 8 }}>
                  {currentPromptInfo.timeLabel}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', marginBottom: 5 }}>
                  {[1, 2, 3, 4, 5, 6].map((num) => (
                    <View
                      key={num}
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 15,
                        backgroundColor: todayMoodProgress.completed >= num ? Colors.primary : Colors.backgroundLight,
                        marginHorizontal: 3,
                        justifyContent: 'center',
                        alignItems: 'center',
                        borderWidth: 2,
                        borderColor: currentPromptInfo.scheduleKey === `slot_${num}` ? Colors.accent : 'transparent'
                      }}
                    >
                      <Text style={{ color: todayMoodProgress.completed >= num ? Colors.white : Colors.textSecondary, fontSize: 12, fontWeight: 'bold' }}>
                        {num}
                      </Text>
                    </View>
                  ))}
                </View>
                <Text style={{ fontSize: 12, color: Colors.textSecondary, textAlign: 'center' }}>
                  Check-in {todayMoodProgress.completed + 1} of 6 today
                </Text>
                {missedPromptsQueue.length > 1 && (
                  <Text style={{ fontSize: 11, color: '#ff9800', textAlign: 'center', marginTop: 5 }}>
                    ⏰ {missedPromptsQueue.length} pending check-ins
                  </Text>
                )}
              </View>
            )}

            <Text style={{ fontSize: 16, color: Colors.textSecondary, textAlign: 'center', marginBottom: 15 }} numberOfLines={3}>
              Hi {studentName}! How are you feeling right now?
            </Text>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginBottom: 20 }}>
              {MOOD_EMOJIS.map((mood) => (
                <TouchableOpacity
                  key={mood.emoji}
                  style={{
                    padding: 15,
                    margin: 8,
                    minWidth: 84,
                    minHeight: 84,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 15,
                    borderWidth: 2,
                    borderColor: selected?.emoji === mood.emoji ? Colors.secondary : Colors.primary,
                    backgroundColor: selected?.emoji === mood.emoji ? Colors.accentLight : Colors.white,
                    shadowColor: Colors.shadow,
                    shadowOffset: { width: 0, height: 2 },
                    shadowOpacity: 0.15,
                    shadowRadius: 3,
                    elevation: 2
                  }}
                  onPress={() => setSelected(mood)}
                  disabled={isSubmitting}
                  accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${mood.label} mood`}
                >
                  <Text style={{ fontSize: 40 }}>{mood.emoji}</Text>
                  <Text style={{ fontSize: 12, textAlign: 'center', marginTop: 5, color: Colors.primary }} numberOfLines={2}>
                    {mood.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            {!savedId && (
              <View style={{ width: '100%' }}>
                <TextInput
                  value={note}
                  onChangeText={setNote}
                  placeholder="Add a note (optional)"
                  placeholderTextColor={Colors.textLight}
                  maxLength={280}
                  multiline
                  accessibilityLabel="Mood note"
                  style={{ borderWidth: 1, borderColor: Colors.border, borderRadius: 12, padding: 12, minHeight: 48, color: Colors.text, marginBottom: 12 }}
                />
                <TouchableOpacity
                  onPress={() => { void submitMood(); }}
                  disabled={!selected || isSubmitting}
                  accessibilityRole="button"
                  accessibilityLabel="Save mood"
                  accessibilityState={{ disabled: !selected || isSubmitting, busy: isSubmitting }}
                  style={{ backgroundColor: !selected ? Colors.buttonDisabled : Colors.buttonPrimary, borderRadius: 14, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}
                >
                  <Text style={{ color: Colors.white, fontWeight: 'bold' }}>Save mood</Text>
                </TouchableOpacity>
              </View>
            )}
            {savedId && selected && moodNeedsSupport(selected.label) && (
              <View style={{ width: '100%', alignItems: 'center' }}>
                <Text style={{ color: Colors.text, textAlign: 'center', marginBottom: 12 }}>
                  Sorry you are feeling {selected.label.toLowerCase()}. A small step can help — try a calming activity, or talk to someone you trust.
                </Text>
                {onOpenToolkit && (
                  <TouchableOpacity onPress={() => { resetAndClose(); onOpenToolkit(); }} accessibilityRole="button" accessibilityLabel="Open calming toolkit" style={{ backgroundColor: Colors.buttonPrimary, borderRadius: 14, minHeight: 48, width: '100%', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                    <Text style={{ color: Colors.white, fontWeight: 'bold' }}>Try the toolkit</Text>
                  </TouchableOpacity>
                )}
                {onOpenSupport && (
                  <TouchableOpacity onPress={() => { resetAndClose(); onOpenSupport(); }} accessibilityRole="button" accessibilityLabel="Talk to support" style={{ borderWidth: 2, borderColor: Colors.primary, borderRadius: 14, minHeight: 48, width: '100%', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                    <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>Talk to support</Text>
                  </TouchableOpacity>
                )}
                {onUndoMood && savedId !== 'saved' && (
                  <TouchableOpacity onPress={() => { void (async () => { if (await onUndoMood(savedId)) { setSavedId(null); setSelected(null); setNote(''); } })(); }} accessibilityRole="button" accessibilityLabel="Undo mood entry" style={{ minHeight: 44, justifyContent: 'center' }}>
                    <Text style={{ color: Colors.textSecondary, fontWeight: 'bold' }}>Undo this entry</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={resetAndClose} accessibilityRole="button" accessibilityLabel="Close" style={{ minHeight: 44, justifyContent: 'center' }}>
                  <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>Done</Text>
                </TouchableOpacity>
              </View>
            )}
            {isSubmitting && <ActivityIndicator size="small" color={Colors.primary} accessibilityLabel="Saving mood" />}
            </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};
