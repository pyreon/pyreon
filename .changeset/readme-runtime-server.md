---
'@pyreon/runtime-server': patch
---

The README sends a streamed page as bytes: `renderToStream(…).pipeThrough(new TextEncoderStream())`. It also says what runs on the server: an `effect()` in a component body does, `onMount` does not.
