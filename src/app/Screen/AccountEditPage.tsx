import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FormField } from '@/components/Common/FormField';
import { Header } from '@/components/Common/header';
import { showToast } from '@/components/Common/Toast';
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
  const { colors } = useAppTheme();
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
    <SafeAreaView style={styles.container}>
      <Header title="Edit account" showBack onBack={() => setCurrentScreen('Account')} />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">
          <View style={styles.avatarWrap}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initial}</Text>
            </View>
          </View>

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

const makeStyles = (colors: ThemeColors) => ({
  ...makeFormPageStyles(colors),
  avatarWrap: { alignItems: 'center' as const, paddingVertical: 8 },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.purpleLightBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  avatarText: { fontSize: 24, fontWeight: 'bold' as const, color: colors.primary },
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
