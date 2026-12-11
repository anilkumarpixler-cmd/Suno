import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { AuthButton, AuthField, AuthScreen, maskEmail, useAuthPalette } from '@/components/Auth/AuthParts';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { AuthError, resetPasswordRequest } from '@/services/authApi';
import {
  getPendingEmail,
  getPendingResetCode,
  setPendingEmail,
  setPendingResetCode,
} from '@/services/pendingSignup';
import { theme } from '@/Theme/Index';

type ResetErrors = { next?: string; confirm?: string };

/**
 * Forgot password → Verify code → Reset password: the new password, sent with the code from Verify
 * code (POST /auth/reset-password). Verify code is never opened again from here: Back, and a code
 * the server no longer accepts, go to Forgot password (Send code) for a new code. Done: a success
 * message; the server ended every login of the account, so the user logs in again (Login, email
 * filled in).
 */
export const ResetPasswordScreen: React.FC = () => {
  const { setCurrentScreen, closePlayer } = useApp();
  const { colors } = useAuthPalette();
  const { status, user, addingAccount, logout } = useAuth();
  const signedInFlow = status === 'signedIn' && !addingAccount;
  const email = getPendingEmail();
  const code = getPendingResetCode();
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<ResetErrors>({});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [done, setDone] = useState(false);
  // Read at the reset: the signed-in user's own account (the server logged this phone out too).
  const ownAccountRef = useRef(false);

  // Opened without an email or a code (e.g. restored after the app restarted): Send code again.
  useEffect(() => {
    if (done) return;
    if (!email || !code) setCurrentScreen('ForgotPassword');
  }, [done, email, code, setCurrentScreen]);

  const clearError = (field: keyof ResetErrors) =>
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));

  const handleReset = () => {
    if (busyRef.current || !email || !code) return;
    const found: ResetErrors = {};
    // Same rules as Signup (and the server).
    if (!next) found.next = 'New password is required';
    else if (next.length < 8) found.next = 'Password must be at least 8 characters';
    else if (next.length > 50) found.next = 'Password can be at most 50 characters';
    if (!confirm) found.confirm = 'Please confirm your new password';
    else if (confirm !== next) found.confirm = 'Passwords do not match';
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    busyRef.current = true;
    setBusy(true);
    resetPasswordRequest(email, code, next)
      .then(() => {
        setPendingResetCode(null);
        // Login fills the email in.
        setPendingEmail(email);
        ownAccountRef.current = signedInFlow && user?.email.toLowerCase() === email.trim().toLowerCase();
        showToast('Password reset successfully', 'success');
        setDone(true);
      })
      .catch((reason: unknown) => {
        busyRef.current = false;
        setBusy(false);
        if (reason instanceof AuthError && reason.status === 400 && /code/i.test(reason.message)) {
          // "Invalid or expired code" / "Too many wrong codes…" (it ran out after Verify): a new
          // code from Send code, not the used Verify page again.
          setPendingResetCode(null);
          showToast(reason.message, 'error');
          setCurrentScreen('ForgotPassword');
          return;
        }
        showToast(
          reason instanceof AuthError && reason.status === 0
            ? 'No internet. Try again.'
            : reason instanceof Error
              ? reason.message
              : 'Something went wrong. Please try again.',
          'error',
        );
      });
  };

  // After the success message: own account → log out here (another saved account becomes the
  // active one, else Login); another account's email → back to Security; signed out → Login.
  const leave = () => {
    if (ownAccountRef.current) {
      closePlayer();
      void logout().then((nextAccount) => {
        if (nextAccount) {
          showToast(`Now using ${nextAccount.name}.`, 'info');
          setCurrentScreen('Profile');
          return;
        }
        setCurrentScreen('Login');
      });
      return;
    }
    setCurrentScreen(signedInFlow ? 'Security' : 'Login');
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;

  // Android Back on the success message: the same as its button (not back to the code). Added
  // after useAndroidBack's listener, so it runs first.
  useEffect(() => {
    if (Platform.OS !== 'android' || !done) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      leaveRef.current();
      return true;
    });
    return () => subscription.remove();
  }, [done]);

  if (done) {
    const toLogin = ownAccountRef.current || !signedInFlow;
    return (
      <AuthScreen title="Password changed" subtitle="Your new password is saved.">
        <View style={styles.doneBox}>
          <MaterialIcons name="check-circle" size={56} color={colors.success} />
          <Text style={[styles.doneText, { color: colors.textMuted }]}>
            Your password was reset. You were logged out on every device. Log in with your new password.
          </Text>
        </View>
        <AuthButton
          label={toLogin ? 'Back to log in' : 'Back to Security'}
          busyLabel=""
          busy={false}
          onPress={leave}
        />
      </AuthScreen>
    );
  }

  return (
    <AuthScreen
      title="Reset password"
      subtitle={`Choose a new password for ${email ? maskEmail(email) : 'your account'}.`}>
      <AuthField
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
      <AuthField
        label="Confirm new password"
        icon="lock-outline"
        value={confirm}
        placeholder="Type the new password again"
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={handleReset}
        secret
        onChangeText={(text) => {
          setConfirm(text);
          clearError('confirm');
        }}
        error={errors.confirm}
      />
      <AuthButton label="Reset password" busyLabel="Resetting…" busy={busy} onPress={handleReset} />
    </AuthScreen>
  );
};

export default ResetPasswordScreen;

const styles = StyleSheet.create({
  doneBox: { alignItems: 'center', gap: 12, marginBottom: 20 },
  doneText: { ...theme.typography.body, textAlign: 'center' },
});
