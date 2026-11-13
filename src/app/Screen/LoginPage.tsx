import React, { useRef, useState } from 'react';
import { AuthButton, AuthField, AuthScreen, AuthSwitch } from '@/components/Auth/AuthParts';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type LoginErrors = { email?: string; password?: string };

export const LoginScreen: React.FC = () => {
  const { setCurrentScreen } = useApp();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<LoginErrors>({});
  const [busy, setBusy] = useState(false);
  // Read directly, so a very fast second tap can't send a second login.
  const busyRef = useRef(false);

  const handleLogin = () => {
    if (busyRef.current) return;
    const next: LoginErrors = {};
    if (!email.trim()) next.email = 'Email is required';
    else if (!EMAIL_PATTERN.test(email.trim())) next.email = 'Enter a valid email';
    if (!password) next.password = 'Password is required';
    else if (password.length < 8) next.password = 'Password must be at least 8 characters';
    setErrors(next);
    if (next.email || next.password) return;

    busyRef.current = true;
    setBusy(true);
    // On success the welcome splash greets the user and the app moves to Home by itself.
    login(email, password)
      .catch((error: unknown) => {
        showToast(error instanceof Error ? error.message : 'Could not log in', 'error');
      })
      .finally(() => {
        busyRef.current = false;
        setBusy(false);
      });
  };

  return (
    <AuthScreen title="Welcome back" subtitle="Log in to listen to your family's stories.">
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
      <AuthButton label="Log in" busyLabel="Logging in…" busy={busy} onPress={handleLogin} />
      <AuthSwitch
        question="New here?"
        action="Create an account"
        onPress={() => setCurrentScreen('Signup')}
      />
    </AuthScreen>
  );
};

export default LoginScreen;
