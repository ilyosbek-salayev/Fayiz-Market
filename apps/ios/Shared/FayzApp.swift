// Fayz Market iPhone apps (Customer and Admin targets share this shell; AppConfig.swift in each target differs).
// A thin native shell around the same React apps the Android APKs ship (apps/customer, apps/admin), mirroring
// apps/android/shared/java/uz/fayzmarket/app/MainActivity.java:
//   • the bundled web app is served from fayzapp://app/__app/… (AppSchemeHandler), so the page and the API share one
//     origin and the web code needs no iOS-specific API address;
//   • every other request on that origin is forwarded to the ONE production API (same D1/R2 as Android/desktop);
//   • external links (Telegram, Instagram, websites, tel:, maps) leave the app through iOS (app if installed, else Safari);
//   • window.FayzNative bridge: openExternal, share, setSystemBars, notify (local notification + tap → order),
//     badge, keepScreenOn, apiBase (realtime WebSocket); geolocation through Core Location.
import SwiftUI
import UserNotifications

@main
struct FayzApp: App {
    @StateObject private var bars = SystemBars()
    var body: some Scene {
        WindowGroup {
            WebScreen(bars: bars)
                .ignoresSafeArea() // the page paints under the status bar / home indicator using env(safe-area-inset-*)
                .preferredColorScheme(bars.scheme)
                .background(Color("LaunchBackground"))
        }
    }
}

/// Status-bar style requested by the page (FayzNative.setSystemBars): light background → dark icons.
final class SystemBars: ObservableObject {
    @Published var scheme: ColorScheme? = nil
}

struct WebScreen: UIViewControllerRepresentable {
    let bars: SystemBars
    func makeUIViewController(context: Context) -> WebViewController { WebViewController(bars: bars) }
    func updateUIViewController(_ controller: WebViewController, context: Context) {}
}
