---
title: UI Core
description: PyreonUI gives your theme and the light or dark mode to every component of the Pyreon UI system.
---

`@pyreon/ui-core` holds `PyreonUI`, the component that gives a theme and a colour mode to everything inside it. Put it once around an app that uses [rocketstyle](/docs/rocketstyle), [elements](/docs/elements), [unistyle](/docs/unistyle) or a theme with [styler](/docs/styler). The package also has a theming mode built on CSS variables and the small helpers that the other UI packages share.

<PackageBadge name="@pyreon/ui-core" href="/docs/ui-core" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/ui-core @pyreon/unistyle
```

```bash [bun]
bun add @pyreon/ui-core @pyreon/unistyle
```

```bash [pnpm]
pnpm add @pyreon/ui-core @pyreon/unistyle
```

```bash [yarn]
yarn add @pyreon/ui-core @pyreon/unistyle
```

:::

`@pyreon/unistyle` has the screen sizes for your theme and turns theme values into CSS. `@pyreon/reactivity`, which the example below also imports, is already in every Pyreon app.

## Quick Start

```tsx title="src/App.tsx"
import { useColorMode } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { PyreonUI, useThemeValue } from '@pyreon/ui-core'
import { breakpoints } from '@pyreon/unistyle'

const theme = {
  ...breakpoints,
  color: { accent: '#0c857b', danger: '#dc2626' },
}

const chosen = signal<'light' | 'dark'>('light')

function Header() {
  const mode = useColorMode()

  return (
    <header class={mode() === 'dark' ? 'header-dark' : 'header-light'}>
      <h1 style={{ color: useThemeValue<string>('color.accent') }}>My app</h1>
      <button type="button" onClick={() => chosen.set(mode() === 'dark' ? 'light' : 'dark')}>
        Mode: {mode()}
      </button>
    </header>
  )
}

export function App() {
  return (
    <PyreonUI theme={theme} mode={chosen()}>
      <Header />
    </PyreonUI>
  )
}
```

- The theme is a plain object. `...breakpoints` adds the screen sizes, and you name the rest.
- `mode={chosen()}` follows the signal. Write `mode="system"` to follow the device.
- Components inside read the mode with `useColorMode()` from `@pyreon/core` and a theme value with `useThemeValue()`. Components built with rocketstyle do this for you.

<Example file="./examples/ui-core/theme-mode-provider" title="Theme Mode Provider" />

To build components on top of this theme, follow [Build a design system](/docs/guides/styling-theming).

## The `PyreonUI` Provider

Every prop is optional. The outermost `PyreonUI` of an app should have a `theme`.

```tsx
interface PyreonUIProps {
  theme?: PyreonTheme | (() => PyreonTheme)
  mode?: 'light' | 'dark' | 'system' | (() => 'light' | 'dark' | 'system')
  inversed?: boolean
  children?: VNodeChild
}
```

### `theme`

A plain object, or a function that returns one. Two keys have a meaning, and `breakpoints` from `@pyreon/unistyle` sets both:

- `breakpoints`: the screen sizes, by name, in pixels
- `rootSize`: the root font size, for the step from pixels to `rem`. Without it, 16.

```tsx
import { breakpoints } from '@pyreon/unistyle'

const theme = {
  ...breakpoints,
  color: { accent: '#0c857b' },
  spacing: { small: 8, medium: 16 },
}

const app = (
  <PyreonUI theme={theme}>
    <main>…</main>
  </PyreonUI>
)
```

:::tip{title="A theme without breakpoints"}
A value such as `{ xs: 8, md: 16 }` works without `breakpoints` too: it uses the same default screen sizes that `...breakpoints` gives you, and a warning in development says so. For sizes or names of your own, write a `breakpoints` object.
:::

`PyreonUI` prepares the theme for the other packages. You do not need to call `enrichTheme()` from unistyle yourself.

A `PyreonUI` without a `theme` uses the theme of the nearest `PyreonUI` around it. This is what you want for a section with [`inversed`](#inversed). If there is none at all, every theme value is `undefined`.

When the theme changes while the app runs, pass a signal: `theme={currentTheme()}`. Components made with [rocketstyle](/docs/rocketstyle) get the new styles on the same elements. A plain `styled()` component keeps the CSS it mounted with; use [CSS variables](/docs/styler#dark-mode-example) there.

### `mode`

`'light'`, `'dark'` or `'system'`. It can come from a signal:

```tsx
import type { ColorModeInput } from '@pyreon/core'

