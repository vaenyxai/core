import AuthenticationServices
import SwiftUI
import Capacitor
import WebKit

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        CompanionController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

private final class CompanionController: CAPBridgeViewController {
    private var updateBanner: UIView?
    private var pendingWorkspace: (() -> Void)?
    private var appeared = false

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WorkspacePlugin())
        bridge?.registerPluginInstance(AppUpdatesPlugin())
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        appeared = true
        if updateBanner == nil {
            updateBanner = AppUpdates.shared.mount(in: view)
            NotificationCenter.default.addObserver(self, selector: #selector(refreshUpdates),
                name: UIApplication.didBecomeActiveNotification, object: nil)
        }
        refreshUpdates()
        let open = pendingWorkspace
        pendingWorkspace = nil
        open?()
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        appeared = false
    }

    func openWorkspaceWhenVisible(_ open: @escaping () -> Void) {
        if appeared { open() }
        else { pendingWorkspace = open }
    }

    @objc private func refreshUpdates() {
        if presentedViewController == nil, let updateBanner {
            AppUpdates.shared.present(in: updateBanner)
        }
    }
}

@objc(VaenyxWorkspacePlugin)
final class WorkspacePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "VaenyxWorkspace"
    let jsName = "VaenyxWorkspace"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)]

    @objc func open(_ call: CAPPluginCall) {
        let label = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
        let pattern = "\\Ahttps://\(label)\\.\(label)\\.ts\\.net(?::(?:8443|10000))?\\z"
        guard let address = call.getString("origin"),
              address.range(of: pattern, options: .regularExpression) != nil,
              let origin = URL(string: address) else {
            call.reject("Invalid Vaenyx address.")
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let parent = self?.bridge?.viewController as? CompanionController else {
                call.reject("Could not open Vaenyx.")
                return
            }
            parent.openWorkspaceWhenVisible { [weak parent] in
                guard let parent, parent.presentedViewController == nil else {
                    call.reject("Could not open Vaenyx.")
                    return
                }
                let workspace = WorkspaceController(
                    origin: origin, hasConnectionMenu: call.getBool("connectionMenu") == true
                ) {
                    call.resolve(["manageConnection": true])
                }
                workspace.modalPresentationStyle = .fullScreen
                parent.present(workspace, animated: true)
            }
        }
    }
}

