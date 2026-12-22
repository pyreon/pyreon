---
'@pyreon/hooks': patch
---

`useLinking().openUrl` opens the same URLs on every platform: `http:`, `https:`, `mailto:` and `tel:`. iOS and Android now use the web hook's list, so another scheme (`sms:`, another app's own scheme) is not opened there, as on the web. On Android, `openUrl` returns `false` when the system cannot open the URL.

On Android, `usePush` receives broadcasts from the app itself on every API level.
