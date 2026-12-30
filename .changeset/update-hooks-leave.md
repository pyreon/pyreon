---
"@pyreon/core": minor
"@pyreon/reactivity": minor
"@pyreon/runtime-dom": minor
"@pyreon/vue-compat": minor
"@pyreon/cli": minor
---

`onUpdate()` and `onErrorCaptured()` leave `@pyreon/core`. An `effect()` and an `<ErrorBoundary>` do what they were for, and every app gets smaller.

`onUpdate()` ran only when an `effect()` of the component had run again, not when only the page changed. The `effect()` itself can do the work. What needs the page as it is after the change starts in `onMount()` and waits for `nextTick()`:

```tsx
onMount(() => {
  effect(() => {
    messages()
    nextTick().then(() => list.current?.lastElementChild?.scrollIntoView())
  })
})
```

`onErrorCaptured()` heard only of errors while a component was created. An `<ErrorBoundary>` also takes the errors of an update:

```tsx
<ErrorBoundary fallback={(error, reset) => <button onClick={reset}>Try again</button>}>
  <Chart />
</ErrorBoundary>
```

- To report errors and show nothing, use `registerErrorHandler()`.
- `onUpdated()` and `onErrorCaptured()` of `@pyreon/vue-compat` stay. `onUpdated()` outside the `setup()` of a component now says so in development and does nothing; there it used to follow the effects of a Pyreon component.
- A scope of `effectScope()` no longer has `addUpdateHook()` and `notifyEffectRan()`, and the type `LifecycleHooks` has only `mount` and `unmount`.

Upgrade: codemod core-update-hooks — it lists each use of `onUpdate` and `onErrorCaptured` with what takes its place, and rewrites nothing. The type checker names a use of `addUpdateHook`, `notifyEffectRan` or the two fields of `LifecycleHooks`: use an `effect()` in the scope.
