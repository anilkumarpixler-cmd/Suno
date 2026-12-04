import { Pressable, Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { DraggableSheet } from '../components/Common/DraggableSheet';
import { theme, ThemeColors } from '../Theme/Index';
import { useAppTheme, useThemedStyles } from '../Theme/ThemeProvider';

type AvatarPhotoSheetProps = {
  visible: boolean;
  /** A photo is set: Remove image shows. */
  hasPhoto: boolean;
  onTakePhoto: () => void;
  onChooseFromGallery: () => void;
  onRemove: () => void;
  onClose: () => void;
};

/** My account → tap the avatar: Take a Photo, Choose from Gallery, Remove image (when there is a
 * photo) and Cancel. The same sheet as the account switcher and Now Playing's ⋮ (DraggableSheet):
 * slides up, drag / flick down, tap outside or Back close it. */
export const AvatarPhotoSheet = ({
  visible,
  hasPhoto,
  onTakePhoto,
  onChooseFromGallery,
  onRemove,
  onClose,
}: AvatarPhotoSheetProps) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();

  return (
    <DraggableSheet
      visible={visible}
      onClose={onClose}
      // A row slides the sheet away first (closeThen), then the camera / gallery / confirm opens.
      top={(closeThen) => (
        <>
          <Text style={styles.title}>Profile photo</Text>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => closeThen(onTakePhoto)}
            accessibilityRole="button"
            accessibilityLabel="Take a photo">
            <MaterialIcons name="photo-camera" size={24} color={colors.primary} />
            <Text style={styles.rowLabel}>Take a Photo</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => closeThen(onChooseFromGallery)}
            accessibilityRole="button"
            accessibilityLabel="Choose from gallery">
            <MaterialIcons name="photo-library" size={24} color={colors.primary} />
            <Text style={styles.rowLabel}>Choose from Gallery</Text>
          </Pressable>
          {hasPhoto ? (
            <Pressable
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              onPress={() => closeThen(onRemove)}
              accessibilityRole="button"
              accessibilityLabel="Remove image">
              <MaterialIcons name="delete-outline" size={24} color={colors.danger} />
              <Text style={[styles.rowLabel, styles.danger]}>Remove image</Text>
            </Pressable>
          ) : null}
          {/* A full-width filled button (soft grey), like the app's other buttons. */}
          <Pressable
            style={({ pressed }) => [styles.cancel, pressed && styles.rowPressed]}
            onPress={() => closeThen(() => undefined)}
            accessibilityRole="button"
            accessibilityLabel="Cancel">
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </>
      )}
    />
  );
};

// Rows as in the account switcher and Now Playing's ⋮ sheet.
const makeStyles = (colors: ThemeColors) => ({
  title: { ...theme.typography.cardTitle, color: colors.textDark, marginBottom: 8 },
  row: {
    minHeight: 54,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderRadius: 12,
  },
  rowPressed: { opacity: 0.6 },
  rowLabel: { ...theme.typography.section, color: colors.textDark, marginLeft: 14, flex: 1 },
  danger: { color: colors.danger },
  cancel: {
    minHeight: 50,
    marginTop: 14,
    borderRadius: 16,
    backgroundColor: colors.pillBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  cancelText: { ...theme.typography.section, fontWeight: '700' as const, color: colors.textDark },
});
