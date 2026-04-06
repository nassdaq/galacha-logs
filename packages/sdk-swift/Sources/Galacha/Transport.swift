import Foundation
import Compression

/// Maximum retry attempts
private let maxRetries = 3

/// Base retry delay in milliseconds
private let retryBaseMs = 1000

/// Handles sending event batches to the API
public class Transport {
    private let apiUrl: String
    private let projectKey: String
    private let session: URLSession
    private let queue = DispatchQueue(label: "com.galacha.transport", qos: .utility)
    private var pendingTask: DispatchWorkItem?

    public init(apiUrl: String, projectKey: String, session: URLSession = .shared) {
        self.apiUrl = apiUrl.hasSuffix("/") ? String(apiUrl.dropLast()) : apiUrl
        self.projectKey = projectKey
        self.session = session
    }

    /// Send event batch to API
    public func send(_ batch: EventBatch, completion: @escaping (Bool) -> Void) {
        queue.async { [weak self] in
            self?.sendWithRetry(batch, attempt: 0, completion: completion)
        }
    }

    /// Send with retry logic and exponential backoff
    private func sendWithRetry(_ batch: EventBatch, attempt: Int, completion: @escaping (Bool) -> Void) {
        guard let url = URL(string: "\(apiUrl)/api/v1/events") else {
            warnLog("Invalid API URL")
            completion(false)
            return
        }

        let dict = batch.toDict()
        guard let jsonData = try? JSONSerialization.data(withJSONObject: dict) else {
            warnLog("Failed to serialize batch")
            completion(false)
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue(projectKey, forHTTPHeaderField: "X-API-Key")

        // Try to compress
        if let compressedData = compress(jsonData) {
            request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
            request.setValue("gzip", forHTTPHeaderField: "Content-Encoding")
            request.httpBody = compressedData
        } else {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = jsonData
        }

        let task = session.dataTask(with: request) { [weak self] _, response, error in
            guard let self = self else { return }

            if let error = error {
                self.handleError(error, batch: batch, attempt: attempt, completion: completion)
                return
            }

            guard let httpResponse = response as? HTTPURLResponse else {
                self.handleError(NSError(domain: "Galacha", code: -1), batch: batch, attempt: attempt, completion: completion)
                return
            }

            if (200..<300).contains(httpResponse.statusCode) {
                debugLog("Sent \(batch.events.count) events successfully")
                completion(true)
                return
            }

            // Client error (except rate limit) - don't retry
            if (400..<500).contains(httpResponse.statusCode) && httpResponse.statusCode != 429 {
                warnLog("Client error \(httpResponse.statusCode), not retrying")
                completion(false)
                return
            }

            // Server error or rate limit - retry
            self.handleError(NSError(domain: "Galacha", code: httpResponse.statusCode), batch: batch, attempt: attempt, completion: completion)
        }

        task.resume()
    }

    private func handleError(_ error: Error, batch: EventBatch, attempt: Int, completion: @escaping (Bool) -> Void) {
        if attempt < maxRetries - 1 {
            let delay = retryBaseMs * (1 << attempt) // Exponential backoff
            debugLog("Retrying in \(delay)ms (attempt \(attempt + 1)/\(maxRetries))")

            queue.asyncAfter(deadline: .now() + .milliseconds(delay)) { [weak self] in
                self?.sendWithRetry(batch, attempt: attempt + 1, completion: completion)
            }
        } else {
            warnLog("Failed to send events after \(maxRetries) attempts:", error)
            completion(false)
        }
    }

    /// Compress data using gzip
    private func compress(_ data: Data) -> Data? {
        guard !data.isEmpty else { return nil }

        var compressedData = Data()

        // Add gzip header
        compressedData.append(contentsOf: [0x1f, 0x8b, 0x08, 0x00]) // Magic number + compression method
        compressedData.append(contentsOf: [0x00, 0x00, 0x00, 0x00]) // Modification time
        compressedData.append(contentsOf: [0x00, 0x03]) // Extra flags + OS

        // Compress the data
        let pageSize = 128
        var compressedBytes = [UInt8](repeating: 0, count: data.count + pageSize)

        let compressedSize = data.withUnsafeBytes { (sourcePtr: UnsafeRawBufferPointer) -> Int in
            let sourceBytes = sourcePtr.bindMemory(to: UInt8.self)
            return compression_encode_buffer(
                &compressedBytes,
                compressedBytes.count,
                sourceBytes.baseAddress!,
                data.count,
                nil,
                COMPRESSION_ZLIB
            )
        }

        guard compressedSize > 0 else { return nil }

        compressedData.append(contentsOf: compressedBytes.prefix(compressedSize))

        // Add CRC32 and size
        let crc = crc32(data)
        compressedData.append(contentsOf: withUnsafeBytes(of: crc.littleEndian) { Array($0) })
        let size = UInt32(data.count)
        compressedData.append(contentsOf: withUnsafeBytes(of: size.littleEndian) { Array($0) })

        return compressedData
    }

    /// Calculate CRC32
    private func crc32(_ data: Data) -> UInt32 {
        var crc: UInt32 = 0xFFFFFFFF
        let polynomial: UInt32 = 0xEDB88320

        for byte in data {
            crc ^= UInt32(byte)
            for _ in 0..<8 {
                if crc & 1 != 0 {
                    crc = (crc >> 1) ^ polynomial
                } else {
                    crc >>= 1
                }
            }
        }

        return ~crc
    }
}
