---
title: Pyreon components in compat apps
description: Use Pyreon's own components and signals inside a React, Preact, Vue, Solid or Svelte app that runs on a compat layer.
---

A compat layer runs components written for another framework: [React](/docs/react-compat), [Preact](/docs/preact-compat), [Vue](/docs/vue-compat), [Solid](/docs/solid-compat) or [Svelte](/docs/svelte-compat). You can use Pyreon components in the same app.

- **Components from `@pyreon/*` packages** work as they are. There is nothing to do.
- **Components you write for Pyreon yourself** need `nativeCompat` around them.

<PackageBadge name="@pyreon/core" href="/docs/core" />

## Your own Pyreon components

Wrap the component in `nativeCompat` from `@pyreon/core`:

```tsx title="src/Likes.tsx"
/** @jsxImportSource @pyreon/core */
import { nativeCompat } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export const likes = signal(0)

export const Likes = nativeCompat((props: { label: string }) => (
  <button onClick={() => likes.update((n) => n + 1)}>
    {() => props.label}: {() => likes()}
  </button>
))
```

Three things are different from a component in a normal Pyreon app:

1. **`nativeCompat` around the component.** It tells the layer to run the component the Pyreon way: once, with its own lifecycle.
2. **Each read in the JSX is a function**, `{() => likes()}`. In a normal app the Pyreon compiler adds the function for you. In a compat app the layer handles the JSX, and a plain `{likes()}` is read only once.
3. **The first line** tells TypeScript that the JSX in this file is Pyreon's. In a React project with `@types/react`, add a cast as well, so that your React components accept the result:

```tsx title="src/Likes.tsx"
import type { FC } from 'react'

export const Likes = nativeCompat((props: { label: string }) => (
  // … as above
)) as FC<{ label: string }>
```

When the last component of the other framework is gone, remove `compat` from the Vite config. `nativeCompat`, the functions and the first line can go too.

### Provide a value

The same applies to a component that provides a context:

```tsx title="src/ThemeProvider.tsx"
import { createContext, nativeCompat, provide, useContext, type VNodeChild } from '@pyreon/core'

const ThemeContext = createContext<'light' | 'dark'>('light')

export const ThemeProvider = nativeCompat(
  (props: { mode: 'light' | 'dark'; children?: VNodeChild }) => {
    provide(ThemeContext, props.mode)

    return props.children
  },
)

export const useTheme = () => useContext(ThemeContext)
```

## Without `nativeCompat`

The layer treats the component as one of the other framework and runs its body again on every change:

| In the component | What happens |
| --- | --- |
| `onMount`, `onUnmount` | Do not run. The console says `onMount() called outside component setup`. |
| `effect` | One more is created each time the body runs, and the old ones stay. |
| `provide` | The console warns that it ran after children were mounted. |
| Signals created in the body | Start again. |

The lint rule [`pyreon/require-native-compat-marker`](/docs/lint) finds components that use `provide` or `onMount` without it.

You do not need `nativeCompat` for:

- components written for the framework of the layer, with `useState`, `ref()`, `createSignal` and so on
- Pyreon components that only put other components and elements together
- an app without a compat layer. It does no harm there.

## Components that are ready to use

These are marked in the packages:

| Package | Components |
| --- | --- |
| `@pyreon/a11y` | `RouteAnnouncer` |
| `@pyreon/charts` | `ChartThemeProvider` |
| `@pyreon/coolgrid` | `Container`, `Row` |
| `@pyreon/core` | `ColorModeProvider`, `ErrorBoundary`, `Suspense` |
| `@pyreon/elements` | `Overlay`, `OverlayProvider` |
| `@pyreon/form` | `Form`, `FormProvider`, `Submit` |
| `@pyreon/head` | `HeadProvider` |
| `@pyreon/i18n` | `I18nProvider` |
| `@pyreon/permissions` | `PermissionsProvider` |
| `@pyreon/query` | `HydrationBoundary`, `IsRestoringProvider`, `PersistQueryClientProvider`, `QueryClientProvider`, `QueryDevtools`, `QueryErrorResetBoundary` |
| `@pyreon/rocketstyle` | `Provider` |
| `@pyreon/router` | `RouterLink`, `RouterProvider`, `RouterView` |
| `@pyreon/runtime-dom` | `KeepAlive`, `Transition`, `TransitionGroup` |
| `@pyreon/toast` | `Toaster` |
| `@pyreon/ui-core` | `Provider`, `PyreonUI` |

## How it works

`nativeCompat(Component)` sets a mark on the function and returns the same function. The JSX runtime of each layer looks for the mark. A component with it is rendered directly; every other component gets a wrapper that runs its body again when its state changes.

The mark is a property under `Symbol.for('pyreon:native-compat')`, so it also works when two copies of `@pyreon/core` are loaded.

## See also

- [React compat](/docs/react-compat), [Preact compat](/docs/preact-compat), [Vue compat](/docs/vue-compat), [Solid compat](/docs/solid-compat), [Svelte compat](/docs/svelte-compat)
- [Coming from React](/docs/migrating-from-react): move an app one component at a time
- [Lifecycle and context in `@pyreon/core`](/docs/core)
