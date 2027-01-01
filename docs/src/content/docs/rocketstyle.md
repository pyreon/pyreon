---
title: Rocketstyle
description: Build components with typed variants such as state and size, and take every colour and spacing from one theme.
---

`@pyreon/rocketstyle` builds components that come in several looks. You describe each choice once, for example `state` and `size`. Rocketstyle merges the chosen values and gives the element one CSS class. Use it when many components share a theme. For a handful of components, plain CSS is shorter.

<PackageBadge name="@pyreon/rocketstyle" href="/docs/rocketstyle" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/ui-core @pyreon/unistyle @pyreon/styler @pyreon/elements @pyreon/rocketstyle
```

```bash [bun]
bun add @pyreon/ui-core @pyreon/unistyle @pyreon/styler @pyreon/elements @pyreon/rocketstyle
```

```bash [pnpm]
pnpm add @pyreon/ui-core @pyreon/unistyle @pyreon/styler @pyreon/elements @pyreon/rocketstyle
```

```bash [yarn]
yarn add @pyreon/ui-core @pyreon/unistyle @pyreon/styler @pyreon/elements @pyreon/rocketstyle
```

:::

Rocketstyle holds the variants. The other packages give it the theme provider ([ui-core](/docs/ui-core)), the CSS values ([unistyle](/docs/unistyle)), the style sheet ([styler](/docs/styler)) and a base element ([elements](/docs/elements)).

## Quick start

The theme is a plain object. `breakpoints` adds the screen sizes, and you name the rest:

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
  },
}

export type Theme = typeof theme
```

You write the base once, and every component starts from it. `withTheme<Theme>()` gives your callbacks the type of the theme:

```ts title="src/design/base.ts"
import { Element } from '@pyreon/elements'
import { rocketstyle } from '@pyreon/rocketstyle'
import type { Theme } from './theme'

const create = rocketstyle().withTheme<Theme>()

export const base = create({ name: 'Base', component: Element })
```

