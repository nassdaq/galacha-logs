import ExpoModulesCore

public class GalachaModule: Module {
  private var screenCapture: ScreenCapture?

  public func definition() -> ModuleDefinition {
    Name("GalachaModule")

    Events("onScreenFrame")

    AsyncFunction("startScreenCapture") { (config: [String: Any]) in
      let fps = config["fps"] as? Double ?? 2.0
      let quality = config["quality"] as? Double ?? 0.65
      let scale = config["scale"] as? Double ?? 0.5
      let maskTextInputs = config["maskTextInputs"] as? Bool ?? true

      DispatchQueue.main.async { [weak self] in
        guard let self = self else { return }
        self.screenCapture = ScreenCapture(
          fps: fps,
          quality: quality,
          scale: scale,
          maskTextInputs: maskTextInputs
        ) { [weak self] frameData in
          self?.sendEvent("onScreenFrame", frameData)
        }
        self.screenCapture?.start()
      }
    }

    AsyncFunction("stopScreenCapture") {
      DispatchQueue.main.async { [weak self] in
        self?.screenCapture?.stop()
        self?.screenCapture = nil
      }
    }

    Function("setMaskViewTags") { (tags: [Int]) in
      screenCapture?.privacyMask.setMaskViewTags(tags)
    }

    Function("setPrivacyMode") { (enabled: Bool) in
      screenCapture?.setPrivacyMode(enabled)
    }
  }
}
