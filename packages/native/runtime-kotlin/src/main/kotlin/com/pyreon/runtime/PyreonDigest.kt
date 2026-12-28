package com.pyreon.runtime

/**
 * 128 bits of [text] as 32 hex digits: what the key of a query holds for the body that the query sends, so two
 * searches with different bodies are two queries.
 *
 * The port of `digestText` in `@pyreon/http`'s `body-key.ts` (cyrb128, over UTF-16 units, 32-bit arithmetic that
 * wraps). `native-body-key-parity.test.ts` runs both over the web's examples. Not a cryptographic hash.
 */
fun pyreonDigest(text: String): String {
    val m1 = 597399067
    val m2 = 2869860233L.toInt()
    val m3 = 951274213
    val m4 = 2716044179L.toInt()
    var a = 1779033703
    var b = 3144134277L.toInt()
    var c = 1013904242
    var d = 2773480762L.toInt()
    for (char in text) {
        val unit = char.code
        a = b xor ((a xor unit) * m1)
        b = c xor ((b xor unit) * m2)
        c = d xor ((c xor unit) * m3)
        d = a xor ((d xor unit) * m4)
    }
    a = (c xor (a ushr 18)) * m1
    b = (d xor (b ushr 22)) * m2
    c = (a xor (c ushr 17)) * m3
    d = (b xor (d ushr 19)) * m4
    a = a xor b xor c xor d
    return listOf(a, b xor a, c xor a, d xor a).joinToString("") { Integer.toHexString(it).padStart(8, '0') }
}
