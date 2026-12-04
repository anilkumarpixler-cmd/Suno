import { Modal, Pressable, Share, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { showToast } from '../components/Common/Toast';
import { UserAvatar } from '../components/Common/UserAvatar';
import { APP_NAME, shareFooter } from '../constants/appInfo';
import { theme, ThemeColors } from '../Theme/Index';
import { useAppTheme, useThemedStyles } from '../Theme/ThemeProvider';

// The same icon as About and the welcome splash.
const APP_ICON = require('../../assets/images/new icon.png');

type ProfileCardModalProps = {
  visible: boolean;
  name: string;
  email: string;
  /** The profile photo's server path, if any (else the first letter). */
  avatarPath?: string | null;
  onClose: () => void;
};

/** Profile → Share profile: the account's card (initial, name, email), shared as text through the
 * phone's share sheet (React Native's own Share: no native module, no rebuild). */
export const ProfileCardModal = ({ visible, name, email, avatarPath, onClose }: ProfileCardModalProps) => {
  const styles = useThemedStyles(makeStyles);
  const { colors, gradients } = useAppTheme();

  const handleShare = async () => {
    const lines = [name, email].filter(Boolean).join('\n');
    try {
      // Closing the share sheet resolves too (dismissedAction): only a real failure shows a toast.
      await Share.share({ title: name, message: `${lines}\n\n${shareFooter()}` });
    } catch {
      showToast('Could not share your profile', 'error');
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      supportedOrientations={['portrait', 'landscape']}
      // Under the status bar too: the dark backdrop covers the whole screen.
      statusBarTranslucent
      onRequestClose={onClose}>
      {/* Closes with the card's Close button, a tap outside the card or Back. */}
      <Pressable style={styles.overlay} onPress={onClose}>
        <View style={styles.cardWrap}>
        <Pressable
          style={styles.card}
          onPress={(event) => event.stopPropagation()}
          accessibilityViewIsModal>
          {/* The whole card is a soft two-colour gradient, corner to corner: the Now Playing artwork's
              colours (e.g. purple → pink) at ~35%, over the card colour, so the text stays easy to
              read and it shows in dark mode too. */}
          <LinearGradient
            colors={[`${gradients.playerArt[0]}59`, `${gradients.playerArt[1]}59`]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.cardGradient}
            pointerEvents="none"
          />
          <UserAvatar user={{ name, email, avatarPath }} style={styles.avatar} textStyle={styles.avatarText} />
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {email ? (
            <Text style={styles.email} numberOfLines={1}>
              {email}
            </Text>
          ) : null}
          <Pressable
            style={({ pressed }) => [styles.shareButton, pressed && styles.pressed]}
            onPress={() => void handleShare()}
            accessibilityRole="button"
            accessibilityLabel="Share profile">
            <MaterialIcons name="share" size={20} color={colors.onPrimary} />
            <Text style={styles.shareText}>Share</Text>
          </Pressable>
          {/* Bottom row: the app icon on the left (no name), Close on the right. */}
          <View style={styles.footer}>
            <Image
              source={APP_ICON}
              style={styles.appIcon}
              contentFit="contain"
              accessible
              accessibilityLabel={APP_NAME}
            />
            <Pressable
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close">
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>
        </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
};

const makeStyles = (colors: ThemeColors) => ({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 24,
  },
  // The card's width (as before).
  cardWrap: { width: '85%' as const, maxWidth: 380 },
  card: {
    alignSelf: 'stretch' as const,
    alignItems: 'center' as const,
    backgroundColor: colors.cardBg,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.borderLight,
    // The gradient is clipped to the rounded corners.
    overflow: 'hidden' as const,
    paddingTop: 28,
    paddingBottom: 14,
    paddingHorizontal: 22,
  },
  // Behind everything in the card.
  cardGradient: { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 },
  // The same circle as My account.
  avatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    // A ring in the card colour, so the circle stands out on the gradient.
    borderWidth: 3,
    borderColor: colors.cardBg,
  },
  avatarText: { fontSize: 36, fontWeight: 'bold' as const, color: colors.primary },
  name: {
    ...theme.typography.cardTitle,
    color: colors.textDark,
    marginTop: 14,
    textAlign: 'center' as const,
  },
  email: {
    ...theme.typography.body,
    color: colors.textMuted,
    marginTop: 4,
    textAlign: 'center' as const,
  },
  shareButton: {
    alignSelf: 'stretch' as const,
    minHeight: 50,
    marginTop: 24,
    borderRadius: 16,
    backgroundColor: colors.primary,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  shareText: { ...theme.typography.section, color: colors.onPrimary, marginLeft: 8 },
  footer: {
    alignSelf: 'stretch' as const,
    marginTop: 14,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
  },
  appIcon: { width: 30, height: 30, borderRadius: 8 },
  closeButton: { paddingVertical: 8, paddingHorizontal: 12 },
  closeText: { ...theme.typography.section, color: colors.primary },
  pressed: { opacity: 0.7 },
});
