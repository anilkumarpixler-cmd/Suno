import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { FormField } from '@/components/Common/FormField';
import { Header } from '@/components/Common/header';
import { showToast } from '@/components/Common/Toast';
import { UserAvatar } from '@/components/Common/UserAvatar';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';

/** My account → ✎: change the account's name. Saved on the server, then on this phone
 * (renameAccount), so every phone shows it. The email is the login, so it is shown but can't be
 * edited. */
export const AccountEditScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { user, renameAccount } = useAuth();
  const styles = useThemedStyles(makeStyles);
  const { colors, scheme } = useAppTheme();
  const { top } = useSafeAreaInsets();
  // The gradient runs up behind the status bar (as on My account): its icons are white here.
  useFocusEffect(
    useCallback(() => {
      StatusBar.setStyle('light');
      return () => StatusBar.setStyle(scheme === 'dark' ? 'light' : 'dark');
    }, [scheme]),
  );
  const savedName = user?.name ?? '';
  const email = user?.email ?? '';
  const [name, setName] = useState(savedName);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  // Spaces inside the name are tidied ("Mangal   Singh" → "Mangal Singh").
  const cleanName = name.trim().replace(/\s+/g, ' ');
  const changed = cleanName !== savedName;
  const canSave = changed && !saving;
  const initial = (cleanName || email || '?').charAt(0).toUpperCase();

  const handleSave = () => {
    if (!canSave) return;
    // Same rules as Signup.
    if (!cleanName) return setError('Name is required');
    if (cleanName.length < 3) return setError('Name must be at least 3 characters');
    if (cleanName.length > 50) return setError('Name can be at most 50 characters');
    setSaving(true);
    renameAccount(cleanName)
      .then(() => {
        showToast('Name updated', 'success');
        setCurrentScreen('Account');
      })
      .catch((error: unknown) => {
        setSaving(false);
        // The server's reason ("Server not connected", "Name must be at least 3 characters"…).
        const message = error instanceof Error && error.message ? error.message : '';
        showToast(message || 'Could not save the name. Please try again.', 'error');
      });
  };

  return (
    // No top safe area: the gradient fills it (its own padding keeps the header below the status bar).
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          contentContainerStyle={{ paddingBottom: bottomSpace }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">
          {/* Gradient top as on My account: the header, and the avatar and name as they will be
              saved, updating as you type. */}
          <LinearGradient
            colors={[colors.primary, colors.primaryDark]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.hero, { paddingTop: top }]}>
            <Header
              title="Edit profile"
              showBack
              onBack={() => setCurrentScreen('Account')}
              tint={colors.onPrimary}
            />
            <View style={styles.profileHeader}>
              {/* The photo if there is one, else the first letter of the name being typed. */}
              <UserAvatar
                user={{ name: initial, avatarPath: user?.avatarPath }}
                style={styles.avatar}
                textStyle={styles.avatarText}
              />
              <Text style={[styles.liveName, !cleanName && styles.liveNameEmpty]} numberOfLines={1}>
                {cleanName || 'Your name'}
              </Text>
              {email ? (
                <Text style={styles.liveEmail} numberOfLines={1}>
                  {email}
                </Text>
              ) : null}
            </View>
          </LinearGradient>

          {/* The form on a sheet in the page colour that overlaps the gradient's bottom. */}
          <View style={styles.sheet}>
          <Text style={styles.sectionLabel}>ACCOUNT DETAILS</Text>
          <View style={styles.card}>
            <FormField
              label="Name"
              icon="person-outline"
              value={name}
              placeholder="Your name"
              autoComplete="name"
              textContentType="name"
              returnKeyType="done"
              onSubmitEditing={handleSave}
              onChangeText={(text) => {
                setName(text);
                setError(undefined);
              }}
              error={error}
            />
            {/* The login: shown, not editable. */}
            <Text style={styles.readOnlyLabel}>Email</Text>
            <View
              style={styles.readOnlyRow}
              accessible
              accessibilityLabel={`Email, ${email}, can't be changed`}>
              <MaterialIcons name="mail-outline" size={20} color={colors.textMuted} />
              <Text style={styles.readOnlyValue} numberOfLines={1}>
                {email}
              </Text>
              <MaterialIcons name="lock-outline" size={18} color={colors.textMuted} />
            </View>
          </View>
          <Text style={styles.hint}>Your email is your login and can't be changed.</Text>

          <Pressable
            style={({ pressed }) => [styles.button, !canSave && styles.buttonDisabled, pressed && canSave && styles.pressed]}
            onPress={handleSave}
            disabled={!canSave}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSave, busy: saving }}
            accessibilityLabel="Save changes">
            <Text style={styles.buttonText}>Save changes</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
            onPress={() => setCurrentScreen('Account')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Cancel">
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default AccountEditScreen;

/** Shared with Change password: the same page shell, card and buttons. */
export const makeFormPageStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  content: { paddingHorizontal: 20, paddingTop: 16 },
  sectionLabel: {
    ...theme.typography.caption,
    color: colors.textMuted,
    letterSpacing: 0.8,
    marginTop: 24,
    marginBottom: 8,
    marginLeft: 4,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    padding: 16,
    paddingBottom: 0,
  },
  hint: { ...theme.typography.caption, color: colors.textMuted, marginTop: 8, marginLeft: 4 },
  button: {
    minHeight: 54,
    marginTop: 24,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  buttonDisabled: { opacity: 0.45 },
  pressed: { opacity: 0.7 },
  buttonText: { ...theme.typography.section, color: colors.onPrimary },
  cancel: { alignSelf: 'center' as const, marginTop: 16, paddingVertical: 6, paddingHorizontal: 12 },
  cancelText: { ...theme.typography.section, color: colors.primary },
});

// How far the form's sheet overlaps the bottom of the gradient top (as on My account).
const SHEET_OVERLAP = 24;

const makeStyles = (colors: ThemeColors) => ({
  ...makeFormPageStyles(colors),
  // Edge to edge; its bottom is covered by the sheet's overlap.
  hero: { paddingBottom: 24 + SHEET_OVERLAP },
  profileHeader: { alignItems: 'center' as const, paddingHorizontal: 20, paddingTop: 4 },
  // As on My account, a little smaller.
  avatar: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderWidth: 4,
    borderColor: `${colors.onPrimary}59`,
  },
  avatarText: { fontSize: 40, fontWeight: 'bold' as const, color: colors.primary },
  liveName: {
    ...theme.typography.cardTitle,
    color: colors.onPrimary,
    marginTop: 12,
    textAlign: 'center' as const,
  },
  liveNameEmpty: { opacity: 0.6 },
  liveEmail: {
    ...theme.typography.body,
    color: colors.onPrimary,
    opacity: 0.85,
    marginTop: 4,
    textAlign: 'center' as const,
  },
  sheet: {
    marginTop: -SHEET_OVERLAP,
    paddingHorizontal: 20,
    borderTopLeftRadius: SHEET_OVERLAP,
    borderTopRightRadius: SHEET_OVERLAP,
    backgroundColor: colors.background,
  },
  // Same size as a FormField, greyed out: it can't be typed in.
  readOnlyLabel: { ...theme.typography.badge, color: colors.textDark, marginBottom: 8 },
  readOnlyRow: {
    minHeight: 52,
    marginBottom: 16,
    paddingHorizontal: 14,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  readOnlyValue: { ...theme.typography.body, color: colors.textMuted, flex: 1, marginHorizontal: 10 },
});
