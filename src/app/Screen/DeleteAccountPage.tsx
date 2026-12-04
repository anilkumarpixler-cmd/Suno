import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CustomDropdown } from '@/components/Common/CustomDropdown';
import { FormField } from '@/components/Common/FormField';
import { Header } from '@/components/Common/header';
import { useApp } from '@/Context/AppContext';
import { useAccountSwitcher } from '@/hooks/useAccountSwitcher';
import { ConfirmModal } from '@/modal/confirmModal';
import { AuthError } from '@/services/authApi';
import { deleteAccount } from '@/services/authSession';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { makeAccountActionStyles } from './DeactivateAccountPage';

const STEPS = [
  "Delete permanently: you're logged out on all your phones, and your account and family voices are deleted after 7 days.",
  'Log in within 7 days to cancel.',
  "After 7 days this can't be undone.",
];

// Why the user leaves: one is required before deleting. Sent with the delete and saved on the
// server (account_deletion_feedback), so we learn why people leave.
const REASONS = [
  "I don't use Suno anymore",
  'My child has outgrown the stories',
  "The narrator voices don't sound right",
  'Stories take too long to play',
  "I'm worried about privacy",
  'I made another account',
  'Too many problems or bugs',
];
const OTHER = 'Other';
const OTHER_MAX = 200;

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** My account → Account management → Delete account. The server checks the password. */
export const DeleteAccountScreen: React.FC = () => {
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { logoutCurrent } = useAccountSwitcher();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [checking, setChecking] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [otherText, setOtherText] = useState('');
  // A reason (Other: with its own text) and the password are both needed.
  const reasonGiven = reason !== null && (reason !== OTHER || otherText.trim().length > 0);
  const canSubmit = reasonGiven && password.length > 0 && !checking;

  // The server checks the password, plans the delete for 7 days from now (the hourly cleanup
  // then deletes the account by itself) and ends every login of it. This phone then logs out.
  // Logging in again within the 7 days cancels it, so this phone's data stays.
  const handleDelete = () => {
    if (!canSubmit) return;
    setConfirmVisible(false);
    setError(undefined);
    setChecking(true);
    // canSubmit checked the reason; "Other" sends the user's own words too.
    deleteAccount(password, reason ?? OTHER, reason === OTHER ? otherText.trim() : undefined)
      .then((deleteAfter) => {
        logoutCurrent(
          deleteAfter
            ? `Account will be deleted permanently on ${formatDate(deleteAfter)}.`
            : 'Account will be deleted permanently in 7 days.',
        );
      })
      .catch((reason: unknown) => {
        setChecking(false);
        if (reason instanceof AuthError && reason.status === 0) {
          setError('No internet. Try again.');
        } else if (reason instanceof AuthError && (reason.status === 400 || reason.status === 401)) {
          setError('Wrong password');
        } else {
          setError(reason instanceof Error ? reason.message : 'Something went wrong. Please try again.');
        }
      });
  };

  return (
    <SafeAreaView style={styles.container}>
      <Header title="Delete account" showBack onBack={() => setCurrentScreen('AccountManagement')} />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">
          <View style={styles.infoCard}>
            <View style={styles.infoHead}>
              <View style={[styles.badge, { backgroundColor: `${colors.danger}1F` }]}>
                <MaterialIcons name="delete-outline" size={22} color={colors.danger} />
              </View>
              <Text style={styles.infoTitle}>Before you delete</Text>
            </View>
            {STEPS.map((step, index) => (
              <View key={step} style={styles.point}>
                <Text style={styles.stepNumber}>{index + 1}</Text>
                <Text style={styles.pointText}>{step}</Text>
              </View>
            ))}
          </View>

          <Text style={styles.sectionLabel}>WHY ARE YOU LEAVING?</Text>
          <View style={styles.card}>
            {/* The same dropdown as Create Story (Age, Story type). */}
            <View style={styles.reasonField}>
              <CustomDropdown
                label="Reason"
                value={reason ?? ''}
                placeholder="Choose a reason"
                options={[...REASONS, OTHER]}
                isOpen={reasonOpen}
                onToggle={() => setReasonOpen((open) => !open)}
                onSelect={(value) => {
                  setReason(value);
                  setReasonOpen(false);
                }}
              />
            </View>
            {reason === OTHER ? (
              <View style={styles.otherWrap}>
                <TextInput
                  style={styles.otherInput}
                  value={otherText}
                  onChangeText={setOtherText}
                  placeholder="Tell us why you're leaving"
                  placeholderTextColor={colors.placeholder}
                  selectionColor={colors.primary}
                  maxLength={OTHER_MAX}
                  multiline
                  autoFocus
                  accessibilityLabel="Other reason"
                />
                <Text style={styles.otherCount}>{`${otherText.length}/${OTHER_MAX}`}</Text>
              </View>
            ) : null}
          </View>

          <Text style={styles.sectionLabel}>CONFIRM WITH YOUR PASSWORD</Text>
          <View style={styles.card}>
            <FormField
              label="Password"
              icon="lock-outline"
              value={password}
              placeholder="Your password"
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="done"
              secret
              onChangeText={(text) => {
                setPassword(text);
                setError(undefined);
              }}
              error={error}
            />
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.button,
              styles.dangerButton,
              !canSubmit && styles.buttonDisabled,
              pressed && canSubmit && styles.pressed,
            ]}
            onPress={() => setConfirmVisible(true)}
            disabled={!canSubmit}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSubmit, busy: checking }}
            accessibilityLabel="Delete permanently">
            {checking ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.buttonText}>Delete permanently</Text>
            )}
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
            onPress={() => setCurrentScreen('AccountManagement')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Cancel">
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
      <ConfirmModal
        visible={confirmVisible}
        title="Delete permanently?"
        message="Your account and family voices will be deleted in 7 days. Log in before then to cancel."
        confirmLabel="Delete"
        onCancel={() => setConfirmVisible(false)}
        onConfirm={handleDelete}
      />
    </SafeAreaView>
  );
};

export default DeleteAccountScreen;

const makeStyles = (colors: ThemeColors) => ({
  ...makeAccountActionStyles(colors),
  stepNumber: {
    ...theme.typography.badge,
    width: 20,
    height: 20,
    borderRadius: 10,
    overflow: 'hidden' as const,
    textAlign: 'center' as const,
    lineHeight: 20,
    color: colors.danger,
    backgroundColor: `${colors.danger}1F`,
  },
  // The card has no bottom padding (its fields bring their own gap, as FormField does).
  reasonField: { paddingBottom: 16 },
  otherWrap: { marginTop: -4, paddingBottom: 16 },
  otherInput: {
    ...theme.typography.body,
    minHeight: 84,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.background,
    color: colors.textDark,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    textAlignVertical: 'top' as const,
  },
  otherCount: { ...theme.typography.caption, color: colors.textMuted, textAlign: 'right' as const, marginTop: 4 },
  dangerButton: { marginTop: 24, backgroundColor: colors.danger },
});
