# Svelte code on Pyreon

A page of small examples that use the Svelte API and run on Pyreon: stores, `derived`, `onMount`, `tick`, context and events, written in JSX.

The components are JSX, not `.svelte` files. It works through one option. [`@pyreon/svelte-compat`](https://pyreon.dev/docs/svelte-compat) then answers the imports, so the components keep lines like this one:

```tsx
import { onMount, writable } from 'svelte'
```

## Run it

From the repository root, once:

```bash
bun install
```

Then:

```bash
cd examples/compat/svelte
bun run dev
```

## Read it in this order

1. **[`vite.config.ts`](./vite.config.ts)**: `pyreon({ compat: 'svelte' })` switches the layer on.
2. **[`src/examples/StoreDemo.tsx`](./src/examples/StoreDemo.tsx)**: `writable` and its `update`.
3. **[`src/examples/DerivedDemo.tsx`](./src/examples/DerivedDemo.tsx)**: `derived`.
4. **[`src/examples/OnMountDemo.tsx`](./src/examples/OnMountDemo.tsx)**: `onMount` with a cleanup.

The other files in `src/examples/` show one function each.

## In your own app

Install `@pyreon/svelte-compat` and set the same option. The `paths` in this folder's `tsconfig.json` and the `resolve` lines in `vite.config.ts` are only for work inside this repository; the [svelte-compat page](https://pyreon.dev/docs/svelte-compat) has the setup for an app. To move an app over step by step, read [Coming from Svelte](https://pyreon.dev/docs/migrating-from-svelte).

## Tests

`bun run test:e2e:compat` from the repository root opens all five compat apps in a real browser.
