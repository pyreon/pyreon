---
title: "@pyreon/unistyle — API Reference"
description: "Responsive breakpoints, CSS property mappings, unit utilities, theme enrichment"
---

> **Generated** from `unistyle`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [unistyle](/docs/unistyle).

Foundational responsive-style layer that powers every visual package above it (`elements`, `rocketstyle`, `coolgrid`, `kinetic`). `enrichTheme()` adds the sorted breakpoint names and the media-query helpers of a theme to it; `<PyreonUI>` calls it for you. A theme without `breakpoints` is read with the default set. `makeItResponsive()` turns a value or per-breakpoint map into the right CSS for the current screen. `createMediaQueries()` builds breakpoint-keyed media queries; `styles()` generates CSS from a theme; `alignContent()` resolves alignment shorthand to flex / grid CSS. The package is the single source of truth for responsive prop semantics across the UI system.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

responsive breakpoints + CSS-variable theming over real CSS; native theming is compile-time tokens + the 2-bucket size-class model

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- enrichTheme(theme) — add the sorted breakpoints and media-query helpers of a theme to it
- breakpoints — the default breakpoints, used when a theme has none
- createMediaQueries(breakpoints) — build breakpoint-keyed media query strings
- makeItResponsive() — resolve a value / array / breakpoint object to CSS for the current screen
- styles(theme) — generate CSS from a theme
- alignContent() — resolve alignX / alignY / direction to flex CSS
- extendCss() — extend a CSS definition with overrides
- stripUnit / value / values — unit-utility helpers
- themeToCssVars(theme) — autogenerate CSS custom properties from a theme JSON; units baked at emission (px→rem via rootSize)
- resolveCssVarReferences(value, registry) — inline var() references back to raw values for non-CSS consumers (document export, devtools)

## Complete example

A full, end-to-end usage of the package:

```tsx
import { alignContent, breakpoints, enrichTheme, makeItResponsive } from '@pyreon/unistyle'
import type { MakeItResponsiveStyles } from '@pyreon/unistyle'
import { config } from '@pyreon/ui-core'

const { css } = config

// 1. enrichTheme computes the media-query helpers of the breakpoints and keeps
//    them in theme.__PYREON__, where makeItResponsive reads them. PyreonUI does
//    it for its `theme`; call it yourself when you pass a theme by hand.
const theme = enrichTheme({
  ...breakpoints,
  colors: { primary: '#3b82f6', secondary: '#6366f1' },
  fonts: { body: 'Inter, sans-serif' },
})

// 2. makeItResponsive builds a styled-component interpolation from a `styles`
//    callback. It reads the component's theme prop and emits the mobile-first
//    @media cascade — drop the result into a styled template literal.
const boxStyles: MakeItResponsiveStyles<{ padding?: string }> = ({ theme: t, css: cssFn }) =>
  cssFn`padding: ${t.padding};`
const responsivePadding = makeItResponsive({ key: '$box', css, styles: boxStyles, normalize: true })

// 3. alignContent maps direction / alignX / alignY shorthand to flex CSS
const flexCss = alignContent({ direction: 'rows', alignX: 'center', alignY: 'top' })
// → 'flex-direction: column; align-items: center; justify-content: flex-start;'

// 4. Autogenerate CSS custom properties from a theme JSON (units baked at emission)
import { themeToCssVars } from '@pyreon/unistyle'
const { vars } = themeToCssVars({ rootSize: 16, spacing: { small: 8 }, ratio: { medium: 1.5 } })
vars.spacing.small // 'var(--px-spacing-small)'  (emitted as 0.5rem in the :root block)
const width = `calc(${vars.spacing.small} * ${vars.ratio.medium})` // proportional sizing, native CSS
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`enrichTheme`](#enrichtheme-function) | function | Add a `__PYREON__` block to a theme: the names of its `breakpoints`, sorted, and one media-query helper for each,… |
| [`breakpoints`](#breakpoints-constant) | constant | The default breakpoint configuration — a constant `{ rootSize, breakpoints }` object, NOT a function. |
| [`createMediaQueries`](#createmediaqueries-function) | function | Build a record of media-query tagged-templates keyed by breakpoint name from a `{ breakpoints, rootSize, css }` options… |
| [`makeItResponsive`](#makeitresponsive-function) | function | Build a styled-component interpolation from a `styles` callback. |
| [`styles`](#styles-function) | function | Generate the CSS for a flat theme object, resolved from a `{ theme, css }` options bag (NOT a bare theme argument). |
| [`alignContent`](#aligncontent-function) | function | Resolve `direction` / `alignX` / `alignY` shorthand to the matching flex CSS (`flex-direction`, `align-items`,… |
| [`extendCss`](#extendcss-function) | function | Read a CSS definition, for use inside a `css` template. |
| [`stripUnit`](#stripunit-function) | function | Strip the unit suffix from a CSS value and return the numeric part (`"16px"` → `16`, `"1.5rem"` → `1.5`). |
| [`value`](#value-function) | function | Convert ONE numeric/string CSS value to its final unit string. |
| [`themeToCssVars`](#themetocssvars-function) | function | Autogenerate CSS custom properties from a plain theme JSON. |
| [`resolveCssVarReferences`](#resolvecssvarreferences-function) | function | Resolve `var(--…)` references in a string back to their raw emitted values using a `themeToCssVars` registry — for… |
| [`values`](#values-function) | function | Companion to `value()` for a mobile-first FALLBACK CHAIN: picks the first non-nullish entry in `inputs` (left to right)… |
| [`cpseRewrite / cpseVarName / extractStyleVar`](#cpserewrite-cpsevarname-extractstylevar-function) | function | The Custom-Property Style Extraction (CPSE) primitives — the machinery behind `styleExtraction: true` / `cpseStyled`. |
| [`cpseStyled`](#cpsestyled-function) | function | The complete, opt-in CPSE-backed styled primitive — pass a `styles` prop (static object, or `() => object` for… |

## API

### `enrichTheme` `function`

```ts
enrichTheme<T extends PyreonTheme>(theme: T): T & { __PYREON__: { sortedBreakpoints; media } }
```

Add a `__PYREON__` block to a theme: the names of its `breakpoints`, sorted, and one media-query helper for each, computed with its `rootSize` (16 without one). `<PyreonUI>` does this for the theme you give it, so an app rarely calls it. It adds no colors, spacing or breakpoints: a theme without `breakpoints` stays without, and the default set (`breakpoints`) is used where a value is given per breakpoint. The same theme object always gives the same result, and an enriched theme gives itself.

**Example**

```tsx
import { enrichTheme } from "@pyreon/unistyle"

