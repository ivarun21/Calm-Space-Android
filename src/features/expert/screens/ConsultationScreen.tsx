import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { decryptMessageRows } from '@/lib/privateData';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { ChatMessage, GroupedConversation } from '@/types/Message';
import { sendLocalNotification } from '@/lib/notificationService';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { validateText } from '@/lib/validation';
import { friendlyErrorMessage } from '@/lib/userError';
import { fetchPublicProfilesByIds, searchPublicProfiles } from '@/lib/publicProfiles';
import { peopleRoleLabel } from '@/components/chat/PeopleSearchSection';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    chatClearPrefix,
    chatClearStorageKey,
    isMessageVisibleAfterClear,
    parseChatClearCutoffs,
} from '@/lib/chatClearStorage';
import { resolveChatBodyState } from '@/lib/chatLoadState';
import { ChatLoadingSkeleton } from '@/components/chat/ChatLoadingSkeleton';
import { uniqueChannelName } from '@/lib/realtimeChannel';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { PostMenuSheet } from '@/components/PostMenuSheet';
import { ChatNicknameModal } from '@/components/chat/ChatNicknameModal';
import { promptBlock, promptReport } from '@/lib/reportPrompt';
import { ReportReasonHost } from '@/components/modals/ReportReasonHost';
import { chatAliasStorageKey } from '@/lib/chatAliasStorage';


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

interface Student {
    id: string; // uuid
    name: string;
    type?: string;
    profile_picture_index?: number | null;
}


