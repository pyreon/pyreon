import Foundation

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
 * JavaScript's `str.substring(start, end?)`: each bound clamped into `0...length` (a negative bound reads as 0), and
 * the two SWAPPED when `start > end`. Counted in UTF-16 units, like `pyreonSlice` and `.length`.
 */
public func pyreonSubstring(_ s: String, _ start: Int, _ end: Int? = nil) -> String {
    let units = Array(s.utf16)
    func clamp(_ i: Int) -> Int { max(0, min(i, units.count)) }
    let a = clamp(start), b = clamp(end ?? units.count)
    return String(decoding: units[min(a, b)..<max(a, b)], as: UTF16.self)
}

/// The order of `xs.sort()` with no comparator for elements that may be `undefined`: by the text of each, UTF-16 unit by
/// UTF-16 unit, and an absent one last.
public func pyreonTextBefore(_ a: String?, _ b: String?) -> Bool {
    guard let a else { return false }
    guard let b else { return true }
    return a.utf16.lexicographicallyPrecedes(b.utf16)
}

/// The pad `padStart` / `padEnd` add: `pad` repeated and cut to `length - s.length` UTF-16 units. Nothing when the
/// string is already that long or the pad is empty. The web throws a `RangeError` past its longest string (2^29
/// units); here nothing is added.
func pyreonPadFill(_ s: String, _ length: Int, _ pad: String) -> String {
    let size = s.utf16.count
    let unit = pad.utf16.count
    // Compared before subtracting: `-Infinity` arrives as the smallest Int, and `length - size` would trap.
    if length <= size || unit == 0 || length > 536_870_888 { return "" }
    let gap = length - size
    return String(decoding: Array(String(repeating: pad, count: gap / unit + 1).utf16.prefix(gap)), as: UTF16.self)
}

/// JavaScript's `str.padStart(length, pad?)`.
public func pyreonPadStart(_ s: String, _ length: Int, _ pad: String = " ") -> String {
    return pyreonPadFill(s, length, pad) + s
}

