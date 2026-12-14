import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { ActiveDot } from '../components/Common/ActiveDot';
import { DraggableSheet } from '../components/Common/DraggableSheet';
import { UserAvatar } from '../components/Common/UserAvatar';
import type { AuthUser } from '../services/authApi';
import { theme, ThemeColors } from '../Theme/Index';
import { useAppTheme, useThemedStyles } from '../Theme/ThemeProvider';

type AccountSwitcherModalProps = {
  visible: boolean;
  accounts: AuthUser[];
  /** The account in use: a green dot on its avatar; the other accounts get a gray one. */
  currentId: number | null;
  onSelect: (account: AuthUser) => void;
  onAddAccount: () => void;
  onClose: () => void;
};

/** Home → long press on the avatar: the accounts saved on this phone, one tap each, and Add
 * account. The same sheet as Now Playing's ⋮ (DraggableSheet): slides up, drag / flick down to
 * close, tap outside or Back close it. All rows fit, so it has no full height. */
export const AccountSwitcherModal = ({
  visible,
  accounts,
  currentId,
  onSelect,
  onAddAccount,
  onClose,
}: AccountSwitcherModalProps) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  // The account in use first, then the others in their saved order (newest login first). Display
  // only: the saved order (which Log out uses to pick the next account) stays as it is.
  const current = accounts.find((account) => account.id === currentId);
  const ordered = current ? [current, ...accounts.filter((account) => account !== current)] : accounts;

  return (
    <DraggableSheet
      visible={visible}
      onClose={onClose}
      // A tap slides the sheet away first (closeThen), then switches / opens Login: no one-frame
      // vanish of the dark backdrop.
      top={(closeThen) => (
        <>
          <Text style={styles.title}>Switch account</Text>
          {ordered.map((account) => {
            const current = account.id === currentId;
            // An older login may have no name: its email stands in (as on My account).
            const label = account.name || account.email;
            return (
              <Pressable
                key={account.id}
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                onPress={() => closeThen(() => onSelect(account))}
                accessibilityRole="button"
                accessibilityState={{ selected: current }}
                accessibilityLabel={current ? `${label}, current account` : `Switch to ${label}`}>
                <UserAvatar user={account} style={styles.avatar} textStyle={styles.avatarText}>
                  <ActiveDot size={13} ringColor={colors.cardBg} active={current} />
                </UserAvatar>
                <View style={styles.details}>
                  <Text style={styles.name} numberOfLines={1}>
                    {label}
                  </Text>
                  <Text style={styles.email} numberOfLines={1}>
                    {account.email}
                  </Text>
                </View>
              </Pressable>
            );
          })}
          <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={() => closeThen(onAddAccount)}
            accessibilityRole="button"
            accessibilityLabel="Add account">
            <View style={[styles.avatar, styles.addAvatar]}>
              <MaterialIcons name="add" size={24} color={colors.textDark} />
            </View>
            <View style={styles.details}>
              <Text style={styles.name}>Add account</Text>
            </View>
          </Pressable>
        </>
      )}
    />
  );
};

const makeStyles = (colors: ThemeColors) => ({
  title: { ...theme.typography.cardTitle, color: colors.textDark, marginBottom: 8 },
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    minHeight: 64,
    paddingVertical: 8,
  },
  rowPressed: { opacity: 0.6 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginRight: 14,
  },
  addAvatar: {
    backgroundColor: colors.cardBg,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  avatarText: { ...theme.typography.cardTitle, color: colors.onPrimary },
  details: { flex: 1, minWidth: 0 },
  name: { ...theme.typography.section, color: colors.textDark },
  email: { ...theme.typography.caption, color: colors.textMuted, marginTop: 2 },
});
