package expo.modules.sunomediasession

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Next / previous that reached expo-audio's media session (Bluetooth, headset) instead of Suno's.
 * The expo-audio patch hands them here, so they do what Suno's own session does: the next /
 * previous story. Both sessions stay; only these two buttons are passed on.
 */
class SunoMediaButtonReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      ACTION_SESSION_NEXT -> SunoMediaSessionController.dispatchFromMain("next")
      ACTION_SESSION_PREVIOUS -> SunoMediaSessionController.dispatchFromMain("previous")
    }
  }

  companion object {
    // Same strings as the expo-audio patch (AudioUtils.kt).
    const val ACTION_SESSION_NEXT = "expo.modules.sunomediasession.SESSION_NEXT"
    const val ACTION_SESSION_PREVIOUS = "expo.modules.sunomediasession.SESSION_PREVIOUS"
  }
}
