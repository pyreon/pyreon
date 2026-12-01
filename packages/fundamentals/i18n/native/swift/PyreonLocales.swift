// PyreonLocales — the iOS side of `@pyreon/i18n`'s `preferredLocales()` and
// `matchLocale()`. A line-for-line port of `src/locale-match.ts`; the Kotlin
// port (`PyreonLocales.kt`) is the same, and the three are held to one shared
// case table (`native/tests`, checked by the package's `locale-match.test.ts`).
//
//     matchLocale(preferredLocales(), ['en', 'cs'], 'en')
//     → PyreonLocales.match(PyreonLocales.preferred(), ["en", "cs"], "en")
//
// ## Which list
//
// `Locale.preferredLanguages`, not `Bundle.main.preferredLocalizations`.
// The bundle list is clipped to the `.lproj` localizations the app bundle
// ships, and a Pyreon app keeps its translations in its `messages` table, so
// that list would usually say "en" whatever the user reads.
// `preferredLanguages` reads `AppleLanguages` from the app's own defaults
// domain first, which is where iOS stores a per-app language chosen in
// Settings → <App> → Language, so the per-app choice comes first when there
// is one. iOS offers that setting only when the bundle declares more than one
// localization (`CFBundleLocalizations`). Changing the system or per-app
// language relaunches the app, so the list is read fresh at start.

import Foundation

public enum PyreonLocales {
    /// The user's preferred locales, most preferred first, normalized
    /// (canonical casing, extensions dropped, repeats removed).
    public static func preferred() -> [String] {
        normalize(Locale.preferredLanguages)
    }

    /// Normalizes a platform preference list; order kept.
    static func normalize(_ raw: [String]) -> [String] {
        var out: [String] = []
        for entry in raw {
            if let tag = parse(entry)?.tag, !out.contains(tag) { out.append(tag) }
        }
        return out
    }

    struct PyreonLocaleTag {
        let subtags: [String]
        let tag: String
        let language: String
        let region: String
        /// Explicit script, else the language's likely script, else "" (unknown).
        let script: String
    }

    static let languageAliases: [String: String] = ["iw": "he", "in": "id", "ji": "yi"]

    // <likely-scripts>
    static let likelyScripts: [String: (String, [String: String])] = [
        "zh": ("Hans", ["TW": "Hant", "HK": "Hant", "MO": "Hant"]),
        "sr": ("Cyrl", ["ME": "Latn"]),
        "uz": ("Latn", ["AF": "Arab"]),
        "az": ("Latn", ["IR": "Arab"]),
        "pa": ("Guru", ["PK": "Arab"]),
    ]
    // </likely-scripts>

    private static func isLetters(_ s: Substring) -> Bool {
        s.unicodeScalars.allSatisfy { $0.value >= 97 && $0.value <= 122 }
    }

    private static func isDigits(_ s: Substring) -> Bool {
        s.unicodeScalars.allSatisfy { $0.value >= 48 && $0.value <= 57 }
    }

    static func parse(_ raw: String) -> PyreonLocaleTag? {
        let lowered = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let parts = lowered.split(separator: "-", omittingEmptySubsequences: false)
            .flatMap { $0.split(separator: "_", omittingEmptySubsequences: false) }
        var subtags: [String] = []
        var region = ""
        var explicitScript = ""
        for (i, part) in parts.enumerated() {
            if part.count == 1 { break }
            if part.count > 8 || part.isEmpty || !part.unicodeScalars.allSatisfy({ ($0.value >= 97 && $0.value <= 122) || ($0.value >= 48 && $0.value <= 57) }) {
                return nil
            }
            if i == 0 {
                if part.count < 2 || !isLetters(part) { return nil }
                subtags.append(languageAliases[String(part)] ?? String(part))
            } else if part.count == 4 && isLetters(part) && i == 1 {
                explicitScript = part.prefix(1).uppercased() + part.dropFirst()
                subtags.append(explicitScript)
            } else if region.isEmpty
                && (subtags.count == 1 || (subtags.count == 2 && !explicitScript.isEmpty))
                && ((part.count == 2 && isLetters(part)) || (part.count == 3 && isDigits(part)))
            {
                region = part.uppercased()
                subtags.append(region)
            } else {
                subtags.append(String(part))
            }
        }
        guard let language = subtags.first else { return nil }
        var script = explicitScript
        if script.isEmpty, let likely = likelyScripts[language] {
            script = likely.1[region] ?? likely.0
        }
        return PyreonLocaleTag(subtags: subtags, tag: subtags.joined(separator: "-"), language: language, region: region, script: script)
    }

    private static func scriptsAgree(_ a: PyreonLocaleTag, _ b: PyreonLocaleTag) -> Bool {
        a.script == b.script || a.script.isEmpty || b.script.isEmpty
    }

    private static func parents(_ tag: PyreonLocaleTag) -> [String] {
        var out: [String] = []
        var n = tag.subtags.count - 1
        while n >= 1 {
            out.append(tag.subtags[0..<n].joined(separator: "-"))
            n -= 1
        }
        return out
    }

    /// The best of `supported` for the `requested` list (most preferred first),
    /// or `defaultLocale`. Same rules as the web `matchLocale`.
    public static func match(_ requested: [String], _ supported: [String], _ defaultLocale: String) -> String {
        let wanted = requested.compactMap { parse($0) }
        let offered: [(String, PyreonLocaleTag)] = supported.compactMap { value in parse(value).map { (value, $0) } }
        func find(_ accept: (PyreonLocaleTag) -> Bool) -> String? {
            for (value, tag) in offered where accept(tag) { return value }
            return nil
        }
        // Pass 1: each preference, in order, in its own script.
        for want in wanted {
            if let exact = find({ $0.tag == want.tag }) { return exact }
            for parent in parents(want) {
                if let hit = find({ $0.tag == parent && scriptsAgree($0, want) }) { return hit }
            }
            if !want.region.isEmpty,
               let sameRegion = find({ $0.language == want.language && $0.region == want.region && scriptsAgree($0, want) })
            {
                return sameRegion
            }
            if let sibling = find({ $0.language == want.language && scriptsAgree($0, want) }) { return sibling }
        }
        // Pass 2: the same language in another script.
        for want in wanted {
            for parent in parents(want) {
                if let hit = find({ $0.tag == parent }) { return hit }
            }
            if let sameLanguage = find({ $0.language == want.language }) { return sameLanguage }
        }
        return defaultLocale
    }
}
