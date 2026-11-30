import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { spacing, theme, ThemeColors } from '../../Theme/Index';
import { useAppTheme, useThemedStyles } from '../../Theme/ThemeProvider';

interface HeaderProps {
  title?: string;
  showBack?: boolean;
  onBack?: () => void;
  rightElement?: React.ReactNode;
  /** Back arrow and title colour on a coloured background (My account's gradient top). */
  tint?: string;
}

export const Header: React.FC<HeaderProps> = ({ title, showBack, onBack, rightElement, tint }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();

  return (
    <View style={styles.container}>
      {showBack ? (
        <TouchableOpacity onPress={onBack} style={styles.side} accessibilityLabel="Go back">
          <MaterialIcons name="chevron-left" size={32} color={tint ?? colors.textDark} />
        </TouchableOpacity>
      ) : (
        <View style={[styles.side, styles.logoSide]}>
          <Text style={styles.logo}>
            suno<Text style={styles.logoDot}>.</Text>
          </Text>
        </View>
      )}
      <Text style={[styles.title, tint ? { color: tint } : null]} numberOfLines={1}>
        {title?.trim() ?? ''}
      </Text>
      <View style={styles.side}>{rightElement}</View>
    </View>
  );
};

const makeStyles = (colors: ThemeColors) => ({
  container: {
    height: 56,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingHorizontal: spacing.sm,
    zIndex: 10,
    overflow: 'visible' as const,
  },
  side: {
    minWidth: 48,
    minHeight: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    overflow: 'visible' as const,
  },
  logoSide: { minWidth: 120, alignItems: 'flex-start' as const, paddingLeft: spacing.sm },
  logo: { ...theme.typography.hero, color: colors.textDark },
  logoDot: { color: colors.primary },
  title: {
    ...theme.typography.screenTitle,
    color: colors.textDark,
    flex: 1,
    textAlign: 'center' as const,
  },
});
