import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface SessionHistoryItemProps {
  session: any;
  onDelete: (id: string) => void;
  deleting?: boolean;
}

export const SessionHistoryItem: React.FC<SessionHistoryItemProps> = ({ session, onDelete, deleting }) => {
  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved': return '#5E9C76';
      case 'pending': return '#D9A441';
      default: return '#C2436B';
    }
  };

  const parsedDate = session.session_date ? new Date(session.session_date) : null;
  const dateLabel = parsedDate && !Number.isNaN(parsedDate.getTime())
    ? parsedDate.toLocaleDateString()
    : 'Unknown date';

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
          <Text style={styles.expertName} numberOfLines={2}>{session.expert_name || 'Unknown Expert'}</Text>
          <Text style={styles.type} numberOfLines={2}>
            <Ionicons name={session.session_type === 'peer_listener' ? 'people-outline' : 'medkit-outline'} size={14} color="#5B4BC4" /> {session.session_type === 'peer_listener' ? 'Peer Listener Session' : 'Expert Consultation'}
          </Text>
          <Text style={styles.detail}>Date: {dateLabel}</Text>
          <Text style={styles.detail} numberOfLines={2}>Time: {session.session_time || 'Unknown time'}</Text>
          <Text style={[styles.status, { color: getStatusColor(session.status) }]}>
            Status: {String(session.status || 'unknown').toUpperCase()}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.deleteBtn, deleting && styles.deleteBtnDisabled]}
          onPress={() => onDelete(session.id)}
          disabled={deleting}
          accessibilityRole="button"
          accessibilityLabel={`Delete session with ${session.expert_name || 'unknown expert'} on ${dateLabel}`}
          accessibilityState={{ disabled: Boolean(deleting), busy: Boolean(deleting) }}
        >
          <Text style={styles.deleteText}>{deleting ? 'Deleting...' : 'Delete'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 16,
    marginBottom: 12,
    elevation: 2,
    shadowColor: '#8B7AC8',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    borderWidth: 1,
    borderColor: '#EFE9FB',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  expertName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 4,
  },
  type: {
    fontSize: 14,
    color: '#4B4560',
    marginBottom: 2,
  },
  detail: {
    fontSize: 14,
    color: '#4B4560',
    marginBottom: 2,
  },
  status: {
    fontSize: 12,
    fontWeight: 'bold',
    marginTop: 4,
  },
  deleteBtn: {
    backgroundColor: '#C2436B',
    borderRadius: 24,
    minHeight: 44,
    minWidth: 72,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  deleteBtnDisabled: { opacity: 0.55 },
  deleteText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
  },
});