const theme = enrichTheme({
  rootSize: 16,
  breakpoints: { phone: 0, desk: 800 },
  colors: { primary: "#3b82f6" },
})

theme.__PYREON__.sortedBreakpoints // ["phone", "desk"]
theme.__PYREON__.media.desk        // the helper for @media (min-width: 50em)
```

**Common mistakes**

- Expecting it to fill in a theme — it adds no colors, spacing or breakpoints. For the default breakpoints in your own theme object, spread them: `{ ...breakpoints, colors }`
- Mutating the theme after passing it to `PyreonUI` — the styler resolver caches off the theme identity; give it a new object to swap the theme

**See also:** `breakpoints` · `createMediaQueries`

---

### `breakpoints` `constant`

```ts
const breakpoints: { rootSize: number; breakpoints: Record<string, number> }
```

The default breakpoint configuration — a constant `{ rootSize, breakpoints }` object, NOT a function. `breakpoints.breakpoints` is the min-width map keyed by name (`xs` 0, `sm` 576, `md` 768, `lg` 992, `xl` 1200, `xxl` 1440) and `breakpoints.rootSize` is 16. A value per breakpoint is read with this set when the theme has no `breakpoints`. Spread it into a theme (`{ ...breakpoints, colors }`) to say that you want these, or use it to seed `createMediaQueries`.

**Example**

```tsx
import { breakpoints } from '@pyreon/unistyle'

breakpoints.breakpoints // { xs: 0, sm: 576, md: 768, lg: 992, xl: 1200, xxl: 1440 }
breakpoints.rootSize    // 16
```

**See also:** `enrichTheme` · `createMediaQueries`

---

### `createMediaQueries` `function`

```ts
createMediaQueries(options: { breakpoints: Record<string, number>; rootSize?: number; css: CssFn }): Record<string, (strings: TemplateStringsArray, ...values: unknown[]) => string>
```

Build a record of media-query tagged-templates keyed by breakpoint name from a `{ breakpoints, rootSize, css }` options bag (NOT a bare breakpoints argument). Each value is a FUNCTION — a `css` tagged-template that wraps the interpolated CSS in that breakpoint `@media (min-width)` block (the `0` breakpoint passes through unwrapped). Widths convert to `em` via `rootSize` (default 16). Used internally by `enrichTheme()` (stored on `theme.__PYREON__.media`); call directly when composing custom CSS-in-JS rules outside the responsive-prop pipeline.

**Example**

```tsx
import { createMediaQueries, breakpoints } from '@pyreon/unistyle'
import { config } from '@pyreon/ui-core'

