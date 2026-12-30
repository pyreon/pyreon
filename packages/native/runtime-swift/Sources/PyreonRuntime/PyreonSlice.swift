/// JavaScript's `Array.prototype.slice` / `String.prototype.slice`.
///
/// The compiler lowers `slice` with LITERAL bounds to Swift's own operations
/// (`suffix(2)`, `dropFirst(1).dropLast(1)`), because a literal's sign is known.
/// Any other bound goes through here: `dropFirst(n)` / `suffix(n)` trap when `n`
/// is negative, while JavaScript reads a negative bound as counting from the end.
///
/// Semantics, exactly JavaScript's: a negative bound is added to the length,
/// both bounds are clamped to `0...count`, and `start >= end` gives an empty
/// result.
///
/// A `String` is indexed by UTF-16 code unit, as JavaScript does and as the
/// compiler's `.length` (`utf16.count`) counts. Counting `Character`s instead put
/// `"a👍b".slice(0, 3)` at `"a👍b"` natively and `"a👍"` on the web — the bound and
/// the length disagreed about what a position is. The one thing a Swift `String`
/// cannot hold is a LONE surrogate, so a bound that splits a surrogate pair decodes
/// that half as U+FFFD where JavaScript keeps the unpaired unit.
public func pyreonSlice<T>(_ a: [T], _ start: Int, _ end: Int? = nil) -> [T] {
    let (lo, hi) = pyreonSliceBounds(a.count, start, end)
    return lo < hi ? Array(a[lo..<hi]) : []
}

public func pyreonSlice(_ s: String, _ start: Int, _ end: Int? = nil) -> String {
    let units = Array(s.utf16)
    let (lo, hi) = pyreonSliceBounds(units.count, start, end)
    return lo < hi ? String(decoding: units[lo..<hi], as: UTF16.self) : ""
}

func pyreonSliceBounds(_ count: Int, _ start: Int, _ end: Int?) -> (Int, Int) {
    func resolve(_ i: Int) -> Int { i < 0 ? max(count + i, 0) : min(i, count) }
    return (resolve(start), resolve(end ?? count))
}

/**
 * A fractional `slice` bound, converted the way JavaScript does (`ToIntegerOrInfinity`): truncated toward zero, NaN
 * read as 0, and ±Infinity (or anything past `Int`'s range) clamped. `Int(d)` alone TRAPS on NaN and the
 * infinities, where `xs.slice(0, NaN)` is just `[]` on the web. Kotlin's `Double.toLong()` already has these
 * semantics, so only Swift needs the helper.
 */
public func pyreonSliceIndex(_ d: Double) -> Int {
    if d.isNaN { return 0 }
    if d >= 9.223372036854775807e18 { return Int.max }
    if d <= -9.223372036854775808e18 { return Int.min }
    return Int(d)
}

/**
 * The last number that the counter of `for (let i = a; i < end; i++)` takes, when `end` is a number that may be broken:
 * `i < 2.5` ends with 2, `i <= 2.5` too. No turn is run up to a number that is none (`0 / 0`), so that is a number no
 * counter reaches. `down`: the loop counts down, with `>` or `>=`.
 */
public func pyreonLastTurn(_ end: Double, inclusive: Bool, down: Bool = false) -> Int {
    if end.isNaN { return down ? Int.max : Int.min }
    if down { return pyreonSliceIndex(inclusive ? end.rounded(.up) : end.rounded(.down) + 1) }
    return pyreonSliceIndex(inclusive ? end.rounded(.down) : end.rounded(.up) - 1)
}

/** The first number of such a counter: the next whole one in its direction, or for a number that is none one behind every end. */
public func pyreonFirstTurn(_ start: Double, down: Bool = false) -> Int {
    if start.isNaN { return down ? Int.min : Int.max }
    return pyreonSliceIndex(start.rounded(down ? .down : .up))
}

/**
 * How many entries `Array.from({ length: n }, …)` has, how often `repeat(n)` repeats, how long `padEnd(n)` makes a text:
 * the web cuts a fraction off and reads a number that is none as 0. Swift stops for one below zero, and there is no list
 * of an infinite length; both are 0 here.
 */
public func pyreonLength(_ n: Double) -> Int {
    n.isInfinite ? 0 : pyreonLength(pyreonSliceIndex(n))
}

public func pyreonLength(_ n: Int) -> Int {
    max(0, n)
}

/**
 * JavaScript's `str.substring(start, end?)`: each bound clamped into `0...length` (a negative bound reads as 0), and
 * the two SWAPPED when `start > end`. Counted in UTF-16 units, like `pyreonSlice` and `.length`.
 */
public func pyreonSubstring(_ s: String, _ start: Int, _ end: Int? = nil) -> String {
    let units = Array(s.utf16)
    func clamp(_ i: Int) -> Int { max(0, min(i, units.count)) }
    let a = clamp(start), b = clamp(end ?? units.count)
    return String(decoding: units[min(a, b)..<max(a, b)], as: UTF16.self)
}

