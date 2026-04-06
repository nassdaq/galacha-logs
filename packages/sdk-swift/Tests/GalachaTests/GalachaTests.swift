import XCTest
@testable import Galacha

final class GalachaTests: XCTestCase {
    func testGenerateId() {
        let id1 = generateId()
        let id2 = generateId()

        XCTAssertNotEqual(id1, id2)
        XCTAssertEqual(id1.count, 36) // UUID format
    }

    func testSessionManager() {
        let session = SessionManager(sessionTimeoutMs: 30000)

        XCTAssertFalse(session.visitorId.isEmpty)
        XCTAssertFalse(session.sessionId.isEmpty)
        XCTAssertFalse(session.isIdentified)

        session.identify("user123", traits: ["name": "Test"])
        XCTAssertTrue(session.isIdentified)
        XCTAssertEqual(session.userId, "user123")
    }

    func testEventSerialization() {
        let event = CustomEvent(name: "test", properties: ["key": "value"])
        let dict = event.toDict()

        XCTAssertEqual(dict["type"] as? String, "custom")
        XCTAssertEqual(dict["name"] as? String, "test")
        XCTAssertNotNil(dict["timestamp"])
    }
}