const queries = createMediaQueries({
  breakpoints: breakpoints.breakpoints,
  rootSize: breakpoints.rootSize,
  css: config.css,
})
// each value is a tagged-template that wraps CSS in that breakpoint @media block:
// queries.sm`color: red` → '@media only screen and (min-width: 36em) { color: red }'
```

**See also:** `breakpoints` · `makeItResponsive`

---

### `makeItResponsive` `function`

```ts
makeItResponsive(options: { css: CssFn; styles: MakeItResponsiveStyles; theme?: object; key?: string; normalize?: boolean }): (props) => CSSResult | string
```

Build a styled-component interpolation from a `styles` callback. This is NOT a value resolver — it returns a FUNCTION that, given component props, reads the theme (via `key` or `props.theme`) and emits the mobile-first `@media` cascade. The `styles` callback (a `MakeItResponsiveStyles`) receives the resolved per-breakpoint `{ theme, css, rootSize }` and returns the CSS for that breakpoint; when the theme carries responsive per-breakpoint values, makeItResponsive normalizes then transforms then optimizes them into `@media (min-width)` blocks (mobile-first). A breakpoint writes only what changes, and what a change resets: with a new `background`, the same `background-size` is written again. CSS with a function inside (`${(p) => p.theme.color}`) is written in full for every breakpoint, because its text is only known with the props of the element. `key` scopes which prop bag holds the theme; `normalize` toggles the breakpoint normalization; pass the `css` tag from `@pyreon/ui-core` `config`. Drop the returned interpolation into a styled template literal.

**Example**

```tsx
import { makeItResponsive } from '@pyreon/unistyle'
import type { MakeItResponsiveStyles } from '@pyreon/unistyle'
import { config } from '@pyreon/ui-core'

const { css } = config

// The `styles` callback receives the resolved per-breakpoint theme (typed via
// the generic). makeItResponsive returns a styled-component interpolation.
const styles: MakeItResponsiveStyles<{ padding?: string }> = ({ theme: t, css: cssFn }) =>
  cssFn`padding: ${t.padding};`

const responsive = makeItResponsive({ key: '$box', css, styles, normalize: true })
// styled('div')`${responsive}` — reads the component theme prop, emits @media queries
```

**Common mistakes**

- Passing `{ value, property }` — makeItResponsive is a styled-component interpolation factory, not a value resolver; provide a `styles` callback plus the `css` tag from `@pyreon/ui-core` config
- Leaving `breakpoints` out of the theme when your app has its own screen sizes — a value per breakpoint is then read with the default set (xs 0, sm 576, md 768, lg 992, xl 1200, xxl 1440), and a warning in development says so
- Expecting a `null` slot in a mobile-first array to fill from the LAST element — a `null`/`undefined` slot is a SKIP that inherits the PREVIOUS breakpoint (`["red", null, "blue"]` = xs red, sm inherits red, md blue), identical to a breakpoint object with a missing key

**See also:** `createMediaQueries` · `styles`

---

### `styles` `function`

```ts
styles(options: { theme: InnerTheme; css: CssFn; rootSize?: number; globalTheme?: object }): CSSResult
```

Generate the CSS for a flat theme object, resolved from a `{ theme, css }` options bag (NOT a bare theme argument). Returns the `css`-tagged result. Every CSS property that more than one browser or the CSS types know has a camelCase key (`scrollMarginTop`, `maskImage`, `strokeWidth`), next to the short forms (`paddingX`, `size`, `borderTopRadius`). A key with a hyphen is a CSS name already and is written as it is, with the value as given: a CSS variable (`"--gap": "8px"`) or a vendor property (`"-webkit-line-clamp": 3`) or a newer one (`"row-rule": "1px solid"`). A plain number on a length becomes rem (px for the width of a border, an outline or a column rule). Declarations come out in the order of the keys, so the later key wins, as in a stylesheet. Among the keys of one box the side wins in any order: `{ borderTopWidth: 0, borderWidth: 1 }` has no line on top, as with `paddingTop` and `padding` (since 0.63). Used to produce the declarations that back every styled component. Most consumers do not call this directly.

**Example**

```tsx
import { styles } from '@pyreon/unistyle'
import { config } from '@pyreon/ui-core'

