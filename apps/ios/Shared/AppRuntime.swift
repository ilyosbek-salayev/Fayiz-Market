import Foundation

/// Effective runtime settings. Release builds always use AppConfig (production). DEBUG builds accept QA launch
/// arguments for the isolated local Worker only (never another host):
///   -FayzApiBase http://127.0.0.1:<port>   -FayzQaToken <session token>   -FayzQaOrder <order id>
enum AppRuntime {
    static var apiBase: URL {
        #if DEBUG
        if let raw = UserDefaults.standard.string(forKey: "FayzApiBase"), let u = URL(string: raw), ["127.0.0.1", "localhost"].contains(u.host ?? "") { return u }
        #endif
        return AppConfig.apiBase
    }
    /// JavaScript run before the page (QA only): a pre-made local test session and a pending order to open.
    static var qaScript: String {
        #if DEBUG
        let d = UserDefaults.standard
        guard apiBase != AppConfig.apiBase else { return "" }
        var js = ""
        if let t = d.string(forKey: "FayzQaToken"), t.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil { js += "sessionStorage.setItem('fayz_admin_token','\(t)');" }
        if let o = Int(d.string(forKey: "FayzQaOrder") ?? "") { js += "window.__fayzPendingOrder=\(o);" }
        return js
        #else
        return ""
        #endif
    }
}
