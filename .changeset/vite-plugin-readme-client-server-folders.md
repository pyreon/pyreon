---
'@pyreon/vite-plugin': patch
---

README: build the client into `dist/client` and the server bundle into `dist/server`, so a web server can serve the client folder alone. The SSR setup also sets `appType: 'custom'`, which development needs once the project has an `index.html`.
