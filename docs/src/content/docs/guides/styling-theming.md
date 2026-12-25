---
title: "Build a design system"
description: "Describe a component by its variants, take every colour and size from one theme, and get typed props, responsive values and dark mode from it."
---

Once an app has many components that come in several sizes, states and two themes, writing the CSS for every combination becomes work. Pyreon's UI packages let you describe each part once. This guide builds a button that way:

```tsx
<Button state="danger" size="small">
  Delete
</Button>
```

`state` and `size` are checked by TypeScript, the colours come from your theme, and dark mode needs no extra code where the button is used.

For a handful of components, plain CSS is the shorter way: [Style your app](/docs/guides/style-your-app).

## The packages

```bash
npm install @pyreon/ui-core @pyreon/unistyle @pyreon/styler @pyreon/elements @pyreon/rocketstyle
```

| Package | What it does |
| --- | --- |
| [ui-core](/docs/ui-core) | `PyreonUI` gives the theme and the light or dark mode to everything inside it |
| [unistyle](/docs/unistyle) | turns theme values into CSS, one value or one per screen size |
| [styler](/docs/styler) | writes the CSS and the class names, on the server and in the browser |
| [elements](/docs/elements) | `Element`, a box that can be any HTML tag and lays out its content |
| [rocketstyle](/docs/rocketstyle) | components with variants such as `state` and `size` |

## 1. The theme

A theme is a plain object. `breakpoints` adds the screen sizes, and the rest is yours to name:

```ts title="src/design/theme.ts"
import { breakpoints } from '@pyreon/unistyle'

export const theme = {
  ...breakpoints,
  color: {
    accent: '#0c857b',
    accentHover: '#0f766e',
    danger: '#dc2626',
    dangerHover: '#b91c1c',
    onAccent: '#ffffff',
    surface: { light: '#f4f4f5', dark: '#141416' },
    text: { light: '#18181b', dark: '#fafafa' },
    border: { light: '#d4d4d8', dark: '#27272a' },
  },
}

export type Theme = typeof theme
```

## 2. A base for all components

This file is written once, and every component starts from it. It tells rocketstyle the type of your theme, and it says how the values become CSS, with hover, keyboard focus and disabled:

```ts title="src/design/base.ts"
import { Element } from '@pyreon/elements'
import { rocketstyle } from '@pyreon/rocketstyle'
import { makeItResponsive, styles } from '@pyreon/unistyle'
import type { Theme } from './theme'

const create = rocketstyle().withTheme<Theme>()

export const base = create({ name: 'Base', component: Element }).styles(
  (css) => css`
    ${({ $rocketstyle }) => {
      const { hover, focus, disabled, ...rest } = $rocketstyle
      const toCss = (theme: Record<string, unknown> = {}) => makeItResponsive({ theme, styles, css })

      return css`
        ${toCss(rest)};
        &:hover { ${toCss(hover)}; }
        &:focus-visible { ${toCss(focus)}; }
        &:disabled { ${toCss(disabled)}; }
      `
    }}
  `,
)
```

`$rocketstyle` holds the values that apply to one button, after its state and size are merged in. Without this file, the `hover`, `focus` and `disabled` groups below would not produce any CSS.

## 3. The button

```ts title="src/design/button.ts"
import { base } from './base'

export const Button = base
  .config({ name: 'Button' })
  .attrs({ tag: 'button' })
  .theme((t) => ({
    fontWeight: 600,
    borderWidth: 0,
    borderRadius: 6,
    cursor: 'pointer',
    focus: { outline: `2px solid ${t.color.accent}`, outlineOffset: '2px' },
    disabled: { opacity: 0.5, cursor: 'not-allowed' },
  }))
  .states((t, mode) => ({
    primary: { backgroundColor: t.color.accent, color: t.color.onAccent, hover: { backgroundColor: t.color.accentHover } },
    danger: { backgroundColor: t.color.danger, color: t.color.onAccent, hover: { backgroundColor: t.color.dangerHover } },
    quiet: {
      backgroundColor: mode(t.color.surface.light, t.color.surface.dark),
      color: mode(t.color.text.light, t.color.text.dark),
      hover: { backgroundColor: mode(t.color.border.light, t.color.border.dark) },
    },
  }))
  .sizes({
    small: { fontSize: 14, paddingX: 12, paddingY: 6 },
    medium: { fontSize: 16, paddingX: { xs: 16, md: 24 }, paddingY: 10 },
  })
```

