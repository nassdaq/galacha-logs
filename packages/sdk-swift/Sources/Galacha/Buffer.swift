import Foundation

/// Maximum events to retain on failed flush
private let maxRetryEvents = 100

/// Buffers events and flushes them periodically or on threshold
public class EventBuffer {
    private let config: GalachaConfig
    private let session: SessionManager
    private let transport: Transport

    private var events = [GalachaEvent]()
    private var timer: Timer?
    private var flushing = false
    private let queue = DispatchQueue(label: "com.galacha.buffer", qos: .utility)

    public init(config: GalachaConfig, session: SessionManager, transport: Transport) {
        self.config = config
        self.session = session
        self.transport = transport
    }

    /// Start periodic flush timer
    public func start() {
        guard timer == nil else { return }

        // Immediate flush on start
        DispatchQueue.main.async { [weak self] in
            self?.flush()
        }

        // Set up periodic flush
        timer = Timer.scheduledTimer(withTimeInterval: Double(config.flushIntervalMs) / 1000.0, repeats: true) { [weak self] _ in
            self?.flush()
        }

        debugLog("Event buffer started")
    }

    /// Stop the flush timer
    public func stop() {
        timer?.invalidate()
        timer = nil
        debugLog("Event buffer stopped")
    }

    /// Add event to buffer
    public func push(_ event: GalachaEvent) {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.events.append(event)
            debugLog("Event buffered:", event.type.rawValue)

            // Threshold-based flush
            if self.events.count >= self.config.flushMaxEvents {
                debugLog("Buffer threshold reached, flushing")
                DispatchQueue.main.async {
                    self.flush()
                }
            }
        }
    }

    /// Flush events to transport with retry on failure
    public func flush() {
        queue.async { [weak self] in
            guard let self = self else { return }
            guard !self.events.isEmpty, !self.flushing else { return }

            self.flushing = true

            let batch = self.buildBatch()
            let eventsToSend = self.events
            self.events = []

            self.transport.send(batch) { [weak self] success in
                guard let self = self else { return }

                self.queue.async {
                    if !success {
                        // Re-queue failed events
                        let eventsToRetry = eventsToSend.count > maxRetryEvents
                            ? Array(eventsToSend.suffix(maxRetryEvents))
                            : eventsToSend
                        self.events = eventsToRetry + self.events
                        if self.events.count > maxRetryEvents {
                            self.events = Array(self.events.prefix(maxRetryEvents))
                        }
                        warnLog("Failed to send \(eventsToSend.count) events, \(eventsToRetry.count) re-queued")
                    }
                    self.flushing = false
                }
            }
        }
    }

    /// Immediate flush - used for app background
    public func flushImmediate(completion: @escaping (Bool) -> Void) {
        queue.async { [weak self] in
            guard let self = self else {
                completion(false)
                return
            }

            guard !self.events.isEmpty else {
                completion(true)
                return
            }

            let batch = self.buildBatch()
            let eventsToSend = self.events
            self.events = []

            self.transport.send(batch) { [weak self] success in
                guard let self = self else {
                    completion(success)
                    return
                }

                if !success {
                    self.queue.async {
                        let eventsToRetry = eventsToSend.count > maxRetryEvents
                            ? Array(eventsToSend.suffix(maxRetryEvents))
                            : eventsToSend
                        self.events = eventsToRetry + self.events
                        if self.events.count > maxRetryEvents {
                            self.events = Array(self.events.prefix(maxRetryEvents))
                        }
                    }
                }

                completion(success)
            }
        }
    }

    /// Build event batch for transport
    private func buildBatch() -> EventBatch {
        return EventBatch(
            visitorId: session.visitorId,
            sessionId: session.sessionId,
            events: events,
            userIdentifier: session.isIdentified ? session.userId : nil,
            userTraits: session.isIdentified ? session.userTraits : nil
        )
    }

    /// Get current buffer size (for testing)
    public var size: Int {
        var count = 0
        queue.sync {
            count = events.count
        }
        return count
    }
}
