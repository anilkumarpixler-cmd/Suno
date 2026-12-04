import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, TextInput, View, Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { TopSafeView } from '@/components/Common/TopSafeView';
import { useApp } from '@/Context/AppContext';
import { spacing, theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { BouncingDots } from '@/components/Common/BouncingDots';
import { showToast } from '@/components/Common/Toast';
import { Voice } from '@/Types';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { ConfirmModal } from '@/modal/confirmModal';
import { PreviewModal } from '@/modal/previewModal';
import { claimMedia, releaseMedia } from '@/services/activeMedia';
import { normalize } from '@/storage/searchHistory';

const SYSTEM_VOICE_NAME = 'System Voice';

interface VoiceCardProps {
  voice: Voice;
  isSelected: boolean;
  onSetDefault: (voiceId: string) => void;
  onUseForStory: (voiceId: string) => void;
  onPreviewVoice: (voice: Voice) => void;
  onDeleteVoice: (voiceId: string) => void;
}

const PREPARING_COLOR = '#F5C84B';

/** Ready only once the voice is cloned and loaded on the GPU, not when the recording is saved. */
const VoiceStateLabel: React.FC<{ voice: Voice }> = ({ voice }) => {
  const { colors } = useAppTheme();
  if (!voice.state) return <>{voice.status}</>;
  const [icon, color, label]: [keyof typeof MaterialIcons.glyphMap, string, string] =
    voice.state === 'ready'
      ? ['check-circle', colors.success, 'Voice ready']
      : voice.state === 'error'
        ? ['error', colors.danger, 'Voice failed']
        : ['hourglass-top', PREPARING_COLOR, 'Preparing voice…'];
  // Nested in the meta line's Text, so it wraps with the rest of the line.
  return (
    <>
      <MaterialIcons name={icon} size={14} color={color} /> {label}
    </>
  );
};

const VoiceCard: React.FC<VoiceCardProps> = ({
  voice,
  isSelected,
  onSetDefault,
  onPreviewVoice,
  onDeleteVoice,
}) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const failed = voice.state === 'error';
  return (
  <View style={styles.voiceCard}>
    <View style={styles.voiceTopRow}>
      <View style={styles.avatarCircle}>
        <MaterialIcons name="record-voice-over" size={28} color={colors.primary} />
      </View>
      <View style={styles.voiceDetails}>
        <Text style={styles.voiceName}>{voice.name}</Text>
        <Text style={styles.metaText}>
          {voice.languages.join(' · ')} · {isSelected ? 'Default · ' : ''}
          <VoiceStateLabel voice={voice} />
        </Text>
        {failed && voice.stateError ? (
          <Text style={styles.metaText} numberOfLines={2}>
            {voice.stateError}
          </Text>
        ) : null}
      </View>
      {isSelected && (
        <View style={styles.defaultStatus} accessible accessibilityLabel={`${voice.name} selected`}>
          <MaterialIcons name="check-circle" size={28} color={colors.success} />
        </View>
      )}
    </View>

    <View style={styles.actionRow}>
      <Pressable
        style={styles.actionButton}
        onPress={() => onPreviewVoice(voice)}
        accessibilityRole="button"
        accessibilityLabel={`Preview ${voice.name}`}>
        <MaterialIcons name="play-arrow" size={22} color={colors.textDark} />
        <Text style={styles.actionText}>Preview</Text>
      </Pressable>
      {/* A failed voice can only be deleted and recorded again (the server has no retry). */}
      {!failed && (
        <Pressable
          style={styles.actionButton}
          onPress={() => onSetDefault(voice.id)}
          accessibilityRole="button"
          accessibilityLabel={`Set ${voice.name} as default`}>
          <Text style={styles.actionText}>Default</Text>
        </Pressable>
      )}
      <Pressable
        style={styles.actionButton}
        onPress={() => onDeleteVoice(voice.id)}
        accessibilityRole="button"
        accessibilityLabel={`Delete ${voice.name}`}>
        <Text style={styles.actionText}>Delete</Text>
      </Pressable>
    </View>
  </View>
  );
};

