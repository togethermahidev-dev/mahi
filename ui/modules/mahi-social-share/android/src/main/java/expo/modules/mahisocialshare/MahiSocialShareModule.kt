package expo.modules.mahisocialshare

import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Invites straight to Instagram (switch `social-invites`, decision #252).
 *
 * Android: a share aimed at Instagram alone, so Instagram's own "send to" chat picker opens with
 * the invite already written. Needs Instagram in the manifest's <queries> (../../app.plugin.js) so
 * the phone says whether it's there. The story composer is the iPhone's way in, not this one.
 */
class MahiSocialShareModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MahiSocialShare")

    // False when Instagram isn't on the phone.
    AsyncFunction("shareInstagramDirect") { text: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val activity = appContext.currentActivity
      val intent = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
        setPackage(INSTAGRAM)
        if (activity == null) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      if (intent.resolveActivity(context.packageManager) == null) return@AsyncFunction false
      (activity ?: context).startActivity(intent)
      true
    }

    // The iPhone's way in; never taken on Android.
    AsyncFunction("shareInstagramStory") { _: String, _: String, _: Map<String, Any?> ->
      false
    }
  }

  companion object {
    const val INSTAGRAM = "com.instagram.android"
  }
}
