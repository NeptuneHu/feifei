import Cocoa
import ServiceManagement
import WebKit

final class PetWindow: NSWindow {
    override var canBecomeKey: Bool { true }
}

final class PetController: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, URLSessionTaskDelegate {
    let marginRight: CGFloat = 12
    let marginBottom: CGFloat = 8
    let basePigW: CGFloat = 280
    let basePigH: CGFloat = 210
    let cardWidth: CGFloat = 360
    let cardGap: CGFloat = 14

    var window: NSWindow!
    var web: WKWebView!
    private lazy var chatSession = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
    var status: NSStatusItem!
    var floatItem: NSMenuItem!
    var loginItem: NSMenuItem!
    var passTimer: Timer?
    var dragMouse: NSPoint?
    var dragOrigin: NSPoint?
    var dragging = false
    var restored = false
    var metricsDirty = false
    var announcedApproval = false
    var usingBundleFallback = false
    var database: PetDatabase?
    var loadingArchive = false
    var pendingAppearance: String?
    var readyForAppearance = false
    var wardrobe = PetWardrobe()
    let wardrobeMenu = NSMenu()
    var scale: CGFloat = 1
    var cardOpen = false
    var cardPixelHeight: CGFloat = 460
    var cardPreferredHeight: CGFloat = 460
    var cardResizeMouseY: CGFloat?
    var cardResizeStartHeight: CGFloat = 460
    var cardResizing: Bool { cardResizeMouseY != nil }
    var root: URL { Bundle.main.resourceURL!.appendingPathComponent("web") }
    #if FEIFEI_LOCAL_BUILD
    let readingOrigin = "http://127.0.0.1:8765"
    let appearanceScheme = "feifei-finance-test"
    #else
    let readingOrigin = "https://feifei-finance-web.355343413.workers.dev"
    let appearanceScheme = "feifei-finance"
    #endif
    var pigW: CGFloat { basePigW * scale }
    var pigH: CGFloat { basePigH * scale }

