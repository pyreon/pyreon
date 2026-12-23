---
title: Add Pyreon to an existing project
description: Install Pyreon in a Vite project, then add server rendering and routing when you need them.
---

This page is for a project that already uses [Vite](https://vite.dev). For a new app, the [Quickstart](/docs/quickstart) is faster: one command gives you routing, server rendering and TypeScript.

## Installation

Install the core packages:

:::code-group

```bash [npm]
npm install @pyreon/core @pyreon/reactivity @pyreon/runtime-dom @pyreon/vite-plugin
```

```bash [bun]
bun add @pyreon/core @pyreon/reactivity @pyreon/runtime-dom @pyreon/vite-plugin
```

```bash [pnpm]
pnpm add @pyreon/core @pyreon/reactivity @pyreon/runtime-dom @pyreon/vite-plugin
```

```bash [yarn]
yarn add @pyreon/core @pyreon/reactivity @pyreon/runtime-dom @pyreon/vite-plugin
```

:::

## Vite Setup

Add the Pyreon plugin to your Vite config. The plugin is a default export — convention is to name the import `pyreon`:

```ts title="vite.config.ts"
import { defineConfig } from 'vite'
import pyreon from '@pyreon/vite-plugin'

export default defineConfig({
  plugins: [pyreon()],
})
```

## TypeScript Setup

Point TypeScript's JSX at Pyreon. The `@pyreon/typescript` preset sets this for you (`npm install -D @pyreon/typescript`):

```json title="tsconfig.json"
{
  "extends": "@pyreon/typescript/app"
}
```

Or set the two options by hand:

```json title="tsconfig.json"
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pyreon/core"
  }
}
```

## Your First Component

```tsx title="src/App.tsx"
import { signal, computed } from '@pyreon/reactivity'
import { Show } from '@pyreon/core'

export default function App() {
  const count = signal(0)
  const doubled = computed(() => count() * 2)

  return (
    <div>
      <h1>Hello Pyreon!</h1>
      <button onClick={() => count.update((n) => n + 1)}>
        Clicks: {count()}
      </button>
      <p>Doubled: {doubled()}</p>
      <Show when={() => count() > 0}>
        <p>You've started clicking!</p>
      </Show>
    </div>
  )
}
```

Put it on the page:

```tsx title="src/main.tsx"
import { mount } from '@pyreon/runtime-dom'
import App from './App'

mount(<App />, document.getElementById('app')!)
```

:::tip{title="Signal writes"}
Write to a signal with `signal.set(value)` or `signal.update(fn)` — calling `count(value)` is a READ that discards the argument (the framework's lint rule flags this). Reading a signal inside JSX (`{count()}`) is reactive thanks to the compiler.
:::

:::tip{title="Components are functions"}
Pyreon components are plain functions that return JSX — no wrapper required. `@pyreon/core` exports a `defineComponent` helper, but it is a typed identity function: it returns the function unchanged.
:::

## HTML Entry Point

```html title="index.html"
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Pyreon App</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

## Adding SSR

For server-side rendering, install the server runtime:

:::code-group

```bash [npm]
npm install @pyreon/runtime-server
```

```bash [bun]
bun add @pyreon/runtime-server
```

```bash [pnpm]
pnpm add @pyreon/runtime-server
```

```bash [yarn]
yarn add @pyreon/runtime-server
```

:::

With `@pyreon/zero` you do not write this file: zero generates the server entry.

```tsx title="src/entry-server.tsx"
import { renderToString } from '@pyreon/runtime-server'
import App from './App'

export async function render() {
  return await renderToString(<App />)
}
```

To send the page in parts while it renders, use `renderToStream`. It returns a stream of text, and `TextEncoderStream` turns that into the bytes a `Response` needs:

```tsx title="src/entry-server.tsx"
import { renderToStream } from '@pyreon/runtime-server'
import App from './App'

export function handleRequest() {
  const body = renderToStream(<App />).pipeThrough(new TextEncoderStream())

  return new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
}
```

## Adding Routing

:::code-group

```bash [npm]
npm install @pyreon/router
```

```bash [bun]
bun add @pyreon/router
```

```bash [pnpm]
pnpm add @pyreon/router
```

```bash [yarn]
yarn add @pyreon/router
```

:::

```tsx title="src/router.ts"
import { createRouter, lazy } from '@pyreon/router'

export const router = createRouter({
  routes: [
    { path: '/', component: lazy(() => import('./pages/Home')) },
    { path: '/about', component: lazy(() => import('./pages/About')) },
    { path: '/users/:id', component: lazy(() => import('./pages/User')) },
  ],
})
```

```tsx title="src/App.tsx"
import { RouterProvider, RouterView, RouterLink } from '@pyreon/router'
import { router } from './router'

export default function App() {
  return (
    <RouterProvider router={router}>
      <nav>
        <RouterLink to="/">Home</RouterLink>
        <RouterLink to="/about">About</RouterLink>
      </nav>
      <RouterView />
    </RouterProvider>
  )
}
```

## Using a Compatibility Layer

If you're coming from React, you can use familiar hooks:

:::code-group

```bash [npm]
npm install @pyreon/react-compat
```

```bash [bun]
bun add @pyreon/react-compat
```

```bash [pnpm]
pnpm add @pyreon/react-compat
```

```bash [yarn]
yarn add @pyreon/react-compat
```

:::

Tell the Vite plugin to compile with React semantics, so components re-render the way React code expects:

```ts title="vite.config.ts"
export default defineConfig({
  plugins: [pyreon({ compat: 'react' })],
})
```

```tsx
import { useState, useEffect, memo } from '@pyreon/react-compat'

const Counter = memo(() => {
  const [count, setCount] = useState(0)

  useEffect(() => {
    document.title = `Count: ${count}`
  }, [count])

  return <button onClick={() => setCount(count + 1)}>Count: {count}</button>
})
```

## What's Next?

- Learn about [Reactivity](/docs/reactivity) — the signal engine at the core
- Explore the [Component Model](/docs/core) — component functions, lifecycle, control flow
- Set up [Routing](/docs/router) — type-safe nested routes
- Add [State Management](/docs/store) — Pinia-inspired stores
- [Style your app](/docs/guides/style-your-app) — colours, buttons, a dialog and dark mode
