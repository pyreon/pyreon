---
'@pyreon/i18n': patch
'@pyreon/native-compiler': patch
---

On iOS and Android `t()` fills a text as on the web:

- All placeholders in one pass, so a value that contains `{{name}}` itself stays as it is.
- Spaces inside the braces are allowed: `{{ name }}`.
- `null` reads `null`. A placeholder without a value stays, also when the value is `undefined`.
- A list, an object or a `Date` as a value is written as JSON, and a value of a string union as its string.

An optional value, a string union or an object in `t(key, { … })` now also builds for iOS.

Upgrade: a value that can be both `null` and `undefined` is a compile error in a native build that names it, because a Swift or Kotlin value has one `nil`. Give it one of the two, for example `nick ?? null`.
