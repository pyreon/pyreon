---
"@pyreon/create-zero": minor
---

`--preset` sets the rendering mode and the deployment target that belong to it, as its documentation says. `npm create @pyreon/zero@latest my-app -- --preset minimal --yes` makes a client-only app for a static host now; before, only the features came from the preset, and the app was rendered on a server and set up for Vercel. The presets `standard`, `dashboard` and `full` give the same project as before.

`--mode` and `--adapter` win over the preset, and a template with a fixed mode (`blog`, `dashboard`) keeps its own mode and target.

Upgrade: manual — for the project that `--preset minimal` made before, add `--mode ssr-stream --adapter vercel`.
