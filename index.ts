// App entry: Expo Router as before, plus the Android home screen widget's background tasks, which
// must be registered before anything runs (Android may start them with the app closed).
import 'expo-router/entry';
import { loadAndroidWidget } from './src/widget/androidWidget';
import { widgetTaskHandler } from './src/widget/widgetTaskHandler';
import { registerWidgetPlaybackTask } from './src/widget/widgetPlayer';
// Home → 🔔 login alerts as Android notifications: its background task is defined here, at start,
// so Android can run it with Suno closed (an APK without the module simply skips it).
import './src/services/loginAlertNotifier';

// iOS, web, or a build without the widget: nothing to register.
const widgets = loadAndroidWidget();
if (widgets) {
  widgets.registerWidgetTaskHandler(widgetTaskHandler);
  // Keeps JS running while the widget plays a story with Suno closed.
  registerWidgetPlaybackTask();
}
