---
title: "@pyreon/kinetic — API Reference"
description: "CSS-transition animations — kinetic(tag) chainable factory, 4 modes (transition/collapse/stagger/group), SSR-safe"
---

> **Generated** from `kinetic`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [kinetic](/docs/kinetic).

CSS-transition animation engine for Pyreon. One factory — `kinetic(tag)` — produces a renderable, chainable component that animates an element as it enters and leaves the DOM. No JavaScript animation loop: kinetic applies your enter/leave classes or inline styles across a double-`requestAnimationFrame` and lets the browser's compositor interpolate, listening for `transitionend` / `animationend` (with a safety timeout) to know when it's done. Four modes: transition (single element enter/leave), collapse (height 0 ↔ auto), stagger (sequenced children), group (keyed-list enter/exit). Reduced motion is respected automatically; SSR always emits initially-hidden children with the hidden-state class inlined so scroll-reveal content reaches crawlers.

> **Peer dependencies:** `@pyreon/core`, `@pyreon/reactivity`, `@pyreon/runtime-dom` — install alongside this package.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

CSS-transition animation engine (classes + rAF over real CSSOM). The CLASS/style machinery is web; the PRESET vocabulary crosses — see nativeFrontend

**What crosses natively:** `kinetic(tag).preset(...)` with a known preset (fade / scale-in / slide-up|down|left|right) — the preset names an animation both targets know, so the box lowers through the same `<Transition>` path the primitive uses, with a synthesized mount flag driving the ENTER (a constant `show` compiles and never animates). A chain with NO `.preset()` has no animation vocabulary to carry, degrades to a plain container and warns by name. `<Transition name>` from `@pyreon/primitives` remains the portable spelling

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- kinetic(tag) factory — renderable component + immutable chain in one value
- Four modes: transition (default), collapse (.collapse()), stagger (.stagger()), group (.group())
- Style-based (.enter/.enterTo/.enterTransition + leave siblings) and class-based (.enterClass/.leaveClass) config
- .preset(p) merges a Preset object — 6 built-ins here, 122 more in @pyreon/kinetic-presets
- Lifecycle callbacks via .on() or props: onEnter / onAfterEnter / onLeave / onAfterLeave
- prefers-reduced-motion respected automatically — visuals skipped, callbacks still fire
- SSR contract: initially-hidden content always emitted with hidden-state class inlined (SSG scroll-reveal safe)
- Low-level hooks exported: useTransitionState (state machine) + useAnimationEnd (end listener + timeout)
- Stagger sets per-child `--pyreon-kinetic-index` / `--pyreon-kinetic-interval` CSS custom props (drive your own CSS-based timing) + a `transition-delay` preserved across the CSS transition-shorthand reset

## Complete example

A full, end-to-end usage of the package:

