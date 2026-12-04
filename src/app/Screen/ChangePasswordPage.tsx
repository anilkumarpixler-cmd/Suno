import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FormField } from '@/components/Common/FormField';
import { Header } from '@/components/Common/header';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { AuthError } from '@/services/authApi';
import { changePassword } from '@/services/authSession';
import { setPendingEmail } from '@/services/pendingSignup';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { makeFormPageStyles } from './AccountEditPage';

const makeStyles = (colors: ThemeColors) => ({
  ...makeFormPageStyles(colors),
  forgotRow: { alignItems: 'flex-end' as const, marginTop: -8, marginBottom: 12 },
  forgotText: { ...theme.typography.caption, fontWeight: '600' as const, color: colors.primary },
});

type PasswordErrors = { current?: string; next?: string; confirm?: string };

/** Security → Change password. The server changes it, ends this account's logins on other phones
 * and sends new tokens for this one (authSession.changePassword), so this phone stays logged in. */
export const ChangePasswordScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { colors } = useAppTheme();
  const styles = useThemedStyles(makeStyles);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [saving, setSaving] = useState(false);

  const filled = Boolean(current && next && confirm);
  const canSubmit = filled && !saving;

  const clearError = (field: keyof PasswordErrors) =>
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));

  const handleUpdate = () => {
    if (!canSubmit) return;
    const found: PasswordErrors = {};
    if (!current) found.current = 'Current password is required';
    // Same rules as Signup (and the server).
    if (!next) found.next = 'New password is required';
    else if (next.length < 8) found.next = 'Password must be at least 8 characters';
    else if (next.length > 50) found.next = 'Password can be at most 50 characters';
    else if (next === current) found.next = 'New password must be different from the current one';
    if (!confirm) found.confirm = 'Please confirm your new password';
    else if (confirm !== next) found.confirm = 'Passwords do not match';
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    setSaving(true);
    changePassword(current, next)
      .then(() => {
        showToast('Password updated. Other devices are logged out.', 'success');
        setCurrentScreen('Security');
      })
      .catch((error: unknown) => {
        setSaving(false);
        // Wrong current password: shown under that field; anything else as a toast.
        if (error instanceof AuthError && error.status === 400 && /current password/i.test(error.message)) {
          setErrors({ current: error.message });
          return;
        }
        showToast(error instanceof Error ? error.message : 'Something went wrong. Please try again.', 'error');
      });
  };

  return (
    <SafeAreaView style={styles.container}>
      <Header title="Change password" showBack onBack={() => setCurrentScreen('Security')} />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">
          <Text style={styles.sectionLabel}>PASSWORD</Text>
          <View style={styles.card}>
            <FormField
              label="Current password"
              icon="lock-outline"
              value={current}
              placeholder="Your current password"
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="next"
              secret
              onChangeText={(text) => {
                setCurrent(text);
                clearError('current');
              }}
              error={errors.current}
            />
            {/* Forgot password: a reset code to this account's email (as on Login). */}
            <View style={styles.forgotRow}>
              <Pressable
                onPress={() => {
                  setPendingEmail(null);
                  setCurrentScreen('ForgotPassword');
                }}
                hitSlop={10}
                accessibilityRole="link"
                accessibilityLabel="Forgot password?">
                <Text style={styles.forgotText}>Forgot password?</Text>
              </Pressable>
            </View>
            <FormField
              label="New password"
              icon="lock-outline"
              value={next}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="next"
              secret
              onChangeText={(text) => {
                setNext(text);
                clearError('next');
              }}
              error={errors.next}
            />
            <FormField
              label="Confirm new password"
              icon="lock-outline"
              value={confirm}
              placeholder="Type the new password again"
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="done"
              onSubmitEditing={handleUpdate}
              secret
              onChangeText={(text) => {
                setConfirm(text);
                clearError('confirm');
              }}
              error={errors.confirm}
            />
          </View>
          <Text style={styles.hint}>After the change, your other devices are logged out.</Text>

          <Pressable
            style={({ pressed }) => [
              styles.button,
              !canSubmit && styles.buttonDisabled,
              pressed && canSubmit && styles.pressed,
            ]}
            onPress={handleUpdate}
            disabled={!canSubmit}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSubmit, busy: saving }}
            accessibilityLabel="Update password">
            {saving ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.buttonText}>Update password</Text>
            )}
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
            onPress={() => setCurrentScreen('Security')}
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

export default ChangePasswordScreen;
