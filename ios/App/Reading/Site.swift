import Observation
import ReaderCore
import UIKit
import WebKit

/// A website open in place of a text: its page as the browser shows it, with
/// what is being read lit on the page itself. What is read of the page and
/// where it stands is found by the browser extension's own code
/// (`extension/src/in-app.tsx`), which runs beside the page's scripts in a
/// world of its own.
@MainActor
@Observable
final class Site: NSObject {
    /// The page's text as it is read, as it was last found.
    private(set) var spoken = ""
    /// The page shown, without the place in it a link may name.
    private(set) var address: URL
    private(set) var title = ""
    private(set) var loading = true
    private(set) var progress = 0.0
    private(set) var canGoBack = false
    private(set) var canGoForward = false
    /// Why the page could not be opened.
    private(set) var failure: String?
    /// The page's text has been looked for.
    private(set) var isRead = false
    /// The site answered that it has no such page, or does not show it.
    private(set) var isRefused = false

    /// Another page is shown than before.
    @ObservationIgnored var moved: () -> Void = {}
    /// The page has another text or title than before.
    @ObservationIgnored var changed: () -> Void = {}
    /// The page led to a file that Reader opens by itself.
    @ObservationIgnored var found: (URL) -> Void = { _ in }

    @ObservationIgnored let view: SiteView
    @ObservationIgnored private weak var model: AppModel?
    @ObservationIgnored private var link: CADisplayLink?
    @ObservationIgnored private var watching: [NSKeyValueObservation] = []
    /// Where a page asked for is, to ask for it again.
    @ObservationIgnored private var asked: URL
    /// The address was written without saying how the site is reached.
    @ObservationIgnored private var mayFallBack: Bool
    /// The page is loaded again after the system ended it.
    @ObservationIgnored private var reviving = false
    @ObservationIgnored private var told: Told?
    @ObservationIgnored private var heard: Heard?
    @ObservationIgnored private var shows: Int
    /// Where a finger came down last, on the screen.
    @ObservationIgnored private var touched = CGPoint.zero
    /// The reader has moved the page by hand.
    @ObservationIgnored private var isScrolled = false
    /// How large the page's text is, as a share of its own size.
    @ObservationIgnored var size = 1.0 {
        didSet {
            guard size != oldValue else { return }
            addScripts()
            view.evaluateJavaScript("readerSize(\(size))", in: nil, in: Self.world)
        }
    }
    /// Something with links or buttons stands at the foot of the window, such
    /// as a question about cookies: it is laid out above the glass at rest.
    /// Only then, since WebKit paints over the page's text there.
    @ObservationIgnored private var keepsFoot = false {
        didSet {
            guard keepsFoot != oldValue else { return }
            view.obscuredContentInsets.bottom =
                keepsFoot ? IslandMetrics.foot + (view.window?.safeAreaInsets.bottom ?? 0) : 0
        }
    }
    @ObservationIgnored private var downloads: [ObjectIdentifier: URL] = [:]

    /// What the page is told, as `Told` in `site-page.tsx` has it.
    private struct Told: Equatable {
        var reading: Bool
        var following: Bool
        var word: Bool
        var sentence: Bool
        var reads: [String: Bool]

        var given: [String: Any] {
            ["reading": reading, "following": following, "word": word, "sentence": sentence, "reads": reads]
        }
    }

    private struct Heard: Equatable {
        var sentence: Span
        var word: Span?
    }

    private static let world = WKContentWorld.world(name: "Reader")
    private static let script =
        Bundle.main.url(forResource: "site", withExtension: "js")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""

