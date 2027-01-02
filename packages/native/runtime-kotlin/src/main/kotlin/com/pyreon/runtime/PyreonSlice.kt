// JavaScript's `Array.prototype.slice` / `String.prototype.slice`.
//
// The compiler lowers `slice` with LITERAL bounds to Kotlin's own operations
// (`takeLast(2)`, `drop(1).dropLast(1)`), because a literal's sign is known. Any
// other bound goes through here: `drop(n)` / `takeLast(n)` throw when `n` is
// negative, while JavaScript reads a negative bound as counting from the end.
//
// Semantics, exactly JavaScript's: a negative bound is added to the length, both
// bounds are clamped to 0..size, and start >= end gives an empty result. Strings
// slice by UTF-16 unit, as JavaScript does.

package com.pyreon.runtime

/**
 * JavaScript's `xs[i]` with a NUMBER index, where the code tests the result for `undefined`: only a whole, in-range
 * index names an element — `xs[0.5]`, `xs[NaN]` and `xs[Infinity]` are `undefined` on the web, so they are `null`
 * here (never truncated by `toInt()`).
 */
public fun <T> pyreonAt(xs: List<T>, i: Double): T? =
    if (i >= 0.0 && i < xs.size.toDouble() && Math.floor(i) == i) xs[i.toInt()] else null

public fun <T> pyreonSlice(a: List<T>, start: Long, end: Long? = null): List<T> {
    val (lo, hi) = pyreonSliceBounds(a.size, start, end)
    return if (lo < hi) a.subList(lo, hi).toList() else emptyList()
}

public fun pyreonSlice(s: String, start: Long, end: Long? = null): String {
    val (lo, hi) = pyreonSliceBounds(s.length, start, end)
    return if (lo < hi) s.substring(lo, hi) else ""
}

internal fun pyreonSliceBounds(size: Int, start: Long, end: Long?): Pair<Int, Int> {
    fun resolve(i: Long): Int = (if (i < 0) maxOf(size + i, 0L) else minOf(i, size.toLong())).toInt()
    return resolve(start) to resolve(end ?: size.toLong())
}

/**
 * JavaScript's `str.substring(start, end?)`: each bound clamped into `0..length` (a negative bound reads as 0), and
 * the two SWAPPED when `start > end`. Kotlin's own `String.substring` throws `StringIndexOutOfBoundsException` for
 * every one of those inputs — including the everyday truncation idiom `title.substring(0, 10)` on a shorter string.
 */
public fun pyreonSubstring(s: String, start: Long, end: Long? = null): String {
    fun clamp(i: Long): Int = maxOf(0L, minOf(i, s.length.toLong())).toInt()
    val a = clamp(start)
    val b = clamp(end ?: s.length.toLong())
    return if (a <= b) s.substring(a, b) else s.substring(b, a)
}

/**
 * The pad `padStart` / `padEnd` add: `pad` repeated and cut to `length - s.length` UTF-16 units. Nothing when the
 * string is already that long or the pad is empty. The web throws a `RangeError` past its longest string (2^29
 * units); here nothing is added. Kotlin's own `padStart` throws for a negative length and takes one `Char`.
 */
internal fun pyreonPadFill(s: String, length: Long, pad: String): String {
    // Compared before subtracting: `-Infinity` arrives as the smallest Long, and `length - s.length` would wrap.
    if (length <= s.length || pad.isEmpty() || length > 536_870_888L) return ""
    val n = (length - s.length).toInt()
    return pad.repeat(n / pad.length + 1).take(n)
}

/** JavaScript's `str.padStart(length, pad?)`. */
public fun pyreonPadStart(s: String, length: Long, pad: String = " "): String = pyreonPadFill(s, length, pad) + s

/** JavaScript's `str.padEnd(length, pad?)`. */
public fun pyreonPadEnd(s: String, length: Long, pad: String = " "): String = s + pyreonPadFill(s, length, pad)

/**
 * JavaScript's `str.split(separator, limit?)` for a string separator. An EMPTY separator splits into UTF-16 code units
 * (`"a🙂".split("")` is three elements); Kotlin's own `split("")` adds an empty string at each end. An empty receiver
 * split by `""` is `[]`. A negative limit means no limit. (Twin of `PyreonSlice.swift`.)
 */
public fun pyreonSplit(s: String, separator: String, limit: Long? = null): List<String> {
    val parts = if (separator.isEmpty()) s.map { it.toString() } else s.split(separator)
    if (limit == null || limit < 0) return parts
    return parts.take(minOf(limit, Int.MAX_VALUE.toLong()).toInt())
}

/** `[...str]` / `Array.from(str)`: the string's CODE POINTS, as the web's string iterator yields them. */
public fun pyreonCodePoints(s: String): List<String> {
    val out = ArrayList<String>(s.length)
    var i = 0
    while (i < s.length) {
        val cp = s.codePointAt(i)
        val n = Character.charCount(cp)
        out.add(s.substring(i, i + n))
        i += n
    }
    return out
}

/**
 * JavaScript's `str.at(i)`: the UTF-16 unit at `i` (a negative index counts from the end) as a one-unit string, or
 * `null` out of range, as the web's `undefined`.
 */
public fun pyreonStringAt(s: String, i: Long): String? {
    val k = if (i < 0) s.length + i else i
    return if (k >= 0 && k < s.length) s[k.toInt()].toString() else null
}

