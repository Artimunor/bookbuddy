import CoreLocation
import ExpoModulesCore

public final class PlanNearbyTripSessionModule: Module {
  // Untyped because the class exists only from iOS 17. The session ends when nothing holds it.
  private var session: Any?

  public func definition() -> ModuleDefinition {
    Name("PlanNearbyTripSession")

    Constant("supported") { () -> Bool in
      if #available(iOS 17.0, *) { return true }
      return false
    }

    // iOS honours a session only if it begins while the app is on screen.
    AsyncFunction("begin") {
      guard #available(iOS 17.0, *), self.session == nil else { return }
      self.session = CLBackgroundActivitySession()
    }.runOnQueue(.main)

    AsyncFunction("end") {
      self.endSession()
    }.runOnQueue(.main)

    OnDestroy {
      DispatchQueue.main.async { self.endSession() }
    }
  }

  private func endSession() {
    if #available(iOS 17.0, *) { (session as? CLBackgroundActivitySession)?.invalidate() }
    session = nil
  }
}