This is enough since 0.62. In 0.61 the `hover`, `focus` and `disabled` groups below give no CSS by themselves, so take the base with [a step of its own](#write-the-step-yourself).

Now a button with two states and two sizes:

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
  .states((t) => ({
    primary: { backgroundColor: t.color.accent, color: t.color.onAccent, hover: { backgroundColor: t.color.accentHover } },
    danger: { backgroundColor: t.color.danger, color: t.color.onAccent, hover: { backgroundColor: t.color.dangerHover } },
  }))
  .sizes({
    small: { fontSize: 14, paddingX: 12, paddingY: 6 },
    medium: { fontSize: 16, paddingX: { xs: 16, md: 24 }, paddingY: 10 },
  })
```

`PyreonUI` gives the theme to everything inside it:

```tsx title="src/App.tsx"
import { signal } from '@pyreon/reactivity'
import { PyreonUI } from '@pyreon/ui-core'
import { Button } from './design/button'
import { theme } from './design/theme'

export function App() {
  const failed = signal(false)

  return (
    <PyreonUI theme={theme}>
      <Button state={failed() ? 'danger' : 'primary'} size="medium" onClick={() => failed.set(true)}>
        {failed() ? 'Try again' : 'Save'}
      </Button>
      <Button state="danger" size="small" disabled>
        Delete
      </Button>
    </PyreonUI>
  )
}
```

- The names in `.states()` and `.sizes()` become the values of the `state` and `size` props. `state="primry"` is a type error. A wrong name that arrives in data applies no style, and development warns about it once, with the names that exist.
- A signal in `state` or `size` changes the class on the same element.
- `{ xs: 16, md: 24 }` is 16 on small screens and 24 from the `md` size up. A number for a font size, a padding or a radius is in pixels and comes out as `rem`.

The guide [Build a design system](/docs/guides/styling-theming) builds the same button step by step, with dark mode.

## Why Rocketstyle?

Three states, three sizes, two variants and two colour modes make 36 different buttons. In rocketstyle you write three states, three sizes and two variants. The values of the active choices are merged in this order, and a later one wins:

1. `.theme()`, the values that every button has
2. the active `state`, then `size`, then `variant`
3. [`.params()`](#caller-chosen-values-params)
4. [`.multiple()`](#one-off-looks-add-a-modifier-do-not-pass-styles)
5. [`.modifiers()`](#custom-dimensions)

<Example file="./examples/rocketstyle/multi-dimensional-button" title="state + size + variant, live" />

## How values become CSS

`.theme()`, `.states()` and the others hold values. They do not write CSS. The merged values arrive in `.styles()` as `$rocketstyle`, and `.styles()` writes the CSS.

- **A component without any `.styles()`** gets an automatic step. It writes the plain values, and the groups `hover`, `focus`, `active`, `disabled` and `readOnly` as rules for [their states](#pseudo-states).
- **A component with a `.styles()`** has no automatic step. Your `.styles()` must write the values and the groups itself. Without that, everything from `.theme()` and `.states()` is missing on the page.
- **`.styles()` calls add up.** A component that starts from a base with a `.styles()` keeps the CSS of the base, and you can add more to it.

Since 0.62. In 0.61 the automatic step leaves the groups out.

### Write the step yourself

You need this as soon as a component has CSS of its own in `.styles()`, or when a state needs another selector. Write the step once, in the base:

```ts title="src/design/base.ts"
import { Element } from '@pyreon/elements'
import { rocketstyle } from '@pyreon/rocketstyle'
import { makeItResponsive, styles } from '@pyreon/unistyle'
import type { Theme } from './theme'

const create = rocketstyle().withTheme<Theme>()

export const base = create({ name: 'Base', component: Element }).styles(
  (css) => css`
    ${({ $rocketstyle }) => {
      const { hover, focus, active, disabled, ...rest } = $rocketstyle
      const toCss = (theme: Record<string, unknown> = {}) => makeItResponsive({ theme, styles, css })

      return css`
        ${toCss(rest)};
        &:hover { ${toCss(hover)}; }
        &:focus-visible { ${toCss(focus)}; }
        &:active { ${toCss(active)}; }
        &:disabled { ${toCss(disabled)}; }
      `
    }}
  `,
)
```

Keep this order. The selectors are equally strong, so the last one that matches wins.

### The property names

The property names come from [unistyle](/docs/unistyle). Most are the CSS names in camel case, and there are short forms such as `paddingX`. A name with a hyphen is written as it is, so you can set a CSS variable: `'--gap': '8px'`. A name that is no CSS property writes no CSS. TypeScript can [find some wrong names](#check-the-property-names).

## The Factory

`rocketstyle(config?)` returns a factory. The factory takes a name and a base component, and gives you a component with the methods below:

```ts
import { Element } from '@pyreon/elements'
import { rocketstyle } from '@pyreon/rocketstyle'
import type { Theme } from './design/theme'

const create = rocketstyle().withTheme<Theme>()

const Card = create({ name: 'Card', component: Element })
  .theme((t) => ({ borderRadius: 8, padding: 16, color: t.color.text.light }))
```

Both `name` and `component` are required. In development, a missing one throws an error. `component` is a Pyreon component and not a tag name. For a plain HTML tag, start from `Element` and set the tag with `.attrs({ tag: 'button' })`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `dimensions` | `Record<string, DimensionValue>` | the 5 built-ins | Your own set of choices (see [Custom Dimensions](#custom-dimensions)). |
| `useBooleans` | `boolean` | `false` | Also accept each value as its own prop, `<Button primary />` (see [Booleans vs Strings](#booleans-vs-strings)). |

### Type the theme

`withTheme<Theme>()` tells the callbacks what your theme looks like. Without it, `t` is an empty type and `t.color` is a type error. It changes only the types. The theme itself comes from `PyreonUI`.

An app with several factories can declare the type once for all of them:

```ts title="src/design/types.ts"
import type { Theme } from './theme'

declare module '@pyreon/rocketstyle' {
  interface ThemeDefault extends Theme {}
}
```

Do this only in an app. In a library, use `withTheme`, because a global declaration also changes the types in the app that installs it.

### Check the property names

By default, `.states()` and the other choices accept any property name and any value. Connect unistyle's list of names, and TypeScript finds some of the mistakes:

```ts title="src/design/types.ts"
import type { ITheme } from '@pyreon/unistyle'

declare module '@pyreon/rocketstyle' {
  interface StylesDefault extends ITheme {}
}
```

| You write | Result |
| --- | --- |
| `{ color: 5 }` | type error, the value has the wrong type |
| `{ backgroundColour: 'red' }` | type error, no name in the object is known |
| `{ padding: 16, paddin: 16 }` | **no error**, because `padding` is known |

So a wrong name next to a correct one still passes. When a style is missing on the page, check the spelling first.

This works in `.states()`, `.sizes()`, `.variants()`, `.multiple()`, `.modifiers()` and `.params()`. In `.theme()` you can use names of your own, so names and values are not checked there. Only names that unistyle knows to draw nothing are a type error: one from before 0.63, such as `borderWidthTop`, or one with a prefix, such as `WebkitLineClamp`. A typing error such as `paddin` is not.

## The Chainable Builder

Every method returns a **new** component and leaves the original as it is. So you can keep one button and build others from it. You can call the methods in any order and more than once. The examples below use `base`, `Button` and `theme` from the [quick start](#quick-start).

### `.theme(callback)`: values every instance has

`.theme()` takes an object, or a callback that receives `(theme, mode, css)`:

```ts
const Card = base.config({ name: 'Card' }).theme((t, mode) => ({
  padding: 16,
  borderRadius: 8,
  backgroundColor: mode(t.color.surface.light, t.color.surface.dark),
}))
```

`theme` is the theme from `PyreonUI`, and `mode(light, dark)` picks a value by [colour mode](#darklight-mode). A second `.theme()` is merged over the first.

### Dimension methods: `.states()` / `.sizes()` / `.variants()`

A dimension is one choice that the user of the component makes. The method is plural and the prop is singular:

| Method | Prop | Use it for |
| --- | --- | --- |
| `.states(...)` | `state` | The meaning: `primary`, `danger`, `quiet` |
| `.sizes(...)` | `size` | The size: `small`, `medium`, `large` |
| `.variants(...)` | `variant` | The shape: `solid`, `outline` |

Each name maps to an object of values:

```tsx
const Tag = base
  .config({ name: 'Tag' })
  .theme({ borderRadius: 4 })
  .sizes({
    small: { fontSize: 12, padding: '2px 6px' },
    medium: { fontSize: 14, padding: '4px 10px' },
  })
  .variants({
    solid: { backgroundColor: '#e4e4e7' },
    outline: { borderWidth: 1, borderStyle: 'solid', borderColor: '#d4d4d8' },
  })

const example = (
  <Tag size="small" variant="outline">
    New
  </Tag>
)
```

All of these props are optional. A prop that you leave out adds nothing.

### Dimension callbacks: `(theme, mode, css)`

Use a callback when the values come from the theme:

```ts
const Alert = base.config({ name: 'Alert' }).states((t, mode) => ({
  info: { color: mode(t.color.text.light, t.color.text.dark) },
  error: { backgroundColor: t.color.danger, color: t.color.onAccent },
}))
```

The callback receives the theme, not the props of the component. When a value depends on a prop, use [`.params()`](#caller-chosen-values-params).

### `.attrs(...)`: default props

`.attrs()` sets props that every instance has. The user of the component can override each of them.

```ts
const CloseButton = Button.attrs({ 'aria-label': 'Close', title: 'Close' })
```

The callback form receives `(props, theme, helpers)`. `helpers` holds `mode`, `isDark` and `isLight`. The callback runs once, when the component is created. For a prop that follows a signal, return a function:

```tsx
const SaveButton = Button.attrs((props) => ({
  title: () => (props.disabled ? 'Fill in the name first' : 'Save'),
}))

const name = signal('')
const example = (
  <SaveButton state="primary" disabled={name() === ''}>
    Save
  </SaveButton>
)
```

**Props of one HTML tag.** `Element` can be any tag, so props such as `type` and `href` are not in its types. Add the ones you need:

```tsx
const FormButton = Button.attrs<{ type?: 'button' | 'submit' }>({ type: 'button' })
const LinkButton = Button.attrs<{ href?: string }>({ tag: 'a' })

const submit = <FormButton type="submit">Send</FormButton>
const link = <LinkButton href="/files">Files</LinkButton>
```

A `<button>` without a `type` sends the form it is in, as in plain HTML.

The second argument has two options:

```ts
const Labelled = Button
  // Applied first. Later .attrs() callbacks see these values and can replace them.
  .attrs({ lang: 'en' }, { priority: true })
  // Later .attrs() callbacks see `tone` too, but it does not reach the element.
  .attrs({ tone: 'soft' }, { priority: true, filter: ['tone'] })
```

:::note{title="Layout goes into .attrs(), looks go into .theme()"}
`Element` lays out its content through props: `tag`, `direction`, `gap`, `block`, `alignX` and `alignY`. In an element without `beforeContent` and `afterContent`, use `contentAlignX` and `contentAlignY` for the alignment. Set these in `.attrs()`. Colours, spacing, borders and shadows go into `.theme()`. The [Elements](/docs/elements) page lists all layout props.
:::

### ``.styles(css => css`...`)``: write the CSS yourself

Use `.styles()` for CSS that a value cannot express, such as a `::before` or an animation. Start from a base that [writes the values itself](#write-the-step-yourself), and the component keeps the CSS of the base:

```ts
const Quote = base
  .config({ name: 'Quote' })
  .theme({ paddingX: 24 })
  .styles(
    (css) => css`
      &::before {
        content: '“';
      }
    `,
  )
```

The functions inside the template receive two values:

- `$rocketstyle`: the merged values for this instance. The groups `hover`, `focus`, `active`, `disabled`, `pressed` and `readOnly` are always there, and empty when you did not set them.
- `$rocketstate`: the active choices, such as `$rocketstate.state`, and `$rocketstate.pseudo` with the flags that came in [as props or from a parent](#react-to-a-parent).

:::warning{title="The first .styles() replaces the automatic step"}
With the `base` of the quick start, `Quote` would lose its padding: that base has no `.styles()`, so this one is the first, and it does not write the values. Give your base [a step of its own](#write-the-step-yourself) before you add a `.styles()` to a component.
:::

### `.compose(hocs)`: wrap in other components

`.compose()` takes named functions that receive the component and return a new one. The first entry is the innermost:

```tsx
import type { ElementType } from '@pyreon/rocketstyle'

const withFieldset = (Component: ElementType): ElementType => (props) => (
  <fieldset>
    <Component {...props} />
  </fieldset>
)

const GroupedButton = Button.compose({ withFieldset })
const PlainAgain = GroupedButton.compose({ withFieldset: null })
```

An entry with `null` or `false` is skipped, so you can remove one by its name.

### `.statics(meta)`: attach your own data

```ts
const Documented = Button.statics({ category: 'form', since: '1.2' })

Documented.meta.category // 'form'
```

### `.config(options)`: name, base component, context

```tsx
import { Link } from '@pyreon/router'

const ButtonLink = Button.config({ name: 'ButtonLink', component: Link })

const example = (
  <ButtonLink to="/files" state="primary">
    Files
  </ButtonLink>
)
```

| Key | Type | Description |
| --- | --- | --- |
| `name` | `string` | The `displayName`. In development it is also in the `data-rocketstyle` attribute. |
| `component` | `ElementType` | Render another component. It must pass `class` to its element. The props are typed from the new component. |
| `provider` | `boolean` | Share the hover, focus and pressed state with the components inside (see [React to a parent](#react-to-a-parent)). |
| `consumer` | `function` | Take that state, or the choices of the parent, and set this component's own `state`, `size` or `variant` from them. |
| `inversed` | `boolean` | Swap light and dark for this component's own values (see [Dark/Light Mode](#darklight-mode)). |
| `DEBUG` | `boolean` | Log each new instance with `console.debug`, in development only. |
| `passProps` | array of names | Only with `useBooleans: true`: boolean choices that the base component should also receive as props. |

:::warning{title="A new component clears .attrs() and .compose()"}
`.config({ component })` with a different component removes the earlier `.attrs()` and `.compose()` calls, because they were written for the old component. The values and `.styles()` stay. Call `.attrs()` again after `.config()` for the props you still need.
:::

## Pseudo-States

Write the values for hover, focus and disabled as groups inside `.theme()` or inside a choice. The group inside a choice is merged over the one in `.theme()`:

```ts
const RowButton = base
  .config({ name: 'RowButton' })
  .attrs({ tag: 'button' })
  .theme((t) => ({
    hover: { textDecoration: 'underline' },
    focus: { outline: `2px solid ${t.color.accent}`, outlineOffset: '2px' },
    disabled: { opacity: 0.5 },
  }))
  .states((t) => ({
    danger: { color: t.color.danger, hover: { color: t.color.dangerHover } },
  }))
```

Each group becomes a rule for its state:

| Group | Applies |
| --- | --- |
| `hover` | `:hover`, on every component that has the group. On a touch screen the browser keeps it after a tap, until the next tap elsewhere. |
| `readOnly` | `[readonly]` |
| `focus` | `:focus-visible`: when the keyboard moves the focus to a button, and not when somebody clicks it. A text field shows it always. |
| `active` | `:active` |
| `pressed` | only with the `pressed` prop, or [from a parent](#react-to-a-parent) |
| `disabled` | `:disabled`, also inside a disabled `<fieldset>`, and `[aria-disabled="true"]` for a link or another tag that cannot be disabled |

When two groups set the same value, the one further down in the table wins.

Since 0.62. In 0.61, and in a component with a `.styles()`, a group gives CSS only when [the `.styles()` writes it](#write-the-step-yourself).

Each group is also a boolean prop of every rocketstyle component. `<RowButton hover>` looks as if the mouse was on it, for example in a catalogue of all states. A component with the `disabled` prop leaves `hover`, `active` and `pressed` out. The props `hover`, `focus`, `active` and `pressed` do not reach the element.

### React to a parent

A component with `provider: true` shares its hover, focus and pressed state with the components inside it. A component with a `consumer` receives that state, and shows its own groups for it. Here an icon changes its colour when the mouse is over the whole row:

```tsx
const MenuRow = base.config({ name: 'MenuRow', provider: true })

const MenuIcon = base
  .config({ name: 'MenuIcon', consumer: (ctx) => ctx(({ pseudo }) => ({ pseudo })) })
  .theme((t) => ({ color: 'gray', hover: { color: t.color.accent } }))

const example = (
  <MenuRow>
    <MenuIcon>★</MenuIcon> Favourites
  </MenuRow>
)
```

Since 0.62. With a base that [writes the step itself](#write-the-step-yourself), and in 0.61, read the state of the parent in a `.styles()`. It is in `$rocketstate.pseudo`:

```tsx
import { makeItResponsive, styles } from '@pyreon/unistyle'

const StyledMenuIcon = MenuIcon.styles(
  (css) => css`
    ${({ $rocketstyle, $rocketstate }) =>
      $rocketstate.pseudo.hover && makeItResponsive({ theme: $rocketstyle.hover, styles, css })};
  `,
)
```

A `consumer` can also choose the `state`, `size` or `variant` of its component, for example `consumer: (ctx) => ctx(({ pseudo }) => ({ state: pseudo.hover ? 'active' : 'idle' }))`. The choice follows the parent, and the component's own prop wins over it.

For the look of the row itself, use its `hover`, `focus` and `active` groups. In a `.styles()` of its own, `$rocketstate.pseudo` has its state as well, for what a group cannot say. Since 0.62. In 0.61 a provider does not follow its own mouse there. `pseudo.focus` is also on after a click, so a focus ring belongs into the `focus` group.

## Dark/Light Mode

`mode(light, dark)` picks a value by the colour mode. It is the second argument of `.theme()` and of the dimension callbacks, and the third of a `.params()` function:

```tsx
const Panel = base
  .config({ name: 'Panel' })
  .theme((t, mode) => ({
    padding: 16,
    backgroundColor: mode(t.color.surface.light, t.color.surface.dark),
    color: mode(t.color.text.light, t.color.text.dark),
  }))

const example = (
  <PyreonUI theme={theme} mode="system">
    <Panel>Follows the device</Panel>
    <PyreonUI inversed>
      <Panel>The opposite mode</Panel>
    </PyreonUI>
  </PyreonUI>
)
```

The mode comes from [`PyreonUI`](/docs/ui-core#mode): `"light"`, `"dark"`, `"system"` or a signal.

`mode()` takes the whole value. It works inside the `css` template that the callbacks get as their third argument: ``extendCss: css`color: ${mode('black', 'white')};` ``. It does not work inside a plain template string, because the mode is not known while the string is built. Write `border: mode('1px solid black', '1px solid white')`, not `` `1px solid ${mode('black', 'white')}` ``. Development warns about it.

For a section in the opposite mode, wrap it in `<PyreonUI inversed>`. `.config({ inversed: true })` is for a single component, also with [CSS variables](/docs/ui-core#css-variables-theming-mode), and does not change its children.

## Booleans vs Strings

By default the props take names: `<Button state="primary" />`. With `useBooleans: true`, each name is also a prop of its own:

```tsx
const createWithBooleans = rocketstyle({ useBooleans: true }).withTheme<Theme>()

const Chip = createWithBooleans({ name: 'Chip', component: Element }).states((t) => ({
  primary: { color: t.color.accent },
  danger: { color: t.color.danger },
}))

const short = <Chip primary>New</Chip>
const long = <Chip state="primary">New</Chip>
```

Both forms work then. When an instance has both, the string wins. With the default `useBooleans: false`, `<Button primary />` is a type error and does nothing at runtime.

## Custom Dimensions

These five choices are built in:

| Method | Prop | Takes a list? | Values can be functions? |
| --- | --- | --- | --- |
| `.states()` | `state` | no | no |
| `.sizes()` | `size` | no | no |
| `.variants()` | `variant` | no | no |
| `.multiple()` | `multiple` | **yes** | no |
| `.modifiers()` | `modifier` | **yes** | **yes** |

`.modifiers()` runs last. A value can be a function that receives everything merged so far, so it can turn a filled button into an outlined one of the same colour:

```tsx
const OutlinedButton = Button.modifiers({
  outlined: (current: { backgroundColor?: string | null }) => ({
    color: current.backgroundColor,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderStyle: 'solid',
    hover: { backgroundColor: 'transparent' },
  }),
})

const example = (
  <OutlinedButton state="danger" modifier="outlined">
    Delete
  </OutlinedButton>
)
```

You can also name your own dimensions. The key is the method and the value is the prop. Your map replaces the built-in one, so repeat the choices that you want to keep:

```tsx
const createBadge = rocketstyle({
  dimensions: {
    sizes: 'size',
    tones: 'tone',
    decorations: { propName: 'decoration', multi: true },
  },
})

const Badge = createBadge({ name: 'Badge', component: Element })
  .attrs({ tag: 'span' })
  .tones({ info: { color: 'blue' }, warn: { color: 'orange' } })
  .decorations({ pill: { borderRadius: 999 }, bordered: { borderWidth: 1, borderStyle: 'solid' } })

const example = (
  <Badge tone="warn" decoration={['pill', 'bordered']}>
    Beta
  </Badge>
)
```

`multi: true` accepts a list. `transform: true` makes it work as `.modifiers()` does.

:::warning{title="Reserved names"}
A dimension cannot be called `light`, `dark`, `provider`, `consumer`, `DEBUG`, `name`, `component`, `inversed`, `passProps`, `theme`, `styles`, `compose`, `attrs` or `params`. In development, the factory throws an error that names the wrong one.
:::

## One-off looks: add a modifier, do not pass styles

Sometimes a few instances need to look different. Do not pass styles where the component is used. Give the look a name with `.multiple()`:

```tsx
const Grid = base
  .config({ name: 'Grid' })
  .theme({ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' })
  .multiple({
    threeUp: { gridTemplateColumns: { md: 'repeat(3, minmax(0, 1fr))' } },
    dense: { gap: 8 },
  })

const compact = signal(false)

const one = <Grid multiple="threeUp">…</Grid>
const some = <Grid multiple={['threeUp', compact() && 'dense']}>…</Grid>
```

- **The name says why it looks different.** A typo in the name is a type error.
- **It wins** over `.theme()`, `state`, `size` and `variant`. `{ md: … }` applies from `md` up and keeps the earlier value below it: `threeUp` has one column on a phone and three from `md`.
- **`false`, `null` and `undefined` in the list are skipped.** A signal in the list changes the class on the same element.
- **You can extend a component that you did not write:** `Card.multiple({ compact: { padding: 8 } })`.
- A value takes every form that `.theme()` takes: one value, a list from small to large screens (`[1, null, 3]`, where `null` keeps the value before it), an object with screen sizes, and the `hover`, `focus` and `disabled` groups. For `mode(light, dark)`, use the callback form.

Two modifiers in one list should not set the same property. When you need both together, give that combination its own name.

When the caller picks a value, such as a number of columns, use [`.params()`](#caller-chosen-values-params). When the look belongs to the whole product, make it a variant. The `css` prop of `Element` is for a selector or an at-rule that has no property name.

[`@pyreon/lint`](/docs/lint) can check this. `pyreon/prefer-style-modifier` warns about `css` on a component, `pyreon/no-raw-css-string` rejects CSS as plain text, and `pyreon/no-theme-props-in-style` (off by default) reports fixed theme values in an inline `style`.

## Caller-chosen values: `.params()`

A number of columns or a minimum width has too many values to name each one. Declare a param. It is a function from one value to an object of theme values:

```tsx
const Tiles = base
  .config({ name: 'Tiles' })
  .theme({ display: 'grid' })
  .params({
    columns: (n: number) => ({ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }),
    min: (px: number) => ({ gridTemplateColumns: `repeat(auto-fit, minmax(${px}px, 1fr))` }),
    tone: (name: 'accent' | 'danger', t) => ({ color: t.color[name] }),
  })

const count = signal(2)

const fixed = <Tiles columns={3}>…</Tiles>
const perScreen = <Tiles columns={{ xs: 1, md: 3 }}>…</Tiles>
const list = <Tiles columns={[1, null, 3]}>…</Tiles>
const live = <Tiles columns={count()} tone="danger">…</Tiles>
```

- **The function gives the prop its type.** `columns="3"` is a type error here.
- **The function always sees one value**, plus the theme and `mode(light, dark)`. Rocketstyle calls it once per screen size.
- **Order:** a param wins over `.theme()`, `state`, `size` and `variant`. `.multiple()` and `.modifiers()` win over a param. Between two params, the later one wins.
- Params do not reach the element as attributes. Equal values share one class.
- `.attrs({ columns: 2 })` after `.params()` sets a default. A later `.params()` with the same name replaces the earlier one.
- A param cannot have the name of a dimension prop or of a pseudo-state such as `hover`. In development this throws an error.

## Provider & Context

Use [`PyreonUI`](/docs/ui-core) to set the theme and the mode, at the root and for a section. It sets up everything that rocketstyle, unistyle and styler read.

Rocketstyle also exports the lower-level `Provider`. It changes the theme or the mode for a few components, without the wrapper of a `PyreonUI`. Use it inside a `PyreonUI`. `Panel` is the component from [Dark/Light Mode](#darklight-mode):

```tsx
import { Provider } from '@pyreon/rocketstyle'

const example = (
  <PyreonUI theme={theme} mode="light">
    <Provider mode="dark">
      <Panel>Dark values</Panel>
    </Provider>
  </PyreonUI>
)
```

| Prop | Type | Description |
| --- | --- | --- |
| `theme` | object | The theme for the rocketstyle components inside. Without it, the parent's theme. |
| `mode` | `'light' \| 'dark'` | The mode for the callbacks. Without it, the parent's mode. |
| `inversed` | `boolean` | Swap the mode. |
| `provider` | component | Replace the inner context component. Apps do not need this. |

`Provider` has no `value` prop.

The callbacks of the rocketstyle components inside receive its `theme` alone. For the styles themselves, and for plain `styled()` components, it adds to the theme around it: screen sizes, the root size and other keys that it does not have stay as they are.

With CSS variables, use `<PyreonUI>` instead. `mode(light, dark)` follows the nearest `PyreonUI`, and development warns about a `mode` or `inversed` on this `Provider`. `styled()` keeps the outer variable for a key that both themes have.

The `provider` prop here and `.config({ provider: true })` are two different things. The second one shares hover and focus with children, see [React to a parent](#react-to-a-parent).

## Integration with Styler

Rocketstyle passes its CSS to `styled` from [`@pyreon/styler`](/docs/styler). Instances with the same values share one class, on the server and in the browser.

The CSS is in the [cascade layer](https://developer.mozilla.org/en-US/docs/Web/CSS/@layer) `rocketstyle`. The order of the layers is `@layer elements, rocketstyle, instance;`:

- Your values win over the base layout of `Element`.
- The `css` prop of `Element` wins over your values.
- CSS outside of any layer wins over all three. A reset such as `* { padding: 0 }` in a normal stylesheet removes the padding of your buttons. [Put the reset into a layer](/docs/guides/styling-theming).

With [`init({ cssVariables: true })`](/docs/ui-core#css-variables-theming-mode), `mode(light, dark)` becomes a CSS variable, and a switch between light and dark does not change any class. For output that is not CSS, such as a PDF, `resolveModeVar(value, mode)` gives back the light or dark value behind such a variable.

## Compile-Time Collapse (opt-in)

When all props of a component are fixed text, as in `<Button state="primary" size="medium">Save</Button>`, the build can compute the class ahead of time and skip that work in the browser. Other uses keep the normal way.

This is the `collapse` option of `@pyreon/vite-plugin`. It is off by default. `collapse: true` alone does not know your components. Name the import path of your components in `sources` and your theme in `theme`, see the [vite-plugin page](/docs/vite-plugin#compile-time-rocketstyle-collapse).

## Common Mistakes

**No CSS for `hover`, `focus` or `disabled`.** The component has a `.styles()` that does not write them, or the app has rocketstyle 0.61, which needs [a base that writes them](#write-the-step-yourself).

**All values disappeared after adding `.styles()`.** The new `.styles()` replaced the automatic step. Start from [a base with a step of its own](#write-the-step-yourself).

**`Property 'color' does not exist on type …` in a theme callback.** The factory does not know your theme. Use [`withTheme<Theme>()`](#type-the-theme).

**A value for `tablet` has no effect, or the CSS contains `NaNrem`.** The theme has no screen size with that name. A theme without `breakpoints` has the default ones: `xs`, `sm`, `md`, `lg`, `xl` and `xxl`. Add your own to the theme that you pass to `PyreonUI`: `breakpoints: { phone: 0, tablet: 700 }`.

**One property has no effect.** Check its name. Since 0.63 the console names an old key in development, such as `borderWidthTop`, with the one to write: `borderTopWidth`. 0.62 takes both names, and 0.61 only `borderWidthTop`. See [How values become CSS](#how-values-become-css).

**The factory got a tag name.**

```ts
create('button') // wrong
create({ name: 'Button', component: Element }).attrs({ tag: 'button' }) // right
```

**A method in the singular.** The method is `.states()`, the prop is `state`.

**A number in `mode()` with CSS variables on.** A CSS variable keeps the number without a unit. Write the unit:

```ts
base.theme((t, mode) => ({ padding: mode(8, 12) })) // wrong with CSS variables
base.theme((t, mode) => ({ padding: mode('8px', '12px') })) // right in both cases
```

**Screen sizes, a list or a `css` template in `mode()` with CSS variables on.** A variable holds one value. Put `mode()` around each value inside, which works without CSS variables too:

```ts
base.theme((t, mode) => ({ color: mode({ xs: 'red', md: 'red' }, { xs: 'black', md: 'blue' }) })) // wrong with CSS variables
base.theme((t, mode) => ({ color: { xs: mode('red', 'black'), md: mode('red', 'blue') } })) // right in both cases
```

## API Reference

### Exports

| Export | Type | Description |
| --- | --- | --- |
| `rocketstyle` (default + named) | `Function` | `rocketstyle(config?)` returns the factory. |
| `Provider` | `Component` | Lower-level theme and mode provider, see [Provider & Context](#provider-context). |
| `context` | `Context` | The context behind `Provider`. It is the same one as in `@pyreon/ui-core`. |
| `isRocketComponent` | `Function` | `true` when a value is a rocketstyle component. |
| `resolveTheme` | `Function` | `resolveTheme(value)` calls the value when it is a function, and returns it otherwise. For `$rocketstyle` in your own `styled()` components. |
| `resolveModeVar` | `Function` | `resolveModeVar(value, mode?)` turns the variable of a `mode(light, dark)` pair back into its light or dark value. |

### `rocketstyle(config?)`

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `config.dimensions` | `Record<string, DimensionValue>` | 5 built-ins | The choices: `{ method: 'prop' }` or `{ method: { propName, multi?, transform? } }`. |
| `config.useBooleans` | `boolean` | `false` | Also accept each value as a boolean prop. |

Returns the factory `({ name, component }) => RocketStyleComponent`. `factory.withTheme<Theme>()` returns the same factory with typed callbacks.

### Builder methods

Every method returns a new `RocketStyleComponent`.

| Method | Signature | Description |
| --- | --- | --- |
| `.config(opts)` | `(ConfigAttrs) => …` | Name, base component, context, own mode. |
| `.attrs(objOrCb, cfg?)` | `(props \| (props, theme, helpers) => props, { priority?, filter? }) => …` | Default props. |
| `.theme(cb)` | `((theme, mode, css) => values) \| values => …` | Values that every instance has. |
| `.states(cb)` | `((theme, mode, css) => valueMap) \| valueMap => …` | The `state` choice. |
| `.sizes(cb)` | same as `.states` | The `size` choice. |
| `.variants(cb)` | same as `.states` | The `variant` choice. |
| `.multiple(cb)` | same as `.states` | Named looks, one or a list. |
| `.modifiers(cb)` | same as `.states`, values can be functions | Looks that derive from the merged values. |
| `.params(mappers)` | `({ [name]: (value, theme, mode) => values }) => …` | Values that the caller picks. |
| `.styles(cb)` | ``((css) => css`…`) => …`` | Writes the CSS, instead of the automatic step. |
| `.compose(hocs)` | `(Record<string, Hoc \| false \| null>) => …` | Wrap in other components. |
| `.statics(meta)` | `(object) => …` | Attach data, available on `.meta`. |

### Component instance properties

| Property | Type | Description |
| --- | --- | --- |
| `IS_ROCKETSTYLE` | `true` | Marks a rocketstyle component. |
| `displayName` | `string` | The `name` from the factory or `.config()`. |
| `meta` | `object` | Everything from `.statics()`. |
| `__rs_attrs` | `ReadonlyArray<fn>` | The `.attrs()` callbacks, read-only. Document export reads them. |

### Callback argument reference

| Callback | Arguments |
| --- | --- |
| `.theme(cb)` | `(theme, mode, css)` |
| `.states(cb)` and all other dimensions | `(theme, mode, css)` |
| Function value in `.modifiers()` | `(current, theme)`, where `current` holds the values merged so far |
| Function in `.params()` | `(value, theme, mode)` |
| `.attrs(cb)` | `(props, theme, helpers)`, where `helpers` is `{ mode, isDark, isLight }` |
| `.styles(cb)` | `(css)`; functions in the template receive `{ $rocketstyle, $rocketstate, ...props }` |

`mode` is the `mode(light, dark)` function. Only in `helpers` it is the text `'light'` or `'dark'`.

## Next

- [Build a design system](/docs/guides/styling-theming): the theme, a base and a button in a whole app
- [UI Core](/docs/ui-core): `PyreonUI`, the colour mode and CSS variables
- [Unistyle](/docs/unistyle): all property names and how screen sizes work
