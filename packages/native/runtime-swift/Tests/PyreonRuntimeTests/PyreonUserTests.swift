// What ends when the user signs out, the Swift twin of PyreonUserTest.kt.

import XCTest
@testable import PyreonRuntime

final class PyreonUserTests: XCTestCase {
    func testEndsWhatIsRunningInOrder() {
        var log: [String] = []
        let before = PyreonUser.signOuts
        let first = PyreonUser.untilSignOut { log.append("first") }
        _ = PyreonUser.untilSignOut { log.append("second") }
        _ = PyreonUser.untilSignOut { log.append("third") }
        first()
        XCTAssertEqual(PyreonUser.runningCount, 2)
        PyreonUser.signedOut()
        XCTAssertEqual(log, ["second", "third"])
        XCTAssertEqual(PyreonUser.runningCount, 0)
        PyreonUser.signedOut()
        XCTAssertEqual(log.count, 2)
        XCTAssertEqual(PyreonUser.signOuts, before + 2)
    }

    /// What an end starts goes on until the next sign-out.
    func testStartsAnewInsideAnEnd() {
        var ended = 0
        _ = PyreonUser.untilSignOut { _ = PyreonUser.untilSignOut { ended += 1 } }
        PyreonUser.signedOut()
        XCTAssertEqual(ended, 0)
        XCTAssertEqual(PyreonUser.runningCount, 1)
        PyreonUser.signedOut()
        XCTAssertEqual(ended, 1)
    }
}
