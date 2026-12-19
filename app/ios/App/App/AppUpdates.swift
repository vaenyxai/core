import Capacitor
import StoreKit
import UIKit

@MainActor final class AppUpdates {
    static let shared = AppUpdates()
    private var lookup: Task<URL?, Never>?
    private var checkedAt: TimeInterval = -.infinity
    private var release: Listing?
    private var storeURL: URL?
    private let snoozeKey = "mobile_update_later"
    private var chinese: Bool { Locale.preferredLanguages.first?.hasPrefix("zh") == true }

    private struct Lookup: Decodable { let results: [Listing] }
    private struct Listing: Decodable {
        let bundleId: String
        let trackId: UInt64
        let version: String
        let minimumOsVersion: String
    }

    private func versionParts(_ version: String) -> [Int]? {
        let fields = version.split(separator: ".", omittingEmptySubsequences: false)
        let parts = fields.compactMap { Int($0) }
        guard parts.count == fields.count, (1...3).contains(parts.count),
              parts.allSatisfy({ $0 >= 0 }) else { return nil }
        return parts + Array(repeating: 0, count: 3 - parts.count)
    }

    private func fetchListing() async -> URL? {
        guard let bundleID = Bundle.main.bundleIdentifier,
              let currentVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
              let installed = versionParts(currentVersion) else { return nil }
        // TestFlight owns beta eligibility, notifications and automatic installation.
        if Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt" {
            return URL(string: "https://testflight.apple.com/")
        }
        guard let result = try? await AppTransaction.shared, case .verified(let purchase) = result,
              purchase.bundleID == bundleID else { return nil }
        if purchase.environment == .sandbox {
            return URL(string: "https://testflight.apple.com/")
        }
        guard purchase.environment == .production, let id = purchase.appID, id > 0 else { return nil }
        guard let directURL = URL(string: "https://apps.apple.com/app/id\(id)") else { return nil }
        guard let storefront = await Storefront.current else { return directURL }
        // Foundation canonicalizes ISO country codes. If it cannot map this
        // storefront to alpha-2, keep the manual entry and skip the prompt.
        let region = Locale(identifier: Locale.canonicalIdentifier(from: "en_\(storefront.countryCode)"))
            .region?.identifier.lowercased()
        guard let country = region, country.range(of: "\\A[a-z]{2}\\z", options: .regularExpression) != nil else {
            return directURL
        }
        var lookup = URLComponents()
        lookup.scheme = "https"
        lookup.host = "itunes.apple.com"
        lookup.path = "/lookup"
        lookup.queryItems = [
            URLQueryItem(name: "id", value: String(id)),
            URLQueryItem(name: "country", value: country)
        ]
        guard let url = lookup.url else { return directURL }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 5)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let session = URLSession(configuration: .ephemeral)
        defer { session.finishTasksAndInvalidate() }
        let response = try? await session.data(for: request)
        let system = ProcessInfo.processInfo.operatingSystemVersion
        let platform = [system.majorVersion, system.minorVersion, system.patchVersion]
        guard let (data, httpResponse) = response, data.count <= 256_000,
              let http = httpResponse as? HTTPURLResponse, http.statusCode == 200,
              http.url?.scheme == "https", http.url?.host == "itunes.apple.com",
              let listing = try? JSONDecoder().decode(Lookup.self, from: data),
              let item = listing.results.first(where: { $0.trackId == id && $0.bundleId == bundleID }),
              let minimum = versionParts(item.minimumOsVersion),
              !platform.lexicographicallyPrecedes(minimum),
              let available = versionParts(item.version),
              installed.lexicographicallyPrecedes(available) else { return directURL }
        release = item
        return directURL
    }

    func check() async -> URL? {
        if let lookup {
            let address = await lookup.value
            storeURL = address
            return address
        }
        let now = ProcessInfo.processInfo.systemUptime
        if now - checkedAt < 60 { return storeURL }
        checkedAt = now
        release = nil
        let request = Task { await self.fetchListing() }
        lookup = request
        let address = await request.value
        storeURL = address
        lookup = nil
        return storeURL
    }

    func mount(in content: UIView, layout: UIStackView? = nil) -> UIView {
        let banner = UpdateBanner(title: chinese ? "有新版本" : "A new version is available",
            now: chinese ? "更新" : "Update", later: chinese ? "稍后" : "Later")
        if let layout {
            layout.addArrangedSubview(banner)
        } else {
            content.addSubview(banner)
            banner.translatesAutoresizingMaskIntoConstraints = false
            NSLayoutConstraint.activate([
                banner.leadingAnchor.constraint(equalTo: content.safeAreaLayoutGuide.leadingAnchor),
                banner.trailingAnchor.constraint(equalTo: content.safeAreaLayoutGuide.trailingAnchor),
                banner.bottomAnchor.constraint(equalTo: content.keyboardLayoutGuide.topAnchor)
            ])
        }
        banner.onUpdate = { [weak self] in
            if let url = self?.storeURL { UIApplication.shared.open(url) }
        }
        banner.onLater = { [weak self, weak banner] in
            guard let self, let version = self.release?.version else { return }
            UserDefaults.standard.set(["version": version, "date": Date()], forKey: self.snoozeKey)
            banner?.isHidden = true
        }
        return banner
    }

    func present(in banner: UIView) {
        Task { [weak banner] in
            _ = await check()
            guard let banner else { return }
            let snooze = UserDefaults.standard.dictionary(forKey: snoozeKey)
            let date = snooze?["date"] as? Date ?? .distantPast
            let elapsed = Date().timeIntervalSince(date)
            let deferred = (snooze?["version"] as? String) == release?.version &&
                elapsed >= 0 && elapsed < 24 * 60 * 60
            banner.isHidden = release == nil || deferred
        }
    }
}

