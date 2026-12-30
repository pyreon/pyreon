---
"@pyreon/vite-plugin": minor
---

With `pyreon({ ssr: { entry } })` your server entry answers every page in `vite dev`, also beside an `index.html`. `appType: 'custom'` in the Vite config is no longer needed: the plugin sets it in dev, unless the app or another plugin sets an `appType`.

The handler gets the address that the browser asked for, with the query and with Vite's `base`, as on the production server. Only a `text/html` response gets Vite's dev client. JSON, an image or a redirect arrives as the handler wrote it. An entry that exports no handler is named in the terminal.

Upgrade: manual — only for an app with a Vite `base` other than `/`. In dev the URL of the request now starts with the base, as in production. If `createHandler` has no `base` yet, add the same one: `createHandler({ base: '/app' })`. A handler of your own that reads the path from `request.url` has to expect the base there. You can remove `appType: 'custom'`.
