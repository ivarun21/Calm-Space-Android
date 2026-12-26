import { topSafePadding } from '@/lib/topSafePadding';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { decryptMessageRows, onPrivateKeyUnlockSettled } from '@/lib/privateData';
import { isLockedText } from '@/lib/privateDataCrypto';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { ChatMessage, GroupedConversation } from '@/types/Message';
import { logger } from '@/lib/logger';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { fetchPublicProfilesByIds } from '@/lib/publicProfiles';
import { peopleRoleLabel } from '@/src/features/shared/screens/NewChatScreen';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { Alert } from '@/lib/appAlert';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    chatClearPrefix,
    chatClearStorageKey,
    isMessageVisibleAfterClear,
    parseChatClearCutoffs,
} from '@/lib/chatClearStorage';
import { resolveChatBodyState } from '@/lib/chatLoadState';
import { ChatLoading } from '@/components/chat/ChatLoadingSkeleton';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { PostMenuSheet } from '@/components/PostMenuSheet';
import { ChatNicknameModal } from '@/components/chat/ChatNicknameModal';
import { promptBlock, promptReport } from '@/lib/reportPrompt';
import { ReportReasonHost } from '@/components/modals/ReportReasonHost';
import { chatAliasStorageKey } from '@/lib/chatAliasStorage';
import { AutoRetry } from '@/components/AutoRetry';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { loadScreenCache, peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

export default function ConsultationPage() {
  const keyboardInset = useKeyboardComposerInset();
    const router = useRouter();

    const { session } = useAuth();
    const { data: profile } = useProfile(session?.user.id);
    const profileId = profile?.id;

    const [searchText, setSearchText] = useState('');
    const [messages, setMessages] = useState<ChatMessage[]>(() => session?.user.id ? peekScreenCache<ChatMessage[]>(session.user.id, 'expert-inbox') ?? [] : []);
    const [isSelectMode, setIsSelectMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [menuTarget, setMenuTarget] = useState<GroupedConversation | null>(null);
    // Pin ki hui chat sabse upar rehti hai, isi device par yaad rehta hai.
    const [pinnedIds, setPinnedIds] = useState<string[]>([]);
    const [nicknameTarget, setNicknameTarget] = useState<GroupedConversation | null>(null);
    const [aliases, setAliases] = useState<{ [participantId: string]: string }>({});
    const { blockedIds, block, unblock } = useBlockedUsers(session?.user.id ?? null);
    const [loadError, setLoadError] = useState(false);
    // Pehla load pura hone tak "No Messages" nahi: loading.
    const [settledAccountId, setSettledAccountId] = useState<string | null>(() => session?.user.id && peekScreenCache(session.user.id, 'expert-inbox') ? session.user.id : null);
    // Hide cutoffs / partner profiles from the last load, so realtime
    // regrouping applies the same filters and names as loadMessages.
    const [clearCutoffs, setClearCutoffs] = useState(() => new Map<string, number>());
    const [partnerProfiles, setPartnerProfiles] = useState(
        () => new Map<string, { name: string | null; type: string | null; pic: number | null }>());

    const groupMessagesBySender = useCallback((allMessages: ChatMessage[]): GroupedConversation[] => {
        // Partner identity from any incoming message, as a fallback when
        // the profile lookup has no row: the latest message may be our
        // own, and messages has no receiver_name column.
        const incomingIdentity = new Map<string, { name: string; type: string }>();
        for (const message of allMessages) {
            if (message.sender_id !== profileId && !incomingIdentity.has(message.sender_id)) {
                incomingIdentity.set(message.sender_id, {
                    name: message.sender_name,
                    type: message.sender_type,
                });
            }
        }

        const visible = allMessages.filter(message => {
            const partnerId = message.sender_id === profileId ? message.receiver_id : message.sender_id;
            return isMessageVisibleAfterClear(message, clearCutoffs.get(partnerId) ?? null);
        });

        const grouped = visible.reduce((acc, message) => {
            const partnerId = message.sender_id === profileId ? message.receiver_id : message.sender_id;

            if (!acc[partnerId]) {
                const partnerProfile = partnerProfiles.get(partnerId);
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
                    unread_count: message.sender_id !== profileId && !message.is_read ? 1 : 0
                };
            } else {
                const currentTimestamp = new Date(message.created_at);
                const latestTimestamp = new Date(acc[partnerId].latest_timestamp);

                if (currentTimestamp > latestTimestamp) {
                    acc[partnerId].latest_message = message.message;
                    acc[partnerId].latest_timestamp = message.created_at;
                    acc[partnerId].is_read = message.is_read;
                }
                if (message.sender_id !== profileId && !message.is_read) {
                    acc[partnerId].unread_count = (acc[partnerId].unread_count ?? 0) + 1;
                }
                acc[partnerId].message_count += 1;
            }

            return acc;
        }, {} as Record<string, GroupedConversation>);

        return Object.values(grouped).sort((a, b) =>
            new Date(b.latest_timestamp).getTime() - new Date(a.latest_timestamp).getTime()
        );
    }, [profileId, clearCutoffs, partnerProfiles]);

    const groupedConversations = useMemo(
        () => groupMessagesBySender(messages),
        [messages, groupMessagesBySender],
    );
    const partnerIdsKey = groupedConversations.map(c => c.sender_id).join(',');

    // Local-hide cutoffs for this account (same pattern as student inbox).
    const loadClearCutoffs = useCallback(async (ownerId: string): Promise<Map<string, number>> => {
        try {
            const keys = (await AsyncStorage.getAllKeys())
                .filter(key => key.startsWith(chatClearPrefix(ownerId)));
            if (keys.length === 0) return new Map();
            return parseChatClearCutoffs(ownerId, await AsyncStorage.multiGet(keys));
        } catch {
            return new Map();
        }
    }, []);

    const loadMessagesData = useCallback(async (ownerId: string) => {
        try {

            const { data: messagesData, error } = await supabase
                .from('messages')
                .select('*')
                .or(`sender_id.eq.${ownerId},receiver_id.eq.${ownerId}`)
                .order('created_at', { ascending: false })
                .limit(1000);

            if (error || !messagesData) {
                logger.error('Error loading messages:', error);
                // Keep whatever is on screen; flag it so the empty state
                // shows a retry instead of a silent "No Messages".
                return { kind: 'error' as const, ownerId };
            }

            const partnerIds = Array.from(new Set(messagesData.map(msg =>
                msg.sender_id === ownerId ? msg.receiver_id : msg.sender_id)));
            // Cutoffs, profiles aur decrypt saath-saath, loading
            // seconds tak atka na rahe.
            const [clearCutoffs, profilesResult, decryptedMessages] = await Promise.all([
                loadClearCutoffs(ownerId),
                fetchPublicProfilesByIds(partnerIds),
                decryptMessageRows(messagesData, ownerId),
            ]);
            const { data: profilesData, error: profilesError } = profilesResult;
            let partnerProfiles = null;
            if (profilesError) {
                logger.error('Error fetching partner profiles:', profilesError);
            } else {
                partnerProfiles = new Map(
                    profilesData.map(p => [p.id, { name: p.name, type: p.type, pic: p.profile_picture_index }]));
            }

            return {
                kind: 'ok' as const, ownerId, messages: decryptedMessages,
                clearCutoffs, partnerProfiles,
            };
        } catch (error) {
            logger.error('Error loading messages:', error);
            return { kind: 'error' as const, ownerId };
        }
    }, [loadClearCutoffs]);

    const applyMessages = useCallback((result: Awaited<ReturnType<typeof loadMessagesData>>) => {
        if (result.kind === 'error') {
            setLoadError(true);
            setSettledAccountId(result.ownerId);
            return;
        }
        setClearCutoffs(result.clearCutoffs);
        if (result.partnerProfiles) setPartnerProfiles(result.partnerProfiles);
        setLoadError(false);
        setSettledAccountId(result.ownerId);
        setMessages(result.messages);
        // "Private" preview cache me nahi: key khulne par asal
        // text hi dikhna chahiye.
        if (!result.messages.some((item) => isLockedText(item.message))) {
            saveScreenCache(result.ownerId, 'expert-inbox', result.messages, { persist: true });
        }
    }, []);

    // App restart ke baad disk cache se chats turant.
    useEffect(() => {
        const owner = session?.user.id;
        if (!owner || peekScreenCache(owner, 'expert-inbox')) return;
        let live = true;
        void loadScreenCache<ChatMessage[]>(owner, 'expert-inbox').then((cached) => {
            if (!live || !cached) return;
            setMessages((prev) => prev.length > 0 ? prev : cached);
            setSettledAccountId(owner);
        });
        return () => { live = false; };
    }, [session?.user.id]);

    // Login wala unlock khatm hote hi dobara load: "Private"
    // preview asal text ban jayega.
    useEffect(() => onPrivateKeyUnlockSettled((settledUserId) => {
        if (settledUserId === profileId) {
            void loadMessagesData(profileId).then(applyMessages);
        }
    }), [profileId, loadMessagesData, applyMessages]);

    // Reload on focus so returning from a chat refreshes previews.
    useFocusEffect(
        useCallback(() => {
            if (profileId) void loadMessagesData(profileId).then(applyMessages);
        }, [profileId, loadMessagesData, applyMessages])
    );

    // Block ke baad bhi purani conversations dikhti rehti hain;
    // blocked list sirf notification chup rakhne ke kaam aati hai.


    // Set up real-time subscription for new messages
    useEffect(() => {
        if (!profile) return;

        const stopRealtime = subscribeWithResubscribe(
            () => supabase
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
                    // Phone notification yahan se nahi: unread watcher
                    // (lib/unreadMessages) har naye message par ek
                    // notification pehle se deta hai, yahan wala dusra
                    // duplicate ban jaata tha.
                    setMessages(prev => prev.some(msg => msg.id === newMessage.id)
                        ? prev
                        : [newMessage, ...prev]);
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
                    setMessages(prev => prev.map(msg =>
                        msg.id === updatedMessage.id ? updatedMessage : msg
                    ));
                }
            ),
            (channel) => supabase.removeChannel(channel),
            (status) => {
                // Dobara jude to beech ke messages pakad lo.
                if (status === 'SUBSCRIBED') {
                    void loadMessagesData(profile.id).then(applyMessages);
                }
            },
        );

        return () => {
            stopRealtime();
        };
    }, [profile, loadMessagesData, applyMessages]);


    const senderTypeIcon = (type?: string | null) => {
        const t = (type ?? '').toUpperCase();
        if (t === 'EXPERT') return 'medkit-outline' as const;
        if (t === 'PEER' || t === 'PEER_LISTENER') return 'people-outline' as const;
        return 'chatbubbles-outline' as const;
    };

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
        if (!owner || !partnerIdsKey) return;
        void (async () => {
            try {
                const ids = partnerIdsKey.split(',');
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
    }, [profile?.id, partnerIdsKey]);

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
                    }
                    setClearCutoffs(previous => {
                        const next = new Map(previous);
                        targets.forEach(target => next.set(target.senderId, cutoff));
                        return next;
                    });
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

    const [prevPinOwner, setPrevPinOwner] = useState<string | undefined>(undefined);
    if (session?.user.id !== prevPinOwner) {
        setPrevPinOwner(session?.user.id);
        if (!session?.user.id) setPinnedIds([]);
    }

    useEffect(() => {
        const owner = session?.user.id;
        if (!owner) return;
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
            Alert.alert('Cannot pin chat', 'Unpin one chat first to pin this chat.');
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

    // Expert Student/Peer ko block kare to woh account block hai:
    // user auto logout hoga aur unblock tak login nahi kar payega
    // (server trigger, migration 20261223_expert_block_logout.sql).
    const toggleBlockContact = (partnerId: string, partnerName: string, partnerType: string) => {
        const accountBlock = ['STUDENT', 'PEER'].includes(partnerType.toUpperCase());
        if (blockedIds.has(partnerId)) {
            void unblock(partnerId).then((ok) => Alert.alert(
                ok ? 'User unblocked' : 'Unblock not fully saved',
                ok
                    ? accountBlock
                        ? 'They can sign in and use the app again.'
                        : 'You can send them messages again.'
                    : 'The unblock could not be saved to your account. It may only apply on this device; please try again later.',
            ));
        } else {
            promptBlock(partnerName, () => {
                void block(partnerId).then((ok) => Alert.alert(
                    ok ? 'User blocked' : 'Block not fully saved',
                    ok
                        ? accountBlock
                            ? 'They have been signed out and cannot sign in until you unblock them.'
                            : 'You will not be able to send them new messages until you unblock them.'
                        : 'The block could not be saved to your account. It may only apply on this device; please try again later.',
                ));
            }, accountBlock);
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
                        <Text style={[styles.senderName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{displayName}</Text>
                        <Text style={[styles.timestamp, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{formatTimestamp(item.latest_timestamp)}</Text>
                    </View>
                    <Text style={styles.lastMessage}>{item.latest_message}</Text>
                    {pinnedIds.includes(item.sender_id) && (
                        <Text style={[styles.senderTypeLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                            <Ionicons name="pin" size={12} color="#5B4BC4" /> Pinned
                        </Text>
                    )}
                    <Text style={[styles.senderTypeLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{peopleRoleLabel(item.sender_type)}</Text>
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

    // Search sirf purani chats me dhoondhta hai; nayi chat upar
    // wale New Chat se khulti hai, student Messages jaisa hi.
    const searchTerm = searchText.trim().toLowerCase();
    const isSearchMode = searchTerm.length > 0;
    // Pin ki hui chat hamesha upar, baaki naye message ke hisaab se.
    const pinnedFirst = [...groupedConversations].sort((a, b) =>
        Number(pinnedIds.includes(b.sender_id)) - Number(pinnedIds.includes(a.sender_id)));
    const visibleConversations = isSearchMode
        ? pinnedFirst.filter(c =>
            (c.sender_name ?? '').toLowerCase().includes(searchTerm) ||
            (aliases[c.sender_id] ?? '').toLowerCase().includes(searchTerm) ||
            (c.latest_message ?? '').toLowerCase().includes(searchTerm))
        : pinnedFirst;

    // Loading sirf bina cache, pehle load tak. Loading static hai
    // aur area par remount key nahi hai, isliye ghost nahi banta.
    const inboxBodyState = groupedConversations.length > 0
        ? 'messages'
        : isSearchMode
            ? 'empty'
            : resolveChatBodyState({
                messageCount: 0,
                initialLoadDone: settledAccountId === session?.user.id,
                loadFailed: loadError,
            });

    return (
        <KeyboardAvoidingView style={[styles.container, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
            {/* Header */}
            {/* Header mein sirf icon + Consultations; New Chat aur
                subtitle title ko daba kar chhota kar rahe the
                (Student Messages jaisa arrangement, Varun 26 Dec). */}
            <ScreenHeader
                title="Consultations"
                icon="chatbubbles-outline"
            />

            {/* Search sirf purani chats ke liye (student Messages style) */}
            <View style={styles.searchContainer}>
                <View style={styles.searchBox}>
                    <Ionicons name="search" size={20} color="#7A68C8" style={styles.searchIcon} />
                    <TextInput
                        style={styles.searchInput}
                        placeholder="Search your chats..."
                        placeholderTextColor="#6E6A85"
                        value={searchText}
                        onChangeText={setSearchText}
                        maxLength={INPUT_LIMITS.search}
                        returnKeyType="search"
                        autoCapitalize="none"
                        autoCorrect={false}
                        accessibilityLabel="Search your chats"
                    />
                    {searchText.length > 0 && (
                        <TouchableOpacity
                            onPress={() => setSearchText('')}
                            accessibilityRole="button"
                            accessibilityLabel="Clear search"
                            style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                        >
                            <Ionicons name="close-circle" size={20} color="#6E6A85" />
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            {/* New Chat search box ke neeche hai, header mein nahi */}
            <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
                <TouchableOpacity
                    onPress={() => router.push('/expert/new-chat' as never)}
                    accessibilityRole="button"
                    accessibilityLabel="Start a new chat"
                    style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: '#5B4BC4' }}>
                    <Ionicons name="create-outline" size={17} color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13, flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>New Chat</Text>
                </TouchableOpacity>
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
                        <Text style={{ fontSize: 14, fontWeight: '600', color: '#4B4560' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Select All</Text>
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
                            <Text style={{ fontSize: 14, fontWeight: '700', color: '#FFFFFF' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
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
                {visibleConversations.length === 0 ? (
                    inboxBodyState === 'loading' ? (
                        <ChatLoading variant="inbox" />
                    ) : (
                        <View style={styles.emptyContainer}>
                            {loadError && !isSearchMode ? (
                                <>
                                    <Ionicons name="cloud-offline-outline" size={56} color="#D9CFF5" style={styles.emptyIcon} />
                                    <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Could not load chats</Text>
                                    <Text style={styles.emptyText}>Check your connection and try again.</Text>
                                    <AutoRetry onRetry={() => { if (profile?.id) void loadMessagesData(profile.id).then(applyMessages); }} />
                                </>
                            ) : isSearchMode ? (
                                <>
                                    <Ionicons name="search-outline" size={56} color="#D9CFF5" style={styles.emptyIcon} />
                                    <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No results</Text>
                                    <Text style={styles.emptyText}>No chats found for &quot;{searchText.trim()}&quot;. Tap New Chat to talk to someone new.</Text>
                                </>
                            ) : (
                                <>
                                    <Ionicons name="chatbubbles-outline" size={56} color="#D9CFF5" style={styles.emptyIcon} />
                                    <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No messages yet</Text>
                                    <Text style={styles.emptyText}>Start a chat with New Chat. When someone messages you, it will appear here.</Text>
                                </>
                            )}
                        </View>
                    )
                ) : (
                    <FlatList
                        data={visibleConversations}
                        renderItem={({ item }) => renderConversationItem({ item })}
                        keyExtractor={(item) => item.sender_id}
                        keyboardShouldPersistTaps="handled"
                        removeClippedSubviews={false}
                        showsVerticalScrollIndicator={false}
                        initialNumToRender={12}
                        maxToRenderPerBatch={10}
                        windowSize={9}
                                                style={styles.messagesList}
                                                contentContainerStyle={{ paddingBottom: GLASS_TAB_BAR_SPACE }}
                    />
                )}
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
                        onPress: () => toggleBlockContact(menuTarget.sender_id, aliases[menuTarget.sender_id] || menuTarget.sender_name, menuTarget.sender_type),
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
            <PanelTabBar panel="expert" active="messages" />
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
        alignItems: 'flex-start',
    },
    headerSubtitle: {
        color: '#4B4560',
        fontSize: 16,
        textAlign: 'left',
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
        textAlign: 'left',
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