export default function ConsultationPage() {
  const keyboardInset = useKeyboardComposerInset();
    const router = useRouter();

    const { session } = useAuth();
    const { data: profile } = useProfile(session?.user.id);

    const [searchText, setSearchText] = useState('');
    const searchInputRef = useRef<TextInput>(null);
    const [students, setStudents] = useState<Student[]>([]);
    const [filteredStudents, setFilteredStudents] = useState<Student[]>([]);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [groupedConversations, setGroupedConversations] = useState<GroupedConversation[]>([]);
    const [isSelectMode, setIsSelectMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [menuTarget, setMenuTarget] = useState<GroupedConversation | null>(null);
    // Pin ki hui chat sabse upar rehti hai, isi device par yaad rehta hai.
    const [pinnedIds, setPinnedIds] = useState<string[]>([]);
    const [nicknameTarget, setNicknameTarget] = useState<GroupedConversation | null>(null);
    const [aliases, setAliases] = useState<{ [participantId: string]: string }>({});
    const [isSearching, setIsSearching] = useState(false);
    const searchInFlight = useRef(false);
    const queuedSearchTerm = useRef<string | null>(null);
    const notifiedMessageIds = useRef(new Set<string>());
    const { blockedIds, block, unblock } = useBlockedUsers(session?.user.id ?? null);
    const blockedIdsRef = useRef(blockedIds);
    blockedIdsRef.current = blockedIds;
    const [loadError, setLoadError] = useState(false);
    // Pehla load pura hone tak "No Messages" nahi: skeleton.
    const [settledAccountId, setSettledAccountId] = useState<string | null>(null);
    // Hide cutoffs / partner profiles from the last load, so realtime
    // regrouping applies the same filters and names as loadMessages.
    const clearCutoffsRef = useRef(new Map<string, number>());
    const partnerProfilesRef = useRef(new Map<string, { name: string | null; type: string | null; pic: number | null }>());

    // Reload on focus so returning from a chat refreshes previews.
    useFocusEffect(
        useCallback(() => {
            if (profile?.id) void loadMessages();
            // loadMessages reads the current profile; reload when it arrives.
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [profile?.id])
    );

    // Block ke baad bhi purani conversations dikhti rehti hain;
    // blocked list sirf notification chup rakhne ke kaam aati hai.


    // Search people as the expert types (name or registration number).
    useEffect(() => {
        if (searchText.trim().length < 2) { queuedSearchTerm.current = null; setStudents([]); setFilteredStudents([]); return; }
        const timer = setTimeout(() => { void handleSearch(searchText); }, 300);
        return () => clearTimeout(timer);
        // handleSearch reads the latest term passed to it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchText]);

    // Set up real-time subscription for new messages
    useEffect(() => {
        if (!profile) return;

        const channel = supabase
            .channel(uniqueChannelName(`expert_messages_${profile.id}`))
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'messages',
                    filter: `receiver_id=eq.${profile.id}`,
                },
                async (payload: any) => {
                    logger.debug('New message received');
                    // Realtime rows are ciphertext, same as fetched rows:
                    // decrypt before the preview ever renders.
                    const [newMessage] = await decryptMessageRows(
                        [payload.new as ChatMessage], profile.id);
                    // Generic text only: never put sender name or message
                    // content in a lock-screen notification. Blocked
                    // senders and duplicates stay silent.
                    if (newMessage.id && !notifiedMessageIds.current.has(newMessage.id) &&
                        !blockedIdsRef.current.has(newMessage.sender_id)) {
                        notifiedMessageIds.current.add(newMessage.id);
                        sendLocalNotification(
                            'New message',
                            'You have a new message',
                            { type: 'message', senderId: newMessage.sender_id }
                        ).catch(() => logger.warn('Local notification unavailable'));
                    }
                    setMessages(prev => {
                        const exists = prev.some(msg => msg.id === newMessage.id);
                        if (exists) return prev;
                        const updatedMessages = [newMessage, ...prev];
                        setGroupedConversations(groupMessagesBySender(updatedMessages));
                        return updatedMessages;
                    });
                }
            )
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'messages',
                    filter: `receiver_id=eq.${profile.id}`,
                },
                async (payload: any) => {
                    logger.debug('Message updated');
                    const [updatedMessage] = await decryptMessageRows(
                        [payload.new as ChatMessage], profile.id);
                    setMessages(prev => {
                        const updated = prev.map(msg => 
                            msg.id === updatedMessage.id ? updatedMessage : msg
                        );
                        const grouped = groupMessagesBySender(updated);
                        setGroupedConversations(grouped);
                        return updated;
                    });
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [profile]);


    const groupMessagesBySender = (allMessages: ChatMessage[]): GroupedConversation[] => {
        // Partner identity from any incoming message, as a fallback when
        // the profile lookup has no row: the latest message may be our
        // own, and messages has no receiver_name column.
        const incomingIdentity = new Map<string, { name: string; type: string }>();
        for (const message of allMessages) {
            if (message.sender_id !== profile?.id && !incomingIdentity.has(message.sender_id)) {
                incomingIdentity.set(message.sender_id, {
                    name: message.sender_name,
                    type: message.sender_type,
                });
            }
        }

        const visible = allMessages.filter(message => {
            const partnerId = message.sender_id === profile?.id ? message.receiver_id : message.sender_id;
            return isMessageVisibleAfterClear(message, clearCutoffsRef.current.get(partnerId) ?? null);
        });

        const grouped = visible.reduce((acc, message) => {
            const partnerId = message.sender_id === profile?.id ? message.receiver_id : message.sender_id;

            if (!acc[partnerId]) {
                const partnerProfile = partnerProfilesRef.current.get(partnerId);
                const fallback = incomingIdentity.get(partnerId);
                acc[partnerId] = {
                    sender_id: partnerId,
                    sender_name: partnerProfile?.name || fallback?.name || 'Calm Space member',
                    sender_type: (partnerProfile?.type || fallback?.type || 'STUDENT').toUpperCase(),
                    latest_message: message.message,
                    latest_timestamp: message.created_at,
                    message_count: 1,
                    is_read: message.is_read,
                    sender_profile_picture_index: partnerProfile?.pic ?? null,
                    unread_count: message.sender_id !== profile?.id && !message.is_read ? 1 : 0
                };
            } else {
                const currentTimestamp = new Date(message.created_at);
                const latestTimestamp = new Date(acc[partnerId].latest_timestamp);

                if (currentTimestamp > latestTimestamp) {
                    acc[partnerId].latest_message = message.message;
                    acc[partnerId].latest_timestamp = message.created_at;
                    acc[partnerId].is_read = message.is_read;
                }
                if (message.sender_id !== profile?.id && !message.is_read) {
                    acc[partnerId].unread_count = (acc[partnerId].unread_count ?? 0) + 1;
                }
                acc[partnerId].message_count += 1;
            }

            return acc;
        }, {} as Record<string, GroupedConversation>);

        return Object.values(grouped).sort((a, b) =>
            new Date(b.latest_timestamp).getTime() - new Date(a.latest_timestamp).getTime()
        );
    };

    // Local-hide cutoffs for this account (same pattern as student inbox).
    const loadClearCutoffs = async (ownerId: string): Promise<Map<string, number>> => {
        try {
            const keys = (await AsyncStorage.getAllKeys())
                .filter(key => key.startsWith(chatClearPrefix(ownerId)));
            if (keys.length === 0) return new Map();
            return parseChatClearCutoffs(ownerId, await AsyncStorage.multiGet(keys));
        } catch {
            return new Map();
        }
    };

    const loadMessages = async () => {
        try {
            if (!profile) return;

            const { data: messagesData, error } = await supabase
                .from('messages')
                .select('*')
                .or(`sender_id.eq.${profile.id},receiver_id.eq.${profile.id}`)
                .order('created_at', { ascending: false })
                .limit(1000);

            if (error || !messagesData) {
                logger.error('Error loading messages:', error);
                // Keep whatever is on screen; flag it so the empty state
                // shows a retry instead of a silent "No Messages".
                setLoadError(true);
                setSettledAccountId(profile.id);
                return;
            }

            clearCutoffsRef.current = await loadClearCutoffs(profile.id);

            // Resolve partner names/types from profiles: when the expert
            // sent last, the message row only carries the expert's name.
            const partnerIds = Array.from(new Set(messagesData.map(msg =>
                msg.sender_id === profile.id ? msg.receiver_id : msg.sender_id)));
            const { data: profilesData, error: profilesError } =
                await fetchPublicProfilesByIds(partnerIds);
            if (profilesError) {
                logger.error('Error fetching partner profiles:', profilesError);
            } else {
                partnerProfilesRef.current = new Map(
                    profilesData.map(p => [p.id, { name: p.name, type: p.type, pic: p.profile_picture_index }]));
            }

            setLoadError(false);
            setSettledAccountId(profile.id);
            const decryptedMessages = await decryptMessageRows(messagesData, profile.id);
            setMessages(decryptedMessages);
            setGroupedConversations(groupMessagesBySender(decryptedMessages));
        } catch (error) {
            logger.error('Error loading messages:', error);
            setLoadError(true);
            if (profile) setSettledAccountId(profile.id);
        }
    };

    const handleSearch = async (termOverride?: string) => {
        const term = (termOverride ?? searchText).trim();
        if (term.length < 2) return;
        const checked = validateText(term, {
            label: 'Search', maxLength: INPUT_LIMITS.userIdSearch,
        });
        if (!checked.ok) {
            Alert.alert('Invalid search', checked.error);
            return;
        }

        if (searchInFlight.current) {
            // Latest term wins: queue it instead of dropping the search
            // the user actually finished typing.
            queuedSearchTerm.current = term;
            return;
        }
        searchInFlight.current = true;
        setIsSearching(true);
        try {
            logger.debug('Searching people');
            
            // Limited public columns only; search never matches email.
            const { data: searchResults, error } = await searchPublicProfiles(term);

            logger.debug('Search results:', searchResults?.length || 0);
            if (queuedSearchTerm.current && queuedSearchTerm.current !== term) return;

            if (error) {
                logger.error('Error searching users:', error);
                Alert.alert('Search Error', friendlyErrorMessage(error, 'Search could not be completed. Please try again.'));
                return;
            }

            if (searchResults && searchResults.length > 0) {
                // Convert search results to Student format
                const foundStudents: Student[] = searchResults
                    .filter(result => result.id !== profile?.id)
                    .map(result => ({
                        id: result.id,
                        name: result.name || 'Calm Space member',
                        type: result.type || undefined,
                        profile_picture_index: result.profile_picture_index,
                    }));

                logger.debug('Found users:', foundStudents);
                setStudents(foundStudents);
                setFilteredStudents(foundStudents);

            } else {
                // No results found
                setStudents([]);
                setFilteredStudents([]);

            }
        } catch (error: any) {
            if (queuedSearchTerm.current && queuedSearchTerm.current !== term) return;
            logger.error('Error during search:', error);
            if (error.message?.includes('network') || error.message?.includes('fetch') || error.message?.includes('Failed to fetch')) {
                Alert.alert('Network Error', 'Unable to search. Please check your internet connection and try again.');
            } else {
                Alert.alert('Search Error', friendlyErrorMessage(error, 'Search could not be completed. Please try again.'));
            }
        } finally {
            searchInFlight.current = false;
            const queued = queuedSearchTerm.current;
            queuedSearchTerm.current = null;
            if (queued && queued !== term && queued.length >= 2) {
                void handleSearch(queued);
            } else {
                setIsSearching(false);
            }
        }
    };

    const selectStudent = (student: Student) => {
        router.push({
            pathname: '/expert/expert-chat',
            params: { studentId: student.id }
        });
    };

    const senderTypeIcon = (type?: string | null) => {
        const t = (type ?? '').toUpperCase();
        if (t === 'EXPERT') return 'medkit-outline' as const;
        if (t === 'PEER' || t === 'PEER_LISTENER') return 'people-outline' as const;
        return 'chatbubbles-outline' as const;
    };

    // Student Messages jaisi hi row: photo, naam, role.
    const renderStudentItem = ({ item }: { item: Student; index: number }) => (
        <TouchableOpacity
            style={styles.messageItem}
            onPress={() => selectStudent(item)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Chat with ${item.name}`}
        >
            <View style={styles.messageHeader}>
                <View style={styles.profileContainer}>
                    <ChatAvatar name={item.name} pictureIndex={item.profile_picture_index} size={50} />
                    <View style={styles.senderTypeIndicator}>
                        <Ionicons name={senderTypeIcon(item.type)} size={13} color="#5B4BC4" />
                    </View>
                </View>
                <View style={styles.messageContent}>
                    <View style={styles.messageTop}>
                        <Text style={styles.senderName} numberOfLines={1}>{item.name}</Text>
                    </View>
                    <Text style={styles.senderTypeLabel}>{peopleRoleLabel(item.type)}</Text>
                </View>
            </View>
        </TouchableOpacity>
    );

    const formatTimestamp = (timestamp: string) => {
        const messageDate = new Date(timestamp);
        if (Number.isNaN(messageDate.getTime())) return '';
        const now = new Date();
        const diffInHours = Math.max(0, (now.getTime() - messageDate.getTime()) / (1000 * 60 * 60));

        if (diffInHours < 1) {
            const diffInMinutes = Math.floor(diffInHours * 60);
            return diffInMinutes < 1 ? 'now' : `${diffInMinutes}m ago`;
        } else if (diffInHours < 24) {
            return `${Math.floor(diffInHours)}h ago`;
        } else {
            return messageDate.toLocaleDateString();
        }
    };

    // Nickname isi device par rehta hai, student Messages wala tareeka.
    useEffect(() => {
        const owner = profile?.id;
        if (!owner || groupedConversations.length === 0) return;
        void (async () => {
            try {
                const ids = groupedConversations.map(c => c.sender_id);
                const entries = await AsyncStorage.multiGet(ids.map(id => chatAliasStorageKey(owner, id)));
                const aliasMap: { [participantId: string]: string } = {};
                entries.forEach((entry, index) => {
                    if (entry[1]) aliasMap[ids[index]] = entry[1];
                });
                setAliases(aliasMap);
            } catch {
                // Nickname na mile to asal naam hi dikhta hai.
            }
        })();
        // Sirf partner list badle tab dobara padho.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [profile?.id, groupedConversations.map(c => c.sender_id).join(',')]);

    const saveNickname = async (partnerId: string, nickname: string) => {
        const owner = profile?.id;
        if (!owner) return;
        try {
            const key = chatAliasStorageKey(owner, partnerId);
            if (nickname) await AsyncStorage.setItem(key, nickname);
            else await AsyncStorage.removeItem(key);
            setAliases(prev => {
                const next = { ...prev };
                if (nickname) next[partnerId] = nickname;
                else delete next[partnerId];
                return next;
            });
        } catch {
            Alert.alert('Error', 'Could not save the nickname. Please try again.');
        }
    };

    // Delete matlab is device se conversation hatana (clear-chat
    // cutoff). Dusre ke messages uske paas rehte hain, naya message
    // aane par chat wapas dikhti hai.
    const deleteConversations = (targets: { senderId: string; senderName: string }[], all: boolean, clear = false) => {
        if (targets.length === 0) return;
        const label = targets.length === 1
            ? `your conversation with ${targets[0].senderName}`
            : `${targets.length} conversations`;
        Alert.alert(clear ? 'Clear Chat' : all ? 'Delete All Chats' : 'Delete Chat',
            clear
                ? 'Hide existing messages on this device? The other person keeps their messages. History may return on other devices or after reinstalling.'
                : `Delete ${label} from this device? The other person keeps their messages. A new message will show the conversation again.`,
            [{ text: 'Cancel', style: 'cancel' },
             { text: clear ? 'Clear on this device' : all ? 'Delete All' : 'Delete', style: 'destructive', onPress: async () => {
                try {
                    if (!profile?.id) return;
                    const cutoff = Date.now();
                    for (const target of targets) {
                        await AsyncStorage.setItem(chatClearStorageKey(profile.id, target.senderId), String(cutoff));
                        clearCutoffsRef.current.set(target.senderId, cutoff);
                    }
                    const deletedIds = new Set(targets.map(t => t.senderId));
                    setGroupedConversations(prev => prev.filter(c => !deletedIds.has(c.sender_id)));
                    setSelectedIds([]);
                    setIsSelectMode(false);
                    if (clear) {
                        Alert.alert('Chat cleared', 'Previous messages are hidden on this device only.');
                    } else {
                        Alert.alert('Deleted', 'Conversation(s) deleted from this device.');
                    }
                } catch {
                    Alert.alert(clear ? 'Unable to clear chat' : 'Error',
                        clear ? 'Please try again.' : 'Could not delete the conversation(s). Please try again.');
                }
             }}]);
    };

    const pinStorageKey = (ownerId: string) => `chatPins:${ownerId}`;

    useEffect(() => {
        const owner = session?.user.id;
        if (!owner) { setPinnedIds([]); return; }
        void (async () => {
            try {
                const saved = await AsyncStorage.getItem(pinStorageKey(owner));
                const parsed = saved ? JSON.parse(saved) : [];
                if (Array.isArray(parsed)) {
                    setPinnedIds(parsed.filter(id => typeof id === 'string'));
                }
            } catch {
                // Pin na mile to koi chat pin nahi mani jayegi.
            }
        })();
    }, [session?.user.id]);

    const togglePin = async (partnerId: string) => {
        const owner = session?.user.id;
        if (!owner) return;
        // WhatsApp jaisi limit: sirf 3 chat pin ho sakti hain.
        if (!pinnedIds.includes(partnerId) && pinnedIds.length >= 3) {
            Alert.alert('Pin limit reached', 'You can pin up to 3 chats. Unpin one chat first to pin this chat.');
            return;
        }
        const next = pinnedIds.includes(partnerId)
            ? pinnedIds.filter(id => id !== partnerId)
            : [...pinnedIds, partnerId];
        setPinnedIds(next);
        try {
            await AsyncStorage.setItem(pinStorageKey(owner), JSON.stringify(next));
        } catch {
            // Save na ho to pin is baar ke liye hi rahega.
        }
    };

    // Block/Unblock chat ke andar wala hi hai.
    const toggleBlockContact = (partnerId: string, partnerName: string) => {
        if (blockedIds.has(partnerId)) {
            void unblock(partnerId).then((ok) => Alert.alert(
                ok ? 'User unblocked' : 'Unblock not fully saved',
                ok
                    ? 'You can send them messages again.'
                    : 'The unblock could not be saved to your account. It may only apply on this device; please try again later.',
            ));
        } else {
            promptBlock(partnerName, () => {
                void block(partnerId).then((ok) => Alert.alert(
                    ok ? 'User blocked' : 'Block not fully saved',
                    ok
                        ? 'You will not be able to send them new messages until you unblock them.'
                        : 'The block could not be saved to your account. It may only apply on this device; please try again later.',
                ));
            });
        }
    };

    // Koi Select/Delete button nahi dikhta: chat ko daba kar rakho
    // (long press) to wahi chat select ho jati hai aur upar Select
    // All + Delete wala box ban jata hai.
    const startSelecting = (partnerId: string) => {
        setIsSelectMode(true);
        setSelectedIds(prev => prev.includes(partnerId) ? prev : [...prev, partnerId]);
    };

    const stopSelecting = () => {
        setIsSelectMode(false);
        setSelectedIds([]);
    };

    const allIds = groupedConversations.map(c => c.sender_id);
    const allSelected = allIds.length > 0 && selectedIds.length === allIds.length;

    // Student Messages jaisi hi row: photo, naam + time, preview, role.
    const renderConversationItem = ({ item }: { item: GroupedConversation }) => {
        const displayName = aliases[item.sender_id] || item.sender_name;
        const isSelected = selectedIds.includes(item.sender_id);
        return (
        <TouchableOpacity
            style={[styles.messageItem, isSelected && { backgroundColor: '#EFE9FB' }]}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Chat with ${displayName}`}
            accessibilityState={isSelectMode ? { selected: isSelected } : undefined}
            accessibilityHint="Long press to select chats to delete"
            onLongPress={() => startSelecting(item.sender_id)}
            delayLongPress={350}
            onPress={() => {
                if (isSelectMode) {
                    setSelectedIds(prev => prev.includes(item.sender_id)
                        ? prev.filter(id => id !== item.sender_id)
                        : [...prev, item.sender_id]);
                    return;
                }
                router.push({
                    pathname: '/expert/expert-chat',
                    params: {
                        studentId: item.sender_id,
                        studentName: displayName,
                        expertReg: profile?.registration_number,
                        expertName: profile?.name,
                        expertId: profile?.id
                    }
                });
            }}
        >
            <View style={styles.messageHeader}>
                {isSelectMode && (
                    <View style={{
                        width: 24, height: 24, borderRadius: 12, marginRight: 12,
                        borderWidth: 2, borderColor: '#5B4BC4',
                        backgroundColor: isSelected ? '#5B4BC4' : 'transparent',
                        alignItems: 'center', justifyContent: 'center',
                    }}>
                        {isSelected && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                    </View>
                )}
                <View style={styles.profileContainer}>
                    <ChatAvatar name={displayName} pictureIndex={item.sender_profile_picture_index} size={50} />
                    <View style={styles.senderTypeIndicator}>
                        <Ionicons name={senderTypeIcon(item.sender_type)} size={13} color="#5B4BC4" />
                    </View>
                </View>
                <View style={styles.messageContent}>
                    <View style={styles.messageTop}>
                        <Text style={styles.senderName} numberOfLines={1}>{displayName}</Text>
                        <Text style={styles.timestamp}>{formatTimestamp(item.latest_timestamp)}</Text>
                    </View>
                    <Text style={styles.lastMessage} numberOfLines={2}>{item.latest_message}</Text>
                    {pinnedIds.includes(item.sender_id) && (
                        <Text style={styles.senderTypeLabel}>
                            <Ionicons name="pin" size={12} color="#5B4BC4" /> Pinned
                        </Text>
                    )}
                    <Text style={styles.senderTypeLabel}>{peopleRoleLabel(item.sender_type)}</Text>
                </View>
                {(item.unread_count ?? 0) > 0 && <View style={styles.unreadIndicator} />}
                {!isSelectMode && (
                    <TouchableOpacity
                        style={styles.deleteButton}
                        accessibilityRole="button"
                        accessibilityLabel={`Chat options for ${displayName}`}
                        onPress={() => setMenuTarget(item)}
                        activeOpacity={0.7}
                    >
                        <Ionicons name="ellipsis-vertical" size={20} color="#4B4560" />
                    </TouchableOpacity>
                )}
            </View>
        </TouchableOpacity>
        );
    };

    // One clean list like student Messages: search on top, chats below.
    // While searching, matching chats and new people share the same list.
    const searchTerm = searchText.trim().toLowerCase();
    const isSearchMode = searchTerm.length >= 2;
    // Pin ki hui chat hamesha upar, baaki naye message ke hisaab se.
    const pinnedFirst = [...groupedConversations].sort((a, b) =>
        Number(pinnedIds.includes(b.sender_id)) - Number(pinnedIds.includes(a.sender_id)));
    const visibleConversations = isSearchMode
        ? pinnedFirst.filter(c => (c.sender_name ?? '').toLowerCase().includes(searchTerm))
        : pinnedFirst;
    const conversationIds = new Set(groupedConversations.map(c => c.sender_id));
    type ConsultationRow =
        | { kind: 'chat'; key: string; conversation: GroupedConversation }
        | { kind: 'person'; key: string; student: Student; index: number };
    const rows: ConsultationRow[] = [
        ...visibleConversations.map(conversation => ({ kind: 'chat' as const, key: `chat-${conversation.sender_id}`, conversation })),
        ...(isSearchMode
            ? filteredStudents.filter(st => !conversationIds.has(st.id))
                .map((student, index) => ({ kind: 'person' as const, key: `person-${student.id}`, student, index }))
            : []),
    ];

    return (
        <KeyboardAvoidingView style={[styles.container, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
            {/* Header */}
            <View style={styles.header}>
                <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
                <View style={styles.headerTitleContainer}>
                    <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Consultations</Text>
                    <Text style={styles.headerSubtitle} numberOfLines={1}>Private chats{profile?.name ? ` with ${profile.name}` : ''}</Text>
                </View>
                <TouchableOpacity
                    onPress={() => searchInputRef.current?.focus()}
                    accessibilityRole="button"
                    accessibilityLabel="Start a new chat"
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: '#5B4BC4' }}>
                    <Ionicons name="create-outline" size={17} color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>New Chat</Text>
                </TouchableOpacity>
            </View>

            {/* Search on top, one clean list below (student Messages style) */}
            <View style={styles.searchContainer}>
                <View style={styles.searchBox}>
                    <Ionicons name="search" size={20} color="#7A68C8" style={styles.searchIcon} />
                    <TextInput
                        ref={searchInputRef}
                        style={styles.searchInput}
                        placeholder="Search a person to start a new chat..."
                        placeholderTextColor="#6E6A85"
                        value={searchText}
                        onChangeText={setSearchText}
                        maxLength={INPUT_LIMITS.userIdSearch}
                        returnKeyType="search"
                        autoCapitalize="none"
                        autoCorrect={false}
                        accessibilityLabel="Search people or conversations"
                    />
                    {searchText.length > 0 && (
                        <TouchableOpacity
                            onPress={() => { setSearchText(''); setStudents([]); setFilteredStudents([]); }}
                            accessibilityRole="button"
                            accessibilityLabel="Clear search"
                            style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                        >
                            <Ionicons name="close-circle" size={20} color="#6E6A85" />
                        </TouchableOpacity>
                    )}
                </View>
                {searchText.trim().length < 2 && (
                    <Text style={{ color: '#4B4560', fontSize: 13, marginTop: 8 }}>
                        Search by name or registration number to talk to someone new.
                    </Text>
                )}
                {isSearching && <Text style={styles.clearSearchText}>Searching...</Text>}
            </View>

            {/* Select box sirf long-press ke baad upar banta hai */}
            {isSelectMode && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20, paddingVertical: 12, alignItems: 'center' }}>
                    <TouchableOpacity
                        onPress={() => setSelectedIds(allSelected ? [] : allIds)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: allSelected }}
                        accessibilityLabel={allSelected ? 'Deselect all chats' : 'Select all chats'}
                        style={{
                            minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8,
                            paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20,
                            backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#E7E4FB',
                        }}
                    >
                        <View style={{
                            width: 24, height: 24, borderRadius: 12,
                            borderWidth: 2, borderColor: '#5B4BC4',
                            backgroundColor: allSelected ? '#5B4BC4' : 'transparent',
                            alignItems: 'center', justifyContent: 'center',
                        }}>
                            {allSelected && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                        </View>
                        <Text style={{ fontSize: 14, fontWeight: '600', color: '#4B4560' }}>Select All</Text>
                    </TouchableOpacity>
                    {selectedIds.length > 0 && (
                        <TouchableOpacity
                            onPress={() => deleteConversations(
                                groupedConversations
                                    .filter(c => selectedIds.includes(c.sender_id))
                                    .map(c => ({ senderId: c.sender_id, senderName: aliases[c.sender_id] || c.sender_name })),
                                allSelected,
                            )}
                            accessibilityRole="button"
                            accessibilityLabel={allSelected ? 'Delete all chats' : `Delete ${selectedIds.length} chats`}
                            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 24, backgroundColor: '#C2436B' }}
                        >
                            <Text style={{ fontSize: 14, fontWeight: '700', color: '#FFFFFF' }}>
                                {allSelected ? 'Delete All' : `Delete (${selectedIds.length})`}
                            </Text>
                        </TouchableOpacity>
                    )}
                    <TouchableOpacity
                        onPress={stopSelecting}
                        accessibilityRole="button"
                        accessibilityLabel="Cancel selecting chats"
                        style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 'auto' }}
                    >
                        <Ionicons name="close" size={20} color="#4B4560" />
                    </TouchableOpacity>
                </View>
            )}

            <View style={styles.messagesArea}>
                {rows.length === 0 ? (
                    resolveChatBodyState({
                        messageCount: 0,
                        initialLoadDone: settledAccountId === session?.user.id,
                        loadFailed: loadError,
                    }) === 'skeleton' && !isSearchMode ? (
                        <ChatLoadingSkeleton variant="inbox" />
                    ) : (
                        <View style={styles.emptyContainer}>
                            {loadError && !isSearchMode ? (
                                <>
                                    <Ionicons name="cloud-offline-outline" size={56} color="#D9CFF5" style={styles.emptyIcon} />
                                    <Text style={styles.emptyTitle}>Could not load chats</Text>
                                    <Text style={styles.emptyText}>Check your connection and try again.</Text>
                                    <TouchableOpacity
                                        style={[styles.searchButton, { marginTop: 16, marginLeft: 0 }]}
                                        onPress={() => void loadMessages()}
                                        accessibilityRole="button"
                                        accessibilityLabel="Retry loading conversations"
                                    >
                                        <Text style={styles.searchButtonText}>Retry</Text>
                                    </TouchableOpacity>
                                </>
                            ) : isSearchMode ? (
                                <>
                                    <Ionicons name="search-outline" size={56} color="#D9CFF5" style={styles.emptyIcon} />
                                    <Text style={styles.emptyTitle}>No results</Text>
                                    <Text style={styles.emptyText}>No one found for &quot;{searchText.trim()}&quot;.</Text>
                                </>
                            ) : (
                                <>
                                    <Ionicons name="chatbubbles-outline" size={56} color="#D9CFF5" style={styles.emptyIcon} />
                                    <Text style={styles.emptyTitle}>No chats yet</Text>
                                    <Text style={styles.emptyText}>Search above to start one.</Text>
                                </>
                            )}
                        </View>
                    )
                ) : (
                    <FlatList
                        data={rows}
                        renderItem={({ item }) => item.kind === 'chat'
                            ? renderConversationItem({ item: item.conversation })
                            : renderStudentItem({ item: item.student, index: item.index })}
                        keyExtractor={(item) => item.key}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                        initialNumToRender={12}
                        maxToRenderPerBatch={10}
                        windowSize={9}
                        removeClippedSubviews
                        style={styles.messagesList}
                    />
                )}
            </View>

            <View style={styles.footer}>
                <Text style={styles.footerText}>
                    {searchText
                        ? `${rows.length} conversation${rows.length === 1 ? '' : 's'} found`
                        : `${groupedConversations.length} active conversation${groupedConversations.length === 1 ? '' : 's'}`}
                </Text>
            </View>

            <PostMenuSheet
                visible={!!menuTarget}
                title={menuTarget ? (aliases[menuTarget.sender_id] || menuTarget.sender_name) : 'Chat options'}
                onClose={() => setMenuTarget(null)}
                actions={menuTarget ? [
                    {
                        key: 'pin',
                        label: pinnedIds.includes(menuTarget.sender_id) ? 'Unpin chat' : 'Pin chat',
                        icon: 'pin-outline',
                        onPress: () => void togglePin(menuTarget.sender_id),
                    },
                    {
                        key: 'nickname', label: 'Change Name', icon: 'create-outline',
                        onPress: () => setNicknameTarget(menuTarget),
                    },
                    {
                        key: 'clear', label: 'Clear Chat', icon: 'trash-outline', destructive: true,
                        onPress: () => deleteConversations(
                            [{ senderId: menuTarget.sender_id, senderName: aliases[menuTarget.sender_id] || menuTarget.sender_name }],
                            false, true,
                        ),
                    },
                    {
                        key: 'report', label: 'Report User', icon: 'flag-outline',
                        onPress: () => {
                            if (session?.user.id) {
                                promptReport({
                                    reporterId: session.user.id, targetType: 'user',
                                    targetId: menuTarget.sender_id, reportedUserId: menuTarget.sender_id,
                                });
                            }
                        },
                    },
                    {
                        key: 'block',
                        label: blockedIds.has(menuTarget.sender_id) ? 'Unblock User' : 'Block User',
                        icon: 'ban-outline', destructive: !blockedIds.has(menuTarget.sender_id),
                        onPress: () => toggleBlockContact(menuTarget.sender_id, aliases[menuTarget.sender_id] || menuTarget.sender_name),
                    },
                ] : []}
            />
            <ChatNicknameModal
                visible={!!nicknameTarget}
                initialNickname={nicknameTarget ? (aliases[nicknameTarget.sender_id] ?? '') : ''}
                onClose={() => setNicknameTarget(null)}
                onSave={(nickname) => {
                    if (nicknameTarget) void saveNickname(nicknameTarget.sender_id, nickname);
                }}
            />
            <ReportReasonHost />
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    header: {
        backgroundColor: 'transparent',
        paddingTop: HEADER_TOP_PADDING,
        paddingBottom: 20,
        paddingHorizontal: 20,
        elevation: 0,
        shadowColor: '#8B7AC8',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0,
        shadowRadius: 4,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    headerTitleContainer: {
        flex: 1,
        alignItems: 'center',
    },
    headerSubtitle: {
        color: '#4B4560',
        fontSize: 16,
        textAlign: 'center',
    },
    backButton: {
        minWidth: 44,
        minHeight: 44,
        justifyContent: 'center',
        backgroundColor: '#F7F0FE',
        paddingVertical: 8,
        paddingHorizontal: 20,
        borderRadius: 25,
        alignSelf: 'flex-start',
        marginBottom: 15,
    },
    backButtonText: {
        color: '#171233',
        fontSize: 16,
        fontWeight: 'bold',
    },
    headerTitle: {
        color: '#171233',
        fontSize: 24,
        fontWeight: 'bold',
        textAlign: 'center',
        marginBottom: 5,
    },
    searchContainer: {
        backgroundColor: 'transparent',
        paddingHorizontal: 20,
        paddingVertical: 15,
        borderBottomWidth: 1,
        borderBottomColor: '#E7E4FB',
    },
    searchTypeContainer: {
        flexDirection: 'row',
        marginBottom: 10,
        backgroundColor: '#EFE9FB',
        borderRadius: 24,
        padding: 4,
    },
    searchTypeButton: {
        flex: 1,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 24,
        alignItems: 'center',
    },
    activeSearchType: {
        backgroundColor: '#7A68C8',
    },
    searchTypeText: {
        fontSize: 12,
        fontWeight: 'bold',
        color: '#4B4560',
    },
    activeSearchTypeText: {
        color: '#FDF7FF',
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
    searchIcon: {
        marginRight: 10,
    },
    searchInput: {
        flex: 1,
        minWidth: 0,
        minHeight: 44,
        fontSize: 16,
        color: '#171233',
    },
    searchButton: {
        backgroundColor: '#7A68C8',
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 20,
        paddingVertical: 8,
        borderRadius: 24,
        marginLeft: 10,
    },
    searchButtonText: {
        color: '#FDF7FF',
        fontSize: 14,
        fontWeight: 'bold',
    },
    clearSearchButton: {
        alignSelf: 'center',
        marginTop: 2,
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 12,
    },
    clearSearchText: {
        color: '#4B4560',
        fontSize: 14,
        fontWeight: 'bold',
    },
    messagesArea: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    messagesList: {
        flex: 1,
    },
    messageItem: {
        backgroundColor: '#F7F0FE',
        borderBottomWidth: 1,
        borderBottomColor: '#E7E4FB',
        paddingHorizontal: 20,
        paddingVertical: 15,
    },
    profileContainer: {
        position: 'relative',
        marginRight: 15,
    },
    messageContent: {
        flex: 1,
        minWidth: 0,
    },
    messageTop: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 5,
    },
    senderTypeIndicator: {
        position: 'absolute',
        bottom: -2,
        right: -2,
        backgroundColor: '#F7F0FE',
        borderRadius: 20,
        padding: 2,
        borderWidth: 1,
        borderColor: '#EFE9FB',
    },
    senderTypeIcon: {
        fontSize: 12,
    },
    senderTypeLabel: {
        fontSize: 12,
        color: '#4B4560',
        fontWeight: '600',
        marginTop: 4,
    },
    lastMessage: {
        fontSize: 14,
        color: '#4B4560',
        lineHeight: 20,
    },
    unreadIndicator: {
        width: 8,
        height: 8,
        backgroundColor: '#D86B6B',
        borderRadius: 4,
        marginLeft: 10,
    },
    footer: {
        backgroundColor: 'transparent',
        paddingVertical: 10,
        paddingHorizontal: 20,
        borderTopWidth: 1,
        borderTopColor: '#EFE9FB',
    },
    footerText: {
        fontSize: 14,
        color: '#4B4560',
        textAlign: 'center',
    },
    expertMessage: {
        backgroundColor: '#EFE9FB',
        alignSelf: 'flex-end',
        borderBottomRightRadius: 5,
    },
    studentMessage: {
        backgroundColor: '#F7F0FE',
        alignSelf: 'flex-start',
        borderBottomLeftRadius: 5,
    },
    messageHeader: {
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    senderName: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#171233',
        flex: 1,
        marginRight: 8,
    },
    timestamp: {
        fontSize: 12,
        color: '#4B4560',
    },
    messageText: {
        fontSize: 16,
        color: '#171233',
        lineHeight: 22,
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 40,
    },
    emptyIcon: {
        marginBottom: 16,
    },
    emptyTitle: {
        fontSize: 20,
        fontWeight: 'bold',
        color: '#171233',
        marginBottom: 10,
        textAlign: 'center',
    },
    emptyText: {
        fontSize: 16,
        color: '#4B4560',
        textAlign: 'center',
        lineHeight: 24,
    },
    inputContainer: {
        flexDirection: 'row',
        backgroundColor: 'transparent',
        paddingHorizontal: 20,
        paddingVertical: 15,
        borderTopWidth: 1,
        borderTopColor: '#EFE9FB',
        alignItems: 'flex-end',
    },
    messageInput: {
        flex: 1,
        borderWidth: 1,
        borderColor: '#EFE9FB',
        borderRadius: 24,
        paddingHorizontal: 15,
        paddingVertical: 10,
        fontSize: 16,
        maxHeight: 100,
        backgroundColor: '#F7F0FE',
    },
    sendButton: {
        backgroundColor: '#7A68C8',
        paddingHorizontal: 20,
        paddingVertical: 12,
        borderRadius: 24,
        marginLeft: 10,
    },
    sendButtonText: {
        color: '#FDF7FF',
        fontSize: 16,
        fontWeight: 'bold',
    },
    studentItem: {
        backgroundColor: '#F7F0FE',
        borderBottomWidth: 1,
        borderBottomColor: '#E7E4FB',
        paddingHorizontal: 20,
        paddingVertical: 15,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    studentInfo: {
        flex: 1,
    },
    studentName: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#171233',
        marginBottom: 4,
    },
    userTypeBadge: {
        fontSize: 12,
        fontWeight: 'normal',
        color: '#4B4560',
        fontStyle: 'italic',
    },
    studentDetails: {
        fontSize: 14,
        color: '#4B4560',
        marginBottom: 2,
    },
    selectButton: {
        backgroundColor: '#7A68C8',
        color: '#FDF7FF',
        fontSize: 14,
        fontWeight: 'bold',
        paddingHorizontal: 15,
        paddingVertical: 8,
        borderRadius: 24,
        textAlign: 'center',
        overflow: 'hidden',
    },
    // New User Card Styles
    resultsContainer: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    resultsHeader: {
        backgroundColor: 'transparent',
        paddingHorizontal: 20,
        paddingVertical: 12,
    },
    resultsCount: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#171233',
        marginBottom: 4,
    },
    userListContainer: {
        paddingHorizontal: 15,
        paddingVertical: 10,
    },
    userCard: {
        backgroundColor: '#F7F0FE',
        borderRadius: 24,
        marginBottom: 12,
        elevation: 2,
        shadowColor: '#8B7AC8',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 6,
        borderWidth: 1,
        borderColor: '#E7E4FB',
        overflow: 'hidden',
    },
    userCardSeparator: {
        height: 4,
    },
    userCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 15,
        paddingTop: 15,
        paddingBottom: 10,
        backgroundColor: '#EFE9FB',
        borderBottomWidth: 1,
        borderBottomColor: '#E7E4FB',
    },
    userIconContainer: {
        width: 50,
        height: 50,
        borderRadius: 25,
        backgroundColor: '#7A68C8',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
        elevation: 2,
        shadowColor: '#8B7AC8',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.12,
        shadowRadius: 2,
    },
    userIcon: {
        fontSize: 28,
    },
    userPhoto: { width: 50, height: 50, borderRadius: 25, marginRight: 12, borderWidth: 2, borderColor: '#D9CFF5' },
    userCardInfo: {
        flex: 1,
    },
    userName: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#171233',
        marginBottom: 6,
    },
    userTypeBadgeContainer: {
        alignSelf: 'flex-start',
    },
    userTypeBadgeNew: {
        fontSize: 11,
        fontWeight: 'bold',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 20,
        overflow: 'hidden',
    },
    studentBadge: {
        backgroundColor: '#E7E4FB',
        color: '#5B4BC4',
    },
    peerBadge: {
        backgroundColor: '#FBDCE6',
        color: '#9D174D',
    },
    userCardBody: {
        paddingHorizontal: 15,
        paddingVertical: 12,
        backgroundColor: '#F7F0FE',
    },
    userDetailRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 8,
        paddingVertical: 4,
    },
    userDetailLabel: {
        fontSize: 13,
        fontWeight: '600',
        color: '#4B4560',
        flexBasis: 110,
        flexShrink: 1,
    },
    userDetailValue: {
        fontSize: 13,
        color: '#4B4560',
        flex: 1,
        fontWeight: '500',
    },
    userCardFooter: {
        backgroundColor: '#F1E7FA',
        paddingHorizontal: 15,
        paddingVertical: 10,
        borderTopWidth: 1,
        borderTopColor: '#E7E4FB',
    },
    chatButtonContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#7A68C8',
        paddingVertical: 10,
        borderRadius: 16,
    },
    chatButtonText: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: 'bold',
        marginLeft: 8,
    },
    emptySubtext: {
        fontSize: 14,
        color: '#4B4560',
        textAlign: 'center',
        marginTop: 10,
        fontStyle: 'italic',
    },
    searchHint: {
        fontSize: 13,
        color: '#4B4560',
        marginBottom: 4,
    },
    // Tab Styles
    tabContainer: {
        flexDirection: 'row',
        backgroundColor: 'transparent',
        borderBottomWidth: 1,
        borderBottomColor: '#EFE9FB',
    },
    tabButton: {
        flex: 1,
        minHeight: 44,
        justifyContent: 'center',
        paddingVertical: 15,
        paddingHorizontal: 10,
        borderBottomWidth: 2,
        borderBottomColor: 'transparent',
    },
    activeTab: {
        borderBottomColor: '#7A68C8',
    },
    tabText: {
        fontSize: 14,
        fontWeight: 'bold',
        textAlign: 'center',
        color: '#4B4560',
    },
    activeTabText: {
        color: '#4B4560',
    },
    // Message List Item Styles
    messageListItem: {
        flex: 1,
        minWidth: 0,
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    messageListHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 4,
    },
    messageInfo: {
        flex: 1,
        minWidth: 0,
        marginRight: 8,
    },
    messageSender: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#171233',
        marginBottom: 2,
    },
    messageTime: {
        fontSize: 12,
        color: '#4B4560',
    },
    messagePreview: {
        fontSize: 14,
        color: '#4B4560',
        lineHeight: 20,
    },
    messageId: {
        fontSize: 12,
        color: '#4B4560',
        fontStyle: 'italic',
    },
    conversationItemWrapper: {
        flexDirection: 'row',
        alignItems: 'stretch',
        backgroundColor: '#F7F0FE',
        borderWidth: 1,
        borderColor: '#E7E4FB',
        borderRadius: 24,
        marginBottom: 12,
        overflow: 'hidden',
    },
    deleteButton: {
        minWidth: 44,
        minHeight: 44,
        justifyContent: 'center',
        alignItems: 'center',
        marginLeft: 4,
    },
});