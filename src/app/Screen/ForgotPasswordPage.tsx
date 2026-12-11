import React, { useRef, useState } from 'react';
import { AuthButton, AuthField, AuthScreen, AuthSwitch, maskEmail } from '@/components/Auth/AuthParts';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { AuthError, forgotPasswordRequest } from '@/services/authApi';
import {
  getPendingEmail,
  setPendingEmail,
  setPendingResetCode,
  setResetCodeError,
} from '@/services/pendingSignup';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Login → Forgot password? (or Security → Change password → Forgot password?): the server emails a
 * 6-digit reset code (POST /auth/forgot-password), then Verify code → Reset password. An email with
 * no account gets "This email is not registered" under the field, and no code.
 */
export const ForgotPasswordScreen: React.FC = () => {
  const { setCurrentScreen } = useApp();
  const { status, user, addingAccount } = useAuth();
  // Opened from Change password (signed in, not adding another account): back goes there.
  const signedInFlow = status === 'signedIn' && !addingAccount;
  // Signed in: only this account's own password can be reset, so its email is fixed (not typed).
  const accountEmail = signedInFlow ? user?.email ?? '' : '';
  const [email, setEmail] = useState(() => (signedInFlow ? accountEmail : getPendingEmail() ?? ''));
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  // Read directly, so a very fast second tap can't send a second request.
  const busyRef = useRef(false);

  const goBack = () => {
    if (signedInFlow) {
      setPendingEmail(null);
      setCurrentScreen('ChangePassword');
      return;
    }
    // Login fills this email in again.
    setPendingEmail(email.trim() || null);
    setCurrentScreen('Login');
  };

  const handleSend = () => {
    if (busyRef.current) return;
    // Signed in: always the account's own email, whatever the field shows.
    const value = (signedInFlow ? accountEmail : email).trim();
    if (!value) {
      setError('Email is required');
      return;
    }
    if (!EMAIL_PATTERN.test(value)) {
      setError('Enter a valid email');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    forgotPasswordRequest(value)
      .then(() => {
        setPendingEmail(value);
        // A new code: the one typed for an earlier email no longer counts.
        setPendingResetCode(null);
        setResetCodeError(null);
        showToast('A reset code was sent to your email', 'success');
        setCurrentScreen('VerifyResetCode');
      })
      .catch((reason: unknown) => {
        // No account with this email: said under the field, nothing is sent, the page stays.
        if (reason instanceof AuthError && reason.status === 404) {
          setError(reason.message || 'This email is not registered');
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
      })
      .finally(() => {
        busyRef.current = false;
        setBusy(false);
      });
  };

  return (
    <AuthScreen
      title="Forgot password?"
      subtitle={
        signedInFlow
          ? `We'll send a 6-digit code to ${maskEmail(accountEmail)} to set a new password.`
          : "Enter your account's email. We'll send you a 6-digit code to set a new password."
      }>
      <AuthField
        label="Email"
        icon="mail-outline"
        value={signedInFlow ? accountEmail : email}
        editable={!signedInFlow}
        placeholder="you@example.com"
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={handleSend}
        onChangeText={(text) => {
          setEmail(text);
          setError(undefined);
        }}
        error={error}
      />
      <AuthButton label="Send code" busyLabel="Sending…" busy={busy} onPress={handleSend} />
      <AuthSwitch
        question="Remembered it?"
        action={signedInFlow ? 'Back to change password' : 'Back to log in'}
        onPress={goBack}
      />
    </AuthScreen>
  );
};

export default ForgotPasswordScreen;
