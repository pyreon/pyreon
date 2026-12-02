/**
 * The ONE case table for `matchLocale` on all three platforms. The web suite
 * (`locale-match.test.ts`) runs it directly; `scripts/gen-locale-data.ts`
 * renders it into the Swift and Kotlin suites (`native/tests`), which run it
 * against their ports, and the web suite fails when a rendered copy drifts.
 *
 * Expected results follow the CLDR data in `src/locale-data.ts`; the comments
 * name the rule that decides each group.
 */

/** `[requested, supported, defaultLocale, expected]`; lists are comma-separated. */
export type LocaleMatchCase = readonly [string, string, string, string]

export const LOCALE_MATCH_CASES: readonly LocaleMatchCase[] = [
  // Script: the likely script decides, and another script only when nothing matched in the user's.
  ['zh-Hant-TW', 'en,zh-Hans,zh-Hant', 'en', 'zh-Hant'],
  ['zh-Hant-TW', 'en,zh', 'en', 'zh'],
  ['zh-Hant-TW', 'en,zh-TW', 'en', 'zh-TW'],
  ['zh-TW', 'zh-Hans,zh-Hant', 'en', 'zh-Hant'],
  ['zh-HK', 'zh,zh-Hant', 'en', 'zh-Hant'],
  ['zh-CN', 'zh-Hant,zh', 'en', 'zh'],
  ['zh', 'zh-Hant,zh-Hans', 'en', 'zh-Hans'],
  ['zh-Hans-HK', 'zh-Hant,zh-Hans', 'en', 'zh-Hans'],
  ['zh-Hant-TW,en', 'en,zh-Hans', 'en', 'en'],
  ['zh-Hant-TW', 'en,zh-Hans', 'en', 'zh-Hans'],
  ['sr-Latn-RS', 'sr,sr-Latn', 'en', 'sr-Latn'],
  ['sr-Latn-RS,en', 'sr,en', 'en', 'en'],
  ['sr-Latn-RS', 'sr,en', 'en', 'sr'],
  ['sr-ME', 'sr-Cyrl,sr-Latn', 'en', 'sr-Latn'],
  ['sr-RS', 'sr-Latn,sr', 'en', 'sr'],
  ['sr', 'sr-Latn', 'en', 'sr-Latn'],
  ['az-IR', 'az-Latn,az-Arab', 'en', 'az-Arab'],
  // Chinese regions: zh-MO's CLDR parent is zh-Hant-HK; a bare zh-Hant is Taiwan.
  ['zh-HK', 'zh-Hans,zh-Hant', 'en', 'zh-Hant'],
  ['zh-MO', 'zh-TW,zh-HK', 'en', 'zh-HK'],
  ['zh-Hant-MO', 'zh-Hant-TW,zh-Hant-HK', 'en', 'zh-Hant-HK'],
  ['zh-Hant', 'zh-HK,zh-TW', 'en', 'zh-TW'],
  ['zh', 'zh-TW,zh-CN', 'en', 'zh-CN'],
  ['zh-SG', 'zh-Hant,zh-CN', 'en', 'zh-CN'],
  ['zh-TW', 'zh-HK,zh-Hant', 'en', 'zh-Hant'],
  // Portuguese: pt-AO, pt-MZ, pt-CH… inherit from pt-PT; a bare pt is Brazil.
  ['pt-BR', 'en,pt-PT', 'en', 'pt-PT'],
  ['pt-BR', 'pt-PT,pt-BR', 'en', 'pt-BR'],
  ['pt-PT', 'pt-BR,pt', 'en', 'pt'],
  ['pt', 'pt-PT,pt-BR', 'en', 'pt-BR'],
  ['pt-AO', 'pt-BR,pt-PT', 'en', 'pt-PT'],
  ['pt-MZ', 'pt-BR,pt', 'en', 'pt'],
  ['pt-MZ', 'pt-BR,pt-AO', 'en', 'pt-AO'],
  ['pt-CH', 'pt-BR,pt-PT', 'en', 'pt-PT'],
  ['pt-BR', 'pt-PT,pt-AO', 'en', 'pt-PT'],
  // Spanish: the Americas inherit from es-419; a bare es is Spain.
  ['es-419', 'es-MX,es', 'en', 'es'],
  ['es-419', 'es-MX,en', 'en', 'es-MX'],
  ['es-MX', 'en,es-ES,es-419', 'en', 'es-419'],
  ['es-AR', 'es-ES,es-MX', 'en', 'es-MX'],
  ['es-419', 'es-ES,es-MX', 'en', 'es-MX'],
  ['es-US', 'es-ES,es-419', 'en', 'es-419'],
  ['es-MX', 'es,es-419', 'en', 'es-419'],
  ['es-MX', 'es,es-ES', 'en', 'es'],
  ['es', 'es-419,es-ES', 'en', 'es-ES'],
  ['es', 'es-MX,es-AR', 'en', 'es-MX'],
  ['es-ES', 'es-419,es', 'en', 'es'],
  ['es-CO', 'es-ES,es-AR,es-MX', 'en', 'es-AR'],
  // English: most of the world inherits from en-001 (en-GB's parent), Europe through en-150; a bare en is the US.
  ['en-GB', 'en-US,en', 'fr', 'en'],
  ['en-GB', 'en-US,de', 'de', 'en-US'],
  ['en', 'de,en-US,en-GB', 'de', 'en-US'],
  ['en-Latn-US', 'en', 'fr', 'en'],
  ['en-AU', 'en-US,en-GB', 'en-US', 'en-GB'],
  ['en-IN', 'en-US,en-GB', 'en-US', 'en-GB'],
  ['en-NZ', 'en-US,en-001', 'en-US', 'en-001'],
  ['en-AT', 'en-US,en-150,en-001', 'en-US', 'en-150'],
  ['en-DE', 'en-US,en-GB', 'en-US', 'en-GB'],
  ['en-CA', 'en-GB,en-US', 'en-GB', 'en-US'],
  ['en', 'en-GB,en-US', 'en-GB', 'en-US'],
  ['en-US', 'en-GB,en-AU', 'en', 'en-GB'],
  ['en-GB', 'en-US,en-001', 'en', 'en-001'],
  ['en-150', 'en-US,en-GB', 'en', 'en-GB'],
  // Other languages: the likely region breaks the tie.
  ['fr', 'fr-CA,fr-FR', 'en', 'fr-FR'],
  ['fr-BE', 'fr-CA,fr-FR', 'en', 'fr-FR'],
  ['de', 'de-CH,de-AT,de-DE', 'en', 'de-DE'],
  ['de-CH', 'de-AT,de-DE', 'en', 'de-DE'],
  ['ar-SA', 'ar,ar-EG', 'en', 'ar'],
  ['ca-ES-valencia', 'ca,es', 'es', 'ca'],
  ['ca-ES', 'ca-ES-valencia,ca-ES', 'en', 'ca-ES'],
  // CLDR language aliases, on both sides.
  ['iw-IL', 'he,en', 'en', 'he'],
  ['he', 'iw', 'en', 'iw'],
  ['in', 'ms,id', 'en', 'id'],
  ['id', 'in,en', 'en', 'in'],
  ['ji', 'yi', 'en', 'yi'],
  ['jw', 'jv,en', 'en', 'jv'],
  ['mo', 'en,ro', 'en', 'ro'],
  ['ro-MD', 'en,mo', 'en', 'mo'],
  ['fil', 'en,tl', 'en', 'tl'],
  ['tl', 'en,fil', 'en', 'fil'],
  ['tl-PH', 'fil-PH', 'en', 'fil-PH'],
  ['sh', 'sr,sr-Latn,en', 'en', 'sr-Latn'],
  ['sh-RS', 'sr-Latn-RS,sr', 'en', 'sr-Latn-RS'],
  ['sh', 'sr', 'en', 'sr'],
  ['cmn', 'en,zh-Hans', 'en', 'zh-Hans'],
  ['cmn-TW', 'zh-Hans,zh-Hant', 'en', 'zh-Hant'],
  // Norwegian: nb and no are one written language to CLDR; nn (Nynorsk) is not equated.
  ['nb-NO', 'en,no', 'en', 'no'],
  ['no', 'en,nb', 'en', 'nb'],
  ['nb', 'no,nb', 'en', 'nb'],
  ['nb-NO', 'nb,no', 'en', 'nb'],
  ['no-NO', 'en,nb-NO', 'en', 'nb-NO'],
  ['nn', 'en,no', 'en', 'en'],
  // The user's order comes first.
  ['de-AT', 'en,cs', 'en', 'en'],
  ['cs-CZ,en-US', 'en,cs', 'en', 'cs'],
  ['en-AU,cs', 'en-US,cs', 'en', 'en-US'],
  ['de,fr-CA', 'fr-FR,en', 'en', 'fr-FR'],
  // Input: casing, `_`, extensions, private use, and what is not a tag.
  ['', 'en,cs', 'cs', 'cs'],
  ['fr', '', 'en', 'en'],
  ['en-us', 'EN-US,cs', 'cs', 'EN-US'],
  ['en_US', 'en-US', 'cs', 'en-US'],
  ['en-US-u-mu-celsius', 'en-US', 'cs', 'en-US'],
  ['x-private,*,fr-CA', 'fr,en', 'en', 'fr'],
  ['de', 'not a tag,de', 'en', 'de'],
  [' cs\t', 'en,cs', 'en', 'cs'],
  // Only ASCII forms a tag: a non-ASCII character rejects it on every platform alike.
  ['en-é', 'en,fr', 'fr', 'fr'],
  ['é,en', 'fr,en', 'fr', 'en'],
  ['en-é', 'en,fr', 'fr', 'fr'],
  ['Ko', 'ko,en', 'en', 'en'],
  [' cs', 'cs,en', 'en', 'en'],
  // An exact match on the raw strings (ASCII case-insensitive, outer ASCII space trimmed) comes first for each
  // preference, so a configured identifier that is no BCP 47 tag still matches itself; it takes no part in
  // fallback matching. `@pyreon/zero` accepts such locales and detected them on an exact match before.
  ['x-pirate', 'en,x-pirate', 'en', 'x-pirate'],
  ['X-PIRATE', 'en,x-Pirate', 'en', 'x-Pirate'],
  ['pt-br.v2', 'en,pt-br.v2', 'en', 'pt-br.v2'],
  ['zh1', 'en,zh1', 'en', 'zh1'],
  ['español', 'en,español', 'en', 'español'],
  ['e', 'en,e', 'en', 'e'],
  ['en-verylongvar', 'de,en-verylongvar', 'de', 'en-verylongvar'],
  [' x-pirate\t', 'en,x-pirate', 'en', 'x-pirate'],
  ['en-US', 'en-verylongvar,de', 'de', 'de'],
  ['de-AT,x-pirate', 'x-pirate,de', 'en', 'de'],
  ['Kx-pirate', 'kx-pirate,en', 'en', 'en'],
  // The requested side reads empty subtags leniently (a malformed header entry such as `en-` or `en--US`);
  // an empty first subtag is still no language.
  ['en-', 'zh-CN,zh-TW,en', 'zh-CN', 'en'],
  ['en--US', 'pt,en-US', 'pt', 'en-US'],
  ['-en', 'zh-CN,en', 'zh-CN', 'zh-CN'],
]

/** `[raw platform list separated by |, expected normalized list comma-separated]`. */
export const LOCALE_NORMALIZE_CASES: ReadonlyArray<readonly [string, string]> = [
  ['en_US|EN-us|zh-hant-tw|en-US-u-mu-celsius|x-private|*||sr-latn-rs|iw-IL|es-419', 'en-US,zh-Hant-TW,sr-Latn-RS,he-IL,es-419'],
  ['tl|sh-rs|mo|cmn-hant-tw|jw|in', 'fil,sr-Latn-RS,ro,zh-Hant-TW,jv,id'],
  ['sh-Cyrl|sh', 'sr-Cyrl,sr-Latn'],
  ['en-é|é|en', 'en'],
  ['cs', 'cs'],
  ['', ''],
]
