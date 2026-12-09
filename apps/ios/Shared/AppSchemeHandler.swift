import Foundation
import UniformTypeIdentifiers
import WebKit

/// fayzapp://app/__app/<file>  → file from the bundled web app (read-only, path traversal refused)
/// fayzapp://app/<anything else> → the same path on the production API, forwarded with method, headers and body.
final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    private var running = Set<ObjectIdentifier>()
    private let lock = NSLock()
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.default
        config.requestCachePolicy = .useProtocolCachePolicy // ETag / 304 revalidation for /storefront
        config.timeoutIntervalForRequest = 30
        return URLSession(configuration: config)
    }()

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == AppConfig.host else { return fail(task, URLError(.badURL)) }
        mark(task, running: true)
        if url.path.hasPrefix("/__app/") { serveBundle(url, task) } else { forward(task) }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) { mark(task, running: false) }

    // MARK: bundled web app
    private func serveBundle(_ url: URL, _ task: WKURLSchemeTask) {
        let relative = String(url.path.dropFirst("/__app/".count))
        guard let root = Bundle.main.resourceURL?.appendingPathComponent(AppConfig.webFolder, isDirectory: true).standardizedFileURL else { return fail(task, URLError(.fileDoesNotExist)) }
        let file = root.appendingPathComponent(relative.isEmpty ? "index.html" : relative).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            return finish(task, status: 404, headers: ["Content-Type": "text/plain"], body: Data("Not found".utf8), url: url)
        }
        let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        let cache = file.lastPathComponent == "index.html" ? "no-cache" : "public, max-age=31536000, immutable"
        finish(task, status: 200, headers: ["Content-Type": type, "Cache-Control": cache], body: data, url: url)
    }

    // MARK: API forwarding
    private func forward(_ task: WKURLSchemeTask) {
        let incoming = task.request
        guard let source = incoming.url, var parts = URLComponents(url: source, resolvingAgainstBaseURL: false) else { return fail(task, URLError(.badURL)) }
        let base = AppRuntime.apiBase
        parts.scheme = base.scheme; parts.host = base.host; parts.port = base.port
        guard let target = parts.url else { return fail(task, URLError(.badURL)) }
        var request = URLRequest(url: target)
        request.httpMethod = incoming.httpMethod
        // WebKit hands larger bodies (image uploads) to scheme handlers as a stream, small ones as data.
        request.httpBody = incoming.httpBody ?? incoming.httpBodyStream.map(Self.readAll)
        for (key, value) in incoming.allHTTPHeaderFields ?? [:] where !["host", "origin", "referer"].contains(key.lowercased()) {
            request.setValue(value, forHTTPHeaderField: key)
        }
        session.dataTask(with: request) { [weak self] data, response, error in
            guard let self else { return }
            if let error { return self.fail(task, error) }
            let http = response as? HTTPURLResponse
            var headers = (http?.allHeaderFields as? [String: String]) ?? [:]
            headers.removeValue(forKey: "Content-Encoding") // URLSession already decoded the body
            headers.removeValue(forKey: "Content-Length")
            self.finish(task, status: http?.statusCode ?? 502, headers: headers, body: data ?? Data(), url: source)
        }.resume()
    }

    private static func readAll(_ stream: InputStream) -> Data {
        var data = Data(); let size = 64 * 1024; var buffer = [UInt8](repeating: 0, count: size)
        stream.open(); defer { stream.close() }
        while stream.hasBytesAvailable { let n = stream.read(&buffer, maxLength: size); if n <= 0 { break }; data.append(buffer, count: n) }
        return data
    }

    // MARK: helpers (WebKit throws if a stopped task is answered — always check)
    private func mark(_ task: WKURLSchemeTask, running on: Bool) {
        lock.lock(); defer { lock.unlock() }
        if on { running.insert(ObjectIdentifier(task)) } else { running.remove(ObjectIdentifier(task)) }
    }
    private func isRunning(_ task: WKURLSchemeTask) -> Bool { lock.lock(); defer { lock.unlock() }; return running.contains(ObjectIdentifier(task)) }

    private func finish(_ task: WKURLSchemeTask, status: Int, headers: [String: String], body: Data, url: URL) {
        DispatchQueue.main.async {
            guard self.isRunning(task), let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
            task.didReceive(response)
            if !body.isEmpty { task.didReceive(body) }
            task.didFinish()
            self.mark(task, running: false)
        }
    }
    private func fail(_ task: WKURLSchemeTask, _ error: Error) {
        DispatchQueue.main.async {
            guard self.isRunning(task) else { return }
            task.didFailWithError(error)
            self.mark(task, running: false)
        }
    }
}
