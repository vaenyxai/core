import SwiftUI
import Capacitor
import WebKit

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        CompanionController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

@MainActor
enum CameraLink {
    fileprivate static weak var shell: CompanionController?
    private static var pending: String?
    fileprivate static var confirmed: String?

    static func receive(_ url: URL) {
        let prefix = "vaenyx://add/"
        let raw = url.absoluteString
        guard raw.hasPrefix(prefix) else { return }
        let origin = "https://" + String(raw.dropFirst(prefix.count))
        let label = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
        let pattern = "\\Ahttps://\(label)\\.\(label)\\.ts\\.net(?::10000)?\\z"
        guard origin.range(of: pattern, options: .regularExpression) != nil else { return }
        pending = String(origin)
        show()
    }

    static func show() {
        guard let shell, let origin = pending else { return }
        let host = shell.presentedViewController ?? shell
        guard host.viewIfLoaded?.window != nil, host.presentedViewController == nil,
              host === shell || host is WorkspaceController else { return }
        pending = nil
        let zh = Locale.preferredLanguages.first?.hasPrefix("zh") == true
        let alert = UIAlertController(title: zh ? "添加或切换电脑？" : "Add or switch computer?",
            message: origin + "\n\n" + (zh ? "请核对电脑上的地址。原连接将保留。" :
                "Match this address to your computer. Existing connections stay saved."), preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: zh ? "取消" : "Cancel", style: .cancel))
        alert.addAction(UIAlertAction(title: zh ? "连接" : "Connect", style: .default) { _ in
            confirmed = origin
            if let workspace = host as? WorkspaceController {
                workspace.manageConnection()
            } else {
                shell.bridge?.triggerWindowJSEvent(eventName: "vaenyx-camera")
            }
        })
        host.present(alert, animated: true)
    }
}

private final class CompanionController: CAPBridgeViewController {
    private var updateBanner: UIView?
    private var pendingWorkspace: (() -> Void)?
    private var appeared = false

    override func capacitorDidLoad() {
        CameraLink.shell = self
        bridge?.registerPluginInstance(WorkspacePlugin())
        bridge?.registerPluginInstance(AppUpdatesPlugin())
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        appeared = true
        CameraLink.show()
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
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeCameraLink", returnType: CAPPluginReturnPromise)
    ]

    @objc func takeCameraLink(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let origin = CameraLink.confirmed
            CameraLink.confirmed = nil
            if let origin { call.resolve(["origin": origin]) }
            else { call.resolve() }
        }
    }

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
                ) { theme, action, target, computerName in
                    call.resolve(["manageConnection": true, "theme": theme ?? "",
                                  "pickerAction": action, "target": target, "computerName": computerName])
                }
                workspace.computers = call.getArray("computers", [String:Any].self) ?? []
                workspace.activeAddress = address
                workspace.modalPresentationStyle = .fullScreen
                parent.present(workspace, animated: true)
            }
        }
    }
}

/// The remote page uses its own WKWebView, without the Capacitor bridge.
private final class WorkspaceController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let origin: URL
    private let browser: WKWebView
    private let progress = UIProgressView()
    private let notice = UILabel()
    private let retry = UIButton(type: .system)
    private let connectionSettings = UIButton(type: .system)
    private let hasConnectionMenu: Bool
    private let onConnectionSettings: (String?, String, String, String) -> Void
    var computers: [[String:Any]] = []
    var activeAddress = ""
    private weak var picker: ComputerPicker?
    private var computerName = ""
    private var observation: NSKeyValueObservation?
    private var failed = false
    private var updateBanner: UIView?
    private let background = UIColor(red: 28 / 255, green: 27 / 255, blue: 25 / 255, alpha: 1)
    private var chinese: Bool { Locale.preferredLanguages.first?.hasPrefix("zh") == true }

    init(origin: URL, hasConnectionMenu: Bool, onConnectionSettings: @escaping (String?, String, String, String) -> Void) {
        self.origin = origin
        self.hasConnectionMenu = hasConnectionMenu
        self.onConnectionSettings = onConnectionSettings
        let configuration = WKWebViewConfiguration()
        configuration.applicationNameForUserAgent = "VaenyxWorkspace/2 VaenyxThemes/1"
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
        picker?.closeMenu()
        browser.setMicrophoneCaptureState(.none, completionHandler: nil)
    }

    @objc fileprivate func manageConnection() {
        finishConnection(theme: nil)
    }

    fileprivate func showComputers(theme: String?) {
        guard picker == nil, !isBeingDismissed, viewIfLoaded?.window != nil else { return }
        picker = ComputerPicker(parent: view, current: activeAddress, computers: computers) {
            [weak self] action, target in
            self?.finishConnection(theme: theme, action: action, target: target)
        }
        // No credentials or list cross this boundary. Old PCs only have header text.
        guard let page = browser.url, matchesOrigin(page), !failed else { return }
        browser.evaluateJavaScript(#"(()=>{const b=document.querySelector('.app-shell .pc-trigger b');if(!b)return '';const n=(b.dataset.pcName??b.textContent).trim();return n.length<=100&&!/[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/.test(n)?n:''})()"#) { [weak self, weak menu = self.picker] result, _ in
            guard let self, let menu, self.picker === menu, menu.superview != nil,
                  let page = self.browser.url, self.matchesOrigin(page), !self.failed,
                  let name = result as? String, !name.isEmpty, name.utf16.count <= 100 else { return }
            self.computerName = name
            menu.updateCurrent(name, address: self.activeAddress)
        }
    }

    private func finishConnection(theme: String?, action: String = "settings", target: String = "") {
        guard !isBeingDismissed else { return }
        let done = onConnectionSettings
        let name = computerName
        dismiss(animated: action != "switch") { done(theme, action, target, name) }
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

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if matchesOrigin(url) {
            let query = url.query ?? ""
            let prefix = "phone-connection=1&theme="
            if url.path == "/", (query == "phone-connection=1" || query.hasPrefix(prefix)), url.fragment == nil {
                decisionHandler(.cancel)
                guard action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
                      action.targetFrame?.isMainFrame == true else { return }
                if query == "phone-connection=1" { showComputers(theme: nil); return }
                let theme = String(query.dropFirst(prefix.count))
                if (1...20).contains(theme.utf8.count), theme.utf8.allSatisfy({ (97...122).contains($0) }) {
                    showComputers(theme: theme)
                }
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
