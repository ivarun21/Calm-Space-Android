import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Image, KeyboardAvoidingView, Platform, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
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
import { profilePics } from '@/constants/ProfilePhotos';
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


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

interface Student {
    id: string; // uuid
    name: string;
    type?: string;
    profile_picture_index?: number | null;
}


export default function ConsultationPage() {
    const router = useRouter();

    const { session } = useAuth();
    const { data: profile } = useProfile(session?.user.id);

    const [searchText, setSearchText] = useState('');
    const [students, setStudents] = useState<Student[]>([]);
    const [filteredStudents, setFilteredStudents] = useState<Student[]>([]);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [groupedConversations, setGroupedConversations] = useState<GroupedConversation[]>([]);
    const [activeTab, setActiveTab] = useState<'students' | 'messages'>('messages'); // Default to messages
    const [isSearching, setIsSearching] = useState(false);
    const searchInFlight = useRef(false);
    const notifiedMessageIds = useRef(new Set<string>());
    const { blockedIds } = useBlockedUsers(session?.user.id ?? null);
    const blockedIdsRef = useRef(blockedIds);
    blockedIdsRef.current = blockedIds;
    const [loadError, setLoadError] = useState(false);
    // Pehla load pura hone tak "No Messages" nahi: skeleton.
    const [settledAccountId, setSettledAccountId] = useState<string | null>(null);
    // Hide cutoffs / partner profiles from the last load, so realtime
    // regrouping applies the same filters and names as loadMessages.
    const clearCutoffsRef = useRef(new Map<string, number>());
    const partnerProfilesRef = useRef(new Map<string, { name: string | null; type: string | null }>());

    // Reload on focus so returning from a chat refreshes previews.
    useFocusEffect(
        useCallback(() => {
            if (profile?.id) void loadMessages();
            // loadMessages reads the current profile; reload when it arrives.
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [profile?.id])
    );

    // Blocked users' conversations stay hidden, even if the block list
    // arrives after the messages did.
    useEffect(() => {
        setGroupedConversations(prev => prev.filter(c => !blockedIds.has(c.sender_id)));
    }, [blockedIds]);


    // Search people as the expert types (name or registration number).
    useEffect(() => {
        if (activeTab !== 'students' || searchText.trim().length < 2) return;
        const timer = setTimeout(() => { void handleSearch(searchText); }, 300);
        return () => clearTimeout(timer);
        // handleSearch reads the latest term passed to it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchText, activeTab]);

    // Set up real-time subscription for new messages
    useEffect(() => {
        if (!profile) return;

        const channel = supabase
            .channel(`expert_messages_${profile.id}`)
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'messages',
                    filter: `receiver_id=eq.${profile.id}`,
                },
                (payload: any) => {
                    logger.debug('New message received');
                    const newMessage = payload.new as ChatMessage;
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
                (payload: any) => {
                    logger.debug('Message updated');
                    const updatedMessage = payload.new as ChatMessage;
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
            return !blockedIdsRef.current.has(partnerId) &&
                isMessageVisibleAfterClear(message, clearCutoffsRef.current.get(partnerId) ?? null);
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
                    is_read: message.is_read
                };
            } else {
                const currentTimestamp = new Date(message.created_at);
                const latestTimestamp = new Date(acc[partnerId].latest_timestamp);

                if (currentTimestamp > latestTimestamp) {
                    acc[partnerId].latest_message = message.message;
                    acc[partnerId].latest_timestamp = message.created_at;
                    acc[partnerId].is_read = message.is_read;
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
                    profilesData.map(p => [p.id, { name: p.name, type: p.type }]));
            }

            setLoadError(false);
            setSettledAccountId(profile.id);
            setMessages(messagesData);
            setGroupedConversations(groupMessagesBySender(messagesData));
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

        if (searchInFlight.current) return;
        searchInFlight.current = true;
        setIsSearching(true);
        try {
            logger.debug('Searching people');
            
            // Limited public columns only; search never matches email.
            const { data: searchResults, error } = await searchPublicProfiles(term);

            logger.debug('🔍 Search results:', searchResults?.length || 0);

            if (error) {
                logger.error('❌ Error searching users:', error);
                Alert.alert('Search Error', friendlyErrorMessage(error, 'Search could not be completed. Please try again.'));
                return;
            }

            if (searchResults && searchResults.length > 0) {
                // Convert search results to Student format
                const foundStudents: Student[] = searchResults
                    .filter(result => result.id !== profile?.id && !blockedIds.has(result.id))
                    .map(result => ({
                        id: result.id,
                        name: result.name || 'Calm Space member',
                        type: result.type || undefined,
                        profile_picture_index: result.profile_picture_index,
                    }));

                logger.debug('✅ Found users:', foundStudents);
                setStudents(foundStudents);
                setFilteredStudents(foundStudents);

            } else {
                // No results found
                setStudents([]);
                setFilteredStudents([]);

            }
        } catch (error: any) {
            logger.error('❌ Error during search:', error);
            if (error.message?.includes('network') || error.message?.includes('fetch') || error.message?.includes('Failed to fetch')) {
                Alert.alert('Network Error', 'Unable to search. Please check your internet connection and try again.');
            } else {
                Alert.alert('Search Error', friendlyErrorMessage(error, 'Search could not be completed. Please try again.'));
            }
        } finally {
            searchInFlight.current = false;
            setIsSearching(false);
        }
    };

    const selectStudent = (student: Student) => {
        router.push({
            pathname: '/expert/expert-chat',
            params: { studentId: student.id }
        });
    };

    const renderStudentItem = ({ item, index }: { item: Student; index: number }) => (
        <TouchableOpacity
            style={styles.userCard}
            onPress={() => selectStudent(item)}
            activeOpacity={0.7}
        >
            <View style={styles.userCardHeader}>
                <Image
                    source={profilePics[typeof item.profile_picture_index === 'number' && item.profile_picture_index >= 0 && item.profile_picture_index < profilePics.length ? item.profile_picture_index : index % profilePics.length]}
                    style={styles.userPhoto}
                />
                <View style={styles.userCardInfo}>
                    <Text style={styles.userName} numberOfLines={1}>{item.name}</Text>
                    <View style={styles.userTypeBadgeContainer}>
                        <Text style={[
                            styles.userTypeBadgeNew, 
                            item.type === 'PEER_LISTENER' ? styles.peerBadge : styles.studentBadge
                        ]}>
                            {peopleRoleLabel(item.type)}
                        </Text>
                    </View>
                </View>
            </View>
            <View style={styles.userCardFooter}>
                <View style={styles.chatButtonContainer}>
                    <Text style={styles.chatButtonText}>💬 Start Chat</Text>
                    <Text style={styles.chatButtonArrow}>→</Text>
                </View>
            </View>
        </TouchableOpacity>
    );

    const formatTimestamp = (timestamp: string) => {
        const messageDate = new Date(timestamp);
        const now = new Date();
        const diffInHours = (now.getTime() - messageDate.getTime()) / (1000 * 60 * 60);

        if (diffInHours < 1) {
            const diffInMinutes = Math.floor(diffInHours * 60);
            return `${diffInMinutes}m ago`;
        } else if (diffInHours < 24) {
            return `${Math.floor(diffInHours)}h ago`;
        } else {
            return messageDate.toLocaleDateString();
        }
    };

    const deleteConversation = async (senderId: string, senderName: string) => {
        Alert.alert('Hide Conversation',
            `Hide conversation with ${senderName} on this device? The other person keeps their messages.`,
            [{ text: 'Cancel', style: 'cancel' },
             { text: 'Hide', style: 'destructive', onPress: async () => {
                try {
                    if (!profile?.id) return;
                    const cutoff = Date.now();
                    await AsyncStorage.setItem(chatClearStorageKey(profile.id, senderId), String(cutoff));
                    clearCutoffsRef.current.set(senderId, cutoff);
                    setGroupedConversations(prev => prev.filter(c => c.sender_id !== senderId));
                    Alert.alert('Hidden', 'Conversation hidden on this device.');
                } catch { Alert.alert('Error', 'Could not hide the conversation.'); }
             }}]);
    };

    const renderConversationItem = ({ item }: { item: GroupedConversation }) => (
        <View style={styles.conversationItemWrapper}>
            <TouchableOpacity
                style={styles.messageListItem}
                onPress={() => {
                    // Navigate to chat with the student
                    router.push({
                        pathname: '/expert/expert-chat',
                        params: {
                            studentId: item.sender_id,
                            studentName: item.sender_name,
                            expertReg: profile?.registration_number,
                            expertName: profile?.name, 
                            expertId: profile?.id
                        }
                    });
                }}
            >
                <View style={styles.messageListHeader}>
                    <View style={styles.messageInfo}>
                        <Text style={styles.messageSender} numberOfLines={1}>
                            👨‍🎓 {item.sender_name}
                        </Text>
                        <Text style={styles.messageTime}>
                            {formatTimestamp(item.latest_timestamp)}
                        </Text>
                    </View>
                    <View style={styles.messageActions}>
                        <Text style={styles.messageCount}>
                            {item.message_count > 1 ? `${item.message_count} msgs` : '1 msg'}
                        </Text>
                        <Text style={styles.messageType}>
                            {item.sender_type === 'STUDENT' ? '💬' : '👥'}
                        </Text>
                    </View>
                </View>
                <Text style={styles.messagePreview} numberOfLines={2}>
                    {item.latest_message}
                </Text>
            </TouchableOpacity>
            <TouchableOpacity
                style={styles.deleteButton}
                accessibilityRole="button"
                accessibilityLabel={`Delete conversation with ${item.sender_name}`}
                onPress={(e) => {
                    deleteConversation(item.sender_id, item.sender_name);
                }}
                activeOpacity={0.7}
            >
                <Ionicons name="trash-outline" size={20} color="#CA3838" />
            </TouchableOpacity>
        </View>
    );

    return (
        <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            {/* Header */}
            <View style={styles.header}>
                <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
                <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Consultation</Text>
                <Text style={styles.headerSubtitle}>
                    {activeTab === 'messages' ? 'Recent messages' : 'Search anyone by name or registration number'}
                </Text>
            </View>

            {/* Tab Navigation */}
            <View style={styles.tabContainer}>
                <TouchableOpacity
                    style={[styles.tabButton, activeTab === 'messages' && styles.activeTab]}
                    onPress={() => setActiveTab('messages')}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: activeTab === 'messages' }}
                >
                    <Text style={[styles.tabText, activeTab === 'messages' && styles.activeTabText]}>
                         Conversations ({groupedConversations.length})
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={[styles.tabButton, activeTab === 'students' && styles.activeTab]}
                    onPress={() => setActiveTab('students')}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: activeTab === 'students' }}
                >
                    <Text style={[styles.tabText, activeTab === 'students' && styles.activeTabText]}>
                        🔍 People ({students.length})
                    </Text>
                </TouchableOpacity>
            </View>

            {/* Search Section - Only show for students tab */}
            {activeTab === 'students' && (
                <View style={styles.searchContainer}>
                    <View style={styles.searchBox}>
                        <Text style={styles.searchIcon}>🔍</Text>
                        <TextInput
                            style={styles.searchInput}
                            placeholder="Search name or registration number"
                            placeholderTextColor="#999"
                            value={searchText}
                            onChangeText={setSearchText}
                            maxLength={INPUT_LIMITS.userIdSearch}
                            returnKeyType="search"
                            onSubmitEditing={() => { void handleSearch(); }}
                            accessibilityLabel="Search people by name or registration number"
                          />
                        <TouchableOpacity
                            style={[styles.searchButton, isSearching && { opacity: 0.6 }]}
                            onPress={() => { void handleSearch(); }}
                            disabled={isSearching}
                            accessibilityState={{ disabled: isSearching, busy: isSearching }}
                        >
                            <Text style={styles.searchButtonText} numberOfLines={1}>{isSearching ? 'Searching...' : 'Search'}</Text>
                        </TouchableOpacity>
                    </View>
                    {searchText.length > 0 && (
                        <TouchableOpacity
                            onPress={() => {
                                setSearchText('');
                                setStudents([]);
                                setFilteredStudents([]);
                            }}
                            style={styles.clearSearchButton}
                        >
                            <Text style={styles.clearSearchText}>Clear Search</Text>
                        </TouchableOpacity>
                    )}
                </View>
            )}

            {/* Main Content Area */}
            <View style={styles.messagesArea}>
                {activeTab === 'messages' ? (
                    // Messages Tab
                    groupedConversations.length === 0 ? (
                      resolveChatBodyState({
                        messageCount: 0,
                        initialLoadDone: settledAccountId === session?.user.id,
                        loadFailed: loadError,
                      }) === 'skeleton' ? (
                        <ChatLoadingSkeleton variant="inbox" />
                      ) : (
                        <View style={styles.emptyContainer}>
                            {loadError ? (
                                <>
                                    <Text style={styles.emptyIcon}>📡</Text>
                                    <Text style={styles.emptyTitle}>Could Not Load Conversations</Text>
                                    <Text style={styles.emptyText}>
                                        Check your connection and try again.
                                    </Text>
                                    <TouchableOpacity
                                        style={[styles.searchButton, { marginTop: 16, marginLeft: 0 }]}
                                        onPress={() => void loadMessages()}
                                        accessibilityRole="button"
                                        accessibilityLabel="Retry loading conversations"
                                    >
                                        <Text style={styles.searchButtonText}>Retry</Text>
                                    </TouchableOpacity>
                                </>
                            ) : (
                                <>
                                    <Text style={styles.emptyIcon}>📧</Text>
                                    <Text style={styles.emptyTitle}>No Messages</Text>
                                    <Text style={styles.emptyText}>
                                        No messages yet. Search people to start a conversation.
                                    </Text>
                                </>
                            )}
                        </View>
                      )
                    ) : (
                        <FlatList
                            data={groupedConversations}
                            renderItem={renderConversationItem}
                            keyExtractor={(item) => item.sender_id}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            style={styles.messagesList}
                        />
                    )
                ) : (
                    // Students Tab
                    filteredStudents.length === 0 ? (
                        <View style={styles.emptyContainer}>
                            {searchText.length > 0 ? (
                                <>
                                    <Text style={styles.emptyIcon}>🔍</Text>
                                    <Text style={styles.emptyTitle}>No Users Found</Text>
                                    <Text style={styles.emptyText}>
                                        No user found matching &quot;{searchText}&quot;
                                    </Text>
                                    <Text style={styles.emptySubtext}>
                                        Try searching with different keywords or check the search type filter.
                                    </Text>
                                </>
                            ) : (
                                <>
                                    <Text style={styles.emptyIcon}>👨‍🎓</Text>
                                    <Text style={styles.emptyText}>
                                        Search by name or registration number to message anyone.
                                    </Text>
                                </>
                            )}
                        </View>
                    ) : (
                        <View style={styles.resultsContainer}>
                            <View style={styles.resultsHeader}>
                                <Text style={styles.resultsCount}>
                                    Found {filteredStudents.length} user{filteredStudents.length !== 1 ? 's' : ''}
                                </Text>

                            </View>
                            <FlatList
                                data={filteredStudents}
                                renderItem={renderStudentItem}
                                keyExtractor={(item) => item.id}
                                keyboardShouldPersistTaps="handled"
                                showsVerticalScrollIndicator={false}
                                contentContainerStyle={styles.userListContainer}
                                ItemSeparatorComponent={() => <View style={styles.userCardSeparator} />}
                            />
                        </View>
                    )
                )}
            </View>

            {/* Footer */}
            <View style={styles.footer}>
                <Text style={styles.footerText}>
                    {activeTab === 'messages'
                        ? `${messages.length} message${messages.length !== 1 ? 's' : ''}`
                        : searchText
                            ? `${filteredStudents.length} user${filteredStudents.length !== 1 ? 's' : ''} found`
                            : `Search people to start chatting`
                    }
                </Text>
            </View>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#FBF8FE',
    },
    header: {
        backgroundColor: '#8A72D6',
        paddingTop: HEADER_TOP_PADDING,
        paddingBottom: 20,
        paddingHorizontal: 20,
        elevation: 4,
        shadowColor: '#C3A6E8',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.2,
        shadowRadius: 4,
    },
    backButton: {
        minWidth: 44,
        minHeight: 44,
        justifyContent: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.2)',
        paddingVertical: 8,
        paddingHorizontal: 20,
        borderRadius: 25,
        alignSelf: 'flex-start',
        marginBottom: 15,
    },
    backButtonText: {
        color: '#FBF8FE',
        fontSize: 16,
        fontWeight: 'bold',
    },
    headerTitle: {
        color: '#FBF8FE',
        fontSize: 24,
        fontWeight: 'bold',
        textAlign: 'center',
        marginBottom: 5,
    },
    headerSubtitle: {
        color: '#E2D5F0',
        fontSize: 16,
        textAlign: 'center',
    },
    searchContainer: {
        backgroundColor: '#FBF8FE',
        paddingHorizontal: 20,
        paddingVertical: 15,
        borderBottomWidth: 1,
        borderBottomColor: '#FBF8FE',
    },
    searchTypeContainer: {
        flexDirection: 'row',
        marginBottom: 10,
        backgroundColor: '#FBF8FE',
        borderRadius: 20,
        padding: 4,
    },
    searchTypeButton: {
        flex: 1,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 16,
        alignItems: 'center',
    },
    activeSearchType: {
        backgroundColor: '#8A72D6',
    },
    searchTypeText: {
        fontSize: 12,
        fontWeight: 'bold',
        color: '#666',
    },
    activeSearchTypeText: {
        color: '#FBF8FE',
    },
    searchBox: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#FBF8FE',
        borderRadius: 25,
        paddingHorizontal: 15,
        paddingVertical: 4,
        borderWidth: 1,
        borderColor: '#E6DEF2',
    },
    searchIcon: {
        fontSize: 18,
        marginRight: 10,
        color: '#666',
    },
    searchInput: {
        flex: 1,
        minWidth: 0,
        minHeight: 44,
        fontSize: 16,
        color: '#35215E',
    },
    searchButton: {
        backgroundColor: '#8A72D6',
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 20,
        paddingVertical: 8,
        borderRadius: 20,
        marginLeft: 10,
    },
    searchButtonText: {
        color: '#FBF8FE',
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
        color: '#8A72D6',
        fontSize: 14,
        fontWeight: 'bold',
    },
    messagesArea: {
        flex: 1,
        backgroundColor: '#FBF8FE',
    },
    messagesList: {
        flex: 1,
        paddingHorizontal: 20,
    },
    messageItem: {
        marginVertical: 8,
        padding: 15,
        borderRadius: 15,
        maxWidth: '80%',
    },
    expertMessage: {
        backgroundColor: '#F3ECFB',
        alignSelf: 'flex-end',
        borderBottomRightRadius: 5,
    },
    studentMessage: {
        backgroundColor: '#F5FAF0',
        alignSelf: 'flex-start',
        borderBottomLeftRadius: 5,
    },
    messageHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 5,
    },
    senderName: {
        fontSize: 14,
        fontWeight: 'bold',
        color: '#35215E',
    },
    timestamp: {
        fontSize: 12,
        color: '#999',
    },
    messageText: {
        fontSize: 16,
        color: '#35215E',
        lineHeight: 22,
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 40,
    },
    emptyIcon: {
        fontSize: 64,
        marginBottom: 20,
    },
    emptyTitle: {
        fontSize: 20,
        fontWeight: 'bold',
        color: '#35215E',
        marginBottom: 10,
        textAlign: 'center',
    },
    emptyText: {
        fontSize: 16,
        color: '#666',
        textAlign: 'center',
        lineHeight: 24,
    },
    inputContainer: {
        flexDirection: 'row',
        backgroundColor: '#FBF8FE',
        paddingHorizontal: 20,
        paddingVertical: 15,
        borderTopWidth: 1,
        borderTopColor: '#E6DEF2',
        alignItems: 'flex-end',
    },
    messageInput: {
        flex: 1,
        borderWidth: 1,
        borderColor: '#E6DEF2',
        borderRadius: 20,
        paddingHorizontal: 15,
        paddingVertical: 10,
        fontSize: 16,
        maxHeight: 100,
        backgroundColor: '#FBF8FE',
    },
    sendButton: {
        backgroundColor: '#8A72D6',
        paddingHorizontal: 20,
        paddingVertical: 12,
        borderRadius: 20,
        marginLeft: 10,
    },
    sendButtonText: {
        color: '#FBF8FE',
        fontSize: 16,
        fontWeight: 'bold',
    },
    footer: {
        backgroundColor: '#FBF8FE',
        paddingVertical: 10,
        paddingHorizontal: 20,
        borderTopWidth: 1,
        borderTopColor: '#E6DEF2',
    },
    footerText: {
        fontSize: 14,
        color: '#999',
        textAlign: 'center',
    },
    studentItem: {
        backgroundColor: '#FBF8FE',
        borderBottomWidth: 1,
        borderBottomColor: '#FBF8FE',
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
        color: '#35215E',
        marginBottom: 4,
    },
    userTypeBadge: {
        fontSize: 12,
        fontWeight: 'normal',
        color: '#8A72D6',
        fontStyle: 'italic',
    },
    studentDetails: {
        fontSize: 14,
        color: '#666',
        marginBottom: 2,
    },
    selectButton: {
        backgroundColor: '#8A72D6',
        color: '#FBF8FE',
        fontSize: 14,
        fontWeight: 'bold',
        paddingHorizontal: 15,
        paddingVertical: 8,
        borderRadius: 20,
        textAlign: 'center',
        overflow: 'hidden',
    },
    // New User Card Styles
    resultsContainer: {
        flex: 1,
        backgroundColor: '#FBF8FE',
    },
    resultsHeader: {
        backgroundColor: '#8A72D6',
        paddingHorizontal: 20,
        paddingVertical: 12,
    },
    resultsCount: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#FBF8FE',
        marginBottom: 4,
    },
    userListContainer: {
        paddingHorizontal: 15,
        paddingVertical: 10,
    },
    userCard: {
        backgroundColor: '#FBF8FE',
        borderRadius: 12,
        marginVertical: 6,
        elevation: 3,
        shadowColor: '#8A72D6',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        borderLeftWidth: 4,
        borderLeftColor: '#8A72D6',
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
        backgroundColor: '#F6F0F9',
        borderBottomWidth: 1,
        borderBottomColor: '#E2D5F0',
    },
    userIconContainer: {
        width: 50,
        height: 50,
        borderRadius: 25,
        backgroundColor: '#8A72D6',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
        elevation: 2,
        shadowColor: '#C3A6E8',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.2,
        shadowRadius: 2,
    },
    userIcon: {
        fontSize: 28,
    },
    userPhoto: { width: 50, height: 50, borderRadius: 25, marginRight: 12, borderWidth: 2, borderColor: '#C3A6E8' },
    userCardInfo: {
        flex: 1,
    },
    userName: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#35215E',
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
        borderRadius: 12,
        overflow: 'hidden',
    },
    studentBadge: {
        backgroundColor: '#E2D5F0',
        color: '#7452C2',
    },
    peerBadge: {
        backgroundColor: '#C3A6E8',
        color: '#7452C2',
    },
    userCardBody: {
        paddingHorizontal: 15,
        paddingVertical: 12,
        backgroundColor: '#FBF8FE',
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
        color: '#8A72D6',
        flexBasis: 110,
        flexShrink: 1,
    },
    userDetailValue: {
        fontSize: 13,
        color: '#555',
        flex: 1,
        fontWeight: '500',
    },
    userCardFooter: {
        backgroundColor: '#F7F2FC',
        paddingHorizontal: 15,
        paddingVertical: 10,
        borderTopWidth: 1,
        borderTopColor: '#E2D5F0',
    },
    chatButtonContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#8A72D6',
        paddingVertical: 10,
        borderRadius: 8,
    },
    chatButtonText: {
        color: '#FBF8FE',
        fontSize: 15,
        fontWeight: 'bold',
        marginRight: 8,
    },
    chatButtonArrow: {
        color: '#FBF8FE',
        fontSize: 18,
        fontWeight: 'bold',
    },
    emptySubtext: {
        fontSize: 14,
        color: '#999',
        textAlign: 'center',
        marginTop: 10,
        fontStyle: 'italic',
    },
    searchHint: {
        fontSize: 13,
        color: '#666',
        marginBottom: 4,
    },
    // Tab Styles
    tabContainer: {
        flexDirection: 'row',
        backgroundColor: '#FBF8FE',
        borderBottomWidth: 1,
        borderBottomColor: '#E6DEF2',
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
        borderBottomColor: '#8A72D6',
    },
    tabText: {
        fontSize: 14,
        fontWeight: 'bold',
        textAlign: 'center',
        color: '#999',
    },
    activeTabText: {
        color: '#8A72D6',
    },
    // Message List Item Styles
    messageListItem: {
        flex: 1,
        backgroundColor: '#FBF8FE',
        paddingHorizontal: 20,
        paddingVertical: 15,
        marginVertical: 2,
    },
    messageListHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
    },
    messageInfo: {
        flex: 1,
        minWidth: 0,
        marginRight: 8,
    },
    messageSender: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#35215E',
        marginBottom: 2,
    },
    messageTime: {
        fontSize: 12,
        color: '#999',
    },
    messageType: {
        fontSize: 20,
    },
    messagePreview: {
        fontSize: 14,
        color: '#666',
        lineHeight: 20,
        marginBottom: 8,
    },
    messageId: {
        fontSize: 12,
        color: '#999',
        fontStyle: 'italic',
    },
    messageActions: {
        alignItems: 'flex-end',
    },
    messageCount: {
        fontSize: 12,
        color: '#8A72D6',
        fontWeight: 'bold',
        marginBottom: 4,
    },
    conversationItemWrapper: {
        flexDirection: 'row',
        backgroundColor: '#FBF8FE',
        borderBottomWidth: 1,
        borderBottomColor: '#FBF8FE',
    },
    deleteButton: {
        minWidth: 44,
        backgroundColor: '#F7F2FC',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 15,
        borderLeftWidth: 1,
        borderLeftColor: '#F0C5C5',
    },
});