/**
 * JavaScript's `str.codePointAt(i)`: the code point that starts at UTF-16 offset `i`, or `null` out of range.
 * `java.lang.String.codePointAt` throws there.
 */
public fun pyreonCodePointAt(s: String, i: Long): Long? =
    if (i >= 0 && i < s.length) s.codePointAt(i.toInt()).toLong() else null

/**
 * JavaScript's `str.substr(start, length?)`: `length` UTF-16 units from `start` (a negative start counts from the
 * end), clamped to the string.
 */
public fun pyreonSubstr(s: String, start: Long, length: Long? = null): String {
    val size = s.length.toLong()
    val lo = if (start < 0) maxOf(size + start, 0L) else minOf(start, size)
    val n = minOf(maxOf(length ?: size, 0L), size - lo)
    return if (n > 0) s.substring(lo.toInt(), (lo + n).toInt()) else ""
}

/**
 * The `(start, deleteCount)` JavaScript's `splice` / `toSpliced` act on: a negative start counts from the end, a
 * missing count removes to the end, and both are clamped to the list.
 */
internal fun pyreonSpliceBounds(size: Int, start: Long, deleteCount: Long?): Pair<Int, Int> {
    val lo = if (start < 0) maxOf(size + start, 0L) else minOf(start, size.toLong())
    return lo.toInt() to minOf(maxOf(deleteCount ?: size.toLong(), 0L), size - lo).toInt()
}

/**
 * JavaScript's `xs.splice(start, deleteCount?, ...items)`: removes and inserts in place, and gives the removed
 * elements.
 */
public fun <T> pyreonSplice(xs: MutableList<T>, start: Long, deleteCount: Long? = null, items: List<T> = emptyList()): List<T> {
    val (lo, n) = pyreonSpliceBounds(xs.size, start, deleteCount)
    val range = xs.subList(lo, lo + n)
    val removed = range.toList()
    range.clear()
    xs.addAll(lo, items)
    return removed
}

/** The elements `xs.splice(start, deleteCount?)` removes, without changing `xs` (a field's list is assigned anew). */
public fun <T> pyreonSpliceRemoved(xs: List<T>, start: Long, deleteCount: Long? = null): List<T> {
    val (lo, n) = pyreonSpliceBounds(xs.size, start, deleteCount)
    return xs.subList(lo, lo + n).toList()
}

/** JavaScript's `xs.toSpliced(start, deleteCount?, ...items)`: `splice` on a copy, which is the result. */
public fun <T> pyreonToSpliced(xs: List<T>, start: Long, deleteCount: Long? = null, items: List<T> = emptyList()): List<T> {
    val copy = xs.toMutableList()
    pyreonSplice(copy, start, deleteCount, items)
    return copy
}

/**
 * JavaScript's `xs.with(i, value)`: a copy with the element at `i` (a negative index counts from the end) replaced.
 * The web throws a `RangeError` for an index out of range; here the copy is returned unchanged.
 */
public fun <T> pyreonWith(xs: List<T>, i: Long, value: T): List<T> {
    val k = if (i < 0) xs.size + i else i
    if (k < 0 || k >= xs.size) return xs.toList()
    val copy = xs.toMutableList()
    copy[k.toInt()] = value
    return copy
}

/** JavaScript's `xs.fill(value, start?, end?)` on a copy: the bounds are read as `slice` reads them. */
public fun <T> pyreonFilled(xs: List<T>, value: T, start: Long = 0, end: Long? = null): List<T> {
    val (lo, hi) = pyreonSliceBounds(xs.size, start, end)
    val copy = xs.toMutableList()
    for (k in lo until hi) copy[k] = value
    return copy
}

/**
 * JavaScript's `xs.copyWithin(target, start, end?)` on a copy: the elements of `start..<end` written from `target`
 * on, never past the end (the length does not change). The bounds are read as `slice` reads them.
 */
public fun <T> pyreonCopiedWithin(xs: List<T>, target: Long, start: Long, end: Long? = null): List<T> {
    val (to, _) = pyreonSliceBounds(xs.size, target, null)
    val (from, stop) = pyreonSliceBounds(xs.size, start, end)
    val n = minOf(stop - from, xs.size - to)
    val copy = xs.toMutableList()
    for (k in 0 until n) copy[to + k] = xs[from + k]
    return copy
}

/** `xs.fill(…)` / `xs.copyWithin(…)` on a `MutableList`: its contents become `next`'s (same length). */
public fun <T> pyreonAssignAll(xs: MutableList<T>, next: List<T>) {
    for (k in next.indices) xs[k] = next[k]
}

/**
 * JavaScript's `str.normalize(form?)`: the Unicode normalization form named (`NFC` when omitted). The web throws a
 * `RangeError` for any other name; here the string is returned as it is.
 */
public fun pyreonNormalize(s: String, form: String = "NFC"): String = when (form) {
    "NFC" -> java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFC)
    "NFD" -> java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD)
    "NFKC" -> java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFKC)
    "NFKD" -> java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFKD)
    else -> s
}

/**
 * JavaScript's `str.lastIndexOf(search)`: the offset of the last match, or -1. An empty search matches at the
 * string's length, where Kotlin's own `lastIndexOf("")` answers `length - 1`.
 */
public fun pyreonLastIndexOf(s: String, search: String): Long =
    if (search.isEmpty()) s.length.toLong() else s.lastIndexOf(search).toLong()