```tsx
import { kinetic, fade, slideUp } from '@pyreon/kinetic'
import { signal } from '@pyreon/reactivity'

// Define once at module scope — chaining is IMMUTABLE (every method
// returns a new component), so each definition is reusable.
const FadeBox = kinetic('div').preset(fade)          // transition mode (default)
const Accordion = kinetic('div').collapse()          // collapse mode (height 0 <-> auto)
const StaggerList = kinetic('ul').preset(slideUp).stagger({ intervalMs: 75 })
const AnimatedList = kinetic('ul').preset(fade).group() // keyed-list mode — no show prop

// Inline style-based config (zero-CSS path):
const SlidePanel = kinetic('aside')
  .enter({ opacity: 0, transform: 'translateX(-100%)' })
  .enterTo({ opacity: 1, transform: 'translateX(0)' })
  .enterTransition('all 300ms ease-out')
  .leave({ opacity: 1, transform: 'translateX(0)' })
  .leaveTo({ opacity: 0, transform: 'translateX(-100%)' })
  .leaveTransition('all 200ms ease-in')

// Class-based config (Tailwind / CSS modules):
const TailwindFade = kinetic('div')
  .enterClass({ active: 'transition-opacity duration-300', from: 'opacity-0', to: 'opacity-100' })
  .leaveClass({ active: 'transition-opacity duration-200', from: 'opacity-100', to: 'opacity-0' })

function App() {
  const visible = signal(true)
  const items = signal([{ id: 1, text: 'One' }, { id: 2, text: 'Two' }])
  return (
    <div>
      {/* show takes an accessor, a value, or nothing (absent = shown) */}
      <FadeBox show={() => visible()} onAfterEnter={() => console.warn('entered')}>
        <p>Fading content</p>
      </FadeBox>
      <Accordion show={() => visible()} transition="height 400ms ease-in-out">
        <p>Collapsible content</p>
      </Accordion>
      {/* Group mode: keyed children via an accessor — additions animate in,
          removals animate out then unmount */}
      <AnimatedList>
        {() => items().map((t) => <li key={t.id}>{t.text}</li>)}
      </AnimatedList>
    </div>
  )
}

// SSR / SSG scroll-reveal: show is false at server render (no
// IntersectionObserver on the server), yet children ARE emitted with
// the hidden-state class/style inlined — content stays indexable.
const Reveal = kinetic('section').preset(slideUp)
;<Reveal show={() => revealed()}>
  <h2>Indexable heading</h2>
</Reveal>
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`kinetic`](#kinetic-function) | function | Create a renderable, chainable animated component in transition mode. |
| [`presets`](#presets-constant) | constant | The six built-in presets as one map — `fade`, `scaleIn`, `slideUp`, `slideDown`, `slideLeft`, `slideRight` — each also… |
| [`useTransitionState`](#usetransitionstate-hook) | hook | Low-level enter/leave state machine that powers the transition renderer — exported for building custom animated… |
| [`useAnimationEnd`](#useanimationend-hook) | hook | Listens for `transitionend` / `animationend` on `ref.current` while `active()` is true and calls `onEnd` exactly once… |
| [`TransitionStage`](#transitionstage-type) | type | The four lifecycle stages `useTransitionState` moves through. |
| [`TransitionStateResult`](#transitionstateresult-type) | type | What `useTransitionState` returns: the `stage` signal, a `ref` to attach to the transitioning element (it starts the… |
| [`KineticComponent`](#kineticcomponent-type) | type | The value `kinetic(tag)` returns — a renderable component intersected with the chain methods. |
| [`Preset`](#preset-type) | type | A plain object holding the style-form fields (`enterStyle`/`enterToStyle`/`enterTransition` + leave siblings) and/or the… |
| [`StyleTransitionProps`](#styletransitionprops-type) | type | Style-form transition definition (the zero-CSS path). |
| [`ClassTransitionProps`](#classtransitionprops-type) | type | Class-form transition definition for utility-class CSS (Tailwind, CSS modules). |
| [`TransitionCallbacks`](#transitioncallbacks-type) | type | Lifecycle callbacks — attach via `.on(callbacks)` on the chain or pass as props on the rendered component (props… |

## API

### `kinetic` `function`

```ts
<Tag extends string>(tag: Tag) => KineticComponent<Tag, 'transition'>
```

Create a renderable, chainable animated component in transition mode. Every chain method returns a NEW component (immutable) — define once at module scope and reuse. Style methods (`.enter`/`.enterTo`/`.enterTransition` + `leave` siblings) set inline-style phases; `.enterClass`/`.leaveClass({ active, from, to })` set class phases (Tailwind-friendly); `.preset(p)` spreads a `Preset`'s fields; `.on(callbacks)` attaches lifecycle callbacks; `.config(opts)` sets mode-scoped options. Mode switches: `.collapse(opts?)` (height 0 ↔ auto, measures `scrollHeight`), `.stagger({ intervalMs?, reverseLeave? })` (sequenced children), `.group()` (keyed-list enter/exit, no `show` prop). Rendered props: `show` (not in group mode) — an accessor `() => boolean`, a boolean, or ABSENT (absent = always shown; use `appear` to animate the entrance). A compiled `show={visible()}` stays reactive because the compiler emits it as a live getter, and kinetic reads it per call rather than once at setup; `appear` (default false), `timeoutMs` (default 5000ms), mode extras (`unmount` transition-only default true, `transition` collapse-only default "height 300ms ease", `intervalMs` stagger-only default 50, `reverseLeave` stagger-only), the four callbacks, plus any HTML attr — forwarded to the rendered tag with reactivity preserved — and `ref` (a callback ref or a ref object), which receives the rendered element in every mode, alongside kinetic's own internal ref (the scroll-reveal pattern `useIntersection(() => node)` depends on it). While it leaves, the content rests: no text, attribute or `effect()` in it runs, so it may read what is gone (`show={() => user() !== null}` around `{user().name}`). A cancelled leave runs once what has missed a change.

**Parameters**

| Parameter | Type | Description |
| --- | --- | --- |
| `tag` | `Tag extends string` | HTML tag rendered as the container ('div', 'ul', 'section', ...). |

**Returns** `KineticComponent<Tag, 'transition'>` — A component that is both JSX-renderable and a chain object; chain methods return new components.

**Example**

```tsx
const FadeBox = kinetic('div').preset(fade)                     // transition
const Accordion = kinetic('div').collapse({ transition: 'height 400ms ease-in-out' })
const StaggerList = kinetic('ul').preset(slideUp).stagger({ intervalMs: 80, reverseLeave: true })
const AnimatedList = kinetic('ul').preset(fade).group()          // keyed list

