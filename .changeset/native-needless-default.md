---
"@pyreon/native-compiler": patch
---

Native: a default for a value that is always there is left out, so Xcode and Gradle no longer warn about it. `props.data.items ?? []`, `props.data?.items ?? []`, `count() ?? 0` and `row.name ?? 'x'` are written as the value alone when their type is not optional. A union of words with such a default, `props.mode ?? 'grid'`, compiles on iOS now. Whatever can be absent keeps its default.
