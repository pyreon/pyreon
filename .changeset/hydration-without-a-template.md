---
"@pyreon/runtime-dom": patch
---

An app that hydrates and has no compiled template is 3.5 KB smaller (gzip) when Vite, Rolldown or Rollup builds it. That is an app written with `h()`, one on the React, Preact or Solid layer, or a page whose islands are written with `h()`. The code that matches a template with the HTML of the server is left out there. esbuild and Bun keep it, so nothing changes with them.

Upgrade: none
