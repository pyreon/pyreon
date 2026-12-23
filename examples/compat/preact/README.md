# Preact code on Pyreon

A page of small examples that use the Preact API and run on Pyreon: hooks, context, `h` and `render`, and `@preact/signals`.

It works through one option. [`@pyreon/preact-compat`](https://pyreon.dev/docs/preact-compat) then answers the imports, so the components keep lines like this one:

```tsx
import { useState } from 'preact/hooks'
```

## Run it

From the repository root, once:

```bash
bun install
```

Then:

```bash
cd examples/compat/preact
bun run dev
```

## Read it in this order

1. **[`vite.config.ts`](./vite.config.ts)**: `pyreon({ compat: 'preact' })` switches the layer on.
2. **[`src/examples/UseStateDemo.tsx`](./src/examples/UseStateDemo.tsx)**: state, as you know it.
3. **[`src/examples/SignalsDemo.tsx`](./src/examples/SignalsDemo.tsx)**: `signal` and `computed` from `@preact/signals`.
4. **[`src/examples/RenderDemo.tsx`](./src/examples/RenderDemo.tsx)**: `render` into an element of the page.

The other files in `src/examples/` show one function each.

## In your own app

Install `@pyreon/preact-compat` and set the same option. The `paths` in this folder's `tsconfig.json` and the `resolve` lines in `vite.config.ts` are only for work inside this repository; the [preact-compat page](https://pyreon.dev/docs/preact-compat) has the setup for an app. To move an app over step by step, read [Coming from React](https://pyreon.dev/docs/migrating-from-react).

## Tests

`bun run test:e2e:compat` from the repository root opens all five compat apps in a real browser.
