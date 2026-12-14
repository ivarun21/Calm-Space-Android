import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
    Alert,
    FlatList,
    KeyboardAvoidingView,
    Platform,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View
} from 'react-native';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { ChatMessage, GroupedConversation } from '@/types/Message';
import { sendLocalNotification } from '@/lib/notificationService';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { searchPublicStudents } from '@/lib/publicProfiles';
import { useBlockedUsers } from '@/lib/useBlockedUsers';


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);

interface Student {
    id: string; // uuid
    name: string;
    registration_number: string;
    email: string;
    course: string;
    type?: string;
    username?: string;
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

    // Load messages when expert info is available
    useEffect(() => {
        if (profile) {
            loadMessages();
        }
    }, [profile]);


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


    const groupMessagesBySender = (messages: ChatMessage[]): GroupedConversation[] => {
        const grouped = messages.reduce((acc, message) => {
            const senderId = message.sender_id;

            if (!acc[senderId]) {
                acc[senderId] = {
                    sender_id: senderId,
                    sender_name: message.sender_name,
                    sender_type: message.sender_type,
                    latest_message: message.message,
                    latest_timestamp: message.created_at,
                    message_count: 1,
                    is_read: message.is_read
                };
            } else {
                // Check if this message is more recent
                const currentTimestamp = new Date(message.created_at);
                const latestTimestamp = new Date(acc[senderId].latest_timestamp);

                if (currentTimestamp > latestTimestamp) {
                    acc[senderId].latest_message = message.message;
                    acc[senderId].latest_timestamp = message.created_at;
                }
                acc[senderId].message_count += 1;
            }

            return acc;
        }, {} as Record<string, GroupedConversation>);

        // Convert to array and sort by latest timestamp
        return Object.values(grouped).sort((a, b) =>
            new Date(b.latest_timestamp).getTime() - new Date(a.latest_timestamp).getTime()
        );
    };

    const loadMessages = async () => {
        try {
            if (!profile) return;

            // Load messages where expert is the receiver (messages sent to expert)
            const { data: messagesData, error } = await supabase
                .from('messages')
                .select('*')
                .eq('receiver_id', profile.id)
                .order('created_at', { ascending: false }) // Most recent first
                .limit(1000); // Limit to last 1000 messages

            if (error) {
                logger.error('Error loading messages:', error);
                if (error.message?.includes('network') || error.message?.includes('fetch') || error.message?.includes('Failed to fetch')) {
                    Alert.alert('Network Error', 'Unable to load messages. Please check your internet connection.');
                }
                setMessages([]);
                setGroupedConversations([]);
            } else if (messagesData) {
                setMessages(messagesData);
                // Group messages by sender
                const grouped = groupMessagesBySender(messagesData);
                setGroupedConversations(grouped);
            }
        } catch (error) {
            logger.error('Error loading messages:', error);
            setMessages([]);
            setGroupedConversations([]);
        }
    };

    const handleSearch = async () => {
        if (searchText.trim() === '') {
            Alert.alert('Search', 'Please enter a search term');
            return;
        }

        if (searchInFlight.current) return;
        searchInFlight.current = true;
        setIsSearching(true);
        try {
            logger.debug('🔍 Searching for students/peers with term:', searchText.trim());
            
            const searchTerm = searchText.trim();
            
            // Limited public columns only; search never matches email.
            const { data: searchResults, error } = await searchPublicStudents(searchText);

            logger.debug('🔍 Search results:', searchResults?.length || 0);

            if (error) {
                logger.error('❌ Error searching users:', error);
                Alert.alert('Search Error', `Failed to search: ${error.message}`);
                return;
            }

            if (searchResults && searchResults.length > 0) {
                // Convert search results to Student format
                const foundStudents: Student[] = searchResults.map(result => ({
                    id: result.id,
                    name: result.name || 'Unknown',
                    registration_number: result.registration_number?.toString() || '',
                    email: '', // not exposed in public profile search
                    course: result.course || 'Not specified',
                    type: result.type || undefined,
                    username: result.username || ''
                }));

                logger.debug('✅ Found users:', foundStudents);
                setStudents(foundStudents);
                setFilteredStudents(foundStudents);

                const userCount = foundStudents.length;
                const resultMessage = `Found ${userCount} user${userCount !== 1 ? 's' : ''} matching "${searchText}"`;

                Alert.alert('Search Results', resultMessage);
            } else {
                // No results found
                setStudents([]);
                setFilteredStudents([]);

                Alert.alert(
                    'No Users Found',
                    `No students or peers found matching "${searchText}".\n\n` +
                    'Try searching by:\n• Full name (e.g., "John")\n• Username (e.g., "john123")\n• Registration number (e.g., "12345")',
                    [
                        { text: 'OK' },
                        {
                            text: 'Clear Search',
                            onPress: () => setSearchText('')
                        }
                    ]
                );
            }
        } catch (error: any) {
            logger.error('❌ Error during search:', error);
            if (error.message?.includes('network') || error.message?.includes('fetch') || error.message?.includes('Failed to fetch')) {
                Alert.alert('Network Error', 'Unable to search. Please check your internet connection and try again.');
            } else {
                Alert.alert('Search Error', `An unexpected error occurred: ${error.message || 'Unknown error'}`);
            }
        } finally {
            searchInFlight.current = false;
            setIsSearching(false);
        }
    };

