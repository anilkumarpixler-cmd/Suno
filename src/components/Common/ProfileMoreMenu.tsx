import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { theme, ThemeColors } from '../../Theme/Index';
import { useAppTheme, useThemedStyles } from '../../Theme/ThemeProvider';
import type { AuthUser } from '../../services/authApi';
import { DraggableSheet } from './DraggableSheet';
import { UserAvatar } from './UserAvatar';

type ProfileMoreMenuProps = {
  /** Shown at the top of the sheet (the account the actions are for). */
  name: string;
  email: string;
  /** The profile photo's server path, if any (else the first letter). */
  avatarPath?: string | null;
  onShare: () => void;
  /** Opens the account's QR code (a contact card to scan). */
  onShowQr: () => void;
  /** The ⋮ icon's colour on a coloured background (My account's gradient top). */
  iconColor?: string;
};

/** My account header ⋮: a sheet from the bottom (the same as Now Playing's ⋮ and the account
 * switcher) with the account and Share profile. Drag / flick down, tap outside or Back close it. */
export const ProfileMoreMenu: React.FC<ProfileMoreMenuProps> = ({
  name,
  email,
  avatarPath,
  onShare,
  onShowQr,
  iconColor,
}) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  return (
    <>
      <Pressable
        style={({ pressed }) => [
          styles.moreButton,
          (pressed || menuOpen) && (iconColor ? { backgroundColor: `${iconColor}33` } : styles.morePressed),
        ]}
        onPress={() => setMenuOpen(true)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="More options"
        accessibilityState={{ expanded: menuOpen }}>
        <MaterialIcons name="more-vert" size={24} color={iconColor ?? colors.textDark} />
      </Pressable>
      <DraggableSheet
        visible={menuOpen}
        onClose={closeMenu}
        // A row slides the sheet away first (closeThen), then its card fades in: no blink.
        top={(closeThen) => (
          <>
            {/* The account this menu is for. */}
            <View style={styles.accountRow}>
              <UserAvatar user={{ name, email, avatarPath }} style={styles.avatar} textStyle={styles.avatarText} />
              <View style={styles.accountText}>
                <Text style={styles.accountName} numberOfLines={1}>
                  {name}
                </Text>
                {email ? (
                  <Text style={styles.accountEmail} numberOfLines={1}>
                    {email}
                  </Text>
                ) : null}
              </View>
            </View>
            <View style={styles.divider} />
            <Pressable
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              onPress={() => closeThen(onShare)}
              accessibilityRole="button"
              accessibilityLabel="Share profile">
              <MaterialIcons name="share" size={24} color={colors.primary} />
              <Text style={styles.rowLabel}>Share profile</Text>
              <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              onPress={() => closeThen(onShowQr)}
              accessibilityRole="button"
              accessibilityLabel="Show QR code">
              <MaterialIcons name="qr-code" size={24} color={colors.primary} />
              <Text style={styles.rowLabel}>Show QR code</Text>
              <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
            </Pressable>
          </>
        )}
      />
    </>
  );
};

// Rows as in Now Playing's ⋮ sheet (playerMenuSheet).
const makeStyles = (colors: ThemeColors) => ({
  moreButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  morePressed: { backgroundColor: colors.purpleLightBg },
  accountRow: { flexDirection: 'row' as const, alignItems: 'center' as const, paddingBottom: 12 },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  avatarText: { fontSize: 20, fontWeight: 'bold' as const, color: colors.primary },
  accountText: { flex: 1, minWidth: 0, marginLeft: 12 },
  accountName: { ...theme.typography.section, color: colors.textDark },
  accountEmail: { ...theme.typography.caption, color: colors.textMuted, marginTop: 3 },
  divider: { height: 1, backgroundColor: colors.borderLight, marginBottom: 4 },
  row: {
    minHeight: 54,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderRadius: 12,
  },
  rowPressed: { opacity: 0.6 },
  rowLabel: { ...theme.typography.section, color: colors.textDark, marginLeft: 14, flex: 1 },
});
