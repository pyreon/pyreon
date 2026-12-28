/// 128 bits of `text` as 32 hex digits: what the key of a query holds for the body that the query sends, so two
/// searches with different bodies are two queries.
///
/// The port of `digestText` in `@pyreon/http`'s `body-key.ts` (cyrb128, over UTF-16 units, 32-bit arithmetic that
/// wraps). `native-body-key-parity.test.ts` runs both over the web's examples. Not a cryptographic hash.
public func pyreonDigest(_ text: String) -> String {
    var a: UInt32 = 1_779_033_703
    var b: UInt32 = 3_144_134_277
    var c: UInt32 = 1_013_904_242
    var d: UInt32 = 2_773_480_762
    for code in text.utf16 {
        let unit = UInt32(code)
        a = b ^ ((a ^ unit) &* 597_399_067)
        b = c ^ ((b ^ unit) &* 2_869_860_233)
        c = d ^ ((c ^ unit) &* 951_274_213)
        d = a ^ ((d ^ unit) &* 2_716_044_179)
    }
    a = (c ^ (a >> 18)) &* 597_399_067
    b = (d ^ (b >> 22)) &* 2_869_860_233
    c = (a ^ (c >> 17)) &* 951_274_213
    d = (b ^ (d >> 19)) &* 2_716_044_179
    a ^= b ^ c ^ d
    return [a, b ^ a, c ^ a, d ^ a].map { lane in
        let hex = String(lane, radix: 16)
        return String(repeating: "0", count: 8 - hex.count) + hex
    }.joined()
}
