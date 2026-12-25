import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { shouldCatchUp, shouldRetry, uniqueChannelName } from '@/lib/realtimeChannel';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { decryptMessageRows, onPrivateKeyUnlockSettled } from '@/lib/privateData';
import { isLockedText } from '@/lib/privateDataCrypto';
import { ReceivedMessage } from '@/types/Message';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import { chatAliasStorageKey } from '@/lib/chatAliasStorage';
import { seedChatCacheFromInbox } from '@/lib/chatMessageCache';
import { logger } from '@/lib/logger';
import { fetchPublicProfilesByIds } from '@/lib/publicProfiles';
import { INPUT_LIMITS } from '@/lib/inputSafety';
import { isUnreadIncomingMessage, normalizeSenderType } from '@/lib/chatConversationSafety';
import {
  chatClearPrefix,
  chatClearStorageKey,
  isMessageVisibleAfterClear,
  parseChatClearCutoff,
  parseChatClearCutoffs,
} from '@/lib/chatClearStorage';
import { Alert } from '@/lib/appAlert';
import { ChatAvatar } from '@/components/chat/ChatAvatar';
import { resolveProfilePictureIndex } from '@/lib/chatAvatar';
import { profilePics } from '@/constants/ProfilePhotos';
import { resolveChatBodyState } from '@/lib/chatLoadState';
import { ChatLoadingSkeleton } from '@/components/chat/ChatLoadingSkeleton';
import { PostMenuSheet } from '@/components/PostMenuSheet';
import { ChatNicknameModal } from '@/components/chat/ChatNicknameModal';
import { promptBlock, promptReport } from '@/lib/reportPrompt';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { useAdminBlockToggle } from '@/lib/useAdminBlockToggle';
import { ReportReasonHost } from '@/components/modals/ReportReasonHost';
import { AutoRetry } from '@/components/AutoRetry';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { loadScreenCache, peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

export default function MessagesPage({ chatPathname = '/student/chat', newChatPathname = '/student/new-chat', panel = 'student' }: { chatPathname?: string; newChatPathname?: string; panel?: 'student' | 'admin' } = {}) {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const signedInUserId = session?.user.id ?? null;
  const activeAccountRef = useRef(signedInUserId);
  useLayoutEffect(() => {
    activeAccountRef.current = signedInUserId;
  }, [signedInUserId]);
  const { data: profile, isError: profileError, isSuccess: profileFetched, refetch: refetchProfile } = useProfile(signedInUserId);
  const profileId = profile?.id;
  const { blockedIds, block, unblock } = useBlockedUsers(signedInUserId);
  // Admin yahan se block kare to wo admin-block hai, chat ke andar jaisa hi.
  const isAdminViewer = String(profile?.type ?? '').toUpperCase() === 'ADMIN';
  const { toggleBlock: toggleAdminBlock } = useAdminBlockToggle(
    isAdminViewer ? signedInUserId : null);
  // Sequence guard: only the newest inbox load may write state, so a
  // slow older snapshot cannot overwrite a fresher one.
  const loadSequenceRef = useRef(0);
  // Realtime par pehla message turant dikhe (hand-to-hand); uske
  // peeche aane wala burst ek hi reload me sama jaye.
  const realtimeReloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [searchText, setSearchText] = useState('');
  const [sentMessages, setSentMessages] = useState<ReceivedMessage[]>(() => signedInUserId ? peekScreenCache<ReceivedMessage[]>(signedInUserId, 'inbox') ?? [] : []);
  const [isSelectMode, setIsSelectMode] = useState(false);
  // Selection holds partner ids, not latest-message ids: a poll that
  // brings a newer message must not silently drop the selection.
  const [selectedMessages, setSelectedMessages] = useState<string[]>([]);
  const [menuTarget, setMenuTarget] = useState<ReceivedMessage | null>(null);
  // Pin ki hui chat sabse upar rehti hai, isi device par yaad rehta hai.
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [nicknameTarget, setNicknameTarget] = useState<ReceivedMessage | null>(null);
  const [aliases, setAliases] = useState<{[participantId: string]: string}>({});
  const [loadError, setLoadError] = useState(false);
  // Pehla load pura hone tak "No Conversations" nahi: skeleton.
  const [settledAccountId, setSettledAccountId] = useState<string | null>(() => signedInUserId && peekScreenCache(signedInUserId, 'inbox') ? signedInUserId : null);

  // A screen may stay mounted through account switching: account
  // badalte hi purana inbox render me hi saaf.
  const [prevAccountId, setPrevAccountId] = useState(signedInUserId);
  if (prevAccountId !== signedInUserId) {
    setPrevAccountId(signedInUserId);
    setAliases({});
    setSentMessages(signedInUserId ? peekScreenCache<ReceivedMessage[]>(signedInUserId, 'inbox') ?? [] : []);
    setSelectedMessages([]);
    setIsSelectMode(false);
    setPinnedIds([]);
    setSettledAccountId(signedInUserId && peekScreenCache(signedInUserId, 'inbox') ? signedInUserId : null);
  }

  // Profile load fail ya profile row missing (fetch succeeded, no
  // row): inbox kabhi load nahi hoga, endless skeleton ki jagah
  // retry state me settle karo.
  const profileRowMissing = Boolean(signedInUserId && profileFetched && !profile);
  const profileLoadFailedFor =
    signedInUserId && (profileError || profileRowMissing) ? signedInUserId : null;
  const [prevProfileLoadFailedFor, setPrevProfileLoadFailedFor] =
    useState<string | null>(null);
  if (prevProfileLoadFailedFor !== profileLoadFailedFor) {
    setPrevProfileLoadFailedFor(profileLoadFailedFor);
    if (profileLoadFailedFor) {
      setLoadError(true);
      setSettledAccountId(profileLoadFailedFor);
    }
  }

  // Local-hide cutoffs (delete-chat / clear-chat) for this account.
  const loadClearCutoffs = useCallback(async (ownerId: string): Promise<Map<string, number>> => {
    try {
      const keys = (await AsyncStorage.getAllKeys())
        .filter(key => key.startsWith(chatClearPrefix(ownerId)));
      if (keys.length === 0) return new Map();
      const entries = await AsyncStorage.multiGet(keys);
      return parseChatClearCutoffs(ownerId, entries);
    } catch {
      return new Map();
    }
    }, []);

  // Load aliases for all participants
  const loadAliases = useCallback(async (participantIds: string[], sequence?: number) => {
    const owner = profileId;
    if (!owner || owner !== activeAccountRef.current) return;
    try {
      const aliasMap: { [key: string]: string } = {};
      const keys = participantIds.map(contact => chatAliasStorageKey(owner, contact));
      const entries = await AsyncStorage.multiGet(keys);
      if (owner !== activeAccountRef.current) return;
      if (sequence !== undefined && sequence !== loadSequenceRef.current) return;
      entries.forEach((entry, index) => {
        if (entry[1]) aliasMap[participantIds[index]] = entry[1];
      });
      setAliases(aliasMap);
    } catch {
      logger.warn('Unable to load chat nicknames');
    }
    }, [profileId]);

  const loadSentMessages = useCallback(async () => {
    const sequence = ++loadSequenceRef.current;
    const isLatest = () => sequence === loadSequenceRef.current;
    try {
      if (!profileId || profileId !== activeAccountRef.current) return;

      // Fetch ALL messages where current student is either sender OR receiver (private conversations)
      const { data: messages, error } = await supabase
        .from('messages')
        .select('id,sender_id,receiver_id,sender_name,sender_type,message,created_at,is_read,reply_to')
        .or(`sender_id.eq.${profileId},receiver_id.eq.${profileId}`)
        .order('created_at', { ascending: false }).limit(1000);

      if (!isLatest()) return;
      if (error) {
        logger.error('Error fetching messages:', error);
        if (profileId === activeAccountRef.current) {
          setLoadError(true);
          setSettledAccountId(profileId);
        }
        return;
      }

      if (messages) {
        // Cutoffs, decrypt aur partner profiles saath-saath: ek ke
        // baad ek wait karne se skeleton seconds tak atka rehta tha.
        const rawPartnerIds = Array.from(new Set(messages.map(msg =>
          msg.sender_id === profileId ? msg.receiver_id : msg.sender_id)));
        const [cutoffs, decryptedMessages, profilesResult] = await Promise.all([
          loadClearCutoffs(profileId),
          decryptMessageRows(messages, profileId),
          fetchPublicProfilesByIds(rawPartnerIds),
        ]);
        if (!isLatest() || profileId !== activeAccountRef.current) return;
        const visibleMessages = decryptedMessages.filter(msg => {
          const partnerId = msg.sender_id === profileId ? msg.receiver_id : msg.sender_id;
          return isMessageVisibleAfterClear(msg, cutoffs.get(partnerId) ?? null);
        });
        // Group messages by conversation partner
        const conversationMap = new Map<string, any>();
        const participantIds = new Set<string>();

        // First, collect all unique participant IDs
        visibleMessages.forEach(msg => {
          const partnerId = msg.sender_id === profileId ? msg.receiver_id : msg.sender_id;
          participantIds.add(partnerId);
        });

        const { data: profilesData, error: profilesError } = profilesResult;

        if (profilesError) {
          logger.error('Error fetching participant profiles:', profilesError);
        }

        // Create a map of participant IDs to their profiles
        const profilesMap = new Map<string, any>();
        if (profilesData) {
          profilesData.forEach(p => {
            profilesMap.set(p.id, p);
          });
        }

        visibleMessages.forEach(msg => {
          // Determine who the conversation partner is
          const partnerId = msg.sender_id === profileId ? msg.receiver_id : msg.sender_id;

          // Only keep the most recent message for each conversation
          if (!conversationMap.has(partnerId) ||
              new Date(msg.created_at) > new Date(conversationMap.get(partnerId)!.created_at)) {

            // Partner identity: the latest message may be our own, so its
            // sender_name/type describe us, not the partner.
            const partnerProfile = profilesMap.get(partnerId);
            const partnerName = partnerProfile?.name ||
              (msg.sender_id === partnerId ? msg.sender_name : null) || 'Unknown User';
            const partnerType = normalizeSenderType(
              partnerProfile?.type ||
              (msg.sender_id === partnerId ? msg.sender_type : 'student'));

            // Create a standardized message format for display
            conversationMap.set(partnerId, {
              id: msg.id,
              sender_id: partnerId, // Show partner as sender for consistency
              receiver_id: profileId,
              sender_name: partnerName,
              sender_type: partnerType,
              message: msg.sender_id === profileId ?
                `You: ${msg.message ?? ''}` : (msg.message ?? ''), // Prefix with "You:" if student sent it
              created_at: msg.created_at,
              is_read: msg.is_read,
              profilePic: resolveProfilePictureIndex(partnerProfile?.profile_picture_index, profilePics.length),
              originalSenderId: msg.sender_id // Keep track of who actually sent the message
            });
          }
        });

        if (!isLatest() || profileId !== activeAccountRef.current) return;
        // Inbox ke messages se har chat ka cache bhar do: chat khulte
        // hi turant dikhega, server copy peeche se mil jaayegi.
        seedChatCacheFromInbox(profileId, visibleMessages);
        setLoadError(false);
        setSettledAccountId(profileId);
        const transformedMessages = Array.from(conversationMap.values())
          .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
        setSentMessages(transformedMessages);
        // "Private" preview cache me mat rakho: key khulte hi
        // asal preview aana chahiye, purana placeholder nahi.
        const hasPrivatePreview = transformedMessages.some((item: any) =>
          isLockedText(String(item.message ?? '').replace(/^You: /, '')));
        if (!hasPrivatePreview) {
          saveScreenCache(profileId, 'inbox', transformedMessages, { persist: true });
        }
        void loadAliases(Array.from(participantIds), sequence);
      }
    } catch (error) {
      if (!isLatest()) return;
      logger.error('Error loading messages:', error);
      if (error instanceof Error && (error.message?.includes('network') || error.message?.includes('fetch') || error.message?.includes('Failed to fetch'))) {
        logger.debug('Network error while loading messages');
      }
      // Keep the inbox already on screen; only flag the error.
      setLoadError(true);
      if (profileId && profileId === activeAccountRef.current) {
        setSettledAccountId(profileId);
      }
    }
    }, [profileId, loadAliases, loadClearCutoffs]);

  // App restart ke baad bhi cache se chats turant: disk copy
  // memory me lao, skeleton sirf tab jab cache bhi na ho.
  useEffect(() => {
    if (!signedInUserId || peekScreenCache(signedInUserId, 'inbox')) return;
    let live = true;
    void loadScreenCache<ReceivedMessage[]>(signedInUserId, 'inbox').then((cached) => {
      if (!live || !cached || signedInUserId !== activeAccountRef.current) return;
      setSentMessages((prev) => prev.length > 0 ? prev : cached);
      setSettledAccountId(signedInUserId);
    });
    return () => { live = false; };
  }, [signedInUserId]);

  // Login wala unlock khatm hote hi inbox dobara load: pehle load
  // me jo preview "Private" tha woh asal text ban jayega.
  useEffect(() => onPrivateKeyUnlockSettled((settledUserId) => {
    if (settledUserId === profileId) void loadSentMessages();
  }), [profileId, loadSentMessages]);

  // Load once on focus, then poll only while the message inbox is visible.
  // Realtime primary hai; poll sirf 60s fallback hai agar socket miss ho jaye.
  // Avoid three simultaneous initial fetches on a fresh inbox mount.
  useFocusEffect(
    useCallback(() => {
      if (!profileId) return;

      void loadSentMessages();

      const refreshInterval = setInterval(() => {
        void loadSentMessages();
      }, 60000);

      return () => clearInterval(refreshInterval);
    }, [profileId, loadSentMessages])
  );

  // Set up real-time subscription for new messages
  useFocusEffect(
    useCallback(() => {
    if (!profileId) return;

    // Postgres Changes supports a single-column filter per binding; an
    // or(...) filter never matches. Subscribe to each direction separately.
    // Pehla event bina rukawat turant reload; 300ms ke andar aane
    // wale baaki events ek trailing reload me mil jate hain, taaki
    // burst par baar-baar full reload na ho aur der bhi na lage.
    let trailingReload = false;
    const scheduleReload = () => {
      if (realtimeReloadTimerRef.current) {
        trailingReload = true;
        return;
      }
      loadSentMessages();
      realtimeReloadTimerRef.current = setTimeout(() => {
        realtimeReloadTimerRef.current = null;
        if (trailingReload) {
          trailingReload = false;
          scheduleReload();
        }
      }, 300);
    };
    const onInsert = scheduleReload;
    const onUpdate = scheduleReload;
    const channel = supabase
      .channel(uniqueChannelName(`conversations_${profileId}`))
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'messages',
        filter: `receiver_id=eq.${profileId}`,
      }, onInsert)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'messages',
        filter: `sender_id=eq.${profileId}`,
      }, onInsert)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'messages',
        filter: `receiver_id=eq.${profileId}`,
      }, onUpdate)
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'messages',
        filter: `sender_id=eq.${profileId}`,
      }, onUpdate)
      .subscribe((status) => {
        // Reconnect catch-up turant, debounce ke bina.
        if (shouldCatchUp(status) || shouldRetry(status)) loadSentMessages();
      });

    return () => {
      if (realtimeReloadTimerRef.current) {
        clearTimeout(realtimeReloadTimerRef.current);
        realtimeReloadTimerRef.current = null;
      }
      void supabase.removeChannel(channel);
    };
    }, [profileId, loadSentMessages])
  );

  // Filter messages based on search text: render me hi derive,
  // alag state/effect se ek frame purani list dikhti thi.
  const filteredMessages = useMemo(() => {
    // Block ke baad bhi purani conversations dikhti rehti hain —
    // kisi panel mein message hide nahi hota, admin ko to bilkul nahi.
    const term = searchText.trim().toLowerCase();
    // Pin ki hui chat hamesha upar, baaki naye message ke hisaab se.
    const pinnedFirst = [...sentMessages].sort((a, b) =>
      Number(pinnedIds.includes(b.sender_id)) - Number(pinnedIds.includes(a.sender_id)));
    if (term === '') return pinnedFirst;
    return pinnedFirst.filter(message =>
      // Legacy rows can carry a null sender_name/message; searching
      // must not crash the inbox on one. Nickname se bhi dhoondho.
      (message.sender_name ?? '').toLowerCase().includes(term) ||
      (aliases[message.sender_id] ?? '').toLowerCase().includes(term) ||
      (message.message ?? '').toLowerCase().includes(term)
    );
    // Selection is intentionally kept across polls and filtering; it is
    // cleared only by the user's own actions (toggle/delete).
  }, [searchText, sentMessages, aliases, pinnedIds]);


  // Koi Select/Delete button nahi dikhta: chat ko daba kar rakho
  // (long press) to wahi chat select ho jati hai aur upar Select
  // All + Delete wala box ban jata hai.
  const startSelecting = (partnerId: string) => {
    setIsSelectMode(true);
    setSelectedMessages(prev => prev.includes(partnerId) ? prev : [...prev, partnerId]);
  };

  const stopSelecting = () => {
    setIsSelectMode(false);
    setSelectedMessages([]);
  };

  const toggleMessageSelection = (partnerId: string) => {
    setSelectedMessages(prev =>
      prev.includes(partnerId)
        ? prev.filter(id => id !== partnerId)
        : [...prev, partnerId]
    );
  };

  const allPartnerIds = [...new Set(filteredMessages.map(msg => msg.sender_id))];
  const allSelected = allPartnerIds.length > 0 && selectedMessages.length === allPartnerIds.length;
  const selectAllMessages = () => {
    setSelectedMessages(allSelected ? [] : allPartnerIds);
  };

  // Delete in the inbox removes the conversation from this device
  // (the existing clear-chat cutoff). Server rows belong to both
  // participants and are never deleted from here; the other person
  // keeps their copy, and a new message shows the chat again.
  const deleteConversationsLocally = async (
    partners: { partnerId: string; latestAt: string }[],
  ): Promise<boolean> => {
    const owner = profile?.id;
    if (!owner || owner !== activeAccountRef.current || partners.length === 0) return false;
    try {
      for (const { partnerId, latestAt } of partners) {
        const key = chatClearStorageKey(owner, partnerId);
        const previous = parseChatClearCutoff(await AsyncStorage.getItem(key)) ?? 0;
        const latest = Date.parse(latestAt);
        const cutoff = Math.max(Date.now(), previous,
          Number.isFinite(latest) ? latest : 0);
        await AsyncStorage.setItem(key, String(cutoff));
      }
      if (owner !== activeAccountRef.current) return false;
      const deletedIds = new Set(partners.map(partner => partner.partnerId));
      setSentMessages(prev => prev.filter(msg => !deletedIds.has(msg.sender_id)));
      return true;
    } catch {
      return false;
    }
  };

  const deleteSelectedMessages = async () => {
    if (selectedMessages.length === 0) return;
    const selected = sentMessages.filter(msg => selectedMessages.includes(msg.sender_id));
    Alert.alert(
      allSelected ? 'Delete All Chats' : 'Delete Chats',
      `Delete ${selected.length} conversation(s) from this device? The other person keeps their messages. A new message will show the conversation again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: allSelected ? 'Delete All' : 'Delete',
          style: 'destructive',
          onPress: async () => {
            const ok = await deleteConversationsLocally(
              selected.map(msg => ({ partnerId: msg.sender_id, latestAt: msg.created_at })),
            );
            if (ok) {
              setSelectedMessages([]);
              setIsSelectMode(false);
              Alert.alert('Deleted', 'Conversation(s) deleted from this device.');
            } else {
              Alert.alert('Error', 'Could not delete the conversation(s). Please try again.');
            }
          },
        },
      ],
    );
  };

  // Chat ke andar wala Clear Chat hi hai: is device par purane
  // messages chhup jate hain, dusre ke paas rehte hain.
  const clearChatWithContact = async (partnerId: string, partnerName: string) => {
    const latest = sentMessages.find(msg => msg.sender_id === partnerId);
    Alert.alert(
      'Clear Chat',
      'Hide existing messages on this device? The other person keeps their messages. History may return on other devices or after reinstalling.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear on this device',
          style: 'destructive',
          onPress: async () => {
            const ok = await deleteConversationsLocally([
              { partnerId, latestAt: latest?.created_at ?? new Date().toISOString() },
            ]);
            if (ok) {
              Alert.alert('Chat cleared', 'Previous messages are hidden on this device only.');
            } else {
              Alert.alert('Unable to clear chat', 'Please try again.');
            }
          },
        },
      ],
    );
  };

  // Block/Unblock bhi chat ke andar wala hi hai.
  const toggleBlockContact = (partnerId: string, partnerName: string) => {
    if (isAdminViewer) {
      toggleAdminBlock(partnerId, partnerName);
    } else if (blockedIds.has(partnerId)) {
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

  // Nickname isi device par rehta hai, ChatScreen wala hi tareeka.
  const saveNickname = async (partnerId: string, nickname: string) => {
    const owner = profile?.id;
    if (!owner || owner !== activeAccountRef.current) return;
    try {
      const key = chatAliasStorageKey(owner, partnerId);
      if (nickname) await AsyncStorage.setItem(key, nickname);
      else await AsyncStorage.removeItem(key);
      if (owner !== activeAccountRef.current) return;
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

  const pinStorageKey = (ownerId: string) => `chatPins:${ownerId}`;

  useEffect(() => {
    const owner = signedInUserId;
    if (!owner) return;
    void (async () => {
      try {
        const saved = await AsyncStorage.getItem(pinStorageKey(owner));
        const parsed = saved ? JSON.parse(saved) : [];
        if (owner === activeAccountRef.current && Array.isArray(parsed)) {
          setPinnedIds(parsed.filter(id => typeof id === 'string'));
        }
      } catch {
        // Pin na mile to koi chat pin nahi mani jayegi.
      }
    })();
  }, [signedInUserId]);

  const togglePin = async (partnerId: string) => {
    const owner = signedInUserId;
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

  const formatTimestamp = (timestamp: string) => {
    const messageDate = new Date(timestamp);
    if (Number.isNaN(messageDate.getTime())) return '';
    const now = new Date();
    const diffInHours = Math.max(0, (now.getTime() - messageDate.getTime()) / (1000 * 60 * 60));

    if (diffInHours < 1) {
      const diffInMinutes = Math.floor(diffInHours * 60);
      return diffInMinutes <= 0 ? 'Just now' : `${diffInMinutes}m ago`;
    } else if (diffInHours < 24) {
      return `${Math.floor(diffInHours)}h ago`;
    } else {
      return messageDate.toLocaleDateString();
    }
  };

  const getSenderTypeIcon = (senderType: string) => {
    switch (normalizeSenderType(senderType)) {
      case 'expert': return 'medkit-outline' as const;
      case 'peer': return 'people-outline' as const;
      default: return 'chatbubbles-outline' as const;
    }
  };

  const handleChatWithSender = (message: ReceivedMessage) => {
    // Mark every incoming message from this partner as read on open.
    void markConversationAsRead(message.sender_id);

    router.push({
      pathname: chatPathname as never,
      params: {
        participantId: message.sender_id, // This is now the conversation partner
        participantName: aliases[message.sender_id] || message.sender_name,
        participantType: message.sender_type,
        participantPictureIndex: message.profilePic ?? ''
      }
    });
  };

  const markConversationAsRead = async (partnerId: string) => {
    const owner = profile?.id;
    if (!owner || owner !== activeAccountRef.current) return;
    try {
      const { error } = await supabase
        .from('messages')
        .update({ is_read: true })
        .eq('sender_id', partnerId)
        .eq('receiver_id', owner)
        .eq('is_read', false);
      if (error || owner !== activeAccountRef.current) return;
      setSentMessages(prev => prev.map(msg =>
        msg.sender_id === partnerId ? { ...msg, is_read: true } : msg));
    } catch {
      logger.warn('Unable to mark conversation as read');
    }
  };

  const onRefresh = async () => {
    try {
      // No profile row yet: retrying messages alone can never succeed,
      // so refetch the profile first.
      if (!profile && signedInUserId) {
        const result = await refetchProfile();
        if (!result.data) {
          setLoadError(true);
          setSettledAccountId(signedInUserId);
          return;
        }
        // Profile is back; this closure still holds the old null, so
        // clear the error and let the focus effect load the inbox
        // when the new profile renders.
        setLoadError(false);
        setSettledAccountId(null);
        return;
      }
      await loadSentMessages();
    } catch (error) {
      logger.error('Error refreshing messages:', error);
    }
  };

  const renderReceivedMessage = ({ item }: { item: ReceivedMessage }) => {
    const isSelected = selectedMessages.includes(item.sender_id);

    return (
      <TouchableOpacity
        style={[
          styles.messageItem,
          isSelected && styles.selectedMessageItem,
        ]}
        onPress={() => {
          if (isSelectMode) {
            toggleMessageSelection(item.sender_id);
          } else {
            handleChatWithSender(item);
          }
        }}
        onLongPress={() => startSelecting(item.sender_id)}
        delayLongPress={350}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Chat with ${aliases[item.sender_id] || item.sender_name}`}
        accessibilityHint="Long press to select chats to delete"
        accessibilityState={isSelectMode ? { selected: isSelected } : undefined}
      >
        {isSelectMode && (
          <View style={styles.selectionCheckbox}>
            <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
              {isSelected && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
            </View>
          </View>
        )}

        <View style={styles.messageHeader}>
          <View style={styles.profileContainer}>
            <ChatAvatar name={aliases[item.sender_id] || item.sender_name} pictureIndex={item.profilePic} size={50} />
            <View style={styles.senderTypeIndicator}>
              <Ionicons name={getSenderTypeIcon(item.sender_type)} size={13} color="#5B4BC4" />
            </View>
          </View>

          <View style={styles.messageContent}>
            <View style={styles.messageTop}>
              <Text style={[styles.senderName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                {aliases[item.sender_id] || item.sender_name}
              </Text>
              <Text style={[styles.timestamp, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{formatTimestamp(item.created_at)}</Text>
            </View>

            <Text style={styles.lastMessage}>
              {item.message}
            </Text>

            {pinnedIds.includes(item.sender_id) && (
              <Text style={[styles.senderTypeLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                <Ionicons name="pin" size={12} color="#5B4BC4" /> Pinned
              </Text>
            )}
            <Text style={[styles.senderTypeLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              {normalizeSenderType(item.sender_type) === 'expert' ? 'Mental Health Expert' :
                normalizeSenderType(item.sender_type) === 'peer' ? 'Peer Listener' :
                normalizeSenderType(item.sender_type) === 'admin' ? 'Support Team' : 'Contact'}
            </Text>
          </View>

          {isUnreadIncomingMessage(item, profile?.id) && (
            <View style={styles.unreadIndicator} />
          )}
          {!isSelectMode && (
            <TouchableOpacity
              style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
              accessibilityRole="button"
              accessibilityLabel={`Chat options for ${aliases[item.sender_id] || item.sender_name}`}
              onPress={() => setMenuTarget(item)}
              activeOpacity={0.7}
            >
              <Ionicons name="ellipsis-vertical" size={20} color="#4B4560" />
            </TouchableOpacity>
          )}
        </View>

  {/* chat button moved inside messageContent so it sits directly under the timestamp */}
      </TouchableOpacity>
    );
  };

  // Skeleton sirf tab jab cache bhi na ho aur pehla load baki ho.
  // Cache/list aate hi state badalta hai aur neeche wala key poora
  // area dobara banata hai, taaki skeleton list ke upar ghost bankar
  // overlap na kare.
  const inboxBodyState = sentMessages.length > 0
    ? 'messages'
    : searchText.length > 0
      ? 'empty'
      : resolveChatBodyState({
          messageCount: 0,
          initialLoadDone: settledAccountId !== null && settledAccountId === signedInUserId,
          loadFailed: loadError,
        });

  return (
    <View style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTitleContainer}>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>My Conversations</Text>
          <Text style={[styles.headerSubtitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Private chats{profile?.name ? ` with ${profile.name}` : ''}</Text>
        </View>
        <TouchableOpacity
          onPress={() => router.push(newChatPathname as never)}
          accessibilityRole="button"
          accessibilityLabel="Start a new chat"
          style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: '#5B4BC4' }}>
          <Ionicons name="create-outline" size={17} color="#FFFFFF" />
          <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>New Chat</Text>
        </TouchableOpacity>
      </View>

      {/* Search Box: sirf purani chats me dhoondhta hai; nayi chat upar wale New Chat se */}
      <View style={styles.searchContainer}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color="#8B7AC8" />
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

      {/* Select box sirf long-press ke baad upar banta hai */}
      {isSelectMode && (
        <View style={styles.selectModeControls}>
          <TouchableOpacity
            onPress={selectAllMessages}
            style={styles.selectAllBox}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: allSelected }}
            accessibilityLabel={allSelected ? 'Deselect all chats' : 'Select all chats'}
          >
            <View style={[styles.checkbox, allSelected && styles.checkboxSelected]}>
              {allSelected && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
            </View>
            <Text style={[styles.selectAllButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Select All</Text>
          </TouchableOpacity>

          {selectedMessages.length > 0 && (
            <TouchableOpacity
              onPress={deleteSelectedMessages}
              style={styles.deleteButton}
              accessibilityRole="button"
              accessibilityLabel={allSelected ? 'Delete all chats' : `Delete ${selectedMessages.length} chats`}
            >
              <Text style={[styles.deleteButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                {allSelected ? 'Delete All' : `Delete (${selectedMessages.length})`}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={stopSelecting}
            style={styles.selectCancelButton}
            accessibilityRole="button"
            accessibilityLabel="Cancel selecting chats"
          >
            <Ionicons name="close" size={20} color="#4B4560" />
          </TouchableOpacity>
        </View>
      )}

      {/* Content Area */}
      <View key={inboxBodyState} style={styles.messagesArea}>
        {isSelectMode && filteredMessages.length > 0 && (
          <View style={[styles.footer, { backgroundColor: '#FDEBD7' }]}>
            <Text style={[styles.footerText, { color: '#C27B33' }]}>
              <Ionicons name="bulb-outline" size={15} color="#C99536" /> Tap more chats to select them, then Delete
            </Text>
          </View>
        )}

        {/* My Messages View */}
        {filteredMessages.length === 0 ? (
          (authLoading || Boolean(signedInUserId)) && inboxBodyState === 'skeleton' ? (
            <ChatLoadingSkeleton variant="inbox" />
          ) : (
            <View style={styles.emptyContainer}>
              {!authLoading && !signedInUserId ? (
                <>
                  <Ionicons name="mail-outline" size={44} color="#8B7AC8" />
                  <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Not Logged In</Text>
                  <Text style={styles.emptyText}>
                    You are not logged in. Please log in again to see your conversations.
                  </Text>
                </>
              ) : loadError && searchText.length === 0 ? (
                <>
                  <Ionicons name="wifi-outline" size={44} color="#8B7AC8" />
                  <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Could Not Load Conversations</Text>
                  <Text style={styles.emptyText}>
                    {profileRowMissing
                      ? 'Your profile could not be found yet. Please try again in a moment.'
                      : 'Check your connection and try again.'}
                  </Text>
                  <AutoRetry onRetry={() => void onRefresh()} />
                </>
              ) : searchText.length > 0 ? (
                <>
                  <Ionicons name="search-outline" size={44} color="#8B7AC8" />
                  <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No Conversations Found</Text>
                  <Text style={styles.emptyText}>
                    No chats found for &quot;{searchText}&quot;. Tap New Chat above to talk to someone new.
                  </Text>
                </>
              ) : (
                <>
                  <Ionicons name="mail-outline" size={44} color="#8B7AC8" />
                  <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No messages yet</Text>
                  <Text style={styles.emptyText}>
Start a chat with New Chat above. When someone messages you, it will appear here.
                  </Text>
                </>
              )}
            </View>
          )
          ) : (
            <FlatList
              data={filteredMessages}
              renderItem={renderReceivedMessage}
              keyExtractor={(item) => item.id}
              showsVerticalScrollIndicator={false}
              initialNumToRender={12}
              maxToRenderPerBatch={10}
              windowSize={9}
                            keyboardShouldPersistTaps="handled"
              removeClippedSubviews={false}
              style={styles.messagesList}
              contentContainerStyle={{ paddingBottom: GLASS_TAB_BAR_SPACE }}
            />
          )
        }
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
            onPress: () => clearChatWithContact(menuTarget.sender_id, aliases[menuTarget.sender_id] || menuTarget.sender_name),
          },
          {
            key: 'report', label: 'Report User', icon: 'flag-outline',
            onPress: () => {
              if (signedInUserId) {
                promptReport({
                  reporterId: signedInUserId, targetType: 'user',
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
      <PanelTabBar panel={panel} active="messages" isPeer={profile?.type === 'PEER'} registration={profile?.registration_number ? String(profile.registration_number) : undefined} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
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
    alignItems: 'flex-start',
  },
  debugRefreshButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    padding: 10,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  debugRefreshIcon: {
    fontSize: 20,
    color: '#FFFFFF',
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
  headerSubtitle: {
    color: '#4B4560',
    fontSize: 16,
    textAlign: 'left',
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
  searchIcon: {
    fontSize: 18,
    marginRight: 10,
    color: '#4B4560',
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: '#171233',
  },
  clearButton: {
    padding: 5,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  clearButtonText: {
    fontSize: 16,
    color: '#4B4560',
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
  messageHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  profileContainer: {
    position: 'relative',
    marginRight: 15,
  },
  onlineIndicator: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#7FB894',
    borderWidth: 2,
    borderColor: '#FFFFFF',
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
  lastMessage: {
    fontSize: 14,
    color: '#4B4560',
    lineHeight: 20,
  },
  unreadBadge: {
    backgroundColor: '#6D5BD0',
    borderRadius: 16,
    minWidth: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  unreadText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: 'bold',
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
  footer: {
    marginBottom: GLASS_TAB_BAR_SPACE,
    backgroundColor: '#F7F0FE',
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
  openChatButton: {
    backgroundColor: '#6D5BD0',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 20,
    marginTop: 10,
    alignSelf: 'flex-end',
  },
  openChatButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  senderTypeIndicator: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    backgroundColor: '#F7F0FE',
    borderRadius: 16,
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
  unreadIndicator: {
    width: 8,
    height: 8,
    backgroundColor: '#D86B6B',
    borderRadius: 4,
    marginLeft: 10,
  },
  chatButton: {
    backgroundColor: '#7FB894',
    paddingHorizontal: 20,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 24,
  },
  chatButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
    marginLeft: 5,
  },
  toggleContainer: {
    flexDirection: 'row',
    backgroundColor: '#F7F0FE',
    paddingHorizontal: 20,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#FFFFFF',
  },
  toggleButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: 24,
    backgroundColor: '#F7F0FE',
    marginHorizontal: 5,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EFE9FB',
  },
  activeToggle: {
    backgroundColor: '#6D5BD0',
    borderColor: '#8B7AC8',
  },
  toggleText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#4B4560',
  },
  activeToggleText: {
    color: '#FFFFFF',
  },
  selectModeControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#F7F0FE',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE9FB',
  },
  selectAllBox: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#F7F0FE',
    borderWidth: 1,
    borderColor: '#E7E4FB',
  },
  selectCancelButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 'auto',
  },
  selectAllButtonText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#4B4560',
  },
  deleteButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 24,
    backgroundColor: '#6D5BD0',
  },
  deleteButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  selectedMessageItem: {
    backgroundColor: '#F6F0FC',
    borderLeftWidth: 4,
    borderLeftColor: '#B3A6E6',
  },
  selectionCheckbox: {
    position: 'absolute',
    top: 12,
    right: 12,
    zIndex: 1,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#E7E4FB',
    backgroundColor: '#F7F0FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxSelected: {
    backgroundColor: '#7FB894',
    borderColor: '#7FB894',
  },
  checkmark: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
});