<FadeBox show={() => visible()} onAfterLeave={() => console.warn('gone')}>
  <p>Content</p>
</FadeBox>

// Group mode — keyed children via accessor, no show prop:
<AnimatedList>{() => todos().map((t) => <li key={t.id}>{t.text}</li>)}</AnimatedList>
```

**Common mistakes**

- Expecting `show={true}` (a literal) or a value computed once at module scope to animate later — only a signal-derived value re-runs enter/leave; `show={visible()}`, `show={visible}` and `show={() => visible()}` are all live, a literal is not
- Omitting `show` on a preset used as a plain entrance and expecting it to animate — absent `show` means always shown; add `appear` to run the enter animation on mount
- Building `kinetic('div').preset(...)` inside a render body — chaining is immutable and re-creates the component on every call; define animated components once at module scope
- Passing a `show` prop in group mode — group has NO `show`; visibility is driven by which keys are present in the children
- Group-mode children without a unique `key` — the enter/exit diff is keyed; children without a key are skipped (no animation)
- Passing a plain snapshot `{todos().map(...)}` to a group and expecting later additions to animate — pass a reactive accessor `{() => todos().map(...)}` so the group re-evaluates and diffs keys on data change
- Using stagger mode for a list whose entries are added/removed at runtime — stagger snapshots its children once at render; use group mode for runtime add/remove
- Setting `unmount` outside transition mode — it is a transition-mode option only; collapse keeps content in the DOM and animates height, stagger/group manage per-child lifecycle
- Expecting `.config()` to accept every option in every mode — it takes only the current mode's set: `{ appear, unmount, timeoutMs }` (transition), `{ appear, timeoutMs, transition }` (collapse), `{ appear, timeoutMs, intervalMs, reverseLeave }` (stagger), `{ appear, timeoutMs }` (group)
- Treating stagger `intervalMs` as a total duration — it is the per-CHILD delay: five children at 75ms = 375ms stagger window
- Animating `width` / `height` / `top` / `left` in a preset — those run on the main thread and can jank; animate `transform` / `opacity` / `filter` for compositor-thread work, and use collapse mode for height
- Expecting an INITIALLY-HIDDEN transition with `unmount: true` to be removed from the DOM after a later leave — the SSR-structural contract keeps it in the DOM with the leave-to class applied; initially-visible transitions keep the true-unmount semantic (drive mount/unmount yourself if you need removal)
- Relying on the animation completing under `prefers-reduced-motion: reduce` — visuals are skipped instantly but callbacks (`onEnter` → `onAfterEnter`, `onLeave` → `onAfterLeave`) still fire; drive dependent logic from callbacks, not timing

**See also:** `KineticComponent` · `presets` · `useTransitionState` · `@pyreon/kinetic-presets`

---

### `presets` `constant`

```ts
Record<'fade' | 'scaleIn' | 'slideUp' | 'slideDown' | 'slideLeft' | 'slideRight', Preset>
```

The six built-in presets as one map — `fade`, `scaleIn`, `slideUp`, `slideDown`, `slideLeft`, `slideRight` — each also available as a named export. All are style-form presets (opacity/transform with 300ms ease-out enter, 200ms ease-in leave). Pass one to `.preset(...)`. For the full 122-preset catalog plus factories and composition utilities, use `@pyreon/kinetic-presets`.

**Example**

```tsx
import { kinetic, fade, presets } from '@pyreon/kinetic'

