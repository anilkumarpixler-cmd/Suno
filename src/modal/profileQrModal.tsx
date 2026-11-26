import { Modal, Pressable, Text, View } from 'react-native';
import { QrCode } from '../components/Common/QrCode';
import { theme, ThemeColors } from '../Theme/Index';
import { useThemedStyles } from '../Theme/ThemeProvider';

// The 256 px app icon (the widget's copy) for the middle of the code.
const QR_LOGO = require('../../assets/images/widget-app-icon.png');
const QR_SIZE = 240;

/** `\ ; , : "` have a meaning in a contact card, so they are escaped. */
const escapeCard = (text: string) => text.replace(/([\\;,:"])/g, '\\$1');

/** A contact card any phone camera reads: it offers "Add contact" with the name and email. Only
 * what the share card already shows: never a token or anything that logs in. */
const contactCard = (name: string, email: string) =>
  `MECARD:N:${escapeCard(name)};${email ? `EMAIL:${escapeCard(email)};` : ''};`;

type ProfileQrModalProps = {
  visible: boolean;
  name: string;
  email: string;
  onClose: () => void;
};

/** My account ⋮ → Show QR code: the account as a contact card QR, to scan from this screen. */
export const ProfileQrModal = ({ visible, name, email, onClose }: ProfileQrModalProps) => {
  const styles = useThemedStyles(makeStyles);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable style={styles.card} onPress={(event) => event.stopPropagation()} accessibilityViewIsModal>
          {/* White around the code in every theme: scanners need dark on light. */}
          <View style={styles.qrFrame}>
            {visible ? <QrCode value={contactCard(name, email)} size={QR_SIZE} logo={QR_LOGO} /> : null}
          </View>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.hint}>Scan with a phone camera to save this contact</Text>
          <Pressable
            style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
            onPress={onClose}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close">
            <Text style={styles.closeText}>Close</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

// The card as the share card (profileCardModal), without the gradient (the code needs calm around it).
const makeStyles = (colors: ThemeColors) => ({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    paddingHorizontal: 24,
  },
  card: {
    width: '85%' as const,
    maxWidth: 380,
    alignItems: 'center' as const,
    backgroundColor: colors.cardBg,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.borderLight,
    paddingTop: 24,
    paddingBottom: 12,
    paddingHorizontal: 22,
  },
  qrFrame: { borderRadius: 16, overflow: 'hidden' as const, backgroundColor: '#FFFFFF' },
  name: {
    ...theme.typography.cardTitle,
    color: colors.textDark,
    marginTop: 16,
    textAlign: 'center' as const,
  },
  hint: {
    ...theme.typography.body,
    color: colors.textMuted,
    marginTop: 4,
    textAlign: 'center' as const,
  },
  closeButton: { marginTop: 14, paddingVertical: 8, paddingHorizontal: 16 },
  closeText: { ...theme.typography.section, color: colors.primary },
  pressed: { opacity: 0.7 },
});
