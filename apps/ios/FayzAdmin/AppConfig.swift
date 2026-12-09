import Foundation

/// Admin app (uz.fayzmarket.admin) — same shell, the apps/admin web app. The only differences from the admin app live in this file.
enum AppConfig {
    static let isAdmin = true
    /// The single production API (Cloudflare Worker `fayz-market-api`). Same backend, D1 and R2 as every other app.
    static let apiBase = URL(string: "https://fayz-market-api.ilyosbeksalayev240.workers.dev")!
    /// Custom scheme that serves the bundled web app; the page origin is fayzapp://app.
    static let scheme = "fayzapp"
    static let host = "app"
    static let startURL = URL(string: "fayzapp://app/__app/index.html")!
    /// Folder inside the app bundle that holds the built web app (copied by the "Bundle web app" build phase).
    static let webFolder = "web"
}