const FadeBox = kinetic('div').preset(fade)
const SlideBox = kinetic('div').preset(presets.slideUp)   // map access for dynamic selection
```

**Common mistakes**

- Looking for `fadeUp` / `bounceIn` / `zoomIn` etc. here — the core package ships only 6 presets; the 122-preset catalog is `@pyreon/kinetic-presets`

**See also:** `kinetic` · `Preset` · `@pyreon/kinetic-presets`

---

### `useTransitionState` `hook`

```ts
(options: { show?: boolean | (() => boolean); appear?: boolean }) => TransitionStateResult
```

Low-level enter/leave state machine that powers the transition renderer — exported for building custom animated primitives. Returns `stage` (a `Signal<TransitionStage>`: `hidden | entering | entered | leaving`), a `ref` callback to attach to the transitioning element (it triggers the `appear` animation once wired), a reactive `shouldMount()` accessor (false only while `hidden`), and `complete()` which advances `entering → entered` / `leaving → hidden`. Its signature type is exported as `UseTransitionState`.

**Parameters**

| Parameter | Type | Description |
| --- | --- | --- |
| `options` | `{ show?: boolean \| (() => boolean); appear?: boolean }` | Visibility — an accessor, a boolean, or absent (absent = shown); a getter-backed `options.show` stays live. Only a change of the answer starts an animation: `show={items().length > 0}` keeps the content when a second item comes. Plus `appear` (default false) to run the enter animation on initial mount. |

**Returns** `TransitionStateResult` — `{ stage, ref, shouldMount, complete }` — see the TransitionStateResult type.

**Example**

```tsx
const { stage, ref, shouldMount, complete } = useTransitionState({
  show: () => visible(),
  appear: true,
})
// stage()       -> 'hidden' | 'entering' | 'entered' | 'leaving'
// shouldMount() -> false only while 'hidden'
useAnimationEnd({ ref: elementRef, active: () => stage() === 'entering' || stage() === 'leaving', onEnd: complete })
```

**Common mistakes**

- Never calling `complete()` — the stage stays `entering`/`leaving` forever; wire `useAnimationEnd`'s `onEnd` (or your own end detection) to `complete`
- Not attaching the returned `ref` to the element — `appear` is triggered by the ref callback once the node is wired; without it the appear animation never fires
- Reading `shouldMount()` outside a reactive scope — it is an accessor; read it inside JSX expression thunks / effects to track stage changes

**See also:** `useAnimationEnd` · `TransitionStage` · `TransitionStateResult`

---

### `useAnimationEnd` `hook`

```ts
(options: { ref: Ref<HTMLElement>; onEnd: () => void; active: () => boolean; timeoutMs?: number | (() => number | undefined) }) => void
```

Listens for `transitionend` / `animationend` on `ref.current` while `active()` is true and calls `onEnd` exactly once when the animation finishes — or after `timeoutMs` ms (default 5000) as a safety fallback if the event never fires. Events bubbling from child elements are ignored (`e.target` must be the element itself). Listeners attach when `active` flips true and are cleaned up when it flips false. `timeoutMs` also accepts an ACCESSOR (`() => number`): the deadline is re-armed on every active cycle, so a caller whose own `timeoutMs` prop arrives as a compiler-emitted getter can forward the read instead of resolving it once at setup and freezing it. Its signature type is exported as `UseAnimationEnd`.

**Parameters**

| Parameter | Type | Description |
| --- | --- | --- |
| `options` | `{ ref: Ref<HTMLElement>; onEnd: () => void; active: () => boolean; timeoutMs?: number \| (() => number \| undefined) }` | Element ref object, one-shot end callback, reactive listen-gate accessor, and safety timeout in ms — a number or an accessor for one (default 5000). |

**Returns** `void` — Registers reactive listeners; nothing to consume.

**Example**

```tsx
useAnimationEnd({
  ref: elementRef,                     // Ref<HTMLElement> object, read via .current
  active: () => stage() === 'entering' || stage() === 'leaving',
  timeoutMs: 5000,
  onEnd: () => complete(),
})
```

**Common mistakes**

- Resolving a signal-driven `timeoutMs` at setup (`timeoutMs: ms()`) instead of passing the accessor (`timeoutMs: () => ms()`) — the deadline is re-armed per cycle, so a resolved value freezes at its mount-time reading
- Passing a callback ref — the option is a `Ref<HTMLElement>` OBJECT; the hook reads `ref.current` when `active` flips true
- Setting `timeoutMs` shorter than the actual transition duration — the fallback timer calls `onEnd` early, before the animation finishes
- Expecting `onEnd` for a child element's transition — bubbled events where `e.target !== el` are deliberately ignored
- Passing a static boolean for `active` — it is a reactive accessor; the listeners attach/detach as it flips

**See also:** `useTransitionState`

---

### `TransitionStage` `type`

```ts
type TransitionStage = 'hidden' | 'entering' | 'entered' | 'leaving'
```

The four lifecycle stages `useTransitionState` moves through. `show` flipping true moves `hidden → entering`; `complete()` then settles it to `entered`. `show` flipping false moves to `leaving`; `complete()` settles it to `hidden`. Only `hidden` means "do not render".

**Example**

```tsx
import type { TransitionStage } from '@pyreon/kinetic'

