---
'@pyreon/native-compiler': patch
'@pyreon/query': patch
'@pyreon/feature': patch
---

A strict comparison with `null` or `undefined` means the same in a condition as in a value (#5310). iOS and Android have one nil, so `d === undefined` over a value that may also be `null` cannot give the web's answer. As a value it was already a compile error. As the condition of an `if`, a `while`, a ternary, `&&` or `||` it was emitted as a test for either nil, with no message. It is now the same compile error, which names the value and the comparison. It also covers an optional field or parameter that may be `null` (`a?: string | null` with `p.a === null`), because an absent `a` is `undefined` on the web.

Asking for both nils of one value is allowed in every position and lowers as the loose test: `d === null || d === undefined` is `d == null`, and `d !== undefined && d !== null` is `d != null`. Android refused most of these. The value can be a signal, a computed, a stored value (`useStorage`) or a field of a hook that is read by a call (`q.error()`), and another test can stand between the two: `s() === null || s() === 'x' || s() === undefined`.

A ternary that reads the value past `||` builds on iOS, with two tests or more: `d === null || d === 'x' ? '' : d`, `d === null || d === '' || !on ? '-' : d`. Before, Swift rejected it, because the last branch was still optional.

An early `return` in `onSuccess`, `onError` or `onSettled` of a mutation builds on Android.

A file with Windows line ends (CRLF) and no semicolons compiles when its last import is a type or a hook of the app.

An error from the Swift or Kotlin emit now starts with the file, the line and the column: `[Pyreon] src/App.tsx:12:7: …`. In errors and in warnings it is the place in the file as you wrote it, also when the file imports a type or a hook or destructures its props. In Plain Mode the line is the one you wrote, and the column can be off.

To fix a refused comparison, compare loosely (`== null`), or give the type one kind of nil.

The `error()` of a query, an infinite query, a mutation and a hook of `defineFeature` is typed `null` while there is none, as on the web, and so is the `error` that `onSettled` receives: `q.error() === null` compiles, and `q.error() === undefined`, which is never true on the web, is a compile error. An app with that line compiled before: write `q.error() === null` or `q.error() == null`.