    init(_ address: URL, isWhole: Bool, model: AppModel) {
        self.address = Address.page(address)
        asked = address
        mayFallBack = !isWhole
        self.model = model
        shows = model.showReading
        let setup = WKWebViewConfiguration()
        setup.allowsInlineMediaPlayback = true
        setup.mediaTypesRequiringUserActionForPlayback = .audio
        // Named as Safari names itself, since sites give an unknown browser
        // less than the whole page.
        setup.applicationNameForUserAgent = "Version/26.0 Mobile/15E148 Safari/604.1"
        view = SiteView(frame: .zero, configuration: setup)
        super.init()
        size = model.settings.siteSize
        addScripts()
        setup.userContentController.add(Messages(self), contentWorld: Self.world, name: "reader")
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = true
        view.accessibilityIdentifier = "site"
        view.isInspectable = true
        view.readSelection = { [weak self] in self?.readSelection() }
        let touch = UITapGestureRecognizer()
        touch.delegate = self
        touch.cancelsTouchesInView = false
        view.addGestureRecognizer(touch)
        view.scrollView.panGestureRecognizer.addTarget(self, action: #selector(panned))
        watch()
        view.load(URLRequest(url: address))
    }

    // What runs beside every page: its text has its size from the first frame.
    private func addScripts() {
        let content = view.configuration.userContentController
        content.removeAllUserScripts()
        for (source, time) in [
            (Self.sizing + "readerSize(\(size))", WKUserScriptInjectionTime.atDocumentStart),
            (Self.script, .atDocumentEnd),
        ] {
            content.addUserScript(
                WKUserScript(source: source, injectionTime: time, forMainFrameOnly: true, in: Self.world))
        }
    }

    // The text alone is made larger, and its lines broken anew: `pageZoom`
    // makes the page wider than the screen.
    private static let sizing = """
        globalThis.readerSize = (size) => {
          const { style } = document.documentElement
          style.setProperty("-webkit-text-size-adjust", size === 1 ? "" : `${size * 100}%`, "important")
        };
        """

    private func watch() {
        func on<Value>(_ path: KeyPath<WKWebView, Value>, _ act: @escaping @MainActor (Site) -> Void) {
            watching.append(
                (view as WKWebView).observe(path) { [weak self] _, _ in
                    MainActor.assumeIsolated { if let self { act(self) } }
                })
        }
        on(\.estimatedProgress) { $0.progress = $0.view.estimatedProgress }
        on(\.canGoBack) { $0.canGoBack = $0.view.canGoBack }
        on(\.canGoForward) { $0.canGoForward = $0.view.canGoForward }
        on(\.title) {
            $0.title = ($0.view.title ?? "").trimmed()
            $0.changed()
        }
        // A site may change its page without loading another.
        on(\.url) { site in
            guard !site.view.isLoading, let url = site.view.url, Address.page(url) != site.address else { return }
            site.arrive(at: url)
            site.view.evaluateJavaScript("readerAnew()", in: nil, in: Self.world)
        }
    }

    /// Follows the reading for as long as the page is on the screen.
    func appear() {
        guard link == nil else { return }
        let link = CADisplayLink(target: Frames(self), selector: #selector(Frames.frame))
        link.add(to: .main, forMode: .common)
        self.link = link
    }

    func disappear() {
        link?.invalidate()
        link = nil
    }

    func close() {
        disappear()
        watching = []
        view.stopLoading()
        view.configuration.userContentController.removeAllScriptMessageHandlers()
        view.navigationDelegate = nil
        view.uiDelegate = nil
    }

    // MARK: Pages

    func goBack() { view.goBack() }
    func goForward() { view.goForward() }

    func reload() {
        failure = nil
        if view.url == nil {
            loading = true
            view.load(URLRequest(url: asked))
        } else {
            view.reload()
        }
    }

    private func arrive(at url: URL) {
        address = Address.page(url)
        spoken = ""
        isRead = false
        isScrolled = false
        keepsFoot = false
        moved()
    }

    private func fail(_ error: any Error) {
        let error = error as NSError
        // Stopped for another page, or for a file that is downloaded.
        if error.code == NSURLErrorCancelled || error.domain == "WebKitErrorDomain" { return }
        let isUnreached = [
            NSURLErrorCannotConnectToHost, NSURLErrorSecureConnectionFailed, NSURLErrorServerCertificateUntrusted,
        ].contains(error.code)
        if mayFallBack, isUnreached, asked.scheme == "https",
            var parts = URLComponents(url: asked, resolvingAgainstBaseURL: true)
        {
            mayFallBack = false
            parts.scheme = "http"
            if let plain = parts.url {
                view.load(URLRequest(url: plain))
                return
            }
        }
        loading = false
        failure = error.localizedDescription
    }

    // MARK: What the page says

    fileprivate func hear(_ message: [String: Any]) {
        switch message["type"] as? String {
        case "page":
            spoken = message["spoken"] as? String ?? ""
            isRead = true
            told = nil
            heard = nil
            tell()
            if reviving {
                reviving = false
                // The reading goes on where the page still says the same.
                model?.revived()
            }
            changed()
        case "read":
            guard let start = message["start"] as? Int, let model, !model.isControl(touched) else { return }
            model.read(Span(start: start, end: spoken.units))
        case "foot":
            keepsFoot = message["held"] as? Bool ?? false
        case "strayed":
            if model?.reading == true { model?.following = false }
        default: break
        }
    }

    private func call(_ script: String, _ arguments: [String: Any] = [:]) async -> Any? {
        try? await view.callAsyncJavaScript(script, arguments: arguments, contentWorld: Self.world)
    }

    /// Finds the page's text as it is now, and where a reading of what is in
    /// sight starts in it.
    func find() async -> Int? {
        tell()
        guard let now = await call("return readerText()") as? [String: Any],
            let text = now["spoken"] as? String, let start = now["start"] as? Int
        else { return nil }
        spoken = text
        return start
    }

    private func readSelection() {
        Task {
            guard let span = await call("return readerSelection()") as? [String: Any],
                let start = span["start"] as? Int, let end = span["end"] as? Int
            else { return }
            model?.read(Span(start: start, end: end))
        }
    }

    /// Shows the place a reading goes on from, unless the reader has moved
    /// the page already.
    func show(_ place: Int) {
        guard !isScrolled, model?.reading != true, !spoken.isEmpty else { return }
        Task { _ = await call("readerGo(place)", ["place": place]) }
    }

    // MARK: What the page is told

    private func tell() {
        guard let model, isRead else { return }
        let chosen = model.settings.settings
        let now = Told(
            reading: model.reading, following: model.following && chosen.follow, word: chosen.highlightWord,
            sentence: chosen.highlightSentence, reads: Self.reads(chosen))
        guard now != told else { return }
        told = now
        view.callAsyncJavaScript("readerTell(told)", arguments: ["told": now.given], in: nil, in: Self.world)
    }

    /// What of a page is read beside its running text, as the reader set it.
    static func reads(_ chosen: Settings) -> [String: Bool] {
        [
            "readCaptions": chosen.readCaptions, "readFootnotes": chosen.readFootnotes,
            "readTables": chosen.readTables, "readReferences": chosen.readReferences,
            "readMarks": chosen.readMarks, "readFormulas": chosen.readFormulas, "readCharts": chosen.readCharts,
            "readPictures": chosen.readPictures, "readAround": chosen.readRunning,
        ]
    }

    fileprivate func frame() {
        guard let model, isRead else { return }
        tell()
        var now: Heard?
        if model.reading, let position = model.player.position() {
            let chunk = position.chunk
            now = Heard(
                sentence: Span(start: chunk.start, end: chunk.start + chunk.text.units),
                word: position.word.map { Span(start: $0.start, end: $0.end) })
        }
        if now != heard {
            heard = now
            let sentence = now?.sentence ?? Span(start: -1, end: -1)
            let word = now?.word ?? Span(start: -1, end: -1)
            view.evaluateJavaScript(
                "readerHears(\(sentence.start),\(sentence.end),\(word.start),\(word.end))", in: nil, in: Self.world)
        }
        if shows != model.showReading {
            shows = model.showReading
            view.evaluateJavaScript("readerShows()", in: nil, in: Self.world)
        }
    }

    @objc private func panned(_ pan: UIPanGestureRecognizer) {
        if pan.state == .began { isScrolled = true }
    }

    /// Removes what websites have kept on this device.
    static func forgetData() async {
        await WKWebsiteDataStore.default().removeData(
            ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
    }

    static func hasData() async -> Bool {
        await !WKWebsiteDataStore.default().dataRecords(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes()).isEmpty
    }

    // What the page and the screen's clock hold on to, in place of the site,
    // which would otherwise never be let go of.
    private final class Messages: NSObject, WKScriptMessageHandler {
        private weak var site: Site?
        init(_ site: Site) { self.site = site }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            if let body = message.body as? [String: Any] { site?.hear(body) }
        }
    }

    @MainActor
    private final class Frames: NSObject {
        private weak var site: Site?
        init(_ site: Site) { self.site = site }
        @objc func frame() { site?.frame() }
    }
}

extension Site: UIGestureRecognizerDelegate {
    func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        touched = touch.location(in: nil)
        return false
    }
}

extension Site: WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if action.shouldPerformDownload { return .download }
        if ["http", "https", "about", "data", "blob"].contains(url.scheme?.lowercased() ?? "") {
            if action.targetFrame?.isMainFrame == true { asked = url }
            return .allow
        }
        // Mail, a telephone number and the like, for the app they are for.
        if action.navigationType == .linkActivated { await UIApplication.shared.open(url) }
        return .cancel
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async
        -> WKNavigationResponsePolicy
    {
        guard response.isForMainFrame else { return .allow }
        isRefused = ((response.response as? HTTPURLResponse)?.statusCode ?? 200) >= 400
        // A PDF or a book is opened as one, not as a page.
        return !response.canShowMIMEType || response.response.mimeType == "application/pdf" ? .download : .allow
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        loading = true
        failure = nil
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        mayFallBack = false
        guard let url = webView.url else { return }
        if reviving { return }
        arrive(at: url)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loading = false
        changed()
    }

