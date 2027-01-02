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

/**
 * The first match of `search` in `text` at or after `from`, unit by unit: the one search behind every text method here.
 *
 * JavaScript compares code units. Swift's `==`, `hasPrefix`, `contains`, `range(of:)` and everything built on them
 * compare whole visible characters, so for `"e\u{301}"` (an `e` and a combining accent) `hasPrefix("e")` is `false`
 * where the web answers `true`, and a text finds the same letter spelled in another way, which the web does not.
 *
 * For whole strings UTF-8 and UTF-16 units give the same answer, so a method that reports no position compares UTF-8,
 * which a Swift `String` holds already. One that does counts in UTF-16, as `.length` and `slice` do.
 */
private func pyreonFindUnits<U: Equatable>(_ text: UnsafeBufferPointer<U>, _ search: UnsafeBufferPointer<U>, _ from: Int) -> Int? {
    let last = text.count - search.count
    guard from <= last else { return nil }
    guard let first = search.first else { return from }
    for i in from...last where text[i] == first {
        var k = 1
        while k < search.count, text[i + k] == search[k] { k += 1 }
        if k == search.count { return i }
    }
    return nil
}

private func pyreonFindUnits<U: Equatable>(_ text: [U], _ search: [U], _ from: Int) -> Int? {
    text.withUnsafeBufferPointer { t in search.withUnsafeBufferPointer { pyreonFindUnits(t, $0, from) } }
}

/// Is `search` in the part of `text` that `part` picks out of its UTF-8 units?
private func pyreonHolds(
    _ text: String, _ search: String, _ part: (UnsafeBufferPointer<UInt8>, Int) -> Swift.Slice<UnsafeBufferPointer<UInt8>>
) -> Bool {
    var text = text, search = search
    return text.withUTF8 { t in
        search.withUTF8 { pyreonFindUnits(UnsafeBufferPointer(rebasing: part(t, $0.count)), $0, 0) != nil }
    }
}

/// JavaScript's `str.indexOf(search, from?)`: the UTF-16 offset of the first match at or after `from` (clamped into
/// `0...length`), or -1. An empty search matches at `from`.
public func pyreonIndexOf(_ s: String, _ search: String, _ from: Int = 0) -> Int {
    let units = Array(s.utf16)
    return pyreonFindUnits(units, Array(search.utf16), max(0, min(from, units.count))) ?? -1
}

/// JavaScript's `str.lastIndexOf(search, from?)`: the UTF-16 offset of the last match that starts at or before `from`
/// (clamped into `0...length`, the end without one), or -1.
public func pyreonLastIndexOf(_ s: String, _ search: String, _ from: Int = Int.max) -> Int {
    let units = Array(s.utf16), n = Array(search.utf16)
    var i = min(max(0, from), units.count - n.count)
    while i >= 0 {
        if units[i..<(i + n.count)].elementsEqual(n) { return i }
        i -= 1
    }
    return -1
}

/// The same with a fractional position. `NaN` searches from the end, as on the web.
public func pyreonLastIndexOf(_ s: String, _ search: String, _ from: Double) -> Int {
    pyreonLastIndexOf(s, search, from.isNaN ? Int.max : pyreonSliceIndex(from))
}

/// JavaScript's `str.startsWith(search, position)`: a code-unit prefix test from `position` (clamped).
public func pyreonStartsWith(_ s: String, _ search: String, _ position: Int) -> Bool {
    let units = Array(s.utf16)
    return units[max(0, min(position, units.count))...].starts(with: search.utf16)
}

/// JavaScript's `str.endsWith(search, endPosition)`: a code-unit suffix test of the first `endPosition` units.
public func pyreonEndsWith(_ s: String, _ search: String, _ endPosition: Int) -> Bool {
    let units = Array(s.utf16), n = Array(search.utf16)
    return units.prefix(max(0, endPosition)).suffix(n.count).elementsEqual(n)
}

extension StringProtocol {
    /// JavaScript's `str.startsWith(search)`.
    public func pyreonStartsWith(_ search: String) -> Bool {
        pyreonHolds(String(self), search) { text, count in text.prefix(count) }
    }

