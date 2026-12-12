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

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WorkspacePlugin())
        bridge?.registerPluginInstance(AppUpdatesPlugin())
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if updateBanner == nil {
            updateBanner = AppUpdates.shared.mount(in: view)
            NotificationCenter.default.addObserver(self, selector: #selector(refreshUpdates),
                name: UIApplication.didBecomeActiveNotification, object: nil)
        }
        refreshUpdates()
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
    let pluginMethods = [CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)]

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
            guard let parent = self?.bridge?.viewController, parent.presentedViewController == nil else {
                call.reject("Could not open Vaenyx.")
                return
            }
            let workspace = WorkspaceController(origin: origin)
            workspace.modalPresentationStyle = .fullScreen
            parent.present(workspace, animated: true) { call.resolve() }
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
    private var observation: NSKeyValueObservation?
    private var failed = false
    private var updateBanner: UIView?
    private let background = UIColor(red: 28 / 255, green: 27 / 255, blue: 25 / 255, alpha: 1)
    private var chinese: Bool { Locale.preferredLanguages.first?.hasPrefix("zh") == true }

    init(origin: URL) {
        self.origin = origin
        let configuration = WKWebViewConfiguration()
        configuration.applicationNameForUserAgent = "VaenyxWorkspace/1"
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        browser = WKWebView(frame: .zero, configuration: configuration)
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { return nil }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = background
        let back = UIButton(type: .system)
        back.setImage(UIImage(systemName: "chevron.left"), for: .normal)
        back.accessibilityLabel = chinese ? "返回" : "Back"
        back.addTarget(self, action: #selector(goBack), for: .touchUpInside)
        let title = UILabel()
        title.text = "Vaenyx"
        title.textAlignment = .center
        title.font = .preferredFont(forTextStyle: .headline)
        retry.setImage(UIImage(systemName: "arrow.clockwise"), for: .normal)
        retry.accessibilityLabel = chinese ? "重试" : "Retry"
        retry.addTarget(self, action: #selector(loadWorkspace), for: .touchUpInside)
        let bar = UIStackView(arrangedSubviews: [back, title, retry])
        [back, retry].forEach { $0.widthAnchor.constraint(equalToConstant: 52).isActive = true }
        bar.heightAnchor.constraint(equalToConstant: 48).isActive = true
        bar.tintColor = .white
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
        let layout = UIStackView(arrangedSubviews: [bar, progress, content])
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
        title.textColor = .white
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

    @objc private func goBack() {
        if !failed && browser.canGoBack { browser.goBack() }
        else { dismiss(animated: true) }
    }

    @objc private func loadWorkspace() {
        failed = false
        retry.alpha = 0
        retry.isEnabled = false
        notice.isHidden = true
        browser.isHidden = false
        progress.progress = 0
        progress.alpha = 1
        if let current = browser.url, matchesOrigin(current) { browser.reload() }
        else { browser.load(URLRequest(url: origin)) }
    }

    private func showUnavailable() {
        failed = true
        retry.alpha = 1
        retry.isEnabled = true
        progress.alpha = 0
        browser.isHidden = true
        notice.text = chinese ? "无法打开 Vaenyx。请检查连接后重试。" : "Could not open Vaenyx. Check the connection and try again."
        notice.isHidden = false
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if matchesOrigin(url) {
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
