import React, { useEffect, useState } from 'react';
import { StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { avatarUri } from '@/services/authApi';

type UserAvatarProps = {
  /** The account: its photo (`avatarPath`), else the first letter of `name` / `email`. */
  user: { name?: string | null; email?: string | null; avatarPath?: string | null } | null | undefined;
  /** The circle as each screen already styles it (size, round corners, background). */
  style: StyleProp<ViewStyle>;
  /** The first letter's style (shown when there is no photo, or it can't load). */
  textStyle: StyleProp<TextStyle>;
  /** Drawn on top (the active dot, the camera badge). */
  children?: React.ReactNode;
};

/** Loads the account's photo into the phone's memory ahead of time (after login, a new photo or
 * app start), so every screen finds it ready and draws it at once. */
export const preloadAvatar = (user: { avatarPath?: string | null } | null | undefined) => {
  const uri = avatarUri(user);
  if (uri) void Image.prefetch(uri, 'memory-disk').catch(() => undefined);
};

/**
 * One account's avatar: its profile photo filling the circle, or (no photo, or it didn't load) the
 * first letter as before. Used by every avatar circle, so a new photo shows everywhere at once.
 */
export const UserAvatar: React.FC<UserAvatarProps> = ({ user, style, textStyle, children }) => {
  const uri = avatarUri(user);
  const [failed, setFailed] = useState(false);
  // The photo is on screen: the letter under it is hidden.
  const [displayed, setDisplayed] = useState(false);
  // A new photo gets a new address: try it again (the letter shows until it draws).
  useEffect(() => {
    setFailed(false);
    setDisplayed(false);
  }, [uri]);
  const initial = (user?.name || user?.email || '?').charAt(0).toUpperCase();
  const showPhoto = Boolean(uri) && !failed;

  return (
    <View style={style}>
      {/* Under the photo only until it draws: while a rebuilt screen's image loads (a frame or two)
          the circle shows the letter, never a blank colour. Once the photo shows, the letter is
          hidden (kept in place, so nothing moves): a press fades the whole button, and on Android
          that fades each layer on its own, so the letter would show through the faded photo. */}
      <Text style={[textStyle, showPhoto && displayed && styles.hidden]}>{initial}</Text>
      {showPhoto ? (
        <View style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none">
          <Image
            source={{ uri: uri as string }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            // No fade: the photo is already on the phone, so coming back to a screen shows it in
            // one step (a fade replayed on every visit and looked like a flicker).
            transition={0}
            onDisplay={() => setDisplayed(true)}
            onError={() => setFailed(true)}
            accessibilityIgnoresInvertColors
          />
        </View>
      ) : null}
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  // Round whatever the circle's size: a big radius clips to a circle.
  clip: { borderRadius: 9999, overflow: 'hidden' },
  hidden: { opacity: 0 },
});
