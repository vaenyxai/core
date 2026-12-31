// Only compiled in a temporary copy of the Debug simulator app.
#if DEBUG && targetEnvironment(simulator)
@MainActor private enum SimulatorDriver {
    private enum Failure: Error { case timeout, invalidFixture }
    private static var started = false
    private static var stage = "connection"
    private static var documents: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    }

    static func launch(_ controller: CompanionController) {
        guard !started else { return }
        started = true
        Task { @MainActor in
            do {
                try await run(controller)
                try mark("finished")
            } catch {
                try? mark("failed")
            }
        }
    }

    private static func mark(_ name: String) throws {
        try stage.write(to: documents.appendingPathComponent(name), atomically: true, encoding: .utf8)
    }

    private static func wait(_ label: String, _ check: () async throws -> Bool) async throws {
        stage = label
        for _ in 0..<90 {
            if try await check() { return }
            try await Task.sleep(nanoseconds: 400_000_000)
        }
        throw Failure.timeout
    }

    private static func capture(_ name: String) async throws {
        stage = name
        try await Task.sleep(nanoseconds: 1_000_000_000)
        try mark(name)
        // simctl can need over a minute for the first frame on a cold Mac.
        // Keep this screen in front until the host confirms it has the PNG.
        for _ in 0..<600 {
            if FileManager.default.fileExists(atPath: documents.appendingPathComponent(name + ".ack").path) {
                return
            }
            try await Task.sleep(nanoseconds: 500_000_000)
        }
        throw Failure.timeout
    }

    private static func run(_ controller: CompanionController) async throws {
        guard let password = ProcessInfo.processInfo.environment["VAENYX_TEST_PASSWORD"],
              password.range(of: "^[0-9a-f]{44}$", options: .regularExpression) != nil else {
            throw Failure.invalidFixture
        }
        try await wait("pairing") {
            guard let shell = controller.webView else { return false }
            return try await shell.evaluateJavaScript("!!document.getElementById('form')?.onsubmit && !document.hidden") as? Bool == true
        }
        guard let shell = controller.webView else { throw Failure.invalidFixture }
        var retryCount = 0
        func retryOffline() async throws {
            guard retryCount < 2 else { return }
            let retried = try await shell.evaluateJavaScript("""
                (() => {
                    const button = document.querySelector('#action');
                    if (document.hidden || button.disabled || button.hidden ||
                        button.textContent !== 'Retry' || !document.querySelector('#status').innerText.includes('Offline')) return false;
                    button.click();
                    return true;
                })()
                """)
            if retried as? Bool == true {
                retryCount += 1
                try mark("retried")
            }
        }
        func connect(_ port: String) async throws {
            retryCount = 0
            try await wait("input ready") {
                UIApplication.shared.applicationState == .active && controller.view.window != nil
            }
            _ = try await shell.evaluateJavaScript("""
                document.querySelector('#manual').open = true;
                document.querySelector('#address').value = 'https://home.example.ts.net\(port)';
                document.querySelector('#form').requestSubmit();
                """)
            try await wait("confirm address") {
                try await shell.evaluateJavaScript("""
                    !document.querySelector('#connection').hidden && !document.hidden &&
                    !document.querySelector('#action').disabled
                    """) as? Bool == true
            }
            _ = try await shell.evaluateJavaScript("document.querySelector('#action').click()")
        }
        func diagnosis() async -> String {
            let label = try? await shell.evaluateJavaScript("""
                (() => {
                    if (document.hidden) return 'hidden';
                    const p = window.Capacitor?.Plugins;
                    if (!p?.CapacitorHttp) return 'HTTP plugin missing';
                    if (!p?.VaenyxWorkspace?.open) return 'workspace plugin missing';
                    const text = document.querySelector('#status').textContent;
                    if (text.includes('Offline')) return 'offline';
                    if (text.includes('save')) return 'storage';
                    if (text.includes('confirm')) return 'response mismatch';
                    if (!document.querySelector('#lite').hidden) return 'lite layout';
                    if (document.querySelector('#pair').hidden) return 'connection';
                    return 'pairing';
                })()
                """)
            return label as? String ?? "unknown"
        }
        var problems = [String]()
        do {
            try await connect(":8443")
            try await wait("lite discovery") {
                try await retryOffline()
                return try await shell.evaluateJavaScript("""
                    !document.querySelector('#lite').hidden &&
                    document.querySelector('#capability').options.length === 2 &&
                    document.querySelector('#run').offsetWidth > 0
                    """) as? Bool == true
            }
        } catch {
            problems.append("Lite " + (await diagnosis()))
            stage = problems.joined(separator: ", ")
            try mark("lite-failed")
        }
        if problems.isEmpty { try await capture("lite") }
        _ = try await shell.evaluateJavaScript("document.querySelector('#add-computer').click()")
        do {
            try await connect("")
            try await wait("full workspace") {
                if controller.presentedViewController is WorkspaceController { return true }
                try await retryOffline()
                return false
            }
        } catch {
            problems.append("Full " + (await diagnosis()))
            stage = problems.joined(separator: ", ")
            try mark("connection-failed")
            guard controller.presentedViewController == nil else { throw Failure.invalidFixture }
            // Exercise the real login even if native pairing fails. A separate
            // marker keeps the run red and excludes this image from store use.
            let local = WorkspaceController(origin: URL(string: "http://127.0.0.1:3196")!,
                                            hasConnectionMenu: true) { _ in }
            local.modalPresentationStyle = .fullScreen
            controller.present(local, animated: false)
        }
        guard let workspace = controller.presentedViewController as? WorkspaceController else {
            throw Failure.invalidFixture
        }
        let web = workspace.browser
        try await wait("owner login form") {
            try await web.evaluateJavaScript("!!document.querySelector('.auth-form input[type=password]')") as? Bool == true
        }
        _ = try await web.evaluateJavaScript("""
            (() => {
                const field = document.querySelector('.auth-form input[type=password]');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '\(password)');
                field.dispatchEvent(new Event('input', { bubbles: true }));
            })()
            """)
        try await wait("submit login") {
            try await web.evaluateJavaScript("""
                (() => {
                    const button = document.querySelector('.auth-form button[type=submit]:enabled');
                    if (!button) return false;
                    button.click();
                    return true;
                })()
                """) as? Bool == true
        }
        try await wait("authenticated home") {
            try await web.evaluateJavaScript("""
                (() => {
                    const choice = document.querySelector('.acceptance-choices button:last-child');
                    if (choice && choice.getAttribute('aria-pressed') !== 'true') {
                        choice.click();
                        return false;
                    }
                    const advance = document.querySelector('.acceptance-continue:enabled') ||
                        [...document.querySelectorAll('button:enabled')].find(b =>
                            /^(Skip for now|Skip|Start Using Vaenyx|Done — Start Using Vaenyx)$/i.test(b.innerText.trim()));
                    if (advance) { advance.click(); return false; }
                    return !document.querySelector('input[type=password]') &&
                        !document.querySelector('.version-badge')?.offsetWidth &&
                        !!document.querySelector('.simple-compose-panel')?.offsetWidth &&
                        [...document.querySelectorAll('.suggested-routine-card')].some(b =>
                            b.offsetWidth && b.innerText.includes('Dinner'));
                })()
                """) as? Bool == true
        }
        try await capture("home")
        if !problems.isEmpty {
            stage = problems.joined(separator: ", ")
            throw Failure.invalidFixture
        }
    }
}
#endif
