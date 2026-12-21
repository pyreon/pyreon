---
'@pyreon/native-compiler': patch
---

Native: names and unions that did not build now lower.

- `type Locale = (typeof LOCALES)[number]` over an `as const` string list is the same native enum as the written-out union (#5017).
- A value written into a map or array of union values by index (`r['a'] = 'list-view'`), a literal key on a map keyed by a union (`counts['b-x']`), and `new Map<K, V>(xs.map(…))` with a case literal are written against the enum (#5022). On Kotlin, a text child `{m ?? 'none'}` over an optional enum renders the raw value instead of spelling a case that does not exist.
- A primitive imported under another name (`import { Video as Clip } from '@pyreon/primitives'`) lowers as the exported primitive (#5268).
- A type name that is not an identifier (`Book$`) is spelled the same at every use as at its declaration, on both targets; two names that spell the same on Swift are named (#5269).
- Effect dependencies see reads inside template literals, `await`, `JSON.parse` / `JSON.stringify` and `new Map` / `new Set` arguments, and an expression kind the walker does not know fails loudly (#5233).
- `check --typecheck` names a runtime helper it cannot link (the runtime is missing, or older than the compiler) instead of failing with `cannot find 'pyreonAdd' in scope`.
