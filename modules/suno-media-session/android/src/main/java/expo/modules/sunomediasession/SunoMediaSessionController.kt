package expo.modules.sunomediasession

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import java.lang.ref.WeakReference

data class SessionState(
  val title: String,
  val artist: String,
  val album: String,
  val durationMs: Long,
  val positionMs: Long,
  val speed: Float,
  val playing: Boolean,
  /** False while expo-audio plays the narrator track: its AudioModule already holds audio focus. */
  val manageAudioFocus: Boolean
)

typealias CommandSink = (Map<String, Any?>) -> Unit

/**
 * Glue between the JS module and the foreground service.
 *
 * State flows JS -> service only; commands flow service -> JS only. A state push never emits a
 * command, so the notification can't feed back into itself.
 */
internal object SunoMediaSessionController {
  private const val TAG = "SunoMediaSession"

  private val mainHandler = Handler(Looper.getMainLooper())
  private var serviceRef: WeakReference<SunoMediaSessionService>? = null
  private var isStarting = false

  @Volatile
  var state: SessionState? = null
    private set

  @Volatile
  var commandSink: CommandSink? = null

  // The user swiped the card away: paused states still on their way from JS must not bring it
  // back. The next Play shows it again.
  private var dismissed = false

  fun update(context: Context, next: SessionState) {
    mainHandler.post {
      if (dismissed) {
        if (!next.playing) return@post
        dismissed = false
      }
      state = next
      val service = serviceRef?.get()
      if (service != null) {
        service.render()
        return@post
      }
      if (!isStarting) startService(context.applicationContext)
    }
  }

  fun stop() {
    mainHandler.post {
      dismissed = false
      state = null
      serviceRef?.get()?.shutdown()
    }
  }

  /** The paused card was swiped away: the story stops where it is (JS keeps its position). */
  fun dismissByUser() {
    mainHandler.post {
      dismissed = true
      state = null
      dispatch("stop", mapOf("reason" to "dismissed"))
      // Also drops the "resume after an interruption" focus hold, so the story stays paused.
      serviceRef?.get()?.shutdown()
    }
  }

  fun dispatch(action: String, extras: Map<String, Any?> = emptyMap()) {
    commandSink?.invoke(mapOf<String, Any?>("action" to action) + extras)
  }

  /** A command from outside the service (expo-audio's session, the home screen widget), in the
   * same order as the rest. */
  fun dispatchFromMain(action: String, extras: Map<String, Any?> = emptyMap()) {
    mainHandler.post { dispatch(action, extras) }
  }

  internal fun attach(service: SunoMediaSessionService) {
    serviceRef = WeakReference(service)
    isStarting = false
  }

  internal fun detach(service: SunoMediaSessionService) {
    if (serviceRef?.get() === service) serviceRef = null
    isStarting = false
  }

  /**
   * A home screen widget tap while no story card is up: the card starts now ("Starting story…"),
   * while Android still allows a foreground service for this tap, and JS fills it in once the
   * story plays. Called on the main thread, from the widget's receiver.
   */
  fun holdForWidget(context: Context) {
    if (state != null || serviceRef?.get() != null || isStarting) return
    startService(context.applicationContext, SunoMediaSessionService.ACTION_HOLD)
  }

  private fun startService(context: Context, action: String? = null) {
    val intent = Intent(context, SunoMediaSessionService::class.java).setAction(action)
    try {
      isStarting = true
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
    } catch (e: Exception) {
      // Android 12+ blocks foreground-service starts while the app is in the background.
      // Speech keeps playing; the card appears on the next state push from the foreground.
      isStarting = false
      Log.w(TAG, "Could not start the media session service", e)
    }
  }
}
