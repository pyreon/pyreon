---
'@pyreon/http': minor
'@pyreon/upload': minor
'@pyreon/command': minor
'@pyreon/elements': minor
'@pyreon/kinetic': minor
'@pyreon/hooks': minor
'@pyreon/query': minor
'@pyreon/sync': minor
'@pyreon/lathe': minor
'@pyreon/a11y': minor
---

One name per concept: a time in milliseconds ends in `Ms`

`timeout` is `timeoutMs` (http, upload, kinetic, `useClipboard`), `delay` and `maxDelay` are `delayMs` and `maxDelayMs` (retry, reconnect and mock routes of http), `debounce` is `debounceMs` (command palette), `hoverDelay` and `throttleDelay` are `hoverDelayMs` and `throttleMs` (overlays), `interval` is `intervalMs` (kinetic stagger, `useTimeAgo`), `reconnectDelay` and `maxReconnectDelay` are `reconnectDelayMs` and `maxReconnectDelayMs` (`useSSE`, `useSubscription`), `maxBackoffMs` of the sync transport is `maxReconnectDelayMs`, `clearAfter` is `clearAfterMs` (`announce`, `RouteAnnouncer`), and in uploads `maxAge` of the resume store is `maxAgeMs`, `retryAfter` of an `UploadError` is `retryAfterMs` and `file.remaining()` is `file.remainingMs()`. The numbers stay the same.

`createResumeStore` throws when it gets `maxAge`: under that name the lifetime would not apply.

A name from a web standard stays: `timeout` of `useGeolocation`, `maxAge` of a cookie, `duration` of an animation.

The codemod `one-name-per-concept` renames them. By hand: the mock file that `lathe` generates takes `delayMs` instead of `delay`; generate it again and rename the option where you pass it.

Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept
