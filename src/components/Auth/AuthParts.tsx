import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  interpolateColor,
  Keyframe,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { borderRadius, buildPalette, spacing, theme, ThemeColors } from '../../Theme/Index';
import { useAppTheme } from '../../Theme/ThemeProvider';

/**
 * Login / Signup colours: always Suno's default purple. Only light / dark follows the app's
 * Appearance setting; the theme colour chosen there does not change these pages.
 */
export const useAuthPalette = () => {
  const { scheme } = useAppTheme();
  return useMemo(() => {
    const palette = buildPalette(scheme, 'purple');
    return { ...palette, scheme, styles: StyleSheet.create(makeStyles(palette.colors)) };
  }, [scheme]);
};

/** Soft ease-out (CSS "ease"-like): starts gently and settles slowly, so nothing pops. */
const smoothEase = Easing.bezierFn(0.25, 0.1, 0.25, 1);

/** The form card comes in as one block: it fades in while rising a little and growing to full
 * size. Small movement over a longer time, no bounce. */
const cardEnter = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 12 }, { scale: 0.97 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }], easing: smoothEase },
})
  .delay(80)
  .duration(700);

/** Logo, title and subtitle: a plain fade, no movement. */
const softFade = FadeIn.duration(600).easing(smoothEase);

/** A soft circle that drifts slowly up and down behind the card. */
const FloatingBlob: React.FC<{ color: string; size: number; style: object; durationMs: number }> = ({
  color,
  size,
  style,
  durationMs,
}) => {
  const reduceMotion = useReducedMotion();
  const drift = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    drift.value = withRepeat(
      withTiming(1, { duration: durationMs, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => cancelAnimation(drift);
  }, [reduceMotion, durationMs, drift]);
  const animated = useAnimatedStyle(() => ({
    transform: [{ translateY: -18 * drift.value }, { scale: 1 + 0.06 * drift.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color },
        style,
        animated,
      ]}
    />
  );
};

/** The Suno mark: fades in, then "breathes" gently. */
const BrandMark: React.FC = () => {
  const { colors, styles } = useAuthPalette();
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    pulse.value = withRepeat(
      withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => cancelAnimation(pulse);
  }, [reduceMotion, pulse]);
  const breathing = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.05 * pulse.value }] }));
  return (
    <Animated.View entering={softFade} style={styles.brandWrap}>
      <Animated.View style={[styles.brandTile, breathing]}>
        <MaterialIcons name="auto-stories" size={34} color={colors.onPrimary} />
      </Animated.View>
      <Text style={styles.brandName}>Suno Stories</Text>
    </Animated.View>
  );
};

