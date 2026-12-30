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
 * The last number that the counter of `for (let i = a; i < end; i++)` takes, when `end` is a number that may be broken:
 * `i < 2.5` ends with 2, `i <= 2.5` too. No turn is run up to a number that is none (`0 / 0`), so that is a number no
 * counter reaches. `down`: the loop counts down, with `>` or `>=`. (Twin of `PyreonSlice.swift`.)
 */
public fun pyreonLastTurn(end: Double, inclusive: Boolean, down: Boolean = false): Long = when {
    end.isNaN() -> if (down) Long.MAX_VALUE else Long.MIN_VALUE
    down -> (if (inclusive) Math.ceil(end) else Math.floor(end) + 1.0).toLong()
    else -> (if (inclusive) Math.floor(end) else Math.ceil(end) - 1.0).toLong()
}

/** The first number of such a counter: the next whole one in its direction, or for a number that is none one behind every end. */
public fun pyreonFirstTurn(start: Double, down: Boolean = false): Long = when {
    start.isNaN() -> if (down) Long.MIN_VALUE else Long.MAX_VALUE
    else -> (if (down) Math.floor(start) else Math.ceil(start)).toLong()
}

/**
 * How many entries `Array.from({ length: n }, …)` has, how often `repeat(n)` repeats, how long `padEnd(n)` makes a text:
 * the web cuts a fraction off and reads a number that is none as 0. Kotlin throws for one below zero, and there is no list
 * of an infinite length; both are 0 here.
 */
public fun pyreonLength(n: Double): Int = if (n.isInfinite()) 0 else pyreonLength(n.toLong())

public fun pyreonLength(n: Long): Int = n.coerceIn(0L, Int.MAX_VALUE.toLong()).toInt()

public fun pyreonLength(n: Int): Int = maxOf(n, 0)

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
