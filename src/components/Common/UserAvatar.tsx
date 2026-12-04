import React, { useState } from 'react';
import { StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { useAuth } from '@/Context/AuthContext';
import { avatarUri } from '@/services/authApi';

type AvatarUser = {
  id?: number;
  name?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  avatarPath?: string | null;
};

type UserAvatarProps = {
  /** The account: its photo, else the first letter of `name` / `email`. */
  user: AvatarUser | null | undefined;
  /** The circle as each screen already styles it (size, round corners, background). */
  style: StyleProp<ViewStyle>;
  /** The first letter's style (shown when there is no photo, or it can't load). */
  textStyle: StyleProp<TextStyle>;
  /** Drawn on top (the active dot, the camera badge). */
  children?: React.ReactNode;
};

/** The link without its signature (?X-Amz-…): the same for every link to one file, and a new
 * picture has a new file name. Caching by it, a picture is downloaded once even though every
 * server reply signs a new link. */
const cacheKeyOf = (url: string) => url.split('?')[0];

/** Loads the account's photo ahead of time (after login, a new photo or app start), so every
 * screen finds it ready and draws it at once. */
export const preloadAvatar = (user: AvatarUser | null | undefined) => {
  const uri = avatarUri(user);
  if (uri) {
    void Image.prefetch(uri, { cachePolicy: 'disk' }).catch(() => undefined);
  }
};

/**
 * One account's avatar: its profile photo filling the circle, or (no photo, or it didn't load) the
 * first letter. The photo is kept on disk by its unsigned address, so it shows offline and after
 * the signed link ran out (links work 1 hour). Not kept and the link ran out: one fresh link is
 * asked from the server (refreshAvatar).
 */
export const UserAvatar: React.FC<UserAvatarProps> = ({ user, style, textStyle, children }) => {
  const { refreshAvatar } = useAuth();
  const uri = avatarUri(user);
  // The link that failed: a new link (fresh or a new picture) is tried again.
  const [failedUri, setFailedUri] = useState<string | null>(null);
  // The photo on screen (a new link starts hidden again): the letter under it is hidden.
  const [displayedUri, setDisplayedUri] = useState<string | null>(null);
  const displayed = uri !== null && displayedUri === uri;
  const initial = (user?.name || user?.email || '?').charAt(0).toUpperCase();
  const showPhoto = Boolean(uri) && uri !== failedUri;

  return (
    <View style={style}>
      {/* Under the photo only until it draws, so the circle never shows a blank colour. Once the
          photo shows, the letter is hidden (kept in place, so nothing moves): on Android a press
          fades each layer on its own, so the letter would show through the faded photo. */}
      <Text style={[textStyle, showPhoto && displayed && styles.hidden]}>{initial}</Text>
      {showPhoto && uri ? (
        <View style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none">
          <Image
            source={{ uri, cacheKey: cacheKeyOf(uri) }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="disk"
            // No fade: the photo is already on the phone, so coming back to a screen shows it in
            // one step (a fade replayed on every visit looked like a flicker).
            transition={0}
            onDisplay={() => setDisplayedUri(uri)}
            onError={() => {
              setFailedUri(uri);
              if (user?.id !== undefined) refreshAvatar(user.id, uri);
            }}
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
