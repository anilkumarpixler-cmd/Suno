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
import { useAuth } from '@/Context/AuthContext';
import { AuthError, forgotPasswordRequest, verifyResetCodeRequest } from '@/services/authApi';
import {
  getPendingEmail,
  getPendingResetCode,
  setPendingResetCode,
  takeResetCodeError,
} from '@/services/pendingSignup';
import { theme } from '@/Theme/Index';

// The server emails a new code at most once a minute.
const RESEND_SECONDS = 60;

/**
 * Forgot password → Verify code: the 6-digit code from the email. Verify asks the server
 * (/auth/verify-reset-code): a wrong or old code stays here with the server's message under the
 * boxes; the right one goes on to Reset password, which sends it again with the new password.
 */
export const VerifyResetCodeScreen: React.FC = () => {
  const { setCurrentScreen } = useApp();
  const { status, addingAccount } = useAuth();
  // Opened from Security → Change password: only the account's own email (no "Change email").
  const signedInFlow = status === 'signedIn' && !addingAccount;
  const { colors } = useAuthPalette();
  const email = getPendingEmail();
  // Back from Reset password with a turned-down code: empty boxes and its message. Back with
  // "Change code": the code typed before.
  const [codeError, setCodeError] = useState<string | undefined>(() => takeResetCodeError() ?? undefined);
  const [code, setCode] = useState(() => (codeError ? '' : getPendingResetCode() ?? ''));
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);
  const [resending, setResending] = useState(false);
  // Verify: the server is checking the code (read directly, so a fast second tap sends nothing).
  const [verifying, setVerifying] = useState(false);
  const verifyingRef = useRef(false);
  // Its focus() opens the keyboard, also when the field kept focus after the keyboard closed.
  const codeRef = useRef<AuthCodeInputHandle>(null);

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

  const handleVerify = () => {
    if (!email || verifyingRef.current) return;
    if (code.length !== CODE_LENGTH) {
      setCodeError(`Enter the ${CODE_LENGTH}-digit code`);
      codeRef.current?.focus();
      return;
    }
    // The server checks the code here: a wrong or old one stays on this page.
    verifyingRef.current = true;
    setVerifying(true);
    verifyResetCodeRequest(email, code)
      .then(() => {
        setPendingResetCode(code);
        setCurrentScreen('ResetPassword');
      })
      .catch((reason: unknown) => {
        if (reason instanceof AuthError && reason.status === 400) {
          // "Invalid or expired code" / "Too many wrong codes…": under the boxes, typed again.
          setCode('');
          setCodeError(reason.message);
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
      })
      .finally(() => {
        verifyingRef.current = false;
        setVerifying(false);
      });
  };

  const handleResend = () => {
    if (secondsLeft > 0 || resending || !email) return;
    setResending(true);
    forgotPasswordRequest(email)
      .then(() => {
        setCode('');
        setPendingResetCode(null);
        setCodeError(undefined);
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
      title="Verify code"
      subtitle={`Enter the ${CODE_LENGTH}-digit code sent to ${email ? maskEmail(email) : 'your email'}.`}>
      <AuthCodeInput
        ref={codeRef}
        value={code}
        onChange={(value) => {
          setCode(value);
          setCodeError(undefined);
        }}
        onSubmit={handleVerify}
        error={codeError}
      />
      <AuthButton label="Verify" busyLabel="Verifying…" busy={verifying} onPress={handleVerify} />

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

      {/* Signed in, the email is the account's own and can't be changed. */}
      {signedInFlow ? null : (
        <AuthSwitch
          question="Wrong email?"
          action="Change email"
          onPress={() => {
            setPendingResetCode(null);
            setCurrentScreen('ForgotPassword');
          }}
        />
      )}
    </AuthScreen>
  );
};

export default VerifyResetCodeScreen;

const styles = StyleSheet.create({
  resendWait: { ...theme.typography.caption, textAlign: 'center', marginTop: 14 },
  resendRow: { alignSelf: 'center', marginTop: 14 },
  resendLink: { ...theme.typography.caption, fontWeight: '600' },
});
