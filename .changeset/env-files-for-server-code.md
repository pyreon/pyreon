---
"@pyreon/zero": minor
"@pyreon/zero-cli": minor
"@pyreon/create-zero": minor
"@pyreon/vite-plugin": patch
---

On your machine, server code reads the app's `.env` files from `process.env`: loaders, API routes, actions, middleware and prerendered pages, with `zero dev`, `zero build` and `zero preview`, and with `vite` itself. The files are Vite's (`.env`, `.env.local`, `.env.[mode]`, `.env.[mode].local`, in `envDir`), a variable of your shell wins, and the dev server has a changed value after the restart it does by itself. A deployed server has what its host sets, a test has what it sets, and no value without a public prefix gets into the files of a build.

`publicEnv()` reads the files in Vite's `envDir`. The server's part of a build uses the `mode`, `envDir` and `envPrefix` of the app, so `publicEnv()` and `import.meta.env` have the same values in the page as in the browser.

A new project with the Supabase or email integration has no `loadEnv` block in its `vite.config.ts`.

Upgrade: manual — look at what `.env`, `.env.local` and `.env.production` set, because a prerendered page of `zero build` has these values now. If your `vite.config.ts` has the block `Object.assign(process.env, loadEnv(…))`, remove it with its import: with the block, a changed value needs a new start of the dev server.
