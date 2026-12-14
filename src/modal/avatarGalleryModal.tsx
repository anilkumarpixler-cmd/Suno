import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { DraggableSheet } from '../components/Common/DraggableSheet';
import {
  type GalleryPhoto,
  getGalleryAccess,
  loadGalleryPhotos,
  selectMorePhotos,
} from '../services/avatarGallery';
import { theme } from '../Theme/Index';
import { useAppTheme } from '../Theme/ThemeProvider';
import { AvatarCropView } from './avatarCropView';

const COLUMNS = 3;
const GAP = 2;
// Photos read per page while scrolling.
const PAGE = 60;
// The sheet's side padding (DraggableSheet) on each side.
const SHEET_SIDE = 20;
// The grid's height: this share of the screen (the sheet's title and link sit above it).
const GRID_RATIO = 0.6;

type AvatarGalleryModalProps = {
  visible: boolean;
  /** The cropped square (a local JPEG). */
  onUse: (uri: string) => void;
  onClose: () => void;
};

/**
 * My account → Choose from Gallery (Android): Suno's own photo grid in a sheet from the bottom (the
 * same sheet as the Profile photo menu; drag its handle down, tap outside or Back to close). With
 * "Allow all" every photo shows; with "Select photos" only the photos picked in Android's dialog,
 * plus an "Allow access to more photos" link at the top. Tap a photo → Crop photo (full screen, the
 * same as after Take a Photo) → Save; Back there returns to the sheet.
 */
