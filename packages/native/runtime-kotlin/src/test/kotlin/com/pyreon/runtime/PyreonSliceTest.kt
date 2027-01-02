// pyreonSlice must return exactly what JavaScript's `slice` returns — in
// particular for a negative bound held in a variable, which is the case Kotlin's
// own `drop` / `takeLast` throw on.

package com.pyreon.runtime

private fun <T> expect(got: T, want: T, what: String) {
    check(got == want) { "$what should be $want, got=$got" }
}

fun main() {
    val xs = listOf(1, 2, 3, 4, 5)
    expect(pyreonSlice(xs, 2), listOf(3, 4, 5), "slice(2)")
    expect(pyreonSlice(xs, -2), listOf(4, 5), "slice(-2)")
    expect(pyreonSlice(xs, 1, -1), listOf(2, 3, 4), "slice(1, -1)")
    expect(pyreonSlice(xs, 2, -2), listOf(3), "slice(2, -2)")
    expect(pyreonSlice(xs, -10), listOf(1, 2, 3, 4, 5), "slice(-10) clamps to the start")
    expect(pyreonSlice(xs, 10), emptyList<Int>(), "slice(10) clamps to the end")
    expect(pyreonSlice(xs, 3, 1), emptyList<Int>(), "start >= end is empty")
    expect(pyreonSlice(xs, -1, -3), emptyList<Int>(), "a negative start past a negative end is empty")
    expect(pyreonSlice("hello", 1, -1), "ell", "string slice(1, -1)")
    expect(pyreonSlice("hello", -3), "llo", "string slice(-3)")
    expect(pyreonSubstring("hello", 1, 3), "el", "substring(1, 3)")
    expect(pyreonSubstring("hi", 0, 10), "hi", "substring past the end clamps (Kotlin's own throws)")
    expect(pyreonSubstring("hello", 10), "", "substring(10) on a shorter string is empty")
    expect(pyreonSubstring("hello", -2, 2), "he", "a negative bound reads as 0")
    expect(pyreonSubstring("hello", 3, 1), "el", "start > end swaps")
    expect("a-b-c".pyreonReplace("-", "[\$&]"), "a[-]b-c", "replace() reads \$& as the match, and only the first one")
    expect("a-b-c".pyreonReplaceAll("-", "\$\$"), "a\$b\$c", "\$\$ is one \$")
    expect("a-b-c".pyreonReplaceAll("-", "\$`"), "aaba-bc", "\$` is the text before the match")
    expect("a-b-c".pyreonReplaceAll("-", "\$'"), "ab-cbcc", "\$' is the text after the match")
    expect("a-b".pyreonReplace("-", "\$1\$"), "a\$1\$b", "any other \$ stays")
    expect("abc".pyreonReplaceAll("", "-"), "-a-b-c-", "an empty search matches before every unit and at the end")
    expect("".pyreonReplaceAll("", "-"), "-", "an empty text has one empty match")
    expect("abc".pyreonReplace("x", "\$&"), "abc", "no match, no change")
    println("[PyreonSliceTest] all smoke tests passed")
}
