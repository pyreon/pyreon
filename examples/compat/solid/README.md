# Solid code on Pyreon

A page of small examples that use the Solid API and run on Pyreon: `createSignal`, `createEffect`, `createMemo`, `Show`, `For`, `Switch` and context.

It works through one option. [`@pyreon/solid-compat`](https://pyreon.dev/docs/solid-compat) then answers the imports, so the components keep lines like this one:

```tsx
import { createSignal } from 'solid-js'
```

## Run it

From the repository root, once:

```bash
bun install
```

Then:

```bash
cd examples/compat/solid
bun run dev
```

## Read it in this order

1. **[`vite.config.ts`](./vite.config.ts)**: `pyreon({ compat: 'solid' })` switches the layer on.
2. **[`src/examples/SignalDemo.tsx`](./src/examples/SignalDemo.tsx)**: `createSignal`.
3. **[`src/examples/ForDemo.tsx`](./src/examples/ForDemo.tsx)**: lists with `For`.
4. **[`src/examples/PropsDemo.tsx`](./src/examples/PropsDemo.tsx)**: `splitProps` and `mergeProps`.

The other files in `src/examples/` show one function each.

## In your own app

Install `@pyreon/solid-compat` and set the same option. The `paths` in this folder's `tsconfig.json` and the `resolve` lines in `vite.config.ts` are only for work inside this repository; the [solid-compat page](https://pyreon.dev/docs/solid-compat) has the setup for an app. To move an app over step by step, read [Coming from Solid](https://pyreon.dev/docs/migrating-from-solid).

## Tests

`bun run test:e2e:compat` from the repository root opens all five compat apps in a real browser.