export const AvatarGalleryModal = ({ visible, onUse, onClose }: AvatarGalleryModalProps) => {
  const { colors } = useAppTheme();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const tile = Math.floor((screenWidth - SHEET_SIDE * 2 - GAP * (COLUMNS - 1)) / COLUMNS);
  const gridHeight = Math.round(screenHeight * GRID_RATIO);

  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [access, setAccess] = useState<'all' | 'limited' | 'none'>('all');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  // The photo being cropped: the sheet is away meanwhile, the crop screen shows.
  const [chosen, setChosen] = useState<GalleryPhoto | null>(null);
  // Set when a photo is tapped: the sheet slides away for the crop, not to close the gallery.
  const pickingRef = useRef<GalleryPhoto | null>(null);
  // Paging: more to read, and one read at a time.
  const hasMoreRef = useRef(true);
  const busyRef = useRef(false);
  const countRef = useRef(0);

  /** Reads the first page again (opened, or the allowed photos changed). */
  const reload = useCallback(async () => {
    busyRef.current = true;
    setLoading(true);
    setFailed(false);
    try {
      const [nextAccess, first] = await Promise.all([getGalleryAccess(), loadGalleryPhotos(0, PAGE)]);
      setAccess(nextAccess);
      setPhotos(first);
      countRef.current = first.length;
      hasMoreRef.current = first.length === PAGE;
    } catch {
      setPhotos([]);
      countRef.current = 0;
      hasMoreRef.current = false;
      setFailed(true);
    } finally {
      busyRef.current = false;
      setLoading(false);
    }
  }, []);

  const loadMore = async () => {
    if (busyRef.current || !hasMoreRef.current) return;
    busyRef.current = true;
    try {
      const next = await loadGalleryPhotos(countRef.current, PAGE);
      countRef.current += next.length;
      hasMoreRef.current = next.length === PAGE;
      setPhotos((current) => [...current, ...next]);
    } catch {
      hasMoreRef.current = false;
    } finally {
      busyRef.current = false;
    }
  };

  useEffect(() => {
    if (!visible) {
      pickingRef.current = null;
      setChosen(null);
      return;
    }
    void reload();
    // Back from Settings (photo access changed there): read the photos again.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void reload();
    });
    return () => subscription.remove();
  }, [visible, reload]);

  const handleSelectMore = async () => {
    await selectMorePhotos();
    await reload();
  };

  /** The sheet finished sliding away: a tapped photo goes on to the crop; anything else closes. */
  const handleSheetClosed = () => {
    if (pickingRef.current) return;
    onClose();
  };

  /** Crop → Back: the sheet comes up again with the same photos. */
  const backToGrid = () => {
    pickingRef.current = null;
    setChosen(null);
  };

  const empty = loading ? (
    <View style={styles.center}>
      <ActivityIndicator color={colors.primary} />
    </View>
  ) : (
    <View style={styles.center}>
      <MaterialIcons name="photo-library" size={48} color={colors.textMuted} />
      <Text style={[styles.emptyText, { color: colors.textMuted }]}>
        {failed
          ? "Couldn't load your photos."
          : access === 'limited'
            ? 'No photos selected yet.'
            : 'No photos on this phone.'}
      </Text>
      {access === 'limited' || failed ? (
        <Pressable
          style={({ pressed }) => [styles.emptyButton, { backgroundColor: colors.primary }, pressed && styles.pressed]}
          onPress={() => void (failed ? reload() : handleSelectMore())}
          accessibilityRole="button"
          accessibilityLabel={failed ? 'Try again' : 'Select photos'}>
          <Text style={styles.emptyButtonText}>{failed ? 'Try again' : 'Select photos'}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <>
      <DraggableSheet
        visible={visible && chosen === null}
        onClose={handleSheetClosed}
        // The grid scrolls: only the handle drags the sheet.
        dragHandleOnly
        top={(closeThen) => (
          <>
            <Text style={[styles.title, { color: colors.textDark }]}>Choose a photo</Text>

            {/* "Select photos" was chosen: only those photos show; this link gives Suno more. */}
            {access === 'limited' ? (
              <Pressable
                style={({ pressed }) => [styles.limitedLink, { backgroundColor: colors.pillBg }, pressed && styles.pressed]}
                onPress={() => void handleSelectMore()}
                accessibilityRole="link"
                accessibilityLabel="Allow access to more photos">
                <MaterialIcons name="add-photo-alternate" size={22} color={colors.primary} />
                <Text style={[styles.limitedText, { color: colors.primary }]}>Allow access to more photos</Text>
                <MaterialIcons name="chevron-right" size={22} color={colors.primary} />
              </Pressable>
            ) : null}

            <View style={{ height: gridHeight }}>
              <FlatList
                data={photos}
                keyExtractor={(item) => item.uri}
                numColumns={COLUMNS}
                columnWrapperStyle={styles.row}
                contentContainerStyle={photos.length === 0 ? styles.emptyContainer : undefined}
                ListEmptyComponent={empty}
                onEndReached={() => void loadMore()}
                onEndReachedThreshold={0.6}
                initialNumToRender={24}
                windowSize={7}
                removeClippedSubviews
                showsVerticalScrollIndicator={false}
                renderItem={({ item }) => (
                  <Pressable
                    style={({ pressed }) => [styles.tile, { width: tile, height: tile }, pressed && styles.pressed]}
                    onPress={() => {
                      // The sheet slides away first, then the crop screen opens.
                      pickingRef.current = item;
                      closeThen(() => setChosen(item));
                    }}
                    accessibilityRole="imagebutton"
                    accessibilityLabel="Photo">
                    <Image
                      source={{ uri: item.uri }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      recyclingKey={item.uri}
                      transition={100}
                    />
                  </Pressable>
                )}
              />
            </View>
          </>
        )}
      />

      {/* A tapped photo: Crop photo, full screen (Back returns to the sheet). */}
      <Modal visible={chosen !== null} animationType="slide" statusBarTranslucent onRequestClose={backToGrid}>
        {chosen ? (
          <AvatarCropView
            uri={chosen.uri}
            width={chosen.width || 1}
            height={chosen.height || 1}
            backLabel="Back"
            onRetake={backToGrid}
            onSave={(uri) => {
              pickingRef.current = null;
              setChosen(null);
              onUse(uri);
            }}
          />
        ) : null}
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  title: { ...theme.typography.cardTitle, marginBottom: 12 },
  limitedLink: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    paddingHorizontal: 14,
    minHeight: 48,
    borderRadius: 14,
  },
  limitedText: { ...theme.typography.section, flex: 1, marginHorizontal: 10 },
  row: { gap: GAP, marginBottom: GAP },
  tile: { borderRadius: 4, overflow: 'hidden' },
  emptyContainer: { flexGrow: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  emptyText: { ...theme.typography.body, textAlign: 'center', marginTop: 12 },
  emptyButton: { marginTop: 18, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 22 },
  emptyButtonText: { ...theme.typography.section, color: '#FFFFFF' },
  pressed: { opacity: 0.6 },
});
