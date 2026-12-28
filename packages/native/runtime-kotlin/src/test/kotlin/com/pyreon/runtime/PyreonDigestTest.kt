// pyreonDigest must answer what `digestText` of @pyreon/http answers. A few of the web's examples; the native-compiler
// `native-body-key-parity.test.ts` runs both over all of them.

package com.pyreon.runtime

private fun expect(text: String, want: String) {
    val got = pyreonDigest(text)
    check(got == want) { "digest of \"$text\" should be $want, got=$got" }
}

fun main() {
    expect("", "e3b0c44298fc1c149afbf4c8996fb924")
    expect("json:{\"q\":\"a\"}", "973490cd1223b8f5e00fbb3f394e2de2")
    expect("json:{\"q\":\"b\"}", "5141ab114ee9c1de92e9fca53ffb8825")
    expect("Příliš žluťoučký kůň", "c138196469ecb343ba5d804e06a0d6e3")
    println("[PyreonDigestTest] all smoke tests passed")
}
