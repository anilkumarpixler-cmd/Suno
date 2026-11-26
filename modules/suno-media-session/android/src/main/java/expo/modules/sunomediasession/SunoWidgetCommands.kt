package expo.modules.sunomediasession

import android.content.Context

/**
 * Player buttons of the home screen widget. While Suno's story card is up (a story playing or
 * paused, and the app's JS listening) they go the same way as the card's own buttons and the
 * headset keys: straight to the app's player, at once, without a background job. The card and its
 * session are not changed; this only hands commands in.
 */
object SunoWidgetCommands {
  /**
   * `toggle` (plays or pauses), `next`, `previous`, or `skip` by `offsetSec`. False when there is
   * no story card (nothing loaded, or the app is not running): the caller handles the tap itself.
   */
  @JvmStatic
  fun send(action: String, offsetSec: Double): Boolean {
    val state = SunoMediaSessionController.state ?: return false
    if (SunoMediaSessionController.commandSink == null) return false
    when (action) {
      "toggle" -> SunoMediaSessionController.dispatchFromMain(if (state.playing) "pause" else "play")
      "next", "previous" -> SunoMediaSessionController.dispatchFromMain(action)
      "skip" -> SunoMediaSessionController.dispatchFromMain("skip", mapOf("offsetSec" to offsetSec))
      else -> return false
    }
    return true
  }

  /**
   * A tap that starts a story while no story card is up (Suno closed, or no story loaded): the
   * card starts now, with "Starting story…", while Android still allows it for this tap. The
   * story itself is started in JS (src/widget/widgetPlayer.ts), which then fills the card in.
   * Main thread (the widget's receiver).
   */
  @JvmStatic
  fun holdForWidget(context: Context) {
    SunoMediaSessionController.holdForWidget(context)
  }
}
