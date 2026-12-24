---
'@pyreon/reactivity': minor
'@pyreon/router': minor
'@pyreon/sync': minor
'@pyreon/elements': minor
'@pyreon/runtime-dom': minor
'@pyreon/vue-compat': minor
'@pyreon/storage': minor
'@pyreon/command': minor
'@pyreon/hooks': minor
'@pyreon/http': minor
'@pyreon/auth': minor
---

One name per concept: `dispose()`, `by`, `serialize`, `enabled`, `supported`, and one options object

- An object ends with `dispose()`: `scope.stop()`, `blocker.remove()` and `doc.destroy()` (sync) were three names for it. A router still ends with `destroy()`.
- The identity of an item is `by`: `itemKey` of `<List>` and `<Iterator>`, `keyFn` of `<TransitionGroup>`.
- storage: `serializer` and `deserializer` are `serialize` and `deserialize`; a call that still passes one of the former names throws. Command ranker: `cacheSize` is `maxCacheSize`.
- hooks: `active` of `useFocusTrap` and `useInertOthers` is `enabled`; `isAvailable()` and `available()` of the device hooks are `supported()`.
- http: `getRequest()` is `getAmbientRequest()`.
- Settings are one object after the required arguments: `useIdle({ timeoutMs })`, `useWindowResize({ debounceMs })`, `useEventListener(event, handler, { target })`, `useIsActive(path, { exact })`, and `fetch`, `now` and `maxAge` of the functions of @pyreon/auth, which throw `invalid_option` for a function or a number in place of the object.

The codemod `one-name-per-concept` makes these edits.

Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept
