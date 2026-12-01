---
'@pyreon/hooks': minor
'@pyreon/native-cli': minor
'@pyreon/native-compiler': patch
---

Add `useBackgroundTasks()`: named deferred work from one shared source, run by each platform's own mechanism. `schedule(name, run)` runs a task once as soon as the platform allows, `schedulePeriodic(name, everyMinutes, run)` repeats it (clamped to 15 minutes on every target), `cancel(name)` unschedules, and `isScheduled(name)`, `runs` and `lastRun` are reactive. Scheduling a name again replaces the earlier task.

- Android: WorkManager (unique one-off and periodic work per name). The task survives the app leaving the foreground; a run whose screen is not mounted is retried. The WorkManager edge is USE-gated: it lives in `native/kotlin-background`, declared under the new `pyreon.native.kotlinOptIn` field, and `pyreon-native wire` wires it, its artifact (`androidx.work:work-runtime`) and its R8 rule (keep the Room database constructor WorkManager opens by reflection) only into an app whose source uses `useBackgroundTasks`. An app that never calls the hook gets no WorkManager, no startup initializer and no keep rule.

`pyreon-native wire --android-out=<dir>/pyreon-native.srcdirs` now also writes `pyreon-native.dependencies` (Maven artifacts) and `pyreon-native-rules.pro` (R8 rules) beside it, for the opt-in capabilities the app's source (`--app-source`, default `<app>/src`) uses. When the app uses one and its `build.gradle.kts` reads neither file, `wire` exits 2 and names the two blocks to add.

Upgrade: nothing changes for an app that does not use `useBackgroundTasks`. An existing Android app (scaffolded before this release) that starts using it must add the two blocks a new app has in `android/app/build.gradle.kts`: in `dependencies { }`, read `pyreon-native.dependencies` and call `implementation(it)` for each line; in the release build type, `proguardFile("pyreon-native-rules.pro")` when the file exists. `wire` refuses the build with that instruction until it does.
- iOS: tasks run in-process (the main queue, a run-loop timer) while the screen is shown and are cancelled when it goes away. BGTaskScheduler is not used, and the compiler says so with a named warning.
- Web: idle time and an interval while the page is open, with a one-time development warning that the web has no background execution.

The native compiler's Swift and Kotlin type-gate stubs gain `PyreonBackgroundTasks` and `PyreonPayments.connectStore`, and the Swift reserved-name list is regenerated for the new runtime types.
