---
'@pyreon/hooks': minor
'@pyreon/native-compiler': patch
---

Add `useBackgroundTasks()`: named deferred work from one shared source, run by each platform's own mechanism. `schedule(name, run)` runs a task once as soon as the platform allows, `schedulePeriodic(name, everyMinutes, run)` repeats it (clamped to 15 minutes on every target), `cancel(name)` unschedules, and `isScheduled(name)`, `runs` and `lastRun` are reactive. Scheduling a name again replaces the earlier task.

- Android: WorkManager (unique one-off and periodic work per name). The task survives the app leaving the foreground; a run whose screen is not mounted is retried. Apps need `androidx.work:work-runtime` (the scaffold and the examples declare it).
- iOS: tasks run in-process (the main queue, a run-loop timer) while the screen is shown and are cancelled when it goes away. BGTaskScheduler is not used, and the compiler says so with a named warning.
- Web: idle time and an interval while the page is open, with a one-time development warning that the web has no background execution.

The native compiler's Swift and Kotlin type-gate stubs gain `PyreonBackgroundTasks` and `PyreonPayments.connectStore`, and the Swift reserved-name list is regenerated for the new runtime types.
