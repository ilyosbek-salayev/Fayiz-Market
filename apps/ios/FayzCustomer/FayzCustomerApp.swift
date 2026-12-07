// Fayz Market — iPhone customer app. A thin native shell around the same React customer app the Android APK ships
// (apps/customer), mirroring apps/android/shared/java/uz/fayzmarket/app/MainActivity.java:
//   • the bundled web app is served from fayzapp://app/__app/… (AppSchemeHandler), so the page and the API share one
//     origin and the web code needs no iOS-specific API address;
//   • every other request on that origin is forwarded to the ONE production API (same D1/R2 as Android);
//   • external links (Telegram, Instagram, websites, tel:, maps) leave the app through iOS (app if installed, else Safari);
//   • a tiny window.FayzNative bridge: openExternal, share, setSystemBars; geolocation through Core Location.
import SwiftUI

@main
struct FayzCustomerApp: App {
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
