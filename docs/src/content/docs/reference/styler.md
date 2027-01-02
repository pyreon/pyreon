---
title: "@pyreon/styler — API Reference"
description: "CSS-in-JS — styled() / css / keyframes / createGlobalStyle, reactive theming, FNV-1a-deduped StyleSheet (SSR-safe)"
---

> **Generated** from `styler`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [styler](/docs/styler).

Pyreon's CSS-in-JS engine. `styled('div')` is a tagged template that returns a `ComponentFn` injecting a generated class; `css` is a tagged template returning a LAZY `CSSResult` resolved on use (not a string); `keyframes` returns the generated animation-name string. Tagged-template interpolations receive the component's `props` (and the theme) so styles can be signal-driven — function interpolations flip the component onto the dynamic resolve path (`isDynamic`). A singleton `StyleSheet` with FNV-1a hashing dedupes and supports SSR; `createSheet()` makes an isolated instance. Theme is delivered through a REACTIVE context — `useTheme()` snapshots at call time, `useThemeAccessor()` returns the raw `() => Theme` accessor for tracking inside effects so whole-theme swaps re-resolve without remounting.

## Multiplatform

**Tier:** Shared — the same source runs on web, iOS and Android

styled(Prim) factories lower through its package-owned native plugin with shared defineTheme token resolution; the CSS-in-JS runtime is web, the authored patterns compile

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- Owns its native compiler frontend through the optional ./native-plugin tooling entry; the native CLI discovers it from package metadata
- styled('div')`...` / styled(Component)`...` / styled.div`...` (Proxy) — component factory with `as` polymorphism + $-transient props
- css`...` — lazy CSSResult, resolved on use (NOT a string)
- keyframes`...` — returns the generated @keyframes animation-name string
- createGlobalStyle`...` — returns a ComponentFn that injects global CSS when mounted
- useCSS(template, props?) — resolve a CSSResult to a class name inside a component
- Reactive theming — useTheme() snapshot vs useThemeAccessor() accessor; the theme is provided by &lt;PyreonUI&gt; from @pyreon/ui-core
- Singleton StyleSheet (FNV-1a dedup, SSR) + createSheet() for isolated instances
- buildProps / filterProps — $-transient + shouldForwardProp DOM prop forwarding (descriptor-preserving)

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`defineTheme`](#definetheme-function) | function | Declare the app's design tokens. |
| [`styled`](#styled-function) | function | Component factory. |
| [`css`](#css-function) | function | Tagged-template that returns a LAZY `CSSResult` — it is NOT a class name or a CSS string until resolved by `styled()`,… |
| [`keyframes`](#keyframes-function) | function | Tagged-template returning a `KeyframesResult` whose string form is the GENERATED, content-hashed `@keyframes` animation… |
| [`createGlobalStyle`](#createglobalstyle-function) | function | Returns a `ComponentFn` that injects GLOBAL CSS (resets, `:root` tokens, body styles) when MOUNTED — it is not a… |
| [`useCSS`](#usecss-hook) | hook | Resolves a `CSSResult` (from the `css` tagged template) to an injected class-name string inside a component. |
| [`useTheme`](#usetheme-hook) | hook | Returns the current theme as a SNAPSHOT at call time. |
| [`useThemeAccessor`](#usethemeaccessor-hook) | hook | Returns the raw `() => T` theme accessor (not a snapshot). |
| [`ThemeContext`](#themecontext-constant) | constant | The reactive context backing the theme. |
| [`createSheet`](#createsheet-function) | function | Creates an ISOLATED `StyleSheet` instance (its own FNV-1a dedup cache + rule registry) instead of the shared singleton… |
| [`StyleSheet`](#stylesheet-class) | class | The CSS injection engine: FNV-1a content hashing, a dedup cache (identical CSS in the same layer → one class and one… |
| [`sheet`](#sheet-constant) | constant | The process-wide singleton `StyleSheet` that `styled()` / `css` / `keyframes` / `createGlobalStyle` inject into by… |
| [`resolve`](#resolve-function) | function | Low-level: resolve a tagged-template (strings + interpolations) against a `props` object into a final CSS string… |
| [`normalizeCSS`](#normalizecss-function) | function | Normalizes a raw CSS string (whitespace/format canonicalization) so identical-intent CSS hashes to the same FNV-1a key… |
| [`resolveValue`](#resolvevalue-function) | function | Resolves a SINGLE interpolation against `props`: invokes function interpolations with `props`, flattens nested… |
| [`clearNormCache`](#clearnormcache-function) | function | Clears the `normalizeCSS` memo cache. |
| [`buildProps`](#buildprops-function) | function | Builds the final prop object forwarded to the rendered element: puts the generated class in front of the `class` prop… |
| [`filterProps`](#filterprops-function) | function | Returns a copy of `props` keeping ONLY what a DOM element takes (an allowlist, not a denylist): the attributes of the… |
| [`isDynamic`](#isdynamic-function) | function | True when an interpolation is a function (signal accessor / props reader) — i.e. |
| [`hash / hashUpdate / hashFinalize / HASH_INIT`](#hash-hashupdate-hashfinalize-hash_init-function) | function | The FNV-1a non-cryptographic hash styler uses for compact, deduped class names + rule keys. |

## API

### `defineTheme` `function`

```ts
defineTheme<T extends object>(theme: T): T
```

Declare the app's design tokens. On the web this is a TYPED IDENTITY helper — it returns the object unchanged for passing to `<PyreonUI theme={…}>`. Its real weight is MULTIPLATFORM: the PMTC native compiler parses the `defineTheme({ … })` declaration at COMPILE time (literal leaves only), resolves `styled()` / rocketstyle token interpolations (`${(t) => t.spacing.md}`) against it merged over the bundled defaults, bakes the values into the SwiftUI/Compose emit, and drops the declaration from native output. A shared source importing it builds on all three targets.

**Example**

```tsx
import { defineTheme, styled } from "@pyreon/styler"
import { Stack } from "@pyreon/primitives"

const theme = defineTheme({
  color:   { primary: "#ff3b30" },
  spacing: { sm: 8, xl: 40 },
})
const Card = styled(Stack)`
  padding: ${(t) => t.spacing.xl};
`
// native: VStack{…}.padding(40) / Column(Modifier.padding(40.dp)) — baked
```

**Common mistakes**

- Computing token leaves at runtime (`spacing: { md: base * 2 }`) and expecting native resolution — the PMTC parse takes LITERAL leaves only (a native theme must be static); computed values warn + drop on native
- Expecting defineTheme alone to theme the WEB app — on web it is identity; pass the object to the theme provider (`<PyreonUI theme={…}>`) for the styler interpolations to see it
- Referencing an unknown token (`t.spacing.doesNotExist`) — the native compiler warns + drops the declaration rather than guessing

**See also:** `styled` · `css`

---

### `styled` `function`

```ts
styled: ((tag: Tag, options?: StyledOptions) => TagTemplateFn) & { div: TagTemplateFn; span: TagTemplateFn; /* …all HTML tags via Proxy */ }
```

Component factory. `styled('div')`, `styled(MyComp)`, and `styled.div` (Proxy sugar) are all tagged templates returning a `ComponentFn` that injects a generated class. Over a component that `styled()` made, it adds a level: `styled(Base)` renders the element of `Base` with the class of `Base` and one of its own, whose rule always comes later, so the outer CSS wins and selectors that name the class of `Base` still match; the props reach the CSS of every level, `as` keeps the CSS of all, each level keeps its own `layer`, and a prop reaches the element only if the `shouldForwardProp` of every level allows it, a `$` prop never. Any other component gets the class in its `class` prop. Tagged-template interpolations are called with the live `props` object (theme included), so a function interpolation reading `p.theme.color` / signal-driven values works and puts the component on the dynamic resolve path. Supports the polymorphic `as` prop and `$`-prefixed TRANSIENT props (consumed by styles, NOT forwarded to the DOM); `innerRef` is accepted as an alias for `ref`. `options` takes `shouldForwardProp(prop)` (per-component DOM prop filter — replaces the default allowlist) and `layer` (wrap the generated rules in `@layer <name>`; a NAMED `@layer x { … }` block written inside the template goes to the top-level layer `x` under the same class, not a sublayer — the framework order is `@layer elements, rocketstyle, instance;`, declared once per sheet). A template with NO function interpolation is resolved and injected ONCE, when the component is defined; per-definition caching keys generated classes so repeat mounts skip re-resolution.

**Example**

```tsx
import { styled } from "@pyreon/styler"

const Button = styled("button")`
  background: ${(p) => p.theme.colors.primary};
  padding: ${(p) => (p.$compact ? "4px" : "12px")};
`
// <Button $compact onClick={...}>Go</Button>  — $compact not forwarded to <button>
```

**Common mistakes**

- Expecting `$`-prefixed props to reach the DOM — they are transient by design (consumed by the template, stripped before forwarding). Use a non-`$` name if the attribute must land on the element
- Expecting a mounted `styled()` component to follow a whole-theme swap — it reads the theme once, when it mounts. rocketstyle components follow it; a plain one takes a CSS variable for a colour that changes, or is remounted
- Passing a resolved value where a function interpolation is needed for reactivity — `${signal()}` snapshots once at definition; use `${() => signal()}` (or `${(p) => p.x}`) to stay on the dynamic path
- Interpolating a value the app does not control (user input, a profile colour) — an interpolation is CSS source. The sheet keeps it inside the rule of its component (a declaration that would end the rule is not used, development builds warn), but a balanced value can still add declarations, and in `createGlobalStyle` it is CSS for the whole page. Pass it through the `style` prop or a CSS variable: `<Badge style={{ "--badge-color": user.color }} />` with `color: var(--badge-color)`
- Restyling through another component (`styled(Plain)` where `Plain` renders a `styled()` one, or an `attrs()` / `rocketstyle()` one) and expecting the outer CSS to win always — the rule written later wins then, which is the inner one when only it depends on props. Use `styled(Base)` directly, or give the inner one a `layer`: CSS without one wins over it
- Using `styled.div` and expecting a different identity per call — the Proxy returns the same tag template fn shape; per-definition caches key on the template, not the call site
- Enumerating the props inside an interpolation or a helper it calls (`({ theme, ...rest }) => …`, `Object.keys(props)`, `{ ...props }`) — the class cache records which props the styles read, and styles that enumerate them may depend on any prop, so that component's class is never cached and every mount re-resolves. Read the props you need by name
- Calling a FUNCTION prop inside an interpolation to compute CSS — the class cache keys a function prop by presence (handlers change identity per instance), so every instance gets the first one's result. Pass the computed value as a primitive prop instead
- Expecting a signal-driven prop that the styles read (`columns={() => n()}` reaching `props.columns`) to update the class after mount — only the `$rocketstyle` / `$rocketstate` / `$element` / `$text` accessors and the theme are tracked. For a value that changes, use a rocketstyle `.multiple()` modifier or the reactive `css` prop of `@pyreon/elements`

**See also:** `css` · `useCSS` · `useTheme`

---

### `css` `function`

```ts
css(strings: TemplateStringsArray, ...values: Interpolation[]): CSSResult
```

Tagged-template that returns a LAZY `CSSResult` — it is NOT a class name or a CSS string until resolved by `styled()`, `useCSS()`, or composition into another template. Compose reusable fragments with it (assign a `css` result to `const base`, then interpolate `base` inside a `styled` template). Resolution is deferred so it can read the props/theme of the consuming component at use time.

**Example**

```tsx
import { css, useCSS } from "@pyreon/styler"

const card = css`border: 1px solid #ddd; padding: 16px;`
function Card(props) {
  const cls = useCSS(card)
  return <div class={cls}>{props.children}</div>
}
```

**Common mistakes**

- Treating the `css` tagged-template return value as a string / class name — it is a lazy `CSSResult`; interpolating it into text (e.g. `class={card}`) renders `[object Object]`. Resolve via `useCSS` or embed in a `styled` template
- Reading props/theme at `css` call time — the template is resolved later; put dynamic bits in function interpolations so they read the LIVE props at use

**See also:** `styled` · `useCSS` · `keyframes`

---

### `keyframes` `function`

```ts
keyframes(strings: TemplateStringsArray, ...values: Interpolation[]): KeyframesResult
```

Tagged-template returning a `KeyframesResult` whose string form is the GENERATED, content-hashed `@keyframes` animation NAME (`pyr-kf-<hash>`). Reference it inside a `css` / `styled` template as the `animation-name` value. The `@keyframes` rule is injected (deduped via FNV-1a) IMMEDIATELY, when `keyframes` is called — not when a component first uses it — and any function interpolation inside it is resolved against an EMPTY props object (no theme, no component props).

**Example**

```tsx
import { keyframes, styled } from "@pyreon/styler"

const spin = keyframes`from { transform: rotate(0) } to { transform: rotate(360deg) }`
const Spinner = styled("div")`animation: ${spin} 1s linear infinite;`
```

**Common mistakes**

- Expecting a CSS class — `keyframes` yields an animation-NAME token, used as the `animation` / `animation-name` value, not a class applied to an element
- Writing a `@keyframes` rule inside a `css` / `styled` template — it lands inside the rule of the class, where browsers ignore it. Make it with `keyframes` and interpolate the result
- Defining `keyframes` inside the render body per mount — define once at module scope so the hashed rule is injected once and reused
- Reading the theme inside a `keyframes` interpolation (`${(p) => p.theme.x}`) — keyframes resolve at call time against `{}`, so there is no `theme`; put theme-dependent values in the `styled` / `css` template that references the animation

**See also:** `css` · `styled`

---

### `createGlobalStyle` `function`

```ts
createGlobalStyle(strings: TemplateStringsArray, ...values: Interpolation[]): ComponentFn
```

Returns a `ComponentFn` that injects GLOBAL CSS (resets, `:root` tokens, body styles) when MOUNTED — it is not a side-effecting call. Render the returned component once near the app root. The injected rule PERSISTS for the document's lifetime, deduped by content hash — like emotion's `injectGlobal`, and UNLIKE styled-components' `createGlobalStyle`, it is NOT removed on unmount (a global reset shouldn't vanish when the mounting component re-renders away). A template with NO function interpolation is injected immediately, when `createGlobalStyle` is called — rendering the component is then a no-op. A template WITH function interpolations resolves when the component mounts, ONCE per mount, against its props plus a snapshot of the theme; it does not re-resolve when a signal or the theme changes later, and each distinct resolution adds another persistent rule. At equal specificity the later rule wins, on the server as on the client: a static global has its place where it is defined, a dynamic one comes after the static components.

**Example**

```tsx
import { createGlobalStyle } from "@pyreon/styler"

const GlobalReset = createGlobalStyle`
  *, *::before, *::after { box-sizing: border-box }
  body { margin: 0; font-family: ${(p) => p.theme.fonts.body}; }
`
// render <GlobalReset /> once at the app root
```

**Common mistakes**

- Assuming nothing injects until render — a fully static template injects at call time (module evaluation); only a template with function interpolations waits for `<GlobalReset />` to mount. Mount it once near the root either way so the intent is visible
- Expecting a dynamic global block to follow a theme or signal change — it resolves once per mount (theme snapshot); for live global values, set CSS custom properties on `:root` and reference them from a static global
- Expecting the global CSS to be removed when the component unmounts — it persists (deduped by hash), matching emotion `injectGlobal` not styled-components. Toggle globals with a class/attribute on `:root`, not by mounting/unmounting the component

**See also:** `styled` · `css`

---

### `useCSS` `hook`

```ts
useCSS(template: CSSResult, props?: Record<string, any>): string
```

Resolves a `CSSResult` (from the `css` tagged template) to an injected class-name string inside a component. Function interpolations receive `props` merged with a snapshot of the current theme. It resolves ONCE, when called — the returned string is a plain value, not a reactive binding, so later prop or theme changes do not re-resolve it. The returned class is deduped/hashed by the singleton `sheet`.

**Example**

```tsx
import { css, useCSS } from "@pyreon/styler"

const box = css`color: ${(p) => p.danger ? "red" : "inherit"};`
function Box(props) {
  return <div class={useCSS(box, props)}>{props.children}</div>
}
```

**Common mistakes**

- Forgetting to pass `props` when the template has function interpolations — they then resolve against the theme alone and the prop-driven values are lost
- Expecting `useCSS(box, props)` to update when `props.danger` flips — it resolves once at setup; for signal-driven styles use a `styled()` component (its resolver tracks props and theme)
- Calling `useCSS` outside a component setup — it depends on the active sheet/theme context like any hook

**See also:** `css` · `styled`

---

### `useTheme` `hook`

```ts
useTheme<T extends object = Theme>(): T
```

Returns the current theme as a SNAPSHOT at call time. `ThemeContext` is a REACTIVE context — `useTheme()` reads it once, so the returned object is static unless the read happens inside a reactive scope. For values that must track whole-theme swaps inside an `effect` / `computed`, use `useThemeAccessor()` instead.

**Example**

```tsx
import { useTheme } from "@pyreon/styler"

function Badge() {
  const t = useTheme()
  return <span style={{ color: t.colors.primary }}>{/* … */}</span>
}
```

**Common mistakes**

- Destructuring `const { colors } = useTheme()` and expecting it to update on a user-preference theme swap — the snapshot is captured once. Use `useThemeAccessor()` and read inside the reactive scope, or rely on rocketstyle-backed components (their reactive resolver tracks the theme — a plain `styled()` with no reactive axis resolves once at mount)
- Calling `useTheme()` at module scope — it must run during component setup where the context is available

**See also:** `useThemeAccessor` · `ThemeContext` · `styled`

---

### `useThemeAccessor` `hook`

```ts
useThemeAccessor<T extends object = Theme>(): () => T
```

Returns the raw `() => T` theme accessor (not a snapshot). Call it inside an `effect` / `computed` / JSX thunk so the read TRACKS the reactive theme context — whole-theme swaps (user-preference themes) then re-run the consumer without a remount. This is the escape hatch `styled()` itself uses internally.

**Example**

```tsx
import { useThemeAccessor } from "@pyreon/styler"
import { effect } from "@pyreon/reactivity"

const theme = useThemeAccessor()
effect(() => applyChartPalette(theme().colors)) // re-runs on theme swap
```

**Common mistakes**

- Calling the accessor once at setup and caching the result — that defeats the point; call it INSIDE the reactive scope every time so the dependency is tracked
- Reaching for this when a `styled` template would do — the template resolver already tracks the theme; use the accessor only for imperative/non-CSS theme reads

**See also:** `useTheme` · `ThemeContext`

---

### `ThemeContext` `constant`

```ts
ThemeContext: ReactiveContext<Theme>
```

The reactive context backing the theme. Created via `createReactiveContext<Theme>` — `useContext(ThemeContext)` returns a `() => Theme` accessor (which is what `useTheme()` / `useThemeAccessor()` wrap). Exposed for advanced consumers building their own theme-aware primitives; prefer the hooks for app code. Styler ships no provider component: apps provide the theme with `<PyreonUI theme={…}>` from `@pyreon/ui-core`; low-level code (an isolated test, an embed without the UI system) can call `provide(ThemeContext, () => theme)` during component setup. A nested provide REPLACES the theme for its subtree — there is no merge.

**Example**

```tsx
import { ThemeContext } from "@pyreon/styler"
import { provide, useContext } from "@pyreon/core"

const themeAccessor = useContext(ThemeContext) // () => Theme

// Low-level provide, without <PyreonUI> (read the theme lazily so a
// signal-driven theme stays live):
provide(ThemeContext, () => currentTheme())
```

**Common mistakes**

- Treating `useContext(ThemeContext)` as the theme object — it is the ACCESSOR `() => Theme` (reactive context). Call it to read

**See also:** `useTheme` · `useThemeAccessor` · `@pyreon/ui-core`

---

### `createSheet` `function`

```ts
createSheet(options?: StyleSheetOptions): StyleSheet
```

Creates an ISOLATED `StyleSheet` instance (its own FNV-1a dedup cache + rule registry) instead of the shared singleton `sheet`. Use for shadow-DOM roots, multi-window/iframe rendering, per-request SSR isolation, or test isolation where one request/realm must not share the global dedup cache. Options: `maxCacheSize` (past it the sheet evicts its oldest UNUSED rules — never a class a document element carries, a `@keyframes`, a static global, or a key held with `retain()`; caches that hand out class names check `isLive(name)` and re-insert), `layer` (wrap scoped rules in an `@layer`), and `nonce` (CSP — stamps the SSR `<style>` from `getStyleTag()` and the client `<style>` element with a `nonce` so a strict `style-src 'nonce-…'` policy admits the critical CSS). Most apps never need this — the singleton is correct for a single document.

**Example**

```tsx
import { createSheet } from "@pyreon/styler"

const shadowSheet = createSheet({ /* StyleSheetOptions */ })
```

**Common mistakes**

- Creating a fresh sheet per render — defeats dedup; create once per realm/root and reuse
- Mixing the singleton and an isolated sheet for the same DOM — classes from one will not be deduped against the other; pick one per document root

**See also:** `StyleSheet` · `sheet`

---

### `StyleSheet` `class`

```ts
class StyleSheet { constructor(options?: StyleSheetOptions) }
```

The CSS injection engine: FNV-1a content hashing, a dedup cache (identical CSS in the same layer → one class and one rule), and SSR support (collect rules to a string on the server, hydrate on the client). `sheet` is the process singleton; `createSheet()` wraps `new StyleSheet()`. Direct instantiation is for custom integrations (server frameworks collecting critical CSS, test harnesses). `insert(cssText, layer?)` returns a class and keeps its rule for the next use. `hold(cssText)` is for CSS whose variants depend on the visitors, such as the variables of a chosen theme: it returns `{ className, release }`, and the rule ends with its last user in the browser and with the request on the server.

**Example**

```tsx
import { StyleSheet } from "@pyreon/styler"

const s = new StyleSheet({ /* options */ })
```

**Common mistakes**

- Instantiating `new StyleSheet()` in app code — use the exported `sheet` singleton (or `createSheet()` for explicit isolation); a stray instance will not be where `styled()` injects
- Keeping the class of `hold()` in a cache, or never calling its `release` in the browser — the rule goes when the last holder releases it, or stays for good. Use `insert()` for a class that is used again

**See also:** `createSheet` · `sheet`

---

### `sheet` `constant`

```ts
sheet: StyleSheet
```

The process-wide singleton `StyleSheet` that `styled()` / `css` / `keyframes` / `createGlobalStyle` inject into by default. For a page that the browser hydrates, render the app and then put `sheet.getStyleTag(nonce?)` into the document head: only its tags can be taken over by the client. `sheet.getStyles()` is the bare CSS text, for an e-mail or a file; in a hand-written `<style data-pyreon-styler>` a change of the theme with `cssVariables` has no effect. Do not mutate the sheet directly. `sheet.setRootVariables(css)` owns ONE replaceable root-variables block (what `<PyreonUI>` writes its `cssVariables` `:root` block into): each call replaces the previous block, server side it is per request. The block has an element of its own in front of the rules, on the server and on the client, so a global style can change a variable of the theme.

**Example**

```tsx
import { sheet } from "@pyreon/styler"
// SSR: render the app, then read the collected rules off `sheet` for the <head>
```

**See also:** `StyleSheet` · `createSheet`

---

### `resolve` `function`

```ts
resolve(strings: TemplateStringsArray, values: Interpolation[], props: Record<string, any>): string
```

Low-level: resolve a tagged-template (strings + interpolations) against a `props` object into a final CSS string (function interpolations invoked with `props`). The engine `styled()` / `useCSS` build on. Direct use is for custom CSS-in-JS layered on top of styler; app code should prefer `styled` / `css`.

**Example**

```tsx
import { resolve } from "@pyreon/styler"

const cssText = resolve(strings, values, { theme, $compact: true })
```

**See also:** `normalizeCSS` · `resolveValue` · `styled`

---

### `normalizeCSS` `function`

```ts
normalizeCSS(css: string): string
```

Normalizes a raw CSS string (whitespace/format canonicalization) so identical-intent CSS hashes to the same FNV-1a key and dedupes. Memoized via an internal cache — call `clearNormCache()` to drop it (tests / long-lived processes).

**Example**

```tsx
import { normalizeCSS } from "@pyreon/styler"

normalizeCSS("color:  red ;") // canonical form, dedup-stable
```

**See also:** `clearNormCache` · `resolve`

---

### `resolveValue` `function`

```ts
resolveValue(value: Interpolation, props: Record<string, any>): string
```

Resolves a SINGLE interpolation against `props`: invokes function interpolations with `props`, flattens nested `CSSResult` / `KeyframesResult`, and stringifies the result. The per-interpolation primitive `resolve()` loops over.

**Example**

```tsx
import { resolveValue } from "@pyreon/styler"

resolveValue((p) => p.theme.colors.primary, { theme })
```

**See also:** `resolve` · `isDynamic`

---

### `clearNormCache` `function`

```ts
clearNormCache(): void
```

Clears the `normalizeCSS` memo cache. Needed in test suites that assert on injection counts / sheet contents across cases, and in long-lived processes that churn unique CSS and want to bound the cache. No effect on already-injected rules.

**Example**

```tsx
import { clearNormCache } from "@pyreon/styler"

afterEach(() => clearNormCache())
```

**See also:** `normalizeCSS`

---

### `buildProps` `function`

```ts
buildProps(rawProps: Record<string, any>, generatedCls: string | (() => string), target: string | boolean, customFilter?: (prop: string) => boolean, textClass?: boolean): Record<string, any>
```

Builds the final prop object forwarded to the rendered element: puts the generated class in front of the `class` prop (any value a plain element takes: text, a list, an object, an accessor), makes the class a getter when that prop is live or `generatedCls` is a function (called with every read; `textClass` calls a function once unless the prop is live), drops `$`-transient props, and (for DOM targets) filters non-DOM attributes — `customFilter` overrides per-component. `target` is the tag of a DOM element, or `false` for a component; `true` is a DOM element whose tag is not known, which drops the attributes that only some elements have (`label`, `color`). **Copies DESCRIPTORS, not values**, so compiler-emitted reactive (`_rp` getter) props survive forwarding instead of collapsing to a static snapshot.

**Example**

```tsx
import { buildProps } from "@pyreon/styler"

const forwarded = buildProps(rawProps, "sc-abc123", "button")
```

**Common mistakes**

- Re-implementing prop forwarding with `result[key] = source[key]` — that fires getters and freezes reactive props to a one-time value. styler uses descriptor copy specifically to preserve the `_rp` getter contract; any custom forwarder must do the same
- Passing a tag or `true` for a component target — DOM-attr filtering will strip props the wrapped component legitimately needs
- Assuming a `customFilter` still strips `$`-props — on a DOM target, a custom filter REPLACES the default allowlist entirely, `$`-transient handling included; return `false` for `$`-prefixed names yourself

**See also:** `filterProps` · `styled`

---

### `filterProps` `function`

```ts
filterProps(props: Record<string, unknown>, tag?: string): Record<string, unknown>
```

Returns a copy of `props` keeping ONLY what a DOM element takes (an allowlist, not a denylist): the attributes of the HTML standard in both spellings (`tabindex`, `tabIndex`), event handlers (`on` and a capital letter), and every name with a dash (`data-*`, `aria-*`). With a `tag`, also the attributes that only some elements have: `label` on `<option>`, `color` on `<link>`. An SVG name without a dash (`viewBox`) needs `shouldForwardProp`. `$`-transient props and `as` are always dropped, and any unknown prop name is dropped too. It is the default DOM-safety filter `buildProps` applies for element targets, exposed for consumers doing their own forwarding. Own enumerable keys only; descriptor-preserving, same reactive-prop rationale as `buildProps`.

**Example**

```tsx
import { filterProps } from "@pyreon/styler"

const domSafe = filterProps(props, "input")
```

**See also:** `buildProps`

---

### `isDynamic` `function`

```ts
isDynamic(v: Interpolation): boolean
```

True when an interpolation is a function (signal accessor / props reader) — i.e. the styled component must take the DYNAMIC resolve path (re-resolve per prop/theme change) rather than the static cached path. Used internally to decide the resolver branch; exported for tooling that mirrors that decision.

**Example**

```tsx
import { isDynamic } from "@pyreon/styler"

isDynamic((p) => p.color) // true → dynamic path
isDynamic("12px")          // false → static, cached
```

**See also:** `resolve` · `styled`

---

### `hash / hashUpdate / hashFinalize / HASH_INIT` `function`

```ts
hash(str: string) => string — hashUpdate(state: number, str: string) => number — hashFinalize(state: number) => string — HASH_INIT: number
```

The FNV-1a non-cryptographic hash styler uses for compact, deduped class names + rule keys. `hash(str)` is the one-shot form → a base-36 string. The streaming trio composes it: `hashUpdate(HASH_INIT, "ab")` folds bytes into a running 32-bit numeric state, `hashFinalize(state)` renders `(state >>> 0).toString(36)`, and `hashUpdate(hashUpdate(HASH_INIT, "ab"), "cd") === hash("abcd")`. Exported for tooling/consumers that need the SAME class-name hash styler emits (e.g. precomputing a class name before injection). Low-level — most apps never call it.

**Example**

```tsx
import { hash, hashUpdate, hashFinalize, HASH_INIT } from "@pyreon/styler"
hash("color:red")  // e.g. "1a2b3c"
hashFinalize(hashUpdate(hashUpdate(HASH_INIT, "a"), "b")) === hash("ab")
```

**Common mistakes**

- Using it for anything security-sensitive — FNV-1a is NON-cryptographic (fast, collision-cheap for CSS keys, NOT collision-resistant against adversarial input).
- Feeding the base-36 STRING from `hashFinalize` back into `hashUpdate` — the streaming state is the 32-bit NUMBER; keep folding numbers with `hashUpdate` and call `hashFinalize` ONCE at the end.

**See also:** `createSheet` · `styled`

---

## Package-level notes

> **css / keyframes return lazy values, not strings:** The `css` tagged template yields a `CSSResult` (resolved on use, never injected by itself); `keyframes` stringifies to an animation NAME and injects its `@keyframes` rule at CALL time; `createGlobalStyle` returns a `ComponentFn` — a fully static template injects at call time, a dynamic one when the component mounts.

> **Theme context is reactive:** `useTheme()` is a snapshot; `useThemeAccessor()` is the tracking accessor. rocketstyle components track the theme, so a whole-theme swap gives them a new class WITHOUT remounting. A plain `styled()` component resolves its CSS once, when it mounts. Destructuring `useTheme()` and reading outside a reactive scope freezes the value.

> **Prop forwarding copies descriptors:** `buildProps` / `filterProps` copy property DESCRIPTORS (not values) so compiler-emitted `_rp` getter props keep their reactive subscription end-to-end. Any custom prop-forwarding wrapper layered on styler MUST do the same — plain `result[k] = src[k]` silently collapses signal-driven props to a one-time snapshot.

> **Singleton sheet by default:** All injection goes through the `sheet` singleton (FNV-1a dedup, SSR). `createSheet()` / `new StyleSheet()` are only for isolated realms (shadow DOM, iframes, test isolation) — mixing sheets for one document breaks dedup.

> **CSP nonce for strict style-src:** Under a strict `style-src 'nonce-…'` policy (no `'unsafe-inline'`), the SSR-inlined critical `<style>` needs a nonce or the browser blocks it on first paint (client CSSOM `insertRule` is CSP-exempt regardless). Pass the per-request nonce to `sheet.getStyleTag(nonce)`, or set `createSheet({ nonce })` as a default — both stamp the SSR `<style>` and the client `<style>` element. Without a nonce (`style-src 'self'`) the browser refuses the client element. Since 0.63 the styler then writes into the linked CSS file of a static page, or into a sheet in `document.adoptedStyleSheets`, which comes after every other sheet of the page.
