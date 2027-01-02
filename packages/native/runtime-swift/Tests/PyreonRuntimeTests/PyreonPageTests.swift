import XCTest

@testable import PyreonRuntime

/// Whether a page of the router is covered by another one.
final class PyreonPageTests: XCTestCase {
    func testAPageKnowsWhetherAnotherOneCoversIt() {
        var stack: [String] = []
        let root = PyreonPage()
        XCTAssertTrue(root.isOnTop, "in an app without a router")
        root.appears(as: nil, in: { stack })
        XCTAssertTrue(root.isOnTop)

        stack = ["/item/1"]
        let first = PyreonPage()
        first.appears(as: "/item/1", in: { stack })
        XCTAssertFalse(root.isOnTop)
        XCTAssertTrue(first.isOnTop)

        // The same address a second time is another page.
        stack = ["/item/1", "/item/1"]
        let second = PyreonPage()
        second.appears(as: "/item/1", in: { stack })
        XCTAssertFalse(first.isOnTop)
        XCTAssertTrue(second.isOnTop)

        stack = ["/item/1"]
        first.appears(as: "/item/1", in: { stack })
        XCTAssertTrue(first.isOnTop, "it is on top again")
        XCTAssertFalse(second.isOnTop, "one that is on its way out is not")
    }

    /// An app that opens on several pages: SwiftUI may show the ones below while the stack is full.
    func testAPageBelowTheOneTheAppOpensOn() {
        var stack = ["/a", "/b"]
        let (root, a) = (PyreonPage(), PyreonPage())
        root.appears(as: nil, in: { stack })
        a.appears(as: "/a", in: { stack })
        XCTAssertFalse(root.isOnTop)
        XCTAssertFalse(a.isOnTop)
        stack = ["/a"]
        XCTAssertTrue(a.isOnTop)
        stack = []
        XCTAssertTrue(root.isOnTop)
    }
}
