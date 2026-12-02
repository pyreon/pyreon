---
'@pyreon/native-compiler': minor
'@pyreon/native-cli': minor
'@pyreon/native-runtime-kotlin': minor
---

A string-literal union value now reaches every position typed by the union. A binding annotated with the union (`const m: Mode = 'off'`, `'on' as Mode`, `computed<Mode>(…)`) stays the String it was before, so every existing String use of it compiles and prints as before; where a parameter, prop, struct field, `.set(…)`, signal seed, array element, return or default is typed by the union, a literal is the case and any other String is looked up by its raw value (`Mode(rawValue:)` / `Mode.entries.firstOrNull { it.rawValue == … }`). Before, `show(m)` with `show(m: Mode)` did not compile. A string that is no member of the union (only reachable through a cast) becomes the union's first member natively; the web keeps the string.

An enum value (a `signal<Mode>`, a `Mode` parameter or prop, a struct field) read as a string is its original string on both targets: on iOS a text child rendered the case name (`listView` for `'list-view'`), and concatenation, a `string` parameter or prop, `String(x)` and String methods did not compile.

Upgrade notes (Android unless a bullet names iOS):

- Every generated enum class changes its declaration line: `enum class Filter { all, active }` is now `` enum class Filter(val rawValue: String) { `all`("all"), `active`("active"); override fun toString(): String = this.rawValue } ``. For a union of plain identifiers that line is the only change: same entry names, same JSON and storage format, same uses. The generated `PyreonChartEngine.kt` changes the same way for its four enums.
- A value that is not an identifier gets a plain entry name and `@SerialName` with the original string (`` @SerialName("list-view") `listView`("list-view") ``), so generated Kotlin that holds such a union names `@SerialName`, and `pyreon-native build`'s header now imports `kotlinx.serialization.SerialName` (plus `kotlinx.serialization.ExperimentalSerializationApi` and `kotlinx.serialization.json.JsonNames` in a file whose enum carries `@JsonNames`, below). A file compiled without that header needs those imports.
- Wire format: a value holding `. / : ; < > [ ] \` was written by 0.55 under its mangled entry name (`text_plain`, `v1_0`, `_settings`). It is now written as the original string (`text/plain`), what the web and iOS always wrote. The old name is still READ (`@JsonNames`), so JSON and `useStorage` data stored by an older build decodes. Residual: an older build cannot read data written by this one for such values, and an old name that equals another value of the same union, or another value's old name, is not accepted (it was a duplicate entry before, which did not compile).
- A value named like a member the enum declares itself (`name`, `ordinal`, `entries`, `rawValue` on Android; `rawValue`, `Type`, `Protocol` on iOS) gets a `_` suffix on its case name (`name_`) and keeps its raw value; such unions did not compile before. Every Kotlin entry is declared backticked, so a soft or modifier keyword (`context`, `open`, `value`, …) is a valid entry.
- A union with an empty-string value (`'' | 'asc'`) is now an enum on both targets (its case is `empty`); before, the whole union was dropped with a warning and every annotation naming it failed to compile. Two values that mangle to the same name (`'a.b' | 'a_b'`) get distinct names.