export const FamilyVoicesScreen: React.FC = () => {
  // Ends above the floating mini player while it shows, else a small gap.
  const bottomSpace = useContentBottomSpace();
  const {
    voices,
    voicesStatus,
    connection,
    defaultNarratorId,
    setDefaultVoice,
    setCurrentScreen,
    deleteVoice,
    narratorPickerStoryId,
    selectNarrator,
    activeStory,
  } = useApp();
  const { gradients, colors } = useAppTheme();
  const styles = useThemedStyles(makeStyles);
  const isPicker = Boolean(narratorPickerStoryId);
  // One global narrator plays every story, in the picker and on the Voices tab alike.
  const selectedVoiceId = defaultNarratorId || undefined;
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const player = useAudioPlayer(previewUri ?? undefined);
  const status = useAudioPlayerStatus(player);
  // Kept after the pop-up closes, so its text doesn't flip to "this voice" while it fades out.
  const [deleteName, setDeleteName] = useState('');

  useEffect(() => {
    if (previewUri) player.replace(previewUri);
    else {
      player.pause();
      player.seekTo(0);
    }
  }, [previewUri]);

  const handleSetDefault = (voiceId: string) => {
    const voice = voices.find((item) => item.id === voiceId);
    if (!voice) return;

    if (isPicker) {
      selectNarrator(voiceId);
      showToast(`${voice.name} is now narrating`, 'success');
      setCurrentScreen('NowPlaying');
      return;
    }

    if (voiceId === defaultNarratorId) return;
    setDefaultVoice(voiceId);
    showToast(`${voice.name} is now your default narrator`, 'success');
  };

  const handleUseForStory = (voiceId: string) => {
    if (!activeStory) {
      setCurrentScreen('Home');
      return;
    }
    if (activeStory.narratorId === voiceId) {
      setCurrentScreen('NowPlaying');
      return;
    }
    const voice = voices.find((item) => item.id === voiceId);
    // One global narrator: switching it restarts the playing story in this voice.
    selectNarrator(voiceId);
    showToast(`${voice?.name || 'Narrator'} is narrating this story`);
    setCurrentScreen('NowPlaying');
  };

  const handleBack = () => {
    setCurrentScreen(isPicker && activeStory ? 'NowPlaying' : 'Home');
  };

  const handlePreviewVoice = (voice: Voice) => {
    if (!voice.audioUri) {
      Alert.alert('No recording', 'This voice does not have a recording.');
      return;
    }
    setPreviewUri(voice.audioUri);
  };

  // Stable: a story starting stops the preview (one sound at a time).
  const stopPreviewRef = useRef<() => void>(() => undefined);
  const stopPreviewForOtherMedia = useRef(() => stopPreviewRef.current()).current;
  useEffect(() => () => releaseMedia(stopPreviewForOtherMedia), []);

  const handlePlayPreview = () => {
    if (!previewUri) return;
    claimMedia(stopPreviewForOtherMedia);
    player.seekTo(0);
    player.play();
  };

  const handleStopPreview = () => {
    releaseMedia(stopPreviewForOtherMedia);
    player.pause();
    player.seekTo(0);
  };
  stopPreviewRef.current = handleStopPreview;

  // Voices whose delete request is running: hidden from the list so Delete can't be sent twice.
  // Ref for the guard (a second tap can arrive before the re-render), state for the list.
  const deletingIdsRef = useRef<string[]>([]);
  const [deletingIds, setDeletingIds] = useState<string[]>([]);

  const setDeleting = (voiceId: string, deleting: boolean) => {
    const next = deleting
      ? [...deletingIdsRef.current, voiceId]
      : deletingIdsRef.current.filter((id) => id !== voiceId);
    deletingIdsRef.current = next;
    setDeletingIds(next);
  };

  const handleDeleteVoice = (voiceId: string) => {
    if (deletingIdsRef.current.includes(voiceId)) return;
    setDeleteName(voices.find((item) => item.id === voiceId)?.name ?? 'this voice');
    setPendingDeleteId(voiceId);
  };

  const handleCancelDelete = () => {
    setPendingDeleteId(null);
  };

  const handleConfirmDelete = () => {
    const voiceId = pendingDeleteId;
    const voice = voices.find((item) => item.id === voiceId);
    setPendingDeleteId(null);
    if (!voiceId || deletingIdsRef.current.includes(voiceId)) return;
    // Hidden at once; the toast follows the server's answer. A failed delete shows the card again.
    setDeleting(voiceId, true);
    deleteVoice(voiceId)
      .then(() => {
        if (previewUri && voice?.audioUri === previewUri) setPreviewUri(null);
        showToast(`${voice?.name ?? 'Voice'} deleted successfully`, 'success');
      })
      .catch((error) =>
        showToast(error instanceof Error ? error.message : 'Could not delete the voice', 'error'),
      )
      .finally(() => setDeleting(voiceId, false));
  };

  const visibleVoices = voices.filter((voice) => !deletingIds.includes(voice.id));
  const listedVoices = isPicker
    ? visibleVoices.filter((voice) => Boolean(voice.audioUri))
    : visibleVoices;

  // Search by the voice's name only ("pa" finds "Papa"); case and extra spaces don't matter.
  const [query, setQuery] = useState('');
  const normalizedQuery = normalize(query);
  const nameMatches = (name: string) => !normalizedQuery || normalize(name).includes(normalizedQuery);
  const shownVoices = listedVoices.filter((voice) => nameMatches(voice.name));
  const showSystemVoice = nameMatches(SYSTEM_VOICE_NAME);
  const noMatches = Boolean(normalizedQuery) && shownVoices.length === 0 && !showSystemVoice;

  return (
    <TopSafeView style={styles.container}>
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={() => setCurrentScreen(isPicker ? 'NowPlaying' : 'Home')}
          accessibilityRole="button"
          accessibilityLabel="Go back">
          <MaterialIcons name="chevron-left" size={32} color={colors.textDark} />
        </Pressable>
        <Text style={styles.headerTitle}>{isPicker ? 'Choose narrator' : 'Family Voices'}</Text>
        <Pressable
          style={styles.addButton}
          onPress={() => setCurrentScreen('AddVoice')}
          accessibilityRole="button"
          accessibilityLabel="Add a family voice">
          <MaterialIcons name="add" size={26} color={colors.textDark} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
        <LinearGradient
          colors={gradients.hero}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroCard}>
          <Text style={styles.heroTitle}>{'Your family, in every\nstory.'}</Text>
          <Text style={styles.heroDescription}>
            {'Record voices once and use them to\nnarrate stories whenever you want.'}
          </Text>
        </LinearGradient>

        <Text style={styles.sectionTitle}>{isPicker ? 'Choose narrator' : 'Your voices'}</Text>

        {/* Only once there are family voices to search. */}
        {listedVoices.length > 0 && (
          <View style={styles.searchBox}>
            <MaterialIcons name="search" size={22} color={colors.textMuted} style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search voices by name"
              placeholderTextColor={colors.placeholder}
              selectionColor={colors.primary}
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Search voices by name"
            />
            {query !== '' && (
              <Pressable
                style={styles.clearButton}
                onPress={() => setQuery('')}
                accessibilityRole="button"
                accessibilityLabel="Clear search">
                <MaterialIcons name="close" size={20} color={colors.textMuted} />
              </Pressable>
            )}
          </View>
        )}

        
          <PreviewModal
            visible={previewUri !== null}
            previewUri={previewUri}
            isPlaying={status.playing}
            setPreviewUri={(uri: string | null) => {
              if (!uri) handleStopPreview();
              setPreviewUri(uri);
            }}
            handlePlayPreview={handlePlayPreview}
            handleStopPreview={handleStopPreview}
          />

          <ConfirmModal
            visible={pendingDeleteId !== null}
            title="Delete voice"
            message={`Remove ${deleteName}? This cannot be undone.`}
            onCancel={handleCancelDelete}
            onConfirm={handleConfirmDelete}
          />

        {/* Always first: the device voice is the default narrator until a family voice is chosen. */}
        {showSystemVoice && (
          <Pressable
            style={styles.voiceCard}
            onPress={() => {
              if (isPicker) {
                selectNarrator('');
                showToast('Using system voice', 'success');
                setCurrentScreen('NowPlaying');
                return;
              }
              if (!selectedVoiceId) return;
              setDefaultVoice('');
              showToast('System Voice is now your default narrator', 'success');
            }}
            accessibilityRole="button"
            accessibilityLabel="Use system voice">
            <View style={styles.voiceTopRow}>
              <View style={styles.avatarCircle}>
                <MaterialIcons name="volume-up" size={28} color={colors.primary} />
              </View>
              <View style={styles.voiceDetails}>
                <Text style={styles.voiceName}>{SYSTEM_VOICE_NAME}</Text>
                <Text style={styles.metaText}>Device speech · no cloning</Text>
              </View>
              {!selectedVoiceId && (
                <View style={styles.defaultStatus} accessible accessibilityLabel="System Voice selected">
                  <MaterialIcons name="check-circle" size={28} color={colors.success} />
                </View>
              )}
            </View>
          </Pressable>
        )}

        {noMatches && (
          <View style={styles.stateBox}>
            {/* Watermark (as on Search): faded "search, no result". */}
            <View style={styles.watermark} pointerEvents="none" importantForAccessibility="no-hide-descendants">
              <MaterialIcons name="search-off" size={88} color={colors.textMuted} />
            </View>
            <Text style={[styles.voiceName, styles.stateText]}>{`No voices named "${query.trim()}"`}</Text>
            <Text style={[styles.metaText, styles.stateText]}>Try a different name.</Text>
          </View>
        )}

        {shownVoices.map((voice) => (
          <VoiceCard
            key={voice.id}
            voice={voice}
            isSelected={voice.id === selectedVoiceId}
            onSetDefault={handleSetDefault}
            onUseForStory={handleUseForStory}
            onPreviewVoice={handlePreviewVoice}
            onDeleteVoice={handleDeleteVoice}
          />
        ))}

        {visibleVoices.length === 0 && (
          // Centred in the space between the list and "Add family voice" (as the other pages).
          <View style={styles.stateBox}>
            {/* No Retry: the app reconnects on its own once the server is back. */}
            {voicesStatus === 'offline' ? (
              <>
                {/* Watermark (as on Home), faded: no Wi-Fi / data, or the server not answering. */}
                <View style={styles.watermark} pointerEvents="none" importantForAccessibility="no-hide-descendants">
                  <MaterialIcons
                    name={connection === 'noNetwork' ? 'wifi-off' : 'cloud-off'}
                    size={88}
                    color={colors.textMuted}
                  />
                </View>
                <Text style={[styles.voiceName, styles.stateText]}>
                  {connection === 'noNetwork' ? 'No network connection' : 'Server not connected'}
                </Text>
                <Text style={[styles.metaText, styles.stateText]}>
                  {connection === 'noNetwork'
                    ? 'Check your Wi-Fi or mobile data.'
                    : "Your family voices will appear once it's back."}
                </Text>
              </>
            ) : voicesStatus === 'loading' ? (
              <BouncingDots accessibilityLabel="Loading voices" />
            ) : (
              <>
                {/* Watermark (as on Home's empty list): a faded microphone. */}
                <View style={styles.watermark} pointerEvents="none" importantForAccessibility="no-hide-descendants">
                  <MaterialIcons name="mic" size={88} color={colors.textMuted} />
                </View>
                <Text style={[styles.metaText, styles.stateText]}>No voices yet. Tap + to record one.</Text>
              </>
            )}
          </View>
        )}

        <Pressable
          style={styles.addVoiceButton}
          onPress={() => setCurrentScreen('AddVoice')}
          accessibilityRole="button"
          accessibilityLabel="Add family voice">
          <MaterialIcons name="add" size={22} color={colors.onPrimary} />
          <Text style={styles.addVoiceButtonText}>Add family voice</Text>
        </Pressable>
      </ScrollView>
    </TopSafeView>
  );
};

