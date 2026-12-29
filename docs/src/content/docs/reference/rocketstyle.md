---
title: "@pyreon/rocketstyle — API Reference"
description: "Multi-dimensional component styling — states, sizes, variants, custom dimensions, dark/light mode, all cached"
---

> **Generated** from `rocketstyle`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [rocketstyle](/docs/rocketstyle).

Multi-dimensional style composition for Pyreon components — the styling engine the `@pyreon/ui-components` library builds on. Organize styles by named DIMENSIONS (`state`, `size`, `variant`, plus custom ones) instead of flat boolean props: each dimension is a chainable definition method (`.states({...})`, `.sizes({...})`) that auto-generates the matching consumer prop. Base styles go through `.theme()`, dark/light values through the `mode(light, dark)` helper, raw CSS through `.styles()`. Built on `@pyreon/attrs` + `@pyreon/styler`; per-definition WeakMap caches (`_rsMemo` LRU 128/theme) keep per-mount cost near zero for same-definition components.

## Multiplatform

**Tier:** Shared — the same source runs on web, iOS and Android

rocketstyle-over-primitive chains lower (static cascade + any number of dynamic dimensions) through its package-owned native plugin

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- Owns its native compiler frontend through the optional ./native-plugin tooling entry; the native CLI discovers it from package metadata
- Chainable immutable builder — every method returns a NEW component, bases fork cleanly into variants
- Five built-in dimensions: states/sizes/variants (single-value), multiple (multi-value), modifiers (multi + transform)
- One-off looks as named `.multiple()` modifiers — typed, responsive, composable (`multiple={["threeUp", cond && "dense"]}`), merged over the theme; no styles through props
- Caller-chosen values as typed `.params()` — `columns={{ xs: 1, md: 3 }}` from `.params({ columns: (n: number) => ({ … }) })`, responsive forms split by the framework, memoized by value
- Custom dimensions at factory init — each key becomes a chain method + a typed consumer prop
- Dark/light via the mode(light, dark) helper in .theme() and dimension callbacks; .config(&#123; inversed &#125;) inverts the mode for that component's OWN styles (use &lt;PyreonUI inversed&gt; for a whole subtree)
- State groups in the theme (hover/focus/active/disabled/readOnly) become rules for &#58;hover, &#58;focus-visible, &#58;active, &#58;disabled and [readonly], without a `.styles()`
- Parent-child pseudo-state propagation via .config(&#123; provider: true &#125;) + .config(&#123; consumer &#125;)
- Per-definition WeakMap caches + _rsMemo LRU (128/theme) — identity-stable results let the styler classCache skip resolution
- Opt-in compile-time collapse (pyreon(&#123; collapse: true &#125;)) flattens literal-prop call sites into one cloneNode (~44x)

## Complete example

A full, end-to-end usage of the package:

```tsx
import rocketstyle from '@pyreon/rocketstyle'
import { Element } from '@pyreon/elements'

// 1. Create the factory (per app / design system). useBooleans: false is
//    the DEFAULT — dimension props take STRING values (state="primary"),
//    not boolean shorthands.
const rs = rocketstyle()

// 2. Wrap a base component — { name, component } are BOTH required
//    (dev mode throws on a missing one). There is no rs('button') shorthand.
const Button = rs({ name: 'Button', component: Element })
  .attrs({ tag: 'button' })                    // LAYOUT / default props → .attrs()
  .theme((t, mode, css) => ({                  // CSS → .theme(); mode is a HELPER fn
    borderRadius: 4,
    color: mode('#1a1a1a', '#e0e0e0'),         // light value, dark value
    backgroundColor: mode('#fff', '#333'),
    hover: { backgroundColor: mode('#f3f4f6', '#444') },   // nested pseudo-state
    disabled: { opacity: 0.5 },
  }))
  .states({
    primary: { backgroundColor: '#0d6efd', color: '#fff', hover: { backgroundColor: '#0b5ed7' } },
    danger: { backgroundColor: '#dc3545', color: '#fff', hover: { backgroundColor: '#bb2d3b' } },
  })
  .sizes({
    sm: { fontSize: 14, paddingX: 12, paddingY: 6 },
    lg: { fontSize: 18, paddingX: 20, paddingY: 10 },
  })

// 3. Consume — dimension methods are PLURAL, props are SINGULAR strings
<Button state="danger" size="lg">Delete</Button>

// Multi-value dimension (built-in `multiple`) takes an array
const Box = rs({ name: 'Box', component: Element })
  .multiple({ rounded: { borderRadius: 999 }, shadow: { boxShadow: '0 2px 8px rgba(0,0,0,0.15)' } })
<Box multiple={['rounded', 'shadow']} />

// Transform dimension (built-in `modifiers`) — value fns receive the
// theme accumulated from all PRIOR dimensions (e.g. derive "outlined"
// from the active state's colors)
const OutlineButton = Button.modifiers({
  outlined: (t) => ({ color: t.backgroundColor, backgroundColor: 'transparent' }),
})
<OutlineButton state="danger" modifier="outlined" />   // red-on-transparent

// Custom dimensions — override the map at factory init; each key
// becomes a chain method, each propName becomes the consumer prop
const rsBadge = rocketstyle({
  dimensions: { tones: 'tone', decorations: { propName: 'decoration', multi: true } },
})
const Badge = rsBadge({ name: 'Badge', component: 'span' })
  .tones({ info: { color: 'blue' }, warn: { color: 'orange' } })
<Badge tone="warn" decoration={['pill']} />
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`rocketstyle`](#rocketstyle-function) | function | Factory initializer (default + named export). |
| [`.withTheme()`](#withtheme-function) | function | Bind a theme TYPE to the factory `rocketstyle(config)` returns, so every `.theme()` and dimension callback built from it… |
| [`.config()`](#config-function) | function | Reconfigure the builder: rename (`name` → `displayName`), swap the base (`component`), wire parent-child pseudo-state… |
| [`.attrs()`](#attrs-function) | function | Inject default props into the wrapped component. |
| [`.theme()`](#theme-function) | function | Always-applied base styles, merged under every dimension slice. |
| [`.states() / .sizes() / .variants()`](#states-sizes-variants-function) | function | Single-value dimension definition methods (from the default dimension map). |
| [`.multiple() / .modifiers()`](#multiple-modifiers-function) | function | Multi-value dimension definition methods (from the default dimension map). |
| [`.params()`](#params-function) | function | Caller-chosen VALUES mapped into the theme. |
| [`.styles()`](#styles-function) | function | Raw-CSS escape hatch for what the dimension model can't express. |
| [`.compose()`](#compose-function) | function | Wrap the component in named higher-order components. |
| [`.statics()`](#statics-function) | function | Attach arbitrary static metadata. |
| [`Provider`](#provider-component) | component | Tree-level theme + mode provider. |
| [`context`](#context-constant) | constant | The raw reactive context object backing `Provider` — RE-EXPORTED from `@pyreon/ui-core`, so it is the SAME context… |
| [`isRocketComponent`](#isrocketcomponent-function) | function | Runtime type guard — `true` when a value was created by `rocketstyle()` (checks the own `IS_ROCKETSTYLE` marker). |
| [`resolveTheme`](#resolvetheme-function) | function | Resolve a `$rocketstyle` value inside `styled()` / `.styles()` interpolation functions — handles both the… |
| [`resolveModeVar`](#resolvemodevar-function) | function | Under `init({ cssVariables: true })`, `mode(light, dark)` pairs are emitted as hashed CSS custom properties… |

## API

### `rocketstyle` `function`

```ts
(config?: { dimensions?: Dimensions; useBooleans?: boolean }) => <C>({ name, component }: { name: string; component: C }) => RocketStyleComponent
```

Factory initializer (default + named export). `rocketstyle(config?)` returns a component factory; call THAT with `{ name, component }` to get the chainable builder. `config.dimensions` overrides the dimension map (default: `states: "state"`, `sizes: "size"`, `variants: "variant"`, `multiple: { propName: "multiple", multi: true }`, `modifiers: { propName: "modifier", multi: true, transform: true }`) — each key becomes a chain method, each propName a consumer prop. `config.useBooleans` (default `false`) switches dimension props from strings (`state="primary"`) to boolean shorthands (`<Button primary />`). Development mode throws on missing `name`/`component`/`dimensions` and on reserved-key collisions, naming the conflicting keys and reserved set; production builds skip this validation.

**Example**

```tsx
import rocketstyle from '@pyreon/rocketstyle'

const rs = rocketstyle()                       // useBooleans: false (default)
const Button = rs({ name: 'Button', component: 'button' })
  .theme((t) => ({ borderRadius: 4, cursor: 'pointer' }))
  .states({ primary: { backgroundColor: '#0d6efd', color: '#fff' } })

<Button state="primary">Save</Button>          // string dimension props

// Custom dimensions — keys become chain methods, propNames become props
const rsCustom = rocketstyle({
  dimensions: { tones: 'tone', decorations: { propName: 'decoration', multi: true } },
})
```

**Common mistakes**

- Calling the factory with a tag string — `rs('button')` is not a valid form. The factory takes `{ name, component }` and BOTH are required (dev mode throws on a missing one)
- Passing boolean shorthand props under the default `useBooleans: false` — `<Button primary />` is an UNKNOWN prop that silently does nothing; write `<Button state="primary" />` or opt into `rocketstyle({ useBooleans: true })`
- Passing a function accessor to a dimension prop — `state={() => expr}` is the wrong shape; dimension props take plain string values (`state={expr}`) and the compiler handles reactivity via `_rp()` wrapping
- Using a reserved key as a custom dimension name — `light`, `dark`, `provider`, `consumer`, `DEBUG`, `name`, `component`, `inversed`, `passProps`, `theme`, `styles`, `compose`, `attrs` all throw when the factory is called (`rs({ name, component })`) in dev mode
- Calling a dimension method with the singular prop name — `.state({...})` is not a method; DEFINITION methods are plural (`.states()`), the consumer PROP is singular (`state="primary"`)
- Mounting each rocketstyle-heavy view under its own theme provider — the `_rsMemo` dimension-prop memo is keyed by theme identity, so real apps need ONE shared `<PyreonUI>` provider for the memo to span component instances
- Expecting the chain to mutate — every chain method returns a NEW component; `Button.states({...})` without assigning the return value does nothing to `Button`

**See also:** `Provider` · `isRocketComponent` · `@pyreon/attrs` · `@pyreon/styler`

---

### `.withTheme()` `function`

```ts
<Tokens extends object>() => RocketstyleFactory<D, UB, ThemeShape<Tokens>>
```

Bind a theme TYPE to the factory `rocketstyle(config)` returns, so every `.theme()` and dimension callback built from it receives a typed, checked `t` — with no global `declare module "@pyreon/rocketstyle"` augmentation. Type-only: it returns the same factory at runtime. The provider still supplies the actual theme object; this states its shape. An `interface` works directly (it is normalized through `ThemeShape`, since an interface carries no implicit index signature).

**Example**

```tsx
import rocketstyle from '@pyreon/rocketstyle'
import { Element } from '@pyreon/elements'

interface Tokens { accent: string; surface: string }

const rs = rocketstyle({ useBooleans: false }).withTheme<Tokens>()

const Card = rs({ name: 'Card', component: Element })
  .theme((t) => ({ backgroundColor: t.surface }))   // t: Tokens
  .states((t) => ({ active: { color: t.accent } }))  // t: Tokens

// .theme((t) => ({ color: t.nope }))  ❌ Property 'nope' does not exist
```

**Common mistakes**

- Augmenting `ThemeDefault` globally from a LIBRARY to type `t` — the augmentation declaration-merges with every other package's (e.g. `@pyreon/ui-theme`), so each `t` claims both shapes and reads that are `undefined` at runtime typecheck; bind the type on your own factory with `.withTheme<Tokens>()` instead (an APP may still augment `ThemeDefault` once, as `@pyreon/ui-theme` does)
- Annotating the callback parameter (`.theme((t: Tokens) => …)`) instead of binding the factory — the annotation is now CHECKED against the bound theme, so on an unbound factory (`t` is `{}`) it is a type error; declare the shape once with `.withTheme<Tokens>()` and let `t` infer
- Expecting `.withTheme()` to supply or validate the theme VALUE — it is compile-time only; the object comes from `<PyreonUI theme>` / rocketstyle `Provider`, and nothing checks at runtime that it matches `Tokens`

**See also:** `rocketstyle` · `.theme()` · `.states() / .sizes() / .variants()`

---

### `.config()` `function`

```ts
(opts: { name?; component?; provider?: boolean; consumer?: ConsumerCb; inversed?: boolean; passProps?: string[]; DEBUG?: boolean }) => RocketStyleComponent
```

Reconfigure the builder: rename (`name` → `displayName`), swap the base (`component`), wire parent-child pseudo-state context (`provider: true` exposes this component's hover/focus/pressed state to descendants, and to its own `.styles()` in `$rocketstate.pseudo`, beside the flags from props or its own parent; `consumer` takes the parent provider's pseudo-state and dimension values and returns this component's `state` / `size` / … or `pseudo`; it re-runs when they change, and the component's own prop wins), invert dark/light for THIS component's own theme resolution (`inversed: true` — descendants still read the surrounding mode), re-forward normally-consumed props to the base (`passProps`), and toggle dev-only `console.debug` render logging (`DEBUG`). Accepted keys are exactly the CONFIG_KEYS set — anything else is ignored.

**Example**

```tsx
// Parent provides its pseudo-state; child derives its own state from it
const ButtonGroup = Button.config({ provider: true })
const ButtonIcon = rs({ name: 'ButtonIcon', component: Element })
  .config({
    consumer: (ctx) => ctx(({ pseudo }) => ({ state: pseudo.hover ? 'active' : 'default' })),
  })
  .states({ default: { color: '#666' }, active: { color: '#fff' } })

<ButtonGroup state="primary"><ButtonIcon />Label</ButtonGroup>

// Swap the base — resets attrs/compose chains (see mistakes)
const Anchor = Button.config({ component: 'a', name: 'Anchor' }).attrs({ href: '#' })
```

**Common mistakes**

- `.config({ component: NewBase })` with a DIFFERENT component RESETS the accumulated `attrs` / `priorityAttrs` / `filterAttrs` / `compose` chains — they were tailored to the previous component's prop shape and would leak invalid props to the DOM (e.g. `disabled` on an `<a>`). `theme` / `styles` / dimension chains ARE preserved. Re-chain shared attrs explicitly after the swap
- Expecting `.config({ inversed: true })` to set a mode — it INVERTS whatever mode the surrounding provider resolves (light↔dark); it does not force dark
- Expecting `.config({ inversed: true })` to flip the component's CHILDREN — it only changes how THIS component resolves `mode()`; nested rocketstyle components still read the surrounding mode. For a dark island in a light page, wrap the subtree in `<PyreonUI inversed>`
- `DEBUG: true` logging is dev-only (`process.env.NODE_ENV !== "production"`) — it is tree-shaken from production builds, so don't rely on it for runtime diagnostics
- Using `provider`/`consumer` for theme data — they propagate live PSEUDO-STATE (hover/focus/pressed) and dimension values between parent and child rocketstyle components; theme/mode flow through the theme provider (`PyreonUI` or rocketstyle `Provider`), not this channel

**See also:** `rocketstyle` · `Provider`

---

### `.attrs()` `function`

```ts
(attrs: object | ((props, theme, helpers) => object), opts?: { priority?: boolean; filter?: string[] }) => RocketStyleComponent
```

Inject default props into the wrapped component. Object form for static defaults; callback form receives `(props, theme, helpers)` where `helpers = { render, mode, isDark, isLight }` (`mode` is the resolved `"light" | "dark"` string here, unlike `.theme()` where it is a helper function). Merge precedence at render time is `priorityAttrs < attrs < explicit call-site props` — explicit props always win; `undefined` explicit values are stripped so they never shadow defaults. `{ priority: true }` puts the entry on the priority chain (resolved FIRST, visible as input to later `.attrs()` callbacks, LOWEST final precedence); `{ filter: [...] }` strips prop names before they reach the base (accumulates across the chain).

**Example**

```tsx
const SubmitButton = rs({ name: 'SubmitButton', component: Element })
  // Layout / structural props belong here (tag, direction, alignX, gap...)
  .attrs({ tag: 'button', type: 'submit' })
  // Callback form — helpers carries the resolved mode
  .attrs((props, theme, { mode, isDark }) => ({
    'data-mode': mode,                        // 'light' | 'dark'
    title: props.disabled ? 'Disabled' : 'Submit',
  }))
  // Strip an internal control prop before it reaches the DOM
  .attrs({}, { filter: ['internalFlag'] })

<SubmitButton />                 // type="submit" applies
<SubmitButton type="button" />   // explicit prop wins over the default
```

**Common mistakes**

- Putting CSS in `.attrs()` — the convention with Element-based bases is LAYOUT props in `.attrs()` (`tag`, `direction`, `alignX`, `alignY`, `gap`, `block`) and visual CSS in `.theme()` (colors, spacing, borders, shadows)
- Assuming `{ priority: true }` means "wins over explicit props" — priority attrs are resolved FIRST and feed later `.attrs()` callbacks as input, but they sit at the LOWEST precedence in the final merge (`priorityAttrs < attrs < explicit props`)
- Expecting `.attrs()` callback prop reads to be reactive — callbacks legitimately read prop VALUES one-shot at mount time by design (`({ href }) => ({ tag: href ? "a" : "button" })`); reactive getter props survive the merge for downstream JSX, but the callback body itself is not a tracked scope
- Passing `undefined` explicitly to defeat a default — `<Button type={undefined} />` does NOT shadow the `.attrs()` default; undefined values are stripped before merging
- Confusing `.attrs()` (per-component default props) with the `@pyreon/attrs` package factory — rocketstyle builds on the same chaining engine but adds theme/dimension resolution on top

**See also:** `.theme()` · `.config()` · `@pyreon/attrs`

---

### `.theme()` `function`

```ts
(theme: object | ((theme, mode, css) => object)) => RocketStyleComponent
```

Always-applied base styles, merged under every dimension slice. The callback receives `(theme, mode, css)`: `theme` is the app theme from context, `mode` is the `mode(light, dark)` HELPER function (returns the value matching the active mode — NOT a string), `css` is the styler helper. Chaining `.theme()` multiple times is additive (results deep-merge in chain order). State groups nest as objects: in a chain without `.styles()`, `hover` becomes `:hover`, `focus` `:focus-visible`, `active` `:active`, `disabled` `:disabled` and `[aria-disabled=true]`, `readOnly` `[readonly]`; `pressed` has no selector. A boolean prop of the same name (`<Card hover>`) or the parent of a `consumer` turns a group on without the selector. Since 0.62 (in 0.61 the groups need a `.styles()` that writes them). Property names follow the unistyle convention.

**Example**

```tsx
const Card = rs({ name: 'Card', component: 'div' })
  .theme((t, mode, css) => ({
    borderRadius: 8,
    // mode(light, dark) picks per active mode — one definition, both modes
    backgroundColor: mode('#ffffff', '#1a1a1a'),
    color: mode('#1a1a1a', '#e0e0e0'),
    borderWidthTop: 1,                        // unistyle naming, NOT borderTopWidth
    hover: { boxShadow: mode('0 2px 8px rgba(0,0,0,0.1)', '0 2px 8px rgba(0,0,0,0.6)') },
    disabled: { opacity: 0.5 },
  }))
```

**Common mistakes**

- Chaining an empty `.theme({})` — a no-op that merges nothing; skip `.theme()` entirely when a component has no base styles
- Treating the second callback argument as a string — in `.theme()` and dimension callbacks `mode` is the `mode(light, dark)` HELPER function (`backgroundColor: mode("#fff", "#333")`), not `"light" | "dark"`; the resolved string form lives on `.attrs()` callbacks' `helpers.mode`
- Using CSS-spec property order — rocketstyle themes use the unistyle convention (`borderWidthTop`, `borderColorLeft`), NOT `borderTopWidth` / `borderLeftColor`
- Expecting `:hover` styles to apply only to interactive components — `hover` theme compiles to an UNCONDITIONAL `:hover` rule on every component that defines it; only `cursor: pointer` is gated on `onClick` / `href`
- Annotating the callback parameter with a shape the theme does not have — every `.theme()` callback used to silently match the OBJECT arm (`Partial<Record<string, unknown>>` accepts any function), so `(t: Anything) =>` compiled unchecked; callbacks are now checked against the bound theme — bind it with `.withTheme<Tokens>()`
- Passing unitless numbers to `mode()` under `init({ cssVariables: true })` — `mode(8, 12)` is emitted verbatim into the CSS var with no unit applied (dev warns); pass unit-complete values (`mode("8px", "12px")`)
- Putting `mode()` into a plain template string (`1px solid ${mode("black", "white")}` in backticks) — the mode is not known while the string is built (dev warns); put the whole value into it, `mode("1px solid black", "1px solid white")`, or use the `css` template from the third callback argument, where a pair does resolve
- Giving `mode()` a breakpoint map, a list or a `css` template under `init({ cssVariables: true })` — a CSS variable holds one value (dev warns); call it for each value inside, `color: { xs: mode("red", "black"), md: mode("red", "blue") }`

**See also:** `.states() / .sizes() / .variants()` · `.styles()` · `resolveModeVar`

---

### `.states() / .sizes() / .variants()` `function`

```ts
(values: Record<string, object> | ((theme, mode, css) => Record<string, object>)) => RocketStyleComponent
```

Single-value dimension definition methods (from the default dimension map). Each declares every valid value for its consumer prop — `.states({...})` drives `state="..."`, `.sizes({...})` drives `size="..."`, `.variants({...})` drives `variant="..."`. The active value's style slice merges over the `.theme()` base; a dimension prop with no matching value contributes nothing (every dimension is optional at the call site). The callback form receives `(theme, mode, css)` for theme-token-driven values. Custom dimensions declared at factory init get an identically-shaped method named after each dimension key.

**Example**

```tsx
const Button = rs({ name: 'Button', component: 'button' })
  .theme((t) => ({ borderRadius: 4, cursor: 'pointer' }))
  .states((t, mode) => ({
    primary: { backgroundColor: '#0d6efd', color: '#fff', hover: { backgroundColor: '#0b5ed7' } },
    danger: { backgroundColor: '#dc3545', color: '#fff' },
  }))
  .sizes({
    sm: { fontSize: 14, paddingX: 12, paddingY: 6 },
    lg: { fontSize: 18, paddingX: 20, paddingY: 10 },
  })

<Button state="primary" size="lg">Save</Button>
<Button>plain — dimensions are optional</Button>
```

**Common mistakes**

- Method/prop name confusion — DEFINITION methods are plural (`.states()`, `.sizes()`, `.variants()`), consumer PROPS are singular (`state`, `size`, `variant`)
- Using a dimension prop the component never defined — e.g. `variant="outlined"` on a component with no `.variants()` chain is invalid and surfaces as a type error (`never[]`); check the component definition first
- Nesting pseudo-state at the wrong level — `hover` nests INSIDE a value slice (`primary: { hover: {...} }`), where it overrides the `.theme()`-level `hover` for that state
- Expecting per-instance style overrides through dimension props — dimension values are a closed set declared at definition time; arbitrary one-off styles go through the base component's style props or a new dimension value

**See also:** `.multiple() / .modifiers()` · `.theme()` · `rocketstyle`

---

### `.multiple() / .modifiers()` `function`

```ts
(values: Record<string, object | ((theme) => object)> | ((theme, mode, css) => Record<string, object>)) => RocketStyleComponent
```

Multi-value dimension definition methods (from the default dimension map). `.multiple({...})` drives the `multiple` prop, `.modifiers({...})` drives `modifier` — both accept an ARRAY of active values at the call site (`multiple={["rounded", "shadow"]}`), all of which compose onto the theme. `.multiple()` is how a ONE-OFF LOOK is expressed: a named, typed modifier on the component (`Grid.multiple({ threeUp: { gridTemplateColumns: { md: "repeat(3, minmax(0, 1fr))" } } })` → `<Grid multiple="threeUp" />`), never CSS through a prop. A slice takes every value form a `.theme()` value takes (single value, mobile-first array, breakpoint object, `mode()` pair) and the `hover` / `focus` / `active` / `disabled` / `pressed` / `readOnly` groups; with a typed `StylesDefault` its keys are checked. A list may hold falsy entries, which are skipped (`multiple={["threeUp", compact() && "dense"]}`), so the memo and class are those of the list without them; a signal-driven list swaps the class on the same node. Slices merge in list order after state / size / variant, so a modifier beats them and the base theme; a responsive slice wins from its first breakpoint up and keeps the earlier value below it. Under `useBooleans: true` each value is also a boolean prop (`<Grid threeUp />`). `modifiers` is additionally a TRANSFORM dimension: its value functions receive the theme ACCUMULATED from all prior dimensions, so a modifier can derive from the active state (e.g. `outlined` reading the current state's `backgroundColor`). Custom dimensions opt into the same behaviors via `{ multi: true }` / `{ transform: true }`.

**Example**

```tsx
const Box = rs({ name: 'Box', component: Element })
  .multiple({
    rounded: { borderRadius: 999 },
    shadow: { boxShadow: '0 2px 8px rgba(0,0,0,0.15)' },
  })
<Box multiple={['rounded', 'shadow']} />       // both slices compose
<Box multiple={['rounded', raised() && 'shadow']} />  // falsy entries are skipped

// A one-off look on a shipped component: a modifier, not a style prop
const Grid = BaseGrid.multiple({
  threeUp: { gridTemplateColumns: { md: 'repeat(3, minmax(0, 1fr))' } }, // theme value kept below md
  dense: { gap: 8 },
})
<Grid multiple={['threeUp', compact() && 'dense']} />

// Transform dimension — value fn receives the ACCUMULATED theme
const Button2 = rs({ name: 'Button2', component: Element })
  .theme({ backgroundColor: '#0d6efd', color: '#fff' })
  .states({ danger: { backgroundColor: '#dc3545' } })
  .modifiers({
    outlined: (t) => ({ color: t.backgroundColor, backgroundColor: 'transparent' }),
  })
<Button2 state="danger" modifier="outlined" />  // outlined sees danger's red
```

**Common mistakes**

- Passing a single string to a multi dimension and expecting array semantics — `multiple="rounded"` and `multiple={["rounded"]}` both work, but composing several values requires the array form
- Expecting a transform value fn to see the raw app theme — transform-dimension value functions receive the theme accumulated from PRIOR dimensions (base + active state/size/variant), which is the whole point; read app-theme tokens in a dimension-level callback instead
- Passing CSS to one instance (`css="…"`, `style={{ padding: 4 }}`) for a one-off look — add a named `.multiple()` modifier to the component and apply it by name. A caller-chosen VALUE is a `.params()` param; a product-wide look is a variant
- Declaring a custom multi dimension as a bare string — `{ decorations: "decoration" }` is single-value; multi needs the object form `{ propName: "decoration", multi: true }`

**See also:** `.states() / .sizes() / .variants()` · `rocketstyle`

---

### `.params()` `function`

```ts
<P extends Record<string, (value: V, theme, mode) => ThemeSlice>>(mappers: P) => RocketStyleComponent // adds props { [K in keyof P]?: V | (V | null)[] | Partial<Record<Breakpoint, V>> }
```

Caller-chosen VALUES mapped into the theme. Each key becomes an optional prop typed from the mapper's first parameter and widened to the responsive forms (single value, mobile-first array with `null` = inherit, breakpoint object); the framework splits a responsive value per breakpoint, so the mapper always sees ONE value, plus the app theme and the `mode(light, dark)` helper, and returns the same slice a `.theme()` / dimension value takes (pseudo groups included). Resolved with the dimension props into `$rocketstyle` and memoized by value (JSON of the prop), so equal values share one class and a signal-driven value swaps the class on the same node. Order: base theme → state / size / variant → params → `multiple` → transform `modifiers`; between params, a later-declared param wins within a breakpoint. Param props never reach the DOM. A later `.params()` overrides by key. A param named like a dimension or pseudo prop throws in dev. A look is a `.multiple()` modifier; a value is a param; a product-wide look is a variant.

**Example**

```tsx
const Grid = el.config({ name: 'Grid' })
  .theme(() => ({ display: 'grid' }))
  .params({
    columns: (n: number) => ({ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }),
    min: (px: number) => ({ gridTemplateColumns: `repeat(auto-fit, minmax(${px}px, 1fr))` }),
    pad: (step: 'small' | 'large', t) => ({ padding: t.spacing[step] }),
  })

<Grid columns={3} />
<Grid columns={{ xs: 1, md: 3 }} />   // the mapper sees 1, then 3
<Grid columns={[1, null, 3]} pad="small" />
<Grid columns={cols()} />             // signal-driven: class swaps in place
```

**Common mistakes**

- Reading a prop inside `.styles()` to vary CSS per instance — that path is not in the memo key, so instances with the same resolved theme share the first one's class; declare the value with `.params()`
- Passing an object or array as ONE value — a param value is a scalar; an array or plain object is read as a responsive value (per breakpoint)
- Naming a param like an Element prop the base also takes (`gap`, `tag`) — the param swallows it (params are never forwarded)

**See also:** `.multiple() / .modifiers()` · `.theme()` · `.attrs()`

---

### `.styles()` `function`

```ts
(cb: (css) => CSSResult) => RocketStyleComponent
```

Raw-CSS escape hatch for what the dimension model can't express. The FIRST `.styles()` of a chain replaces the automatic step that writes `.theme()` and the dimension values with their state groups, so it must write them itself; later ones add CSS. Put it into the base that your components start from. The callback receives the styler's tagged-template `css` helper; interpolation functions inside the template receive the component's styled-props, notably `$rocketstyle` (the fully resolved theme — base + active dimension slices merged, identity-cached per dimension-prop combo) and `$rocketstate` (active dimension values + `pseudo: { hover, focus, pressed, active, disabled, readOnly }` flags).

**Example**

```tsx
const Button = rs({ name: 'Button', component: 'button' })
  .theme({ backgroundColor: '#eee', hover: { backgroundColor: '#ddd' } })
  .styles(
    (css) => css`
      transition: background-color 0.15s ease;
      ${({ $rocketstyle }) => {
        const { hover, ...rest } = resolveTheme($rocketstyle)

        return css`
          ${makeItResponsive({ theme: rest, styles, css })};
          &:hover { ${makeItResponsive({ theme: hover, styles, css })}; }
        `
      }}
    `,
  )
```

**Common mistakes**

- Adding a first `.styles()` with only the extra CSS — the values of `.theme()` and the choices disappear, because the automatic step is gone; write them with `makeItResponsive({ theme, styles, css })` from `@pyreon/unistyle`, best once in the shared base
- Reading `$rocketstyle` as a plain object in interpolations — it may be a function ACCESSOR (reactive) or a plain object depending on the render path; resolve it with `resolveTheme($rocketstyle)` from `@pyreon/rocketstyle`
- Reaching for `.styles()` for things the dimension model expresses — colors/spacing per state belong in `.states()` / `.theme()` where they get the mode helper, caching, and CSS-variables support; `.styles()` is for selectors and interpolation the object model can't say
- Driving pseudo-state visuals from `$rocketstate.pseudo` when a CSS pseudo-selector would do — a `hover: {...}` group is a `:hover` rule in a chain without `.styles()`, and a `&:hover` rule does it in your own; the JS flags are for components that track interaction state in JavaScript (via `.config({ provider: true })` wiring)

**See also:** `resolveTheme` · `.theme()` · `@pyreon/styler`

---

### `.compose()` `function`

```ts
(hocs: Record<string, ((c: ComponentFn) => ComponentFn) | null | false>) => RocketStyleComponent
```

Wrap the component in named higher-order components. The argument is a RECORD of `{ name: hoc }` (not an array) so later chain calls can remove a previously composed HOC by setting its name to a falsy value. The built-in rocketstyle attrs HOC is always the outermost wrapper, so default props are resolved before any user HOC runs. User HOCs wrap in REVERSE record order: the LAST-defined HOC is the outer one (it runs first), the FIRST-defined sits closest to the component. Replacing an existing name keeps its original position.

**Example**

```tsx
const withTooltip = (Component) => (props) => Component(props)

const Button = rs({ name: 'Button', component: 'button' })
  .states({ primary: { background: 'royalblue' } })
  .compose({ withTooltip })

// Remove a previously composed HOC by name
const Plain = Button.compose({ withTooltip: null })
```

**Common mistakes**

- Passing an array of HOCs — `.compose()` takes a named record (`{ withTooltip }`), which is what makes falsy-removal (`{ withTooltip: null }`) possible
- Composing a HOC that value-copies props (`{ ...props }` into a new object at setup) — that fires reactive getter props once and collapses them to static values; forward props by reference or merge with `mergeProps` from `@pyreon/core`
- Forgetting that `.config({ component: NewBase })` RESETS the compose chain along with the attrs chains — re-chain HOCs after a base swap

**See also:** `.config()` · `@pyreon/attrs`

---

### `.statics()` `function`

```ts
(meta: Record<string, unknown>) => RocketStyleComponent
```

Attach arbitrary static metadata. Values land on the component's `.meta` object AND directly on the component itself (so `"key" in Component` checks work — `@pyreon/document-primitives` uses this for `_documentType`). Successive `.statics()` calls merge.

**Example**

```tsx
const Button = rs({ name: 'Button', component: 'button' })
  .statics({ category: 'action', version: '1.0' })

Button.meta.category   // 'action'
'category' in Button   // true — also assigned onto the component
```

**Common mistakes**

- Using `.statics()` for per-instance data — statics are definition-level metadata shared by every instance; per-instance values are props
- Colliding with the builder surface — static keys land on the component object, so names like `attrs` / `config` / `theme` would shadow the chain methods; pick namespaced keys

**See also:** `.compose()` · `isRocketComponent`

---

### `Provider` `component`

```ts
(props: { children: VNodeChild; theme?: Theme; mode?: 'light' | 'dark'; inversed?: boolean; provider?: (props) => VNodeChild }) => VNodeChild
```

Tree-level theme + mode provider. Props are `{ children, theme?, mode?, inversed?, provider? }` — `mode` is `"light" | "dark"`, `inversed: true` flips the resolved mode for the subtree, and values merge over any parent rocketstyle context. It is REACTIVE: the parent context and its own props are read LAZILY (the provided value is getter-based), so `<Provider inversed>` follows a later parent mode flip and a signal-driven `theme={t()}` / `mode={m()}` stays live — no remount. Most apps use the higher-level `<PyreonUI>` from `@pyreon/ui-core` (theme + mode + config in one) and reach for rocketstyle's `Provider` only for fine-grained subtree overrides. The raw context object backing it is exported as `context`.

**Example**

```tsx
import { Provider } from '@pyreon/rocketstyle'

// A fixed theme + mode for rocketstyle components below
<Provider theme={myTheme} mode="dark">
  <Button state="primary">Dark mode button</Button>
</Provider>

// Preferred — PyreonUI covers the same cases, reactively:
import { PyreonUI } from '@pyreon/ui-core'
<PyreonUI inversed>
  <Card>Resolves mode() as the opposite mode</Card>
</PyreonUI>
```

**Common mistakes**

- Passing a `value` prop (React-context muscle memory) — there is no `value`; `Provider` takes `theme` / `mode` / `inversed` directly
- Setting only `mode` with no theme in scope — the default delegate provides nothing when the resolved theme is empty, so `<Provider mode="dark">` outside any themed ancestor leaves descendants on `"light"`; pass a `theme` or use `<PyreonUI>`
- Expecting `init({ cssVariables: true })` to turn the theme passed here into CSS variables — only `<PyreonUI>` does; rocketstyle components below this Provider write its values into the CSS as they are, plain `styled()` keeps the outer variable for a key both themes have, and its `mode` / `inversed` do not switch `mode()` pairs, which follow the nearest `<PyreonUI>` (dev warns)
- Mounting a fresh `Provider`/`PyreonUI` per view — the `_rsMemo` cache keys on theme identity, so per-view providers defeat cross-instance memoization; share ONE app-level provider
- Expecting `inversed` to FORCE dark — it inverts whatever mode the parent resolves (light↔dark), and tracks that parent as it changes
- Confusing this theme/mode provider with `.config({ provider: true })` — the latter is the component-to-component PSEUDO-STATE channel, unrelated to theming

**See also:** `rocketstyle` · `context` · `@pyreon/ui-core`

---

### `context` `constant`

```ts
context: ReactiveContext<{ theme; mode; isDark; isLight; … }>
```

The raw reactive context object backing `Provider` — RE-EXPORTED from `@pyreon/ui-core`, so it is the SAME context `<PyreonUI>` and rocketstyle `Provider` write, not a rocketstyle-specific one. `useContext(context)` returns a `() => { theme, mode, isDark, isLight, … }` ACCESSOR (reactive); rocketstyle's `Provider` and its per-component dimension resolution read the active theme + mode through it. Exposed for advanced consumers building their OWN theme/mode-aware primitives; app code uses `Provider` / `<PyreonUI>` + the built-in dimension resolution instead.

**Example**

```tsx
import { context } from '@pyreon/rocketstyle'
import { useContext } from '@pyreon/core'

const getCtx = useContext(context)   // () => { theme, mode, isDark, isLight }
const { mode, isDark } = getCtx()    // call the accessor to read
```

**Common mistakes**

- Treating `useContext(context)` as the config object — it is the ACCESSOR `() => ctx` (a reactive context); CALL it to read: `const ctx = useContext(context)()`.
- Creating a fresh context expecting rocketstyle to read it — `context` is re-exported from `@pyreon/ui-core`; `<PyreonUI>` and rocketstyle `Provider` all write THIS same object. Provide through them, not a new context.

**See also:** `Provider` · `rocketstyle` · `@pyreon/ui-core`

---

### `isRocketComponent` `function`

```ts
<T>(component: T) => boolean
```

Runtime type guard — `true` when a value was created by `rocketstyle()` (checks the own `IS_ROCKETSTYLE` marker). Use it wherever code must discriminate rocketstyle components from plain functions/components — a `typeof value === "function"` check cannot tell them apart because a rocketstyle component IS a callable function.

**Example**

```tsx
import { isRocketComponent } from '@pyreon/rocketstyle'

isRocketComponent(Button)   // true
isRocketComponent('div')    // false
isRocketComponent(() => null) // false — plain functions lack the marker
```

**Common mistakes**

- Discriminating with `typeof value === "function"` — rocketstyle components are callable, so the typeof check matches both; use the marker guard

**See also:** `rocketstyle` · `@pyreon/attrs`

---

### `resolveTheme` `function`

```ts
<T = Record<string, unknown>>(value: (() => T) | T) => T
```

Resolve a `$rocketstyle` value inside `styled()` / `.styles()` interpolation functions — handles both the function-accessor (reactive) shape and the plain-object shape, returning the resolved theme object either way.

**Example**

```tsx
import { resolveTheme } from '@pyreon/rocketstyle'

styled(Component)`
  color: ${(props) => resolveTheme(props.$rocketstyle).color};
`
```

**Common mistakes**

- Calling `props.$rocketstyle()` unconditionally — it is only sometimes a function; `resolveTheme` normalizes both shapes

**See also:** `.styles()` · `@pyreon/styler`

---

### `resolveModeVar` `function`

```ts
(value: unknown, mode?: 'light' | 'dark') => unknown
```

Under `init({ cssVariables: true })`, `mode(light, dark)` pairs are emitted as hashed CSS custom properties (`var(--px-m-<hash>)`). `resolveModeVar(value, mode)` resolves such a mode-pair reference back to its raw light/dark value — needed by non-CSS render targets (PDF / DOCX / email document export). Defaults to `mode: "light"`; non-strings and strings without a `var(` reference pass through unchanged.

**Example**

```tsx
import { resolveModeVar } from '@pyreon/rocketstyle'

// after <X color={mode('#000', '#fff')} /> under cssVariables:
resolveModeVar('var(--px-m-abc123)', 'dark')   // '#fff'
resolveModeVar('#ff0000', 'dark')              // '#ff0000' — passthrough
```

**Common mistakes**

- Expecting it to resolve theme-leaf variables — it only resolves `--px-m-*` MODE-PAIR vars allocated by the mode factory; theme-token vars (`--px-spacing-small`) live in `themeToCssVars`'s registry and need `resolveCssVarReferences` from `@pyreon/unistyle`

**See also:** `.theme()` · `@pyreon/unistyle`

---

## Package-level notes

> **Note:** useBooleans defaults to FALSE — dimension props take strings (state="primary"), not boolean shorthands. Historically the TYPE default said true while the runtime was false, so boolean props typechecked but were silently dropped; the runtime default (false) is now authoritative in both.

> **No styles through props: a one-off look is a .multiple() modifier:** A look for some instances is a named, typed modifier (`.multiple({ threeUp: { … } })`, applied as `multiple="threeUp"` or `multiple={["threeUp", compact() && "dense"]}`); it is a theme slice, so it is type-checked, composes, and always beats `.theme()` and state / size / variant. A responsive slice wins from its first breakpoint up and keeps the earlier value below it (`mergeTheme` in utils/theme.ts; a mobile-first array survives the light/dark walk). A caller-chosen value is a `.params()` param (`columns={{ xs: 1, md: 3 }}`, typed from its mapper, after variants and before `multiple`); a product-wide look is a variant. The `css` prop of the Element underneath remains the escape hatch for a selector or an at-rule (tagged template or callback, no raw string), rendered into `@layer instance` after `@layer rocketstyle`: `@layer elements, rocketstyle, instance;`.

> **Layout vs CSS split:** With Element-based bases, layout props go in `.attrs()` (`tag`, `direction`, `alignX`, `alignY`, `gap`, `block`) and visual CSS goes in `.theme()`. CSS property names follow the unistyle convention (`borderWidthTop`, not `borderTopWidth`).

> **Cache keys post-normalization:** The `_rsMemo` dimension-prop memo keys on RESOLVED dimension values (after boolean-shorthand normalization), not raw props — under `useBooleans: true`, keying on raw props would collide every boolean variant onto the first cached entry (a real shipped bug, since fixed). Cache capacity is LRU 128 entries per theme; real apps need ONE shared `<PyreonUI>` for the memo to span instances.

> **Component-swap reset:** `.config({ component: NewBase })` resets the `attrs` / `priorityAttrs` / `filterAttrs` / `compose` chains (prop-shape-coupled), while `theme` / `styles` / dimension chains survive (they target rendered CSS). This reset is rocketstyle-specific — the lower-level `@pyreon/attrs` `.config()` preserves its chains.

> **Introspection surface:** Every rocketstyle component carries `IS_ROCKETSTYLE: true`, `displayName`, `meta` (from `.statics()`), the read-only `__rs_attrs` accumulated attrs chain (used by `@pyreon/connector-document` to compute post-attrs props without mounting), plus `getDefaultAttrs(props, theme, mode)` and `getStaticDimensions(theme)` helpers.
