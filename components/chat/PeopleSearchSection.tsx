import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { searchPublicProfiles, type PeopleSearchProfile } from '@/lib/publicProfiles';
import { normalizeSenderType } from '@/lib/chatConversationSafety';
import { Colors } from '@/src/theme/colors';

import { profilePics } from '@/constants/ProfilePhotos';

export function peopleRoleLabel(type: string | null | undefined): string {
  switch (normalizeSenderType(type || '')) {
    case 'expert': return 'Mental Health Expert';
    case 'peer': return 'Peer Listener';
    case 'admin': return 'Administrator';
    default: return 'Student';
  }
}

function pictureFor(person: PeopleSearchProfile): number {
  const index = person.profile_picture_index;
  if (typeof index === 'number' && index >= 0 && index < profilePics.length) return index;
  let hash = 0;
  for (let i = 0; i < person.id.length; i++) hash = (hash * 31 + person.id.charCodeAt(i)) >>> 0;
  return hash % profilePics.length;
}

interface Props {
  query: string;
  currentUserId: string | null;
  blockedIds: ReadonlySet<string>;
  onSelect: (person: PeopleSearchProfile) => void;
}

// People search for every panel: name or registration lookup, showing
// only name, role and photo. Self and blocked accounts never appear.
export function PeopleSearchSection({ query, currentUserId, blockedIds, onSelect }: Props) {
  const term = query.trim();
  const [people, setPeople] = useState<PeopleSearchProfile[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'error' | 'done'>('idle');
  const requestRef = useRef(0);

  useEffect(() => {
    const request = ++requestRef.current;
    if (term.length < 2 || !currentUserId) {
      setPeople([]);
      setState('idle');
      return;
    }
    setState('loading');
    const timer = setTimeout(() => {
      void searchPublicProfiles(term).then(({ data, error }) => {
        if (requestRef.current !== request) return;
        if (error) {
          setPeople([]);
          setState('error');
          return;
        }
        setPeople(data.filter((person) => person.id !== currentUserId && !blockedIds.has(person.id)));
        setState('done');
      }).catch(() => {
        if (requestRef.current !== request) return;
        setPeople([]);
        setState('error');
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [term, currentUserId, blockedIds]);

  if (term.length < 2) return null;

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>People</Text>
      {state === 'loading' ? (
        <View style={styles.noteRow}>
          <ActivityIndicator color={Colors.primary} />
          <Text style={styles.note}>Searching people…</Text>
        </View>
      ) : state === 'error' ? (
        <Text style={styles.note}>People search is unavailable right now. Please try again.</Text>
      ) : people.length === 0 ? (
        <Text style={styles.note}>No person found for “{term}”. Try a name or registration number.</Text>
      ) : people.map((person) => (
        <TouchableOpacity
          key={person.id}
          style={styles.row}
          onPress={() => onSelect(person)}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={`Message ${person.name || 'this person'}`}
        >
          <Image source={profilePics[pictureFor(person)]} style={styles.photo} />
          <View style={styles.info}>
            <Text style={styles.name} numberOfLines={1}>{person.name || 'Calm Space member'}</Text>
            <Text style={styles.role} numberOfLines={1}>{peopleRoleLabel(person.type)}</Text>
          </View>
          <View style={styles.messageButton}>
            <Ionicons name="chatbubble-ellipses-outline" size={18} color={Colors.white} />
            <Text style={styles.messageText}>Message</Text>
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: 22,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: Colors.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 3,
  },
  heading: { color: Colors.text, fontSize: 16, fontWeight: '700', marginBottom: 8 },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  note: { color: Colors.textSecondary, fontSize: 14, lineHeight: 20, paddingVertical: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.accentLight,
  },
  photo: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: Colors.secondaryLight },
  info: { flex: 1, minWidth: 0, marginHorizontal: 12 },
  name: { color: Colors.text, fontSize: 16, fontWeight: '700' },
  role: { color: Colors.primary, fontSize: 13, fontWeight: '600', marginTop: 2 },
  messageButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: Colors.primary,
  },
  messageText: { color: Colors.white, fontSize: 14, fontWeight: '700' },
});
