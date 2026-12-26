import React, { useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import Toast from 'react-native-toast-message';
import type { Notification } from '@/types/Notification';
import { Alert } from '@/lib/appAlert';
import { FIELD_LIMITS, validateAnnouncement } from '@/lib/validation';

export type AnnouncementForm = Pick<Notification, 'title' | 'message' | 'receiver_type' | 'priority'>;

const AUDIENCE_LABELS: Record<string, string> = {
  ALL: 'Everyone', STUDENTS: 'Students', EXPERTS: 'Experts', PEERS: 'Peer Listeners',
};

const emptyForm: AnnouncementForm = { title: '', message: '', receiver_type: 'ALL', priority: 'MEDIUM' };

interface NotificationSenderProps {
  onSend: (data: AnnouncementForm) => Promise<boolean>;
  isSending: boolean;
}

export const NotificationSender = ({ onSend, isSending }: NotificationSenderProps) => {
  const [form, setForm] = useState<AnnouncementForm>(emptyForm);
  const submitting = useRef(false);
  const messageInputRef = useRef<React.ElementRef<typeof TextInput>>(null);

  const handleSend = async () => {
    if (isSending || submitting.current) return;
    const checked = validateAnnouncement(form.title, form.message);
    if (!checked.ok) {
      Toast.show({ type: 'error', text1: checked.error });
      return;
    }
    submitting.current = true;
    try {
      const saved = await onSend({ ...form, title: checked.title, message: checked.message });
      // Keep the original text for retry whenever saving fails.
      if (saved) setForm(emptyForm);
    } catch {
      Toast.show({ type: 'error', text1: 'Could not save announcement' });
    } finally {
      submitting.current = false;
    }
  };

  return (
    <View style={styles.container}>
      <Text style={[styles.label, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Send Announcement</Text>
      <TextInput
        style={styles.input}
        placeholder="Title"
        placeholderTextColor="#6E6A85"
        value={form.title}
        onChangeText={t => setForm({...form, title: t})}
        maxLength={FIELD_LIMITS.announcementTitle}
        editable={!isSending}
        accessibilityLabel="Announcement title"
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => messageInputRef.current?.focus()}
      />
      <TextInput
        ref={messageInputRef}
        style={[styles.input, styles.messageInput]}
        placeholder="Message"
        placeholderTextColor="#6E6A85"
        value={form.message}
        onChangeText={m => setForm({...form, message: m})}
        maxLength={FIELD_LIMITS.announcementMessage}
        editable={!isSending}
        multiline
        accessibilityLabel="Announcement message"
      />

      <View style={styles.row}>
        <TouchableOpacity
          style={styles.chip}
          disabled={isSending}
          accessibilityRole="button"
          accessibilityLabel={`Recipient: ${AUDIENCE_LABELS[form.receiver_type] ?? 'Everyone'}. Tap to change`}
          accessibilityState={{ disabled: isSending }}
          onPress={() => {
          Alert.alert('Recipient', 'Choose audience', [
            { text: 'All', onPress: () => setForm({...form, receiver_type: 'ALL'}) },
            { text: 'Students', onPress: () => setForm({...form, receiver_type: 'STUDENTS'}) },
            { text: 'Experts', onPress: () => setForm({...form, receiver_type: 'EXPERTS'}) },
            { text: 'Peer Listeners', onPress: () => setForm({...form, receiver_type: 'PEERS'}) },
          ]);
        }}>
          <Text style={{ color: '#171233', fontWeight: '600' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{AUDIENCE_LABELS[form.receiver_type] ?? 'Everyone'}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.sendButton}
          onPress={() => { void handleSend(); }}
          disabled={isSending}
          accessibilityRole="button"
          accessibilityLabel="Send announcement"
          accessibilityState={{ disabled: isSending, busy: isSending }}
        >
          {isSending ? <ActivityIndicator color="#fff" accessibilityLabel="Sending announcement" /> : <Text style={[styles.sendText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Send</Text>}
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { backgroundColor: '#FEFCFF', padding: 20, borderRadius: 28, marginBottom: 20, shadowColor: '#8B7AC8', shadowOpacity: 0.14, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  label: { fontSize: 19, fontWeight: '800', marginBottom: 14, color: '#171233' },
  input: { backgroundColor: '#F7F0FE', borderRadius: 20, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: '#D9CFF5', minHeight: 48, fontSize: 16, color: '#171233' },
  messageInput: { minHeight: 80, maxHeight: 180, textAlignVertical: 'top' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  chip: { paddingHorizontal: 14, paddingVertical: 10, minHeight: 44, justifyContent: 'center', flexShrink: 1, backgroundColor: '#E7E4FB', borderRadius: 999 },
  sendButton: { backgroundColor: '#5B4BC4', paddingHorizontal: 22, paddingVertical: 10, minHeight: 44, minWidth: 88, alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderRadius: 999 },
  sendText: { color: '#fff', fontWeight: 'bold' }
});
