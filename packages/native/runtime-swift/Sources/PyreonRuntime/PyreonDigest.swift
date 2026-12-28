import Foundation

/// The words that SHA-256 starts with and adds in its rounds: the square and cube roots of the first 64 primes.
private let shaConstants: (start: [UInt32], rounds: [UInt32]) = {
    var primes: [Int] = []
    var n = 2
    while primes.count < 64 {
        if primes.allSatisfy({ n % $0 != 0 }) { primes.append(n) }
        n += 1
    }
    let word = { (root: Double) in UInt32(truncatingIfNeeded: UInt64(root * 4_294_967_296)) }
    return (primes.prefix(8).map { word(Double($0).squareRoot()) }, primes.map { word(cbrt(Double($0))) })
}()

/// The first 128 bits of the SHA-256 of `text`, as 32 hex digits: what the key of a query holds for the body that the
/// query sends, so two searches with different bodies are two queries.
///
/// The twin of `digestText` in `@pyreon/http`'s `body-key.ts`; `native-body-key-parity.test.ts` runs both over the
/// web's examples. Written out rather than taken from CryptoKit, which is on Apple platforms only.
public func pyreonDigest(_ text: String) -> String {
    var bytes = Array(text.utf8)
    let bits = UInt64(bytes.count) * 8
    bytes.append(0x80)
    while bytes.count % 64 != 56 { bytes.append(0) }
    for shift in stride(from: 56, through: 0, by: -8) { bytes.append(UInt8(truncatingIfNeeded: bits >> UInt64(shift))) }

    func rotate(_ x: UInt32, _ by: UInt32) -> UInt32 { (x >> by) | (x << (32 - by)) }
    let rounds = shaConstants.rounds
    var hash = shaConstants.start
    var w = [UInt32](repeating: 0, count: 64)
    for block in stride(from: 0, to: bytes.count, by: 64) {
        for i in 0..<16 {
            let at = block + i * 4
            w[i] = UInt32(bytes[at]) << 24 | UInt32(bytes[at + 1]) << 16 | UInt32(bytes[at + 2]) << 8 | UInt32(bytes[at + 3])
        }
        for i in 16..<64 {
            let x = w[i - 15]
            let y = w[i - 2]
            let s0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >> 3)
            let s1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >> 10)
            w[i] = w[i - 16] &+ s0 &+ w[i - 7] &+ s1
        }
        var s = hash
        for i in 0..<64 {
            let s1 = rotate(s[4], 6) ^ rotate(s[4], 11) ^ rotate(s[4], 25)
            let choice = (s[4] & s[5]) ^ (~s[4] & s[6])
            let t = s[7] &+ s1 &+ choice &+ rounds[i] &+ w[i]
            let s0 = rotate(s[0], 2) ^ rotate(s[0], 13) ^ rotate(s[0], 22)
            let majority = (s[0] & s[1]) ^ (s[0] & s[2]) ^ (s[1] & s[2])
            s = [t &+ s0 &+ majority, s[0], s[1], s[2], s[3] &+ t, s[4], s[5], s[6]]
        }
        for i in 0..<8 { hash[i] = hash[i] &+ s[i] }
    }
    return hash.prefix(4).map { word in
        let hex = String(word, radix: 16)
        return String(repeating: "0", count: 8 - hex.count) + hex
    }.joined()
}
