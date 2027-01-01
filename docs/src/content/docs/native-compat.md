---
title: Pyreon components in compat apps
description: Use Pyreon's own components and signals inside a React, Preact, Vue, Solid or Svelte app that runs on a compat layer.
---

A compat layer runs components written for another framework: [React](/docs/react-compat), [Preact](/docs/preact-compat), [Vue](/docs/vue-compat), [Solid](/docs/solid-compat) or [Svelte](/docs/svelte-compat). You can use Pyreon components in the same app.

- **Components from `@pyreon/*` packages** work as they are. There is nothing to do.
- **Components you write for Pyreon yourself** need `nativeCompat` around them when their body must run once, for example because it creates a signal or a form.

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

1. **`nativeCompat` around the component.** It tells the layer to run the component the Pyreon way: once, with its own lifecycle. In React and Preact mode it starts over when a prop has another value and the component read it only once, while it was set up. Read it in a function to keep its state: `{() => props.label}`, `{() => props.children}`. A new inline handler and an object with equal content are no other value. An inline function that the component calls while it is set up, or one in an object, is. In Vue and Svelte mode it still starts over when a component of that framework around it renders again, so keep state that has to last outside of it, like `likes` here. In Solid mode it runs once, and its props are live.
2. **Each read in the JSX is a function**, `{() => likes()}`. In a normal app the Pyreon compiler adds the function for you. In a compat app the layer handles the JSX, and a plain `{likes()}` is read only once. In Solid mode it is followed too, because the plugin compiles the JSX by Solid's rule.
3. **The first line** tells TypeScript that the JSX in this file is Pyreon's.

When the last component of the other framework is gone, remove `compat` from the Vite config. `nativeCompat`, the functions and the first line can go too.

### Provide a value

A component that provides a context is written the same way:

```tsx title="src/ThemeProvider.tsx"
import { createContext, nativeCompat, provide, useContext, type VNodeChild } from '@pyreon/core'

const ThemeContext = createContext<'light' | 'dark'>('light')

export const ThemeProvider = nativeCompat(
  (props: { mode: 'light' | 'dark'; children?: VNodeChild }) => {
    provide(ThemeContext, props.mode)

    return () => props.children
  },
)

export const useTheme = () => useContext(ThemeContext)
```

## Without `nativeCompat`

In Solid mode a component runs once without it too, and everything of Pyreon works in its body. Read `props.children` in the JSX there, as in Solid: with `h('p', null, props.children)` the page keeps the first value of `{count()}`, because a component without the mark gets a live prop. One with the mark, and each component that you import from a `@pyreon/` package, gets a function that it can place. The rest of this section is about the other layers.

The layer treats the component as one of the other framework. Its body runs again when the component around it renders again, and in React and Preact mode also when a signal changes that the body reads:

| In the component | What happens |
| --- | --- |
| `onMount`, `onUnmount` | Run again with every run of the body. |
| `effect` | The one of the last run stops, and a new one starts. |
| `provide` | Works. |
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
| `@pyreon/coolgrid` | `Col`, `Container`, `Row` |
| `@pyreon/core` | `ColorModeProvider`, `ErrorBoundary`, `Match`, `Show`, `Suspense`, `Switch` |
| `@pyreon/elements` | `Element`, `Overlay`, `OverlayProvider`, `Portal`, `Text` |
| `@pyreon/form` | `Form`, `FormProvider`, `Submit` |
| `@pyreon/head` | `HeadProvider` |
| `@pyreon/i18n` | `I18nProvider` |
| `@pyreon/permissions` | `PermissionsProvider` |
| `@pyreon/query` | `HydrationBoundary`, `IsRestoringProvider`, `PersistQueryClientProvider`, `QueryClientProvider`, `QueryDevtools`, `QueryErrorResetBoundary` |
| `@pyreon/rocketstyle` | `Provider` |
| `@pyreon/router` | `Link`, `RouterProvider`, `RouterView` |
| `@pyreon/runtime-dom` | `KeepAlive`, `Transition`, `TransitionGroup` |
| `@pyreon/toast` | `Toaster` |
| `@pyreon/ui-core` | `Provider`, `PyreonUI` |

## How it works

`nativeCompat(Component)` sets a mark on the function and returns the same function. The JSX runtime of each layer looks for the mark. A component with it is rendered directly; every other component gets a wrapper. It runs the body again when the state changes, and in Solid mode it runs the body once, as a component of Solid.

The mark is a property under `Symbol.for('pyreon:native-compat')`, so it also works when two copies of `@pyreon/core` are loaded.

## See also

- [React compat](/docs/react-compat), [Preact compat](/docs/preact-compat), [Vue compat](/docs/vue-compat), [Solid compat](/docs/solid-compat), [Svelte compat](/docs/svelte-compat)
- [Coming from React](/docs/migrating-from-react): move an app one component at a time
- [Lifecycle and context in `@pyreon/core`](/docs/core)
