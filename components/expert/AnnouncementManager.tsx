import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Toast from 'react-native-toast-message';
import {
  useDeleteNotification,
  useNotificationsByExpertId,
  useUpdateNotification,
} from '@/api/Notifications';
import type { Notification } from '@/types/Notification';
import { Alert } from '@/lib/appAlert';
import { FIELD_LIMITS, validateAnnouncement } from '@/lib/validation';
import { AutoRetry } from '@/components/AutoRetry';
import { markAnnouncementsSeen } from '@/lib/announcementBadge';

/** All announcements: any expert/admin may edit or delete any of them.
 * Every change is recorded in the admin activity log. */
const AUDIENCE_LABELS: Record<string, string> = {
  ALL: 'Everyone', STUDENTS: 'Students', EXPERTS: 'Experts', PEERS: 'Peer Listeners',
};

export function AnnouncementManager({ expertId, inSheet = false }: { expertId?: string | null; inSheet?: boolean }) {
  const { data = [], isLoading, isError, refetch } = useNotificationsByExpertId(expertId);
  const { mutateAsync: updateNotification, isPending: updating } = useUpdateNotification();
  const { mutateAsync: deleteNotification, isPending: deleting } = useDeleteNotification();
  const [editing, setEditing] = useState<Notification | null>(null);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? data : data.slice(0, 5);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const busy = updating || deleting;

  // Sheet khuli matlab announcement dikh gayi: seen mark karo
  // taaki app icon badge se announcement wala number hat jaaye.
  useEffect(() => {
    if (expertId && !isLoading && !isError) {
      void markAnnouncementsSeen(expertId);
    }
  }, [expertId, isLoading, isError, data]);

  if (!expertId) return null;

  const startEdit = (item: Notification) => {
    setEditing(item);
    setTitle(item.title);
    setMessage(item.message);
  };

  const saveEdit = async () => {
    if (!editing || busy) return;
    const checked = validateAnnouncement(title, message);
    if (!checked.ok) {
      Toast.show({ type: 'error', text1: checked.error });
      return;
    }
    try {
      await updateNotification({
        id: editing.id,
        title: checked.title,
        message: checked.message,
        receiver_type: editing.receiver_type,
        priority: editing.priority,
        sender_id: editing.sender_id,
        sender_type: editing.sender_type,
      });
      setEditing(null);
      Toast.show({ type: 'success', text1: 'Announcement updated' });
    } catch {
      Toast.show({ type: 'error', text1: 'Could not update announcement' });
    }
  };

  const confirmDelete = (item: Notification) => {
    Alert.alert('Delete announcement', `Delete "${item.title}"? Students will no longer see it.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteNotification(item.id);
              if (editing?.id === item.id) setEditing(null);
              Toast.show({ type: 'success', text1: 'Announcement deleted' });
            } catch {
              Toast.show({ type: 'error', text1: 'Could not delete announcement' });
            }
          })();
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, inSheet && styles.containerInSheet]}>
      <Text style={[styles.heading, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Announcements</Text>
      {isLoading ? (
        null
      ) : isError && data.length === 0 ? (
        <View>
          <Text style={styles.empty}>Announcements could not be loaded. Please check your connection and try again.</Text>
          <AutoRetry onRetry={() => { void refetch(); }} />
        </View>
      ) : data.length === 0 ? (
        <Text style={[styles.empty, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No recent announcements.</Text>
      ) : shown.map((item) => (
        <View key={item.id} style={styles.card}>
          {editing?.id === item.id ? (
            <>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                maxLength={FIELD_LIMITS.announcementTitle}
                editable={!busy}
                accessibilityLabel="Edit announcement title"
                placeholder="Title"
                placeholderTextColor={'#4B4560'}
              />
              <TextInput
                style={[styles.input, styles.messageInput]}
                value={message}
                onChangeText={setMessage}
                maxLength={FIELD_LIMITS.announcementMessage}
                editable={!busy}
                multiline
                accessibilityLabel="Edit announcement message"
                placeholder="Message"
                placeholderTextColor={'#4B4560'}
              />
              <View style={styles.row}>
                <TouchableOpacity
                  style={[styles.button, styles.saveButton]}
                  onPress={() => { void saveEdit(); }}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Save announcement changes"
                  accessibilityState={{ disabled: busy, busy }}
                >
                  {updating
                    ? <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Saving...</Text>
                    : <Text style={[styles.saveText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Save</Text>}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.button}
                  onPress={() => setEditing(null)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel editing announcement"
                >
                  <Text style={[styles.cancelText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <Text style={[styles.title, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{item.title}</Text>
              <Text style={styles.message}>{item.message}</Text>
              <Text style={[styles.meta, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                {item.sender_name ? `${item.sender_name} \u2022 ` : ''}{AUDIENCE_LABELS[item.receiver_type] ?? 'Everyone'}{Number.isNaN(new Date(item.created_at).getTime()) ? '' : ` \u2022 ${new Date(item.created_at).toLocaleDateString()}`}
              </Text>
              <View style={styles.row}>
                <TouchableOpacity
                  style={styles.button}
                  onPress={() => startEdit(item)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit announcement ${item.title}`}
                >
                  <Text style={[styles.editText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.button}
                  onPress={() => confirmDelete(item)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete announcement ${item.title}`}
                >
                  <Text style={[styles.deleteText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Delete</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      ))}
      {data.length > 5 && (
        <TouchableOpacity
          style={styles.button}
          onPress={() => setShowAll((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={showAll ? 'Show fewer announcements' : 'Show all announcements'}
        >
          <Text style={styles.editText}>{showAll ? 'Show less' : `Show all (${data.length})`}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: '#EFE9FB', padding: 16, borderRadius: 28, marginBottom: 20 },
  containerInSheet: { marginBottom: 0, backgroundColor: 'transparent', padding: 0 },
  heading: { fontSize: 16, fontWeight: 'bold', color: '#171233', marginBottom: 10 },
  empty: { color: '#4B4560' },
  card: { backgroundColor: '#F7F0FE', borderRadius: 24, padding: 16, marginBottom: 10, shadowColor: '#8B7AC8', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 10, elevation: 2 },
  title: { fontWeight: 'bold', color: '#171233' },
  message: { color: '#4B4560', marginTop: 2 },
  meta: { color: '#4B4560', fontSize: 12, marginTop: 4 },
  input: { color: '#171233', backgroundColor: '#F7F0FE', borderRadius: 20, padding: 10, marginBottom: 10, borderWidth: 1, borderColor: '#D9CFF5', minHeight: 48, fontSize: 16 },
  messageInput: { minHeight: 80, maxHeight: 180, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 10, marginTop: 10 },
  button: { minHeight: 44, minWidth: 88, paddingHorizontal: 16, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EFE9FB' },
  saveButton: { backgroundColor: '#5B4BC4' },
  saveText: { color: '#fff', fontWeight: 'bold' },
  cancelText: { color: '#171233', fontWeight: 'bold' },
  editText: { color: '#5B4BC4', fontWeight: 'bold' },
  deleteText: { color: '#BC3232', fontWeight: 'bold' },
});