- `.attrs()` sets props that every button has. Here it picks the HTML tag.
- `.theme()` holds what all buttons share.
- `.states()` and `.sizes()` hold the choices. Their names become the values of the `state` and `size` props, and there is `.variants()` for a third choice.
- `mode(light, dark)` picks a value by theme.
- `{ xs: 16, md: 24 }` is 16 on small screens and 24 from the `md` size up. A number for a font size, a padding or a radius is in pixels and comes out as `rem`.

Inside a form, this button sends the form when it is pressed, as every HTML button does.

## 4. Give the app its theme

`PyreonUI` goes around the content of your layout. In an app from create-zero, `resolvedColorMode()` connects it with the light and dark switch in the header:

```tsx title="src/routes/_layout.tsx"
import { RouterView } from '@pyreon/router'
import { init, PyreonUI } from '@pyreon/ui-core'
import { resolvedColorMode, ColorModeToggle } from '@pyreon/zero/color-mode'
import { theme } from '../design/theme'

init({ cssVariables: true })

export function layout() {
  return (
    <PyreonUI theme={theme} mode={resolvedColorMode()}>
      <header class="app-header">
        <ColorModeToggle class="theme-toggle" />
      </header>
      <main class="app-main">
        <RouterView />
      </main>
    </PyreonUI>
  )
}
```

`init({ cssVariables: true })` writes the theme as CSS variables. Together with `colorMode: true` in your `vite.config.ts`, which create-zero writes for you, the page appears in the right colours for every visitor, and a switch between light and dark changes one attribute on `<html>`.

Without zero, write `mode="system"` to follow the device, or pass a signal of your own.

## 5. Use it

```tsx title="src/routes/files.tsx"
import { signal } from '@pyreon/reactivity'
import { Button } from '../design/button'

export default function Files() {
  const deleting = signal(false)

  return (
    <>
      <h1>Files</h1>
      <Button state="primary" size="medium">
        Upload
      </Button>
      <Button state={deleting() ? 'quiet' : 'danger'} size="medium" disabled={deleting()} onClick={() => deleting.set(true)}>
        {deleting() ? 'Deleting…' : 'Delete all'}
      </Button>
    </>
  )
}
```

A signal in `state` or `size` changes the class on the same button. A name that does not exist, such as `state="primry"`, is a type error.

## Your own CSS next to it

The CSS of these components is in [cascade layers](https://developer.mozilla.org/en-US/docs/Web/CSS/@layer), so a rule in a normal stylesheet always wins over it. That helps when you want to override something, and it hurts when the stylesheet starts with a reset for every element. The `global.css` of a new app does, and its `padding: 0` would remove the padding of your button. Put the reset into the lowest layer:

```css title="src/global.css"
@layer elements {
  *,
  *::before,
  *::after {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }
}
```

## Good to know

- **Property names start with the group:** `borderWidthTop`, not `borderTopWidth`. The other order has no effect.
- **Layout goes into `.attrs()`:** `tag`, `direction`, `gap` and alignment are props of `Element`. Colours, spacing and borders go into `.theme()`.
- **For one special case, add a named choice** with [`.multiple()`](/docs/rocketstyle) instead of passing CSS where the component is used. The name says why it looks different.

## Next

- [Rocketstyle](/docs/rocketstyle) has the full list of choices, and how to add your own.
- [Unistyle](/docs/unistyle) lists the values a theme understands and how screen sizes work.
- [Animations and transitions](/docs/guides/animations)