const { css } = config
const rules = styles({ theme: { '--gap': '8px', padding: 'var(--gap)', color: '#222' }, css })
// → padding: var(--gap); color: #222; --gap: 8px;
```

**Common mistakes**

- Giving a CSS variable a plain number and expecting a length — `"--gap": 8` writes `--gap: 8`, because a variable can hold a plain number; write `"8px"`
- Misspelling a key — nothing is written for a key that is no CSS property, and `ITheme` refuses it
- Writing the side at the end (`borderWidthTop`, `borderRadiusTopLeft`) — since 0.63 the key is `borderTopWidth` / `borderTopLeftRadius`; the old name draws nothing, is a type error, and is named in the console in development

**See also:** `enrichTheme` · `extendCss`

---

### `alignContent` `function`

```ts
alignContent(options: { alignX?: AlignContentAlignXKeys; alignY?: AlignContentAlignYKeys; direction?: AlignContentDirectionKeys }): string | null
```

Resolve `direction` / `alignX` / `alignY` shorthand to the matching flex CSS (`flex-direction`, `align-items`, `justify-content`). The Element / Row / Column primitives use this internally — it is exposed for custom layout components that want the same alignment semantics. `direction` is one of `inline` / `reverseInline` / `rows` / `reverseRows` (`inline` maps to `row`, `rows` to `column`; the `inline` variants swap which axis alignX / alignY drive). Returns `null` when any of the three inputs is missing.

**Example**

```tsx
import { alignContent } from '@pyreon/unistyle'

alignContent({ direction: 'rows', alignX: 'center', alignY: 'top' })
// → 'flex-direction: column; align-items: center; justify-content: flex-start;'

alignContent({ direction: 'inline', alignX: 'spaceBetween', alignY: 'center' })
// → 'flex-direction: row; align-items: center; justify-content: space-between;'
```

**See also:** `makeItResponsive`

---

### `extendCss` `function`

```ts
extendCss(styles: ((css: CssFn) => string | CSSResult) | string | null | undefined): string | CSSResult
```

Read a CSS definition, for use inside a `css` template. Takes a SINGLE argument that is either a css-callback (called with the `css` tag of `@pyreon/ui-core` `config`, its result returned, so a function inside is called with the props of the element), a raw CSS string (returned as-is), or `null` / `undefined` (returns an empty string). Used by rocketstyle dimension chains + the elements / coolgrid styled helpers to inline a component `extraStyles` / `extendCss` prop. NOT an object deep-merge — it takes ONE argument and never layers a base with an override.

**Example**

```tsx
import { extendCss } from '@pyreon/unistyle'

extendCss('color: red;')                    // → 'color: red;'  (string returned as-is)
extendCss((css) => css`color: ${'red'};`)   // → a css result: color: red;
extendCss(undefined)                         // → ''             (nullish → empty string)
```

**See also:** `styles`

---

### `stripUnit` `function`

```ts
stripUnit(value: string | number, unitReturn?: boolean): number | string | [number | string, string | undefined]
```

Strip the unit suffix from a CSS value and return the numeric part (`"16px"` → `16`, `"1.5rem"` → `1.5`). A number passes through unchanged, and a string that is NOT a `<number><unit>` shape (e.g. `"calc(…)"`, `"auto"`) is returned verbatim. Pass `unitReturn: true` to get the `[value, unit]` tuple instead (`"24px"` → `[24, "px"]`; an unmatched string → `[value, undefined]`). Useful for arithmetic on theme values declared as strings without hand-parsing.

**Example**

```tsx
import { stripUnit } from '@pyreon/unistyle'