@objc(VaenyxAppUpdatesPlugin)
final class AppUpdatesPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "VaenyxAppUpdates"
    let jsName = "VaenyxAppUpdates"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "openStore", returnType: CAPPluginReturnPromise)]

    @objc func openStore(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let url = await AppUpdates.shared.check() else {
                call.reject("No App Store or TestFlight page is available.")
                return
            }
            UIApplication.shared.open(url, options: [:]) { opened in
                if opened { call.resolve() }
                else { call.reject("Could not open the update page.") }
            }
        }
    }
}

@MainActor private final class UpdateBanner: UIView {
    var onUpdate: (() -> Void)?
    var onLater: (() -> Void)?

    init(title: String, now: String, later: String) {
        super.init(frame: .zero)
        backgroundColor = UIColor(red: 0.19, green: 0.16, blue: 0.15, alpha: 1)
        isHidden = true
        let message = UILabel()
        message.text = title
        message.textColor = UIColor(red: 1, green: 0.95, blue: 0.92, alpha: 1)
        message.font = .preferredFont(forTextStyle: .headline)
        message.adjustsFontForContentSizeCategory = true
        message.numberOfLines = 0
        let update = UIButton(type: .system)
        update.setTitle(now, for: .normal)
        update.tintColor = UIColor(red: 0.93, green: 0.67, blue: 0.60, alpha: 1)
        update.addTarget(self, action: #selector(updateTapped), for: .touchUpInside)
        let dismiss = UIButton(type: .system)
        dismiss.setTitle(later, for: .normal)
        dismiss.tintColor = .white
        dismiss.addTarget(self, action: #selector(laterTapped), for: .touchUpInside)
        [update, dismiss].forEach {
            $0.heightAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
            $0.widthAnchor.constraint(greaterThanOrEqualToConstant: 64).isActive = true
        }
        let buttons = UIStackView(arrangedSubviews: [dismiss, update])
        buttons.spacing = 12
        let stack = UIStackView(arrangedSubviews: [message, buttons])
        stack.axis = .vertical
        stack.spacing = 2
        stack.alignment = .trailing
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: topAnchor, constant: 8),
            stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 16),
            stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -16),
            stack.bottomAnchor.constraint(equalTo: bottomAnchor)
        ])
    }

    required init?(coder: NSCoder) { return nil }
    @objc private func updateTapped() { onUpdate?() }
    @objc private func laterTapped() { onLater?() }
}
