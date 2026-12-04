import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput } from 'react-native';
import {
  AUTH_CODE_LENGTH as CODE_LENGTH,
  AuthButton,
  AuthCodeInput,
  AuthField,
  AuthScreen,
  AuthSwitch,
  maskEmail,
  useAuthPalette,
} from '@/components/Auth/AuthParts';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { AuthError, forgotPasswordRequest, resetPasswordRequest } from '@/services/authApi';
import { getPendingEmail, setPendingEmail } from '@/services/pendingSignup';
import { theme } from '@/Theme/Index';

// The server emails a new code at most once a minute.
const RESEND_SECONDS = 60;
const DONE_MESSAGE = 'Password changed. Please log in with your new password.';

type ResetErrors = { code?: string; next?: string; confirm?: string };

/**
 * Forgot password → Reset password: the 6-digit code from the email and the new password
 * (POST /auth/reset-password). The server then ends every login of the account, so the user logs
 * in again with the new password (Login, email filled in).
 */
export const ResetPasswordScreen: React.FC = () => {
  const { setCurrentScreen, closePlayer } = useApp();
  const { colors } = useAuthPalette();
  const { status, user, addingAccount, logout } = useAuth();
  const signedInFlow = status === 'signedIn' && !addingAccount;
  const email = getPendingEmail();
  const [code, setCode] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<ResetErrors>({});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);
  const [resending, setResending] = useState(false);
  const codeRef = useRef<TextInput>(null);

  // Opened without an email (e.g. restored after the app restarted): back to Forgot password.
  useEffect(() => {
    if (!email) setCurrentScreen('ForgotPassword');
  }, [email, setCurrentScreen]);

  // "Resend code in 0:59" counts down; at 0 the link can be pressed.
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  const clearError = (field: keyof ResetErrors) =>
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));

  const handleReset = () => {
    if (busyRef.current || !email) return;
    const found: ResetErrors = {};
    if (code.length !== CODE_LENGTH) found.code = `Enter the ${CODE_LENGTH}-digit code`;
    // Same rules as Signup (and the server).
    if (!next) found.next = 'New password is required';
    else if (next.length < 8) found.next = 'Password must be at least 8 characters';
    else if (next.length > 50) found.next = 'Password can be at most 50 characters';
    if (!confirm) found.confirm = 'Please confirm your new password';
    else if (confirm !== next) found.confirm = 'Passwords do not match';
    setErrors(found);
    if (found.code) codeRef.current?.focus();
    if (Object.values(found).some(Boolean)) return;

    busyRef.current = true;
    setBusy(true);
    resetPasswordRequest(email, code, next)
      .then((message) => {
        // Login fills the email in.
        setPendingEmail(email);
        const ownAccount = signedInFlow && user?.email.toLowerCase() === email.trim().toLowerCase();
        if (ownAccount) {
          // The server ended this phone's login too: log out here. Another account saved on the
          // phone becomes the active one (Profile); with none left, Login.
          closePlayer();
          void logout().then((nextAccount) => {
            if (nextAccount) {
              showToast(`${DONE_MESSAGE} Now using ${nextAccount.name}.`, 'success');
              setCurrentScreen('Profile');
              return;
            }
            showToast(DONE_MESSAGE, 'success');
            setCurrentScreen('Login');
          });
          return;
        }
        showToast(message || DONE_MESSAGE, 'success');
        // Signed in with another account (Change password, another email): back to Security.
        setCurrentScreen(signedInFlow ? 'Security' : 'Login');
      })
      .catch((reason: unknown) => {
        busyRef.current = false;
        setBusy(false);
        if (reason instanceof AuthError && reason.status === 400 && /code/i.test(reason.message)) {
          // "Invalid or expired code" / "Too many wrong codes…": under the boxes.
          setErrors({ code: reason.message });
          setCode('');
          codeRef.current?.focus();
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

  const handleResend = () => {
    if (secondsLeft > 0 || resending || !email) return;
    setResending(true);
    forgotPasswordRequest(email)
      .then(() => {
        setCode('');
        clearError('code');
        setSecondsLeft(RESEND_SECONDS);
        showToast('A new code was sent', 'info');
        codeRef.current?.focus();
      })
      .catch((reason: unknown) => {
        showToast(
          reason instanceof AuthError && reason.status === 0
            ? 'No internet. Try again.'
            : reason instanceof Error
              ? reason.message
              : 'Something went wrong. Please try again.',
          'error',
        );
      })
      .finally(() => setResending(false));
  };

  const clock = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;

  return (
    <AuthScreen
      title="Reset password"
      subtitle={`Enter the ${CODE_LENGTH}-digit code sent to ${email ? maskEmail(email) : 'your email'}, then your new password.`}>
      <AuthCodeInput
        ref={codeRef}
        value={code}
        onChange={(value) => {
          setCode(value);
          clearError('code');
        }}
        error={errors.code}
      />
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

      {secondsLeft > 0 ? (
        <Text style={[styles.resendWait, { color: colors.textMuted }]}>Resend code in {clock}</Text>
      ) : (
        <Pressable
          style={styles.resendRow}
          onPress={handleResend}
          disabled={resending}
          hitSlop={10}
          accessibilityRole="link"
          accessibilityLabel="Resend code">
          <Text style={[styles.resendLink, { color: colors.primary }]}>
            {resending ? 'Sending…' : 'Resend code'}
          </Text>
        </Pressable>
      )}

      <AuthSwitch question="Wrong email?" action="Change email" onPress={() => setCurrentScreen('ForgotPassword')} />
    </AuthScreen>
  );
};

export default ResetPasswordScreen;

const styles = StyleSheet.create({
  resendWait: { ...theme.typography.caption, textAlign: 'center', marginTop: 14 },
  resendRow: { alignSelf: 'center', marginTop: 14 },
  resendLink: { ...theme.typography.caption, fontWeight: '600' },
});