stripUnit('16px')       // → 16
stripUnit('1.5rem')     // → 1.5
stripUnit(16)           // → 16
stripUnit('24px', true) // → [24, 'px']
stripUnit('auto', true) // → ['auto', undefined]
```

**See also:** `value` · `values`

---

### `value` `function`

```ts
value(input: string | number | null | undefined, rootSize?: number, outputUnit?: 'rem' | 'px' | '%' | 'em' | 'vh' | 'vw' | string): string | number | null
```

Convert ONE numeric/string CSS value to its final unit string. A unitless number is divided by `rootSize` (default 16) and emitted in `outputUnit` (default `rem`): `value(16)` → `"1rem"`, `value(24)` → `"1.5rem"`, `value(8)` → `"0.5rem"`. `0` always stays unitless (`0`). A `px` string is converted to rem (`value("16px")` → `"1rem"`); any other-unit string (`"2em"`, `"50%"`) and any non-numeric string (`"calc(100% - 8px)"`, `"var(--x)"`, `"auto"`) pass through verbatim — this passthrough is what lets `themeToCssVars` var leaves flow untouched. `null`/`undefined`/`""` return `null`. `outputUnit: "em"` divides by `rootSize` too. Any other `outputUnit` is written behind the number as it is: `value(16, 16, "px")` → `"16px"`, `value(50, 16, "%")` → `"50%"`. The companion `values()` picks the first non-nullish item then applies the same conversion. NOTE: the second parameter is `rootSize` (the px→rem divisor), NOT a fallback.

**Example**

```tsx
import { value } from '@pyreon/unistyle'

value(16)            // → '1rem'   (16 / rootSize 16)
value(24)            // → '1.5rem'
value(0)             // → 0        (always unitless)
value('16px')        // → '1rem'   (px → rem)
value('2em')         // → '2em'    (other units pass through)
value('calc(100% - 8px)') // → 'calc(100% - 8px)'  (verbatim passthrough)
value(16, 16, 'px')  // → '16px'   (outputUnit override)
value(50, 16, '%')   // → '50%'
```

**See also:** `stripUnit` · `values`

---

### `themeToCssVars` `function`

```ts
themeToCssVars(theme: object, options?: { prefix?: string; exclude?: readonly string[]; units?: Record<string, CssVarsUnitPolicy>; rootSize?: number }): { vars, css, registry }
```

Autogenerate CSS custom properties from a plain theme JSON. Returns `vars` (same-shape tree with every eligible leaf replaced by a `var(--px-…)` reference string — plain strings, so they flow through the entire unistyle value pipeline untouched), `css` (a ready-to-inject `:root { … }` block), and `registry` (`varName → emitted value` for consumers that cannot evaluate `var()`, e.g. document export). Units are baked at EMISSION using the same `value()` conversion the pipeline applies today: `spacing.small: 8` emits `--px-spacing-small: 0.5rem`, so themes stay authored in pixels. Conventional length keys (`spacing`/`fontSize`/`headingSize`/`elementSize`/`borderRadius` → rem, `borderWidth` → px) convert by default; everything else emits verbatim so unitless scales (`lineHeight`, `ratio`, `zIndex`) keep working in `calc()` multiplication. Pure + WeakMap-cached per theme identity — repeated calls return the SAME result object.

**Example**

```tsx
import { themeToCssVars } from '@pyreon/unistyle'

const theme = { rootSize: 16, spacing: { small: 8 }, ratio: { medium: 1.5 } }
const { vars, css, registry } = themeToCssVars(theme)

vars.spacing.small               // 'var(--px-spacing-small)'
css                              // ':root {\n  --px-spacing-small: 0.5rem;\n  --px-ratio-medium: 1.5;\n}'
registry.get('--px-spacing-small') // '0.5rem'

// proportional sizing is native CSS — no extra machinery:
const width = `calc(${vars.spacing.small} * ${vars.ratio.medium})`
// custom scales opt into conversion per top-level key:
themeToCssVars(theme, { units: { mySizes: 'rem' } })
```

**Common mistakes**

- Doing JS arithmetic on a var leaf (`vars.spacing.small * 2` → NaN) — compose with native CSS calc instead: `` `calc(${vars.spacing.small} * 2)` ``
- Expecting `breakpoints` / `rootSize` to be tokenized — they are excluded by design (`@media` queries cannot read `var()`); JS consumes them at build/render time
- Pointing a `backgroundImage` var leaf at a bare path — `backgroundImage` passes `var()` through verbatim (CSS cannot resolve `var()` inside `url(…)`), so the variable must hold a complete image such as `url(/a.png)` or a gradient
- Forgetting to inject `css` — the function is pure; nothing lands on the page until the `:root` block reaches a style sink (`<style>` tag, `sheet.injectRules`, `createGlobalStyle`)
- Re-creating the theme object per render — results are WeakMap-cached by theme IDENTITY; a fresh object every call re-walks the tree and defeats downstream identity-keyed caches
- Assuming a custom top-level key converts to rem — only the conventional length keys convert by default; declare `units: { myScale: "rem" }` for custom scales

**See also:** `enrichTheme` · `value`

---

### `resolveCssVarReferences` `function`

```ts
resolveCssVarReferences<T>(input: T, registry: ReadonlyMap<string, string>): T
```

Resolve `var(--…)` references in a string back to their raw emitted values using a `themeToCssVars` registry — for consumers that cannot evaluate CSS custom properties (document export to PDF/DOCX/email, devtools, non-CSS render targets). Inline fallbacks (`var(--x, 1rem)`) apply when the name is unknown; unresolvable references stay verbatim; non-strings pass through untouched. `calc()` expressions are inlined, NOT evaluated.

**Example**

```tsx
import { resolveCssVarReferences, themeToCssVars } from '@pyreon/unistyle'

