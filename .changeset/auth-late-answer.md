---
'@pyreon/auth': patch
---

`signOut()` ends the sign-ins of the tab that are still at the provider

The provider can answer a sign-in after `signOut()`: from a popup or a hidden frame, or when the user goes "Back" to the app, signs out there and goes "Forward" again. `handleCallback()` refuses that answer with the error `unknown_flow` and sends no code. This holds with every `FlowStore`, and also for a page that loads later in the tab, unless the browser refuses `sessionStorage` or the app clears it. `signOut()` waits for no store. A sign-in that starts after the sign-out works as before.