const isAnimating = (s: TransitionStage) => s === 'entering' || s === 'leaving'
```

**See also:** `useTransitionState` · `TransitionStateResult`

---

### `TransitionStateResult` `type`

```ts
type TransitionStateResult = { stage: Signal<TransitionStage>; ref: Ref<HTMLElement> | ((node: HTMLElement | null) => void); shouldMount: () => boolean; complete: () => void }
```

What `useTransitionState` returns: the `stage` signal, a `ref` to attach to the transitioning element (it starts the `appear` animation once wired), a `shouldMount()` accessor (false only while `hidden`), and `complete()` to advance past `entering` / `leaving`.

**Example**

```tsx
import type { TransitionStateResult } from '@pyreon/kinetic'

function describe(t: TransitionStateResult): string {
  return t.shouldMount() ? `mounted (${t.stage()})` : 'hidden'
}
```

**See also:** `useTransitionState` · `TransitionStage`

---

### `KineticComponent` `type`

```ts
type KineticComponent<Tag extends string, Mode extends KineticMode = 'transition'> = ComponentFn<KineticComponentProps<Tag, Mode>> & KineticChain<Tag, Mode>
```

The value `kinetic(tag)` returns — a renderable component intersected with the chain methods. The `Mode` parameter switches the accepted prop set (`show`/`unmount` in transition, `transition` in collapse, `intervalMs`/`reverseLeave` in stagger, no `show` in group) and narrows what `.config(opts)` accepts.

**Example**

```tsx
import type { KineticComponent } from '@pyreon/kinetic'

