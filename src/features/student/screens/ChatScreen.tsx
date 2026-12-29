import { topSafePadding } from '@/lib/topSafePadding';
import { useScreenCaptureProtection } from '@/lib/useScreenCaptureProtection';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { FIELD_LIMITS, validateChatMessage, validateText } from '@/lib/validation';
import { ChatMessage } from '@/types/Message';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import { notifyNewMessage } from '@/lib/backgroundNotifications';
import { chatAliasStorageKey } from '@/lib/chatAliasStorage';
import {isConversationMessage, isNearChatBottom, mergeChatMessages} from '@/lib/chatConversationSafety';
import { setActiveChatSenderId } from '@/lib/notificationNavigation';
import { ReportReasonHost } from '@/components/modals/ReportReasonHost';
import { parseChatParticipantReference } from '@/lib/chatParticipantSafety';
import {
  chatClearStorageKey,
  parseChatClearCutoff,
  isMessageVisibleAfterClear,
} from '@/lib/chatClearStorage';
import { fetchChatClearCutoff, saveChatClear } from '@/lib/chatClearSync';
import { fetchDeletedMessageIds, filterDeletedMessages, saveMessageDelete } from '@/lib/messageDeleteSync';
import { sendChatMessage } from '@/lib/sendChatMessage';
import { generateIdempotencyKey } from '@/lib/idempotency';
import { logger } from '@/lib/logger';
import { recordAudit } from '@/lib/integrity';
import {
  decryptMessageRows,
  decryptWithUser,
  encryptForUser,
  migratePlainSentMessages,
  onPrivateKeyUnlockSettled,
  PrivateDataLockedError,
} from '@/lib/privateData';
import { fetchPublicProfileByRegistration, fetchPublicProfilesByIds } from '@/lib/publicProfiles';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { useAdminBlockToggle } from '@/lib/useAdminBlockToggle';
import { promptBlock, promptReport } from '@/lib/reportPrompt';
import { withDateSeparators, type ChatListItem } from '@/lib/chatDates';
import { usePresenceLabel } from '@/lib/usePresenceLabel';
import { shouldCatchUp, shouldRetry, subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { ProfileBioSheet } from '@/components/chat/ProfileBioSheet';
import { cleanBio } from '@/lib/profileBio';
import { QuotedBlock, ReplyBar, SwipeToReply } from '@/components/chat/ReplyQuote';
import { messagesById, quoteFor, toReplyTarget, type ReplyTarget } from '@/lib/chatReply';
import { useComposerBottomPadding, useKeyboardComposerInset } from '@/lib/useComposerPadding';
import {
  peekCachedMessages, loadCachedMessages, saveCachedMessages,
  clearCachedConversation,
} from '@/lib/chatMessageCache';
import { resolveChatBodyState } from '@/lib/chatLoadState';
import { ChatFadeIn } from '@/components/chat/ChatFadeIn';
import { subscribeOnline, useOnline } from '@/lib/networkStatus';
import { AutoRetry } from '@/components/AutoRetry';
import { applySendState, isFailedMessage } from '@/lib/chatSendState';
import { isLockedText } from '@/lib/privateDataCrypto';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(30, 20);

const formatTime = (timestamp: string) => {
  const date = new Date(timestamp);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};




// Memoized message item component for better performance
const MessageItem = React.memo(({
  item,
  isSentByMe,
  displayName,
  pictureIndex,
  formatTime,
  quote,
  onReply,
  onRetry,
  onDelete
}: {
  item: ChatMessage;
  isSentByMe: boolean;
  displayName: string;
  pictureIndex: number | null;
  formatTime: (timestamp: string) => string;
  quote: ReplyTarget | null;
  onReply: (message: ChatMessage) => void;
  onRetry: (message: ChatMessage) => void;
  onDelete: (message: ChatMessage) => void;
}) => {
  const { width: windowWidth } = useWindowDimensions();
  return (
  <SwipeToReply onReply={() => onReply(item)}>
  <View style={[styles.messageContainer, isSentByMe ? styles.myMessageContainer : styles.theirMessageContainer]}>
    {!isSentByMe && (
      <ChatAvatar name={displayName} pictureIndex={pictureIndex} size={30} style={styles.profileImage} />
    )}

    <TouchableOpacity activeOpacity={1} onLongPress={() => onDelete(item)} accessibilityHint="Long press to delete this message" style={[styles.messageBubble, { maxWidth: windowWidth * 0.7 }, isSentByMe ? styles.myMessageBubble : styles.theirMessageBubble]}>
      {!isSentByMe && (
        <Text style={[styles.senderName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{displayName}</Text>
      )}
      {quote ? <QuotedBlock target={quote} onMine={isSentByMe} /> : null}
      <Text style={[styles.messageText, isSentByMe ? styles.myMessageText : styles.theirMessageText]}>
        {item.message}
      </Text>
      <Text style={[styles.messageTime, isSentByMe ? styles.myMessageTime : styles.theirMessageTime, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
        {formatTime(item.created_at)}
      </Text>
      {isSentByMe && isFailedMessage(item) ? (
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

    {isSentByMe && (
      <ChatAvatar name={displayName} pictureIndex={pictureIndex} size={30} style={styles.profileImage} />
    )}
  </View>
  </SwipeToReply>
  );
});
MessageItem.displayName = 'MessageItem';

export default function Chat() {
  useScreenCaptureProtection('student-chat');
  const params = useLocalSearchParams();
  const rawParticipantId = params.expertId || params.peerId || params.participantId;
  const participantId = typeof rawParticipantId === 'string' ? rawParticipantId : '';
  const participantName = (params.expertName || params.peerName || params.participantName) as string;
  const routePictureIndex = typeof params.participantPictureIndex === 'string' &&
    params.participantPictureIndex.trim() !== ''
    ? Number(params.participantPictureIndex) : null;

  const { session, loading: authLoading } = useAuth();
  const signedInUserId = session?.user.id ?? null;
  const activeAccountRef = useRef(signedInUserId);
  const { data: profile } = useProfile(signedInUserId);
  const { blockedIds, block, unblock } = useBlockedUsers(signedInUserId);
  // Admin yahan se block kare to wo admin-block hai (logout + login
  // band), personal block nahi. Baaki panels mein personal hi hai.
  const isAdminViewer = String(profile?.type ?? '').toUpperCase() === 'ADMIN';
  const { toggleBlock: toggleAdminBlock } = useAdminBlockToggle(
    isAdminViewer ? signedInUserId : null);

  // State to store the resolved participant UUID (in case participantId is a registration number)
  const [resolvedContact, setResolvedContact] = useState<{ request: string; id: string } | null>(null);
  // Never reuse a prior route's resolved UUID before the new lookup finishes.
  const resolvedParticipantId = resolvedContact?.request === participantId ? resolvedContact.id : null;
  const isContactBlocked = Boolean(resolvedParticipantId && blockedIds.has(resolvedParticipantId));
  const activeContactRef = useRef(resolvedParticipantId);
  // Messages profile ke load hone ka wait nahi karte: session hi kaafi
  // hai, naam/photo baad mein aa jaate hain.
  const chatKey = signedInUserId && resolvedParticipantId &&
    resolvedParticipantId !== signedInUserId ? signedInUserId + ':' + resolvedParticipantId : null;
  const activeChatKeyRef = useRef(chatKey);
  const [displayedChatKey, setDisplayedChatKey] = useState<string | null>(null);
  // Pehla load pura hone tak empty state nahi: loading dikhega.
  const [settledChatKey, setSettledChatKey] = useState<string | null>(null);
  const [failedChatKey, setFailedChatKey] = useState<string | null>(null);
  const displayedChatKeyRef = useRef<string | null>(null);
  // Async callbacks (realtime/poll/send) latest account/contact/chat
  // refs se padhte hain; commit ke turant baad sync, render me nahi.
  useLayoutEffect(() => {
    activeAccountRef.current = signedInUserId;
    activeContactRef.current = resolvedParticipantId;
    activeChatKeyRef.current = chatKey;
    displayedChatKeyRef.current = displayedChatKey;
  });
  const latestChatRequest = useRef(0);
  const hasMoreOlderRef = useRef(false);
  const loadingOlderRef = useRef(false);
  const latestStatusRequest = useRef(0);
  const clearCutoffRef = useRef<{ key: string; cutoff: number | null } | null>(null);
  // Render visible list isi state se filter hoti hai; ref async
  // callbacks ke liye hai. Dono hamesha saath badalte hain.
  const [clearCutoff, setClearCutoffState] =
    useState<{ key: string; cutoff: number | null } | null>(null);
  const updateClearCutoff = useCallback(
    (next: { key: string; cutoff: number | null } | null) => {
      clearCutoffRef.current = next;
      setClearCutoffState(next);
    }, []);
  const clearInFlightRef = useRef<string | null>(null);
  // Ek-ek message delete (account tombstone): sab device sync.
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(new Set());
  const deletedIdsRef = useRef<ReadonlySet<string>>(new Set());
  const updateDeletedIds = useCallback((next: ReadonlySet<string>) => {
    deletedIdsRef.current = next;
    setDeletedIds(next);
  }, []);
  const [isResolvingId, setIsResolvingId] = useState(true);
  const [participantPicture, setParticipantPicture] =
    useState<{ key: string; index: number | null } | null>(null);
  // Saamne wale ka public profile (naam/role/bio) header aur popup ke liye.
  const [participantPublic, setParticipantPublic] =
    useState<{ key: string; name: string | null; type: string | null; bio: string | null } | null>(null);
  const [bioSheetOpen, setBioSheetOpen] = useState(false);

  // Contact/account badalte hi purana resolved id render me hi hatao.
  const resolveKey = `${participantId}:${signedInUserId ?? ''}`;
  const [prevResolveKey, setPrevResolveKey] = useState(resolveKey);
  if (prevResolveKey !== resolveKey) {
    setPrevResolveKey(resolveKey);
    setResolvedContact(null);
    setIsResolvingId(true);
  }

  // Reject malformed IDs and ignore late results after account/contact switching.
  useEffect(() => {
    let active = true;

    const resolveContact = async () => {
      try {
        if (!signedInUserId) return;
        const reference = parseChatParticipantReference(participantId);
        if (!reference) {
          if (active && participantId) {
            Alert.alert('Invalid contact', 'This chat link is not valid.');
            router.back();
          }
          return;
        }
        if (reference.kind === 'uuid') {
          if (active) setResolvedContact({ request: participantId, id: reference.id });
          return;
        }
        const { data: identity, error: identityError } = await supabase.auth.getUser();
        if (identityError || identity.user?.id !== signedInUserId || !active) return;

        const { data: contact, error } = await fetchPublicProfileByRegistration(
          reference.registrationNumber,
        );
        if (!active) return;

        const { data: latest, error: latestError } = await supabase.auth.getUser();
        if (latestError || latest.user?.id !== signedInUserId || !active) return;

        if (error || !contact || parseChatParticipantReference(contact.id)?.kind !== 'uuid') {
          Alert.alert('Contact unavailable', 'Could not find this participant.');
          router.back();
          return;
        }
        setResolvedContact({ request: participantId, id: contact.id });
      } catch {
        if (active) {
          Alert.alert('Contact unavailable', 'Could not load this chat.');
          router.back();
        }
      } finally {
        if (active) setIsResolvingId(false);
      }
    };
    void resolveContact();
    return () => { active = false; };
  }, [participantId, signedInUserId]);

  // Saamne wale ki asli DP unki profile se aati hai.
  useEffect(() => {
    if (!chatKey || !resolvedParticipantId || !signedInUserId) return;
    let active = true;
    void fetchPublicProfilesByIds([resolvedParticipantId]).then(({ data, error }) => {
      if (!active || error) return;
      const found = data.find((row) => row.id === resolvedParticipantId);
      if (!found) return;
      setParticipantPicture({
        key: chatKey,
        index: typeof found.profile_picture_index === 'number'
          ? found.profile_picture_index : null,
      });
      setParticipantPublic({
        key: chatKey, name: found.name, type: found.type, bio: found.bio ?? null,
      });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [chatKey, resolvedParticipantId, signedInUserId]);

  // Validation check
  useEffect(() => {
    if (!participantId) {
      logger.error('No participantId provided. Params:', params);
      Alert.alert('Error', 'Cannot load chat. Participant information is missing.');
      router.back();
    }
  }, [participantId, params]);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const visibleChatMessages = useMemo(() => (
    chatKey && displayedChatKey === chatKey && clearCutoff?.key === chatKey
      ? filterDeletedMessages(chatMessages.filter(message =>
          // Block ke baad bhi purane messages dikhte rehte hain,
          // kisi panel mein hide nahi hote.
          isMessageVisibleAfterClear(message, clearCutoff.cutoff)), deletedIds)
      : []
  ), [chatKey, displayedChatKey, clearCutoff, chatMessages, deletedIds]);
  const [newMessage, setNewMessage] = useState('');
  const composerPaddingBottom = useComposerBottomPadding();
  const keyboardInset = useKeyboardComposerInset();
  const online = useOnline();
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [isSending, setIsSending] = useState(false);
  // State updates are asynchronous: guard rapid taps before the next render.
  const sendRequestInFlight = useRef(false);
  // Ek fail hue message par baar-baar tap se do retry na chalein.
  const retryInFlightRef = useRef(new Set<string>());
  // Presence ka sirf aakhri aaye message ka time rakho; Online/
  // Last seen ka label ek hi shared rule (usePresenceLabel) se
  // banta hai, Expert chat jaisa hi, timer ke saath.
  const [participantLastMessageAt, setParticipantLastMessageAt] =
    useState<string | null>(null);
  const participantPresence = usePresenceLabel(participantLastMessageAt);
  const participantOnline = participantPresence === 'Online';
  const [alias, setAlias] = useState<string | null>(null);
  const [aliasOwnerKey, setAliasOwnerKey] = useState<string | null>(null);
  const visibleAlias = chatKey && aliasOwnerKey === chatKey ? alias : null;

  // Chat badalte hi purane account/contact ka sab kuch render me hi
  // saaf: nickname, messages, draft, status ek frame bhi nahi dikhega.
  const [prevChatKey, setPrevChatKey] = useState(chatKey);
  if (prevChatKey !== chatKey) {
    setPrevChatKey(chatKey);
    setAlias(null);
    setAliasOwnerKey(null);
    setClearCutoffState(null);
    setChatMessages([]);
    setDisplayedChatKey(null);
    setSettledChatKey(null);
    setFailedChatKey(null);
    setNewMessage('');
    setReplyTarget(null);
    setParticipantLastMessageAt(null);
  }

  useEffect(() => {
    // Purani chat ke in-flight loads ab publish nahi kar sakte.
    latestChatRequest.current += 1;
    latestStatusRequest.current += 1;
    clearCutoffRef.current = null;
  }, [chatKey]);
  const [showChangeNameModal, setShowChangeNameModal] = useState(false);
  const [tempAlias, setTempAlias] = useState('');
  const [showOptionsModal, setShowOptionsModal] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  // Auto-scroll on new messages only while the reader is at the bottom.
  const isNearBottomRef = useRef(true);
  const autoRefreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Memoized functions for better performance
  const handleBackPress = useCallback(() => {
    router.back();
  }, []);

  const handleMenuPress = useCallback(() => {
    setShowOptionsModal(true);
  }, []);

  const handleOptionsClose = useCallback(() => {
    setShowOptionsModal(false);
  }, []);

  const handleChangeNamePress = useCallback(() => {
    setShowOptionsModal(false);
    setTempAlias(visibleAlias || participantName || '');
    setShowChangeNameModal(true);
  }, [visibleAlias, participantName]);

  const handleChangeNameClose = useCallback(() => {
    setShowChangeNameModal(false);
  }, []);

  // Header/message DP: participant ki saved photo, apni saved photo.
  const participantPictureIndex = participantPicture?.key === chatKey
    ? participantPicture.index
    : routePictureIndex;
  const ownPictureIndex = typeof profile?.profile_picture_index === 'number'
    ? profile.profile_picture_index : null;
  // Name gets the same key check as bio/type: without it, the previous
  // contact's name flashed in the header after switching chats.
  const participantPublicName = participantPublic?.key === chatKey
    ? participantPublic.name : null;
  const participantBio = participantPublic?.key === chatKey
    ? cleanBio(participantPublic.bio) : '';
  const participantType = participantPublic?.key === chatKey
    ? participantPublic.type : null;

  const loadAlias = useCallback(async () => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    if (!owner || owner !== activeAccountRef.current || !contact) return;
    try {
      const stored = await AsyncStorage.getItem(chatAliasStorageKey(owner, contact));
      if (activeAccountRef.current === owner && activeContactRef.current === contact) {
        setAlias(stored || null);
        setAliasOwnerKey(owner + ':' + contact);
      }
    } catch {
      logger.warn('Unable to load chat nickname');
    }
  }, [signedInUserId, resolvedParticipantId]);

  const saveAlias = useCallback(async (value: string) => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    if (!owner || owner !== activeAccountRef.current || !contact) return;
    try {
      await AsyncStorage.setItem(chatAliasStorageKey(owner, contact), value);
      if (activeAccountRef.current === owner && activeContactRef.current === contact) {
        setAlias(value);
        setAliasOwnerKey(owner + ':' + contact);
      }
    } catch {
      logger.warn('Unable to save chat nickname');
    }
  }, [signedInUserId, resolvedParticipantId]);

  // This is recent activity in THIS conversation, not global presence.
  const updateParticipantStatusFromMessages = useCallback(async () => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    const key = chatKey;
    const request = ++latestStatusRequest.current;
    if (!owner || !contact || !key) return;
    try {
      const { data, error } = await supabase
        .from('messages')
        .select('created_at')
        .eq('sender_id', contact)
        .eq('receiver_id', owner)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (activeChatKeyRef.current !== key || request !== latestStatusRequest.current) return;
      if (error || !data?.created_at ||
          !Number.isFinite(Date.parse(data.created_at))) {
        setParticipantLastMessageAt(null);
        return;
      }
      setParticipantLastMessageAt(data.created_at);
    } catch {
      if (activeChatKeyRef.current === key && request === latestStatusRequest.current) {
        setParticipantLastMessageAt(null);
      }
    }
  }, [signedInUserId, resolvedParticipantId, chatKey]);

  // Opening the chat reads everything the contact sent; realtime arrivals
  // while it stays open are read too.
  const markIncomingAsRead = useCallback(async (owner: string, contact: string, key: string) => {
    try {
      const { error } = await supabase
        .from('messages')
        .update({ is_read: true })
        .eq('sender_id', contact)
        .eq('receiver_id', owner)
        .eq('is_read', false);
      if (!error && activeChatKeyRef.current === key) {
        setChatMessages(prev => prev.map(message =>
          message.sender_id === contact && !message.is_read
            ? { ...message, is_read: true }
            : message));
      }
    } catch {
      // Read receipts are best effort; history stays visible either way.
    }
  }, []);

  const loadChatMessages = useCallback(async () => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    const key = chatKey;
    const request = ++latestChatRequest.current;
    if (!owner || !contact || !key) return;
    // Cache turant dikhao (memory se bina wait), server peeche se.
    const cached = peekCachedMessages(owner, contact);
    if (cached.length > 0 && displayedChatKeyRef.current !== key) {
      updateClearCutoff({ key, cutoff: null });
      setChatMessages(cached);
      setDisplayedChatKey(key);
      setTimeout(() => {
        if (activeChatKeyRef.current === key) {
          flatListRef.current?.scrollToEnd({ animated: false });
        }
      }, 0);
    }
    try {
      // Clear marker aur phone cache ek saath; auth check ke liye alag
      // network roundtrip nahi (session local hai, RLS server par hai) —
      // wahi do extra roundtrip chat ko 1-2 second late karte the.
      const [clearRaw, deleted, storedCache] = await Promise.all([
        fetchChatClearCutoff(owner, contact),
        fetchDeletedMessageIds(owner),
        cached.length > 0 ? Promise.resolve(cached)
          : loadCachedMessages(owner, contact),
      ]);
      const cutoff = clearRaw;
      if (activeChatKeyRef.current !== key || clearInFlightRef.current === key) return;
      updateDeletedIds(deleted);
      const visibleCache = filterDeletedMessages(storedCache.filter(message =>
        isMessageVisibleAfterClear(message, cutoff)), deleted);
      if (visibleCache.length > 0 && displayedChatKeyRef.current !== key) {
        updateClearCutoff({ key, cutoff });
        setChatMessages(visibleCache);
        setDisplayedChatKey(key);
        setTimeout(() => {
          if (activeChatKeyRef.current === key) {
            flatListRef.current?.scrollToEnd({ animated: false });
          }
        }, 0);
      }
      const { data, error } = await supabase
        .from('messages')
        .select('id,sender_id,receiver_id,sender_name,sender_type,message,created_at,is_read,reply_to')
        .or(`and(sender_id.eq.${owner},receiver_id.eq.${contact}),and(sender_id.eq.${contact},receiver_id.eq.${owner})`)
        .order('created_at', { ascending: false }).limit(100);
      if (error) throw new Error('Chat unavailable');
      hasMoreOlderRef.current = (data ?? []).length >= 100;
      if (activeAccountRef.current !== owner || activeChatKeyRef.current !== key ||
          request !== latestChatRequest.current || clearInFlightRef.current === key) return;
      const rawConversation = filterDeletedMessages(((data ?? []) as ChatMessage[]).slice().reverse().filter((msg: ChatMessage) =>
        isConversationMessage(msg, owner, contact) &&
        isMessageVisibleAfterClear(msg, cutoff)), deleted);
      // Database mein ciphertext hai; screen ke liye yahin decrypt.
      // Mere purane plain messages encrypt karke badal bhi do.
      void migratePlainSentMessages(rawConversation, owner);
      const conversation = await decryptMessageRows(rawConversation, owner);
      if (activeAccountRef.current !== owner || activeChatKeyRef.current !== key ||
          request !== latestChatRequest.current) return;
      updateClearCutoff({ key, cutoff });
      const firstLoad = displayedChatKeyRef.current !== key;
      // Poll merge: optimistic/realtime messages survive the snapshot.
      setChatMessages(prev => {
        const merged = filterDeletedMessages(mergeChatMessages(conversation, prev), deleted);
        saveCachedMessages(owner, contact, merged);
        return merged;
      });
      setDisplayedChatKey(key);
      setSettledChatKey(key);
      setFailedChatKey(null);
      if (conversation.some(message => message.sender_id === contact && !message.is_read)) {
        void markIncomingAsRead(owner, contact, key);
      }
      if (firstLoad || isNearBottomRef.current) {
        setTimeout(() => {
          if (activeChatKeyRef.current === key) {
            flatListRef.current?.scrollToEnd({ animated: false });
          }
        }, 100);
      }
    } catch {
      // A failed poll keeps the history already on screen.
      if (activeChatKeyRef.current === key && request === latestChatRequest.current) {
        logger.warn('Chat refresh failed; keeping loaded history');
        if (displayedChatKeyRef.current !== key) {
          setSettledChatKey(key);
          setFailedChatKey(key);
        }
      }
    }
  }, [signedInUserId, resolvedParticipantId, chatKey, markIncomingAsRead,
    updateClearCutoff, updateDeletedIds]);

  // Upar scroll par purane message: 100 ki hard limit nahi, page-page
  // karke poori history khulti hai, order aur duplicate sahi rehte hain.
  const loadOlderMessages = useCallback(async () => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    const key = chatKey;
    const oldest = chatMessages[0];
    if (!owner || !contact || !key || !oldest || !hasMoreOlderRef.current ||
        loadingOlderRef.current || displayedChatKey !== key) return;
    loadingOlderRef.current = true;
    try {
      const { data, error } = await supabase
        .from('messages')
        .select('id,sender_id,receiver_id,sender_name,sender_type,message,created_at,is_read,reply_to')
        .or(`and(sender_id.eq.${owner},receiver_id.eq.${contact}),and(sender_id.eq.${contact},receiver_id.eq.${owner})`)
        .lt('created_at', oldest.created_at)
        .order('created_at', { ascending: false }).limit(100);
      if (error || activeChatKeyRef.current !== key) return;
      hasMoreOlderRef.current = (data ?? []).length >= 100;
      const cutoff = clearCutoffRef.current?.key === key ? clearCutoffRef.current.cutoff : null;
      const rawOlder = filterDeletedMessages(((data ?? []) as ChatMessage[]).slice().reverse().filter((msg: ChatMessage) =>
        isConversationMessage(msg, owner, contact) &&
        isMessageVisibleAfterClear(msg, cutoff)), deletedIdsRef.current);
      const older = await decryptMessageRows(rawOlder, owner);
      if (activeChatKeyRef.current !== key) return;
      setChatMessages(prev => {
        const seen = new Set(prev.map(msg => msg.id));
        return [...older.filter(msg => !seen.has(msg.id)), ...prev];
      });
    } catch {
      // Purane load fail ho to screen par jo hai wahi rehta hai.
    } finally {
      loadingOlderRef.current = false;
    }
  }, [signedInUserId, resolvedParticipantId, chatKey, chatMessages,
    displayedChatKey]);

  const setupRealtimeSubscription = useCallback(() => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    const key = chatKey;
    if (!key || !owner || !contact) return undefined;

    // Postgres Changes supports a single-column filter per subscription.
    // Use two filters so both incoming and outgoing messages (other device)
    // are delivered; the shared callback validates both chat participants.
    const onMessageInserted = async (payload: { new: Record<string, unknown> }) => {
          const rawMessage = payload.new as unknown as ChatMessage;
          const newMessage = {
            ...rawMessage,
            message: await decryptWithUser(owner, contact, rawMessage.message),
          };
          if (activeChatKeyRef.current !== key || activeAccountRef.current !== owner ||
              activeContactRef.current !== contact || clearInFlightRef.current === key ||
              clearCutoffRef.current?.key !== key ||
              !isConversationMessage(newMessage, owner, contact) ||
              deletedIdsRef.current.has(newMessage.id) ||
              !isMessageVisibleAfterClear(newMessage, clearCutoffRef.current.cutoff)) return;
          setChatMessages(prev => {
            const existing = prev.find(msg => msg.id === newMessage.id);
            if (!existing) return [...prev, newMessage];
            // Wahi id server se aa gayi: fail/bheja-ja-raha
            // bubble pakka ho jata hai, duplicate nahi banta.
            // Asal text screen par ho to "Private" se na badlo.
            if (!isLockedText(newMessage.message) &&
                (existing.send_state || isLockedText(existing.message))) {
              return prev.map(msg => msg.id === newMessage.id ? newMessage : msg);
            }
            return prev;
          });
          if (isNearBottomRef.current) {
            setTimeout(() => {
              flatListRef.current?.scrollToEnd({ animated: true });
            }, 50);
          }

          // Incoming while this chat is open: no local notification
          // (the message is already on screen).
          if (newMessage.sender_id === resolvedParticipantId) {
            // Purane message ka UPDATE aakhri samay peeche na
            // le jaye: sirf naya samay hi rakho.
            setParticipantLastMessageAt(current =>
              !current || Date.parse(newMessage.created_at) >= Date.parse(current)
                ? newMessage.created_at : current);
            void markIncomingAsRead(owner, contact, key);
          }
    };

    // Channel band/error ho to backoff ke saath khud dobara
    // judta hai; 60s poll backup pehle jaisa hi hai.
    return subscribeWithResubscribe(
      () => supabase
        .channel(uniqueChannelName(`chat_messages_${owner}_${contact}`))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_clears', filter: `owner_id=eq.${owner}` }, () => { void loadChatMessages(); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'message_deletes', filter: `owner_id=eq.${owner}` }, () => { void loadChatMessages(); })
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `receiver_id=eq.${owner}`,
        }, onMessageInserted)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `sender_id=eq.${owner}`,
        }, onMessageInserted)
        // Sender ne message dobara encrypt kiya ho (recipient ki
        // key baad mein mili) to "Private" wahi khule chat mein
        // asal text ban jata hai, dobara kholna nahi padta.
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `receiver_id=eq.${owner}`,
        }, onMessageInserted)
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `sender_id=eq.${owner}`,
        }, onMessageInserted),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        // Catch up on connect/reconnect; poll faster while socket is down.
        if (shouldCatchUp(status)) void loadChatMessages();
        else if (shouldRetry(status)) void loadChatMessages();
      },
    );
  }, [signedInUserId, resolvedParticipantId, chatKey, loadChatMessages,
    markIncomingAsRead]);

  const sendMessage = useCallback(async (messageText?: string, tempId?: string, replySnapshot?: ReplyTarget | null) => {
    const text = messageText || newMessage.trim();
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    const key = chatKey;
    if (!owner || !contact || !key || displayedChatKey !== key) return;
    if (!validateChatMessage(text).ok) return;

    try {
      // Plain kabhi database mein nahi: pehle encrypt, phir insert.
      const cipherText = await encryptForUser(owner, contact, text);
      const { outcome, data, errorCode, id: sentMessageId } = await sendChatMessage(
        async (payload) => {
          const { data: saved, error } = await supabase.from('messages')
            .insert([payload])
            .select()
            .maybeSingle();
          return { data: saved, error };
        },
        {
          senderId: owner,
          receiverId: contact,
          senderName: profile?.name,
          senderType: profile?.type,
          message: cipherText,
          id: tempId,
          replyTo: replySnapshot?.id ?? null,
        },
      );
      if (outcome === 'failed') {
        logger.warn('Message insert failed', { code: errorCode });
        throw new Error('Message could not be sent');
      }
      // Activity log on the real send success only: who was messaged,
      // never the message text.
      void recordAudit('message.send', 'profiles', contact, {
        partner_name: participantName || null,
      });
      // Push pehle: chat screen badal gayi ho tab bhi band-app
      // notification jaana chahiye, screen ki haalat se push
      // ka koi lena-dena nahi.
      void notifyNewMessage(contact, owner, sentMessageId);
      if (activeChatKeyRef.current !== key) return;

      if (outcome === 'sent-unreturned') {
        // Insert succeeded but the saved row was not returned; keep the
        // optimistic copy and let polling/realtime reconcile it.
        // Fail wala nishan hata do: message ja chuka hai.
        if (tempId) {
          setChatMessages(prev => {
            const next = applySendState(prev, tempId, null);
            saveCachedMessages(owner, contact, next);
            return next;
          });
        }
        void loadChatMessages();
      } else if (data) {
        // Optimistic copy usi jagah pakki hoti hai: message idhar-udhar
        // nahi hilta, isliye bheja message turant aur sthir dikhta hai.
        setChatMessages(prev => {
          const displayRow = { ...data, message: text };
          const next = prev.some(item => item.id === data.id)
            ? prev.map(item => item.id === data.id ? displayRow : item)
            : prev.map(item => item.id === tempId ? displayRow : item);
          saveCachedMessages(owner, contact, next);
          return next;
        });
      }
      if (!messageText) setNewMessage('');
      if (!tempId) {
        setTimeout(() => {
          if (activeChatKeyRef.current === key) {
            flatListRef.current?.scrollToEnd({ animated: true });
          }
        }, 100);
      }
    } catch (error) {
      if (activeChatKeyRef.current === key) {
        // Fail hua message screen par hi rehta hai, "Not sent.
        // Tap to retry" ke saath: text bhi nahi khota aur dusra
        // draft likha ho to woh bhi nahi mitta. Retry usi id se
        // jaata hai, duplicate nahi banta.
        if (tempId) {
          setChatMessages(prev => {
            const next = applySendState(prev, tempId, 'failed');
            saveCachedMessages(owner, contact, next);
            return next;
          });
        } else {
          setNewMessage(current => current || text);
        }
        // Band private data wali wajah bubble se samajh nahi
        // aati, isliye sirf usi par saaf message dikhao.
        if (error instanceof PrivateDataLockedError) {
          Alert.alert('Message not sent', error.message);
        }
      }
    }
  }, [newMessage, signedInUserId, resolvedParticipantId, chatKey,
    displayedChatKey, profile?.name, profile?.type, participantName,
    loadChatMessages]);

  const handleSaveAlias = useCallback(() => {
    // Empty clears the nickname; anything kept must be clean display text.
    const checked = validateText(tempAlias, {
      label: 'Display name', maxLength: INPUT_LIMITS.chatAlias, required: false,
    });
    if (!checked.ok) {
      Alert.alert('Invalid name', checked.error);
      return;
    }
    saveAlias(checked.value);
    setShowChangeNameModal(false);
    setTempAlias('');
    setShowOptionsModal(false);
  }, [tempAlias, saveAlias]);

  const handleSendMessage = useCallback(() => {
    if (!online) {
      // Offline mein message atke nahi: draft wahi rahe, saaf batao.
      Alert.alert('No internet', 'You are offline. Your message is kept here; send it when internet is back.');
      return;
    }
    if (newMessage.trim() === '' || sendRequestInFlight.current) return;
    if (!chatKey || displayedChatKey !== chatKey || profile?.id !== signedInUserId || !profile?.id) {
      Alert.alert('Please wait', 'Your profile is still loading. Your message is kept here; send it in a moment.');
      return;
    }

    if (!resolvedParticipantId) {
      Alert.alert('Error', 'Cannot send message. Recipient information is missing.');
      return;
    }

    // Validate before the optimistic insert: an invalid message (control
    // characters, over the limit) must never appear sent then vanish.
    const checked = validateChatMessage(newMessage);
    if (!checked.ok) {
      Alert.alert('Invalid message', checked.error);
      return;
    }

    sendRequestInFlight.current = true;
    setIsSending(true);
    const replySnapshot = replyTarget;
    const replyTo = replySnapshot?.id ?? null;

    // Immediate UI update for instant feedback
    const tempMessage = {
      // Asal message id hi optimistic id hai: save hone par
      // duplicate nahi banta, poll/realtime isi se milata hai.
      id: generateIdempotencyKey(),
      sender_id: profile.id,
      receiver_id: resolvedParticipantId,
      message: checked.value,
      created_at: new Date().toISOString(),
      sender_name: profile.name,
      sender_type: (profile.type || 'STUDENT') as never,
      reply_to: replyTo,
      send_state: 'sending' as const,
    };

    setChatMessages(prev => {
      const next = [...prev, tempMessage as ChatMessage];
      if (signedInUserId && resolvedParticipantId) {
        saveCachedMessages(signedInUserId, resolvedParticipantId, next);
      }
      return next;
    });
    const messageToSend = checked.value;
    setNewMessage('');
    setReplyTarget(null);

    // Scroll immediately
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 0);

    // Server ko turant bhejo: optimistic message pehle hi screen par
    // hai, interaction khatm hone ka wait message ko late karta tha.
    void (async () => {
      try {
        await sendMessage(messageToSend, tempMessage.id, replySnapshot);
      } finally {
        sendRequestInFlight.current = false;
        setIsSending(false);
      }
    })();
  }, [newMessage, profile, resolvedParticipantId, signedInUserId, chatKey, displayedChatKey, replyTarget, online, sendMessage]);

  // Fail hue bubble par tap: wahi text, wahi id, wahi quote.
  // Server par woh id pehle se ho to duplicate nahi banta,
  // wahi message pakka ho jata hai.
  const retryMessage = useCallback((item: ChatMessage) => {
    if (!isFailedMessage(item) || retryInFlightRef.current.has(item.id)) return;
    if (!online) {
      Alert.alert('No internet', 'You are offline. Your message is kept here; retry when internet is back.');
      return;
    }
    if (isContactBlocked) {
      Alert.alert('Cannot send message', 'You blocked this user. Unblock them from the chat options menu to send messages.');
      return;
    }
    if (!chatKey || displayedChatKey !== chatKey || !signedInUserId || !resolvedParticipantId) return;
    retryInFlightRef.current.add(item.id);
    setChatMessages(prev => applySendState(prev, item.id, 'sending'));
    const replySnapshot = item.reply_to
      ? quoteFor(item, messagesById(visibleChatMessages), signedInUserId, profile?.name,
          visibleAlias || participantName)
        ?? { id: item.reply_to, senderId: resolvedParticipantId,
             senderName: visibleAlias || participantName || 'User', text: '' }
      : null;
    void (async () => {
      try {
        await sendMessage(item.message, item.id, replySnapshot);
      } finally {
        retryInFlightRef.current.delete(item.id);
      }
    })();
  }, [online, isContactBlocked, chatKey, displayedChatKey, signedInUserId,
    resolvedParticipantId, profile?.name, visibleAlias, participantName,
    visibleChatMessages, sendMessage]);

  // Swipe/long-press: usi message ka quote laga kar jawab taiyaar.
  const startReply = useCallback((message: ChatMessage) => {
    const target = toReplyTarget(
      message, signedInUserId, profile?.name,
      visibleAlias || participantName,
    );
    if (target) setReplyTarget(target);
  }, [signedInUserId, profile?.name, visibleAlias, participantName]);

  // Pull-to-refresh handler
  const onRefresh = async () => {
    try {
      await Promise.all([
        loadChatMessages(),
        updateParticipantStatusFromMessages()
      ]);
    } catch (error) {
      logger.error('Error refreshing chat:', error);
    }
  };

  // Keep network polling and realtime updates active only while this chat is visible.
  // The previous separate effects performed duplicate initial loads and left a channel alive.
  useFocusEffect(
    useCallback(() => {
      if (!chatKey || !resolvedParticipantId) return;

      setActiveChatSenderId(resolvedParticipantId);
      void loadChatMessages();
      void updateParticipantStatusFromMessages();
      void loadAlias();

      // Internet wapas aate hi chat taaza ho jaye.
      const unsubscribeOnline = subscribeOnline((isOnline) => {
        if (isOnline) void loadChatMessages();
      });
      // Login wala unlock khatm hote hi chat dobara load: jo
      // message "Private" dikh raha tha woh asal ban jayega.
      const unsubscribeUnlock = onPrivateKeyUnlockSettled((settledUserId) => {
        if (settledUserId === signedInUserId) void loadChatMessages();
      });
      const unsubscribe = setupRealtimeSubscription();
      // Realtime se message turant append hota hai; poll sirf 60s
      // fallback hai. Participant status sirf focus/initial (upar)
      // aur pull-to-refresh par, har poll par nahi.
      autoRefreshIntervalRef.current = setInterval(() => {
        void loadChatMessages();
      }, 60000);

      return () => {
        setActiveChatSenderId(null);
        if (autoRefreshIntervalRef.current) {
          clearInterval(autoRefreshIntervalRef.current);
          autoRefreshIntervalRef.current = null;
        }
        unsubscribeOnline();
        unsubscribeUnlock();
        unsubscribe?.();
      };
    }, [resolvedParticipantId, chatKey, loadChatMessages,
      updateParticipantStatusFromMessages, loadAlias,
      setupRealtimeSubscription, signedInUserId])
  );

  // Ek message delete: sirf mere account se, sab device par.
  // Dusre bande ki copy rehti hai.
  const deleteMessage = useCallback((item: ChatMessage) => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    if (!owner || !contact || item.send_state) return;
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
            setChatMessages(prev => {
              const kept = prev.filter(message => message.id !== item.id);
              saveCachedMessages(owner, contact, kept);
              return kept;
            });
            await saveMessageDelete(owner, contact, item.id);
          },
        },
      ],
    );
  }, [signedInUserId, resolvedParticipantId, updateDeletedIds]);

  const clearChat = () => {
    const owner = signedInUserId;
    const contact = resolvedParticipantId;
    const key = chatKey;
    if (!owner || !contact || !key || profile?.id !== owner ||
        displayedChatKey !== key) return;

    // Close the options sheet first so the confirmation is not hidden
    // behind it.
    setShowOptionsModal(false);
    Alert.alert(
      'Clear Chat',
      'Hide existing messages on all your devices? The other person keeps their messages.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear chat',
          style: 'destructive',
          onPress: async () => {
            if (clearInFlightRef.current || activeChatKeyRef.current !== key) return;
            clearInFlightRef.current = key;
            try {
              const { data: identity, error: authError } = await supabase.auth.getUser();
              if (authError || identity.user?.id !== owner ||
                  activeChatKeyRef.current !== key) {
                throw new Error('Chat account changed');
              }

              // Persist first: never report success for an unconfirmed local write.
              const previous = clearCutoffRef.current?.key === key
                ? clearCutoffRef.current.cutoff ?? 0 : 0;
              const cutoff = Math.max(Date.now(), previous);
              await saveChatClear(owner, contact, cutoff);
              await clearCachedConversation(owner, contact);

              if (activeChatKeyRef.current !== key || activeAccountRef.current !== owner) return;
              latestChatRequest.current += 1;
              updateClearCutoff({ key, cutoff });
              setChatMessages([]);
              setDisplayedChatKey(key);
              setShowOptionsModal(false);
              Alert.alert('Chat cleared', 'Previous messages are hidden on all your devices.');
            } catch {
              if (activeChatKeyRef.current === key) {
                Alert.alert('Unable to clear chat', 'Please try again.');
              }
            } finally {
              if (clearInFlightRef.current === key) clearInFlightRef.current = null;
            }
          }
        }
      ]
    );
  };

  const handleScroll = useCallback((event: {
    nativeEvent: {
      contentOffset: { y: number };
      layoutMeasurement: { height: number };
      contentSize: { height: number };
    };
  }) => {
    const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
    if (contentOffset.y < 80) void loadOlderMessages();
    isNearBottomRef.current = isNearChatBottom({
      contentOffsetY: contentOffset.y,
      layoutHeight: layoutMeasurement.height,
      contentHeight: contentSize.height,
    });
  }, [loadOlderMessages]);

  // Keyboard khule to composer ke saath aakhri message bhi upar dikhe.
  useEffect(() => {
    if (keyboardInset > 0 && isNearBottomRef.current) {
      const timer = setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [keyboardInset]);
  // Optimized memoized message renderer
  const chatListItems = useMemo(() => withDateSeparators(visibleChatMessages), [visibleChatMessages]);
  const visibleById = useMemo(() => messagesById(visibleChatMessages), [visibleChatMessages]);
  const chatBodyState = resolveChatBodyState({
    messageCount: visibleChatMessages.length,
    initialLoadDone: settledChatKey === chatKey,
    loadFailed: failedChatKey === chatKey,
  });
  const renderMessage = useCallback(({ item: listItem }: { item: ChatListItem<ChatMessage> }) => {
    if (listItem.kind === 'separator') {
      return (
        <View style={{ alignSelf: 'center', backgroundColor: '#E7E4FB', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 4, marginVertical: 8 }}>
          <Text style={{ color: '#5B4BC4', fontSize: 12, fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{listItem.label}</Text>
        </View>
      );
    }
    const item = listItem.message;
    const isSentByMe = item.sender_id === profile?.id;
    const displayName = isSentByMe
      ? (profile?.name || item.sender_name)
      : (item.sender_id === resolvedParticipantId && visibleAlias ? visibleAlias : item.sender_name);
    const pictureIndex = isSentByMe ? ownPictureIndex : participantPictureIndex;

    return (
      <MessageItem
        item={item}
        isSentByMe={isSentByMe}
        displayName={displayName}
        pictureIndex={pictureIndex}
        formatTime={formatTime}
        quote={quoteFor(item, visibleById, signedInUserId, profile?.name,
          visibleAlias || participantName)}
        onReply={startReply}
        onRetry={retryMessage}
        onDelete={deleteMessage}
      />
    );
  }, [profile, resolvedParticipantId, visibleAlias, ownPictureIndex, participantPictureIndex,
    visibleById, signedInUserId, participantName, startReply, retryMessage, deleteMessage]);

  // Memoized message key extractor for better FlatList performance
  const keyExtractor = useCallback((item: ChatListItem<ChatMessage>) => item.id, []);

  // No session, or the participant is yourself: say so plainly with a
  // way back instead of an endless "Loading chat...".
  if ((!authLoading && !signedInUserId) ||
      (signedInUserId && resolvedParticipantId === signedInUserId)) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={{ paddingHorizontal: 16, paddingTop: HEADER_TOP_PADDING }}>
          <BackButton onPress={handleBackPress} style={styles.backButton} accessibilityLabel="Go back" />
        </View>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32 }}>
          <Text style={{ fontSize: 16, color: '#4B4560', textAlign: 'center' }}>
            {!signedInUserId
              ? 'You are not logged in. Please log in again to open this chat.'
              : 'This is your own account, so there is no chat to open here.'}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  // Show loading while resolving participant ID
  if (isResolvingId || !resolvedParticipantId) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={{ flex: 1 }} />
      </SafeAreaView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, paddingBottom: keyboardInset, backgroundColor: '#F7F0FE' }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
      enabled={true}
    >
      <SafeAreaView style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <ScreenHeader compact>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <BackButton onPress={handleBackPress} style={styles.backButton} accessibilityLabel="Go back" />

        <TouchableOpacity
          style={styles.headerCenter}
          onPress={() => setBioSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`View profile of ${visibleAlias || participantName || participantPublicName || 'User'}`}
          activeOpacity={0.7}
        >
          <ChatAvatar
            name={visibleAlias || participantName || participantPublicName || 'User'}
            pictureIndex={participantPictureIndex}
            size={44}
            style={styles.headerProfileImage}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.headerTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{visibleAlias || participantName || participantPublicName || 'User'}</Text>
            {!!participantBio && (
              <Text style={[styles.headerBio, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{participantBio}</Text>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {participantOnline ? (
                <View style={styles.onlineDot} />
              ) : null}
              <Text style={[styles.headerStatus, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{participantPresence}</Text>
            </View>
          </View>
        </TouchableOpacity>
        <ProfileBioSheet
          visible={bioSheetOpen}
          name={visibleAlias || participantName || participantPublicName}
          type={participantType}
          bio={participantBio}
          pictureIndex={participantPictureIndex}
          onClose={() => setBioSheetOpen(false)}
        />

        <TouchableOpacity
          onPress={handleMenuPress}
          accessibilityRole="button"
          accessibilityLabel="Conversation options"
          style={styles.menuButton}
          activeOpacity={0.3}
          delayPressIn={0}
        >
          <Text style={[styles.menuButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>⋯</Text>
        </TouchableOpacity>
        </View>
      </ScreenHeader>

      {/* Messages */}
      <View style={{ flex: 1 }}>
        <ChatFadeIn key={chatKey ?? 'chat'}>
        <FlatList updateCellsBatchingPeriod={16}
          ref={flatListRef}
          data={chatListItems}
          renderItem={renderMessage}
          keyExtractor={keyExtractor}
          style={styles.messagesList}
          contentContainerStyle={styles.messagesContainer}
          showsVerticalScrollIndicator={false}
          removeClippedSubviews={true}
          maxToRenderPerBatch={10}
          windowSize={10}
          initialNumToRender={15}
          updateCellsBatchingPeriod={50}
          getItemLayout={undefined}
          disableVirtualization={false}
          keyboardShouldPersistTaps="handled"
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          onScroll={handleScroll}
          scrollEventThrottle={100}
          ListEmptyComponent={
            chatBodyState === 'loading' ? (
            null
            ) : chatBodyState === 'error' ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingVertical: 48 }}>
                <Text style={{ fontSize: 16, color: '#4B4560', textAlign: 'center' }}>Could not load messages. Check your connection and try again.</Text>
                <AutoRetry onRetry={() => { void onRefresh(); }} />
              </View>
            ) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingVertical: 48 }}>
                <Text style={{ fontSize: 16, color: '#4B4560', textAlign: 'center' }}>No messages yet. Say hello to start the conversation.</Text>
              </View>
            )
          }
        />
        </ChatFadeIn>
      </View>

      {isContactBlocked && (
        <View style={{ paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center' }}>
          <Text style={{ color: '#4B4560', fontSize: 14, textAlign: 'center' }}>
            You blocked this user. Their old messages stay visible, and you cannot
            send new messages until you unblock them from the chat options menu.
          </Text>
        </View>
      )}

      {replyTarget && !isContactBlocked ? (
        <ReplyBar target={replyTarget} onCancel={() => setReplyTarget(null)} />
      ) : null}

      {/* Input */}
      <View style={[styles.inputContainer, { marginBottom: composerPaddingBottom }]}>
        <TextInput
          style={styles.messageInput}
          value={chatKey ? newMessage : ''}
          onChangeText={setNewMessage}
          editable={Boolean(chatKey) && displayedChatKey === chatKey && !isContactBlocked}
          placeholder="Type a message..."
          placeholderTextColor="#4B4560"
          multiline
          maxLength={FIELD_LIMITS.chatMessage}
          returnKeyType="send"
          blurOnSubmit={false}
          onSubmitEditing={handleSendMessage}
        />
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Send message"
          onPress={handleSendMessage}
          style={[styles.sendButton, (isSending || !chatKey || displayedChatKey !== chatKey || isContactBlocked || newMessage.trim() === '') && { opacity: 0.5 }]}
          activeOpacity={0.3}
          delayPressIn={0}
          disabled={isSending || !chatKey || displayedChatKey !== chatKey || isContactBlocked || newMessage.trim() === ''}
        >
          <Text style={[styles.sendButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{isSending ? 'Sending...' : 'Send'}</Text>
        </TouchableOpacity>
      </View>

      {/* Options Modal */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showOptionsModal}
        transparent={true}
        animationType="none"
        onRequestClose={handleOptionsClose}
        hardwareAccelerated={true}
      >
        {/* Empty-area taps do not dismiss this sheet; Cancel or the
            Android back button closes it. */}
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={handleChangeNamePress}
              activeOpacity={0.7}
              delayPressIn={0}
            >
              <Text style={[styles.modalOptionText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Change Name</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={clearChat}
              activeOpacity={0.7}
              delayPressIn={0}
            >
              <Text style={[styles.modalOptionText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Clear Chat</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={() => {
                setShowOptionsModal(false);
                if (signedInUserId && resolvedParticipantId) {
                  promptReport({
                    reporterId: signedInUserId, targetType: 'user',
                    targetId: resolvedParticipantId, reportedUserId: resolvedParticipantId,
                  });
                }
              }}
              activeOpacity={0.7}
              delayPressIn={0}
            >
              <Text style={[styles.modalOptionText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Report User</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={() => {
                setShowOptionsModal(false);
                if (!resolvedParticipantId) return;
                if (isAdminViewer) {
                  toggleAdminBlock(
                    resolvedParticipantId,
                    participantName || participantPublicName || 'this user');
                } else if (isContactBlocked) {
                  void unblock(resolvedParticipantId).then((ok) => Alert.alert(
                    ok ? 'User unblocked' : 'Unblock not fully saved',
                    ok
                      ? 'You can send them messages again.'
                      : 'The unblock could not be saved to your account. It may only apply on this device; please try again later.',
                  ));
                } else {
                  promptBlock(participantName || 'this user', () => {
                    void block(resolvedParticipantId).then((ok) => Alert.alert(
                      ok ? 'User blocked' : 'Block not fully saved',
                      ok
                        ? 'You will not be able to send them new messages until you unblock them.'
                        : 'The block could not be saved to your account. It may only apply on this device; please try again later.',
                    ));
                  });
                }
              }}
              activeOpacity={0.7}
              delayPressIn={0}
            >
              <Text style={[styles.modalOptionText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{isContactBlocked ? 'Unblock User' : 'Block User'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.modalOption}
              onPress={handleOptionsClose}
              activeOpacity={0.7}
              delayPressIn={0}
            >
              <Text style={[styles.modalOptionText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
            </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Change Name Modal */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showChangeNameModal}
        transparent={true}
        animationType="none"
        onRequestClose={handleChangeNameClose}
        hardwareAccelerated={true}
      >
        <KeyboardAvoidingView style={[styles.modalOverlay, { paddingBottom: keyboardInset }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.modalContent, { padding: 16, width: '85%', maxWidth: 400, maxHeight: '88%' }]}>
            <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={[styles.modalOptionText, { fontWeight: '700', marginBottom: 8 }, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Change nickname</Text>
            <TextInput
              value={tempAlias}
              onChangeText={setTempAlias}
              placeholder="Enter name"
              placeholderTextColor="#6E6A85"
              style={{
                backgroundColor: '#F7F0FE',
                color: '#171233',
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 12,
                marginBottom: 12,
              }}
              autoFocus={true}
              returnKeyType="done"
              onSubmitEditing={handleSaveAlias}
              maxLength={INPUT_LIMITS.chatAlias}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
              <TouchableOpacity
                onPress={handleChangeNameClose}
                style={{ marginRight: 12, minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}
                activeOpacity={0.7}
                delayPressIn={0}
              >
                <Text style={[styles.modalOptionText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveAlias}
                style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}
                activeOpacity={0.7}
                delayPressIn={0}
              >
                <Text style={[styles.modalOptionText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Save</Text>
              </TouchableOpacity>
            </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <ReportReasonHost />
    </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  paddingVertical: 12,
  marginTop: HEADER_TOP_PADDING,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE9FB',
  },
  backButton: {
    padding: 8,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: {
    fontSize: 24,
    color: '#171233',
  },
  headerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginLeft: 16,
  },
  headerProfileImage: {
    marginRight: 8,
  },
  headerBio: {
    fontSize: 12,
    color: '#5B4BC4',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
  },
  menuButton: {
    padding: 8,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuButtonText: {
    fontSize: 24,
    color: '#171233',
    fontWeight: 'bold',
  },
  messagesList: {
    flex: 1,
  },
  messagesContainer: {
    paddingVertical: 16,
  },
  messageContainer: {
    flexDirection: 'row',
    marginVertical: 4,
    marginHorizontal: 16,
    alignItems: 'flex-end',
  },
  myMessageContainer: {
    justifyContent: 'flex-end',
  },
  theirMessageContainer: {
    justifyContent: 'flex-start',
  },
  profileImage: {
    marginHorizontal: 8,
  },
  messageBubble: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    marginHorizontal: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 1,
  },
  myMessageBubble: {
    backgroundColor: '#E7E4FB',
    borderBottomRightRadius: 6,
  },
  theirMessageBubble: {
    backgroundColor: '#F7F0FE',
    borderWidth: 1,
    borderColor: '#EFE9FB',
    borderBottomLeftRadius: 6,
  },
  senderName: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#5B4BC4',
    marginBottom: 4,
  },
  messageText: {
    fontSize: 16,
    lineHeight: 20,
  },
  myMessageText: {
    color: '#171233',
  },
  theirMessageText: {
    color: '#171233',
  },
  messageTime: {
    fontSize: 11,
    marginTop: 4,
  },
  myMessageTime: {
    color: '#4B4560',
    textAlign: 'right',
  },
  theirMessageTime: {
    color: '#4B4560',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginHorizontal: 18,
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 8,
    backgroundColor: '#F7F0FE',
    borderWidth: 1,
    borderColor: '#EFE9FB',
    borderRadius: 32,
    minHeight: 60,
    position: 'relative',
    zIndex: 1000,
    elevation: 2,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
  },
  messageInput: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#EFE9FB',
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 16,
    color: '#171233',
    backgroundColor: '#F7F0FE',
    maxHeight: 100,
    marginRight: 12,
  },
  sendButton: {
    backgroundColor: '#5B4BC4',
    minHeight: 48,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 25,
    minWidth: 80,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 2,
  },
  sendButtonText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(23, 18, 51, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    paddingVertical: 8,
    minWidth: 160,
    width: '85%',
    maxWidth: 400,
    maxHeight: '88%',
  },
  modalOption: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
  },
  modalOptionText: {
    color: '#171233',
    fontSize: 16,
    textAlign: 'center',
  },
  onlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#32BD70',
    marginRight: 6,
  },
  headerStatus: {
    fontSize: 12,
    color: '#4B4560',
  },
});