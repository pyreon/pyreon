# React code on Pyreon

A page of small examples that use the React API and run on Pyreon: `useState`, `useEffect`, `useMemo`, `useReducer`, context, portals, `lazy` and transitions.

It works through one option. [`@pyreon/react-compat`](https://pyreon.dev/docs/react-compat) then answers the imports, so the components keep lines like this one:

```tsx
import { useState } from 'react'
```

## Run it

From the repository root, once:

```bash
bun install
```

Then:

```bash
cd examples/compat/react
bun run dev
```

## Read it in this order

1. **[`vite.config.ts`](./vite.config.ts)**: `pyreon({ compat: 'react' })` switches the layer on.
2. **[`src/examples/UseStateDemo.tsx`](./src/examples/UseStateDemo.tsx)**: state, as you know it.
3. **[`src/examples/UseEffectDemo.tsx`](./src/examples/UseEffectDemo.tsx)**: effects with a dependency list and a cleanup.
4. **[`src/examples/ContextDemo.tsx`](./src/examples/ContextDemo.tsx)**: context and its default value.

The other files in `src/examples/` show one function each.

## In your own app

Install `@pyreon/react-compat` and set the same option. The `paths` in this folder's `tsconfig.json` and the `resolve` lines in `vite.config.ts` are only for work inside this repository; the [react-compat page](https://pyreon.dev/docs/react-compat) has the setup for an app. To move an app over step by step, read [Coming from React](https://pyreon.dev/docs/migrating-from-react).

## Tests

`bun run test:e2e:compat` from the repository root opens all five compat apps in a real browser.
