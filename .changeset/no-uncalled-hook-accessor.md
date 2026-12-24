---
'@pyreon/lint': minor
---

New rule `pyreon/no-uncalled-hook-accessor`: a hook's accessor that is not called

`!user`, `user === null`, `user.name` and a template string with the state of `useAuth`, `usePush`, `useGeolocation`, `useWebSocket`, `usePayments`, `useMap`, `useCrashReporter` or `useBackgroundTasks` read the function, not its value, and TypeScript accepts most of them. The rule reports them, and its fix writes the call.
