// pyreonNumberString must print exactly what JavaScript's `String(number)`
// prints — Swift's own interpolation prints `7.0`, and every label built from
// arithmetic read differently on iOS than on the web.

import XCTest
@testable import PyreonRuntime

final class PyreonNumberTests: XCTestCase {
    func testWholeDoublesPrintAsIntegers() {
        XCTAssertEqual(pyreonNumberString(7.0), "7")
        XCTAssertEqual(pyreonNumberString(-3.0), "-3")
        XCTAssertEqual(pyreonNumberString(-0.0), "0")
        XCTAssertEqual(pyreonNumberString(1709251200000.0), "1709251200000")
        XCTAssertEqual(pyreonNumberString(1e20), "100000000000000000000")
    }

    func testFractionsAndNonFinite() {
        XCTAssertEqual(pyreonNumberString(1.5), "1.5")
        XCTAssertEqual(pyreonNumberString(0.1), "0.1")
        XCTAssertEqual(pyreonNumberString(Double.nan), "NaN")
        XCTAssertEqual(pyreonNumberString(Double.infinity), "Infinity")
        XCTAssertEqual(pyreonNumberString(-Double.infinity), "-Infinity")
        XCTAssertEqual(pyreonNumberString(42), "42")
    }

    // pyreonInt is Kotlin's Double.toLong(): the Android emit stores the same value, and neither target traps.
    func testIntConversionNeverTraps() {
        XCTAssertEqual(pyreonInt(7.0), 7)
        XCTAssertEqual(pyreonInt(-7.9), -7)
        XCTAssertEqual(pyreonInt(1709251200000.0), 1709251200000)
        XCTAssertEqual(pyreonInt(Double.nan), 0)
        XCTAssertEqual(pyreonInt(Double.infinity), Int.max)
        XCTAssertEqual(pyreonInt(-Double.infinity), Int.min)
        XCTAssertEqual(pyreonInt(1e300), Int.max)
        XCTAssertEqual(pyreonInt(9_223_372_036_854_775_808.0), Int.max)
        XCTAssertEqual(pyreonInt(-9_223_372_036_854_775_808.0), Int.min)
    }

    // pyreonRound is JavaScript's Math.round; the Android emit calls the same function (#4258).
    func testRoundIsJavaScripts() {
        XCTAssertEqual(pyreonRound(2.5), 3)
        XCTAssertEqual(pyreonRound(-2.5), -2)
        XCTAssertEqual(pyreonRound(0.49999999999999994), 0)
        XCTAssertEqual(pyreonRound(4_503_599_627_370_497.0), 4_503_599_627_370_497.0)
        XCTAssertEqual(pyreonRound(1e300), 1e300)
        XCTAssertEqual(pyreonRound(-0.4).sign, .minus)
        XCTAssertTrue(pyreonRound(Double.nan).isNaN)
        XCTAssertEqual(pyreonRound(Double.infinity), Double.infinity)
        XCTAssertEqual(pyreonInt(pyreonRound(Double.nan) + 1), 0)
    }

    func testTextOfParts() {
        XCTAssertEqual(pyreonText("a", "|", [1, 2].map { String($0) }.joined(separator: ","), "", "b"), "a|1,2b")
        XCTAssertEqual(pyreonText(), "")
    }

    func testChartCategoriesAndDates() {
        XCTAssertEqual(pyreonChartString(2024), "2024")
        XCTAssertEqual(pyreonChartString(2024.0), "2024")
        XCTAssertEqual(pyreonChartString("Jan"), "Jan")
        XCTAssertEqual(plain(7.0), "7")
        XCTAssertEqual(formatDate(1709802304000.0, "D MMM YYYY [at] HH:mm"), "7 Mar 2024 at 09:05")
    }

    // A value whose kind is known only when the program runs reads as on the web.
    private enum Tone: String { case calm, none = "" }
    private let kinds: [Any?] = [1, 2.0, 0.5, "a", true, Tone.calm, nil]

    func testTextOfSeveralKinds() {
        XCTAssertEqual(kinds.map { pyreonOptionalText($0, "undefined") }, ["1", "2", "0.5", "a", "true", "calm", "undefined"])
        XCTAssertEqual(pyreonOptionalText([1, nil, [2.0, "b"] as [Any?]] as [Any?], "null"), "1,,2,b")
        // A boolean child shows nothing.
        XCTAssertEqual(kinds.map { pyreonChildText($0) }, ["1", "2", "0.5", "a", "", "calm", ""])
        // An optional in an optional, as a read of a map of such values gives.
        let cells: [String: Any?] = ["none": nil, "two": 2.0]
        XCTAssertEqual(["none", "two", "other"].map { pyreonChildText(cells[$0] as Any?) }, ["", "2", ""])
    }

    func testTruthOfSeveralKinds() {
        XCTAssertTrue(kinds.dropLast().allSatisfy { pyreonTruthy($0) })
        let falsy: [Any?] = [0, 0.0, -0.0, Double.nan, "", false, Tone.none, nil]
        XCTAssertFalse(falsy.contains { pyreonTruthy($0) })
        XCTAssertTrue(pyreonTruthy([Int]() as Any?))
    }

    func testEqualityAndKeysOfSeveralKinds() {
        let same: [(Any?, Any?)] = [(1, 1.0), ("calm", Tone.calm), (Tone.calm, Tone.calm), (nil, nil), (true, true)]
        for (a, b) in same {
            XCTAssertTrue(pyreonSame(a, b))
            XCTAssertEqual(a.pyreonKey, b.pyreonKey)
        }
        let different: [(Any?, Any?)] = [(1, "1"), (1, true), (0, nil), ("", nil), (Tone.calm, Tone.none)]
        for (a, b) in different {
            XCTAssertFalse(pyreonSame(a, b))
            XCTAssertNotEqual(a.pyreonKey, b.pyreonKey)
        }
        XCTAssertFalse(pyreonSame(Double.nan, Double.nan))
    }
}
