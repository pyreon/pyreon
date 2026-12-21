---
'@pyreon/native-compiler': patch
---

Native validation spends less time starting compilers. `validateKotlinFiles` now compiles through the warm Kotlin compiler daemon, as `validateKotlin` already did, instead of starting a `kotlinc` JVM for each call. A test run shares one Swift module cache for all its `swiftc` checks instead of building Foundation's and SwiftUI's modules again for every check. The cache is set through `PYREON_SWIFT_MODULE_CACHE`; without it, each check still gets its own temporary cache. Finding the Kotlin compiler jars now lives in one place (`findKotlinLib`), which covers `KOTLIN_HOME`, the distribution zip, Homebrew's `libexec` layout and wrapper scripts. When the daemon cannot start, it prints one line naming the directories it searched and the `KOTLIN_HOME` variable that fixes the problem.
