---
'@pyreon/native-compiler': patch
---

An element that a file of your app only passes on is the package's element in an iOS and Android app. With `export { Button } from '@pyreon/primitives'` or `export * from '@pyreon/primitives'` in `./ui.ts`, a page can import `Button` from `./ui`. The same goes for every `@pyreon/*` package, for a name that is renamed on the way, and for a file that passes on what another file passes on.
