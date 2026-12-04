import React, { useRef, useState } from 'react';
import {
  AuthButton,
  AuthField,
  AuthScreen,
  AuthSwitch,
  AuthTextLink,
} from '@/components/Auth/AuthParts';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { ConfirmModal } from '@/modal/confirmModal';
import { AuthError } from '@/services/authApi';
import { setPendingEmail, takePendingEmail } from '@/services/pendingSignup';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type LoginErrors = { email?: string; password?: string };

export const LoginScreen: React.FC = () => {
  const { setCurrentScreen } = useApp();
  // Opened from Profile → Add account: the account logged in now stays saved on the phone.
  const { login, addingAccount } = useAuth();
  // Right after Signup → Verify email: the new account's email is filled in.
  const [email, setEmail] = useState(() => takePendingEmail() ?? '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<LoginErrors>({});
  const [busy, setBusy] = useState(false);
  // Read directly, so a very fast second tap can't send a second login.
  const busyRef = useRef(false);
  // The account is deactivated, or waiting to be deleted (password was right): asks before
  // logging in, which reactivates it / cancels the delete.
  const [restoreAsk, setRestoreAsk] = useState<{ title: string; message: string } | null>(null);

  const sendLogin = (reactivate: boolean) => {
    busyRef.current = true;
    setBusy(true);
    // On success the welcome splash greets the user and the app moves to Home by itself.
    login(email, password, reactivate)
      .catch((error: unknown) => {
        if (!reactivate && error instanceof AuthError && error.status === 409) {
          const { code, deleteAfter } = error.info;
          if (code === 'deletion_pending') {
            const date = deleteAfter
              ? new Date(deleteAfter).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })
              : null;
            setRestoreAsk({
              title: 'Account deletion planned',
              message: `${date ? `Your account will be deleted on ${date}.` : 'Your account will be deleted soon.'} Log in to cancel the deletion?`,
            });
          } else {
            setRestoreAsk({
              title: 'Account deactivated',
              message: 'Your account is deactivated. Log in to reactivate it?',
            });
          }
          return;
        }
        showToast(error instanceof Error ? error.message : 'Could not log in', 'error');
      })
      .finally(() => {
        busyRef.current = false;
        setBusy(false);
      });
  };

  const handleLogin = () => {
    if (busyRef.current) return;
    const next: LoginErrors = {};
    if (!email.trim()) next.email = 'Email is required';
    else if (!EMAIL_PATTERN.test(email.trim())) next.email = 'Enter a valid email';
    if (!password) next.password = 'Password is required';
    else if (password.length < 8) next.password = 'Password must be at least 8 characters';
    setErrors(next);
    if (next.email || next.password) return;
    sendLogin(false);
  };

  return (
    <AuthScreen
      title={addingAccount ? 'Add an account' : 'Welcome back'}
      subtitle={
        addingAccount
          ? 'Log in to another Suno account. You can switch back any time.'
          : "Log in to listen to your family's stories."
      }>
      <AuthField
        label="Email"
        icon="mail-outline"
        value={email}
        placeholder="you@example.com"
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="next"
        onChangeText={(text) => {
          setEmail(text);
          setErrors((prev) => ({ ...prev, email: undefined }));
        }}
        error={errors.email}
      />
      <AuthField
        label="Password"
        icon="lock-outline"
        value={password}
        placeholder="Your password"
        autoComplete="password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={handleLogin}
        secret
        onChangeText={(text) => {
          setPassword(text);
          setErrors((prev) => ({ ...prev, password: undefined }));
        }}
        error={errors.password}
      />
      {/* Forgot password → Reset password, with the email typed here filled in. */}
      <AuthTextLink
        label="Forgot password?"
        disabled={busy}
        onPress={() => {
          setPendingEmail(email.trim() || null);
          setCurrentScreen('ForgotPassword');
        }}
      />
      <AuthButton label="Log in" busyLabel="Logging in…" busy={busy} onPress={handleLogin} />
      <AuthSwitch
        question="New here?"
        action="Create an account"
        onPress={() => setCurrentScreen('Signup')}
      />
      {addingAccount ? (
        <AuthSwitch
          question="Changed your mind?"
          action="Back to profile"
          onPress={() => setCurrentScreen('Profile')}
        />
      ) : null}
      {/* Cancel: stays here; the account stays deactivated / its delete stays planned. */}
      <ConfirmModal
        visible={restoreAsk !== null}
        title={restoreAsk?.title ?? ''}
        message={restoreAsk?.message ?? ''}
        cancelLabel="Cancel"
        confirmLabel="Log in"
        confirmVariant="primary"
        onCancel={() => setRestoreAsk(null)}
        onConfirm={() => {
          setRestoreAsk(null);
          sendLogin(true);
        }}
      />
    </AuthScreen>
  );
};

export default LoginScreen;
