// pyreonNumberString must print exactly what JavaScript's `String(number)`
// prints for every value a template literal or a chart label can carry —
// the whole point is that iOS, Android and the web read the same.

package com.pyreon.runtime

private fun expectString(value: Number, want: String) {
    val got = pyreonNumberString(value)
    check(got == want) { "pyreonNumberString($value) should be $want, got=$got" }
}

fun main() {
    expectString(7.0, "7")
    expectString(-3.0, "-3")
    expectString(-0.0, "0")
    expectString(1.5, "1.5")
    expectString(0.1, "0.1")
    expectString(1709251200000.0, "1709251200000")
    expectString(1e20, "100000000000000000000")
    expectString(Double.NaN, "NaN")
    expectString(Double.POSITIVE_INFINITY, "Infinity")
    expectString(Double.NEGATIVE_INFINITY, "-Infinity")
    expectString(42, "42")
    expectString(1709251200000L, "1709251200000")
    // pyreonRound is JavaScript's Math.round; the iOS emit calls the same function (#4258).
    check(pyreonRound(2.5) == 3.0) { "round(2.5)" }
    check(pyreonRound(-2.5) == -2.0) { "round(-2.5)" }
    check(pyreonRound(0.49999999999999994) == 0.0) { "round(0.49999999999999994)" }
    check(pyreonRound(4503599627370497.0) == 4503599627370497.0) { "round(2^52 + 1)" }
    check(pyreonRound(1e300) == 1e300) { "round(1e300)" }
    check(1.0 / pyreonRound(-0.4) == Double.NEGATIVE_INFINITY) { "round(-0.4) is -0" }
    check(pyreonRound(Double.NaN).isNaN()) { "round(NaN)" }
    check(pyreonRound(Double.POSITIVE_INFINITY) == Double.POSITIVE_INFINITY) { "round(Infinity)" }
    check((pyreonRound(Double.NaN) + 1.0).toLong() == 0L) { "round(NaN) + 1 stored" }
    // The answers are those of JavaScript's Number.prototype.toPrecision; the Swift twin has the same table.
    val precision = listOf(
        Triple(123.456, 4, "123.5"), Triple(123.456, 2, "1.2e+2"), Triple(123.456, 9, "123.456000"), Triple(2.5, 1, "3"),
        Triple(1.45, 2, "1.4"), Triple(9.99, 2, "10"), Triple(99.99, 3, "100"), Triple(0.00015, 1, "0.0001"),
        Triple(0.000001234, 2, "0.0000012"), Triple(0.0000001234, 2, "1.2e-7"), Triple(-1.5, 3, "-1.50"),
        Triple(0.0, 1, "0"), Triple(0.0, 3, "0.00"), Triple(-0.0, 2, "0.0"), Triple(1e21, 3, "1.00e+21"),
        Triple(0.1, 21, "0.100000000000000005551"), Triple(java.lang.Double.MIN_VALUE, 3, "4.94e-324"),
        Triple(Double.NaN, 3, "NaN"), Triple(Double.NEGATIVE_INFINITY, 3, "-Infinity"),
        Triple(1234567L, 3, "1.23e+6"), Triple(5L, 3, "5.00"),
    )
    for ((x, digits, want) in precision) {
        val got = pyreonToPrecision(x, digits)
        check(got == want) { "$x.toPrecision($digits) should be $want, got=$got" }
    }
    println("[PyreonNumberTest] all smoke tests passed")
}
