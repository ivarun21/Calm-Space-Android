import { useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { formatDateTime } from '@/lib/utils';
import { verifyActiveAdminAccount } from '@/lib/adminAccountSafety';
import { Alert } from '@/lib/appAlert';
import { peekScreenCache, saveScreenCache } from '@/lib/screenDataCache';
import { profilePics } from '@/constants/ProfilePhotos';
import { AuthorProfilePopup } from '@/components/expert/AuthorProfilePopup';
import { fetchAuthorDetails, type AuthorDetails } from '@/lib/expertCommunityAuthor';
import { useAdminBlockToggle } from '@/lib/useAdminBlockToggle';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { isContentReportFallbackMessage } from '@/lib/contentReportFallback';

// Help messages pehle Settings mein the; 26 Dec 2026 ko Varun ke
// kehne par Moderation ke Help tab mein aa gaye. Kaam waisa hi:
// realtime list, sender details popup, direct message, delete.

type HelpMessage = { id: string; message: string; sender_id?: string | null; sender_type?: string; sender_name?: string | null; sender_email?: string | null; sender_registration_number?: number | null; created_at: string };

type HelpLoad =
  | { kind: 'clear' }
  | { kind: 'stale' }
  | { kind: 'denied' | 'ok' | 'error'; viewerId: string; requestSeq: number;
      messages?: HelpMessage[]; hadCache?: boolean };

export function AdminHelpMessages({ adminId }: { adminId: string | null }) {
  const router = useRouter();
  const currentAdminId = useRef<string | null>(adminId);
  useLayoutEffect(() => { currentAdminId.current = adminId; }, [adminId]);
  const [helpMessages, setHelpMessages] = useState<HelpMessage[]>([]);
  const [senderPics, setSenderPics] = useState<Record<string, number>>({});
  const [helpSender, setHelpSender] = useState<{ id: string; name: string; type: string; pic: number } | null>(null);
  const [helpSenderDetails, setHelpSenderDetails] = useState<AuthorDetails | null>(null);
  const [helpSenderLoading, setHelpSenderLoading] = useState(false);
  // Only the latest help fetch / sender tap may publish.
  const helpFetchSeq = useRef(0);
  const helpSenderSeq = useRef(0);
  const [isLoading, setIsLoading] = useState(true);
  const { blockedIds, toggleBlock } = useAdminBlockToggle(adminId);

  const loadHelpMessages = useCallback(async (viewerId: string | null): Promise<HelpLoad> => {
    const requestSeq = ++helpFetchSeq.current;
    const isCurrent = () =>
      currentAdminId.current === viewerId && helpFetchSeq.current === requestSeq;
    if (!viewerId || currentAdminId.current !== viewerId) return { kind: 'clear' };
    const cached = peekScreenCache<HelpMessage[]>(viewerId, 'admin-help');
    try {
      if (!await verifyActiveAdminAccount(viewerId)) {
        return isCurrent() ? { kind: 'denied', viewerId, requestSeq } : { kind: 'stale' };
      }
      let { data, error } = await supabase
        .from('help')
        .select('id, message, sender_id, sender_type, sender_name, sender_email, sender_registration_number, created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error && (error.code === 'PGRST204' || error.code === '42703')) {
        // Contact columns not live yet: purane columns se padho.
        ({ data, error } = await supabase
          .from('help')
          .select('id, message, sender_id, sender_type, sender_name, created_at')
          .order('created_at', { ascending: false })
          .limit(100) as typeof data extends never ? never : { data: typeof data; error: typeof error });
      }
      if (error) throw new Error('Help messages are unavailable');
      if (!isCurrent()) return { kind: 'stale' };
      // Report fallback rows Help mein nahi: wo Admin Reports
      // mein pending report bankar dikhti hain.
      const messages = (data || []).filter(
        (row) => !isContentReportFallbackMessage(row.message));
      return { kind: 'ok', viewerId, requestSeq, messages };
    } catch {
      return isCurrent()
        ? { kind: 'error', viewerId, requestSeq, hadCache: Boolean(cached) }
        : { kind: 'stale' };
    }
  }, []);

  const applyHelpMessages = useCallback((result: HelpLoad) => {
    if (result.kind === 'clear') {
      setHelpMessages([]);
      return;
    }
    if (result.kind === 'stale') return;
    const { viewerId, requestSeq } = result;
    const isCurrent = () =>
      currentAdminId.current === viewerId && helpFetchSeq.current === requestSeq;
    if (!isCurrent()) return;
    if (result.kind === 'denied') {
      setHelpMessages([]);
    } else if (result.kind === 'ok' && result.messages) {
      const messages = result.messages;
      setHelpMessages(messages);
      saveScreenCache(viewerId, 'admin-help', messages);
      // Sender photos for the help cards; tapping one opens details.
      const senderIds = [...new Set(messages
        .map(row => row.sender_id).filter((id): id is string => Boolean(id)))];
      if (senderIds.length > 0) {
        void supabase
          .from('profiles')
          .select('id, profile_picture_index')
          .in('id', senderIds)
          .then(({ data: picRows }) => {
            if (isCurrent() && picRows) {
              setSenderPics(Object.fromEntries(picRows.map(row => [
                row.id, row.profile_picture_index ?? 0,
              ])));
            }
          });
      }
    } else if (result.kind === 'error' && !result.hadCache) {
      setHelpMessages([]);
      Alert.alert('Help messages unavailable', 'Check your connection and try again.');
    }
    setIsLoading(false);
  }, []);

  const fetchHelpMessages = useCallback(async (isRefresh = false) => {
    const viewerId = adminId;
    if (viewerId && currentAdminId.current === viewerId) {
      const cached = peekScreenCache<HelpMessage[]>(viewerId, 'admin-help');
      if (cached) {
        setHelpMessages(cached);
        setIsLoading(false);
      } else if (!isRefresh) {
        setIsLoading(true);
      }
    }
    applyHelpMessages(await loadHelpMessages(viewerId));
  }, [adminId, loadHelpMessages, applyHelpMessages]);

  const [prevAdminId, setPrevAdminId] = useState<string | null | undefined>(undefined);
  if (adminId !== prevAdminId) {
    setPrevAdminId(adminId);
    setHelpSender(null);
    setHelpSenderDetails(null);
    if (!adminId) {
      setHelpMessages([]);
      setIsLoading(false);
    } else {
      const cached = peekScreenCache<HelpMessage[]>(adminId, 'admin-help');
      setHelpMessages(cached ?? []);
      setIsLoading(!cached);
    }
  }

  useEffect(() => {
    if (!adminId) return;

    void loadHelpMessages(adminId).then(applyHelpMessages);
    const stopRealtime = subscribeWithResubscribe(
      () => supabase
        .channel(uniqueChannelName('admin_help_messages_' + adminId))
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'help',
        }, () => { void fetchHelpMessages(true); }),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        // Dobara jude to beech ke help messages pakad lo.
        if (status === 'SUBSCRIBED') void fetchHelpMessages(true);
      },
    );

    return () => { stopRealtime(); };
  }, [adminId, fetchHelpMessages, loadHelpMessages, applyHelpMessages]);

  const [deletingHelpId, setDeletingHelpId] = useState<string | null>(null);
  const handleDeleteHelpMessage = (messageId: string) => {
    if (!adminId || deletingHelpId) return;
    Alert.alert('Delete help message?', 'This message will be removed for everyone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          setDeletingHelpId(messageId);
          try {
            if (!await verifyActiveAdminAccount(adminId)) {
              Alert.alert('Delete failed', 'This account does not have permission to delete help messages.');
              return;
            }
            const { data, error } = await supabase
              .from('help')
              .delete()
              .eq('id', messageId)
              .select('id')
              .maybeSingle();
            if (error || String(data?.id) !== String(messageId)) {
              Alert.alert('Delete failed', 'The message could not be deleted. Please try again.');
              return;
            }
            setHelpMessages(previous => {
              const next = previous.filter(message => String(message.id) !== String(messageId));
              saveScreenCache(adminId, 'admin-help', next);
              return next;
            });
          } catch {
            Alert.alert('Delete failed', 'The message could not be deleted. Please try again.');
          } finally {
            setDeletingHelpId(null);
          }
        },
      },
    ]);
  };

  // Tap a help sender's photo: full details popup + direct message.
  const openHelpSender = (messageObj: (typeof helpMessages)[number]) => {
    if (!messageObj.sender_id) return;
    const sender = {
      id: messageObj.sender_id,
      name: messageObj.sender_name || 'User',
      type: messageObj.sender_type || 'STUDENT',
      pic: senderPics[messageObj.sender_id] ?? 0,
    };
    const requestSeq = ++helpSenderSeq.current;
    setHelpSender(sender);
    setHelpSenderDetails(null);
    setHelpSenderLoading(true);
    void fetchAuthorDetails(sender.id).then(details => {
      if (helpSenderSeq.current !== requestSeq) return;
      setHelpSenderDetails(details);
      setHelpSenderLoading(false);
    });
  };

  const messageHelpSender = () => {
    if (!helpSender) return;
    const sender = helpSender;
    setHelpSender(null);
    router.push({
      pathname: '/admin/chat',
      params: {
        participantId: sender.id,
        participantName: helpSenderDetails?.name || sender.name,
        participantType: helpSenderDetails?.type || sender.type,
        participantPictureIndex: helpSenderDetails?.profile_picture_index ?? sender.pic,
      },
    } as never);
  };

  const getSenderIcon = (senderType?: string) => {
    switch (senderType?.toUpperCase()) {
      case 'STUDENT':
        return 'school-outline';
      case 'EXPERT':
        return 'medical-outline';
      case 'PEER':
        return 'people-outline';
      default:
        return 'person-outline';
    }
  };

  const getSenderColor = (senderType?: string) => {
    switch (senderType?.toUpperCase()) {
      case 'STUDENT':
        return '#5B4BC4';
      case 'EXPERT':
        return '#9D174D';
      case 'PEER':
        return '#2E7D5B';
      default:
        return '#7C4DBD';
    }
  };

  return (
    <View>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionTitleRow}>
          <Ionicons name="chatbubbles-outline" size={24} color={'#5B4BC4'} />
          <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Help Messages</Text>
        </View>
        <View style={styles.badge}>
          <Text style={[styles.badgeText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{helpMessages.length}</Text>
        </View>
      </View>

      {isLoading ? (
        null
      ) : helpMessages.length > 0 ? (
        <View style={styles.messageList}>
          {helpMessages.map((messageObj, index) => (
            <View key={`message-${messageObj.id}-${index}`} style={styles.messageCard}>
              <View style={styles.messageHeader}>
                <View style={styles.senderInfo}>
                  {messageObj.sender_id ? (
                    <TouchableOpacity
                      onPress={() => openHelpSender(messageObj)}
                      accessibilityRole="button"
                      accessibilityLabel={`View details of ${messageObj.sender_name || 'help sender'}`}
                      style={styles.senderPicTouch}
                    >
                      <Image
                        source={profilePics[senderPics[messageObj.sender_id] ?? 0] ?? profilePics[0]}
                        style={styles.senderPic}
                        accessible={false}
                      />
                    </TouchableOpacity>
                  ) : (
                    <View
                      style={[
                        styles.senderIconContainer,
                        { backgroundColor: getSenderColor(messageObj.sender_type) + '20' }
                      ]}
                    >
                      <Ionicons
                        name={getSenderIcon(messageObj.sender_type) as any}
                        size={20}
                        color={getSenderColor(messageObj.sender_type)}
                      />
                    </View>
                  )}
                  <TouchableOpacity
                    onPress={() => openHelpSender(messageObj)}
                    disabled={!messageObj.sender_id}
                    accessibilityRole="button"
                    accessibilityLabel={`View details of ${messageObj.sender_name || 'help sender'}`}
                    style={{ flexShrink: 1, minHeight: 44, justifyContent: 'center' }}
                  >
                    <Text style={[styles.senderType, { color: getSenderColor(messageObj.sender_type) }]}>
                      {messageObj.sender_name
                        ? `${messageObj.sender_name} (${messageObj.sender_type || 'User'})`
                        : messageObj.sender_type || 'Anonymous'}
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={[styles.timestamp, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{formatDateTime(messageObj.created_at)}</Text>
              </View>
              {(messageObj.sender_email || messageObj.sender_registration_number) ? (
                <Text style={[styles.senderContact, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {[messageObj.sender_email,
                    messageObj.sender_registration_number
                      ? `Reg. No. ${messageObj.sender_registration_number}` : null,
                  ].filter(Boolean).join('  •  ')}
                </Text>
              ) : null}

              <Text style={styles.messageText}>{messageObj.message}</Text>

              <TouchableOpacity
                onPress={() => handleDeleteHelpMessage(messageObj.id)}
                disabled={deletingHelpId === messageObj.id}
                accessibilityRole="button"
                accessibilityLabel="Delete this help message"
                style={{ alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}
              >
                <Text style={{ color: '#9D174D', fontWeight: 'bold' }}>
                  {deletingHelpId === messageObj.id ? 'Deleting...' : 'Delete'}
                </Text>
              </TouchableOpacity>
              <View style={styles.messageDivider} />
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.emptyContainer}>
          <Ionicons name="chatbubbles-outline" size={64} color="#B7A8E8" />
          <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No Help Messages</Text>
          <Text style={[styles.emptySubtitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Messages from users will appear here</Text>
        </View>
      )}

      <AuthorProfilePopup
        visible={Boolean(helpSender)}
        fallbackName={helpSender?.name || 'User'}
        fallbackType={helpSender?.type || 'STUDENT'}
        fallbackPic={helpSender?.pic ?? 0}
        details={helpSenderDetails}
        loading={helpSenderLoading}
        onClose={() => { helpSenderSeq.current += 1; setHelpSender(null); }}
        onMessage={messageHelpSender}
        blocked={helpSender ? blockedIds.has(helpSender.id) : false}
        onToggleBlock={helpSender && helpSender.id !== adminId
          ? () => toggleBlock(helpSender.id, helpSenderDetails?.name || helpSender.name)
          : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  sectionTitleRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    flexShrink: 1,
    fontSize: 20,
    fontWeight: 'bold',
    color: '#171233',
  },
  badge: {
    backgroundColor: '#5B4BC4',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    color: 'white',
    fontSize: 12,
    fontWeight: 'bold',
  },
  messageList: {
    gap: 12,
  },
  messageCard: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 16,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  messageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  senderInfo: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  senderIconContainer: {
    width: 32,
    height: 32,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  senderPicTouch: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  senderPic: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#5B4BC4',
  },
  senderType: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  timestamp: {
    fontSize: 12,
    color: '#4B4560',
    marginLeft: 8,
  },
  senderContact: {
    fontSize: 13,
    color: '#4B4560',
    marginBottom: 8,
  },
  messageText: {
    fontSize: 14,
    color: '#171233',
    lineHeight: 22,
  },
  messageDivider: {
    height: 1,
    backgroundColor: '#F8F1FC',
    marginTop: 12,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#4B4560',
    marginTop: 16,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#4B4560',
    marginTop: 8,
  },
});
