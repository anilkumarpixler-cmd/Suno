import React, { useState } from 'react';
import { Pressable, Text, TextInput, TextInputProps, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { theme, ThemeColors } from '../../Theme/Index';
import { useAppTheme, useThemedStyles } from '../../Theme/ThemeProvider';

type FormFieldProps = Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'placeholder'
  | 'keyboardType'
  | 'autoComplete'
  | 'textContentType'
  | 'returnKeyType'
  | 'onSubmitEditing'
> & {
  label: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  /** Red border + message under the field. */
  error?: string;
  /** Password field with a show / hide button. */
  secret?: boolean;
};

/** A labelled input for the settings pages (Edit account, Change password): follows the app theme;
 * the border turns the theme colour while focused and red on an error. */
export const FormField: React.FC<FormFieldProps> = ({ label, icon, error, secret = false, ...input }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(secret);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputRow, focused && styles.inputFocused, Boolean(error) && styles.inputError]}>
        <MaterialIcons name={icon} size={20} color={colors.textMuted} style={styles.inputIcon} />
        <TextInput
          {...input}
          style={styles.input}
          placeholderTextColor={colors.placeholder}
          selectionColor={colors.primary}
          secureTextEntry={hidden}
          autoCapitalize={secret || input.keyboardType === 'email-address' ? 'none' : 'words'}
          autoCorrect={false}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel={label}
          accessibilityHint={error || undefined}
        />
        {secret && (
          <Pressable
            style={styles.eyeButton}
            onPress={() => setHidden((value) => !value)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={hidden ? `Show ${label.toLowerCase()}` : `Hide ${label.toLowerCase()}`}>
            <MaterialIcons name={hidden ? 'visibility' : 'visibility-off'} size={21} color={colors.textMuted} />
          </Pressable>
        )}
      </View>
      {Boolean(error) && (
        <Text style={styles.errorText} accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
    </View>
  );
};

const makeStyles = (colors: ThemeColors) => ({
  field: { marginBottom: 16 },
  label: { ...theme.typography.badge, color: colors.textDark, marginBottom: 8 },
  inputRow: {
    minHeight: 52,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.borderLight,
    backgroundColor: colors.background,
  },
  inputFocused: { borderColor: colors.primary },
  inputError: { borderColor: colors.danger },
  inputIcon: { marginLeft: 14 },
  input: {
    flex: 1,
    color: colors.textDark,
    paddingHorizontal: 10,
    paddingVertical: 14,
    ...theme.typography.body,
  },
  eyeButton: { paddingHorizontal: 14, alignSelf: 'stretch' as const, justifyContent: 'center' as const },
  errorText: { ...theme.typography.caption, color: colors.danger, marginTop: 6 },
});
