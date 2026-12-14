import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { CloseThen, DraggableSheet } from '../components/Common/DraggableSheet';
import { theme, ThemeColors } from '../Theme/Index';
import { useAppTheme, useThemedStyles } from '../Theme/ThemeProvider';

// The yellow Profile uses for its moon / sun / lock icons.
const STAR_COLOR = '#F5C84B';
const STAR_LABELS = ['Not good', 'Could be better', 'Okay', 'Good', 'Love it!'];

export type SupportField = {
  key: string;
  label: string;
  placeholder: string;
  /** Send stays off until it has text. */
  required?: boolean;
  /** One line (e.g. an age) instead of a text box. */
  singleLine?: boolean;
  keyboardType?: 'default' | 'number-pad';
  /** Pick one of these (pills) instead of typing; `placeholder` is then unused. */
  choices?: string[];
};

export type SupportSheet = {
  title: string;
  subtitle: string;
  fields: SupportField[];
  /** 1–5 stars above the fields (Rate App); Send needs a star. */
  rating?: boolean;
};

type SupportSheetModalProps = {
  visible: boolean;
  /** Kept while the sheet slides away, so its text doesn't vanish mid-slide. */
  sheet: SupportSheet | null;
  onClose: () => void;
  /** The typed values by field key (trimmed), and the stars (0 without rating). Resolves true once
   * sent: the sheet then closes; false keeps it open with the text (e.g. no internet). */
  onSend: (values: Record<string, string>, stars: number) => Promise<boolean>;
};