    const selectStudent = (student: Student) => {
        router.push({
            pathname: './expert-chat',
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
                <View style={styles.userIconContainer}>
                    <Text style={styles.userIcon}>
                        {item.type === 'PEER_LISTENER' ? '🎧' : '🎓'}
                    </Text>
                </View>
                <View style={styles.userCardInfo}>
                    <Text style={styles.userName} numberOfLines={1}>{item.name}</Text>
                    <View style={styles.userTypeBadgeContainer}>
                        <Text style={[
                            styles.userTypeBadgeNew, 
                            item.type === 'PEER_LISTENER' ? styles.peerBadge : styles.studentBadge
                        ]}>
                            {item.type === 'PEER_LISTENER' ? 'PEER LISTENER' : 'STUDENT'}
                        </Text>
                    </View>
                </View>
            </View>
            <View style={styles.userCardBody}>
                <View style={styles.userDetailRow}>
                    <Text style={styles.userDetailLabel}>📋 Registration:</Text>
                    <Text style={styles.userDetailValue} numberOfLines={1}>{item.registration_number}</Text>
                </View>
                <View style={styles.userDetailRow}>
                    <Text style={styles.userDetailLabel}>📚 Course:</Text>
                    <Text style={styles.userDetailValue} numberOfLines={1}>{item.course || 'Not specified'}</Text>
                </View>
                <View style={styles.userDetailRow}>
                    <Text style={styles.userDetailLabel}>📧 Email:</Text>
                    <Text style={styles.userDetailValue} numberOfLines={1}>{item.email || 'Not provided'}</Text>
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
        Alert.alert(
            'Delete Conversation',
            `Are you sure you want to delete all messages with ${senderName}? This action cannot be undone.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            // Delete all messages between expert and this student
                            const { error } = await supabase
                                .from('messages')
                                .delete()
                                .or(`and(sender_id.eq.${senderId},receiver_id.eq.${profile?.id}),and(sender_id.eq.${profile?.id},receiver_id.eq.${senderId})`);

                            if (error) {
                                logger.error('Error deleting conversation:', error);
                                Alert.alert('Error', 'Failed to delete conversation. Please try again.');
                            } else {
                                // Reload messages to update the UI
                                await loadMessages();
                                Alert.alert('Success', 'Conversation deleted successfully.');
                            }
                        } catch (error) {
                            logger.error('Error deleting conversation:', error);
                            Alert.alert('Error', 'An unexpected error occurred.');
                        }
                    }
                }
            ]
        );
    };

    const renderConversationItem = ({ item }: { item: GroupedConversation }) => (
        <View style={styles.conversationItemWrapper}>
            <TouchableOpacity
                style={styles.messageListItem}
                onPress={() => {
                    // Navigate to chat with the student
                    router.push({
                        pathname: './expert-chat',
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
                <Ionicons name="trash-outline" size={20} color="#dc2626" />
            </TouchableOpacity>
        </View>
    );

    return (
        <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity
                    onPress={() => router.back()}
                    style={styles.backButton}
                    accessibilityRole="button"
                    accessibilityLabel="Go back"
                >
                    <Text style={styles.backButtonText}>{'<'}</Text>
                </TouchableOpacity>
                <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Consultation</Text>
                <Text style={styles.headerSubtitle}>
                    {activeTab === 'messages' ? 'Recent messages from students' : 'Enter user ID'}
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
                        👨‍🎓 Students ({students.length})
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
                            placeholder="Enter user ID"
                            placeholderTextColor="#999"
                            value={searchText}
                            onChangeText={setSearchText}
                            maxLength={INPUT_LIMITS.userIdSearch}
                            returnKeyType="search"
                            onSubmitEditing={handleSearch}
                            accessibilityLabel="Search by user ID"
                          />
                        <TouchableOpacity
                            style={[styles.searchButton, isSearching && { opacity: 0.6 }]}
                            onPress={handleSearch}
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
                        <View style={styles.emptyContainer}>
                            <Text style={styles.emptyIcon}>📧</Text>
                            <Text style={styles.emptyTitle}>No Messages</Text>
                            <Text style={styles.emptyText}>
                                No messages received from students yet. Students can send you messages from the student-calm page.
                            </Text>
                        </View>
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
                                        Enter a user id.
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
                                keyExtractor={(item, index) => `${item.id}-${item.registration_number}-${index}`}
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
                        ? `${messages.length} message${messages.length !== 1 ? 's' : ''} received`
                        : searchText
                            ? `${filteredStudents.length} user${filteredStudents.length !== 1 ? 's' : ''} found`
                            : `Search for students to start chatting`
                    }
                </Text>
            </View>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#f8f9fa',
    },
    header: {
        backgroundColor: '#7b1fa2',
        paddingTop: HEADER_TOP_PADDING,
        paddingBottom: 20,
        paddingHorizontal: 20,
        elevation: 4,
        shadowColor: '#000',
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
        color: '#ffffff',
        fontSize: 16,
        fontWeight: 'bold',
    },
    headerTitle: {
        color: '#ffffff',
        fontSize: 24,
        fontWeight: 'bold',
        textAlign: 'center',
        marginBottom: 5,
    },
    headerSubtitle: {
        color: '#e1bee7',
        fontSize: 16,
        textAlign: 'center',
    },
    searchContainer: {
        backgroundColor: '#ffffff',
        paddingHorizontal: 20,
        paddingVertical: 15,
        borderBottomWidth: 1,
        borderBottomColor: '#f0f0f0',
    },
    searchTypeContainer: {
        flexDirection: 'row',
        marginBottom: 10,
        backgroundColor: '#f8f9fa',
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
        backgroundColor: '#7b1fa2',
    },
    searchTypeText: {
        fontSize: 12,
        fontWeight: 'bold',
        color: '#666',
    },
    activeSearchTypeText: {
        color: '#ffffff',
    },
    searchBox: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#f8f9fa',
        borderRadius: 25,
        paddingHorizontal: 15,
        paddingVertical: 4,
        borderWidth: 1,
        borderColor: '#e0e0e0',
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
        color: '#333',
    },
    searchButton: {
        backgroundColor: '#7b1fa2',
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 20,
        paddingVertical: 8,
        borderRadius: 20,
        marginLeft: 10,
    },
    searchButtonText: {
        color: '#ffffff',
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
        color: '#7b1fa2',
        fontSize: 14,
        fontWeight: 'bold',
    },
    messagesArea: {
        flex: 1,
        backgroundColor: '#ffffff',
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
        backgroundColor: '#e3f2fd',
        alignSelf: 'flex-end',
        borderBottomRightRadius: 5,
    },
    studentMessage: {
        backgroundColor: '#f1f8e9',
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
        color: '#333',
    },
    timestamp: {
        fontSize: 12,
        color: '#999',
    },
    messageText: {
        fontSize: 16,
        color: '#333',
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
        color: '#333',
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
        backgroundColor: '#ffffff',
        paddingHorizontal: 20,
        paddingVertical: 15,
        borderTopWidth: 1,
        borderTopColor: '#e0e0e0',
        alignItems: 'flex-end',
    },
    messageInput: {
        flex: 1,
        borderWidth: 1,
        borderColor: '#e0e0e0',
        borderRadius: 20,
        paddingHorizontal: 15,
        paddingVertical: 10,
        fontSize: 16,
        maxHeight: 100,
        backgroundColor: '#f8f9fa',
    },
    sendButton: {
        backgroundColor: '#7b1fa2',
        paddingHorizontal: 20,
        paddingVertical: 12,
        borderRadius: 20,
        marginLeft: 10,
    },
    sendButtonText: {
        color: '#ffffff',
        fontSize: 16,
        fontWeight: 'bold',
    },
    footer: {
        backgroundColor: '#f8f9fa',
        paddingVertical: 10,
        paddingHorizontal: 20,
        borderTopWidth: 1,
        borderTopColor: '#e0e0e0',
    },
    footerText: {
        fontSize: 14,
        color: '#999',
        textAlign: 'center',
    },
    studentItem: {
        backgroundColor: '#ffffff',
        borderBottomWidth: 1,
        borderBottomColor: '#f0f0f0',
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
        color: '#333',
        marginBottom: 4,
    },
    userTypeBadge: {
        fontSize: 12,
        fontWeight: 'normal',
        color: '#7b1fa2',
        fontStyle: 'italic',
    },
    studentDetails: {
        fontSize: 14,
        color: '#666',
        marginBottom: 2,
    },
    selectButton: {
        backgroundColor: '#7b1fa2',
        color: '#ffffff',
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
        backgroundColor: '#fafafa',
    },
    resultsHeader: {
        backgroundColor: '#7b1fa2',
        paddingHorizontal: 20,
        paddingVertical: 12,
    },
    resultsCount: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#ffffff',
        marginBottom: 4,
    },
    userListContainer: {
        paddingHorizontal: 15,
        paddingVertical: 10,
    },
    userCard: {
        backgroundColor: '#ffffff',
        borderRadius: 12,
        marginVertical: 6,
        elevation: 3,
        shadowColor: '#7b1fa2',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        borderLeftWidth: 4,
        borderLeftColor: '#7b1fa2',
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
        backgroundColor: '#f9f5fb',
        borderBottomWidth: 1,
        borderBottomColor: '#e1bee7',
    },
    userIconContainer: {
        width: 50,
        height: 50,
        borderRadius: 25,
        backgroundColor: '#7b1fa2',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.2,
        shadowRadius: 2,
    },
    userIcon: {
        fontSize: 28,
    },
    userCardInfo: {
        flex: 1,
    },
    userName: {
        fontSize: 18,
        fontWeight: 'bold',
        color: '#333',
        marginBottom: 6,
    },
    userTypeBadgeContainer: {
        alignSelf: 'flex-start',
    },
    userTypeBadgeNew: {
        fontSize: 10,
        fontWeight: 'bold',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 12,
        overflow: 'hidden',
    },
    studentBadge: {
        backgroundColor: '#e1bee7',
        color: '#6a1b9a',
    },
    peerBadge: {
        backgroundColor: '#b39ddb',
        color: '#4a148c',
    },
    userCardBody: {
        paddingHorizontal: 15,
        paddingVertical: 12,
        backgroundColor: '#ffffff',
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
        color: '#7b1fa2',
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
        backgroundColor: '#f3e5f5',
        paddingHorizontal: 15,
        paddingVertical: 10,
        borderTopWidth: 1,
        borderTopColor: '#e1bee7',
    },
    chatButtonContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#7b1fa2',
        paddingVertical: 10,
        borderRadius: 8,
    },
    chatButtonText: {
        color: '#ffffff',
        fontSize: 15,
        fontWeight: 'bold',
        marginRight: 8,
    },
    chatButtonArrow: {
        color: '#ffffff',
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
        backgroundColor: '#ffffff',
        borderBottomWidth: 1,
        borderBottomColor: '#e0e0e0',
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
        borderBottomColor: '#7b1fa2',
    },
    tabText: {
        fontSize: 14,
        fontWeight: 'bold',
        textAlign: 'center',
        color: '#999',
    },
    activeTabText: {
        color: '#7b1fa2',
    },
    // Message List Item Styles
    messageListItem: {
        flex: 1,
        backgroundColor: '#ffffff',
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
        color: '#333',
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
        color: '#7b1fa2',
        fontWeight: 'bold',
        marginBottom: 4,
    },
    conversationItemWrapper: {
        flexDirection: 'row',
        backgroundColor: '#ffffff',
        borderBottomWidth: 1,
        borderBottomColor: '#f0f0f0',
    },
    deleteButton: {
        minWidth: 44,
        backgroundColor: '#fee2e2',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 15,
        borderLeftWidth: 1,
        borderLeftColor: '#fecaca',
    },
});