const mode = signal<ColorModeInput>('system')

const fixed = <PyreonUI theme={theme} mode="dark">…</PyreonUI>
const live = <PyreonUI theme={theme} mode={mode()}>…</PyreonUI>
```

Passing the signal itself, `mode={mode}`, works too. Without `mode`, the section has the mode of the nearest `PyreonUI` or `ColorModeProvider` around it. At the root, that is `'light'`.

### `inversed`

Swaps light and dark for one section, for example a dark sidebar in a light app:

```tsx
const page = (
  <PyreonUI theme={theme} mode="light">
    <main>Light</main>
    <PyreonUI inversed>
      <aside>Dark</aside>
    </PyreonUI>
  </PyreonUI>
)
```

Only the components inside this `PyreonUI` change. When the outer mode becomes dark, the section becomes light.

## Type your theme

TypeScript does not know your theme on its own. Export its type next to the object:

```ts title="src/design/theme.ts"
import { breakpoints } from '@pyreon/unistyle'

export const theme = {
  ...breakpoints,
  color: { accent: '#0c857b', danger: '#dc2626' },
}

export type Theme = typeof theme
```

**In rocketstyle components**, bind the type to your factory. `t` is then typed in every callback:

```ts title="src/design/base.ts"
import { rocketstyle } from '@pyreon/rocketstyle'
import type { Theme } from './theme'

export const create = rocketstyle().withTheme<Theme>()
```

**In `styled()` and `useTheme()`** from `@pyreon/styler`, declare it once for the whole app:

```ts title="src/design/types.ts"
import type { Theme } from './theme'

declare module '@pyreon/styler' {
  interface DefaultTheme extends Theme {}
}
```

The [rocketstyle page](/docs/rocketstyle#type-the-theme) shows the same kind of declaration for rocketstyle, and how to check property names.

## `mode="system"`: follow the device

With `mode="system"`, `PyreonUI` reads the `prefers-color-scheme` setting of the device. When the person changes it, everything that reads the mode changes too. The whole page shares one listener.

A server cannot know this setting, so it renders `'light'`. The components hydrate in that mode and have the one of the device before the next paint. To show the right colours from the first moment, use [CSS variables](#css-variables-theming-mode) together with the [script for the first paint](#fouc-prevention-cssvariablesprepaintscript).

## `useColorMode()`: read the mode

`useColorMode()` from `@pyreon/core` gives a component the mode of the `PyreonUI` around it. `'system'` and `inversed` are already worked out. Call the hook once in the component. It returns a function, and that function returns `'light'` or `'dark'`:

```tsx
import { onMount, useColorMode } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'

