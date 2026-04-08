package com.galacha.reactnative

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GalachaModule : Module() {
  private var screenCapture: ScreenCapture? = null

  override fun definition() = ModuleDefinition {
    Name("GalachaModule")

    Events("onScreenFrame")

    AsyncFunction("startScreenCapture") { config: Map<String, Any?> ->
      val fps = (config["fps"] as? Number)?.toDouble() ?: 2.0
      val quality = (config["quality"] as? Number)?.toInt() ?: 65
      val scale = (config["scale"] as? Number)?.toFloat() ?: 0.5f
      val maskTextInputs = config["maskTextInputs"] as? Boolean ?: true

      val activity = appContext.currentActivity ?: return@AsyncFunction

      activity.runOnUiThread {
        screenCapture = ScreenCapture(
          activity = activity,
          fps = fps,
          quality = quality,
          scale = scale,
          maskTextInputs = maskTextInputs,
          onFrame = { frameData -> sendEvent("onScreenFrame", frameData) }
        )
        screenCapture?.start()
      }
    }

    AsyncFunction("stopScreenCapture") {
      appContext.currentActivity?.runOnUiThread {
        screenCapture?.stop()
        screenCapture = null
      }
    }

    Function("setMaskViewTags") { tags: List<Int> ->
      screenCapture?.privacyMask?.setMaskViewTags(tags.toSet())
    }

    Function("setPrivacyMode") { enabled: Boolean ->
      screenCapture?.setPrivacyMode(enabled)
    }
  }
}
