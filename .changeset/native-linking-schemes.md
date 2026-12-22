---
'@pyreon/hooks': patch
'@pyreon/primitives': patch
---

`useLinking().openUrl` opens the same URLs on the web, iOS and Android: `http:`, `https:`, `mailto:`, `tel:` and `sms:`. Any other scheme, such as another app's own (`myapp://…`), is refused with a warning. On Android, `openUrl` returns `false` when the system cannot open the URL, and a link in a `<WebView>` page that cannot be opened is logged.

On Android, `usePush` receives broadcasts from the app itself on every API level, and logs a failed registration.