function ModeName() {
  const mode = useColorMode()

  onMount(() => {
    effect(() => {
      document.title = `Mode: ${mode()}` // runs again for each change
    })
  })

  return (
    <button class={mode() === 'dark' ? 'is-dark' : 'is-light'} onClick={() => navigator.clipboard.writeText(mode())}>
      Copy the mode: {mode()}
    </button>
  )
}
```

`mode()` works in JSX, in an effect and in an event handler. In JSX and in an effect it also follows every change. The hook itself belongs in the component: in an event handler it cannot find the `PyreonUI`, and development warns about it.

Charts, flow and the code editor read the same mode. Without a `PyreonUI` around the component, it follows the page and the device: see [Color Mode](/docs/core#color-mode).

:::note{title="Upgrading from `useMode()`"}
`useMode()` is gone. `pyreon upgrade` rewrites `useMode()` to `useColorMode()()` with the import from `@pyreon/core` where the call is directly in a component's body, its JSX or its `effect` and `onMount`. It lists every other use, and each `export *` of the two packages, with file and line and leaves it: in an event handler, a timer or after an `await`, `useMode()` always returned `'light'`, so there the function has to come from the component. A `computed` is listed too, because its first read may be in a handler.

Without a provider, `useMode()` was always `'light'`; `useColorMode()` follows the page and the system. `useColorMode()()` in the body of a component reads the mode once: on a dark system it can differ from the server's HTML. Read `mode()` in JSX instead, see [Color Mode](/docs/core#color-mode).
:::

## Read theme values

| Function | Returns |
| --- | --- |
| `useThemeValue<T>(path)` | The value at a path such as `'color.accent'`, or `undefined`. |
| `useRootSize()` | `{ rootSize, pxToRem, remToPx }` |
| `useSpacing(base?)` | A function that multiplies a step: `useSpacing()(2)` is `'16px'`. Without `base`, one step is half of `rootSize`. |

```tsx
function Note() {
  const { pxToRem } = useRootSize()
  const space = useSpacing()

  return (
    <p style={{ color: useThemeValue<string>('color.accent'), padding: space(2), maxWidth: pxToRem(480) }}>
      Saved
    </p>
  )
}
```

Where you call `useThemeValue()` matters: a call in JSX follows a theme change, and a constant keeps the first value.

## CSS-Variables Theming Mode

By default, a component gets another class when the mode changes. With `init({ cssVariables: true })`, the theme and each `mode(light, dark)` pair of rocketstyle become CSS variables. The classes stay the same, and a switch between light and dark changes one attribute on `<html>`.

Use it for a server-rendered site. Your components then have the same classes in both modes, so a page can appear in the right colours at once.

Call `init` in the module of your root component, outside of any function:

```tsx title="src/Root.tsx"
import { init, PyreonUI } from '@pyreon/ui-core'
import { theme } from './design/theme'

init({ cssVariables: true })

export function Root() {
  return (
    <PyreonUI theme={theme} mode="system">
      <main>…</main>
    </PyreonUI>
  )
}
```

For the theme above, `color.accent` becomes `--px-color-accent`. What `PyreonUI` does in this mode:

- The outermost `PyreonUI` keeps `data-theme="light"` or `data-theme="dark"` on `<html>` up to date in the browser.
- A `PyreonUI` inside another one renders an element with `display: contents` and `data-theme="…"` around its children. It does not change the layout. With a `theme` of its own it also gets a class that sets the variables for this part of the page. The server writes no inline style for it, so a strict Content Security Policy does not block it.
- A portal (a dialog, a menu, a tooltip) that is opened from inside a nested `PyreonUI` gets the same wrapper, so its content looks like the place it was opened from.
- The variables stand in front of every other rule. A `createGlobalStyle` that sets one of them at `:root` therefore wins over the theme, also after the theme changes. To let the theme decide, put the value into the theme.

Four rules for this mode:

- **Call `init` before the first render**, and do not change the setting later. The packages keep results for it.
- **Give all roots of a page the same theme.** An [island](/docs/island-architecture) with a `PyreonUI` of its own is a separate root. If the page has another `PyreonUI`, the island is a nested one in the HTML of the server and a root after it starts, so its theme then applies to the whole page.
- **Theme values are text such as `var(--px-spacing-small)`**, so you cannot calculate with them in JavaScript. Use CSS: `` `calc(${t.spacing.small} * 2)` ``.
- **Write the unit when a number needs one.** Numbers under `spacing`, `fontSize`, `headingSize`, `elementSize` and `borderRadius` become `rem`, and numbers under `borderWidth` become `px`. Under any other key, and in `mode(8, 12)`, a number stays without a unit. Write `radius: '6px'` and `mode('8px', '12px')`.

Two places follow from how CSS works. A shadow root and an iframe do not have the stylesheet of the page, so a portal into one of them has no theme and no component styles there. And a portal that is opened under the outermost `PyreonUI` gets no wrapper: when its target is an element inside a nested one, its content takes the theme of that one.

### CSS-variables config options

```ts
init({ cssVariables: { prefix: 'app', attribute: 'data-mode' } })
```

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `prefix` | `string` | `'px'` | The start of each variable name: `--<prefix>-<path>` |
| `attribute` | `string` | `'data-theme'` | The attribute that holds the mode |

`resolveCssVariables()` returns the current settings with the defaults filled in: `{ enabled, prefix, attribute }`.

## FOUC Prevention: `cssVariablesPrePaintScript()`

A server-rendered page can appear before your app has started. Until then `<html>` has no mode attribute, and a visitor with a dark device sees a light page for a moment. `cssVariablesPrePaintScript()` returns the text of a small script that sets the attribute before anything is painted. Put it into the `<head>`, before the script of your app:

```ts
import { cssVariablesPrePaintScript } from '@pyreon/ui-core'

