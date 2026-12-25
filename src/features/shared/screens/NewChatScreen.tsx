import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { searchPublicProfiles, type PeopleSearchProfile } from '@/lib/publicProfiles';
import { normalizeSenderType } from '@/lib/chatConversationSafety';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { useAuth } from '@/providers/AuthProvider';
import { BackButton } from '@/components/BackButton';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { AutoRetry } from '@/components/AutoRetry';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

export function peopleRoleLabel(type: string | null | undefined): string {
  switch (normalizeSenderType(type || '')) {
    case 'expert': return 'Mental Health Expert';
    case 'peer': return 'Peer Listener';
    case 'admin': return 'Support Team';
    default: return 'Student';
  }
}

interface Props {
  // Student/Peer/Support Team chat khulta hai participant details ke saath.
  chatPathname?: string;
  // Expert ka chat sirf studentId leta hai.
  expertChat?: boolean;
}

// New Chat screen, har panel ke liye ek hi: upar search bar, type
// karte hi naam ya registration number se log dikhte hain. Sirf
// naam, role aur photo dikhta hai. Blocked accounts bhi dikhte
// hain — block se person hide nahi hota.
export default function NewChatScreen({ chatPathname = '/student/chat', expertChat = false }: Props) {
  const router = useRouter();
  const { session } = useAuth();
  const currentUserId = session?.user.id ?? null;
  const [searchText, setSearchText] = useState('');
  const [people, setPeople] = useState<PeopleSearchProfile[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'error' | 'done'>('idle');
  const requestRef = useRef(0);
  const term = searchText.trim();

  const runSearch = useCallback((value: string) => {
    const request = ++requestRef.current;
    setState('loading');
    void searchPublicProfiles(value).then(({ data, error }) => {
      if (requestRef.current !== request) return;
      if (error) {
        setPeople([]);
        setState('error');
        return;
      }
      setPeople(data.filter((person) => person.id !== currentUserId));
      setState('done');
    }).catch(() => {
      if (requestRef.current !== request) return;
      setPeople([]);
      setState('error');
    });
  }, [currentUserId]);

  const searchKey = `${term}|${currentUserId ?? ''}`;
  const [prevSearchKey, setPrevSearchKey] = useState(searchKey);
  if (searchKey !== prevSearchKey) {
    setPrevSearchKey(searchKey);
    if (term.length < 2 || !currentUserId) {
      setPeople([]);
      setState('idle');
    }
  }

  // Jaise hi type karo, waise hi search ho.
  useEffect(() => {
    if (term.length < 2 || !currentUserId) {
      requestRef.current += 1;
      return;
    }
    const timer = setTimeout(() => runSearch(term), 300);
    return () => clearTimeout(timer);
  }, [term, currentUserId, runSearch]);

  const openChat = (person: PeopleSearchProfile) => {
    if (expertChat) {
      router.push({
        pathname: '/expert/expert-chat',
        params: { studentId: person.id },
      } as never);
      return;
    }
    router.push({
      pathname: chatPathname as never,
      params: {
        participantId: person.id,
        participantName: person.name || 'Calm Space member',
        participantType: person.type || 'STUDENT',
        participantPictureIndex: person.profile_picture_index ?? '',
      },
    } as never);
  };

  const renderPerson = ({ item }: { item: PeopleSearchProfile }) => (
    <TouchableOpacity
      style={styles.messageItem}
      onPress={() => openChat(item)}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={`Message ${item.name || 'this person'}`}
    >
      <ChatAvatar name={item.name} pictureIndex={item.profile_picture_index} size={50} />
      <View style={styles.messageContent}>
        <Text style={[styles.senderName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{item.name || 'Calm Space member'}</Text>
        <Text style={[styles.senderTypeLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{peopleRoleLabel(item.type)}</Text>
      </View>
      <View style={styles.chatButton}>
        <Ionicons name="chatbubble-ellipses-outline" size={16} color="#FFFFFF" />
        <Text style={[styles.chatButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Chat</Text>
      </View>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <View style={styles.headerTitleContainer}>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>New Chat</Text>
          <Text style={[styles.headerSubtitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Search by name or registration number</Text>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.searchContainer}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color="#8B7AC8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search a person..."
            placeholderTextColor="#6E6A85"
            value={searchText}
            onChangeText={setSearchText}
            maxLength={INPUT_LIMITS.search}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            accessibilityLabel="Search a person to start a new chat"
          />
          {searchText.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearchText('')}
              style={styles.clearButton}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close" size={16} color="#4B4560" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {term.length < 2 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="people-outline" size={44} color="#8B7AC8" />
          <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Start a new chat</Text>
          <Text style={styles.emptyText}>
            Type a name or registration number and the person will appear here.
          </Text>
        </View>
      ) : state === 'loading' ? (
        null
      ) : state === 'error' ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="wifi-outline" size={44} color="#8B7AC8" />
          <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Search is not working right now</Text>
          <Text style={styles.emptyText}>Check your connection. We will keep trying.</Text>
          <AutoRetry onRetry={() => runSearch(term)} />
        </View>
      ) : people.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="search-outline" size={44} color="#8B7AC8" />
          <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No person found</Text>
          <Text style={styles.emptyText}>
            No one found for &quot;{term}&quot;. Try a name or registration number.
          </Text>
        </View>
      ) : (
        <FlatList
          data={people}
          renderItem={renderPerson}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.messagesList}
          contentContainerStyle={styles.listContent}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 20,
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    backgroundColor: '#F7F0FE',
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 25,
    alignSelf: 'flex-start',
    marginBottom: 15,
  },
  headerTitleContainer: {
    flex: 1,
    alignItems: 'center',
  },
  headerSpacer: {
    minWidth: 44,
  },
  headerTitle: {
    color: '#171233',
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 5,
  },
  headerSubtitle: {
    color: '#4B4560',
    fontSize: 16,
    textAlign: 'center',
  },
  searchContainer: {
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE9FB',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7F0FE',
    borderRadius: 25,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#EFE9FB',
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: '#171233',
    marginLeft: 10,
  },
  clearButton: {
    padding: 5,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  messagesList: {
    flex: 1,
  },
  listContent: {
    paddingVertical: 6,
  },
  messageItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    marginHorizontal: 16,
    marginVertical: 6,
    paddingHorizontal: 20,
    paddingVertical: 15,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 2,
  },
  messageContent: {
    flex: 1,
    minWidth: 0,
    marginHorizontal: 15,
  },
  senderName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#171233',
  },
  senderTypeLabel: {
    color: '#5B4BC4',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  chatButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 44,
    paddingHorizontal: 11,
    borderRadius: 22,
    backgroundColor: '#5B4BC4',
  },
  chatButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 10,
  },
  emptyTitle: {
    color: '#171233',
    fontSize: 18,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  emptyText: {
    color: '#4B4560',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
});
