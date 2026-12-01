// PyreonLocales — the Android side of `@pyreon/i18n`'s `preferredLocales()`
// and `matchLocale()`. A line-for-line port of `src/locale-match.ts`; the Swift
// port (`PyreonLocales.swift`) is the same, and the three are held to one
// shared case table (`native/tests`, checked by the package's
// `locale-match.test.ts`).
//
//     matchLocale(preferredLocales(), ['en', 'cs'], 'en')
//     → PyreonLocales.match(PyreonLocales.preferred(), listOf("en", "cs"), "en")
//
// ## Which list
//
// `LocaleList.getDefault()` (platform API 24, below the minSdk 26): the
// user's ordered system languages. A per-app language (API 33 `LocaleManager`,
// or AppCompat's `setApplicationLocales` on older releases) is applied to the
// app's configuration, and the framework copies that configuration's locale
// list into `LocaleList.getDefault()`, so the per-app choice comes first when
// there is one, with no Context and no AppCompat dependency. A language change
// recreates the activity (unless the app opts out with
// `android:configChanges="locale"`), so the list is read fresh at start.

package com.pyreon.runtime

object PyreonLocales {
    /**
     * Where the raw list comes from. The platform list on a device; replaceable
     * so the dependency-free JVM test harness can run the normalisation (the
     * same arrangement as `PyreonTimers.scheduler`).
     */
    internal var source: () -> List<String> = { android.os.LocaleList.getDefault().toLanguageTags().split(",") }

    /** The user's preferred locales, most preferred first, normalized (canonical casing, extensions dropped, repeats removed). */
    fun preferred(): List<String> = normalize(source())

    /** Normalizes a platform preference list; order kept. */
    internal fun normalize(raw: List<String>): List<String> {
        val out = ArrayList<String>()
        for (entry in raw) {
            val tag = parse(entry)?.tag ?: continue
            if (!out.contains(tag)) out.add(tag)
        }
        return out
    }

    internal class PyreonLocaleTag(
        val subtags: List<String>,
        val tag: String,
        val language: String,
        val region: String,
        /** Explicit script, else the language's likely script, else "" (unknown). */
        val script: String,
    )

    private val languageAliases: Map<String, String> = mapOf("iw" to "he", "in" to "id", "ji" to "yi")

    // <likely-scripts>
    internal val likelyScripts: Map<String, Pair<String, Map<String, String>>> = mapOf(
        "zh" to ("Hans" to mapOf("TW" to "Hant", "HK" to "Hant", "MO" to "Hant")),
        "sr" to ("Cyrl" to mapOf("ME" to "Latn")),
        "uz" to ("Latn" to mapOf("AF" to "Arab")),
        "az" to ("Latn" to mapOf("IR" to "Arab")),
        "pa" to ("Guru" to mapOf("PK" to "Arab")),
    )
    // </likely-scripts>

    private fun isLetters(s: String): Boolean = s.all { it in 'a'..'z' }

    private fun isDigits(s: String): Boolean = s.all { it in '0'..'9' }

    internal fun parse(raw: String): PyreonLocaleTag? {
        val parts = raw.trim().lowercase().split('-', '_')
        val subtags = ArrayList<String>()
        var region = ""
        var explicitScript = ""
        for ((i, part) in parts.withIndex()) {
            if (part.length == 1) break
            if (part.length > 8 || part.isEmpty() || !part.all { it in 'a'..'z' || it in '0'..'9' }) return null
            if (i == 0) {
                if (part.length < 2 || !isLetters(part)) return null
                subtags.add(languageAliases[part] ?: part)
            } else if (part.length == 4 && isLetters(part) && i == 1) {
                explicitScript = part.substring(0, 1).uppercase() + part.substring(1)
                subtags.add(explicitScript)
            } else if (
                region.isEmpty() &&
                (subtags.size == 1 || (subtags.size == 2 && explicitScript.isNotEmpty())) &&
                ((part.length == 2 && isLetters(part)) || (part.length == 3 && isDigits(part)))
            ) {
                region = part.uppercase()
                subtags.add(region)
            } else {
                subtags.add(part)
            }
        }
        val language = subtags.firstOrNull() ?: return null
        var script = explicitScript
        if (script.isEmpty()) {
            val likely = likelyScripts[language]
            if (likely != null) script = likely.second[region] ?: likely.first
        }
        return PyreonLocaleTag(subtags, subtags.joinToString("-"), language, region, script)
    }

    private fun scriptsAgree(a: PyreonLocaleTag, b: PyreonLocaleTag): Boolean = a.script == b.script || a.script.isEmpty() || b.script.isEmpty()

    private fun parents(tag: PyreonLocaleTag): List<String> {
        val out = ArrayList<String>()
        var n = tag.subtags.size - 1
        while (n >= 1) {
            out.add(tag.subtags.subList(0, n).joinToString("-"))
            n--
        }
        return out
    }

    /** The best of [supported] for the [requested] list (most preferred first), or [defaultLocale]. Same rules as the web `matchLocale`. */
    fun match(requested: List<String>, supported: List<String>, defaultLocale: String): String {
        val wanted = requested.mapNotNull { parse(it) }
        val offered = supported.mapNotNull { value -> parse(value)?.let { value to it } }
        fun find(accept: (PyreonLocaleTag) -> Boolean): String? {
            for ((value, tag) in offered) if (accept(tag)) return value
            return null
        }
        // Pass 1: each preference, in order, in its own script.
        for (want in wanted) {
            find { it.tag == want.tag }?.let { return it }
            for (parent in parents(want)) {
                find { it.tag == parent && scriptsAgree(it, want) }?.let { return it }
            }
            if (want.region.isNotEmpty()) {
                find { it.language == want.language && it.region == want.region && scriptsAgree(it, want) }?.let { return it }
            }
            find { it.language == want.language && scriptsAgree(it, want) }?.let { return it }
        }
        // Pass 2: the same language in another script.
        for (want in wanted) {
            for (parent in parents(want)) {
                find { it.tag == parent }?.let { return it }
            }
            find { it.language == want.language }?.let { return it }
        }
        return defaultLocale
    }
}
