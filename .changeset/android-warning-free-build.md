---
'@pyreon/create-multiplatform': patch
'@pyreon/native-runtime-kotlin': patch
'@pyreon/flow': patch
'@pyreon/dnd': patch
---

A fresh multiplatform app builds warning-free on Android. The scaffold's `android/app/build.gradle.kts` adds the Pyreon source roots with `directories.addAll(...)` / `directories.add(...)` instead of `srcDir(...)`, which AGP 9 deprecates. The Kotlin sources every app compiles no longer warn: `@pyreon/native-runtime-kotlin` drops a redundant `toLong()` in the chart canvas, writes an invalid `Date` field as JSON `null` through the stable `JsonEncoder` API (other formats still get their own null, through one narrow opt-in), and reads the OkHttp response body in a form that compiles warning-free on both OkHttp 4.12 (apps scaffolded by create-multiplatform 0.52/0.53) and 5.x; `@pyreon/flow` draws quadratic edge segments with `Path.quadraticTo` (`quadraticBezierTo` is deprecated) and loses an always-true condition and a no-op elvis; `@pyreon/dnd` builds its drag-payload JSON format once instead of per drop. An existing app can make the same `srcDir` change in its own `android/app/build.gradle.kts`.
