// A `null` field in JSON: `PyreonNullable` writes the key with a `null`, whichever encoder walks the struct, and reads a
// JSON without the key as `nil`.

import XCTest
@testable import PyreonRuntime

final class PyreonNullableTests: XCTestCase {
    private struct Row: Codable {
        @PyreonNullable var note: String? = nil
        @PyreonNullableISODate var at: Double? = nil
        var left: String? = nil
    }

    func testBothEncodersWriteNull() throws {
        XCTAssertEqual(PyreonJSON.stringify(Row()), "{\"note\":null,\"at\":null}")
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        XCTAssertEqual(String(decoding: try encoder.encode(Row()), as: UTF8.self), "{\"at\":null,\"note\":null}")
        XCTAssertEqual(PyreonJSON.stringify(Row(note: "x", at: 0, left: "l")), "{\"note\":\"x\",\"at\":\"1970-01-01T00:00:00.000Z\",\"left\":\"l\"}")
    }

    func testReadsNullAndAMissingKeyAsNil() throws {
        for text in ["{}", "{\"note\":null,\"at\":null}"] {
            let row = try PyreonJSON.parse(Row.self, text)
            XCTAssertNil(row.note, text)
            XCTAssertNil(row.at, text)
        }
        XCTAssertEqual(try PyreonJSON.parse(Row.self, "{\"note\":\"x\"}").note, "x")
    }
}
