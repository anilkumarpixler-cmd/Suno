import { createContext, useContext } from 'react';

/** Space under a page's last item when nothing floats over the bottom of the screen. */
export const BOTTOM_GAP = 16;

/**
 * Space to leave at the end of a page's scrolling content: the mini player's real height + a
 * small gap while it shows (it floats over the bottom of the screen), else only the gap. Provided
 * by the app layout (src/app/_layout.tsx), which measures the mini player.
 */
export const ContentBottomSpaceContext = createContext(BOTTOM_GAP);

export const useContentBottomSpace = () => useContext(ContentBottomSpaceContext);
