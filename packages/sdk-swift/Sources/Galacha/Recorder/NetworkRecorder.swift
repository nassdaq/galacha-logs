import Foundation

/// URL protocol that intercepts and records network requests
public class GalachaURLProtocol: URLProtocol {
    private static var buffer: EventBuffer?
    private static var apiUrl: String = ""

    private var dataTask: URLSessionDataTask?
    private var startTime: Int64 = 0
    private var responseData = Data()

    /// Configure the URL protocol with the event buffer
    public static func configure(buffer: EventBuffer, apiUrl: String) {
        self.buffer = buffer
        self.apiUrl = apiUrl
    }

    /// Register the URL protocol to intercept requests
    public static func register() {
        URLProtocol.registerClass(GalachaURLProtocol.self)
    }

    /// Unregister the URL protocol
    public static func unregister() {
        URLProtocol.unregisterClass(GalachaURLProtocol.self)
    }

    public override class func canInit(with request: URLRequest) -> Bool {
        // Skip if already handled or if it's our own API
        guard URLProtocol.property(forKey: "GalachaHandled", in: request) == nil else {
            return false
        }

        // Skip our own API calls
        if let url = request.url?.absoluteString, url.contains(apiUrl) {
            return false
        }

        return true
    }

    public override class func canonicalRequest(for request: URLRequest) -> URLRequest {
        return request
    }

    public override func startLoading() {
        guard let mutableRequest = (request as NSURLRequest).mutableCopy() as? NSMutableURLRequest else {
            client?.urlProtocol(self, didFailWithError: NSError(domain: "Galacha", code: -1))
            return
        }

        // Mark as handled to prevent infinite loop
        URLProtocol.setProperty(true, forKey: "GalachaHandled", in: mutableRequest)

        startTime = now()

        let session = URLSession(configuration: .default, delegate: self, delegateQueue: nil)
        dataTask = session.dataTask(with: mutableRequest as URLRequest)
        dataTask?.resume()
    }

    public override func stopLoading() {
        dataTask?.cancel()
    }

    private func recordRequest(response: URLResponse?, error: Error?) {
        guard let buffer = GalachaURLProtocol.buffer else { return }

        let duration = Int(now() - startTime)
        let url = truncateUrl(request.url?.absoluteString ?? "")
        let method = request.httpMethod ?? "GET"
        var status = 0

        if let httpResponse = response as? HTTPURLResponse {
            status = httpResponse.statusCode
        } else if error != nil {
            status = 0
        }

        let event = NetworkRequestEvent(
            method: method.uppercased(),
            url: url,
            status: status,
            duration: duration,
            requestSize: request.httpBody?.count,
            responseSize: responseData.count > 0 ? responseData.count : nil
        )

        buffer.push(event)
        debugLog("Network request:", method, url, status, "\(duration)ms")
    }
}

extension GalachaURLProtocol: URLSessionDataDelegate {
    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        completionHandler(.allow)
    }

    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        responseData.append(data)
        client?.urlProtocol(self, didLoad: data)
    }

    public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        recordRequest(response: task.response, error: error)

        if let error = error {
            client?.urlProtocol(self, didFailWithError: error)
        } else {
            client?.urlProtocolDidFinishLoading(self)
        }
    }
}

/// Network recorder mixin for manual recording
public class NetworkRecorderMixin {
    private let buffer: EventBuffer
    private let apiUrl: String

    public init(buffer: EventBuffer, apiUrl: String) {
        self.buffer = buffer
        self.apiUrl = apiUrl
    }

    /// Record a network request manually
    public func recordRequest(
        method: String,
        url: String,
        status: Int,
        duration: Int,
        requestSize: Int? = nil,
        responseSize: Int? = nil
    ) {
        // Skip our own API calls
        guard !url.contains(apiUrl) else { return }

        let event = NetworkRequestEvent(
            method: method.uppercased(),
            url: truncateUrl(url),
            status: status,
            duration: duration,
            requestSize: requestSize,
            responseSize: responseSize
        )

        buffer.push(event)
        debugLog("Network request:", method, url, status, "\(duration)ms")
    }
}
