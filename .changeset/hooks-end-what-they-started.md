---
"@pyreon/hooks": minor
---

What a hook started ends with its component, no matter when it was started. `usePush()` disconnects when the component is removed: the function that `register` returned runs once, then or at an earlier `push.stop()`. Before, the push service stayed connected until the app called `push.stop()`. A call that comes after the component is removed, for example behind an `await`, starts nothing: `start()` of `usePush`, `useCrashReporter`, `useGeolocation`, `useDeviceMotion` and `useAudioRecorder`, `speak()` of `useSpeech`, `request()` of `useWakeLock`, `connect()` of `useWebSocket`, `scan()` of `useBluetooth`, `schedule()` and `schedulePeriodic()` of `useBackgroundTasks`, `lock()` of `useScrollLock`.

Upgrade: manual — if push, a recording or a socket should go on when a page or a dialog closes, call the hook in the top component and pass the result down. Everything else needs no change.
