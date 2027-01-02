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
 * JavaScript's `str.split(separator, limit?)` for a string separator. An EMPTY separator splits into UTF-16 code units
 * (`"a🙂".split("")` is three elements); Kotlin's own `split("")` adds an empty string at each end. An empty receiver
 * split by `""` is `[]`. A negative limit means no limit. (Twin of `PyreonSlice.swift`.)
 */
public fun pyreonSplit(s: String, separator: String, limit: Long? = null): List<String> {
    val parts = if (separator.isEmpty()) s.map { it.toString() } else s.split(separator)
    if (limit == null || limit < 0) return parts
    return parts.take(minOf(limit, Int.MAX_VALUE.toLong()).toInt())
}

/**
 * JavaScript's `str.replace(search, replacement)` with a text to search for: the first match only. Kotlin's own
 * `replaceFirst` writes the replacement as it stands, where the web reads four marks in it: `$$` is a `$`, `$&` the
 * match, `` $` `` the text before it and `$'` the text after it.
 */
public fun String.pyreonReplace(search: String, replacement: String): String = pyreonReplaceText(this, search, replacement, false)

/** JavaScript's `str.replaceAll(search, replacement)` with a text to search for. An empty one matches before every unit and at the end. */
public fun String.pyreonReplaceAll(search: String, replacement: String): String = pyreonReplaceText(this, search, replacement, true)

private fun pyreonReplaceText(text: String, search: String, replacement: String, isEvery: Boolean): String {
    val out = StringBuilder()
    var from = 0
    var at = text.indexOf(search)
    while (at >= 0) {
        out.append(text, from, at)
        from = at + search.length
        var i = 0
        while (i < replacement.length) {
            val mark = if (replacement[i] == '$') replacement.getOrNull(i + 1) else null
            i += 2
            when (mark) {
                '$' -> out.append('$')
                '&' -> out.append(search)
                '`' -> out.append(text, 0, at)
                '\'' -> out.append(text, from, text.length)
                else -> {
                    i -= 1
                    out.append(replacement[i - 1])
                }
            }
        }
        // An empty search that has matched at the end has no further match.
        if (!isEvery || at == text.length) break
        at = text.indexOf(search, maxOf(from, at + 1))
    }
    return out.append(text, from, text.length).toString()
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
