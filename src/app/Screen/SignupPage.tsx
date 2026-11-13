import React, { useRef, useState } from 'react';
import { AuthButton, AuthField, AuthScreen, AuthSwitch } from '@/components/Auth/AuthParts';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type SignupErrors = { name?: string; email?: string; password?: string; confirm?: string };

export const SignupScreen: React.FC = () => {
  const { setCurrentScreen } = useApp();
  const { signup } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<SignupErrors>({});
  const [busy, setBusy] = useState(false);
  // Read directly, so a very fast second tap can't create the account twice.
  const busyRef = useRef(false);

  const clearError = (field: keyof SignupErrors) =>
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));

  const handleSignup = () => {
    if (busyRef.current) return;
    const trimmedName = name.trim();
    const next: SignupErrors = {};
    if (!trimmedName) next.name = 'Name is required';
    else if (trimmedName.length < 3) next.name = 'Name must be at least 3 characters';
    else if (trimmedName.length > 50) next.name = 'Name can be at most 50 characters';
    if (!email.trim()) next.email = 'Email is required';
    else if (!EMAIL_PATTERN.test(email.trim())) next.email = 'Enter a valid email';
    if (!password) next.password = 'Password is required';
    else if (password.length < 8) next.password = 'Password must be at least 8 characters';
    else if (password.length > 50) next.password = 'Password can be at most 50 characters';
    if (!confirm) next.confirm = 'Please confirm your password';
    else if (confirm !== password) next.confirm = 'Passwords do not match';
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;

    busyRef.current = true;
    setBusy(true);
    // Creates the account and logs in; the app then moves to Home by itself.
    signup(trimmedName, email, password)
      .then(() => showToast('Account created', 'success'))
      .catch((error: unknown) => {
        showToast(error instanceof Error ? error.message : 'Could not create the account', 'error');
      })
      .finally(() => {
        busyRef.current = false;
        setBusy(false);
      });
  };

  return (
    <AuthScreen title="Create your account" subtitle="Save your family's voices and stories in one place.">
      <AuthField
        label="Name"
        icon="person-outline"
        value={name}
        placeholder="Your name"
        autoComplete="name"
        textContentType="name"
        returnKeyType="next"
        onChangeText={(text) => {
          setName(text);
          clearError('name');
        }}
        error={errors.name}
      />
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
          clearError('email');
        }}
        error={errors.email}
      />
      <AuthField
        label="Password"
        icon="lock-outline"
        value={password}
        placeholder="At least 8 characters"
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="next"
        secret
        onChangeText={(text) => {
          setPassword(text);
          clearError('password');
        }}
        error={errors.password}
      />
      <AuthField
        label="Confirm password"
        icon="lock-outline"
        value={confirm}
        placeholder="Type the password again"
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={handleSignup}
        secret
        onChangeText={(text) => {
          setConfirm(text);
          clearError('confirm');
        }}
        error={errors.confirm}
      />
      <AuthButton
        label="Create account"
        busyLabel="Creating account…"
        busy={busy}
        onPress={handleSignup}
      />
      <AuthSwitch
        question="Already have an account?"
        action="Log in"
        onPress={() => setCurrentScreen('Login')}
      />
    </AuthScreen>
  );
};

export default SignupScreen;