/// JavaScript's `xs[i]` where the code tests the result for `undefined`: the element, or `nil` out of range (a
/// negative index included) instead of a trap. The single-evaluation form of `xs.indices.contains(i) ? xs[i] : nil`,
/// for a receiver or index the emit cannot name twice.
public func pyreonAt<T>(_ xs: [T], _ i: Int) -> T? {
    return i >= 0 && i < xs.count ? xs[i] : nil
}

/// The same read over an array of OPTIONAL elements: a missing element and an absent one are both `nil` (one level of
/// optional, as the web has one `undefined`), never `T??`.
public func pyreonAt<T>(_ xs: [T?], _ i: Int) -> T? {
    return i >= 0 && i < xs.count ? xs[i] : nil
}

/// JavaScript's `xs[i]` with a NUMBER index: only a whole, in-range index names an element — `xs[0.5]`, `xs[NaN]`
/// and `xs[Infinity]` are `undefined` on the web, so they are `nil` here (never truncated, never a trap).
public func pyreonAt<T>(_ xs: [T], _ i: Double) -> T? {
    return i >= 0 && i < Double(xs.count) && i.rounded(.towardZero) == i ? xs[Int(i)] : nil
}

/// The number-index read over optional elements (see above).
public func pyreonAt<T>(_ xs: [T?], _ i: Double) -> T? {
    return i >= 0 && i < Double(xs.count) && i.rounded(.towardZero) == i ? xs[Int(i)] : nil
}

/// JavaScript's `str.charAt(i)`: the UTF-16 unit at `i` as a one-unit string, or `""` out of range.
public func pyreonCharAt(_ s: String, _ i: Int) -> String {
    let units = Array(s.utf16)
    return i >= 0 && i < units.count ? String(decoding: [units[i]], as: UTF16.self) : ""
}

/// JavaScript's `str.indexOf(search, from?)`: the UTF-16 offset of the first exact (code-unit) match at or after
/// `from` (clamped into `0...length`), or -1. An empty search matches at `from`. Foundation's `range(of:)` is not a
/// substitute: it compares canonically-equivalent text as equal and reports a `String.Index`, not an offset.
public func pyreonIndexOf(_ s: String, _ search: String, _ from: Int = 0) -> Int {
    let h = Array(s.utf16), n = Array(search.utf16)
    var i = max(0, min(from, h.count))
    if n.isEmpty { return i }
    while i + n.count <= h.count {
        if h[i..<(i + n.count)].elementsEqual(n) { return i }
        i += 1
    }
    return -1
}

/// JavaScript's `str.startsWith(search, position)`: a code-unit prefix test from `position` (clamped).
public func pyreonStartsWith(_ s: String, _ search: String, _ position: Int) -> Bool {
    let h = Array(s.utf16), n = Array(search.utf16)
    let start = max(0, min(position, h.count))
    return start + n.count <= h.count && h[start..<(start + n.count)].elementsEqual(n)
}

/// JavaScript's `str.endsWith(search, endPosition)`: a code-unit suffix test of the first `endPosition` units.
public func pyreonEndsWith(_ s: String, _ search: String, _ endPosition: Int) -> Bool {
    let h = Array(s.utf16), n = Array(search.utf16)
    let end = max(0, min(endPosition, h.count))
    return end - n.count >= 0 && h[(end - n.count)..<end].elementsEqual(n)
}

/**
 * JavaScript's `str.split(separator, limit?)` for a string separator.
 *
 * An EMPTY separator splits into UTF-16 code units, as the web does: `"a🙂".split("")` is three elements. Foundation's
 * `components(separatedBy: "")` returned the whole string as ONE element, and Kotlin's `split("")` adds an empty
 * string at each end. A Swift `String` cannot hold half of a surrogate pair, so each half of an astral character comes
 * back as U+FFFD: the COUNT and every BMP unit are the web's, the halves are not (join them back and the character is
 * lost). An empty receiver split by `""` is `[]`; by anything else it is `[""]`. A negative limit means no limit.
 */
public func pyreonSplit(_ s: String, _ separator: String, _ limit: Int? = nil) -> [String] {
    let parts: [String]
    if separator.isEmpty {
        parts = s.utf16.map { String(decoding: [$0], as: UTF16.self) }
    } else {
        parts = s.components(separatedBy: separator)
    }
    guard let limit, limit >= 0 else { return parts }
    return Array(parts.prefix(limit))
}

/**
 * `[...str]` / `Array.from(str)`: the string's CODE POINTS, as the web's string iterator yields them (`[..."a🙂"]` is two
 * elements). A Swift `Character` is a grapheme cluster, so iterating the String directly merged a flag or an accented
 * letter written with a combining mark into one element.
 */
public func pyreonCodePoints(_ s: String) -> [String] {
    s.unicodeScalars.map { String($0) }
}
