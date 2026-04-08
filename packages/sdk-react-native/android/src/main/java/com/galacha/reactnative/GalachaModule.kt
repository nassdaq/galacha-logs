package com.galacha.reactnative

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GalachaModule : Module() {

  override fun definition() = ModuleDefinition {
    Name("GalachaModule")

    Events("onScreenFrame")

    AsyncFunction("startScreenCapture") { _: Map<String, Any?> ->
      // Screen capture will be implemented in a future release
      // For now, event-based recording (touches, navigation, errors, network) works
    }

    AsyncFunction("stopScreenCapture") {
      // No-op for now
    }

    Function("setMaskViewTags") { _: List<Int> ->
      // No-op for now
    }

    Function("setPrivacyMode") { _: Boolean ->
      // No-op for now
    }
  }
}
