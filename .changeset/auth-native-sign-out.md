---
'@pyreon/auth': patch
---

iOS and Android: `signOut()` ends the sign-ins of this client that are still at the provider

An answer that comes after the sign-out, for example a redirect that starts the app again, is refused with the error `unknown_flow` and its code is not used. A sign-out while a sign-in still waits for the provider's configuration opens no browser. On iOS, a `signOut()` right after `signIn()` now ends that sign-in, as on Android and the web.
