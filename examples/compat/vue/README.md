# Vue code on Pyreon

A page of small examples that use the Vue API and run on Pyreon: `ref`, `reactive`, `computed`, `watch`, `provide` and `inject`, and `defineComponent`, written in JSX.

The components are JSX, not `.vue` files. It works through one option. [`@pyreon/vue-compat`](https://pyreon.dev/docs/vue-compat) then answers the imports, so the components keep lines like this one:

```tsx
import { ref } from 'vue'
```

## Run it

From the repository root, once:

```bash
bun install
```

Then:

```bash
cd examples/compat/vue
bun run dev
```

## Read it in this order

1. **[`vite.config.ts`](./vite.config.ts)**: `pyreon({ compat: 'vue' })` switches the layer on.
2. **[`src/examples/RefDemo.tsx`](./src/examples/RefDemo.tsx)**: `ref` and `.value`.
3. **[`src/examples/WatchDemo.tsx`](./src/examples/WatchDemo.tsx)**: `watch`.
4. **[`src/examples/DefineComponentDemo.tsx`](./src/examples/DefineComponentDemo.tsx)**: a component with `defineComponent`.

The other files in `src/examples/` show one function each.

## In your own app

Install `@pyreon/vue-compat` and set the same option. The `paths` in this folder's `tsconfig.json` and the `resolve` lines in `vite.config.ts` are only for work inside this repository; the [vue-compat page](https://pyreon.dev/docs/vue-compat) has the setup for an app. To move an app over step by step, read [Coming from Vue](https://pyreon.dev/docs/migrating-from-vue).

## Tests

`bun run test:e2e:compat` from the repository root opens all five compat apps in a real browser.
