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

A value is written in the call, is a constant of the file, or is a prop. `autoConnect` of `useWebSocket` can be a prop too. Later, `map.setCamera({ ...map.camera(), zoom: 3 })` changes one value of the camera.

The options of these hooks and of `useFetch`, `useCounter`, `useKeyboard` and `useSecureStorage` can also be a constant of the file, and you can spread one: `useFetch(url, { ...POST, body })`.

**This changes requests that iOS and Android send.** A `method`, `headers` or `body` that `useFetch` takes from a constant of the file is now sent as you wrote it. Until 0.62, `useFetch(url, POST)` and `{ method: VERB }` were sent as a `GET`, headers from a constant were left out, both with a warning, and what a spread added was left out without one.

An option that you leave out keeps the behaviour of the platform: `useGeolocation()` has no timeout on iOS and Android and does not check how old a position is. `start()` clears the `error` of the time before, as in a browser.

If a native build cannot keep an option, it stops and names the hook and the option:

- a name that the hook does not have, or a spread of anything but a constant of the file;
- a signal, and a camera or markers that are not written out;
- in `useFetch`, a `method`, `headers` or a whole options object that is only known while the app runs, a header value or a `body` that is no string, and a method other than `GET`, `POST`, `PUT`, `PATCH` and `DELETE`. Before, the request was sent without it, with a warning;
- in `useSecureStorage`, an `accessibility` that is only known while the app runs. Before, the secret was stored with the default class, with a warning;
- `perUser` of `useDatabase`, unless it is `false`;
- a constant of the file that uses a name which the component has for something else.

Two things still only give a warning: `useKeyboard` leaves out a shortcut with `event: 'keyup'` or a `target`, and `useFetch` ignores what only a browser has, like `credentials`.

Upgrade: manual. Check the requests of `useFetch` that take their `method` or `headers` from a constant: iOS and Android send them now. If the native build stops at an option, write it in the call, as a constant or as a prop.