/// The remote page uses its own WKWebView, without the Capacitor bridge.
private final class WorkspaceController: UIViewController, WKNavigationDelegate, WKUIDelegate,
    ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private let origin: URL
    private let browser: WKWebView
    private let progress = UIProgressView()
    private let notice = UILabel()
    private let retry = UIButton(type: .system)
    private let connectionSettings = UIButton(type: .system)
    private let hasConnectionMenu: Bool
    private let onConnectionSettings: () -> Void
    private var observation: NSKeyValueObservation?
    private var appleAuthorization: ASAuthorizationController?
    private var appleState: (state: String, localState: String)?
    private var startingAppleLogin = false
    private var failed = false
    private var updateBanner: UIView?
    private let background = UIColor(red: 28 / 255, green: 27 / 255, blue: 25 / 255, alpha: 1)
    private var chinese: Bool { Locale.preferredLanguages.first?.hasPrefix("zh") == true }

    init(origin: URL, hasConnectionMenu: Bool, onConnectionSettings: @escaping () -> Void) {
        self.origin = origin
        self.hasConnectionMenu = hasConnectionMenu
        self.onConnectionSettings = onConnectionSettings
        let configuration = WKWebViewConfiguration()
        configuration.applicationNameForUserAgent = "VaenyxWorkspace/2"
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        browser = WKWebView(frame: .zero, configuration: configuration)
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { return nil }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = background
        retry.setTitle(chinese ? "重试" : "Retry", for: .normal)
        retry.addTarget(self, action: #selector(loadWorkspace), for: .touchUpInside)
        connectionSettings.setTitle(chinese ? "连接设置" : "Connection Settings", for: .normal)
        connectionSettings.addTarget(self, action: #selector(manageConnection), for: .touchUpInside)
        [retry, connectionSettings].forEach {
            $0.tintColor = .white
            let minimumHeight = $0.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)
            minimumHeight.priority = .defaultHigh
            minimumHeight.isActive = true
        }
        progress.tintColor = UIColor(red: 0.93, green: 0.67, blue: 0.60, alpha: 1)
        progress.heightAnchor.constraint(equalToConstant: 2).isActive = true
        notice.textAlignment = .center
        notice.numberOfLines = 0
        notice.font = .preferredFont(forTextStyle: .body)
        browser.isOpaque = false
        browser.backgroundColor = background
        browser.navigationDelegate = self
        browser.uiDelegate = self
        let content = UIView()
        let layout = UIStackView(arrangedSubviews: [progress, content, retry, connectionSettings])
        layout.axis = .vertical
        layout.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(layout)
        updateBanner = AppUpdates.shared.mount(in: view, layout: layout)
        NotificationCenter.default.addObserver(self, selector: #selector(refreshUpdates),
            name: UIApplication.didBecomeActiveNotification, object: nil)
        browser.translatesAutoresizingMaskIntoConstraints = false
        notice.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(browser)
        content.addSubview(notice)
        let safeArea = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            layout.leadingAnchor.constraint(equalTo: safeArea.leadingAnchor),
            layout.trailingAnchor.constraint(equalTo: safeArea.trailingAnchor),
            layout.topAnchor.constraint(equalTo: safeArea.topAnchor),
            layout.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
            browser.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            browser.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            browser.topAnchor.constraint(equalTo: content.topAnchor),
            browser.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            notice.centerYAnchor.constraint(equalTo: content.centerYAnchor),
            notice.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 22),
            notice.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -22)
        ])
        notice.textColor = .white
        observation = browser.observe(\.estimatedProgress, options: [.new]) { [weak self] browser, _ in
            guard let self = self, !self.failed else { return }
            self.progress.setProgress(Float(browser.estimatedProgress), animated: true)
            self.progress.alpha = browser.estimatedProgress < 1 ? 1 : 0
        }
        loadWorkspace()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        refreshUpdates()
    }

    @objc private func refreshUpdates() {
        if let updateBanner { AppUpdates.shared.present(in: updateBanner) }
    }

    private func matchesOrigin(_ url: URL) -> Bool {
        url.scheme == "https" && url.host == origin.host &&
            (url.port ?? 443) == (origin.port ?? 443) && url.user == nil && url.password == nil
    }

    // File uploads use the system picker. Only live audio capture is needed.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor source: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let port = source.port == 0 ? 443 : source.port
        guard webView === browser, type == .microphone, frame.isMainFrame,
              source.protocol == "https", source.host == origin.host, port == (origin.port ?? 443),
              let page = webView.url, matchesOrigin(page), !failed,
              viewIfLoaded?.window != nil, UIApplication.shared.applicationState == .active else {
            decisionHandler(.deny)
            return
        }
        decisionHandler(.prompt)
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        browser.setMicrophoneCaptureState(.none, completionHandler: nil)
    }

    @objc private func manageConnection() {
        guard !isBeingDismissed else { return }
        dismiss(animated: true, completion: onConnectionSettings)
    }

    @objc private func loadWorkspace() {
        failed = false
        retry.isHidden = true
        connectionSettings.isHidden = hasConnectionMenu
        notice.isHidden = true
        browser.isHidden = false
        progress.progress = 0
        progress.alpha = 1
        if let current = browser.url, matchesOrigin(current) { browser.reload() }
        else { browser.load(URLRequest(url: origin)) }
    }

    private func showUnavailable() {
        failed = true
        retry.isHidden = false
        connectionSettings.isHidden = false
        progress.alpha = 0
        browser.isHidden = true
        notice.text = chinese ? "无法打开 Vaenyx。请检查连接后重试。" : "Could not open Vaenyx. Check the connection and try again."
        notice.isHidden = false
    }

    private func appleStatus(_ result: String) {
        guard let current = browser.url, matchesOrigin(current) else { return }
        if result == "linked" {
            browser.reload()
        } else {
            Task { @MainActor in
                _ = try? await browser.callAsyncJavaScript("""
                    window.dispatchEvent(new CustomEvent("vaenyx-community-apple-sign-in", {detail: result}));
                    """, arguments: ["result": result], in: nil, contentWorld: .page)
            }
        }
    }

    private func signInToCommunity() {
        guard appleAuthorization == nil, !startingAppleLogin, viewIfLoaded?.window != nil else { return }
        startingAppleLogin = true
        Task { @MainActor in
            defer { startingAppleLogin = false }
            do {
                let result = try await browser.callAsyncJavaScript("""
                    const response = await fetch("/v1/publish-auth/apple/start", {
                        method: "POST", headers: {"Content-Type":"application/json"}, body: "{}",
                        redirect: "error",
                    });
                    if (!response.ok) throw Error("Apple sign-in unavailable");
                    return response.json();
                    """, arguments: [:], in: nil, contentWorld: .page)
                guard let values = result as? [String: String],
                      let state = values["state"], let localState = values["localState"],
                      let current = browser.url, matchesOrigin(current), viewIfLoaded?.window != nil else {
                    appleStatus("failed")
                    return
                }
                appleState = (state, localState)
                let request = ASAuthorizationAppleIDProvider().createRequest()
                request.requestedScopes = [.email]
                request.nonce = state
                let controller = ASAuthorizationController(authorizationRequests: [request])
                controller.delegate = self
                controller.presentationContextProvider = self
                appleAuthorization = controller
                controller.performRequests()
            } catch {
                appleStatus("failed")
            }
        }
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        view.window ?? ASPresentationAnchor()
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        appleAuthorization = nil
        appleState = nil
        let cancelled = (error as? ASAuthorizationError)?.code == .canceled
        appleStatus(cancelled ? "cancelled" : "failed")
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        let state = appleState
        appleState = nil
        appleAuthorization = nil
        guard let state, let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let bytes = credential.authorizationCode, let code = String(data: bytes, encoding: .utf8),
              let current = browser.url, matchesOrigin(current), viewIfLoaded?.window != nil else {
            appleStatus("failed")
            return
        }
        Task { @MainActor in
            do {
                let success = try await browser.callAsyncJavaScript("""
                    const response = await fetch("/v1/publish-auth/apple/finish", {
                        method: "POST", headers: {"Content-Type":"application/json"},
                        body: JSON.stringify({code, state, localState}), redirect: "error",
                    });
                    return response.ok;
                    """, arguments: ["code": code, "state": state.state, "localState": state.localState],
                    in: nil, contentWorld: .page)
                appleStatus((success as? Bool == true) ? "linked" : "failed")
            } catch {
                appleStatus("failed")
            }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if matchesOrigin(url) {
            if url.path == "/", url.query == "community-apple-sign-in=1", url.fragment == nil {
                decisionHandler(.cancel)
                if action.sourceFrame.isMainFrame, action.targetFrame?.isMainFrame == true { signInToCommunity() }
                return
            }
            if url.path == "/", url.query == "phone-connection=1", url.fragment == nil {
                decisionHandler(.cancel)
                if action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
                   action.targetFrame?.isMainFrame == true { manageConnection() }
                return
            }
            if action.targetFrame == nil {
                decisionHandler(.cancel)
                if action.navigationType == .linkActivated { webView.load(action.request) }
            } else {
                decisionHandler(.allow)
            }
        } else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
               action.targetFrame?.isMainFrame != false, url.scheme == "https", url.host != nil,
               url.user == nil, url.password == nil {
                UIApplication.shared.open(url)
            }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard let url = response.response.url, matchesOrigin(url) else {
            decisionHandler(.cancel)
            return
        }
        if response.isForMainFrame, let http = response.response as? HTTPURLResponse, http.statusCode >= 400 {
            decisionHandler(.cancel)
            showUnavailable()
        } else {
            decisionHandler(.allow)
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showUnavailable() }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showUnavailable() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { showUnavailable() }
}
