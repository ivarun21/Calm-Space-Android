import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { logger } from '@/lib/logger';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {  ActivityIndicator,  FlatList,  Image,   Modal,  SafeAreaView,  ScrollView,  StyleSheet,  Text,  TextInput,  TouchableOpacity,  useWindowDimensions,  View} from 'react-native';

import { supabase } from '@/lib/supabase';
import { LearningResource } from '@/types/LearningResource';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { downloadResource, previewResource, useLibraryResources } from '@/api/Resources';
import { BackButton } from '@/components/BackButton';
import * as DocumentPicker from 'expo-document-picker';
import { Alert } from '@/lib/appAlert';
import { ResourceUploadError, uploadLearningResource, validateResourceInput } from '@/lib/resourceUpload';
import { uniqueChannelName } from '@/lib/realtimeChannel';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { AutoRetry } from '@/components/AutoRetry';

// Expert audio salah ka chhota player: play/pause yahi, bahar nahi.
function ExpertAudioPlayer({ uri, title }: { uri: string; title: string }) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  return (
    <TouchableOpacity
      onPress={() => { if (status.playing) player.pause(); else player.play(); }}
      accessibilityRole="button"
      accessibilityLabel={status.playing ? `Pause ${title}` : `Play ${title}`}
      style={{
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        minHeight: 52, borderRadius: 26, backgroundColor: '#5B4BC4', marginTop: 14,
        paddingHorizontal: 18,
      }}>
      <Ionicons name={status.playing ? 'pause' : 'play'} size={20} color="#FFFFFF" />
      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 15 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
        {status.playing ? 'Pause expert audio' : 'Play expert audio'}
      </Text>
    </TouchableOpacity>
  );
}

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