const { registry } = themeToCssVars(theme)
resolveCssVarReferences('var(--px-spacing-small)', registry)           // '0.5rem'
resolveCssVarReferences('calc(var(--px-spacing-small) * 2)', registry) // 'calc(0.5rem * 2)'
resolveCssVarReferences('var(--px-missing, 1rem)', registry)           // '1rem'
```

**Common mistakes**

- Expecting calc() to be EVALUATED — only the var() references inside are inlined; a non-CSS target needing one number must evaluate the calc itself or avoid calc-composed values
- Passing a registry from a DIFFERENT theme identity — registries are per themeToCssVars(theme) result; mixed registries resolve to wrong values

**See also:** `themeToCssVars`

---

### `values` `function`

```ts
values(inputs: Array<string | number | null | undefined>, rootSize?: number, outputUnit?: string): string | number | null
```

Companion to `value()` for a mobile-first FALLBACK CHAIN: picks the first non-nullish entry in `inputs` (left to right) and runs it through the same `value()` conversion. Built for a responsive-prop shape where a smaller breakpoint may be unset and should fall back to a larger one's already-resolved raw value, without the caller hand-writing the `??` chain.

**Example**

```tsx
import { values } from '@pyreon/unistyle'

values([undefined, 24, 16])   // → '1.5rem' (first defined: 24 → converted)
values([null, null, 8])       // → '0.5rem'
```

**Common mistakes**

- Confusing this with `value()` (singular) — `value` converts ONE input; `values` selects the first defined item from a LIST, then converts it

**See also:** `value` · `stripUnit`

---

### `cpseRewrite / cpseVarName / extractStyleVar` `function`

```ts
extractStyleVar(property, rawValue, rootSize?) → { rule, varName, varValue } · cpseVarName(property, breakpoint?) → string · cpseRewrite(frag, varsOut, breakpoint?) → string
```

The Custom-Property Style Extraction (CPSE) primitives — the machinery behind `styleExtraction: true` / `cpseStyled`. The thesis: decouple a style rule's IDENTITY from its VALUE. Instead of baking a value into the rule (`gap: 2.25rem` — a new rule + resolve per distinct value, cost O(distinct values)), emit a value-AGNOSTIC rule that reads a custom property (`gap: var(--u-<hash>)` — resolved ONCE per component definition) and deliver the value per-instance as an inline `style="--u-<hash>: 2.25rem"` — cost O(component definitions), and a signal-driven value updates for free (write the inline custom property, no re-resolve). `extractStyleVar` extracts ONE declaration; `cpseVarName` derives the stable hashed var name for a property (+ optional breakpoint suffix); `cpseRewrite` rewrites every FLAT `prop: value;` declaration in an already-resolved CSS fragment to its var form — a fragment with any structure (selectors, nesting, `@media`, `url(...)`) passes through UNCHANGED (conservative: correct-but-unextracted beats wrong).

**Example**

```tsx
import { extractStyleVar, cpseVarName, cpseRewrite } from '@pyreon/unistyle'

extractStyleVar('gap', 36)
// → { rule: 'gap:var(--u-1n2k4)', varName: '--u-1n2k4', varValue: '2.25rem' }

cpseVarName('gap')            // '--u-1n2k4' — stable, shared across instances
cpseVarName('gap', 'sm')      // '--u-1n2k4-sm' — per-breakpoint suffix