export const page = (body: string, styles: string) => `<!doctype html>
<html lang="en">
  <head>
    <script>${cssVariablesPrePaintScript()}</script>
    ${styles}
  </head>
  <body>
    <div id="app">${body}</div>
    <script type="module" src="/src/entry-client.ts"></script>
  </body>
</html>`
```

:::tip
In a [zero](/docs/zero) app, set `colorMode: true` in the `zero()` options instead. Zero then adds its own script, which sets the same `data-theme` attribute.
:::

The script looks for the mode in this order:

1. a saved choice, `'light'` or `'dark'`, in `localStorage` under `zero-theme`
2. the setting of the device, `'dark'` or `'light'`
3. `fallback`, in a browser that cannot tell the setting of the device

| Option | Default | Description |
| --- | --- | --- |
| `attribute` | the one from `init`, or `'data-theme'` | The attribute to set |
| `storageKey` | `'zero-theme'` | The `localStorage` key of the saved choice |
| `fallback` | `'light'` | The mode when nothing is saved and the browser cannot tell the setting of the device |

`PyreonUI` does not save a choice. If your app has a light and dark switch, save it under the same key, and set your `mode` from it in `onMount`. Otherwise `PyreonUI` replaces the attribute when the app starts:

```ts title="src/mode.ts"
import { type ColorModeInput, onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export const mode = signal<ColorModeInput>('system')

/** Call it once, in the component that renders `<PyreonUI mode={mode}>`. */
export function useSavedMode() {
  onMount(() => {
    const saved = localStorage.getItem('zero-theme')
    if (saved === 'light' || saved === 'dark') mode.set(saved)
  })
}

export function chooseMode(next: 'light' | 'dark') {
  mode.set(next)
  localStorage.setItem('zero-theme', next)
}
```

The server does not know the saved choice, so the signal starts with `'system'`: the components hydrate in the mode of the server, and the saved one is there before the next paint.

A site that is always dark does not need the script. Write `<html data-theme="dark">` in the HTML and use `mode="dark"`.

With a strict Content Security Policy, allow the script with a nonce or a hash.

## `init()`: settings for the whole UI system

Most apps do not need `init()`. `PyreonUI` works without it, and `@pyreon/styler` is connected from the start. Call it to turn on one of these settings, before the first render:

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `cssVariables` | `boolean \| CssVariablesConfig` | `false` | The [CSS-variables mode](#css-variables-theming-mode) |
| `styleExtraction` | `boolean` | `false` | Put the values of a component into its `style` attribute as CSS variables. Components that differ only in values then share a class. |
| `component` | `string` | `'div'` | The tag of `Element` when you do not set one |
| `textComponent` | `string` | `'span'` | The tag of `Text` when you do not set one |
| `css`, `styled`, `keyframes` | functions | from `@pyreon/styler` | The CSS engine |

`@pyreon/elements` reads `component`, `textComponent` and the CSS engine once, when it loads. Put this call into its own file, and import that file first:

```ts title="src/ui-setup.ts"
import { init } from '@pyreon/ui-core'

init({ component: 'section' })
```

```ts title="src/main.ts"
import './ui-setup'
import { App } from './App'
```

`config` is the object that holds the current settings. The other UI packages read it. In an app, use `init()` to change it.

## Low-Level Context & Provider

```tsx
import { context, Provider } from '@pyreon/ui-core'
```

- `context` holds `{ theme, mode, isDark, isLight }`. `useContext(context)` returns a function. Call it to read the current values. For the mode alone, use [`useColorMode()`](#usecolormode-read-the-mode).
- `Provider` sets only this context. The `Provider` of rocketstyle is built on it. In an app, use `PyreonUI`, which also sets the theme for styler and unistyle.

## The theme-engine registration seam (`getThemeEngine` / `setThemeEngine`)

`PyreonUI` needs `@pyreon/unistyle` to prepare a theme, but ui-core does not depend on it. Unistyle registers itself when it is imported. If your theme has no effect and the development console says that unistyle is not loaded, import something from `@pyreon/unistyle`, for example `breakpoints`. `@pyreon/elements` imports it for you.

The two functions behind this are in `@pyreon/ui-core/internal`. They connect the `@pyreon` packages with each other and can change in any release (see [What counts as public API](/docs/stability-and-direction#what-counts-as-public-api)). Apps do not call them.

## Utilities

The UI packages share these helpers. You can use them in your app too.

### Object Helpers

```ts
import { get, merge, omit, pick, set } from '@pyreon/ui-core'

merge({}, { a: 1 }, { b: 2 }) // { a: 1, b: 2 }; arrays and JSX are replaced
omit({ a: 1, b: 2, c: 3 }, ['b']) // { a: 1, c: 3 }
pick({ a: 1, b: 2, c: 3 }, ['a']) // { a: 1 }
get({ a: { b: 1 } }, 'a.b') // 1
get({}, 'a.b', 'none') // 'none'
set({}, 'a.b', 1) // { a: { b: 1 } }
```

- `merge` merges nested plain objects and replaces arrays. It changes and returns its **first** argument, so start with `{}` to keep your data as it is. `set` also changes the object you pass.
- `omit` and `pick` work on component props: a prop that follows a signal still does so in the copy. `omit` also takes a `Set` of names.
- `get`, `set` and `merge` ignore the keys `__proto__`, `prototype` and `constructor`, so a path from outside cannot change the prototype of all objects.

### Empty Check

```ts
import { isEmpty } from '@pyreon/ui-core'

isEmpty({}) // true
isEmpty([]) // true
isEmpty(null) // true
isEmpty({ a: 1 }) // false
```

Use `isEmpty` for objects and arrays. It returns `true` for everything else, such as a string.

### Throttle

```ts
import { throttle } from '@pyreon/ui-core'

const onScroll = throttle(() => console.log(window.scrollY), 100)

window.addEventListener('scroll', onScroll)
onScroll.cancel() // drops a call that is still waiting
```

The function runs at most once per 100 ms: at the first call, and once more at the end with the latest arguments. Turn one of them off with a third argument, `{ leading: false }` or `{ trailing: false }`.

### Component Composition

```ts
import { compose } from '@pyreon/ui-core'

const shout = compose(
  (text: string) => `${text}!`,
  (text: string) => text.toUpperCase(),
)

shout('hi') // 'HI!'
```

`compose` runs from right to left: the last function first.

`hoistNonReactStatics(target, source)` copies the extra properties of one component to another. Use it when you wrap a component and want to keep its own properties. It leaves out `displayName` and `defaultProps`, and since 0.64 also the mark of `nativeCompat`.

### Stable Values

To keep one and the same object while its content stays equal, tell a computed what equal means:

```ts
import { computed, signal } from '@pyreon/reactivity'

const status = signal('open')
const filter = computed(() => ({ status: status() }), { equals: (a, b) => a.status === b.status })
```

### Slot & Component Helpers

These are for authors of components that take content as a prop, as `beforeContent` of `Element` does:

```tsx
import { resolveSlot } from '@pyreon/ui-core'
import type { VNodeChild } from '@pyreon/core'

function Field(props: { icon?: VNodeChild; children?: VNodeChild }) {
  return (
    <label>
      {() => resolveSlot(props.icon)}
      {props.children}
    </label>
  )
}
```

- `resolveSlot(value)` accepts text, an element, a component (`icon={StarIcon}`) or a function that returns content. Call it inside `{() => …}`, so that signals in the content are followed.
- `render(content, attachProps?)` returns text, numbers and lists as they are. It renders a function as a component with `attachProps`. Since 0.62 an element gets `attachProps` too, and what it sets itself stays: classes are joined, styles are merged with its own value on top, and both refs and both handlers of an event are called, its own first. For `null`, `undefined`, `false` and `''` it returns `null`.
- `isPyreonComponent(value)` is `true` for a component and `false` for a function that returns content. It goes by a marker of the UI packages, a `displayName`, or a name that starts with a capital letter.

## HTML Tag Constants

```ts
import { HTML_TAGS, HTML_TEXT_TAGS } from '@pyreon/ui-core'

HTML_TAGS.includes('button') // true
HTML_TEXT_TAGS.includes('p') // true
```

`HTML_TAGS` lists the tags for page content, and `HTML_TEXT_TAGS` those that usually hold text. `head`, `script`, `style`, `meta`, `link` and `title` are not in the lists.

The matching types are `HTMLTags` and `HTMLTextTags`. `HTMLTagAttrsByTag<'a'>` gives the DOM type of a tag, here `HTMLAnchorElement`.

## API Reference

### `PyreonUI(props)`

| Prop | Type | Description |
| --- | --- | --- |
| `theme` | `PyreonTheme \| (() => PyreonTheme)` | The theme. Without it, the one of the nearest `PyreonUI` around. |
| `mode` | `ColorModeInput \| (() => ColorModeInput)` | `'light'`, `'dark'` or `'system'`. Without it, the mode of the nearest `PyreonUI` or `ColorModeProvider` around, or `'light'`. |
| `inversed` | `boolean` | Swap light and dark for this section. |
| `children` | `VNodeChild` | The content. |

### Exports

| Export | Type | Description |
| --- | --- | --- |
| `PyreonUI` | Component | Gives the theme and the mode to its content |
| `useThemeValue` | Hook | One theme value, by path |
| `useRootSize` | Hook | The root font size, `pxToRem` and `remToPx` |
| `useSpacing` | Hook | A function for spacing steps |
| `init` | Function | Settings for the whole UI system |
| `config` | Object | The current settings |
| `resolveCssVariables` | Function | The CSS-variables settings with defaults: `{ enabled, prefix, attribute }` |
| `cssVariablesPrePaintScript` | Function | The script for the `<head>` that sets the mode before the first paint |
| `Provider` | Component | Low-level provider for `context`, use `PyreonUI` |
| `context` | Context | `{ theme, mode, isDark, isLight }` |
| `compose` | Function | Combine functions, right to left |
| `render` | Function | Render content of any kind |
| `resolveSlot` | Function | Render a content prop inside a reactive function |
| `isPyreonComponent` | Function | Tell a component from a function that returns content |
| `hoistNonReactStatics` | Function | Copy extra properties between components |
| `merge` | Function | Merge nested objects into the first one |
| `omit` | Function | Copy an object without some keys |
| `pick` | Function | Copy only some keys of an object |
| `get` | Function | Read a nested value by path |
| `set` | Function | Write a nested value by path |
| `throttle` | Function | Limit how often a function runs |
| `isEmpty` | Function | Check for an object or array without content |
| `HTML_TAGS` | Array | HTML tags for page content |
| `HTML_TEXT_TAGS` | Array | HTML tags that usually hold text |

### Types

| Type | Description |
| --- | --- |
| `PyreonUIProps` | Props of `PyreonUI` |
| `PyreonTheme` | A theme: `rootSize?`, `breakpoints?` and your own keys |
| `ColorMode` | `'light' \| 'dark'` |
| `ColorModeInput` | `'light' \| 'dark' \| 'system'` |
| `CoreContextValue` | `{ theme, mode, isDark, isLight }` |
| `CSSEngineConnector` | The CSS engine: `css`, `styled`, `keyframes` |
| `CssVariablesConfig` | `{ prefix?, attribute? }` |
| `ResolvedCssVariablesConfig` | `{ enabled, prefix, attribute }` |
| `CssVariablesPrePaintOptions` | `{ attribute?, storageKey?, fallback? }` |
| `Breakpoints` | Screen sizes by name, such as `{ sm: 576, md: 768 }` |
| `BreakpointKeys` | The names in `Breakpoints` |
| `HTMLTags`, `HTMLTextTags` | The tag names of the two lists |
| `HTMLElementAttrs` | The DOM type of each tag |
| `HTMLTagAttrsByTag<T>` | The DOM type of the tag `T` |
| `Render` | Type of `render` |
| `IsEmpty` | Type of `isEmpty` |
| `UseThemeValue`, `UseRootSize`, `UseSpacing` | Types of the three theme hooks |

## Next

- [Build a design system](/docs/guides/styling-theming): a theme, a base and a button in a whole app
- [Rocketstyle](/docs/rocketstyle): components with variants
- [Unistyle](/docs/unistyle): screen sizes and all property names