export const AuthScreen: React.FC<{ title: string; subtitle: string; children: React.ReactNode }> = ({
  title,
  subtitle,
  children,
}) => {
  const { colors, gradients, styles } = useAuthPalette();
  return (
    <View style={styles.container}>
      <LinearGradient colors={gradients.hero} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <FloatingBlob color={colors.primary} size={220} durationMs={5200} style={styles.blobTop} />
      <FloatingBlob color={colors.primary} size={160} durationMs={6400} style={styles.blobBottom} />
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView style={styles.safeArea} behavior="padding">
          <ScrollView
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets>
            <BrandMark />
            <Animated.Text entering={softFade} style={styles.title}>
              {title}
            </Animated.Text>
            <Animated.Text entering={softFade} style={styles.subtitle}>
              {subtitle}
            </Animated.Text>
            <Animated.View entering={cardEnter} style={styles.card}>
              {children}
            </Animated.View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
};

type AuthFieldProps = Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'placeholder'
  | 'keyboardType'
  | 'autoComplete'
  | 'textContentType'
  | 'returnKeyType'
  | 'onSubmitEditing'
  | 'editable'
> & {
  label: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  /** Red border + message; the field shakes once when it appears. */
  error?: string;
  /** Password field with a show / hide button. */
  secret?: boolean;
};

export const AuthField: React.FC<AuthFieldProps> = ({
  label,
  icon,
  error,
  secret = false,
  editable = true,
  ...input
}) => {
  const { colors, styles } = useAuthPalette();
  const [hidden, setHidden] = useState(secret);
  const focus = useSharedValue(0);
  const shake = useSharedValue(0);
  const hasError = useSharedValue(0);

  useEffect(() => {
    hasError.value = withTiming(error ? 1 : 0, { duration: 180 });
    if (!error) return;
    shake.value = withSequence(
      withTiming(-8, { duration: 50 }),
      withTiming(8, { duration: 50 }),
      withTiming(-6, { duration: 50 }),
      withTiming(6, { duration: 50 }),
      withTiming(0, { duration: 50 }),
    );
  }, [error, hasError, shake]);

  const borderStyle = useAnimatedStyle(() => {
    const focused = interpolateColor(focus.value, [0, 1], [colors.borderLight, colors.primary]);
    return {
      borderColor: interpolateColor(hasError.value, [0, 1], [focused, colors.danger]),
      transform: [{ translateX: shake.value }],
    };
  });

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Animated.View style={[styles.inputRow, borderStyle]}>
        <MaterialIcons name={icon} size={20} color={colors.textMuted} style={styles.inputIcon} />
        <TextInput
          {...input}
          editable={editable}
          // Locked (e.g. the signed-in account's email): greyed text, a lock instead of focus.
          style={[styles.input, !editable && { color: colors.textMuted }]}
          placeholderTextColor={colors.placeholder}
          selectionColor={colors.primary}
          secureTextEntry={hidden}
          autoCapitalize="none"
          autoCorrect={false}
          onFocus={() => {
            focus.value = withTiming(1, { duration: 180 });
          }}
          onBlur={() => {
            focus.value = withTiming(0, { duration: 180 });
          }}
          accessibilityLabel={label}
          accessibilityHint={error || undefined}
        />
        {secret && (
          <Pressable
            style={styles.eyeButton}
            onPress={() => setHidden((value) => !value)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}>
            <MaterialIcons name={hidden ? 'visibility' : 'visibility-off'} size={21} color={colors.textMuted} />
          </Pressable>
        )}
        {!editable && (
          <MaterialIcons name="lock-outline" size={20} color={colors.textMuted} style={styles.lockIcon} />
        )}
      </Animated.View>
      {Boolean(error) && (
        <Animated.Text entering={FadeIn.duration(160)} style={styles.errorText} accessibilityLiveRegion="polite">
          {error}
        </Animated.Text>
      )}
    </View>
  );
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export const AuthButton: React.FC<{
  label: string;
  busyLabel: string;
  busy: boolean;
  onPress: () => void;
}> = ({ label, busyLabel, busy, onPress }) => {
  const { colors, styles } = useAuthPalette();
  const press = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));
  return (
    <AnimatedPressable
      style={[styles.button, busy && styles.buttonBusy, pressStyle]}
      onPressIn={() => {
        press.value = withSpring(0.97, { damping: 15 });
      }}
      onPressOut={() => {
        press.value = withSpring(1, { damping: 15 });
      }}
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}>
      {busy && <ActivityIndicator color={colors.onPrimary} style={styles.spinner} />}
      <Text style={styles.buttonText}>{busy ? busyLabel : label}</Text>
    </AnimatedPressable>
  );
};

/** A small right-aligned text link inside the card, e.g. "Forgot password?". */
export const AuthTextLink: React.FC<{ label: string; onPress: () => void; disabled?: boolean }> = ({
  label,
  onPress,
  disabled = false,
}) => {
  const { styles } = useAuthPalette();
  return (
    <View style={styles.forgotRow}>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        hitSlop={10}
        accessibilityRole="link"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}>
        <Text style={styles.forgotText}>{label}</Text>
      </Pressable>
    </View>
  );
};