/** Help & Support: every row's sheet from the bottom (as Switch account), filled in, then sent. */
export const SupportSheetModal = ({ visible, sheet, onClose, onSend }: SupportSheetModalProps) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const [values, setValues] = useState<Record<string, string>>({});
  const [stars, setStars] = useState(0);
  const [sending, setSending] = useState(false);

  // Each opening starts empty.
  useEffect(() => {
    if (visible) {
      setValues({});
      setStars(0);
      setSending(false);
    }
  }, [visible]);

  const canSend =
    Boolean(sheet) &&
    !sending &&
    (!sheet?.rating || stars > 0) &&
    (sheet?.fields ?? []).every((field) => !field.required || (values[field.key] ?? '').trim());

  // Sent to the server first; only once it is saved does the sheet slide away. Not sent: it stays
  // open with the text, so nothing typed is lost.
  const send = (closeThen: CloseThen) => {
    if (!sheet || !canSend) return;
    const trimmed = Object.fromEntries(
      sheet.fields.map((field) => [field.key, (values[field.key] ?? '').trim()]),
    );
    setSending(true);
    void onSend(trimmed, stars).then((sent) => {
      setSending(false);
      if (sent) closeThen(() => undefined);
    });
  };

  return (
    // The same sheet as Now Playing's ⋮ and the account switcher: slides up, drag the handle (or
    // flick) down to close, tap outside / Back close it; moves up above the keyboard.
    <DraggableSheet
      visible={visible}
      onClose={onClose}
      avoidKeyboard
      dragHandleOnly
      top={(closeThen) => (
        <>
            {sheet ? (
              <ScrollView bounces={false} keyboardShouldPersistTaps="handled" style={styles.scroll}>
                <Text style={styles.title}>{sheet.title}</Text>
                <Text style={styles.subtitle}>{sheet.subtitle}</Text>

                {sheet.rating ? (
                  <>
                    <View
                      style={styles.starRow}
                      accessibilityRole="adjustable"
                      accessibilityLabel={`${stars} of 5 stars`}>
                      {[1, 2, 3, 4, 5].map((value) => (
                        <Pressable
                          key={value}
                          onPress={() => setStars(value)}
                          hitSlop={4}
                          accessibilityRole="button"
                          accessibilityLabel={`${value} star${value > 1 ? 's' : ''}`}
                          accessibilityState={{ selected: value <= stars }}>
                          <MaterialIcons
                            name={value <= stars ? 'star' : 'star-border'}
                            size={40}
                            color={value <= stars ? STAR_COLOR : colors.textMuted}
                          />
                        </Pressable>
                      ))}
                    </View>
                    <Text style={styles.starLabel}>
                      {stars > 0 ? STAR_LABELS[stars - 1] : 'Tap a star'}
                    </Text>
                  </>
                ) : null}

                {sheet.fields.map((field) => (
                  <View key={field.key}>
                    <Text style={styles.label}>
                      {field.label}
                      {field.required ? '' : ' (optional)'}
                    </Text>
                    {field.choices ? (
                      // One pick, as Create Story's language pills.
                      <View style={styles.choiceRow} accessibilityRole="radiogroup">
                        {field.choices.map((choice) => {
                          const selected = values[field.key] === choice;
                          return (
                            <Pressable
                              key={choice}
                              style={[styles.choice, selected && styles.choiceSelected]}
                              onPress={() => setValues((prev) => ({ ...prev, [field.key]: choice }))}
                              accessibilityRole="radio"
                              accessibilityState={{ checked: selected }}
                              accessibilityLabel={choice}>
                              <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>
                                {choice}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : (
                    <TextInput
                      style={[styles.input, field.singleLine && styles.inputSingle]}
                      value={values[field.key] ?? ''}
                      onChangeText={(text) => setValues((prev) => ({ ...prev, [field.key]: text }))}
                      placeholder={field.placeholder}
                      placeholderTextColor={colors.placeholder}
                      selectionColor={colors.primary}
                      multiline={!field.singleLine}
                      textAlignVertical={field.singleLine ? 'center' : 'top'}
                      keyboardType={field.keyboardType ?? 'default'}
                      maxLength={field.singleLine ? 40 : 1000}
                      accessibilityLabel={field.label}
                    />
                    )}
                  </View>
                ))}

                <View style={styles.row}>
                  <Pressable
                    style={styles.cancel}
                    onPress={() => closeThen(() => undefined)}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel">
                    <Text style={styles.cancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.send, !canSend && styles.sendDisabled]}
                    onPress={() => send(closeThen)}
                    disabled={!canSend}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !canSend, busy: sending }}
                    accessibilityLabel={`Send, ${sheet.title}`}>
                    {sending ? (
                      <View style={styles.sendingRow}>
                        <ActivityIndicator color={colors.onPrimary} size="small" />
                        <Text style={styles.sendText}>Sending…</Text>
                      </View>
                    ) : (
                      <Text style={styles.sendText}>Send</Text>
                    )}
                  </Pressable>
                </View>
              </ScrollView>
            ) : null}
        </>
      )}
    />
  );
};

// The sheet as in accountSwitcherModal; the buttons as in confirmModal; fields like Create's.
const makeStyles = (colors: ThemeColors) => ({
  // Shrinks (and scrolls) when the sheet is capped, e.g. with the keyboard open.
  scroll: { flexGrow: 0, flexShrink: 1 },
  title: { ...theme.typography.cardTitle, color: colors.textDark },
  subtitle: { ...theme.typography.body, color: colors.textMuted, marginTop: 4, marginBottom: 16 },
  starRow: {
    flexDirection: 'row' as const,
    justifyContent: 'center' as const,
    gap: 6,
  },
  starLabel: {
    ...theme.typography.badge,
    color: colors.textMuted,
    textAlign: 'center' as const,
    marginTop: 6,
    marginBottom: 16,
  },
  label: { ...theme.typography.badge, color: colors.textDark, marginBottom: 8 },
  input: {
    minHeight: 84,
    maxHeight: 140,
    borderColor: colors.borderLight,
    borderRadius: 13,
    borderWidth: 1,
    backgroundColor: colors.cardBg,
    color: colors.textDark,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    marginBottom: 16,
    ...theme.typography.body,
  },
  inputSingle: { minHeight: 48, paddingTop: 0, paddingBottom: 0 },
  choiceRow: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, marginBottom: 16 },
  choice: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  choiceSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  choiceText: { ...theme.typography.badge, color: colors.textDark },
  choiceTextSelected: { color: colors.onPrimary },
  row: { flexDirection: 'row' as const, gap: 10, marginTop: 4 },
  cancel: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  cancelText: { ...theme.typography.section, color: colors.textDark },
  send: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  sendDisabled: { opacity: 0.45 },
  sendingRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 },
  sendText: { ...theme.typography.section, color: colors.onPrimary },
});