const vars = {}
cpseRewrite('gap: 2.25rem; margin: 1rem 2rem;', vars)
// → 'gap:var(--u-1n2k4);margin:var(--u-8f3a1);'
// vars → { '--u-1n2k4': '2.25rem', '--u-8f3a1': '1rem 2rem' }
```

**Common mistakes**

- Calling these directly to style a component — reach for `cpseStyled(tag)` (the complete, opt-in vehicle) or `<PyreonUI>` `init({ styleExtraction: true })` instead; these are the low-level primitives they're built on
- Expecting `cpseRewrite` to extract a declaration inside a selector / `@media` block / `extendCss` fragment — anything with structure (`{`, `}`, `&`, `@`, `url(`) is returned VERBATIM by design, since a flat-declaration rewrite would corrupt it
- Reusing a `varsOut` object across unrelated fragments without clearing it — `cpseRewrite` only ADDS keys, so a stale entry from a previous call can silently linger

**See also:** `cpseStyled` · `themeToCssVars`

---

### `cpseStyled` `function`

```ts
cpseStyled(tag: string): ComponentFn<{ styles?, rootSize?, breakpoints?, class?, ref?, children? }>
```

The complete, opt-in CPSE-backed styled primitive — pass a `styles` prop (static object, or `() => object` for signal-driven dynamic values) instead of a template literal. Per-definition, styling cost is FLAT in style-VALUE cardinality: the emitted class depends only on the declaration SHAPE (which properties, at which breakpoints), so N instances with N distinct values share ONE class — the values themselves travel as per-instance inline custom properties. Supports responsive values as a mobile-first array (`padding={[8, 16]}`) or a breakpoint object (`padding={{ sm: 16 }}`), each breakpoint emitting its own suffixed var wrapped in a `@media` block. A dynamic (function) `styles` prop updates the inline vars via a `renderEffect`; the class changes only with the shape, for example when a side comes or goes (since 0.63), or with a value that is written as it is, such as `var(--x)`.

**Example**

```tsx
import { cpseStyled } from '@pyreon/unistyle'

const Box = cpseStyled('div')

<Box styles={{ gap: 24, padding: [8, 16] }} />
// one shared class; gap/padding delivered as inline custom properties

<Box styles={() => ({ gap: signal() })} />  // dynamic — updates the inline var only
```

**Common mistakes**

- Expecting `styles` to accept the same shorthand as a `styled` template literal — it takes property keys (`paddingX`, `scrollMarginTop`, `"--gap"`) in a flat object, not arbitrary CSS text
- Mounting many DIFFERENT shapes (different property SETS) expecting the flat-cost guarantee — the win is per-SHAPE; a component whose author varies which properties are set per instance still writes one class per distinct shape

**See also:** `cpseRewrite / cpseVarName / extractStyleVar`

---

## Package-level notes

> **Single source for responsive semantics:** Every visual package (`elements`, `rocketstyle`, `coolgrid`, `kinetic`) reads breakpoints / spacing / unit conventions from this package. Override defaults via `enrichTheme()` once at the app root rather than per-component.

> **CSS property naming:** Keys are the CSS names in camel case, and the side stands where CSS puts it: `borderTopWidth`, `borderTopLeftRadius`. The short forms follow: `borderXWidth` for left and right, `borderTopRadius` for the two corners on top. Since 0.63; `pyreon upgrade` renames the older `borderWidthTop`, `borderRadiusTopLeft` and `borderWidthX`.

> **No provider here — use PyreonUI:** Unistyle has no provider component. `<PyreonUI theme={theme}>` from `@pyreon/ui-core` enriches the theme through unistyle (registered at module load) and provides it to styler, ui-core and the mode context. The `context` export is a re-export of `@pyreon/ui-core`'s internal context.

> **Responsive-pipeline internals (normalizeTheme / sortBreakpoints / transformTheme):** These three are re-exported for advanced consumers but are the internal steps `makeItResponsive()` already runs for you: `sortBreakpoints` orders breakpoint keys by their min-width, `normalizeTheme` expands a mobile-first array/breakpoint-object value into a per-breakpoint map (carrying forward the "null slot inherits the previous breakpoint" rule), `transformTheme` maps a normalized per-breakpoint theme through a `styles`-shaped callback. Reach for `makeItResponsive()` first; use these directly only when building a custom responsive pipeline outside the styled-component path.
