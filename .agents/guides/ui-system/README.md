# Pyreon UI System

The design system of pyreon.dev itself (`docs/src/`: tokens, kit layers, conventions, the design ratchets and the visual sweep) is in [`site-design-system.md`](site-design-system.md).

## Packages

| Package | Description |
| --- | --- |
| `@pyreon/ui-core` | Config engine, `init()`, `<PyreonUI>`, utilities, HTML tags, theme-reader hooks (`useThemeValue`, `useRootSize`, `useSpacing`) |
| `@pyreon/styler` | CSS-in-JS: `styled()`, `css`, `keyframes`, theming |
| `@pyreon/unistyle` | Responsive breakpoints, CSS property mappings, units, theme engine |
| `@pyreon/elements` | `Element`, `Text`, `List`, `Overlay`, `Portal` |
| `@pyreon/attrs` | Chainable HOC factory (`.attrs()`, `.config()`, `.statics()`, `.compose()`) |
| `@pyreon/rocketstyle` | Multi-dimensional styling (states, sizes, variants, themes, dark mode) |
| `@pyreon/coolgrid` | 12-column responsive grid (`Container`, `Row`, `Col`) |
| `@pyreon/kinetic` | CSS-transition animations (`Transition`, `Stagger`, `Collapse`) |
| `@pyreon/kinetic-presets` | 120+ animation presets |
| `@pyreon/connector-document` | Bridge between ui-system components and `@pyreon/document` |
| `@pyreon/document-primitives` | Rocketstyle document components that render in the browser and export |

Component libraries in `packages/ui/` (private):

| Package | Description |
| --- | --- |
| `@pyreon/ui-theme` | Default theme plus rocketstyle `ThemeDefault` / `StylesDefault` augmentation |
| `@pyreon/ui-components` | Rocketstyle components, grouped by category |
| `@pyreon/ui-primitives` | Headless behaviour primitives (`ComboboxBase`, `CalendarBase`, …) with WAI-ARIA keyboard navigation and string aria-state |

## @pyreon/styler

