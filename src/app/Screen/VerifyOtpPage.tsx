import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import {
  AUTH_CODE_LENGTH as CODE_LENGTH,
  AuthButton,
  AuthCodeInput,
  type AuthCodeInputHandle,
  AuthScreen,
  AuthSwitch,
  maskEmail,
  useAuthPalette,
} from '@/components/Auth/AuthParts';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { getPendingEmail } from '@/services/pendingSignup';
import { theme } from '@/Theme/Index';

const RESEND_SECONDS = 30;

/**
 * Signup → Verify email: the 6-digit code, then Login with the email filled in. The screens only:
 * no code is sent or checked yet (no server part), so any 6 digits pass.
 */
export const VerifyOtpScreen: React.FC = () => {
  const { setCurrentScreen } = useApp();
  const { colors } = useAuthPalette();
  const email = getPendingEmail();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);
  const inputRef = useRef<AuthCodeInputHandle>(null);

  // Opened without a signup (e.g. restored after the app restarted): back to Signup.
  useEffect(() => {
    if (!email) setCurrentScreen('Signup');
  }, [email, setCurrentScreen]);

  // "Resend code in 0:30" counts down; at 0 the link can be pressed.
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  const complete = code.length === CODE_LENGTH;

  const handleVerify = () => {
    if (busy) return;
    if (!complete) {
      showToast(`Enter the ${CODE_LENGTH}-digit code`, 'error');
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    // The real check goes here once the server sends codes (e.g. POST /auth/verify-email
    // {email, code}); for now every 6-digit code passes.
    showToast('Email verified. Please log in.', 'success');
    setCurrentScreen('Login');
  };

  const handleResend = () => {
    if (secondsLeft > 0) return;
    setCode('');
    setSecondsLeft(RESEND_SECONDS);
    showToast('Code sent again', 'info');
    inputRef.current?.focus();
  };

  const clock = `0:${String(secondsLeft).padStart(2, '0')}`;

  return (
    <AuthScreen
      title="Verify your email"
      subtitle={`Enter the ${CODE_LENGTH}-digit code sent to ${email ? maskEmail(email) : 'your email'}.`}>
      <AuthCodeInput ref={inputRef} value={code} onChange={setCode} onSubmit={handleVerify} />

      <AuthButton label="Verify" busyLabel="Verifying…" busy={busy} onPress={handleVerify} />

      {secondsLeft > 0 ? (
        <Text style={[styles.resendWait, { color: colors.textMuted }]}>Resend code in {clock}</Text>
      ) : (
        <Pressable
          style={styles.resendRow}
          onPress={handleResend}
          hitSlop={10}
          accessibilityRole="link"
          accessibilityLabel="Resend code">
          <Text style={[styles.resendLink, { color: colors.primary }]}>Resend code</Text>
        </Pressable>
      )}

      <AuthSwitch question="Wrong email?" action="Back to sign up" onPress={() => setCurrentScreen('Signup')} />
    </AuthScreen>
  );
};

export default VerifyOtpScreen;

const styles = StyleSheet.create({
  resendWait: { ...theme.typography.caption, textAlign: 'center', marginTop: 14 },
  resendRow: { alignSelf: 'center', marginTop: 14 },
  resendLink: { ...theme.typography.caption, fontWeight: '600' },
});
