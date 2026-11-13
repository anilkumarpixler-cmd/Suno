package expo.modules.sunomediasession

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** The paused story card was swiped away (lock screen or notification shade): stop the story. */
class SunoMediaDismissReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == SunoMediaSessionService.ACTION_DISMISS) {
      SunoMediaSessionController.dismissByUser()
    }
  }
}