- `styled('div')` → `ComponentFn`; `css` → lazy `CSSResult`; `keyframes` → animation name; `createGlobalStyle` / `createSheet()`.
- `ThemeContext` is reactive (`createReactiveContext<Theme>`). `useTheme()` returns a snapshot; `useThemeAccessor()` returns `() => Theme` for use in effects. A whole-theme swap gives rocketstyle components (and any `styled()` one that gets an accessor as `$rocketstyle` / `$element`) a new class without remounting; a plain `styled()` component resolves its CSS once, when it mounts.
- One singleton `StyleSheet` (FNV-1a hashing, dedup, SSR). A class is hashed from `ruleKey`: the CSS text and the layer that was asked for (also where the browser has no `@layer`, so server and client agree). Whatever else would change the emitted rule belongs in that key. The sheet is bounded (`maxCacheSize`, default 10,000) and evicts its oldest unused rules: never a class an element in the document carries (the client pass runs in a microtask so a render's elements are attached first), never `@keyframes` or a static global, never a mounted dynamic global (`sheet.retain`). Every cache above the sheet that returns a class name without `insert()` checks `sheet.isLive(name)` first and re-inserts on a miss. CSS whose variants depend on the visitors goes through `sheet.hold(css)`, not `insert`: the rule ends with its last `release` in the browser (in a microtask, and only when no element has the class), and lives only in the request's buffer on the server. Its classes (`pyr-_…`) are in no cache above the sheet, so dropping one does not touch `isLive`.
- **`styled(Base)` over a `styled()` component is one component with a class for each level** (`Chain` in `styled.tsx`). `insertLevels` hashes the class of a level from its CSS and the class of the level below, so its rule is always written after the one it restyles, and a global style written between the two keeps its place. The element has the class of `Base` itself, never a copy of its CSS: `& + &` and `& &` in `Base` go on matching. Dynamic if one level is, the class cache records the reads of all of them, and CPSE is off for two or more levels (one variable per property and element). The chains are in a `WeakMap` keyed by the component, not in a property: a wrapper that copies statics (`attrs`, `rocketstyle`, a user's HOC) must not look like a styled component.
- **The sheet drops the rules of a level and of those above it together** (`evictNow`), because a rule that is written again stands at the end. `cache` holds the class below for each class. So the last class of an element answers for all of them (`isLive`), and the caches above the sheet need no knowledge of the levels. A rule of the server's page that no component has asked for yet has no known level: it goes with the first batch unless an element has its class.
- **Rule order is part of the contract**: with a plain function, `attrs` or `rocketstyle` between two styled components, or a global style, the later rule wins. The client writes a static rule when the component is defined; the server sends a request's static rules by that same definition order (`markUsed(key, order)`), then the dynamic ones in render order. A definition gives its place also to a rule that an earlier request wrote (`pushSSR` without `use`). A static `createGlobalStyle` has its place in the same count (`nextDefinition`). On hydration the client takes the server's rules over as they are, so nothing repairs a wrong order later.
- `DynamicStyled` has two class caches with one contract (`ClassEntry` in `styled.tsx`): rocketstyle components key `$rocketstyle` → `$rocketstate`; the elements layer keys theme → `$element` (or `$text`) bundle (Wrapper/Text CSS reads `rootSize` and breakpoints, so a theme swap or a second server tenant never reuses another theme's class). Under each key sit up to 16 variants, one per set of values of every prop the styles read on the miss that filled it, recorded through a Proxy (`get`, `in`, `getOwnPropertyDescriptor`): primitives by value, objects by identity through a `WeakRef`, functions by presence, an absent prop as absent. Keyed on the two objects alone, every instance with the same key got the first instance's class (`onClick`/`href` decide `cursor: pointer`), so SSG pages and hydrated islands disagreed (#4434). Only cached while no `$element`/`$text` accessor is reactive.
- **Never enumerate props on the resolve path.** Styles that run `ownKeys` on the props (`({ theme, ...rest })`, `Object.keys(props)`, `{ ...props }`) may depend on any prop, so their class is never cached. `makeItResponsive` used to rest-spread its props, which turned the cache off for every `el`/`txt`-based component (7 resolves per warm `Box` mount). Locked by `ui/components/src/tests/warm-mount-class-cache.test.ts` (0 resolves over 10 warm mounts of a dozen shipped components). Coolgrid's `makeGridResponsive` still spreads props when the theme has no breakpoints; harmless today because coolgrid's styled components carry `$coolgrid`, which neither cache keys on.
- Known limits: a FUNCTION prop is keyed by presence, so styles that call one to compute CSS get the first instance's result (pinned in `class-cache-prop-reads.test.tsx`); and a prop the styles read is NOT reactive after mount (only the four accessor axes and the theme are tracked), so `columns={() => n()}` keeps its first class. For a value that changes, use a `.multiple()` modifier or the elements `css` escape hatch, which is reactive.
- **An interpolated value stays in the CSS rule of its component** (`styler/src/split-at-rules.ts`). `closeCSS` returns a text that ends inside the block it is written into, so `.pyr-x{…}` ends where the sheet ends it, in a server's `<style>` too. What is open at the end is closed; `!!` stands where the text would end the rule (a `}` that closes nothing, a quote without its pair) or where browsers read it differently. `!!` is invalid in a declaration, a selector and a query, so the browser drops exactly that one. Keep that shape: write something every browser rejects, never cut text out by guessing where a declaration ends. `scan` is the only reader of CSS text: one token regex after CSS Syntax 3 that takes the longest name first, so `url(` is a raw token only at the start of a name. Two rules for changing it: no alternative may need to backtrack over an escape (exponential time), and reading a written text again must not change it. The guarantee is in the sheet, not in `resolve`, so it covers callers of `sheet.insert` such as unistyle's CPSE component; it costs one scan per distinct text. `insertGlobal` closes its text as a whole, but a value in global CSS has no rule of its own. Locks: `value-stays-in-rule{,.browser}.test.ts` (Chromium: the server's text and the client's inserted rules are the same list).
- `innerRef` is an alias of `ref` on `styled()` components.
- **The class has one merge, `mergeClass` in `forward.ts`**, reached through `buildProps` (also from `cpseStyled`): the current generated class, then the user's value read with core's `cx`. The class getter asks for both each time; keeping the first generated class brought it back later (#5430).
- **A changed generated class is swapped on the element, not bound.** `DynamicStyled` has one effect that calls `swapClass` through the `ref`: only the generated name is replaced, so classes that other code added (kinetic, `classList.add`) stay. A class binding rewrites the whole attribute, so it must not follow the generated class: the getter reads it untracked. That needs `class` and `ref` on the same element. A tag, a component with the static `passesClass: true` (`Element`, `Text`, `List`) and a styled one of those promise it, and with no live class of the caller they get the class as text (no getter, no binding; locked by `class-binding-count.test.ts`). Any other target gets a getter, and when the swap did not find the class, the `missed` signal makes the bindings that read it run again. Set `passesClass` only on a component that hands on `class` and `ref` unchanged to one tag.
- On the server `DynamicStyled` (`IS_SERVER`) skips its reactive `computed`/`renderEffect` setup and emits the same class name.
- The dev validator in `sheet.ts` flags `NaN` and malformed `var()` values in inserted CSS.
- Layer order `LAYER_ORDER` = `elements, rocketstyle, instance`, emitted once per sheet (client `mount()`, SSR `getStyleTag` / `getStyles` / the streaming flush). A NAMED `@layer x { … }` block inside a component's CSS is hoisted by `splitAtRules` to the TOP-LEVEL layer `x` under the same class (not a sublayer of the component's own `layer`); elements uses it to put the `css` escape hatch in `instance` (#4354). The docs site's `index.html` repeats the order with its own `docs` and `site` layers around it.

## @pyreon/unistyle

- A style value is a single value, a mobile-first array `[xs, sm, md, lg]`, or a breakpoint object. Every CSS property has a camelCase key, plus short forms (`paddingX`, `size`); a key with a hyphen (`'--gap'`, `'-webkit-line-clamp'`) is written as it is. The declarations come out in `propertyMap` order, where a shorthand stands before everything it resets (`css-coverage.browser.test.tsx` asks Chromium).
- Only an ARRAY or a PLAIN object is a responsive value (`responsive/isBreakpointMap.ts`); any other object (a styler `CSSResult`) is a single value. Before, `normalizeTheme` / `transformTheme` walked a tagged `css` result's own keys as breakpoints, and an Element's `css` given a tagged-template result was silently dropped.
- A `null`/`undefined` array slot is skipped and inherits the previous breakpoint: `['red', null, 'blue']` = xs red, sm red, md blue. Arrays and breakpoint objects normalize identically; `0` and `false` are values, not gaps (`normalizeTheme.ts`).
- `@media (min-width)` blocks emit only deltas (`optimizeBreakpointDeltas`). An entry is left out only while it is in effect: written before, and nothing that can reset it written after. What can reset what is one rule, `canReset()` in `responsive/resets.ts`, compared with Chromium's own shorthands in `resets.browser.test.ts`; a wrong "yes" costs bytes, a wrong "no" loses a declaration. CSS with a function inside skips the delta step (`stringifyResult` returns `null`).
- `makeItResponsive` caches per `styles` callback and `normalize`, then per theme object.
- `themeToCssVars(theme, opts?)` (`cssVariables.ts`) turns a plain theme into `--px-*` custom properties and returns `{ vars, css, registry }`. Units are applied at emission (`spacing.small: 8` → `--px-spacing-small: 0.5rem`). Plain `var()`/`calc()` strings pass through unchanged. Pure, cached per theme object.
- Registers its theme engine (`enrichTheme`, `themeToCssVars`, `cpseRewrite`) into `ui-core` at load.
- `enrichTheme` is memoized on the raw theme's identity (WeakMap; also re-derives after `init({ css })`), and enriching an enriched theme returns it. Every style cache keys on the enriched object, so pass `<PyreonUI>` the SAME theme object across requests/remounts — a theme object built per request makes every cache below it miss once per request.

## @pyreon/rocketstyle

- `rocketstyle(component)`: dimensions `state` / `size` / `variant` / `theme` plus custom ones; light/dark via the `mode` from `<PyreonUI>`.
- `useBooleans: false` is the default: dimension props take strings (`state="primary"`). Opt in with `rocketstyle({ useBooleans: true })`.
- Per-definition caches, created once per component and shared via `WeakMap`: `_dimensionsCache`, `_reservedKeysCache`, `_omitSetCache`, `LocalThemeManager`, and `_rsMemo`. `_rsMemo` is a `WeakMap<theme, SizedMap>` keyed by mode, resolved dimension values and pseudo-state, capped at 128 entries per theme. It returns the same object identities on a hit so the styler class cache skips resolution. Apps need one shared `<PyreonUI>` for the memo to span instances.
- **One-off looks are `.multiple()` modifiers**: `Grid.multiple({ threeUp: { gridTemplateColumns: { md: 'repeat(3, minmax(0, 1fr))' } } })`, applied as `multiple="threeUp"` / `multiple={['threeUp', compact() && 'dense']}`. Falsy list entries are dropped in `calculateStylingAttrs` (the memo keys on the cleaned list). Theme layers (chained `.theme()`, then the active dimension slices in order) merge with `mergeTheme` (`utils/theme.ts`): a responsive value wins from its FIRST breakpoint up and keeps the earlier value below it; a single value replaces; without `theme.breakpoints` it is plain `merge`. A breakpoint map is a plain object whose keys are all breakpoint names and whose values are leaves, so `.sizes({ sm: {…}, md: {…} })` still merges per value. `getThemeByMode` keeps arrays arrays (it used to turn `[a, b]` into `{0: a, 1: b}`, which unistyle dropped). Dimension slice types (`DimensionStyle` in `types/dimensions.ts`) take the responsive forms and the pseudo groups, keys checked when `StylesDefault` is augmented.
- **Caller-chosen values are `.params()`**: `.params({ columns: (n: number) => ({ gridTemplateColumns: … }) })` adds a `columns` prop typed from the mapper's first parameter and widened to the responsive forms. `_resolveRsEntry` reads each param (tracked, so a signal-driven value swaps the class in place), appends its JSON to the memo key (equal values share the entry, the `$rocketstyle` identity and the class; distinct values are bounded by the 128-entry LRU), and `getParamsTheme` maps it: a responsive value breakpoint by breakpoint, params in declaration order, each slice's leaves placed at that breakpoint. Order in `getTheme`: base → state / size / variant → params → `multiple` → transform `modifiers`. Param names are omitted from the props passed on (no DOM attribute); a name equal to a dimension or pseudo prop throws in dev. `.attrs()` may set a param's default.
- Known gap (not fixed here, see #4661): the styler's tier-2 class cache keys on (`$rocketstyle`, `$rocketstate`) identity only, so a `.styles()` interpolation that reads any other prop (the `el` bases read `onClick` / `href` for `cursor: pointer`) gets the class of the first instance with the same resolved theme. Do not read props in `.styles()` to vary CSS per instance; use `.params()`.
- A chain without `.styles()` gets the default step (`utils/defaultStyles.ts`): the resolved theme, then each state group under its selector (`hover` → `:hover`, `readOnly` → `[readonly]`, `focus` → `:focus-visible`, `active` → `:active`, `disabled` → `:is(:disabled,[aria-disabled=true])`, in this order). A flag from a prop or a `consumer` writes the group under `&&` instead, `disabled` as a flag leaves out `hover` / `active` / `pressed`, and a `provider` leaves out the flags of its own events (`pseudo.given` has the others). The first `.styles()` replaces the whole step.
- `resolveModeVar(value, mode)` resolves a `mode(a, b)` variable pair to its raw value for non-CSS targets.

## @pyreon/kinetic

- `kinetic(component)` → `.preset()`, `.enter()`/`.enterTo()`, `.leave()`/`.leaveTo()`, `.collapse()`, `.stagger()`, `.group()`.
- **SSR:** `<Transition show={() => false}>` still renders its children, with the hidden-state classes inlined (`leaveTo`, else `enterFrom`). Content is structural, animation is visual; this keeps SSG scroll-reveal content in the HTML. Trade-off: an initially hidden transition with `unmount: true` is not removed from the DOM after a later leave.
- **`setTransition`** (`utils.ts`) re-applies `transition-delay` after assigning the `transition` shorthand, which otherwise resets the delay to `0s` and makes staggers animate all at once. The delay comes from a `--pyreon-kinetic-delay` custom property, which survives the shorthand and the reset at `entered`. happy-dom does not model the reset; the lock is `stagger-delay-preserved.browser.test.tsx`.
- **`nextFrame`** batches callbacks from the same burst into one shared double-rAF. A callback registered after the batch's outer frame opens a new batch. The batch is keyed to the `requestAnimationFrame` that scheduled it, so a swapped stub or polyfill cannot strand callbacks. Cancel removes one callback from its batch in any phase, without touching siblings. No-op when `requestAnimationFrame` is undefined.
- Kinetic is CSS-transition based: no springs, interruptible value animation, layout or gesture animation. Benchmark: `bun run bench` in the package (see `bench/README.md`).

## @pyreon/elements

- `Element`, `Text`, `List`, `Overlay`, `Portal`. `Portal` renders into a per-instance wrapper element inside `DOMLocation` (default `document.body`), so rendered DOM is one level deeper.
- **Layout is props, not theme CSS** (full contract in `.agents/rules/code-style.md`, "Layout in `.attrs()`"):
  - Simple elements read `contentDirection`, `contentAlignX`, `contentAlignY`. Bare `direction` / `alignX` / `alignY` are the slot axis of compound elements.
  - Alignment is axis-fixed: X is always horizontal; `block` means stretch.
  - `gap` renders CSS gap on the simple path and on the button/fieldset/legend flex-fix layer.
  - `block: true` for full-width elements and app roots; the default is shrink-wrapping `inline-flex`.
  - Theme-level flex overrides fight the wrapper's emitted CSS and never reach the flex-fix inner layer. Theme layout is correct only for `flexWrap`, CSS grid, and `display: 'block'` for text ellipsis.
- Simple-path fast path: without before/after content and on a non-fix tag, `Element` makes one styled invocation. `internElementBundle()` returns the same `$element` object for the same primitive tuple, so the class cache hits.
- **No styles through props.** A one-off look is a named `.multiple()` modifier on the rocketstyle component (see rocketstyle below); `css` (Element and Text, plus the slot `*Css` props) is only the escape hatch for a selector or an at-rule: a `css` tagged-template result or a `(css) => …` callback (no raw string type; a raw string that a cast lets through still renders, with a one-time dev warning). It renders into `@layer instance` via `helpers/instanceCss.ts`. Lint: `pyreon/prefer-style-modifier`, `pyreon/no-raw-css-string`, opt-in `pyreon/no-theme-props-in-style`.
- `Text` interns its `$text` bundle the same way (`internTextBundle`: one shared bundle without `css`, by identity for an object/function `css`, LRU by string), and the styler's `$element` class cache keys on `$text` when there is no `$element`, so warm Text mounts skip the CSS pipeline.

### Overlay

- Use `useOverlay` for tooltips, popovers and dropdowns; never reimplement positioning. It returns `{ triggerRef, contentRef, active, align, alignX, alignY, showContent, hideContent, setContentPosition, setupListeners, blocked, setBlocked, setUnblocked, Provider }`. There is no `isOpen`, `open`, `close`, `toggle` or `triggerProps`.
- Trigger and content render props receive a `ref` (`{ ref, active, showContent, hideContent }`, plus `align` / `alignX` / `alignY` for content). Attach it, or the hook cannot measure, position, detect outside clicks or manage focus.
- On close, focus returns to the trigger only when focus was inside the closing overlay (or was lost).
- `type: 'modal'` locks page scrolling only while OPEN (and `parentContainer` likewise for non-hover overlays), through `lockScroll()` from `@pyreon/core` — the one counter `@pyreon/hooks` `useScrollLock` shares. Released on close and on unmount; the last release restores the saved inline value (`Overlay-modal-scroll-lock.browser.test.tsx`).
- Content receives `align` / `alignX` / `alignY` as live reactive props, so a viewport-edge flip restyles it in place without a remount (`Overlay-content-reactive-align.browser.test.tsx`).
- Content hover listeners re-bind whenever `isContentLoaded` changes, so moving the pointer from trigger to content keeps a hover overlay open (`Overlay-hover-content.browser.test.tsx`).
- `OverlayProvider` coordination props (`blocked` / `setBlocked` / `setUnblocked`) are optional; the default context is a working no-op.
- A nested overlay holds at most ONE block on its parent while open, released on hide or when it unmounts open (`Overlay-nested-unmount-block.browser.test.tsx`).

### Props for content that is there already

A child or a slot can be an element that somebody else has made: a VNode of `h()`, a compiled item (`_tpl(…, 1)`, no props to change) or the HTML of the server. Give it props only through `@pyreon/ui-core/internal`: `renderChild(content, { attach, component, element })` for `children`, with `attach: withProps` for any props or `attach: withAttributes` for a ref and attributes (smaller: `Overlay` uses it). Both keep what the element sets itself, on the server and after hydration too. `renderPlain` is for a component that gives elements nothing (`List`); it must say so in development. A function without parameters among the children (`isBare`) is a value, because the compiler makes one of `{open() ? … : …}`: show it through `follow(content, put)`, never by a call or as a component of its own. `renderChild` does. Public `render()` is `withProps`.

### Content of a React or Preact app keeps its state

Those layers run the body of a component without `nativeCompat` again with each render of the app. What it hands down must be the same place then, or everything in it starts new: state, typed text, focus, effects.

- It puts its content into an element or a portal of its own (`Element`, `Text`, `Portal`, `Col`): mark it with `nativeCompat`. Run again, it would give the content in a new function.
- It only arranges its children (`List`, `Iterator`, `Util`): no mark, and each element it makes for an item has the key of that item.
- It is marked and gives the content props (`Overlay`): show it with `_slotInLayer` of `@pyreon/core/internal`.
- Signals that such a component makes in its body, as the hover flags of rocketstyle, come from `_lasting`.

A new component gets its row in `packages/ui/components/src/tests/state-in-compat-apps.test.ts`; the test fails without one.

## @pyreon/ui-core — `<PyreonUI>`

Single provider for theme, mode and config. Props: `theme`, `mode` (`"light" | "dark" | "system"`; `system` follows `prefers-color-scheme`), `inversed`. It provides core's color mode, so `useColorMode()` (`@pyreon/core`) is the one hook that reads it. `init()` configures custom environments. Theme enrichment comes from the engine unistyle registers.

### CSS-variables theming — `init({ cssVariables: true | { prefix, attribute } })`

Opt-in. With the flag off, output is identical to classic mode.

- `<PyreonUI>` tokenizes the enriched theme with `themeToCssVars`, writes the `:root` block into the sheet's ONE root-variables slot (`sheet.setRootVariables(css)`: replaced on every theme change, never appended; per request on the server; in an element of its own, marked `data-pyreon-vars`, ahead of every other rule, which the client takes over from the server's page: a `<style>`, or a `<link>` with `ssg.cssMode: 'asset'`), and provides a tree of `var()` leaves. Variable names depend only on the theme path, so two blocks would fight; never inject a changing block with the append-only `injectRules` (`css-variables-theme-swap.browser.test.tsx`).
- A light/dark flip is one `documentElement[data-theme]` write, with no re-resolution or class-name churn: under the flag rocketstyle's `_resolveRsEntry` does not read or key on the mode signal.
- Component-level `mode(a, b)` becomes a hashed, deduplicated var pair (`--px-m-<fnv1a>`). Theme authoring is unchanged.
- The root provider writes the mode attribute to `document.documentElement` and renders children unwrapped. Only nested or `inversed` providers render a `display: contents` wrapper: it carries the mode and a class with that layout and, for a theme of their own, its values (no inline style: a strict CSP blocks those in server HTML; all themes have the same variable names, so only the root may write `:root`). The class comes from `sheet.hold`, so equal themes share one rule, and it goes with the last wrapper. A portal leaves that wrapper, so the provider gives core's `Portal` a wrapper with the class in scope (`PortalWrapperContext`, `@pyreon/core/internal`). Lock: `css-variables-nested.browser.test.tsx`.
- `cssVariablesPrePaintScript({ attribute?, storageKey?, fallback? })` (from `@pyreon/ui-core`) builds the blocking `<head>` script that prevents a flash; zero's `colorModeScript` composes it.
- Document export resolves `mode(a, b)` vars via `resolveModeVar` and `extractDocNode({ theme?, mode? })` (`@pyreon/document-primitives`).
- `coreContext` exposes theme and mode through lazy getters; an eager object subscribes every theme reader to mode.
- Never do JS arithmetic on a `var()` value (`gap / 2` → `NaN`). Coolgrid detects vars with `isCssVarValue` and uses `calc()`.
- Code: `unistyle/src/cssVariables.ts`, `ui-core/src/{config.ts,PyreonUI.tsx}`, `rocketstyle/src/utils/theme.ts`, `styler/src/sheet.ts`.

## @pyreon/ui-components

- Three bases: `el` (Element, layout), `txt` (Text, typography), `list` (List, flowing content). `factory.ts` re-exports `el` / `txt` / `list` / `rs`.
- Text on a coloured fill reads the fill's `contrast` (`solidFill(t, tone)` in `bases/fragments.ts`: `base` / `contrast` / `hover`), never `light.base`: white on blue-500 is 3.68:1 and on the brand's ember 3.06:1. Glyphs on a fill read `contrast` too (Checkbox check mark / dash and a checked `CheckboxIndicator`: `primary.contrast`; Timeline check: `success.contrast`); the Switch thumb stays `light.base` because it travels between the off and on track (≥ 3.06:1 on both in the shipped themes). Text in a tone reads `tintText(t, m, tone)` = `m(text, textDark)`, form controls included (Chip, FieldError, Combobox selected option); the opacity steps (`[700]`, `[800]`) are not text colours. A hover fill is the solid `hover` key, not `[800]`, which composites lighter or darker with the page. Locked by `ui-theme`'s `tests/contrast.test.ts` (token pairs) and `text-on-fill-contrast.browser.test.tsx` (computed colours, both themes, both modes; glyphs on checked controls at 3:1, plus a pale-primary probe theme).
- A variant never hard-codes a tone. `rs` makes `variants` a transform dimension: the base `.theme()` and every `.states()` slice spread `toneKeys(t, m, tone)` (`neutralToneKeys` for `secondary`; `fieldKeys` / `fieldStatus` for text fields), and a variant is `toneVariant((tone) => ({ borderColor: tone.toneFill, color: tone.toneText }))` (`fieldVariant` for fields), which reads them from the accumulated theme. One definition per variant, in the state's hue (#4425). The variant reads the keys, not `m()`: mode-aware values travel through them, so there is one definition per tone (a `mode()` pair in a transform's result does resolve). Locked by `variant-follows-state.browser.test.tsx`.
- Layout in `.attrs()` (`tag`, `direction`, `alignX`, `alignY`, `gap`, `block`); CSS and pseudo-states in `.theme()` (`hover` / `focus` / `active` / `disabled` → `:hover` / `:focus-visible` / `:active` / `:disabled`).
- `:hover` styles are unconditional; only `cursor: pointer` depends on `onClick` / `href`.
- CSS property names follow unistyle: the group first in our own components (`borderWidthTop`).
- Theme augmentation lives in `@pyreon/ui-theme` (`ThemeDefault extends Theme`, `StylesDefault extends ITheme`). Apps must not re-augment.
- The theme's neutral palette (`color.system.light` / `dark` / `base`) is light-only. Form controls take neutrals from `tones(t, m)` / `fieldSurface` and status text from `tintText` in `factory.ts` (mode-aware via rocketstyle's `m(light, dark)`); `form-controls-contrast.browser.test.tsx` measures boundary ≥ 3:1 and text ≥ 4.5:1 for every form control in both modes. `tone[700]` (70% alpha) is not text-safe; use `tintText`. Every other component follows the same rule (#4340): opaque neutrals from `tones(t, m)`, the translucent `base[50]`–`base[300]` steps only as tints, dividers and hover fills, never as text. The `*-mode-contrast.browser.test.tsx` suites (shared measurement in `src/tests/mode-contrast.ts`) lock text, boundary and surface-follows-the-mode per component group. A `mode(light, dark)` value cannot be interpolated into an `extendCss` string: set a theme key and draw it in `.styles()` via `themeColor` (Timeline marker, Tree / Combobox selected row).
- Form controls take the page font from one rule: the `el` base's styles emit `&:where(button, input, select, textarea) { font-family: inherit }` when the component's theme sets no `fontFamily` (native controls do not inherit `font-family`; the UA gives them the system control font, #4426). Only those tags: a theme-level `fontFamily: 'inherit'` on every `el` put a font-family in `@layer rocketstyle` for Boxes too, which outranks a user `@layer utilities` declared before Pyreon's layers (`font-serif` on a Box stopped applying). A component's own `fontFamily` still wins; Kbd/Code are `txt`-based and stay monospace. Never add per-component `fontFamily: 'inherit'`. Locked by `control-font.browser.test.tsx` (controls inherit; Box takes a user-layer utility with the layer before or after Pyreon's; a later user layer wins on a Button).
- `placeholder: {…}` in a `.theme()` is emitted as `::placeholder` by the `el` base; before that it was silently dropped.

### Accessibility

Interactive components delegate role and state ARIA to their `*Base` primitive in `@pyreon/ui-primitives`. Presentational components set overridable defaults in `.attrs()`:

| Component | Default |
| --- | --- |
| `Loader` | `role="status"`, `aria-label="Loading"` |
| `Pagination` | `aria-label="Pagination"` on its `<nav>` |
| `Tooltip` | `role="tooltip"` |
| `CloseButton` | `aria-label="Close"` |
| `Alert` | from the `state` dimension via `.attrs((props) => …)`: `error`/`warning` → `role="alert"` + `aria-live="assertive"`, else `role="status"` + `aria-live="polite"` (explicit `aria-live` because an alert usually mutates in place) |
| `Notification` | `role="status"`, `aria-live="polite"` (never interrupts by default) |
| `Breadcrumb` | `<nav aria-label="Breadcrumb">` via `tag: 'nav'` on its List root; mark the current `<BreadcrumbItem>` with `aria-current="page"` |