    /// JavaScript's `str.endsWith(search)`.
    public func pyreonEndsWith(_ search: String) -> Bool {
        pyreonHolds(String(self), search) { text, count in text.suffix(count) }
    }

    /// JavaScript's `str.includes(search)`.
    public func pyreonIncludes(_ search: String) -> Bool {
        pyreonHolds(String(self), search) { text, _ in text[...] }
    }

    /// JavaScript's `str.replace(search, replacement)` with a text to search for: the first match only.
    public func pyreonReplace(_ search: String, _ replacement: String) -> String {
        pyreonReplaceText(String(self), search, replacement, isEvery: false)
    }

    /// JavaScript's `str.replaceAll(search, replacement)` with a text to search for.
    public func pyreonReplaceAll(_ search: String, _ replacement: String) -> String {
        pyreonReplaceText(String(self), search, replacement, isEvery: true)
    }

    /// JavaScript's `str.split(separator)`, for a receiver whose type the compiler does not know.
    public func pyreonSplit(_ separator: String) -> [String] {
        pyreonPieces(String(self), separator)
    }
}

extension Sequence where Element: Equatable {
    /// JavaScript's `xs.includes(x)`, for a receiver whose type the compiler does not know: the element of a list, or
    /// the text in a text (above).
    public func pyreonIncludes(_ element: Element) -> Bool {
        contains(element)
    }
}

/**
 * The text with its first match, or every match, replaced.
 *
 * An empty `search` matches before every UTF-16 unit and at the end. A Swift `String` cannot hold half of a surrogate
 * pair, so a character that the web cuts in two comes back as two U+FFFD, as from `pyreonSplit`.
 */
private func pyreonReplaceText(_ s: String, _ search: String, _ replacement: String, isEvery: Bool) -> String {
    if search.isEmpty, isEvery {
        return String(decoding: pyreonReplaceUnits(Array(s.utf16), [], Array(replacement.utf16), isEvery: true), as: UTF16.self)
    }
    return String(decoding: pyreonReplaceUnits(Array(s.utf8), Array(search.utf8), Array(replacement.utf8), isEvery: isEvery), as: UTF8.self)
}

/// The web reads four marks in the replacement: `$$` is a `$`, `$&` the match, `` $` `` the text before it and `$'` the
/// text after it.
private func pyreonReplaceUnits<U: FixedWidthInteger>(_ text: [U], _ search: [U], _ replacement: [U], isEvery: Bool) -> [U] {
    var out: [U] = [], from = 0, next = 0
    while let at = pyreonFindUnits(text, search, next) {
        out += text[from..<at]
        from = at + search.count
        next = max(from, at + 1)
        var i = 0
        while i < replacement.count {
            let mark = replacement[i] == 0x24 && i + 1 < replacement.count ? replacement[i + 1] : 0
            i += 2
            switch mark {
            case 0x24: out.append(0x24)
            case 0x26: out += search
            case 0x60: out += text[..<at]
            case 0x27: out += text[from...]
            default:
                i -= 1
                out.append(replacement[i - 1])
            }
        }
        if !isEvery { break }
    }
    return out + text[from...]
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
    let parts = pyreonPieces(s, separator)
    guard let limit, limit >= 0 else { return parts }
    return Array(parts.prefix(limit))
}

private func pyreonPieces(_ s: String, _ separator: String) -> [String] {
    if separator.isEmpty { return s.utf16.map { String(decoding: [$0], as: UTF16.self) } }
    let text = Array(s.utf8), search = Array(separator.utf8)
    var pieces: [String] = [], from = 0
    while let at = pyreonFindUnits(text, search, from) {
        pieces.append(String(decoding: text[from..<at], as: UTF8.self))
        from = at + search.count
    }
    return pieces + [String(decoding: text[from...], as: UTF8.self)]
}

/**
 * `[...str]` / `Array.from(str)`: the string's CODE POINTS, as the web's string iterator yields them (`[..."a🙂"]` is two
 * elements). A Swift `Character` is a grapheme cluster, so iterating the String directly merged a flag or an accented
 * letter written with a combining mark into one element.
 */
public func pyreonCodePoints(_ s: String) -> [String] {
    s.unicodeScalars.map { String($0) }
}