    func flag(_ value: Any?, _ fallback: Bool) -> Bool {
        if let number = value as? NSNumber { return number.boolValue }
        if let bit = value as? Bool { return bit }
        return fallback
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        let config = WKWebViewConfiguration()
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dbURL = support.appendingPathComponent(Bundle.main.bundleIdentifier ?? "local.feifei.finance.pet", isDirectory: true).appendingPathComponent("feifei.sqlite3")
        do {
            database = try PetDatabase(url: dbURL)
        } catch {
            NSLog("肥肥财经本地数据库暂不可用：%@", String(describing: error))
        }
        if let database, let prefs = database.setting("preferences"),
           let data = try? JSONSerialization.data(withJSONObject: prefs),
           let json = String(data: data, encoding: .utf8) {
            let script = "window.FEIFEI_NATIVE_PREFS = " + json.replacingOccurrences(of: "\u{2028}", with: "\\u2028").replacingOccurrences(of: "\u{2029}", with: "\\u2029") + ";"
            config.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        wardrobe = PetWardrobe(database?.setting("appearance") ?? UserDefaults.standard.dictionary(forKey: "petWardrobe"),
                               legacy: UserDefaults.standard.string(forKey: "selectedPet"))
        let appearance = wardrobe.selected
        config.userContentController.addUserScript(WKUserScript(source: "window.FEIFEI_NATIVE_APPEARANCE = '\(appearance)';", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(self, name: "pet")
        web = WKWebView(frame: .zero, configuration: config)
        web.setValue(false, forKey: "drawsBackground")
        web.navigationDelegate = self
        web.uiDelegate = self
        window = PetWindow(contentRect: NSRect(x: 0, y: 0, width: 320, height: 240), styleMask: [.borderless], backing: .buffered, defer: false)
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false
        window.level = .floating
        window.isMovable = false
        window.ignoresMouseEvents = true
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        web.autoresizingMask = [.width, .height]
        window.contentView = web
        window.isReleasedWhenClosed = false
        placeDefault(save: false)
        // App resources are bundled; network content is refreshed independently.
        // The native SQLite store remains available without a network connection.
        useBundledFallback()
        window.orderFrontRegardless()
        buildMenu()
        NotificationCenter.default.addObserver(self, selector: #selector(screensChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        passTimer = Timer.scheduledTimer(withTimeInterval: 1.0 / 30.0, repeats: true) { [weak self] _ in
            self?.updatePassthrough()
        }
    }

    func buildMenu() {
        status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        #if FEIFEI_LOCAL_BUILD
        status.button?.title = "肥肥·本地"
        #else
        status.button?.title = "肥肥"
        #endif
        let menu = NSMenu()
        add(menu, "打开简报", #selector(openWeb))
        add(menu, "显示或隐藏", #selector(togglePet))
        add(menu, "恢复位置与大小", #selector(resetPet))
        let appearance = NSMenuItem(title: "肥肥衣柜", action: nil, keyEquivalent: "")
        wardrobeMenu.autoenablesItems = false
        for (id, name) in PetWardrobe.looks {
            add(wardrobeMenu, name, #selector(chooseWardrobeItem(_:))).representedObject = id
        }
        appearance.submenu = wardrobeMenu
        menu.addItem(appearance)
        updateWardrobeMenu()
        floatItem = add(menu, "始终置顶", #selector(toggleFloat))
        floatItem.state = .on
        loginItem = add(menu, "开机启动", #selector(toggleLogin))
        menu.addItem(.separator())
        add(menu, "退出", #selector(quitApp))
        status.menu = menu
    }

    @discardableResult
    func add(_ menu: NSMenu, _ title: String, _ action: Selector) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
        item.target = self
        menu.addItem(item)
        return item
    }

    func windowSize() -> NSSize {
        let width = cardOpen ? max(cardWidth + marginRight + 16, pigW + marginRight + 16) : pigW + marginRight + 16
        let above = cardOpen ? cardPixelHeight + cardGap + 10 : 8
        return NSSize(width: width, height: marginBottom + pigH + above)
    }

    func screenContaining(_ point: NSPoint) -> NSScreen? {
        NSScreen.screens.first { $0.frame.contains(point) }
    }

    func screenFor(_ frame: NSRect) -> NSScreen? {
        var best: NSScreen?
        var area: CGFloat = 0
        for screen in NSScreen.screens {
            let hit = screen.visibleFrame.intersection(frame)
            let value = hit.width * hit.height
            if value > area {
                area = value
                best = screen
            }
        }
        return best ?? NSScreen.main
    }

    func clampOrigin(_ origin: NSPoint, size: NSSize, screen: NSScreen) -> NSPoint {
        let visible = screen.visibleFrame
        var x = origin.x
        var y = origin.y
        func pigX() -> CGFloat { x + size.width - marginRight - pigW }
        func pigY() -> CGFloat { y + marginBottom }
        if pigX() < visible.minX + 8 { x += visible.minX + 8 - pigX() }
        if pigX() + pigW > visible.maxX - 8 { x -= pigX() + pigW - (visible.maxX - 8) }
        if pigY() < visible.minY + 8 { y += visible.minY + 8 - pigY() }
        if pigY() + pigH > visible.maxY - 8 { y -= pigY() + pigH - (visible.maxY - 8) }
        if cardOpen {
            let top = y + size.height
            if top > visible.maxY - 4 { y -= top - (visible.maxY - 4) }
            if y < visible.minY { y = visible.minY }
        }
        return NSPoint(x: x, y: y)
    }

    func placeDefault(save: Bool) {
        guard let screen = NSScreen.main else { return }
        let size = windowSize()
        let visible = screen.visibleFrame
        var frame = NSRect(x: visible.maxX - size.width - 28, y: visible.minY + 24, width: size.width, height: size.height)
        frame.origin = clampOrigin(frame.origin, size: frame.size, screen: screen)
        window.setFrame(frame, display: true)
        if save { saveOrigin() }
    }

    // The WebView's collapsed size must never determine the expanded card size.
    // Limit the requested height to the real display, not the current window.
    func resize(save: Bool, preserveCardAnchor: Bool = false) {
        var frame = window.frame
        let anchor = NSPoint(x: frame.maxX, y: frame.minY)
        let screen = screenFor(pigRect()) ?? window.screen ?? NSScreen.main
        if cardOpen, let screen {
            let visible = screen.visibleFrame
            let base = marginBottom + pigH + cardGap + 10
            let available = max(1, (preserveCardAnchor ? visible.maxY - anchor.y : visible.height) - base - 4)
            cardPixelHeight = min(available, max(220, cardPreferredHeight))
        }
        let size = windowSize()
        frame.size = size
        frame.origin = NSPoint(x: anchor.x - size.width, y: anchor.y)
        if let screen {
            frame.origin = clampOrigin(frame.origin, size: size, screen: screen)
        }
        window.setFrame(frame, display: true)
        if cardOpen { publishCardHeight() }
        if save { saveOrigin() }
    }

    func publishCardHeight(save: Bool = false) {
        web.evaluateJavaScript("window.onNativeCardHeight && onNativeCardHeight(\(Double(cardPixelHeight)), \(save))", completionHandler: nil)
    }

    func beginCardResize() {
        guard cardOpen, !dragging, !cardResizing else { return }
        cardResizeStartHeight = cardPixelHeight
        cardResizeMouseY = NSEvent.mouseLocation.y
        window.ignoresMouseEvents = false
    }

    func moveCardResize() {
        guard let startY = cardResizeMouseY else { return }
        let desired = min(1200, max(220, cardResizeStartHeight + NSEvent.mouseLocation.y - startY))
        guard abs(desired - cardPreferredHeight) >= 0.5 else { return }
        cardPreferredHeight = desired
        resize(save: false, preserveCardAnchor: true)
    }

    func finishCardResize() {
        guard cardResizing else { return }
        cardResizeMouseY = nil
        cardPreferredHeight = min(1200, max(220, cardPixelHeight))
        publishCardHeight(save: true)
    }

    func saveOrigin() {
        if database?.saveSetting("position", value: ["x": Double(window.frame.origin.x), "y": Double(window.frame.origin.y)]) == true { return }
        let defaults = UserDefaults.standard
        defaults.set(true, forKey: "petHasOrigin")
        defaults.set(Double(window.frame.origin.x), forKey: "petOriginX")
        defaults.set(Double(window.frame.origin.y), forKey: "petOriginY")
    }

    func restoreOriginIfNeeded() {
        guard !restored else { return }
        restored = true
        let defaults = UserDefaults.standard
        var frame = window.frame
        if let position = database?.setting("position"), let x = position["x"] as? Double, let y = position["y"] as? Double {
            frame.origin = NSPoint(x: x, y: y)
        } else {
            guard defaults.bool(forKey: "petHasOrigin") else { return }
            frame.origin = NSPoint(x: defaults.double(forKey: "petOriginX"), y: defaults.double(forKey: "petOriginY"))
            _ = database?.saveSetting("position", value: ["x": Double(frame.origin.x), "y": Double(frame.origin.y)])
        }
        if let screen = screenFor(frame) ?? NSScreen.main {
            frame.origin = clampOrigin(frame.origin, size: frame.size, screen: screen)
        }
        window.setFrame(frame, display: true)
    }

    func pigRect() -> NSRect {
        let frame = window.frame
        return NSRect(x: frame.maxX - marginRight - pigW, y: frame.minY + marginBottom, width: pigW, height: pigH)
    }

    func cardRect() -> NSRect {
        let frame = window.frame
        return NSRect(
            x: frame.maxX - marginRight - cardWidth,
            y: frame.minY + marginBottom + pigH + cardGap,
            width: cardWidth,
            height: cardPixelHeight
        )
    }

    func updatePassthrough() {
        guard window != nil else { return }
        if cardResizing {
            window.ignoresMouseEvents = false
            // Continue from real screen coordinates even if the moving WebView
            // momentarily loses pointer capture as its top edge changes.
            if NSEvent.pressedMouseButtons & 1 == 0 { finishCardResize() }
            else { moveCardResize() }
            return
        }
        if dragging {
            window.ignoresMouseEvents = false
            return
        }
        let mouse = NSEvent.mouseLocation
        var hit = pigRect().insetBy(dx: -10, dy: -8).contains(mouse)
        if cardOpen { hit = hit || cardRect().insetBy(dx: -6, dy: -6).contains(mouse) }
        window.ignoresMouseEvents = !hit
    }

    func setFloat(_ on: Bool) {
        window.level = on ? .floating : .normal
        floatItem?.state = on ? .on : .off
    }

    func publishLoginStatus() {
        guard #available(macOS 13, *) else {
            web.evaluateJavaScript("window.onLoginResult && onLoginResult(false, false)", completionHandler: nil)
            return
        }
        let status = SMAppService.mainApp.status
        let on = status == .enabled
        loginItem?.state = on ? .on : .off
        web.evaluateJavaScript("window.onLoginResult && onLoginResult(true, \(on))", completionHandler: nil)
        if status == .requiresApproval && !announcedApproval {
            announcedApproval = true
            web.evaluateJavaScript("toast('开机启动需要在系统设置的登录项里允许肥肥。')", completionHandler: nil)
        }
    }

    func setLogin(_ on: Bool) {
        guard #available(macOS 13, *) else {
            web.evaluateJavaScript("window.onLoginResult && onLoginResult(false, false)", completionHandler: nil)
            return
        }
        do {
            if on { try SMAppService.mainApp.register() }
            else { try SMAppService.mainApp.unregister() }
        } catch {
            web.evaluateJavaScript("window.onLoginResult && onLoginResult(false, \(on))", completionHandler: nil)
            return
        }
        publishLoginStatus()
    }

    func applyMetrics(size: CGFloat, open: Bool, floatOn: Bool, cardHeight: CGFloat) {
        setFloat(floatOn)
        if cardResizing { return }
        scale = min(1.25, max(0.75, size / 100))
        cardOpen = open
        if cardHeight.isFinite && cardHeight > 0 {
            cardPreferredHeight = min(1200, max(220, cardHeight))
        }
        if dragging {
            metricsDirty = true
            return
        }
        resize(save: false)
        restoreOriginIfNeeded()
    }

    @objc func openWeb() { openBrief(period: nil) }
    func openBrief(period: String?, view: String? = nil, date: String? = nil, lesson: String? = nil) {
        var parts = URLComponents(string: readingOrigin + "/app")!
        var query: [URLQueryItem] = []
        if let period, period == "daily" { query.append(URLQueryItem(name: "period", value: period)) }
        if let view, ["reading", "history", "learning", "settings"].contains(view) {
            query.append(URLQueryItem(name: "view", value: view))
        }
        if view == "history", let date, date.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil {
            query.append(URLQueryItem(name: "date", value: date))
        }
        if view == "learning", let lesson, lesson.range(of: #"^[a-z0-9-]{1,48}$"#, options: .regularExpression) != nil {
            query.append(URLQueryItem(name: "lesson", value: lesson))
        }
        if !query.isEmpty { parts.queryItems = query }
        if let url = parts.url { NSWorkspace.shared.open(url) }
    }
    @objc func togglePet() { window.isVisible ? window.orderOut(nil) : window.orderFrontRegardless() }
    @objc func resetPet() {
        UserDefaults.standard.set(false, forKey: "petHasOrigin")
        _ = database?.removeSetting("position")
        scale = 1
        cardOpen = false
        cardPreferredHeight = 460
        cardPixelHeight = 460
        placeDefault(save: false)
        publishCardHeight(save: true)
    }
    @objc func toggleFloat() { web.evaluateJavaScript("setFloat(\(window.level != .floating))", completionHandler: nil) }
    @objc func toggleLogin() { setLogin(loginItem.state != .on) }
    @objc func quitApp() { NSApp.terminate(nil) }
    @objc func screensChanged() {
        resize(save: true)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let url = message.frameInfo.request.url, trustedPetPage(url),
              let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "dragStart":
            dragging = true
            dragMouse = NSEvent.mouseLocation
            dragOrigin = window.frame.origin
            window.ignoresMouseEvents = false
        case "dragMove":
            guard dragging, let start = dragMouse, let origin = dragOrigin else { return }
            let current = NSEvent.mouseLocation
            var next = NSPoint(x: origin.x + current.x - start.x, y: origin.y + current.y - start.y)
            if let screen = screenContaining(current) ?? window.screen {
                next = clampOrigin(next, size: window.frame.size, screen: screen)
            }
            window.setFrameOrigin(next)
        case "dragEnd":
            dragging = false
            dragMouse = nil
            dragOrigin = nil
            saveOrigin()
            if metricsDirty || cardOpen {
                metricsDirty = false
                resize(save: true)
            }
        case "cardResizeStart":
            beginCardResize()
        case "cardResizeMove":
            moveCardResize()
        case "cardResizeEnd":
            if NSEvent.pressedMouseButtons & 1 == 0 { finishCardResize() }
        case "metrics":
            let size = (body["size"] as? NSNumber).map { CGFloat(truncating: $0) } ?? 100
            let height = (body["cardHeight"] as? NSNumber).map { CGFloat(truncating: $0) } ?? 0
            applyMetrics(size: size, open: flag(body["open"], false), floatOn: flag(body["float"], true), cardHeight: height)
        case "float":
            setFloat(flag(body["on"], true))
        case "login":
            setLogin(flag(body["on"], false))
        case "card":
            let open = flag(body["open"], false)
            if !open { finishCardResize() }
            cardOpen = open
            if !dragging { resize(save: false) }
        case "web":
            openBrief(period: body["period"] as? String, view: body["view"] as? String,
                      date: body["date"] as? String, lesson: body["lesson"] as? String)
        case "reset":
            resetPet()
        case "savePreferences":
            if url.isFileURL, let prefs = body["preferences"] as? [String: Any] {
                _ = database?.saveSetting("preferences", value: prefs)
            }
        case "saveQuote":
            if url.isFileURL, let code = body["code"] as? String, let asOf = body["asOf"] as? String, let raw = body["body"] as? String {
                _ = database?.saveQuote(code: code, asOf: asOf, body: raw)
            }
        case "saveIssues":
            if url.isFileURL, let issues = body["issues"] as? [[String: Any]] {
                for issue in issues { _ = database?.saveIssue(issue) }
                publishArchive()
            }
        case "archive":
            if url.isFileURL { fetchArchive() }
        case "flash":
            if url.isFileURL, let id = body["id"] as? Int { fetchFlash(id: id) }
        case "quotes":
            let codes = body["codes"] as? [String] ?? []
            fetchQuotes(codes)
        case "chatFocus":
            guard cardOpen, window.isVisible else { return }
            NSApp.activate(ignoringOtherApps: true)
            window.makeKeyAndOrderFront(nil)
            web.evaluateJavaScript("document.getElementById('chat-input')?.focus({preventScroll: true})", completionHandler: nil)
        case "chat":
            guard let id = body["id"] as? Int, id > 0 else { return }
            sendChat(id: id, payload: body["payload"] as? [String: Any])
        case "notes":
            guard url.isFileURL, let id = body["id"] as? Int, id > 0 else { return }
            let notes = database?.learningNotes(body["payload"] as? [String: Any] ?? [:])
            deliverChat(id: id, status: notes == nil ? 400 : 200, payload: [
                "ok": notes != nil, "notes": notes ?? []
            ])
        case "marketReading":
            guard let id = body["id"] as? Int else { return }
            fetchMarketReading(id: id, sample: body["sample"] as? String)
        default:
            break
        }
    }

    private func deliverChat(id: Int, status: Int, payload: [String: Any]) {
        DispatchQueue.main.async { [weak self] in
            self?.web.callAsyncJavaScript(
                "window.onNativeChat?.(requestId, status, payload)",
                arguments: ["requestId": id, "status": status, "payload": payload],
                in: nil, in: .page, completionHandler: nil
            )
        }
    }

    private func sendChat(id: Int, payload: [String: Any]?) {
        guard let payload, let body = try? JSONSerialization.data(withJSONObject: payload),
              body.count <= 24_000, let url = URL(string: readingOrigin + "/api/chat") else {
            deliverChat(id: id, status: 400, payload: ["ok": false, "message": "对话格式不正确或内容过长。"])
            return
        }
        var request = URLRequest(url: url, timeoutInterval: 38)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        chatSession.dataTask(with: request) { [weak self] data, response, error in
            guard let self else { return }
            if let http = response as? HTTPURLResponse, let data, data.count <= 96_000,
               let result = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
                self.deliverChat(id: id, status: http.statusCode, payload: result)
                return
            }
            let message: String
            if (error as? URLError)?.code == .timedOut {
                message = "肥肥回答超时，请稍后重试。"
            } else {
                #if FEIFEI_LOCAL_BUILD
                message = "无法连接肥肥的 AI 服务，请确认本地预览服务已启动。"
                #else
                message = "肥肥的 AI 服务暂时无法连接，请稍后重试。"
                #endif
            }
            self.deliverChat(id: id, status: 503, payload: ["ok": false, "message": message])
        }.resume()
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    func fetchMarketReading(id: Int, sample: String?) {
        var url = URLComponents(string: readingOrigin + "/api/market-explain")!
        #if FEIFEI_LOCAL_BUILD
        let allowedSamples = ["mixed", "stale", "archive"]
        #else
        let allowedSamples = ["mixed", "stale"]
        #endif
        if let sample, allowedSamples.contains(sample) {
            url.queryItems = [URLQueryItem(name: "sample", value: sample)]
        }
        let request = URLRequest(url: url.url!, timeoutInterval: 28)
        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            var result: Any = NSNull()
            if let data, let http = response as? HTTPURLResponse, http.statusCode == 200,
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                result = json
            }
            let payload = result
            DispatchQueue.main.async {
                self?.web.callAsyncJavaScript("window.onMarketReading(requestId, payload)",
                    arguments: ["requestId": id, "payload": payload], in: nil, in: .page,
                    completionHandler: nil)
            }
        }.resume()
    }

    func fetchQuotes(_ codes: [String]) {
        let allow = [
            "000001": "https://yunhq.sse.com.cn:32042/v1/sh1/snap/000001",
            "399001": "https://yunhq.sse.com.cn:32042/v1/sz1/snap/399001",
            "399006": "https://yunhq.sse.com.cn:32042/v1/sz1/snap/399006",
            "931071": "https://yunhq.sse.com.cn:32042/v1/csi/snap/931071",
            "399363": "https://yunhq.sse.com.cn:32042/v1/sz1/snap/399363",
            "399997": "https://yunhq.sse.com.cn:32042/v1/sz1/snap/399997",
            "931238": "https://yunhq.sse.com.cn:32042/v1/csi/snap/931238",
            "980017": "https://yunhq.sse.com.cn:32042/v1/sz1/snap/980017"
        ]
        let jobs = codes.compactMap { code -> (String, URL)? in
            guard let raw = allow[code], let channel = URL(string: raw)?.pathComponents.dropFirst(2).first,
                  let url = URL(string: readingOrigin + "/api/snap?channel=\(channel)&code=\(code)") else { return nil }
            return (code, url)
        }
        let group = DispatchGroup()
        let lock = NSLock()
        var rows: [[String: String]] = []
        for (code, url) in jobs {
            group.enter()
            var request = URLRequest(url: url, timeoutInterval: 12)
            request.setValue("Mozilla/5.0 (compatible; FeifeiBrief/0.3)", forHTTPHeaderField: "User-Agent")
            URLSession.shared.dataTask(with: request) { data, response, _ in
                defer { group.leave() }
                guard let data, let http = response as? HTTPURLResponse, http.statusCode == 200,
                      let text = String(data: data, encoding: .utf8), text.contains("\"snap\"") else { return }
                lock.lock()
                rows.append(["code": code, "body": text, "cached": http.value(forHTTPHeaderField: "x-feifei-cache") == "1" ? "1" : "0"])
                lock.unlock()
            }.resume()
        }
        group.notify(queue: .main) { [weak self] in
            guard let self else { return }
            let stored = self.database?.quotes(codes: jobs.map { $0.0 }) ?? []
            self.web.callAsyncJavaScript("window.onLiveQuotes(payload)", arguments: ["payload": stored + rows], in: nil, in: .page, completionHandler: nil)
        }
    }

    func publishArchive() {
        guard let database else { return }
        web.callAsyncJavaScript("window.onLocalArchive(payload)", arguments: ["payload": database.issues()], in: nil, in: .page, completionHandler: nil)
    }

    func fetchArchive() {
        publishArchive()
        guard !loadingArchive, let url = URL(string: readingOrigin + "/data/archive.json") else { return }
        loadingArchive = true
        if let statusURL = URL(string: readingOrigin + "/data/daily-status.json") {
            URLSession.shared.dataTask(with: URLRequest(url: statusURL, timeoutInterval: 12)) { [weak self] data, response, _ in
                guard let data, data.count < 100_000, (response as? HTTPURLResponse)?.statusCode == 200,
                      let status = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }
                DispatchQueue.main.async {
                    self?.web.callAsyncJavaScript("window.onNativeDailyStatus(payload)", arguments: ["payload": status], in: nil, in: .page, completionHandler: nil)
                }
            }.resume()
        }
        URLSession.shared.dataTask(with: URLRequest(url: url, timeoutInterval: 20)) { [weak self] data, response, _ in
            let http = response as? HTTPURLResponse
            let synced = http?.value(forHTTPHeaderField: "x-feifei-brief-sync") != "unavailable"
            let payload: Any
            if http?.statusCode == 200, let data, data.count < 5_000_000,
               let issues = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] {
                payload = issues
            } else {
                payload = NSNull()
            }
            DispatchQueue.main.async {
                guard let self else { return }
                self.loadingArchive = false
                // Validate issue contents in the bundled UI before persisting.
                self.web.callAsyncJavaScript("window.onNativeArchive(payload, synced)", arguments: ["payload": payload, "synced": synced], in: nil, in: .page, completionHandler: nil)
            }
        }.resume()
    }

    func fetchFlash(id: Int) {
        guard let url = URL(string: readingOrigin + "/api/brief") else { return }
        URLSession.shared.dataTask(with: URLRequest(url: url, timeoutInterval: 12)) { [weak self] data, response, _ in
            var payload: Any = NSNull()
            if let data, data.count < 1_000_000, (response as? HTTPURLResponse)?.statusCode == 200,
               let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] { payload = json }
            DispatchQueue.main.async {
                self?.web.callAsyncJavaScript("window.onNativeFlash(requestId, payload)", arguments: ["requestId": id, "payload": payload], in: nil, in: .page, completionHandler: nil)
            }
        }.resume()
    }

    func trustedPetPage(_ url: URL) -> Bool {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.queryItems == [URLQueryItem(name: "pet", value: "1")] else { return false }
        if url.isFileURL {
            return url.standardizedFileURL.path == root.appendingPathComponent("app.html").standardizedFileURL.path
        }
        guard let origin = URLComponents(string: readingOrigin) else { return false }
        return parts.scheme == origin.scheme && parts.host == origin.host && parts.port == origin.port
            && parts.user == nil && parts.password == nil && ["/app", "/app.html"].contains(parts.path)
    }

    func useBundledFallback() {
        guard !usingBundleFallback else { return }
        usingBundleFallback = true
        let page = root.appendingPathComponent("app.html")
        web.loadFileURL(URL(string: page.absoluteString + "?pet=1")!, allowingReadAccessTo: root)
    }

    // A webpage cannot silently change a native cosmetic; require an explicit local confirmation.
    func application(_ application: NSApplication, open urls: [URL]) {
        for url in urls {
            guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
                  parts.scheme == appearanceScheme, parts.host == "wardrobe", parts.path == "/select",
                  parts.user == nil, parts.password == nil, parts.port == nil, parts.fragment == nil,
                  let items = parts.queryItems, items.count == 1, items[0].name == "pig",
                  let id = items[0].value, PetWardrobe.names[id] != nil else { continue }
            pendingAppearance = id
        }
        applyPendingAppearance()
    }

    func applyPendingAppearance() {
        guard readyForAppearance, let id = pendingAppearance else { return }
        pendingAppearance = nil
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = "更换桌宠为\(PetWardrobe.names[id] ?? "小小猪")？"
        alert.informativeText = "确认将网页里选择的小猪同步到这台 Mac。"
        alert.addButton(withTitle: "确认换装")
        alert.addButton(withTitle: "取消")
        guard alert.runModal() == .alertFirstButtonReturn, wardrobe.choose(id, synced: true) else { return }
        saveWardrobe()
        window.orderFrontRegardless()
    }

    @objc func chooseWardrobeItem(_ item: NSMenuItem) {
        guard let id = item.representedObject as? String, wardrobe.choose(id) else { return }
        saveWardrobe()
        window.orderFrontRegardless()
    }

    func updateWardrobeMenu() {
        for item in wardrobeMenu.items {
            guard let id = item.representedObject as? String else { continue }
            item.isEnabled = wardrobe.unlocked.contains(id)
            item.state = wardrobe.selected == id ? .on : .off
        }
    }

    func saveWardrobe() {
        if database?.saveSetting("appearance", value: wardrobe.saved) != true {
            UserDefaults.standard.set(wardrobe.saved, forKey: "petWardrobe")
        }
        updateWardrobeMenu()
        publishAppearance()
    }

    func publishAppearance() {
        web.callAsyncJavaScript("window.FEIFEI_NATIVE_APPEARANCE = id; window.onNativeAppearance?.(id)",
            arguments: ["id":wardrobe.selected], in:nil, in:.page, completionHandler:nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        publishLoginStatus()
        readyForAppearance = true
        publishAppearance()
        applyPendingAppearance()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { useBundledFallback() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { useBundledFallback() }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == true && trustedPetPage(url) {
            decisionHandler(.allow)
            return
        }
        if action.navigationType == .linkActivated && url.scheme == "https" {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.navigationType == .linkActivated, let url = action.request.url, url.scheme == "https" {
            NSWorkspace.shared.open(url)
        }
        return nil
    }
}

@main
struct FeifeiApp {
    static func main() {
        let app = NSApplication.shared
        let controller = PetController()
        app.delegate = controller
        withExtendedLifetime(controller) { app.run() }
    }
}