const FadeBox: KineticComponent<'div', 'transition'> = kinetic('div').preset(fade)
const List: KineticComponent<'ul', 'group'> = kinetic('ul').preset(fade).group()
```

**Common mistakes**

- Annotating a `.collapse()` / `.stagger()` / `.group()` result with the default `'transition'` mode parameter — mode switches change the type: `kinetic('ul').group()` is `KineticComponent<'ul', 'group'>`

**See also:** `kinetic`

---

### `Preset` `type`

```ts
type Preset = StyleTransitionProps & ClassTransitionProps
```

A plain object holding the style-form fields (`enterStyle`/`enterToStyle`/`enterTransition` + leave siblings) and/or the class-form fields (`enter`/`enterFrom`/`enterTo` + leave siblings) that `.preset(...)` spreads into the chain config. Structurally identical to the `Preset` type in `@pyreon/kinetic-presets`, so factory results from that package pass straight to `.preset(...)`.

**Example**

```tsx
import type { Preset } from '@pyreon/kinetic'

const myPreset: Preset = {
  enterStyle: { opacity: 0, transform: 'translateY(20px)' },
  enterToStyle: { opacity: 1, transform: 'translateY(0)' },
  enterTransition: 'all 400ms ease-out',
  leaveStyle: { opacity: 1, transform: 'translateY(0)' },
  leaveToStyle: { opacity: 0, transform: 'translateY(20px)' },
  leaveTransition: 'all 250ms ease-in',
}
const Box = kinetic('div').preset(myPreset)
```

**See also:** `StyleTransitionProps` · `ClassTransitionProps` · `@pyreon/kinetic-presets`

---

### `StyleTransitionProps` `type`

```ts
type StyleTransitionProps = { enterStyle?: CSSProperties; enterToStyle?: CSSProperties; enterTransition?: string; leaveStyle?: CSSProperties; leaveToStyle?: CSSProperties; leaveTransition?: string }
```

Style-form transition definition (the zero-CSS path). `enterStyle` applies on the first frame of enter, `enterToStyle` on the second frame (kept until complete), `enterTransition` is the CSS transition shorthand active during enter; the `leave*` trio mirrors it. Set via `.enter()` / `.enterTo()` / `.enterTransition()` and the leave siblings.

**Example**

```tsx
const SlidePanel = kinetic('aside')
  .enter({ opacity: 0, transform: 'translateX(-100%)' })   // enterStyle
  .enterTo({ opacity: 1, transform: 'translateX(0)' })     // enterToStyle
  .enterTransition('all 300ms ease-out')
```

**See also:** `ClassTransitionProps` · `Preset`

---

### `ClassTransitionProps` `type`

```ts
type ClassTransitionProps = { enter?: string; enterFrom?: string; enterTo?: string; leave?: string; leaveFrom?: string; leaveTo?: string }
```

Class-form transition definition for utility-class CSS (Tailwind, CSS modules). `enter` stays on the element for the whole enter phase, `enterFrom` applies on the first frame and is removed on the next, `enterTo` applies on the second frame and is kept until complete; the `leave*` trio mirrors it. Set via `.enterClass({ active, from, to })` / `.leaveClass(...)` — `active` maps to `enter`/`leave`, `from` to `enterFrom`/`leaveFrom`, `to` to `enterTo`/`leaveTo`. The SSR hidden-state class is `leaveTo` when defined, else `enterFrom`.

**Example**

```tsx
const TailwindFade = kinetic('div')
  .enterClass({ active: 'transition-opacity duration-300', from: 'opacity-0', to: 'opacity-100' })
  .leaveClass({ active: 'transition-opacity duration-200', from: 'opacity-100', to: 'opacity-0' })
