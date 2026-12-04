import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * A tab page's root view, kept below the status bar (and clear of side cut-outs). The insets come
 * from JS (useSafeAreaInsets), so they are right in the page's very first frame. The native
 * SafeAreaView measured them a frame later: on a tab switch the new page drew its header under the
 * status bar, then it jumped down.
 */
export const TopSafeView: React.FC<{ style?: StyleProp<ViewStyle>; children: React.ReactNode }> = ({
  style,
  children,
}) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={[style, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
      {children}
    </View>
  );
};