/// JavaScript's `str.padEnd(length, pad?)`.
public func pyreonPadEnd(_ s: String, _ length: Int, _ pad: String = " ") -> String {
    return s + pyreonPadFill(s, length, pad)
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

/// JavaScript's `str.at(i)`: the UTF-16 unit at `i` (a negative index counts from the end) as a one-unit string, or
/// `nil` out of range, as the web's `undefined`.
public func pyreonStringAt(_ s: String, _ i: Int) -> String? {
    let units = Array(s.utf16)
    let k = i < 0 ? units.count + i : i
    return k >= 0 && k < units.count ? String(decoding: [units[k]], as: UTF16.self) : nil
}

/// JavaScript's `str.codePointAt(i)`: the code point that starts at UTF-16 offset `i` (a surrogate pair read whole, a
/// lone or trailing surrogate as its own unit), or `nil` out of range.
public func pyreonCodePointAt(_ s: String, _ i: Int) -> Int? {
    let units = Array(s.utf16)
    guard i >= 0 && i < units.count else { return nil }
    let first = Int(units[i])
    guard first >= 0xD800 && first <= 0xDBFF && i + 1 < units.count else { return first }
    let second = Int(units[i + 1])
    guard second >= 0xDC00 && second <= 0xDFFF else { return first }
    return (first - 0xD800) * 0x400 + (second - 0xDC00) + 0x10000
}

/// JavaScript's `str.substr(start, length?)`: `length` UTF-16 units from `start` (a negative start counts from the
/// end), clamped to the string.
public func pyreonSubstr(_ s: String, _ start: Int, _ length: Int? = nil) -> String {
    let units = Array(s.utf16)
    let lo = start < 0 ? max(units.count + start, 0) : min(start, units.count)
    let n = min(max(length ?? units.count, 0), units.count - lo)
    return n > 0 ? String(decoding: units[lo..<(lo + n)], as: UTF16.self) : ""
}

/// JavaScript's `str.lastIndexOf(search, from?)`: the UTF-16 offset of the last exact (code-unit) match that starts
/// at or before `from`, or -1. An empty search matches at `min(from, length)`.
public func pyreonLastIndexOf(_ s: String, _ search: String, _ from: Int? = nil) -> Int {
    let h = Array(s.utf16), n = Array(search.utf16)
    if n.count > h.count { return -1 }
    var i = max(0, min(from ?? h.count, h.count - n.count))
    while i >= 0 {
        if h[i..<(i + n.count)].elementsEqual(n) { return i }
        i -= 1
    }
    return -1
}

/// The `(start, deleteCount)` JavaScript's `splice` / `toSpliced` act on: a negative start counts from the end, a
/// missing count removes to the end, and both are clamped to the array.
func pyreonSpliceBounds(_ count: Int, _ start: Int, _ deleteCount: Int?) -> (Int, Int) {
    let lo = start < 0 ? max(count + start, 0) : min(start, count)
    return (lo, min(max(deleteCount ?? count, 0), count - lo))
}

/// JavaScript's `xs.splice(start, deleteCount?, ...items)`: removes and inserts in place, and gives the removed
/// elements.
@discardableResult
public func pyreonSplice<T>(_ xs: inout [T], _ start: Int, _ deleteCount: Int? = nil, _ items: [T] = []) -> [T] {
    let (lo, n) = pyreonSpliceBounds(xs.count, start, deleteCount)
    let removed = Array(xs[lo..<(lo + n)])
    xs.replaceSubrange(lo..<(lo + n), with: items)
    return removed
}

/// JavaScript's `xs.toSpliced(start, deleteCount?, ...items)`: `splice` on a copy, which is the result.
public func pyreonToSpliced<T>(_ xs: [T], _ start: Int, _ deleteCount: Int? = nil, _ items: [T] = []) -> [T] {
    var copy = xs
    pyreonSplice(&copy, start, deleteCount, items)
    return copy
}

/// JavaScript's `xs.with(i, value)`: a copy with the element at `i` (a negative index counts from the end) replaced.
/// The web throws a `RangeError` for an index out of range; here the copy is returned unchanged.
public func pyreonWith<T>(_ xs: [T], _ i: Int, _ value: T) -> [T] {
    let k = i < 0 ? xs.count + i : i
    guard k >= 0 && k < xs.count else { return xs }
    var copy = xs
    copy[k] = value
    return copy
}

/// JavaScript's `xs.fill(value, start?, end?)` in place: the bounds are read as `slice` reads them.
public func pyreonFill<T>(_ xs: inout [T], _ value: T, _ start: Int = 0, _ end: Int? = nil) {
    let (lo, hi) = pyreonSliceBounds(xs.count, start, end)
    if lo < hi { xs.replaceSubrange(lo..<hi, with: repeatElement(value, count: hi - lo)) }
}

/// JavaScript's `xs.copyWithin(target, start, end?)` in place: the elements of `start..<end` written from `target`
/// on, never past the end (the length does not change). The bounds are read as `slice` reads them.
public func pyreonCopyWithin<T>(_ xs: inout [T], _ target: Int, _ start: Int, _ end: Int? = nil) {
    let (to, _) = pyreonSliceBounds(xs.count, target, nil)
    let (from, stop) = pyreonSliceBounds(xs.count, start, end)
    let n = min(stop - from, xs.count - to)
    if n > 0 { xs.replaceSubrange(to..<(to + n), with: Array(xs[from..<(from + n)])) }
}

/// JavaScript's `str.normalize(form?)`: the Unicode normalization form named (`NFC` when omitted). The web throws a
/// `RangeError` for any other name; here the string is returned as it is.
public func pyreonNormalize(_ s: String, _ form: String = "NFC") -> String {
    switch form {
    case "NFC": return s.precomposedStringWithCanonicalMapping
    case "NFD": return s.decomposedStringWithCanonicalMapping
    case "NFKC": return s.precomposedStringWithCompatibilityMapping
    case "NFKD": return s.decomposedStringWithCompatibilityMapping
    default: return s
    }
}
