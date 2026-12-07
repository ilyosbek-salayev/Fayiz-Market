import CoreLocation
import SwiftUI
import UIKit
import WebKit

/// Hosts the customer web app. Mirrors the Android shell's policy: our origin stays inside, everything else opens
/// through iOS (Telegram/Instagram apps via universal links when installed, otherwise Safari; tel:, maps …).
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, CLLocationManagerDelegate {
    private let bars: SystemBars
    private var webView: WKWebView!
    private let location = CLLocationManager()
    private var pendingLocation: [String] = []

    init(bars: SystemBars) { self.bars = bars; super.init(nibName: nil, bundle: nil) }
    required init?(coder: NSCoder) { fatalError("not used") }

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(AppSchemeHandler(), forURLScheme: AppConfig.scheme)
        config.websiteDataStore = .default() // localStorage (cart, profile, cached storefront) persists across launches and updates
        config.allowsInlineMediaPlayback = true
        let content = WKUserContentController()
        content.add(WeakMessageHandler(self), name: "fayz")
        content.addUserScript(WKUserScript(source: Self.bridgeScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController = content

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true // edge swipe = in-app Back (closes sheets/screens like Android Back)
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = false
        webView.isOpaque = false
        webView.backgroundColor = UIColor(named: "LaunchBackground")
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif
        view = webView
        location.delegate = self
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        webView.load(URLRequest(url: AppConfig.startURL))
    }

    // MARK: navigation policy
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.scheme == AppConfig.scheme && url.host == AppConfig.host { return decisionHandler(.allow) }
        if url.scheme == "about" { return decisionHandler(.allow) }
        openOutside(url)
        decisionHandler(.cancel)
    }

    /// window.open(url, '_blank') → outside the app, never a second in-app browser.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { openOutside(url) }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Yoʻq", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "Ha", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
    /// A killed web process (memory pressure) must not leave a blank screen.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    private func openOutside(_ url: URL) {
        let allowed: Set<String> = ["https", "tel", "mailto", "maps", "geo", "tg", "instagram", "sms"]
        guard let scheme = url.scheme?.lowercased(), allowed.contains(scheme) else { return }
        var target = url
        if scheme == "geo" { // Android-style geo:lat,lng → Apple Maps
            let coords = url.absoluteString.dropFirst(4).split(separator: "?").first.map(String.init) ?? ""
            target = URL(string: "https://maps.apple.com/?ll=\(coords)&q=\(coords)") ?? url
        }
        UIApplication.shared.open(target, options: [:]) { ok in
            if !ok, scheme != "https", let web = URL(string: url.absoluteString.replacingOccurrences(of: "tg://resolve?domain=", with: "https://t.me/")), web.scheme == "https" {
                UIApplication.shared.open(web)
            }
        }
    }

    // MARK: window.FayzNative bridge (async, fire-and-forget like the Android interface)
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else { return }
        switch op {
        case "open":
            if let raw = body["url"] as? String, let url = URL(string: raw) { openOutside(url) }
        case "share":
            let text = (body["text"] as? String) ?? ""
            let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = view
            present(sheet, animated: true)
        case "bars":
            let light = (body["light"] as? Bool) ?? true
            DispatchQueue.main.async { self.bars.scheme = light ? .light : .dark }
        case "locate":
            if let id = body["id"] as? String { requestLocation(id) }
        default: break
        }
    }

    // MARK: geolocation through Core Location (permission text: NSLocationWhenInUseUsageDescription)
    private func requestLocation(_ id: String) {
        pendingLocation.append(id)
        switch location.authorizationStatus {
        case .notDetermined: location.requestWhenInUseAuthorization()
        case .denied, .restricted: answerLocation(error: 1)
        default: location.requestLocation()
        }
    }
    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard !pendingLocation.isEmpty else { return }
        switch manager.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways: manager.requestLocation()
        case .denied, .restricted: answerLocation(error: 1)
        default: break
        }
    }
    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let l = locations.last else { return }
        let ids = pendingLocation; pendingLocation.removeAll()
        for id in ids { webView.evaluateJavaScript("window.__fayzLocation(\(json(id)),null,{latitude:\(l.coordinate.latitude),longitude:\(l.coordinate.longitude),accuracy:\(l.horizontalAccuracy)})") }
    }
    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) { answerLocation(error: 2) }
    private func answerLocation(error code: Int) {
        let ids = pendingLocation; pendingLocation.removeAll()
        for id in ids { webView.evaluateJavaScript("window.__fayzLocation(\(json(id)),\(code),null)") }
    }
    private func json(_ s: String) -> String { (try? String(data: JSONSerialization.data(withJSONObject: [s]), encoding: .utf8)).map { String($0.dropFirst().dropLast()) } ?? "\"\"" }

    /// Injected before the page scripts. Only data passes the bridge; no native code is loaded at runtime.
    private static let bridgeScript = """
    (function(){
      var post = function(m){ try { window.webkit.messageHandlers.fayz.postMessage(m); } catch (e) {} };
      window.FayzNative = {
        platform: function(){ return 'ios'; },
        openExternal: function(url){ post({op:'open', url:String(url)}); },
        share: function(text){ post({op:'share', text:String(text)}); },
        setSystemBars: function(color, light){ post({op:'bars', color:String(color), light:!!light}); }
      };
      var waiting = {}, seq = 0;
      window.__fayzLocation = function(id, error, coords){
        var w = waiting[id]; if (!w) return; delete waiting[id];
        if (error) w.fail({ code: error, message: error === 1 ? 'denied' : 'unavailable', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
        else w.ok({ coords: coords, timestamp: Date.now() });
      };
      var geo = {
        getCurrentPosition: function(ok, fail){ var id = 'g' + (++seq); waiting[id] = { ok: ok || function(){}, fail: fail || function(){} }; post({op:'locate', id:id}); },
        watchPosition: function(ok, fail){ geo.getCurrentPosition(ok, fail); return 0; },
        clearWatch: function(){}
      };
      try { Object.defineProperty(navigator, 'geolocation', { configurable: true, get: function(){ return geo; } }); } catch (e) {}
    })();
    """
}

/// Breaks the WKUserContentController → handler retain cycle.
final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { target?.userContentController(c, didReceive: m) }
}
