import UIKit
import WebKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        let controller = CAPBridgeViewController()
        window?.rootViewController = controller
        controller.loadViewIfNeeded()
        controller.bridge?.registerPluginInstance(SyncWindowPlugin())
        controller.webView?.allowsBackForwardNavigationGestures = true
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    // Keep learner records out of the app switcher snapshot.
    private let cover = UIView()

    func sceneWillResignActive(_ scene: UIScene) {
        guard let window = window else { return }
        cover.frame = window.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = .systemBackground
        window.addSubview(cover)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        cover.removeFromSuperview()
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

// Give an in-flight upload a short grace period. iOS controls the actual
// budget. The journal must remain recoverable even if this is never granted.
@objc(SyncWindowPlugin)
public class SyncWindowPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SyncWindowPlugin"
    public let jsName = "SyncWindow"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "beginSync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endSync", returnType: CAPPluginReturnPromise)
    ]
    private var task: UIBackgroundTaskIdentifier = .invalid

    @objc func beginSync(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.finish()
            self.task = UIApplication.shared.beginBackgroundTask(withName: "LearnScope upload") { [weak self] in
                self?.finish()
            }
            call.resolve()
        }
    }

    @objc func endSync(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.finish()
            call.resolve()
        }
    }

    private func finish() {
        if task != .invalid {
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }
    }
}
