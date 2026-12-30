---
"@pyreon/hooks": minor
---

The options of `useGeolocation`, `useMap`, `useWebSocket` and `useClipboard` work on iOS and Android.

```tsx
const geo = useGeolocation({ enableHighAccuracy: true, timeout: 5_000, maximumAge: 60_000 })
const socket = useWebSocket('wss://example.com/feed', { maxMessages: 200 })
const map = useMap({ camera: { latitude: 50, longitude: 14, zoom: 9 } })
const { copy, copied } = useClipboard({ timeoutMs: 800 })
```

A value is written in the call, is a constant of the file, or is a prop. `autoConnect` of `useWebSocket` can be a prop too.

The options of these hooks and of `useFetch`, `useCounter`, `useKeyboard` and `useSecureStorage` can also be a constant of the file, and you can spread one: `useFetch(url, { ...POST, body })`.

An option that you leave out keeps the behaviour of the platform: `useGeolocation()` has no timeout on iOS and Android and does not check how old a position is. `start()` clears the `error` of the time before, as in a browser.

If a native build cannot keep an option, it stops and names the hook and the option: a name that the hook does not have, a spread of anything but a constant of the file, a signal, a camera or markers that are not written out, and `perUser` of `useDatabase` unless it is `false`.

Upgrade: manual — only if the native build stops at an option. Use a constant or a prop, or remove the option: it had no effect before.
