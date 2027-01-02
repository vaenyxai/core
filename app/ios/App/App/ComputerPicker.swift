import UIKit

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

/// This view is owned by the phone. Never inject the saved list into a remote web view.
@MainActor final class ComputerPicker: UIControl {
    private let list = UIStackView()
    private let scroll = UIScrollView()
    private let zh = Locale.preferredLanguages.first?.hasPrefix("zh") == true
    private let session: URLSession
    private var checks: [Task<Void, Never>] = []
    private var choose: ((String,String) -> Void)?
    private let ink = UIColor(red: 237/255, green: 233/255, blue: 226/255, alpha: 1)

    init(parent: UIView, current: String, computers: [[String:Any]],
         choose: @escaping (String,String) -> Void) {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.urlCache = nil
        config.timeoutIntervalForResource = 5
        session = URLSession(configuration: config, delegate: NoRedirects(), delegateQueue: nil)
        self.choose = choose
        super.init(frame: parent.bounds)
        autoresizingMask = [.flexibleWidth, .flexibleHeight]
        accessibilityViewIsModal = true
        addTarget(self, action: #selector(closeMenu), for: .touchUpInside)
        parent.addSubview(self)
        scroll.backgroundColor = UIColor(red: 33/255, green: 31/255, blue: 28/255, alpha: 1)
        scroll.layer.borderColor = ink.withAlphaComponent(0.2).cgColor
        scroll.layer.borderWidth = 1
        scroll.layer.cornerRadius = 16
        scroll.contentInsetAdjustmentBehavior = .never
        scroll.translatesAutoresizingMaskIntoConstraints = false
        addSubview(scroll)
        list.axis = .vertical
        list.translatesAutoresizingMaskIntoConstraints = false
        scroll.addSubview(list)
        let safe = safeAreaLayoutGuide
        let width = scroll.widthAnchor.constraint(equalToConstant: 320)
        let height = scroll.heightAnchor.constraint(equalTo: list.heightAnchor, constant: 8)
        width.priority = .defaultHigh
        height.priority = .defaultHigh
        let content = scroll.contentLayoutGuide
        NSLayoutConstraint.activate([
            scroll.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 10),
            scroll.topAnchor.constraint(equalTo: safe.topAnchor, constant: 56),
            scroll.trailingAnchor.constraint(lessThanOrEqualTo: safe.trailingAnchor, constant: -10),
            scroll.bottomAnchor.constraint(lessThanOrEqualTo: safe.bottomAnchor, constant: -8),
            width, height,
            list.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 4),
            list.topAnchor.constraint(equalTo: content.topAnchor, constant: 4),
            list.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -4),
            list.bottomAnchor.constraint(equalTo: content.bottomAnchor, constant: -4),
            list.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor, constant: -8)
        ])
        for item in computers {
            guard let address = item["origin"] as? String,
                  let name = item["name"] as? String, !name.isEmpty,
                  let url = URL(string: address), url.scheme == "https",
                  url.absoluteString == address,
                  address.range(of: #"\Ahttps://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.ts\.net(?::(?:8443|10000))?\z"#, options: .regularExpression) != nil else { continue }
            if address == current {
                let button = row(name + (zh ? "    ✓ 当前" : "    ✓ Current")) { [weak self] _ in self?.closeMenu() }
                button.setTitleColor(UIColor(red: 131/255, green: 213/255, blue: 183/255, alpha: 1), for: .normal)
                button.accessibilityTraits.insert(.selected)
                currentButton = button
            } else if item["core"] as? Bool == true {
                let button = row(name) { [weak self] button in
                    if button.tag == 1 { self?.finish("switch", address) }
                    else { self?.check(button, url: url, name: name) }
                }
                check(button, url: url, name: name)
            } else {
                _ = row(name) { [weak self] _ in self?.finish("switch", address) }
            }
        }
        _ = row(zh ? "＋ 添加电脑" : "+ Add Computer") { [weak self] _ in self?.finish("add") }
        _ = row(zh ? "连接设置" : "Connection Settings") { [weak self] _ in self?.finish("settings") }
        UIAccessibility.post(notification: .screenChanged, argument: list.arrangedSubviews.first)
    }

    private weak var currentButton: UIButton?

    func updateCurrent(_ name: String, address: String) {
        guard let url = URL(string: address), let host = url.host else { return }
        let label = name == "My Vaenyx" ? String(host.prefix { $0 != "." }) : name
        currentButton?.setTitle(label + (zh ? "    ✓ 当前" : "    ✓ Current") + "\n" + String(address.dropFirst(8)), for: .normal)
    }

    required init?(coder: NSCoder) { return nil }

    private func row(_ title: String, action: @escaping (UIButton) -> Void) -> UIButton {
        let button = UIButton(type: .custom)
        button.setTitle(title, for: .normal)
        button.setTitleColor(ink, for: .normal)
        button.setTitleColor(ink.withAlphaComponent(0.5), for: .highlighted)
        button.contentHorizontalAlignment = .leading
        button.titleLabel?.font = .preferredFont(forTextStyle: .body)
        button.titleLabel?.numberOfLines = 0
        button.contentEdgeInsets = UIEdgeInsets(top: 8, left: 15, bottom: 8, right: 15)
        button.heightAnchor.constraint(greaterThanOrEqualToConstant: 50).isActive = true
        button.addAction(UIAction { [weak button] _ in
            if let button { action(button) }
        }, for: .touchUpInside)
        list.addArrangedSubview(button)
        return button
    }

    private func check(_ button: UIButton, url: URL, name: String) {
        button.isEnabled = false
        button.setTitle(name + (zh ? "    检查中…" : "    Checking…"), for: .normal)
        let client = session
        checks.append(Task { [weak self, weak button] in
            let online = await Self.available(client, url)
            guard !Task.isCancelled, let self, let button else { return }
            button.isEnabled = true
            button.tag = online ? 1 : 0
            button.setTitle(name + (online ? (self.zh ? "    在线" : "    Online") :
                (self.zh ? "    离线 · 重试" : "    Offline · Retry")), for: .normal)
        })
    }

    private static func available(_ client: URLSession, _ url: URL) async -> Bool {
        let target = url.appendingPathComponent("v1/companion")
        do {
            let (bytes, response) = try await client.bytes(from: target)
            guard response.url == target, (response as? HTTPURLResponse)?.statusCode == 200 else { return false }
            var data = Data()
            for try await byte in bytes {
                if data.count == 4096 { return false }
                data.append(byte)
            }
            guard let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  obj["product"] as? String == "Vaenyx", obj["edition"] as? String == "core",
                  let version = obj["version"] as? String else { return false }
            return version.range(of: #"\A[0-9]+(?:\.[0-9]+){3}(?:-dev)?\z"#, options: .regularExpression) != nil
        } catch { return false }
    }

    private func finish(_ action: String, _ address: String = "") {
        let done = choose
        closeMenu()
        done?(action, address)
    }

    override func accessibilityPerformEscape() -> Bool { closeMenu(); return true }

    @objc func closeMenu() {
        choose = nil
        checks.forEach { $0.cancel() }
        session.invalidateAndCancel()
        removeFromSuperview()
    }
}
