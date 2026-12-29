import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { useScreenCaptureProtection } from '@/lib/useScreenCaptureProtection';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { logger } from '@/lib/logger';
import { recordAudit } from '@/lib/integrity';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { withDateSeparators, type ChatListItem } from '@/lib/chatDates';
import { usePresenceLabel } from '@/lib/usePresenceLabel';
import { QuotedBlock, ReplyBar, SwipeToReply } from '@/components/chat/ReplyQuote';
import { messagesById, quoteFor, toReplyTarget, type ReplyTarget } from '@/lib/chatReply';
import { shouldCatchUp, shouldRetry, subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { FlatList, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import {
    decryptMessageRows,
    decryptWithUser,
    encryptForUser,
    migratePlainSentMessages,
    onPrivateKeyUnlockSettled,
    PrivateDataLockedError,
} from '@/lib/privateData';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    chatClearStorageKey,
    isMessageVisibleAfterClear,
    parseChatClearCutoff,
} from '@/lib/chatClearStorage';
import { fetchChatClearCutoff } from '@/lib/chatClearSync';
import { fetchDeletedMessageIds, filterDeletedMessages, saveMessageDelete } from '@/lib/messageDeleteSync';
import { FIELD_LIMITS, validateChatMessage } from '@/lib/validation';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { ChatMessage } from '@/types/Message';
import { notifyNewMessage } from '@/lib/backgroundNotifications';
import { isExpertConversationReady, isConversationMessage, isNearChatBottom, mergeChatMessages } from '@/lib/chatConversationSafety';
import { setActiveChatSenderId } from '@/lib/notificationNavigation';
import { Alert } from '@/lib/appAlert';
import { sendChatMessage } from '@/lib/sendChatMessage';
import { generateIdempotencyKey } from '@/lib/idempotency';
import { BackButton } from '@/components/BackButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { ProfileBioSheet } from '@/components/chat/ProfileBioSheet';
import { cleanBio } from '@/lib/profileBio';
import { useComposerBottomPadding, useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { peekCachedMessages, loadCachedMessages, saveCachedMessages } from '@/lib/chatMessageCache';
import { parseChatParticipantReference } from '@/lib/chatParticipantSafety';
import { resolveChatBodyState } from '@/lib/chatLoadState';
import { ChatFadeIn } from '@/components/chat/ChatFadeIn';
import { subscribeOnline, useOnline } from '@/lib/networkStatus';
import { fetchAuthorDetails, type AuthorDetails } from '@/lib/expertCommunityAuthor';
import { fetchPublicProfileByRegistration } from '@/lib/publicProfiles';
import { AutoRetry } from '@/components/AutoRetry';
import { applySendState, isFailedMessage } from '@/lib/chatSendState';
import { isLockedText } from '@/lib/privateDataCrypto';



// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

function formatTimestamp(timestamp: string) {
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
}

// Ek message row memo hai: composer me typing karne par screen
// render hoti hai, par purani rows dobara nahi banti — pehle har
// keystroke par poori list (aur har row ke liye messagesById map)
// dobara banta tha, wahi typing lag tha.
const MessageRow = memo(function MessageRow({ item, fromExpert, quote, expertName, expertPictureIndex, studentName, studentPictureIndex, onReply, onRetry, onDelete }: {
    item: ChatMessage;
    fromExpert: boolean;
    quote: ReplyTarget | null;
    expertName: string | null | undefined;
    expertPictureIndex: unknown;
    studentName: string | null | undefined;
    studentPictureIndex: unknown;
    onReply: (item: ChatMessage) => void;
    onRetry: (item: ChatMessage) => void;
    onDelete: (item: ChatMessage) => void;
}) {
    return (
        <SwipeToReply onReply={() => onReply(item)}>
        <TouchableOpacity activeOpacity={1} onLongPress={() => onDelete(item)} accessibilityHint="Long press to delete this message" style={[
            styles.messageItem,
            fromExpert ? styles.expertMessage : styles.studentMessage
        ]}>
            <View style={styles.messageHeader}>
                <ChatAvatar
                    name={fromExpert ? (expertName || item.sender_name)
                        : (studentName || item.sender_name)}
                    pictureIndex={fromExpert ? expertPictureIndex
                        : studentPictureIndex}
                    size={28}
                    style={styles.messageAvatar}
                />
                <Text style={[styles.senderName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                    {item.sender_name}
                </Text>
                <Text style={[styles.timestamp, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{formatTimestamp(item.created_at)}</Text>
            </View>
            {quote ? <QuotedBlock target={quote} onMine={false} /> : null}
            <Text style={styles.messageText}>{item.message}</Text>
            {fromExpert && isFailedMessage(item) ? (
                <TouchableOpacity
                    onPress={() => onRetry(item)}
                    accessibilityRole="button"
                    accessibilityLabel="Message not sent. Tap to retry"
                    activeOpacity={0.7}
                    delayPressIn={0}
                    style={{ paddingTop: 6, paddingBottom: 2 }}
                >
                    <Text style={{ color: '#000000', fontSize: 13, fontWeight: 'bold', textDecorationLine: 'underline', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Not sent. Tap to retry</Text>
                </TouchableOpacity>
            ) : null}
        </TouchableOpacity>
        </SwipeToReply>
    );
});

export default function ExpertChatPage() {
  useScreenCaptureProtection('expert-chat');
    const router = useRouter();
    const composerPaddingBottom = useComposerBottomPadding();
    const keyboardInset = useKeyboardComposerInset();
    const online = useOnline();
    const params = useLocalSearchParams<{ studentId?: string }>();
    const requestedStudentId = typeof params.studentId === 'string' ? params.studentId : null;

    const { session } = useAuth();
    const currentUserId = session?.user.id ?? null;
    const { data: profile } = useProfile(currentUserId);
    const [studentProfile, setStudentProfile] = useState<AuthorDetails | null>(null);
    const [prevRequestedStudentId, setPrevRequestedStudentId] = useState(requestedStudentId);
    if (requestedStudentId !== prevRequestedStudentId) {
        setPrevRequestedStudentId(requestedStudentId);
        setStudentProfile(null);
    }
    useEffect(() => {
        let alive = true;
        if (!requestedStudentId) return;
        (async () => {
            const kind = parseChatParticipantReference(requestedStudentId)?.kind;
            let details: AuthorDetails | null = null;
            if (kind === 'uuid') {
                details = await fetchAuthorDetails(requestedStudentId);
            } else {
                const pub = await fetchPublicProfileByRegistration(requestedStudentId);
                if (pub.data?.id) details = await fetchAuthorDetails(pub.data.id);
                if (!details && pub.data) {
                    details = { ...pub.data, email: null, phone_number: null } as AuthorDetails;
                }
            }
            if (alive && details) setStudentProfile(details);
        })().catch(() => { /* naam baad mein, chat rukti nahi */ });
        return () => { alive = false; };
    }, [requestedStudentId]);
    // Messages dono profile ke load hone ka wait nahi karte: session
    // aur route ka student id kaafi hai, naam/photo baad mein aate hain.
    // Profile aa jaye aur account se na mile to chat band rehti hai.
    const expertId = currentUserId;
    const studentId = requestedStudentId &&
        parseChatParticipantReference(requestedStudentId)?.kind === 'uuid'
        ? requestedStudentId : studentProfile?.id ?? null;
    const chatReady = Boolean(currentUserId && studentId &&
        currentUserId !== studentId &&
        (!profile || profile.id === currentUserId) &&
        isExpertConversationReady(
            currentUserId, currentUserId, studentId, studentId));
    const chatKey = chatReady ? `${expertId}:${studentId}` : null;
    const activeChatRef = useRef(chatKey);
    useLayoutEffect(() => { activeChatRef.current = chatKey; }, [chatKey]);

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [displayedChatKey, setDisplayedChatKey] = useState<string | null>(null);
    const [newMessage, setNewMessage] = useState('');
    const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
    const [bioSheetOpen, setBioSheetOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);
    const [retryCount, setRetryCount] = useState(0);
    const [isSending, setIsSending] = useState(false);
    const flatListRef = useRef<FlatList>(null);
    const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const sendInFlightRef = useRef(false);
    const clearCutoffRef = useRef<number | null>(null);
    const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(new Set());
    const deletedIdsRef = useRef<ReadonlySet<string>>(new Set());
    const updateDeletedIds = useCallback((next: ReadonlySet<string>) => {
        deletedIdsRef.current = next;
        setDeletedIds(next);
    }, []);
    const isNearBottomRef = useRef(true);

    // Immediately mask the old conversation during sign-out or account switches.
    const visibleMessages = useMemo(
        () => chatKey !== null && displayedChatKey === chatKey
            ? filterDeletedMessages(messages, deletedIds) : [],
        [chatKey, displayedChatKey, messages, deletedIds],
    );
    const visibleStudentProfile = chatKey ? studentProfile : null;

    const scrollToLatest = useCallback((animated: boolean) => {
        if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
        scrollTimeoutRef.current = setTimeout(() => {
            scrollTimeoutRef.current = null;
            flatListRef.current?.scrollToEnd({ animated });
        }, 100);
    }, []);

    useEffect(() => {
        if (keyboardInset > 0 && isNearBottomRef.current) scrollToLatest(true);
    }, [keyboardInset, scrollToLatest]);

    // Internet wapas aate hi chat taaza ho jaye.
    useEffect(() => subscribeOnline((isOnline) => {
        if (isOnline) setRetryCount(count => count + 1);
    }), []);

    const [prevChatKey, setPrevChatKey] = useState<string | null | undefined>(undefined);
    if (chatKey !== prevChatKey) {
        setPrevChatKey(chatKey);
        setMessages([]);
        setDisplayedChatKey(null);
        setNewMessage('');
        setReplyTarget(null);
        setLoadFailed(false);
        setLoading(Boolean(chatKey));
    }

    // Load as soon as BOTH profiles resolve. Only poll and subscribe while
    // this chat is focused, and discard responses from the previous account.
    useFocusEffect(useCallback(() => {
        if (!chatKey || !expertId || !studentId) return;

        let active = true;
        let requestNumber = 0;
        let initialLoad = true;
        const stillActive = () => active && activeChatRef.current === chatKey;

        const markIncomingAsRead = async () => {
            try {
                const { error } = await supabase
                    .from('messages')
                    .update({ is_read: true })
                    .eq('sender_id', studentId)
                    .eq('receiver_id', expertId)
                    .eq('is_read', false);
                if (!error && stillActive()) {
                    setMessages(previous => previous.map(message =>
                        message.sender_id === studentId && !message.is_read
                            ? { ...message, is_read: true }
                            : message));
                }
            } catch {
                // Read receipts are best effort.
            }
        };

        const loadMessages = async () => {
            const request = ++requestNumber;
            // Local clear/hide cutoff (set from Consultations) applies
            // here too: cleared history must not reappear in this chat.
            let cutoff = clearCutoffRef.current;
            let deleted = deletedIdsRef.current;
            try {
                [cutoff, deleted] = await Promise.all([
                    fetchChatClearCutoff(expertId, studentId),
                    fetchDeletedMessageIds(expertId),
                ]);
                clearCutoffRef.current = cutoff;
                if (stillActive()) updateDeletedIds(deleted);
            } catch { /* keep the last known cutoff */ }
            if (!stillActive() || request !== requestNumber) return;
            // Cache turant dikhao, server peeche se taaza laata hai.
            const cached = filterDeletedMessages(peekCachedMessages(expertId, studentId)
                .filter(message => isMessageVisibleAfterClear(message, cutoff)), deleted);
            if (cached.length > 0 && initialLoad) {
                setMessages(cached);
                setDisplayedChatKey(chatKey);
                setLoading(false);
                scrollToLatest(false);
            } else if (initialLoad) {
                void loadCachedMessages(expertId, studentId).then(stored => {
                    const visibleStored = filterDeletedMessages(stored.filter(message =>
                        isMessageVisibleAfterClear(message, cutoff)), deleted);
                    if (stillActive() && visibleStored.length > 0) {
                        setMessages(previous =>
                            previous.length > 0 ? previous : visibleStored);
                        setDisplayedChatKey(chatKey);
                        setLoading(false);
                        scrollToLatest(false);
                    }
                });
            }
            try {
                const { data, error } = await supabase
                    .from('messages')
                    .select('id,sender_id,receiver_id,sender_name,sender_type,message,created_at,is_read,reply_to')
                    .or(`and(sender_id.eq.${expertId},receiver_id.eq.${studentId}),and(sender_id.eq.${studentId},receiver_id.eq.${expertId})`)
                    .order('created_at', { ascending: false }).limit(100);

                if (!stillActive() || request !== requestNumber) return;
                if (error) {
                    logger.warn('Expert chat history could not be loaded');
                    if (initialLoad) setLoadFailed(true);
                    return;
                }

                const rawConversation = ((data ?? []) as ChatMessage[]).slice().reverse().filter((message: ChatMessage) =>
                    isConversationMessage(message, expertId, studentId));
                void migratePlainSentMessages(rawConversation, expertId);
                const conversation = filterDeletedMessages((await decryptMessageRows(rawConversation, expertId))
                    .filter(message => isMessageVisibleAfterClear(message, cutoff)), deleted);
                if (!stillActive() || request !== requestNumber) return;
                const firstLoad = initialLoad;
                // Poll merge keeps realtime/just-sent messages; a failed
                // poll above returns early and keeps the loaded history.
                setMessages(previous => {
                    const merged = filterDeletedMessages(mergeChatMessages(conversation, previous)
                        .filter(message => isMessageVisibleAfterClear(message, cutoff)), deleted);
                    saveCachedMessages(expertId, studentId, merged);
                    return merged;
                });
                setDisplayedChatKey(chatKey);
                setLoadFailed(false);
                if (firstLoad || isNearBottomRef.current) scrollToLatest(false);
                if (conversation.some(message =>
                    message.sender_id === studentId && !message.is_read)) {
                    void markIncomingAsRead();
                }
            } catch {
                if (stillActive()) {
                    logger.warn('Expert chat history unavailable');
                    if (initialLoad) setLoadFailed(true);
                }
            } finally {
                if (stillActive() && request === requestNumber && initialLoad) {
                    initialLoad = false;
                    setLoading(false);
                }
            }
        };

        const onMessageInserted = async (payload: { new: Record<string, unknown> }) => {
            if (!stillActive()) return;
            const rawIncoming = payload.new as unknown as ChatMessage;
            const incoming = {
                ...rawIncoming,
                message: await decryptWithUser(expertId, studentId, rawIncoming.message),
            };
            // Realtime filters match one column; verify BOTH participants
            // before putting any payload in this conversation.
            if (!isConversationMessage(incoming, expertId, studentId)) return;
            if (deletedIdsRef.current.has(incoming.id)) return;
            if (!isMessageVisibleAfterClear(incoming, clearCutoffRef.current)) return;

            setMessages(previous => {
                const existing = previous.find(item => item.id === incoming.id);
                if (!existing) return [...previous, incoming];
                // Wahi id server se aa gayi / dobara encrypt hokar
                // khul gayi: bubble pakka, duplicate nahi. Asal
                // text par "Private" kabhi na chadhao.
                if (!isLockedText(incoming.message) &&
                    (existing.send_state || isLockedText(existing.message))) {
                    return previous.map(item =>
                        item.id === incoming.id ? incoming : item);
                }
                return previous;
            });
            setDisplayedChatKey(chatKey);

            // This chat is on screen: no local notification for it.
            if (incoming.sender_id === studentId) void markIncomingAsRead();
            if (isNearBottomRef.current) scrollToLatest(true);
        };

        // Channel band/error ho to backoff ke saath khud dobara
        // judta hai; 60s poll backup pehle jaisa hi hai.
        const stopRealtime = subscribeWithResubscribe(
            () => supabase
                .channel(uniqueChannelName(`expert_chat_${expertId}_${studentId}_${retryCount}`))
                .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_clears', filter: `owner_id=eq.${expertId}` }, () => { void loadMessages(); })
                .on('postgres_changes', { event: '*', schema: 'public', table: 'message_deletes', filter: `owner_id=eq.${expertId}` }, () => { void loadMessages(); })
                .on('postgres_changes', {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'messages',
                    filter: `receiver_id=eq.${expertId}`,
                }, onMessageInserted)
                .on('postgres_changes', {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'messages',
                    filter: `sender_id=eq.${expertId}`,
                }, onMessageInserted)
                // Sender ne dobara encrypt kiya ho to "Private"
                // khule chat mein hi asal text ban jata hai.
                .on('postgres_changes', {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'messages',
                    filter: `receiver_id=eq.${expertId}`,
                }, onMessageInserted)
                .on('postgres_changes', {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'messages',
                    filter: `sender_id=eq.${expertId}`,
                }, onMessageInserted),
            (channel) => supabase.removeChannel(channel),
            (status) => {
                if (shouldCatchUp(status) || shouldRetry(status)) void loadMessages();
            },
        );

        setActiveChatSenderId(studentId);
        // Login wala unlock khatm hote hi chat dobara load:
        // "Private" message asal text ban jayega.
        const unsubscribeUnlock = onPrivateKeyUnlockSettled((settledUserId) => {
            if (settledUserId === expertId) void loadMessages();
        });
        void loadMessages();
        // Realtime asal raasta hai; poll sirf fallback hai, isliye
        // 60 second kaafi hai (pehle 30 tha).
        const refreshInterval = setInterval(() => { void loadMessages(); }, 60_000);
        return () => {
            active = false;
            unsubscribeUnlock();
            setActiveChatSenderId(null);
            clearInterval(refreshInterval);
            if (scrollTimeoutRef.current) {
                clearTimeout(scrollTimeoutRef.current);
                scrollTimeoutRef.current = null;
            }
            stopRealtime();
        };
    }, [chatKey, expertId, studentId, scrollToLatest, retryCount, updateDeletedIds]));

    const expertName = profile?.name;
    const studentName = visibleStudentProfile?.name;
    // Ek hi bhejne ka rasta: naya message aur fail hue ka retry
    // dono yahin se jaate hain. Retry mein wahi id jaati hai,
    // isliye server par pehle se ho to duplicate nahi banta.
    const attemptSend = useCallback(async (
        text: string,
        tempId: string,
        replySnapshot: ReplyTarget | null,
    ) => {
        if (!chatKey || !expertId || !studentId) return;
        try {
            // Auth check ka alag network roundtrip message late karta tha;
            // session local hai aur RLS server par final rok hai.
            const cipherText = await encryptForUser(expertId, studentId, text);
            const { outcome, data, errorCode, id: sentMessageId } = await sendChatMessage(
                async (payload) => {
                    const { data: saved, error } = await supabase
                        .from('messages')
                        .insert([payload])
                        .select()
                        .maybeSingle();
                    return { data: saved, error };
                },
                {
                    senderId: expertId,
                    receiverId: studentId,
                    senderName: expertName || 'Expert',
                    senderType: 'EXPERT',
                    message: cipherText,
                    id: tempId,
                    replyTo: replySnapshot?.id ?? null,
                },
            );
            if (outcome === 'failed') {
                logger.warn('Message insert failed', { code: errorCode });
                throw new Error('Message could not be sent');
            }
            // Activity log: sirf kis se baat hui, message ka text kabhi nahi.
            void recordAudit('message.send', 'profiles', studentId, { partner_name: studentName ?? null });
            if (activeChatRef.current !== chatKey) return;

            if (data) {
                // Optimistic copy usi jagah pakki hoti hai, message hilta nahi.
                setMessages(previous => {
                    const displayRow = { ...data, message: text };
                    const next = previous.map(item =>
                        item.id === tempId || item.id === data.id ? displayRow : item);
                    saveCachedMessages(expertId, studentId, next);
                    return next;
                });
                // Push is best-effort; the message was already persisted.
                void notifyNewMessage(studentId, expertId, data.id)
                    .catch(() => logger.warn('Message push notification unavailable'));
            } else {
                // Row wapas na aaye tab bhi push bhej do, warna
                // Expert ke message par notification nahi jaata tha.
                void notifyNewMessage(studentId, expertId, sentMessageId)
                    .catch(() => logger.warn('Message push notification unavailable'));
                // Row wapas nahi aayi par message ja chuka hai:
                // fail wala nishan hata do, poll mila lega.
                setMessages(previous => {
                    const next = applySendState(previous, tempId, null);
                    saveCachedMessages(expertId, studentId, next);
                    return next;
                });
            }
            setDisplayedChatKey(chatKey);
            scrollToLatest(true);
        } catch (error) {
            if (activeChatRef.current === chatKey) {
                // Fail hua message screen par hi rehta hai, "Not
                // sent. Tap to retry" ke saath: text nahi khota,
                // dusra draft bhi nahi mitta.
                setMessages(previous => {
                    const next = applySendState(previous, tempId, 'failed');
                    saveCachedMessages(expertId, studentId, next);
                    return next;
                });
                if (error instanceof PrivateDataLockedError) {
                    Alert.alert('Message not sent', error.message);
                }
            }
        }
    }, [chatKey, expertId, studentId, expertName, studentName, scrollToLatest]);

    const sendMessage = useCallback(async () => {
        if (!online) {
            Alert.alert('No internet', 'You are offline. Your message is kept here; send it when internet is back.');
            return;
        }
        const text = newMessage.trim();
        const checked = validateChatMessage(text);
        if (!checked.ok) {
            Alert.alert('Error', checked.error);
            return;
        }
        if (!chatKey || !expertId || !studentId || !chatReady) {
            Alert.alert('Error', 'Missing expert or student information');
            return;
        }
        if (sendInFlightRef.current) return;
        sendInFlightRef.current = true;
        setIsSending(true);
        const replySnapshot = replyTarget;
        setReplyTarget(null);
        const tempId = generateIdempotencyKey();
        setMessages(previous => [...previous, {
            id: tempId, sender_id: expertId, receiver_id: studentId,
            sender_name: expertName || 'Expert', sender_type: 'EXPERT',
            message: text, created_at: new Date().toISOString(), is_read: false,
            reply_to: replySnapshot?.id ?? null,
            send_state: 'sending',
        } as ChatMessage]);
        setNewMessage('');
        scrollToLatest(true);
        try {
            await attemptSend(text, tempId, replySnapshot);
        } finally {
            sendInFlightRef.current = false;
            setIsSending(false);
        }
    }, [online, newMessage, chatKey, expertId, studentId, chatReady,
        replyTarget, expertName, scrollToLatest, attemptSend]);

    // Fail hue bubble par tap: wahi text, wahi id, wahi quote.
    const retryInFlightRef = useRef(new Set<string>());
    const deleteMessage = useCallback((item: ChatMessage) => {
        if (!expertId || !studentId || item.send_state) return;
        Alert.alert(
            'Delete message',
            'Delete this message from your account on all your devices? The other person keeps their copy.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete', style: 'destructive',
                    onPress: async () => {
                        const next = new Set(deletedIdsRef.current);
                        next.add(item.id);
                        updateDeletedIds(next);
                        setMessages(previous => {
                            const kept = previous.filter(message => message.id !== item.id);
                            saveCachedMessages(expertId, studentId, kept);
                            return kept;
                        });
                        await saveMessageDelete(expertId, studentId, item.id);
                    },
                },
            ],
        );
    }, [expertId, studentId, updateDeletedIds]);

    const retryMessage = useCallback((item: ChatMessage) => {
        if (!isFailedMessage(item) || retryInFlightRef.current.has(item.id)) return;
        if (!online) {
            Alert.alert('No internet', 'You are offline. Your message is kept here; retry when internet is back.');
            return;
        }
        if (!chatKey || !expertId || !studentId || !chatReady) return;
        retryInFlightRef.current.add(item.id);
        setMessages(previous => applySendState(previous, item.id, 'sending'));
        const replySnapshot = item.reply_to
            ? quoteFor(item, messagesById(visibleMessages), expertId, expertName, studentName)
                ?? { id: item.reply_to, senderId: studentId,
                     senderName: studentName || 'Student', text: '' }
            : null;
        void (async () => {
            try {
                await attemptSend(item.message, item.id, replySnapshot);
            } finally {
                retryInFlightRef.current.delete(item.id);
            }
        })();
    }, [online, chatKey, expertId, studentId, chatReady, visibleMessages,
        expertName, studentName, attemptSend]);

    const listItems = useMemo(
        () => withDateSeparators(visibleMessages), [visibleMessages]);
    const byId = useMemo(() => messagesById(visibleMessages), [visibleMessages]);
    const expertPictureIndex = profile?.profile_picture_index;
    const studentPictureIndex = visibleStudentProfile?.profile_picture_index;

    const handleReply = useCallback((item: ChatMessage) => {
        const target = toReplyTarget(item, expertId, expertName, studentName);
        if (target) setReplyTarget(target);
    }, [expertId, expertName, studentName]);

    const renderMessageItem = useCallback(({ item: listItem }: { item: ChatListItem<ChatMessage> }) => {
        if (listItem.kind === 'separator') {
            return (
                <View style={{ alignSelf: 'center', backgroundColor: '#E7E4FB', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 4, marginVertical: 8 }}>
                    <Text style={{ color: '#5B4BC4', fontSize: 12, fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{listItem.label}</Text>
                </View>
            );
        }
        const item = listItem.message;
        return (
            <MessageRow
                item={item}
                fromExpert={item.sender_id === expertId}
                quote={quoteFor(item, byId, expertId, expertName, studentName)}
                expertName={expertName}
                expertPictureIndex={expertPictureIndex}
                studentName={studentName}
                studentPictureIndex={studentPictureIndex}
                onReply={handleReply}
                onRetry={retryMessage}
                onDelete={deleteMessage}
            />
        );
    }, [byId, expertId, expertName, expertPictureIndex, studentName,
        studentPictureIndex, handleReply, retryMessage, deleteMessage]);

    const keyExtractor = useCallback(
        (item: ChatListItem<ChatMessage>) => item.id, []);
    const handleScroll = useCallback((event: {
        nativeEvent: {
            contentOffset: { y: number };
            layoutMeasurement: { height: number };
            contentSize: { height: number };
        };
    }) => {
        const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
        isNearBottomRef.current = isNearChatBottom({
            contentOffsetY: contentOffset.y,
            layoutHeight: layoutMeasurement.height,
            contentHeight: contentSize.height,
        });
    }, []);

    // Online/Last seen ek hi shared rule se (Student chat jaisa
    // hi 150s window), timer ke saath: window khatm hote hi
    // label khud Last seen ho jata hai, stale Online nahi rehta.
    const lastStudentMessageAt = useMemo(() => [...visibleMessages].reverse()
        .find(message => message.sender_id === studentId)?.created_at ?? null,
    [visibleMessages, studentId]);
    const studentPresence = usePresenceLabel(lastStudentMessageAt);
    const chatBodyState = resolveChatBodyState({
        messageCount: visibleMessages.length,
        initialLoadDone: !loading && chatKey !== null &&
            (displayedChatKey === chatKey || loadFailed),
        loadFailed,
    });
    const headerBio = cleanBio(visibleStudentProfile?.bio);

    return (
        <KeyboardAvoidingView
            style={[styles.container, { paddingBottom: keyboardInset, backgroundColor: '#F7F0FE' }]}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={0}
        >
            <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
            <ScreenHeader compact>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <BackButton onPress={() => router.back()} style={[styles.backButton, { marginBottom: 0 }]} accessibilityLabel="Go back" />
                <TouchableOpacity
                    style={styles.headerRow}
                    onPress={() => setBioSheetOpen(true)}
                    accessibilityRole="button"
                    accessibilityLabel={`View profile of ${visibleStudentProfile?.name ?? 'student'}`}
                    activeOpacity={0.7}
                >
                    <ChatAvatar
                        name={visibleStudentProfile?.name || 'Student'}
                        pictureIndex={visibleStudentProfile?.profile_picture_index}
                        size={44}
                        style={styles.headerAvatar}
                    />
                    <View style={styles.headerText}>
                        <Text style={[styles.headerTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{visibleStudentProfile?.name || 'Student'}</Text>
                        {!!headerBio && (
                            <Text style={[styles.headerBio, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                                {headerBio}
                            </Text>
                        )}
                        {studentPresence ? (
                            <View style={styles.presenceRow}>
                                {studentPresence === 'Online' ? (
                                    <View style={styles.onlineDot} />
                                ) : null}
                                <Text style={[styles.presenceText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                                    {studentPresence}
                                </Text>
                            </View>
                        ) : null}
                    </View>
                </TouchableOpacity>
                <ProfileBioSheet
                    visible={bioSheetOpen}
                    name={visibleStudentProfile?.name}
                    type={visibleStudentProfile?.type}
                    bio={visibleStudentProfile?.bio}
                    pictureIndex={visibleStudentProfile?.profile_picture_index}
                    onClose={() => setBioSheetOpen(false)}
                />
                </View>
            </ScreenHeader>

            {/* Student Info Card */}
            <View style={styles.studentInfoCard}>
                <Text style={[styles.studentInfoTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Student Information</Text>
                <View style={styles.infoRow}>
                    <Text style={[styles.infoLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Name:</Text>
                    <Text style={[styles.infoValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{visibleStudentProfile?.name || 'Not specified'}</Text>
                </View>
                <View style={styles.infoRow}>
                    <Text style={[styles.infoLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Registration:</Text>
                    <Text style={[styles.infoValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{visibleStudentProfile?.registration_number ?? 'Not specified'}</Text>
                </View>
                <View style={styles.infoRow}>
                    <Text style={[styles.infoLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Email:</Text>
                    <Text style={[styles.infoValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{visibleStudentProfile?.email || 'Not specified'}</Text>
                </View>
            </View>

            {/* Messages Area */}
            <View style={styles.messagesArea}>
                {chatBodyState === 'loading' ? (
                null
                ) : chatBodyState === 'error' ? (
                    <View style={styles.emptyContainer}>
                        <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Could Not Load Messages</Text>
                        <Text style={styles.emptyText}>
                            Check your connection and try again.
                        </Text>
                        <AutoRetry onRetry={() => {
                                setLoadFailed(false);
                                setLoading(true);
                                setRetryCount(count => count + 1);
                            }} />
                    </View>
                ) : visibleMessages.length === 0 ? (
                    <View style={styles.emptyContainer}>
                        <Ionicons name="chatbubbles-outline" size={44} color="#8B7AC8" />
                        <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Start Conversation</Text>
                        <Text style={styles.emptyText}>
                            No messages yet{visibleStudentProfile?.name ? ` with ${visibleStudentProfile.name}` : ''}.
                            Send the first message to start the conversation!
                        </Text>
                    </View>
                ) : (
                    <ChatFadeIn key={chatKey ?? 'chat'}>
                    <FlatList updateCellsBatchingPeriod={16}
                        ref={flatListRef}
                        data={listItems}
                        renderItem={renderMessageItem}
                        keyExtractor={keyExtractor}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                        initialNumToRender={15}
                        maxToRenderPerBatch={10}
                        windowSize={10}
                        removeClippedSubviews
                        style={styles.messagesList}
                        contentContainerStyle={styles.messagesContainer}
                        onScroll={handleScroll}
                        scrollEventThrottle={100}
                    />
                    </ChatFadeIn>
                )}
            </View>

            {replyTarget ? (
                <ReplyBar target={replyTarget} onCancel={() => setReplyTarget(null)} />
            ) : null}

            {/* Message Input */}
            <View style={[styles.inputContainer, { marginBottom: composerPaddingBottom }]}>
                <TextInput
                    style={styles.messageInput}
                    placeholder="Type your message..."
                    placeholderTextColor="#6E6A85"
                    value={newMessage}
                    onChangeText={setNewMessage}
                    multiline
                    maxLength={FIELD_LIMITS.chatMessage}
                    accessibilityLabel="Type your message"
                />
                <TouchableOpacity
                    style={[styles.sendButton, (isSending || newMessage.trim() === '') && { opacity: 0.6 }]}
                    onPress={sendMessage}
                    disabled={isSending || newMessage.trim() === ''}
                    accessibilityState={{ disabled: isSending || newMessage.trim() === '', busy: isSending }}
                >
                    <Text style={[styles.sendButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{isSending ? 'Sending...' : 'Send'}</Text>
                </TouchableOpacity>
            </View>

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
    },
    // Sirf jagah: arrow ka look shared BackButton ka hai. Purana pill
    // padding yahan raha to circle ke andar arrow dab jata tha.
    backButton: {
        alignSelf: 'flex-start',
        marginBottom: 15,
    },
    headerRow: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        marginLeft: 12,
    },
    headerAvatar: {
        marginRight: 10,
    },
    headerText: {
        flex: 1,
        minWidth: 0,
    },
    messageAvatar: {
        marginRight: 8,
    },
    headerTitle: {
        color: '#171233',
        fontSize: 18,
        fontWeight: 'bold',
    },
    headerBio: {
        color: '#5B4BC4',
        fontSize: 12,
        marginTop: 1,
    },
    presenceRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 1,
    },
    onlineDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: '#32BD70',
        marginRight: 6,
    },
    presenceText: {
        color: '#4B4560',
        fontSize: 12,
    },
    studentInfoCard: {
        backgroundColor: '#F7F0FE',
        margin: 20,
        padding: 15,
        borderRadius: 24,
        elevation: 2,
        shadowColor: '#8B7AC8',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
    },
    studentInfoTitle: {
        fontSize: 16,
        fontWeight: 'bold',
        color: '#4B4560',
        marginBottom: 10,
    },
    infoRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
    },
    infoLabel: {
        fontSize: 14,
        color: '#4B4560',
        fontWeight: '500',
        flex: 1,
        minWidth: 0,
        marginRight: 8,
    },
    infoValue: {
        fontSize: 14,
        color: '#171233',
        fontWeight: 'bold',
        flex: 2,
        minWidth: 0,
        textAlign: 'right',
    },
    messagesArea: {
        flex: 1,
        backgroundColor: 'transparent',
        marginHorizontal: 20,
        marginBottom: 10,
        borderRadius: 24,
        elevation: 0,
        shadowColor: '#8B7AC8',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0,
        shadowRadius: 2,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 40,
    },
    loadingText: {
        fontSize: 16,
        color: '#4B4560',
        fontStyle: 'italic',
    },
    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 40,
    },
    emptyIcon: {
        fontSize: 64,
        marginBottom: 20,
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
    messagesList: {
        flex: 1,
    },
    messagesContainer: {
        padding: 20,
    },
    messageItem: {
        marginVertical: 8,
        padding: 15,
        borderRadius: 24,
        maxWidth: '80%',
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
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 5,
    },
    senderName: {
        flex: 1,
        minWidth: 0,
        marginRight: 8,
        fontSize: 14,
        fontWeight: 'bold',
        color: '#171233',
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
    inputContainer: {
        flexDirection: 'row',
        backgroundColor: '#F7F0FE',
        marginHorizontal: 18,
        paddingHorizontal: 8,
        paddingTop: 8,
        paddingBottom: 8,
        borderWidth: 1,
        borderColor: '#EFE9FB',
        borderRadius: 32,
        alignItems: 'flex-end',
        elevation: 2,
        shadowColor: '#8B7AC8',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 4,
    },
    messageInput: {
        flex: 1,
        minWidth: 0,
        minHeight: 48,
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
        minHeight: 48,
        justifyContent: 'center',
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
});