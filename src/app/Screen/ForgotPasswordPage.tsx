import React, { useRef, useState } from 'react';
import { AuthButton, AuthField, AuthScreen, AuthSwitch } from '@/components/Auth/AuthParts';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { AuthError, forgotPasswordRequest } from '@/services/authApi';
import { getPendingEmail, setPendingEmail } from '@/services/pendingSignup';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Login → Forgot password? (or Security → Change password → Forgot password?): the server emails a
 * 6-digit reset code (POST /auth/forgot-password), then Reset password. The reply is the same
 * whether or not the email has an account.
 */
export const ForgotPasswordScreen: React.FC = () => {
  const { setCurrentScreen } = useApp();
  const { status, user, addingAccount } = useAuth();
  // Opened from Change password (signed in, not adding another account): back goes there.
  const signedInFlow = status === 'signedIn' && !addingAccount;
  const [email, setEmail] = useState(() => getPendingEmail() ?? (signedInFlow ? user?.email ?? '' : ''));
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
    const value = email.trim();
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
        showToast('If this email has an account, a reset code was sent to it', 'success');
        setCurrentScreen('ResetPassword');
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
      .finally(() => {
        busyRef.current = false;
        setBusy(false);
      });
  };

  return (
    <AuthScreen
      title="Forgot password?"
      subtitle="Enter your account's email. We'll send you a 6-digit code to set a new password.">
      <AuthField
        label="Email"
        icon="mail-outline"
        value={email}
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
