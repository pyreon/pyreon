---
'@pyreon/create-multiplatform': patch
'@pyreon/native-runtime-kotlin': patch
'@pyreon/flow': patch
'@pyreon/dnd': patch
---

A fresh multiplatform app builds warning-free on Android. The scaffold's `android/app/build.gradle.kts` adds the Pyreon source roots with `directories.addAll(...)` / `directories.add(...)` instead of `srcDir(...)`, which AGP 9 deprecates. The Kotlin sources every app compiles no longer warn: `@pyreon/native-runtime-kotlin` drops a redundant `toLong()` in the chart canvas, writes an invalid `Date` field as JSON `null` through the stable `JsonEncoder` API instead of the experimental `Encoder.encodeNull()` (same output), and reads an OkHttp 5 response body without a needless safe call (OkHttp 5, which apps pin, never returns a null body); `@pyreon/flow` draws quadratic edge segments with `Path.quadraticTo` (`quadraticBezierTo` is deprecated) and loses an always-true condition and a no-op elvis; `@pyreon/dnd` builds its drag-payload JSON format once instead of per drop. An existing app can make the same `srcDir` change in its own `android/app/build.gradle.kts`.
