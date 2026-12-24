---
'@pyreon/auth': patch
---

iOS and Android: `signOut()` ends the sign-ins of this client that are still at the provider

- An answer that comes after the sign-out, for example a redirect that starts the app again, is not used. Through `handleCallback()` it is refused with the error `unknown_flow`.
- The sign-out reaches the sign-ins of every live container over the same stored session, also of one that is not signed in yet. A client is its issuer and its client id, as on the web: a sign-in of another client stays, also at the same redirect URI.
- A sign-out while a sign-in still waits for the provider's configuration opens no browser, and a restored session asks for no refresh after it.
- The later of `signIn()` and `signOut()` counts, on iOS as on Android and the web.

The pending sign-ins are stored in one entry of the Keychain or the Keystore now, so one that was started before the update is refused with `unknown_flow` and has to be started again.