/** "New here? Create an account" / "Already have an account? Log in". */
export const AuthSwitch: React.FC<{ question: string; action: string; onPress: () => void }> = ({
  question,
  action,
  onPress,
}) => {
  const { styles } = useAuthPalette();
  return (
    <View style={styles.switchRow}>
      <Text style={styles.switchText}>{question} </Text>
      <Pressable onPress={onPress} hitSlop={10} accessibilityRole="link" accessibilityLabel={action}>
        <Text style={styles.switchAction}>{action}</Text>
      </Pressable>
    </View>
  );
};

/** "amanjot@gmail.com" → "a*****@gmail.com" (Verify email, Reset password). */
export const maskEmail = (email: string) => {
  const [name, domain] = email.split('@');
  if (!name || !domain) return email;
  return `${name.charAt(0)}${'*'.repeat(Math.max(3, name.length - 1))}@${domain}`;
};

export const AUTH_CODE_LENGTH = 6;

/** What the code boxes' ref can do: bring up the keyboard to type the code. */
export type AuthCodeInputHandle = { focus: () => void };

// After the page change: the page before it (router.replace) hides its keyboard as it goes, which
// can land just after this one opened it.
const CODE_FOCUS_DELAY_MS = 300;

/** The 6 code boxes (Verify email, Reset password). One hidden field holds the code; the boxes only
 * show it (a tap anywhere on them types). The ref's focus() opens the keyboard. */
export const AuthCodeInput = React.forwardRef<
  AuthCodeInputHandle,
  {
    value: string;
    onChange: (code: string) => void;
    onSubmit?: () => void;
    /** Shown under the boxes (e.g. a wrong code); the boxes turn red. */
    error?: string;
    autoFocus?: boolean;
  }
>(({ value, onChange, onSubmit, error, autoFocus = true }, ref) => {
  const { colors } = useAuthPalette();
  const [focused, setFocused] = useState(false);
  const innerRef = React.useRef<TextInput>(null);

  // Android ignores focus() on a field that is already focused, even with its keyboard closed
  // (Back, or the page change hid it): the keyboard then never came back. Such a field is let go
  // first and focused again on the next frame, which opens the keyboard.
  const openKeyboard = React.useCallback(() => {
    const input = innerRef.current;
    if (!input) return;
    if (!input.isFocused()) {
      input.focus();
      return;
    }
    // Already typing: nothing to do (letting go would close the keyboard for a moment).
    if (Keyboard.isVisible()) return;
    input.blur();
    requestAnimationFrame(() => innerRef.current?.focus());
  }, []);

  React.useImperativeHandle(ref, () => ({ focus: openKeyboard }), [openKeyboard]);

  // The keyboard closed (Back): the field lets go too, so its focus always matches the keyboard.
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidHide', () => innerRef.current?.blur());
    return () => subscription.remove();
  }, []);

  // Opened on arrival, once the page before has finished hiding its own keyboard.
  useEffect(() => {
    if (!autoFocus) return;
    const timer = setTimeout(openKeyboard, CODE_FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [autoFocus, openKeyboard]);

  return (
    <>
      <Pressable
        style={[codeStyles.boxes, error ? codeStyles.boxesWithError : null]}
        onPress={openKeyboard}
        accessibilityRole="none"
        accessibilityLabel={`Code, ${value.length} of ${AUTH_CODE_LENGTH} digits typed`}>
        {Array.from({ length: AUTH_CODE_LENGTH }, (_, index) => {
          const digit = value[index] ?? '';
          const active = focused && index === Math.min(value.length, AUTH_CODE_LENGTH - 1);
          return (
            <View
              key={index}
              style={[
                codeStyles.box,
                { borderColor: colors.borderLight, backgroundColor: colors.background },
                Boolean(digit) && { borderColor: `${colors.primary}88` },
                active && { borderColor: colors.primary, borderWidth: 2 },
                Boolean(error) && { borderColor: colors.danger },
              ]}>
              <Text style={[codeStyles.digit, { color: colors.textDark }]}>{digit}</Text>
            </View>
          );
        })}
      </Pressable>
      {error ? <Text style={[codeStyles.error, { color: colors.danger }]}>{error}</Text> : null}
      <TextInput
        ref={innerRef}
        value={value}
        onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, AUTH_CODE_LENGTH))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onSubmitEditing={onSubmit}
        keyboardType="number-pad"
        maxLength={AUTH_CODE_LENGTH}
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        caretHidden
        style={codeStyles.hiddenInput}
        accessibilityLabel="Verification code"
      />
    </>
  );
});
AuthCodeInput.displayName = 'AuthCodeInput';

