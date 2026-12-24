---
'@pyreon/zero': patch
---

`<Script>{code()}</Script>` runs the code. An inline script with a call or a signal in it got the source text of a function instead, so nothing ran and no error was reported. `src` is no longer required by the type, as an inline script has none.
