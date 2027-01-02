// A kept value is one box: what a function changes is there for the next one, and a list in it changes in place.

import SwiftUI
import XCTest
@testable import PyreonRuntime

final class PyreonKeptTests: XCTestCase {
    private struct Counter {
        @PyreonKept var runs = 0
        @PyreonKept var log: [Int] = []
        @PyreonKept var last: String? = nil
        @PyreonKept var started: [Int]

        func run() {
            runs += 1
            log.append(runs)
        }
    }

    func testAFunctionOfTheViewChangesTheOneValue() {
        let counter = Counter()
        let copy = counter
        counter.run()
        copy.run()
        XCTAssertEqual(counter.runs, 2)
        XCTAssertEqual(counter.log, [1, 2])
        XCTAssertEqual(copy.log, [1, 2])
    }

    func testANilValueIsAValue() {
        let counter = Counter()
        XCTAssertNil(counter.last)
        counter.last = "a"
        XCTAssertEqual(counter.last, "a")
        counter.last = nil
        XCTAssertNil(counter.last)
    }

    func testAListChangesInPlace() {
        let kept = PyreonKept(wrappedValue: [Int]())
        kept.wrappedValue.reserveCapacity(100)
        let before = kept.wrappedValue.withUnsafeBufferPointer { $0.baseAddress }
        for i in 0..<100 { kept.wrappedValue.append(i) }
        XCTAssertEqual(kept.wrappedValue.withUnsafeBufferPointer { $0.baseAddress }, before)
    }

    func testStartGivesTheFirstValueOnce() {
        var made = 0
        func make() -> [Int] {
            made += 1

            return [made]
        }
        let kept = PyreonKept<[Int]>()
        kept.start(make())
        kept.wrappedValue.append(5)
        kept.start(make())
        XCTAssertEqual(kept.wrappedValue, [1, 5])
        XCTAssertEqual(made, 1)
    }
}