const codeStyles = StyleSheet.create({
  boxes: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, marginBottom: 18 },
  boxesWithError: { marginBottom: 6 },
  box: {
    width: 44,
    height: 54,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digit: { ...theme.typography.cardTitle, fontSize: 22 },
  error: { ...theme.typography.caption, marginBottom: 14 },
  // Off screen but focusable: the keyboard and the phone's code autofill type into it.
  hiddenInput: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background, overflow: 'hidden' as const },
  safeArea: { flex: 1 },
  blobTop: { top: -70, right: -60, opacity: 0.14 },
  blobBottom: { bottom: -40, left: -50, opacity: 0.1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center' as const,
    paddingHorizontal: 20,
    paddingVertical: 28,
  },
  brandWrap: { alignItems: 'center' as const, marginBottom: 22 },
  brandTile: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    shadowColor: colors.primary,
    shadowOpacity: 0.35,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  brandName: { ...theme.typography.badge, color: colors.primary, marginTop: 12, letterSpacing: 1 },
  title: { ...theme.typography.hero, color: colors.textDark, textAlign: 'center' as const },
  subtitle: {
    ...theme.typography.body,
    color: colors.textMuted,
    textAlign: 'center' as const,
    marginTop: 8,
    marginBottom: 24,
  },
  card: {
    backgroundColor: colors.cardBg,
    borderColor: colors.borderLight,
    borderRadius: borderRadius.card,
    borderWidth: 1,
    padding: 20,
    shadowColor: colors.textDark,
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  field: { marginBottom: 16 },
  label: { ...theme.typography.badge, color: colors.textDark, marginBottom: 8 },
  inputRow: {
    minHeight: 52,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderRadius: 14,
    borderWidth: 1.5,
    backgroundColor: colors.background,
  },
  inputIcon: { marginLeft: 14 },
  input: {
    flex: 1,
    color: colors.textDark,
    paddingHorizontal: 10,
    paddingVertical: 14,
    ...theme.typography.body,
  },
  eyeButton: { paddingHorizontal: 14, alignSelf: 'stretch' as const, justifyContent: 'center' as const },
  // A locked field's 🔒: centred in the row like the icon on the left.
  lockIcon: { marginRight: 14 },
  errorText: { ...theme.typography.caption, color: colors.danger, marginTop: 6 },
  forgotRow: { alignItems: 'flex-end' as const, marginTop: -6, marginBottom: 4 },
  forgotText: { ...theme.typography.caption, fontWeight: '600' as const, color: colors.primary },
  button: {
    minHeight: 54,
    marginTop: spacing.sm,
    borderRadius: 16,
    backgroundColor: colors.primary,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    shadowColor: colors.primary,
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  buttonBusy: { opacity: 0.75 },
  spinner: { marginRight: 10 },
  buttonText: { ...theme.typography.section, color: colors.onPrimary },
  switchRow: {
    flexDirection: 'row' as const,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    flexWrap: 'wrap' as const,
    marginTop: 18,
  },
  switchText: { ...theme.typography.body, color: colors.textMuted },
  switchAction: { ...theme.typography.section, color: colors.primary },
});
