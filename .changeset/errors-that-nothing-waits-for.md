---
"@pyreon/core": patch
"@pyreon/runtime-server": patch
"@pyreon/server": minor
"@pyreon/zero": minor
---

An error in a request that nothing waits for yet is reported, and the server goes on.

`void save()` or a forgotten `await` can fail after the answer. The servers that zero writes for Node, Bun and Deno, and `zero dev`, write the error with its stack to the log. `onError` of `createServer` and `createHandler` hears it with the new phase `'unhandled'`.

- It is reported after a second, or before the process ends, and not at all if some code has waited for the promise by then.
- Each error is reported once, also when several promises fail with it, and not again when a request has failed with it.
- Only until the server listens does such an error end the process, with code 1. That is a few milliseconds after `src/entry-server.ts` has run.
- A listener of the app for `unhandledRejection`, or else for `uncaughtException`, gets the error instead.
- An uncaught exception ends the process as before.

Upgrade: manual — `request` is `undefined` for the phase `'unhandled'`: an `onError` that reads `request.url` reads `request?.url`, or checks `phase` first. A connection that is started with `void connect()` fails after the server listens: the error is reported and the server goes on without it. Write `await connect()` if it cannot work without it. An app that relies on the process ending at such an error adds `process.on('unhandledRejection', (error) => { throw error })` to `src/entry-server.ts`.
