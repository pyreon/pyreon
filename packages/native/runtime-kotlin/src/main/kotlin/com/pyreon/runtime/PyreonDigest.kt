package com.pyreon.runtime

import java.security.MessageDigest

/**
 * The first 128 bits of the SHA-256 of [text], as 32 hex digits: what the key of a query holds for the body that the
 * query sends, so two searches with different bodies are two queries.
 *
 * The twin of `digestText` in `@pyreon/http`'s `body-key.ts`; `native-body-key-parity.test.ts` runs both over the
 * web's examples.
 */
fun pyreonDigest(text: String): String =
    MessageDigest.getInstance("SHA-256")
        .digest(text.toByteArray(Charsets.UTF_8))
        .take(16)
        .joinToString("") { (it.toInt() and 0xFF).toString(16).padStart(2, '0') }
