import React from 'react';
import { View } from 'react-native';
import { useAppTheme } from '../../Theme/ThemeProvider';

type ActiveDotProps = {
  /** Dot diameter (dp), ring included. */
  size: number;
  /** The color around the avatar, so the ring separates the dot from it. */
  ringColor: string;
};

/**
 * The green "active" dot on an avatar's bottom-right (the account in use). Place it inside the
 * avatar's view. Decorative: the avatar's label already says which account is active.
 */
export const ActiveDot: React.FC<ActiveDotProps> = ({ size, ringColor }) => {
  const { colors } = useAppTheme();
  return (
    <View
      accessible={false}
      importantForAccessibility="no"
      pointerEvents="none"
      style={{
        position: 'absolute',
        right: -1,
        bottom: -1,
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: colors.success,
        borderWidth: 2,
        borderColor: ringColor,
      }}
    />
  );
};
