import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Text, TextInput, View, TouchableOpacity, KeyboardAvoidingView, Platform, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { Colors } from '@/constants/Colors';
import { MoodGrid } from '@/components/student/MoodGrid';
import { moodNeedsSupport } from '@/lib/moodSafety';
import { FIELD_LIMITS } from '@/lib/validation';

// Pasted control characters never belong in a stored note (newlines/tabs ok).
const stripControlChars = (text: string) => text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
import { Alert } from '@/lib/appAlert';

interface MoodCheckInModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectMood: (mood: string, note?: string) => void | Promise<string | boolean | void>;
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
  onSelectMood,
  studentName,
  currentPromptInfo,
  todayMoodProgress,
  missedPromptsQueue, onUndoMood, onUpdateMoodNote, onOpenSupport, onOpenToolkit
}: MoodCheckInModalProps) => {
  const reducedMotion = useReducedMotion();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selected, setSelected] = useState<{ emoji: string; label: string } | null>(null);
  const [note, setNote] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState('');
  const [noteSaveFailed, setNoteSaveFailed] = useState(false);
  const submissionInFlight = useRef(false);
  const noteSavedRef = useRef('');
  const noteFlushRef = useRef<Promise<boolean> | null>(null);
  const closingRef = useRef(false);
  // Latest values for the debounce/flush, which must not go stale.
  const latestRef = useRef({ note, savedId, selected, onUpdateMoodNote });
  latestRef.current = { note, savedId, selected, onUpdateMoodNote };

  const resetAndClose = () => {
    setSelected(null); setNote(''); setSavedId(null);
    setSavedNote(''); setNoteSaveFailed(false); noteSavedRef.current = '';
    onClose();
  };

  // Save a pending note now instead of waiting for the debounce.
  // Resolves false only when a save was attempted and failed, so
  // the caller can keep the modal (and the note) open.
  const flushNote = (): Promise<boolean> => {
    if (noteFlushRef.current) return noteFlushRef.current;
    const run = (async (): Promise<boolean> => {
      for (;;) {
        const { note: currentNote, savedId: id, selected: mood, onUpdateMoodNote: update } = latestRef.current;
        if (!id || id === 'saved' || !mood || !update) return true;
        if (currentNote === noteSavedRef.current) return true;
        let ok = false;
        try { ok = await update(id, mood.emoji, currentNote.trim()); } catch { ok = false; }
        if (!ok) { setNoteSaveFailed(true); return false; }
        noteSavedRef.current = currentNote;
        setSavedNote(currentNote);
        setNoteSaveFailed(false);
        // Note may have changed while saving; loop to save the latest.
      }
    })();
    noteFlushRef.current = run;
    void run.finally(() => { if (noteFlushRef.current === run) noteFlushRef.current = null; });
    return run;
  };

  // Every close path flushes a pending note first; a failed flush
  // keeps the modal open rather than silently losing the note.
  const closeWithFlush = (after?: () => void) => {
    if (isSubmitting || closingRef.current) return;
    closingRef.current = true;
    void (async () => {
      try {
        if (await flushNote()) { resetAndClose(); after?.(); }
        else Alert.alert('Note not saved', 'Your mood is saved, but your note could not be saved. Please try Done again.');
      } finally {
        closingRef.current = false;
      }
    })();
  };

  // Tapping a mood saves it straight away; there is no Save button.
  // The note typed before tapping goes with it, and a note typed
  // after saving is added to the same entry automatically below.
  const submitMood = async (mood: { emoji: string; label: string }) => {
    if (submissionInFlight.current || savedId) return;
    setSelected(mood);
    submissionInFlight.current = true;
    setIsSubmitting(true);
    try {
      const result = await onSelectMood(mood.emoji, note.trim());
      if (result === false) { setSelected(null); return; }
      noteSavedRef.current = note;
      setSavedNote(note);
      setNoteSaveFailed(false);
      setSavedId(typeof result === 'string' ? result : 'saved');
    } catch {
      setSelected(null);
      Alert.alert('Save failed', 'Unable to save your mood. Please try again.');
    } finally {
      submissionInFlight.current = false;
      setIsSubmitting(false);
    }
  };

  // Note auto-save: after the mood is saved, typing a note updates
  // the same entry after a short pause. No button press needed.
  useEffect(() => {
    if (!savedId || savedId === 'saved' || !selected || !onUpdateMoodNote) return;
    if (note === noteSavedRef.current) return;
    const timer = setTimeout(() => { void flushNote(); }, 800);
    return () => clearTimeout(timer);
    // flushNote reads latest values from refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note, savedId, selected, onUpdateMoodNote]);

  return (
    <Modal visible={visible} animationType={reducedMotion ? 'none' : 'fade'} transparent onRequestClose={() => closeWithFlush()}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.primaryOverlay }}>
        <Pressable
          style={StyleSheet.absoluteFillObject}
          onPress={() => closeWithFlush()}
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
            <Text style={{ fontSize: 24, marginBottom: 6, color: Colors.text, fontWeight: 'bold', textAlign: 'center', maxWidth: '100%' }} numberOfLines={2}>
              🌟 Mood Check-In
            </Text>

            {currentPromptInfo && (
              <View style={{ width: '100%', marginBottom: 10 }}>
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
                  <Text style={{ fontSize: 11, color: '#C98E36', textAlign: 'center', marginTop: 5 }}>
                    ⏰ {missedPromptsQueue.length} pending check-ins
                  </Text>
                )}
              </View>
            )}

            <Text style={{ fontSize: 16, color: Colors.textSecondary, textAlign: 'center', marginBottom: 10 }} numberOfLines={3}>
              Hi {studentName}! How are you feeling right now?
            </Text>

            <View style={{ width: '100%', marginBottom: 14 }}>
              <MoodGrid
                selectedEmoji={selected?.emoji}
                disabled={isSubmitting || !!savedId}
                onSelect={(mood) => { void submitMood(mood); }}
              />
            </View>
            {!(savedId && selected && moodNeedsSupport(selected.label)) && (
              <View style={{ width: '100%' }}>
                <TextInput
                  value={note}
                  onChangeText={(text) => { setNote(stripControlChars(text)); setNoteSaveFailed(false); }}
                  placeholder="Add a note (optional)"
                  placeholderTextColor={Colors.textLight}
                  maxLength={FIELD_LIMITS.moodNote}
                  multiline
                  accessibilityLabel="Mood note"
                  style={{ borderWidth: 1, borderColor: Colors.border, borderRadius: 12, padding: 12, minHeight: 48, color: Colors.text, marginBottom: 12 }}
                />
                {savedId ? (
                  <>
                    <Text style={{ color: Colors.primary, textAlign: 'center', fontWeight: 'bold', marginBottom: 8 }}>
                      {note === savedNote
                        ? `Saved ✓${note.trim() ? ' Your note is saved too.' : ''}`
                        : noteSaveFailed
                          ? 'Mood saved ✓ Your note could not be saved yet — tap Done to try again.'
                          : savedId === 'saved' || !onUpdateMoodNote
                            ? 'Mood saved ✓ This note cannot be added to that entry.'
                            : 'Mood saved ✓ Saving your note…'}
                    </Text>
                    <TouchableOpacity
                      onPress={() => closeWithFlush()}
                      accessibilityRole="button"
                      accessibilityLabel="Done"
                      style={{ backgroundColor: Colors.buttonPrimary, borderRadius: 14, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}
                    >
                      <Text style={{ color: Colors.white, fontWeight: 'bold' }}>Done</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <Text style={{ color: Colors.textSecondary, textAlign: 'center', marginBottom: 8 }}>
                    Tap a mood and it saves by itself.
                  </Text>
                )}
              </View>
            )}
            {savedId && selected && moodNeedsSupport(selected.label) && (
              <View style={{ width: '100%', alignItems: 'center' }}>
                <Text style={{ color: Colors.text, textAlign: 'center', marginBottom: 12 }}>
                  Sorry you are feeling {selected.label.toLowerCase()}. A small step can help — try a calming activity, or talk to someone you trust.
                </Text>
                {onOpenToolkit && (
                  <TouchableOpacity onPress={() => closeWithFlush(onOpenToolkit)} accessibilityRole="button" accessibilityLabel="Open calming toolkit" style={{ backgroundColor: Colors.buttonPrimary, borderRadius: 14, minHeight: 48, width: '100%', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                    <Text style={{ color: Colors.white, fontWeight: 'bold' }}>Try the toolkit</Text>
                  </TouchableOpacity>
                )}
                {onOpenSupport && (
                  <TouchableOpacity onPress={() => closeWithFlush(onOpenSupport)} accessibilityRole="button" accessibilityLabel="Talk to support" style={{ borderWidth: 2, borderColor: Colors.primary, borderRadius: 14, minHeight: 48, width: '100%', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                    <Text style={{ color: Colors.primary, fontWeight: 'bold' }}>Talk to support</Text>
                  </TouchableOpacity>
                )}
                {onUndoMood && savedId !== 'saved' && (
                  <TouchableOpacity onPress={() => { void (async () => { if (await onUndoMood(savedId)) { setSavedId(null); setSelected(null); setNote(''); setSavedNote(''); setNoteSaveFailed(false); noteSavedRef.current = ''; } })(); }} accessibilityRole="button" accessibilityLabel="Undo mood entry" style={{ minHeight: 44, justifyContent: 'center' }}>
                    <Text style={{ color: Colors.textSecondary, fontWeight: 'bold' }}>Undo this entry</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={() => closeWithFlush()} accessibilityRole="button" accessibilityLabel="Close" style={{ minHeight: 44, justifyContent: 'center' }}>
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