export const VoicesScreen = FamilyVoicesScreen;

export default VoicesScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    height: 60,
    paddingHorizontal: 20,
    alignItems: 'center' as const,
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
  },
  backButton: {
    width: 42,
    height: 42,
    alignItems: 'flex-start' as const,
    justifyContent: 'center' as const,
    zIndex: 1,
  },
  headerTitle: {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    textAlign: 'center' as const,
    color: colors.textDark,
    ...theme.typography.screenTitle,
  },
  addButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.cardBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderWidth: 1,
    borderColor: colors.borderLight,
    zIndex: 1,
  },
  // Extra bottom space so the last button clears the mini player.
  // flexGrow: an empty / offline message can fill the rest of the screen and centre in it.
  content: { paddingHorizontal: 19, paddingTop: 28, flexGrow: 1 },
  heroCard: {
    height: 170,
    borderRadius: 28,
    paddingHorizontal: 22,
    paddingVertical: 23,
  },
  heroTitle: {
    color: colors.textDark,
    ...theme.typography.hero,
    marginBottom: 11,
  },
  heroDescription: { ...theme.typography.body, color: colors.textMuted },
  sectionTitle: {
    color: colors.textDark,
    ...theme.typography.section,
    marginTop: 30,
    marginBottom: 14,
    marginLeft: 13,
  },
  // Same box as the Search page.
  searchBox: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 14,
    minHeight: 51,
    marginBottom: 13,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  searchIcon: { marginRight: 8 },
  searchInput: {
    flex: 1,
    paddingVertical: 13,
    color: colors.textDark,
    ...theme.typography.body,
  },
  clearButton: {
    width: 32,
    height: 32,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  voiceCard: {
    backgroundColor: colors.cardBg,
    borderColor: colors.borderLight,
    borderRadius: 21,
    borderWidth: 1,
    padding: 18,
    marginBottom: 13,
  },
  voiceTopRow: { minHeight: 52, flexDirection: 'row' as const, alignItems: 'center' as const },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginRight: 14,
  },
  voiceDetails: { flex: 1 },
  voiceName: { ...theme.typography.cardTitle, color: colors.textDark },
  metaText: { ...theme.typography.body, color: colors.textMuted, marginTop: 4 },
  // Empty / offline / no match: no card, centred in the free space (the page grows to the screen),
  // with a faded watermark (as on Home / Search / Favorites).
  stateBox: {
    flex: 1,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    paddingVertical: 32,
    paddingHorizontal: spacing.md,
  },
  stateText: { textAlign: 'center' as const },
  watermark: { opacity: 0.25, marginBottom: 12, alignItems: 'center' as const },
  // The green tick is the Expo icon itself (check-circle), no drawn circle behind it.
  defaultStatus: {
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  actionRow: { flexDirection: 'row' as const, gap: spacing.sm, marginTop: 18 },
  actionButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    flexDirection: 'row' as const,
    gap: 8,
  },
  actionText: { ...theme.typography.section, color: colors.textDark },
  addVoiceButton: {
    minHeight: 52,
    borderRadius: 15,
    backgroundColor: colors.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    flexDirection: 'row' as const,
    gap: 6,
    marginTop: 2,
  },
  addVoiceButtonText: { ...theme.typography.section, color: colors.onPrimary },
});