```

**See also:** `StyleTransitionProps` · `Preset`

---

### `TransitionCallbacks` `type`

```ts
type TransitionCallbacks = { onEnter?: () => void; onAfterEnter?: () => void; onLeave?: () => void; onAfterLeave?: () => void }
```

Lifecycle callbacks — attach via `.on(callbacks)` on the chain or pass as props on the rendered component (props override the chain's). `onEnter` fires when the enter phase begins, `onAfterEnter` when the enter animation completes, `onLeave` / `onAfterLeave` mirror for leave. Under reduced motion the pairs fire back-to-back with no visual animation.

**Example**

```tsx
const Notice = kinetic('div').preset(fade).on({
  onEnter: () => console.warn('entering'),
  onAfterLeave: () => console.warn('left'),
})
```

**See also:** `kinetic`

---

## Package-level notes

> **SSR contract:** A transition whose `show` is false at server render still emits its children with the hidden-state class/style inlined (`leaveTo` if defined, else `enterFrom`) — content is structural, animation is visual (Framer Motion / react-transition-group norm). Load-bearing for SSG scroll-reveal where IntersectionObserver can't fire server-side. Trade-off: an INITIALLY-HIDDEN transition with `unmount: true` stays in the DOM (leave-to class applied) after a later leave; initially-visible transitions keep the true-unmount semantic.

> **Reduced motion:** `prefers-reduced-motion: reduce` is detected automatically — enter/leave skip the visual transition and jump to the final state, but lifecycle callbacks still fire so dependent logic stays correct. No configuration.

> **Children are snapshotted:** Transition/collapse/stagger renderers read children once at render time (animation state is built per item) — they do not observe later child-list changes. The compiler may wrap `{children}` in a deferred accessor (around a group's own accessor: an accessor returning an accessor) and lowers literal markup like `<li>Install</li>` to a pre-built element; kinetic unwraps every accessor level and animates pre-built elements as well as VNodes. For lists that change at runtime, use group mode with accessor children: `{() => items().map((t) => <li key={t.id}>...</li>)}`. Group rows that stay keep their element (as `<For>` rows do) — drive changing row content from signals.

> **Reactive HTML attrs forward:** Non-kinetic props (`class`, `style`, `id`, event handlers) are forwarded to the rendered tag with reactivity preserved — the prop split uses descriptor-copying `splitProps`/`mergeProps`, so signal-driven attrs like `class={sig()}` keep updating (a plain `{...props}` value-copy would freeze them). The same holds where kinetic merges its own class or style into the user's (the initially-hidden render, the stagger variables, the collapse wrapper): an accessor or getter `class` / `style` is rendered with its current value, and later changes are applied per class token and per style declaration, so the phase classes and styles kinetic sets on the element are never wiped. A DOM element that mounts shown is followed the same way, so a class change mid-leave keeps the leave classes. A class token both the user and kinetic hold stays while either holds it, and a style property kinetic has written keeps kinetic's value. The diff code loads on first use, only when a `class` or `style` is a function.

> **Compositor-thread animations:** Only `transform` / `opacity` / `filter` animate on the GPU compositor thread. Animating `width` / `height` / `top` / `left` runs on the main thread and may jank — use collapse mode for height animation.

> **CSS-transition scope (not a JS animation engine):** kinetic offloads the tween to CSS/the compositor — it does NOT run a JS animation loop. It cannot do spring physics, interruptible / retargetable value animation, layout / shared-element (FLIP) animations, or gestures / drag; reach for Motion One or Framer Motion for those. What kinetic owns: declarative, SSR-safe, reactive-prop enter/leave/collapse/stagger with zero per-frame JS. There is currently no published speed comparison with Motion One: the earlier figures came from a harness that timed only part of the work kinetic does, revealed one element instead of N, and never animated its CSS baseline, so they were withdrawn (see `bench/README.md`).