export default function LearningSupport({ canUpload = false }: { canUpload?: boolean }) {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const {session} = useAuth();
  const {data:profile } = useProfile(session?.user.id);
  const { data: resources, refetch: refetchResources, isLoading, isError, fetchNextPage, hasNextPage } = useLibraryResources(session?.user.id);
  const { width: windowWidth } = useWindowDimensions();
  const modalWidth = Math.min(windowWidth * 0.9, 560);

  const [selectedResource, setSelectedResource] = useState<LearningResource | null>(null);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const downloadInFlight = useRef(false);
  const [previewImageError, setPreviewImageError] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploadCategory, setUploadCategory] = useState('');
  const [uploadFile, setUploadFile] = useState<{ uri: string; name: string; mimeType: string; size?: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const deleteInFlight = useRef(false);
  // Only expert/admin (the upload areas) may delete a resource.
  const canDelete = canUpload && (profile?.type === 'EXPERT' || profile?.type === 'ADMIN');

  const pickResourceFile = async () => {
    let result;
    try {
      result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/jpeg', 'image/png', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-m4a'],
        copyToCacheDirectory: true,
      });
    } catch {
      Alert.alert('Could not open files', 'Please try choosing the file again.');
      return;
    }
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    setUploadFile({
      uri: asset.uri,
      name: asset.name || 'resource.pdf',
      mimeType: asset.mimeType || '',
      size: asset.size,
    });
    if (!uploadTitle.trim()) setUploadTitle((asset.name || '').replace(/\.[^.]+$/, ''));
  };

  const handleUpload = async () => {
    if (uploading) return;
    if (!session?.user.id) { Alert.alert('Please sign in again', 'Your session has ended. Sign in again to upload.'); return; }
    if (!uploadFile) {
      Alert.alert('Choose a file', 'Pick a PDF, JPG, PNG or audio file first.');
      return;
    }
    const checked = validateResourceInput({
      title: uploadTitle, mimeType: uploadFile.mimeType, fileName: uploadFile.name, size: uploadFile.size,
    });
    if (!checked.ok) {
      Alert.alert('Check the resource', checked.error);
      return;
    }
    setUploading(true);
    try {
      await uploadLearningResource({
        userId: session.user.id,
        title: checked.title,
        description: uploadDescription,
        category: uploadCategory,
        uri: uploadFile.uri,
        fileName: uploadFile.name,
        mimeType: checked.mimeType,
      });
      setUploadOpen(false);
      setUploadTitle(''); setUploadDescription(''); setUploadCategory(''); setUploadFile(null);
      await refetchResources();
      Alert.alert('Uploaded', 'Students can now see this resource.');
    } catch (error) {
      Alert.alert('Upload failed',
        error instanceof ResourceUploadError
          ? error.message
          : 'The resource could not be uploaded. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  // Reset the preview image state whenever a different resource is opened.
  const previewKey = `${selectedResource?.id ?? ''}|${selectedResource?.file_url ?? ''}`;
  const [prevPreviewKey, setPrevPreviewKey] = useState(previewKey);
  if (previewKey !== prevPreviewKey) {
    setPrevPreviewKey(previewKey);
    setPreviewImageError(false);
  }

  // One guarded open-file path for both the list and the preview
  // modal: the ref flips synchronously and downloadResource only
  // resolves after its Alert is answered, so a double-tap cannot
  // stack two Alerts or open the file twice.
  const handleDownload = async (resource: LearningResource) => {
    if (downloadInFlight.current) return;
    downloadInFlight.current = true;
    setDownloadingId(resource.id);
    try {
      await downloadResource(resource);
    } finally {
      downloadInFlight.current = false;
      setDownloadingId(null);
    }
  };

  const handleModalDownload = async () => {
    if (!selectedResource || downloadInFlight.current) return;
    setShowPreviewModal(false);
    await handleDownload(selectedResource);
  };

  // Delete a resource: confirm first, remove the library row, then
  // remove its file from the library_pdfs bucket. file_url may be a
  // storage path (new uploads) or a full public URL (older rows).
  const handleDeleteResource = (resource: LearningResource) => {
    if (!canDelete || deleteInFlight.current) return;
    Alert.alert(
      'Delete resource?',
      `"${resource.resource_title}" will be removed for everyone. This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive',
          onPress: () => {
            void (async () => {
              if (deleteInFlight.current) return;
              deleteInFlight.current = true;
              setDeletingId(resource.id);
              try {
                const { data: deleted, error } = await supabase
                  .from('library')
                  .delete()
                  .eq('id', resource.id)
                  .select('id')
                  .maybeSingle();
                if (error || String(deleted?.id) !== String(resource.id)) {
                  Alert.alert('Delete failed', 'The resource could not be deleted. Please try again.');
                  return;
                }
                const rawUrl = String(resource.file_url ?? '');
                const marker = '/library_pdfs/';
                let storagePath = '';
                try {
                  storagePath = rawUrl.includes(marker)
                    ? decodeURIComponent(rawUrl.split(marker)[1].split(/[?#]/)[0])
                    : /^https?:\/\//i.test(rawUrl) ? '' : rawUrl;
                } catch {
                  storagePath = '';
                }
                let storageFailed = false;
                if (storagePath) {
                  const { error: storageError } = await supabase.storage
                    .from('library_pdfs')
                    .remove([storagePath]);
                  storageFailed = Boolean(storageError);
                }
                await refetchResources();
                Alert.alert(
                  'Deleted',
                  storageFailed
                    ? 'The resource was removed, but its file could not be cleaned up from storage.'
                    : 'The resource has been deleted.',
                );
              } catch {
                Alert.alert('Delete failed', 'The resource could not be deleted. Please try again.');
              } finally {
                deleteInFlight.current = false;
                setDeletingId(null);
              }
            })();
          },
        },
      ],
    );
  };

  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) return undefined;
    // Channel scoped to this user: a shared name collides when the
    // student and expert screens (or a remount) overlap, and
    // removeChannel fully releases it instead of leaving a zombie.
    const channel = supabase
      .channel(uniqueChannelName(`library_changes_${userId}`))
      .on('postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'library'
        },
        () => {
          logger.debug('Library resource change detected');
          // Reload resources when changes occur
          refetchResources();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') refetchResources();
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, refetchResources]);


  // Rows without a file cannot be previewed or downloaded: hide them
  // instead of showing dead Preview/Download buttons.
  // Aaj ke mood ke hisaab se expert audio upar: title/description/
  // category me mood ka naam ho to woh pehle dikhta hai.
  const [latestMoodLabel, setLatestMoodLabel] = useState<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    supabase.from('mood_entries').select('mood_label')
      .eq('user_id', userId)
      .order('entry_date', { ascending: false })
      .order('entry_time', { ascending: false })
      .limit(1).maybeSingle()
      .then(({ data }) => { if (live) setLatestMoodLabel(data?.mood_label ?? null); });
    return () => { live = false; };
  }, [userId]);
  const isMoodAudio = (r: LearningResource) => (
    !!latestMoodLabel
    && !!r.file_type?.startsWith('audio/')
    && `${r.resource_title} ${r.description ?? ''} ${r.category ?? ''}`
      .toLowerCase().includes(latestMoodLabel.toLowerCase())
  );
  const visibleResources = (resources ?? [])
    .filter((r) => r.file_url?.trim())
    .slice()
    .sort((a, b) => Number(isMoodAudio(b)) - Number(isMoodAudio(a)));

  const renderResourceItem = ({ item }: { item: LearningResource }) => (
    <View style={styles.resourceCard}>
      <View style={styles.resourceHeader}>
        <View style={styles.resourceIcon}>
          <Ionicons name={item.file_type?.startsWith('audio/') ? 'headset-outline' : 'document-text-outline'} size={24} color="#5B4BC4" />
        </View>
        <View style={styles.resourceInfo}>
          <Text style={[styles.resourceTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{item.resource_title}</Text>
          {isMoodAudio(item) ? (
            <Text style={{ color: '#2E7D52', fontSize: 12, fontWeight: '800', marginTop: 2 }}>
              For your {latestMoodLabel} mood
            </Text>
          ) : null}
          {item.description?.trim() ? (
            <Text style={styles.resourceDescription}>
              {item.description}
            </Text>
          ) : null}
        </View>
      </View>

      {item.category?.trim() ? (
        <View style={styles.resourceMeta}>
          <Text style={[styles.resourceMetaText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="folder-outline" size={13} color="#4B4560" /> {item.category}</Text>
        </View>
      ) : null}

      <View style={styles.resourceActions}>
        <TouchableOpacity
          style={styles.previewButton}
          onPress={() => previewResource(item, { setSelectedResource, setShowPreviewModal })}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Preview ${item.resource_title}`}
        >
          <Text style={styles.previewButtonText}><Ionicons name="eye-outline" size={15} color="#5B4BC4" /> Preview</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.downloadButton}
          onPress={() => handleDownload(item)}
          disabled={downloadingId !== null}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Open file ${item.resource_title}`}
          accessibilityState={{ disabled: downloadingId !== null, busy: downloadingId === item.id }}
        >
          <Text style={[styles.downloadButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="open-outline" size={15} color="#2E6BD8" /> {downloadingId === item.id ? 'Opening...' : 'Open file'}</Text>
        </TouchableOpacity>

        {canDelete && (
          <TouchableOpacity
            style={[styles.deleteButton, deletingId !== null && { opacity: 0.6 }]}
            onPress={() => handleDeleteResource(item)}
            disabled={deletingId !== null}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Delete ${item.resource_title}`}
            accessibilityState={{ disabled: deletingId !== null, busy: deletingId === item.id }}
          >
            <Text style={[styles.downloadButtonText, { color: '#FFFFFF' }]}><Ionicons name="trash-outline" size={15} color="#FFFFFF" /> {deletingId === item.id ? 'Deleting...' : 'Delete'}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} style={styles.backButton} accessibilityLabel="Go back" />
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Learning Support</Text>
          <Text style={[styles.headerSubtitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Academic Resources{profile?.name ? ` for ${profile.name}` : ''}</Text>
        </View>
        <View style={{ width: 88 }} />
      </View>

      {canUpload && (
        <TouchableOpacity
          style={styles.uploadButton}
          onPress={() => setUploadOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Upload resource"
        >
          <Text style={[styles.uploadButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>+ Upload Resource</Text>
        </TouchableOpacity>
      )}

      {/* Resources List */}
      <View style={styles.resourcesContainer}>
        {!session?.user.id ? (
  <View style={styles.emptyContainer}>
    <Ionicons name="person-outline" size={44} color="#8B7AC8" />
    <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Please Sign In Again</Text>
    <Text style={styles.emptyText}>Your session has ended. Go back and sign in again to see resources.</Text>
  </View>
) : isLoading ? (
  null
) : isError ? (
  <View style={styles.emptyContainer}>
    <Ionicons name="warning-outline" size={44} color="#C2436B" />
    <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Could Not Load Resources</Text>
    <Text style={styles.emptyText}>
      Something went wrong while loading learning resources.
    </Text>
    <AutoRetry onRetry={() => refetchResources()} />
  </View>
) : visibleResources.length === 0 ? (
  <View style={styles.emptyContainer}>
    <Ionicons name="mail-outline" size={44} color="#8B7AC8" />
    <Text style={[styles.emptyTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>No Resources Found</Text>
    <Text style={styles.emptyText}>
      No learning resources have been uploaded yet.
    </Text>
  </View>
) : (
  <FlatList
    data={visibleResources}
    renderItem={renderResourceItem}
    keyExtractor={(item) => item.id}
    initialNumToRender={10}
    maxToRenderPerBatch={8}
    windowSize={7}
    removeClippedSubviews
    contentContainerStyle={styles.resourcesList}
    onEndReached={() => { if (hasNextPage) void fetchNextPage(); }}
    onEndReachedThreshold={0.5}
  />
)}

      </View>

      {/* Preview Modal */}
      <Modal statusBarTranslucent navigationBarTranslucent
        visible={showPreviewModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowPreviewModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { width: modalWidth }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Resource Preview</Text>
              <TouchableOpacity
                onPress={() => setShowPreviewModal(false)}
                style={styles.modalCloseButton}
                activeOpacity={0.3}
                delayPressIn={0}
                accessibilityRole="button"
                accessibilityLabel="Close preview"
              >
                <Ionicons name="close" size={20} color="#171233" />
              </TouchableOpacity>
            </View>

            {selectedResource && (
              <ScrollView style={styles.modalBody}>
                <Text style={[styles.modalResourceTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{selectedResource.resource_title}</Text>
                <Text style={styles.modalResourceDescription}>
                  {selectedResource.description}
                </Text>

                {/* Preview Content - Only for images */}
                {selectedResource.file_type?.startsWith('image/') && (
                  <View style={styles.previewContainer}>
                    {previewImageError ? (
                      <Text style={styles.previewFallbackText}><Ionicons name="image-outline" size={16} color="#4B4560" /> Preview image could not be loaded.</Text>
                    ) : (
                      <>
                        <Image
                          source={{ uri: selectedResource.file_url }}
                          style={styles.previewImage}
                          resizeMode="contain"
                          onError={() => { setPreviewImageError(true); Alert.alert('Preview failed', 'The preview image could not be loaded. You can try opening the file instead.'); }}
                          accessibilityLabel={`Preview of ${selectedResource.resource_title}`}
                        />
                      </>
                    )}
                  </View>
                )}

                {selectedResource.file_type?.startsWith('audio/') && (
                  <ExpertAudioPlayer uri={selectedResource.file_url} title={selectedResource.resource_title} />
                )}

                <View style={styles.modalResourceDetails}>
                  {selectedResource.category?.trim() ? (
                    <Text style={styles.modalDetailText}>
                      <Ionicons name="folder-outline" size={15} color="#171233" /> Category: {selectedResource.category}
                    </Text>
                  ) : null}
                  <Text style={styles.modalDetailText}>
                    <Ionicons name="document-text-outline" size={15} color="#171233" /> Type: {selectedResource.file_type?.startsWith('image/') ? 'Image' : selectedResource.file_type?.startsWith('audio/') ? 'Expert audio' : 'PDF file'}
                  </Text>
                </View>

                <View style={styles.modalActions}>
                  {downloadingId !== null ? (
                    <View style={styles.downloadingContainer}>
                      <ActivityIndicator size="small" color="#8B7AC8" />
                      <Text style={[styles.downloadingText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Opening...</Text>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={styles.modalDownloadButton}
                      onPress={handleModalDownload}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`Open file ${selectedResource.resource_title}`}
                    >
                      <Text style={[styles.modalDownloadButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="open-outline" size={16} color="#FFFFFF" /> Open file</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <Modal statusBarTranslucent navigationBarTranslucent visible={uploadOpen} transparent animationType="slide" onRequestClose={() => { if (!uploading) setUploadOpen(false); }}>
        <View style={[styles.modalOverlay, { paddingBottom: keyboardInset }]}>
          <View style={[styles.modalContent, { width: modalWidth }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Upload Resource</Text>
              <TouchableOpacity onPress={() => setUploadOpen(false)} disabled={uploading} style={styles.modalCloseButton} accessibilityRole="button" accessibilityLabel="Close upload" accessibilityState={{ disabled: uploading }}>
                <Ionicons name="close" size={20} color="#171233" />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalBody} keyboardShouldPersistTaps="handled">
              <TextInput style={styles.uploadInput} placeholder="Title" placeholderTextColor="#6E6A85" value={uploadTitle} onChangeText={setUploadTitle} maxLength={120} accessibilityLabel="Resource title" />
              <TextInput style={styles.uploadInput} placeholder="Description (optional)" placeholderTextColor="#6E6A85" value={uploadDescription} onChangeText={setUploadDescription} maxLength={300} multiline accessibilityLabel="Resource description" />
              <TextInput style={styles.uploadInput} placeholder="Category (optional)" placeholderTextColor="#6E6A85" value={uploadCategory} onChangeText={setUploadCategory} maxLength={60} accessibilityLabel="Resource category" />
              <TouchableOpacity style={styles.retryButton} onPress={() => { void pickResourceFile(); }} disabled={uploading} accessibilityRole="button" accessibilityLabel="Choose file" accessibilityState={{ disabled: uploading }}>
                <Text style={[styles.retryButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{uploadFile ? uploadFile.name : 'Choose PDF / JPG / PNG / Audio'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.uploadButton, uploading && { opacity: 0.6 }]}
                onPress={() => { void handleUpload(); }}
                disabled={uploading}
                accessibilityRole="button"
                accessibilityLabel="Upload"
                accessibilityState={{ disabled: uploading, busy: uploading }}
              >
                {uploading
                  ? <ActivityIndicator color="#fff" accessibilityLabel="Uploading resource" />
                  : <Text style={[styles.uploadButtonText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Upload</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Footer */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>
          {visibleResources.length} resource{visibleResources.length !== 1 ? 's' : ''} shown{hasNextPage ? ' \u2022 scroll for more' : ''}
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  uploadButton: { backgroundColor: '#5B4BC4', marginHorizontal: 20, marginTop: 14, minHeight: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  uploadButtonText: { color: '#fff', fontWeight: 'bold', fontSize: 15 },
  uploadInput: { backgroundColor: '#F7F0FE', borderWidth: 1, borderColor: '#EFE9FB', borderRadius: 16, padding: 12, marginBottom: 10, fontSize: 16, color: '#171233', minHeight: 48 },
  container: {
    flex: 1,
  },
  header: {
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
  },
  backButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 24,
  },
  backButtonText: {
    color: '#171233',
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerCenter: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  headerTitle: {
    color: '#171233',
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  headerSubtitle: {
    color: '#4B4560',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 4,
  },
  categoriesContainer: {
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE9FB',
  },
  categoriesList: {
    paddingHorizontal: 20,
  },
  categoryButton: {
    backgroundColor: '#F7F0FE',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 24,
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#EFE9FB',
  },
  selectedCategoryButton: {
    backgroundColor: '#E7E4FB',
    borderColor: '#D9CFF5',
  },
  categoryButtonText: {
    fontSize: 14,
    color: '#4B4560',
    fontWeight: '500',
  },
  selectedCategoryButtonText: {
    color: '#171233',
    fontWeight: 'bold',
  },
  resourcesContainer: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 18,
    color: '#4B4560',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  emptyIcon: {
    fontSize: 60,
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
  resourcesList: {
    padding: 20,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  resourceCard: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 16,
    marginBottom: 16,
    elevation: 2,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
  },
  resourceHeader: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  resourceIcon: {
    width: 50,
    height: 50,
    backgroundColor: '#F7F0FE',
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  resourceIconText: {
    fontSize: 24,
  },
  resourceInfo: {
    flex: 1,
    minWidth: 0,
  },
  resourceTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 4,
  },
  resourceDescription: {
    fontSize: 14,
    color: '#4B4560',
    lineHeight: 20,
  },
  resourceMeta: {
    marginBottom: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  resourceMetaText: {
    fontSize: 12,
    color: '#4B4560',
  },
  resourceActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  previewButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#EFE9FB',
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderRadius: 24,
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  previewButtonText: {
    color: '#171233',
    fontSize: 14,
    fontWeight: 'bold',
  },
  downloadButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#E3EAFB',
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderRadius: 24,
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  downloadButtonText: {
    color: '#2E6BD8',
    fontSize: 14,
    fontWeight: 'bold',
  },
  deleteButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#C2436B',
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderRadius: 24,
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(23, 18, 51, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#F7F0FE',
    borderRadius: 16,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE9FB',
  },
  modalTitle: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
    fontSize: 20,
    fontWeight: 'bold',
    color: '#171233',
  },
  modalCloseButton: {
    width: 44,
    height: 44,
    borderRadius: 26,
    backgroundColor: '#F7F0FE',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCloseText: {
    fontSize: 16,
    color: '#4B4560',
  },
  modalBody: {
    padding: 20,
  },
  modalResourceTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#171233',
    marginBottom: 10,
  },
  modalResourceDescription: {
    fontSize: 16,
    color: '#4B4560',
    lineHeight: 24,
    marginBottom: 20,
  },
  modalResourceDetails: {
    marginBottom: 20,
  },
  modalDetailText: {
    fontSize: 14,
    color: '#4B4560',
    marginBottom: 8,
  },
  modalActions: {
    alignItems: 'center',
  },
  modalDownloadButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#6D5BD0',
    paddingHorizontal: 30,
    paddingVertical: 12,
    borderRadius: 25,
    width: '100%',
    alignItems: 'center',
  },
  modalDownloadButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  previewContainer: {
    marginVertical: 15,
    backgroundColor: '#F7F0FE',
    borderRadius: 16,
    overflow: 'hidden',
    minHeight: 200,
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewImage: {
    width: '100%',
    height: 300,
    maxHeight: 360,
  },
  previewSpinner: {
    position: 'absolute',
  },
  previewFallbackText: {
    fontSize: 14,
    color: '#4B4560',
    textAlign: 'center',
    padding: 20,
  },
  retryButton: {
    marginTop: 20,
    backgroundColor: '#6D5BD0',
    paddingHorizontal: 24,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 26,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  downloadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
  },
  downloadingText: {
    marginLeft: 10,
    fontSize: 16,
    color: '#4B4560',
    fontWeight: '600',
  },
  footer: {
    backgroundColor: '#F7F0FE',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderTopWidth: 1,
    borderTopColor: '#EFE9FB',
  },
  footerText: {
    fontSize: 12,
    color: '#4B4560',
    textAlign: 'center',
  },
});
