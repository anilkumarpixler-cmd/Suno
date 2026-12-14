import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { ProfileMoreMenu } from '@/components/Common/ProfileMoreMenu';
import { showToast } from '@/components/Common/Toast';
import { UserAvatar } from '@/components/Common/UserAvatar';
import { askCameraPermission, AvatarCameraModal, cameraAvailable } from '@/modal/avatarCameraModal';
import { AvatarPhotoSheet } from '@/modal/avatarPhotoSheet';
import { ProfileCardModal } from '@/modal/profileCardModal';
import { AuthError } from '@/services/authApi';
import { AvatarGalleryModal } from '@/modal/avatarGalleryModal';
import {
  askGalleryPermission,
  galleryAvailable,
  pickAvatarFromGallery,
  sunoGalleryAvailable,
} from '@/services/avatarGallery';
import { ProfileQrModal } from '@/modal/profileQrModal';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { useAccountSwitcher } from '@/hooks/useAccountSwitcher';
import { ConfirmModal } from '@/modal/confirmModal';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';

/** A settings-style row: icon and label on the left, the value on the right (also About). */
export const DetailRow: React.FC<{
  icon: keyof typeof MaterialIcons.glyphMap;
  label: string;
  value: string;
  muted?: boolean;
  /** The icon in a soft round badge of this colour (My account); none: a plain grey icon. */
  badgeColor?: string;
}> = ({ icon, label, value, muted = false, badgeColor }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}, ${value}`}>
      {badgeColor ? (
        <IconBadge icon={icon} color={badgeColor} />
      ) : (
        <MaterialIcons name={icon} size={22} color={colors.textMuted} />
      )}
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, muted && styles.rowValueMuted]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
};

/** An icon in a round badge: the colour at ~12% behind it. (Also About's feature rows.) */
export const IconBadge: React.FC<{ icon: keyof typeof MaterialIcons.glyphMap; color: string }> = ({
  icon,
  color,
}) => {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.badge, { backgroundColor: `${color}1F` }]}>
      <MaterialIcons name={icon} size={20} color={color} />
    </View>
  );
};

/** A row that opens its page (badge, label, chevron): My account → Account management, and the
 * Account management page's Deactivate / Delete rows. */
export const ManageRow: React.FC<{
  icon: keyof typeof MaterialIcons.glyphMap;
  color: string;
  label: string;
  onPress: () => void;
}> = ({ icon, color, label, onPress }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <IconBadge icon={icon} color={color} />
      <Text style={[styles.rowLabel, styles.manageLabel]}>{label}</Text>
      <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
    </Pressable>
  );
};

// The rows' badge colours: Name in the theme colour, Email blue, Log out red (any theme colour).
const EMAIL_BLUE = '#3B82F6';

// How far the rows' sheet overlaps the bottom of the gradient top.
const SHEET_OVERLAP = 24;

/** The signed-in account's details. Edit profile opens Edit account, where the name can be changed
 * (saved on this phone). */
export const AccountScreen: React.FC = () => {
  // Ends above the floating mini player while it shows, else a small gap.
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { user, setAvatar } = useAuth();
  // The same Log out as Profile: only this account; with another saved it becomes active and the
  // app goes back to Profile, so this page never shows the next person's details.
  const { logoutCurrent, logoutMessage } = useAccountSwitcher();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const { top } = useSafeAreaInsets();
  const [logoutVisible, setLogoutVisible] = useState(false);
  // Header ⋮ → Share profile: the share card.
  const [shareVisible, setShareVisible] = useState(false);
  // Header ⋮ → Show QR code.
  const [qrVisible, setQrVisible] = useState(false);
  const name = user?.name || '';
  const initial = (name || user?.email || '?').charAt(0).toUpperCase();
  // Avatar tap: the photo sheet, Suno's camera, the remove confirm, and the upload's spinner.
  const [photoSheetVisible, setPhotoSheetVisible] = useState(false);
  const [cameraVisible, setCameraVisible] = useState(false);
  const [removeVisible, setRemoveVisible] = useState(false);
  // Camera refused with "Don't ask again": the Open Settings pop-up.
  const [cameraBlockedVisible, setCameraBlockedVisible] = useState(false);
  // Photos refused with "Don't allow" for good: the same Open Settings pop-up for the gallery.
  const [galleryBlockedVisible, setGalleryBlockedVisible] = useState(false);
  // Suno's own photo grid (Android): only the photos Android allows Suno to see.
  const [galleryVisible, setGalleryVisible] = useState(false);
  const [uploading, setUploading] = useState(false);

  const handleLogout = () => {
    setLogoutVisible(false);
    logoutCurrent();
  };

  /** Saves the photo (or null: removes it) on the server; every avatar follows. */
  const savePhoto = (photo: { uri: string; type?: string } | null) => {
    setUploading(true);
    setAvatar(photo)
      .then(() => showToast(photo ? 'Profile photo updated' : 'Profile photo removed', 'success'))
      .catch((error: unknown) =>
        showToast(
          error instanceof AuthError && error.status === 0
            ? 'No internet. Try again.'
            : photo
              ? "Couldn't upload. Try again."
              : "Couldn't remove the photo. Try again.",
          'error',
        ),
      )
      .finally(() => setUploading(false));
  };

  const handleTakePhoto = async () => {
    // An APK built before the camera was added: say so, never crash.
    if (!cameraAvailable) return showToast('Update Suno to add a photo', 'info');
    const permission = await askCameraPermission();
    // Refused for good: Android won't ask again, so offer Suno's page in Settings.
    if (permission === 'blocked') return setCameraBlockedVisible(true);
    if (permission === 'denied') return showToast('Allow the camera to take a photo', 'error');
    setCameraVisible(true);
  };

  const handleChooseFromGallery = async () => {
    if (!galleryAvailable) return showToast('Update Suno to add a photo', 'info');
    // Android's "Allow access to photos?" first (Allow all / Select photos / Don't allow).
    const permission = await askGalleryPermission();
    // Refused for good: Android won't ask again, so offer Suno's page in Settings.
    if (permission === 'blocked') return setGalleryBlockedVisible(true);
    if (permission === 'denied') return showToast('Allow photos to choose a profile photo', 'error');
    // Android: Suno's grid, so "Select photos" shows only the photos picked there. (The phone's
    // picker below always shows every photo.)
    if (sunoGalleryAvailable) return setGalleryVisible(true);
    try {
      const picked = await pickAvatarFromGallery();
      if (picked) savePhoto(picked);
    } catch {
      showToast("Couldn't open your photos. Try again.", 'error');
    }
  };

  return (
    // No top safe area: the gradient fills it (its own padding keeps the header below the status bar).
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      {/* The gradient runs up behind the status bar: white icons while this page is on screen.
          Shown, not set on focus: Edit profile (also purple) shows its own, so going between the
          two never flips them dark; the app's own style comes back once neither page is left. */}
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace }} showsVerticalScrollIndicator={false}>
        {/* Full gradient top, edge to edge from the status bar: the header, avatar, name, email and
            Edit profile in white on the theme's accent. */}
        <LinearGradient
          colors={[colors.primary, colors.primaryDark]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.hero, { paddingTop: top }]}>
          <Header
            title="My Account"
            showBack
            onBack={() => setCurrentScreen('Profile')}
            tint={colors.onPrimary}
            rightElement={
              user ? (
                <ProfileMoreMenu
                  name={name || user.email || 'Your account'}
                  email={user.email ?? ''}
                  avatarPath={user.avatarPath}
                  onShare={() => setShareVisible(true)}
                  onShowQr={() => setQrVisible(true)}
                  iconColor={colors.onPrimary}
                />
              ) : null
            }
          />
          <View style={styles.profileHeader}>
            {/* Tap: Take a Photo / Choose from Gallery / Remove image / Cancel. */}
            <Pressable
              onPress={() => setPhotoSheetVisible(true)}
              disabled={!user || uploading}
              accessibilityRole="button"
              accessibilityLabel={user?.avatarPath ? 'Change profile photo' : 'Add profile photo'}>
              <UserAvatar
                user={{ name: initial, avatarPath: user?.avatarPath }}
                style={styles.avatar}
                textStyle={styles.avatarText}>
                {uploading ? (
                  <View style={styles.uploading} pointerEvents="none">
                    <ActivityIndicator color={colors.onPrimary} />
                  </View>
                ) : null}
                {/* 📷 at the bottom-right edge: the circle can be tapped for a photo. */}
                {user ? (
                  <View style={[styles.cameraBadge, { backgroundColor: colors.onPrimary }]} pointerEvents="none">
                    <MaterialIcons name="photo-camera" size={16} color={colors.primary} />
                  </View>
                ) : null}
              </UserAvatar>
            </Pressable>
            <Text style={styles.userName} numberOfLines={1}>
              {name || 'Your account'}
            </Text>
            {Boolean(user?.email) && (
              <Text style={styles.userEmail} numberOfLines={1}>
                {user?.email}
              </Text>
            )}
            {user ? (
              <Pressable
                style={({ pressed }) => [styles.editButton, pressed && styles.rowPressed]}
                onPress={() => setCurrentScreen('AccountEdit')}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Edit profile">
                <MaterialIcons name="edit" size={18} color={colors.onPrimary} />
                <Text style={styles.editText}>Edit profile</Text>
              </Pressable>
            ) : null}
          </View>
        </LinearGradient>

        {/* The rows sit on a sheet in the page colour that overlaps the gradient's bottom. */}
        <View style={styles.sheet}>
        <Text style={styles.sectionLabel}>ACCOUNT DETAILS</Text>
        <View style={styles.list}>
          <DetailRow
            icon="person-outline"
            label="Name"
            value={name || 'Not set'}
            muted={!name}
            badgeColor={colors.primary}
          />
          <View style={[styles.divider, styles.badgeDivider]} />
          <DetailRow
            icon="mail-outline"
            label="Email"
            value={user?.email ?? '—'}
            badgeColor={EMAIL_BLUE}
          />
        </View>
        {!name && (
          <Text style={styles.hint}>Tap Edit profile to add your name.</Text>
        )}

        {/* Opens Account management: Deactivate account and Delete account. */}
        {user ? (
          <View style={[styles.list, styles.logoutList]}>
            <ManageRow
              icon="manage-accounts"
              color={colors.primary}
              label="Account management"
              onPress={() => setCurrentScreen('AccountManagement')}
            />
          </View>
        ) : null}

        <View style={[styles.list, styles.logoutList]}>
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => setLogoutVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Log out">
            <IconBadge icon="logout" color={colors.danger} />
            <Text style={styles.logoutText}>Log out</Text>
          </Pressable>
        </View>
        </View>
      </ScrollView>
      <ConfirmModal
        visible={logoutVisible}
        title="Log out?"
        message={logoutMessage}
        confirmLabel="Log out"
        onCancel={() => setLogoutVisible(false)}
        onConfirm={handleLogout}
      />
      <AvatarPhotoSheet
        visible={photoSheetVisible}
        hasPhoto={Boolean(user?.avatarPath)}
        onTakePhoto={() => void handleTakePhoto()}
        onChooseFromGallery={() => void handleChooseFromGallery()}
        onRemove={() => setRemoveVisible(true)}
        onClose={() => setPhotoSheetVisible(false)}
      />
      <AvatarCameraModal
        visible={cameraVisible}
        onUse={(uri) => {
          setCameraVisible(false);
          savePhoto({ uri, type: 'image/jpeg' });
        }}
        onClose={() => setCameraVisible(false)}
      />
      <AvatarGalleryModal
        visible={galleryVisible}
        onUse={(uri) => {
          setGalleryVisible(false);
          savePhoto({ uri, type: 'image/jpeg' });
        }}
        onClose={() => setGalleryVisible(false)}
      />
      <ConfirmModal
        visible={cameraBlockedVisible}
        title="Camera is off for Suno"
        message="To take a profile photo, open Settings → Permissions → Camera and allow it."
        cancelLabel="Not now"
        confirmLabel="Open Settings"
        confirmVariant="primary"
        onCancel={() => setCameraBlockedVisible(false)}
        onConfirm={() => {
          setCameraBlockedVisible(false);
          Linking.openSettings().catch(() => showToast("Couldn't open Settings", 'error'));
        }}
      />
      <ConfirmModal
        visible={galleryBlockedVisible}
        title="Photos are off for Suno"
        message="To choose a profile photo, open Settings → Permissions → Photos and videos and allow it."
        cancelLabel="Not now"
        confirmLabel="Open Settings"
        confirmVariant="primary"
        onCancel={() => setGalleryBlockedVisible(false)}
        onConfirm={() => {
          setGalleryBlockedVisible(false);
          Linking.openSettings().catch(() => showToast("Couldn't open Settings", 'error'));
        }}
      />
      <ConfirmModal
        visible={removeVisible}
        title="Remove profile photo?"
        message="Your first letter shows again instead of the photo."
        confirmLabel="Remove"
        onCancel={() => setRemoveVisible(false)}
        onConfirm={() => {
          setRemoveVisible(false);
          savePhoto(null);
        }}
      />
      {/* An empty name (an older login) shows the email instead. */}
      <ProfileCardModal
        visible={shareVisible}
        name={name || user?.email || 'Your account'}
        email={user?.email ?? ''}
        avatarPath={user?.avatarPath}
        onClose={() => setShareVisible(false)}
      />
      <ProfileQrModal
        visible={qrVisible}
        name={name || user?.email || 'Your account'}
        email={user?.email ?? ''}
        onClose={() => setQrVisible(false)}
      />
    </SafeAreaView>
  );
};

export default AccountScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // Edge to edge; its bottom is covered by the sheet's overlap.
  hero: { paddingBottom: 28 + SHEET_OVERLAP },
  profileHeader: { alignItems: 'center' as const, paddingHorizontal: 20, paddingTop: 8 },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  sheet: {
    marginTop: -SHEET_OVERLAP,
    paddingHorizontal: 20,
    paddingTop: 4,
    borderTopLeftRadius: SHEET_OVERLAP,
    borderTopRightRadius: SHEET_OVERLAP,
    backgroundColor: colors.background,
  },
  avatar: {
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    // A soft white ring on the gradient.
    borderWidth: 4,
    borderColor: `${colors.onPrimary}59`,
  },
  badge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  avatarText: { fontSize: 46, fontWeight: 'bold' as const, color: colors.primary },
  // 📷 at the bottom-right, on the circle's edge (where the green dot was). Offsets are from
  // inside the 4 px ring.
  cameraBadge: {
    position: 'absolute' as const,
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  // Uploading: a dark veil with a spinner over the circle.
  uploading: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 9999,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  userName: {
    ...theme.typography.cardTitle,
    color: colors.onPrimary,
    marginTop: 12,
    textAlign: 'center' as const,
  },
  userEmail: {
    ...theme.typography.body,
    color: colors.onPrimary,
    opacity: 0.85,
    marginTop: 4,
    textAlign: 'center' as const,
  },
  // A small white-outlined glass pill under the email.
  editButton: {
    minHeight: 40,
    marginTop: 16,
    paddingHorizontal: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.onPrimary,
    backgroundColor: `${colors.onPrimary}26`,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  editText: { ...theme.typography.section, color: colors.onPrimary, marginLeft: 6 },
  sectionLabel: {
    ...theme.typography.caption,
    color: colors.textMuted,
    letterSpacing: 0.8,
    marginTop: 28,
    marginBottom: 8,
    marginLeft: 4,
  },
  list: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    overflow: 'hidden' as const,
  },
  row: {
    minHeight: 56,
    paddingHorizontal: 16,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  rowPressed: { opacity: 0.6 },
  rowLabel: { ...theme.typography.section, color: colors.textDark, marginLeft: 14 },
  manageLabel: { flex: 1 },
  rowValue: {
    ...theme.typography.body,
    color: colors.textDark,
    flex: 1,
    textAlign: 'right' as const,
    marginLeft: 16,
  },
  rowValueMuted: { color: colors.textMuted },
  divider: { height: 1, backgroundColor: colors.borderLight, marginLeft: 52 },
  // Under a badge row: starts where the label does (16 + 36 + 14).
  badgeDivider: { marginLeft: 66 },
  hint: { ...theme.typography.caption, color: colors.textMuted, marginTop: 8, marginLeft: 4 },
  logoutList: { marginTop: 28 },
  logoutText: { ...theme.typography.section, color: colors.danger, marginLeft: 14 },
});