    func webView(
        _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error
    ) {
        if downloads.isEmpty { loading = false }
        fail(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
        // What has come of the page stays.
        loading = false
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        reviving = true
        webView.reload()
    }

    /// A link that asks for a window of its own is followed in this one.
    func webView(
        _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        webView.load(action.request)
        return nil
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(
        _ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String
    ) async -> URL? {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appending(path: suggestedFilename)
        downloads[ObjectIdentifier(download)] = file
        loading = true
        return file
    }

    func downloadDidFinish(_ download: WKDownload) {
        loading = false
        if let file = downloads.removeValue(forKey: ObjectIdentifier(download)) { found(file) }
    }

    func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) {
        downloads[ObjectIdentifier(download)] = nil
        fail(error)
    }
}

/// The page's view, whose menu over a selection offers to read it.
final class SiteView: WKWebView {
    var readSelection: () -> Void = {}

    override func buildMenu(with builder: any UIMenuBuilder) {
        super.buildMenu(with: builder)
        guard builder.system == .context else { return }
        let read = UIAction(title: "Read selection", image: UIImage(systemName: "play.fill")) { [weak self] _ in
            self?.readSelection()
        }
        builder.insertChild(UIMenu(options: .displayInline, children: [read]), atStartOfMenu: .root)
    }
}
