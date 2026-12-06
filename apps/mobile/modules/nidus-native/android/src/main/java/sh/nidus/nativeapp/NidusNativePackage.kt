package sh.nidus.nativeapp

import android.app.Activity
import android.content.Context
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import kotlin.math.min

/**
 * Phones stay portrait; tablets (smallest side 600 dp or more) and foldables (a hinge sensor)
 * turn freely. Android 16 ignores the lock on large screens anyway.
 */
class NidusNativePackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context?): List<ReactActivityLifecycleListener> =
    listOf(OrientationLifecycleListener())
}

private class OrientationLifecycleListener : ReactActivityLifecycleListener {
  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
    activity.requestedOrientation =
      if (isFoldable(activity) || isTablet(activity)) ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
      else ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
  }

  private fun isFoldable(activity: Activity): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
      activity.packageManager.hasSystemFeature(PackageManager.FEATURE_SENSOR_HINGE_ANGLE)

  /** The whole display, not the window, so a tablet in split screen still counts. */
  private fun isTablet(activity: Activity): Boolean {
    val density = activity.resources.displayMetrics.density
    val smallestDp =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val bounds = activity.windowManager.maximumWindowMetrics.bounds
        min(bounds.width(), bounds.height()) / density
      } else {
        activity.resources.configuration.smallestScreenWidthDp.toFloat()
      }
    return smallestDp >= 600f
  }
}
