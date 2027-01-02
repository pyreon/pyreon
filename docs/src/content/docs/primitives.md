---
title: '@pyreon/primitives'
description: 'The canonical multi-platform UI vocabulary — 22 primitives plus Transition, TransitionGroup, WebView and per-platform escape hatches, each compiled to DOM, SwiftUI and Compose from one source.'
---

<ProductPitch id="primitives" />

<LiveDemo id="primitives" />

One vocabulary, three outputs. Write a component once with these primitives: on
the **web** they render real DOM; on **iOS** and **Android** the PMTC compiler
reads the same `.tsx` and emits SwiftUI and Jetpack Compose. On native targets
the import is only there for TypeScript, and the web implementation is never
called.

```sh
bun add @pyreon/primitives @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
```

<Example file="./examples/primitives/todo-app" title="Quick start — live" />

## What is in the package

| Group | Components | Lowers natively via |
| --- | --- | --- |
| **Layout** | [`Stack`](#stack), [`Inline`](#inline), [`Layer`](#layer), [`Scroll`](#scroll), [`Spacer`](#spacer) | dedicated emitters |
| **Content** | [`Text`](#text), [`Heading`](#heading), [`Image`](#image), [`Audio`](#audio), [`Video`](#video), [`Icon`](#icon) | dedicated emitters |
| **Interaction** | [`Button`](#button), [`Press`](#press), [`Link`](#link), [`Gesture`](#gesture) | dedicated emitters |
| **Drawing** | [`Canvas`](#canvas) (+ `CanvasRect`, `CanvasCircle`, `CanvasLine`, `CanvasPath`, `CanvasText`) | dedicated emitters |
| **Input** | [`Field`](#field), [`Toggle`](#toggle), [`Modal`](#modal) | dedicated emitters |
| **Navigation** | [`Tabs` / `Tab`](#tabs), [`Split`](#split) | dedicated emitters + router runtime |
| **Animation** | [`Transition`](#transition), [`TransitionGroup`](#transitiongroup) | dedicated emitters |
| **Web content** | [`WebView`](#webview) | native web host |
| **Escape hatches** | [`Web`, `NativeIOS`, `NativeAndroid`](#escape-hatches) | per-target branch |

The first six groups are the **22 canonical primitives** (`Tab` is `Tabs`' entry and the canvas shapes are children of `Canvas` — neither is a member), the UI vocabulary
the compiler treats as its own. The compiler's list lives in
`packages/native/compiler/src/canonical-primitives.ts` (`CANONICAL_PRIMITIVES`),
and a test checks that it matches what this package exports. The animation
wrappers, `WebView` and the escape hatches also compile to all three targets,
but each has its own emitter, so they are listed separately.

The package also exports `init` (router wiring for `<Link>`, see below),
`defineNativeModule` / `useNativeModule` (add your own Swift/Kotlin code, see
[Multiplatform → escape hatches](/docs/multiplatform#layer-4-platform-escape-hatches))
and `connectWebHost` (the page-side half of `<WebView>`).

## Shared props

### Tokens instead of pixels

Layout primitives (`Stack`, `Inline`, `Layer`, `Scroll`) take token values, and
every target resolves them to the same numbers:

| Prop | Values | Resolves to |
| --- | --- | --- |
| `padding` `paddingX` `paddingY` `margin` `marginX` `marginY` (and `gap` on `Stack`/`Inline`) | `0`–`9` or `'xs' \| 'sm' \| 'md' \| 'lg' \| 'xl'` | index `0 1 2 3 4 5 6 7 8 9` → `0 4 8 12 16 20 24 32 40 48`; names → `xs 4, sm 8, md 12, lg 16, xl 24` (px on web, pt on iOS, dp on Android) |
| `background`, and `color` on `Text`/`Heading`/`Icon` | `'text' \| 'surface' \| 'primary' \| 'secondary' \| 'success' \| 'warning' \| 'danger' \| 'muted'` | `#111827 #ffffff #2563eb #6b7280 #16a34a #d97706 #dc2626 #9ca3af` |
| `radius` | `'none' \| 'sm' \| 'md' \| 'lg' \| 'full'` | `0 4 8 16 9999` |

Raw pixel values are not accepted. For a one-off value use `style` on the web,
or a platform branch.

### Accessibility, test ids and HTML attributes

Every primitive except `WebView`, `Tab` and the shapes of a `Canvas` accepts these, and each target converts them:

| Prop | Web | iOS | Android |
| --- | --- | --- | --- |
| `aria-label` or `accessibilityLabel` | `aria-label` | `.accessibilityLabel(…)` | `semantics { contentDescription = … }` |
| `aria-hidden` or `accessibilityHidden` | `aria-hidden="true"` | `.accessibilityHidden(…)` | `clearAndSetSemantics { }` |
| `role` (`button`, `heading`, `img`) or `accessibilityRole` (`'button' \| 'image' \| 'header'`) | `role` | `.accessibilityAddTraits(.isButton / .isImage / .isHeader)` | `semantics { role = … }` / `heading()` |
| `data-testid` | attribute | `.accessibilityIdentifier(…)` | `Modifier.testTag(…)` |
| `style` | inline style | the properties that SwiftUI has | the properties that Compose has |
| other `data-*`, `id`, `class` | on the element | nothing | nothing |
| other `aria-*`, other roles | on the element | nothing, with a warning | nothing, with a warning |

Since 0.64 `aria-label`, `aria-hidden` and `role` work on all three targets, and
`role` also replaces the one that `<Press>` and `<Toggle>` set on the web.
Write whichever spelling you like: where an element has both, the one of the web
wins on every target as long as it has a value. All three can be a signal read,
and one that is `undefined` or `null` is not there: the element keeps the name
it has by itself. On a `<Modal>` they are about the dialog, so they are there
while it is open.

`data-*`, `id` and `class` are for the tests, the scripts and the styles of a
page. They do nothing on iOS and Android, and the build does not mention them.
Every other attribute that a native app does not get is a warning with its line
and what to write instead:

```text
src/App.tsx:12:7: <Text>: there is no attribute `onClick`, so iOS and Android leave it out. Put the element into `<Press onPress={…}>`.
src/App.tsx:18:7: <Stack>: there is no attribute `paddng`, so iOS and Android leave it out. Did you mean `padding`?
```

What stands inside `<Web>` is not part of a native app, and gets no warning.

### Transforms

Every primitive except `WebView` also accepts four transform props. They move,
scale and rotate the rendered element about its centre without affecting
layout, so siblings do not reflow. Values can be signal reads and update in
place, which is how [`Gesture`](#gesture) values drive content.

| Prop | Web | iOS | Android |
| --- | --- | --- | --- |
| `translateX`, `translateY` | `transform: translate(…px, …px)` | `.offset(x:y:)` | `Modifier.offset(x, y)` |
| `scale` | `transform: scale(…)` | `.scaleEffect(…)` | `Modifier.scale(…)` |
| `rotate` (degrees, clockwise) | `transform: rotate(…deg)` | `.rotationEffect(.degrees(…))` | `Modifier.rotate(…)` |

The order is the same on every target: rotate, then scale, then translate. A
translation is therefore not multiplied by the scale. On iOS a value read from
an integer signal is converted to `CGFloat`/`Double` for you.

### Signals

Pass signal reads directly, as you would anywhere else in Pyreon:
`value={name()}`, `open={isOpen()}`, `disabled={busy()}`. The compiler keeps
them reactive on every target. Handlers write back with `.set(...)`.

On the web that holds for every prop, the attributes and `style` included: the
element stays, with its focus and its content, and only what changed is written.
A control asks `disabled` at the moment of the press. Three things are different:

- `level` of `<Heading>` and `multiline` of `<Field>` choose the element, so a
  change of them draws a new one.
- The timing, the easing and the `name` of a `<Transition>` count from the next
  animation.
- `router` of `<Tabs>` is read once, when the tabs appear.

A picture that is still loading has no source yet: `<Image src={photo() ?? ''} …>`
leaves the attribute out until there is one. Show a `<Video>` or an `<Audio>` when
there is something to play:

```tsx
<Show when={() => clip()}>{() => <Video src={clip()!} />}</Show>
```

## Layout

### Stack

A flex container. Children run top to bottom by default.

| Prop | Type | Default |
| --- | --- | --- |
| `direction` | `'column' \| 'row'` | `'column'` |
| `align` | `'start' \| 'center' \| 'end' \| 'stretch'` (cross axis) | — |
| `justify` | `'start' \| 'center' \| 'end' \| 'between' \| 'around' \| 'evenly'` | — |
| `gap` | space token | — |
| `wrap` | `boolean` | `false` |
| layout props | `padding`, `margin`, `background`, `radius`, … | — |

```tsx
// @check
import { Stack, Text } from '@pyreon/primitives'

export function Card() {
  return (
    <Stack gap="md" padding={4} background="surface" radius="md" align="start">
      <Text weight="bold">Title</Text>
      <Text color="muted">Body copy</Text>
    </Stack>
  )
}
```

- **Web**: `<div>` with `display:flex; flex-direction: column | row`.
- **iOS**: `VStack` (or `HStack` for `direction="row"`) with
  `alignment:`/`spacing:`, then `.padding` / `.background` / `.cornerRadius`
  modifiers. `margin` becomes an outer `.padding`.
- **Android**: `Column` / `Row` with `Arrangement.spacedBy(…)` and an
  `Alignment`, then `Modifier.padding` / `.background` / `.clip(RoundedCornerShape)`.
- **Not on native**: `justify` and `wrap` are ignored on iOS and Android, and
  the compiler warns about it. SwiftUI stacks have no distribution setting and
  no wrapping. Use `<Spacer />` between children to push them apart.

### Inline

A horizontal `Stack`. It takes the same props as `Stack` except `direction`.

```tsx
// @check
import { Inline, Button, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function Toolbar() {
  const count = signal(0)
  return (
    <Inline gap="sm" align="center">
      <Text>Count: {count()}</Text>
      <Button onPress={() => count.set(count() + 1)}>+1</Button>
    </Inline>
  )
}
```

- **Web**: `<div style="display:flex; flex-direction:row">`.
- **iOS**: `HStack`. **Android**: `Row`.
- Same native limits as `Stack`: `justify` and `wrap` are ignored with a warning.

### Layer

Stacks its children on top of each other; later children are in front.

| Prop | Type |
| --- | --- |
| `align` | `'start' \| 'center' \| 'end' \| 'stretch'` |
| layout props | `padding`, `margin`, `background`, `radius`, … |

```tsx
// @check
import { Layer, Image, Text } from '@pyreon/primitives'

export function Poster() {
  return (
    <Layer align="center">
      <Image src="https://picsum.photos/320/180" alt="Background" width={320} height={180} />
      <Text color="surface" weight="bold">On top</Text>
    </Layer>
  )
}
```

- **Web**: `<div style="position:relative; display:grid">`, with `align` mapped
  to `place-items`.
- **iOS**: `ZStack(alignment:)`. **Android**: `Box(contentAlignment = …)`.
- **Differs on web**: native children overlap automatically. On the web, two
  ordinary children sit in separate grid rows. To overlap them on the web, give
  the front child `position: absolute` (the Layer is its positioning parent).

### Scroll

A scrollable area, vertical unless you say otherwise.

| Prop | Type | Default |
| --- | --- | --- |
| `axis` | `'vertical' \| 'horizontal'` | `'vertical'` |
| layout props | `padding`, `margin`, `background`, `radius`, … | — |

```tsx
// @check
import { Scroll, Stack, Text } from '@pyreon/primitives'

export function LongList() {
  return (
    <Scroll>
      <Stack gap="sm" padding={4}>
        <Text>Row 1</Text>
        <Text>Row 2</Text>
        <Text>Row 3</Text>
      </Stack>
    </Scroll>
  )
}
```

- **Web**: `<div>` with `overflow-y:auto` (or `overflow-x:auto` for
  `axis="horizontal"`).
- **iOS**: `ScrollView` / `ScrollView(.horizontal)`.
- **Android**: `Column(Modifier.verticalScroll(rememberScrollState()))` or
  `Row(Modifier.horizontalScroll(…))`.
- For long, data-driven lists use `<For each by>`, which lowers to a lazy list
  on native.

### Spacer

Takes up the remaining space along the parent's direction. It has no props of
its own.

```tsx
// @check
import { Inline, Spacer, Text } from '@pyreon/primitives'

export function Header() {
  return (
    <Inline padding={3}>
      <Text weight="bold">Inbox</Text>
      <Spacer />
      <Text color="muted">12 unread</Text>
    </Inline>
  )
}
```

- **Web**: `<div style="flex:1 1 auto">`.
- **iOS**: `Spacer()`. **Android**: `Spacer(Modifier.weight(1f))`.

## Content

### Text

Inline text.

| Prop | Type | Notes |
| --- | --- | --- |
| `size` | `'xs' \| 'sm' \| 'md' \| 'lg' \| 'xl'` | `12 14 16 20 24` px/pt/sp |
| `weight` | `'regular' \| 'medium' \| 'bold'` | web `400 / 500 / 700` |
| `color` | color token | |
| `truncate` | `boolean` | one line with an ellipsis |
| `font` | `string` | name of a font bundled by the native assets step |

```tsx
// @check
import { Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function Greeting() {
  const name = signal('Ada')
  return (
    <Text size="lg" weight="bold" color="primary" truncate>
      Hello, {name()}
    </Text>
  )
}
```

- **Web**: `<span>` with inline styles.
- **iOS**: `Text(…)` with `.font(.system(size:weight:))`, `.foregroundColor`,
  and `.lineLimit(1).truncationMode(.tail)` for `truncate`. Text containing a
  value uses `Text(verbatim:)`, so numbers are not reformatted per locale.
- **Android**: `Text(text = …, fontSize = …sp, fontWeight = …, color = …,
  maxLines = 1, overflow = TextOverflow.Ellipsis)`.
- `font` needs the font bundled by the native assets step. Without it iOS
  falls back to the system font and the compiler warns.

### Heading

A heading. `level` sets both the size and, on the web, the tag.

| Prop | Type | Default |
| --- | --- | --- |
| `level` | `1`–`6` | `1` |
| `color` | color token | — |

```tsx
// @check
import { Stack, Heading, Text } from '@pyreon/primitives'

export function Section() {
  return (
    <Stack gap="sm">
      <Heading level={2}>Settings</Heading>
      <Text>Change how the app behaves.</Text>
    </Stack>
  )
}
```

| Level | Web | iOS | Android (Material 2 typography) |
| --- | --- | --- | --- |
| 1 | `<h1>` 32px | `.largeTitle` | `h4` |
| 2 | `<h2>` 24px | `.title` | `h5` |
| 3 | `<h3>` 20px | `.title2` | `h6` |
| 4 | `<h4>` 18px | `.title3` | `subtitle1` |
| 5 | `<h5>` 16px | `.headline` | `body1` |
| 6 | `<h6>` 14px | `.subheadline` | `body2` |

iOS adds `.bold()`; the web uses `font-weight: 700`. On native the heading is a
styled `Text`. If assistive tech should announce it as a heading, add
`accessibilityRole="header"`.

### Image

A bitmap image.

| Prop | Type | Default |
| --- | --- | --- |
| `src` | `string` (required) | — |
| `alt` | `string` (required) | — |
| `fit` | `'cover' \| 'contain' \| 'fill' \| 'none'` | `'cover'` |
| `width`, `height` | `number \| string` | — |

```tsx
// @check
import { Image } from '@pyreon/primitives'

export function Avatar() {
  return <Image src="https://picsum.photos/96" alt="Profile photo" fit="cover" width={96} height={96} />
}
```

`src` means the same thing on every target: an `http(s)://` URL is loaded
remotely, and a bare name like `logo.png` is a bundled asset.

- **Web**: `<img>` with `object-fit`. Bare names are served from `/assets/`.
- **iOS**: remote → `AsyncImage(url:)` with a clear placeholder; bundled →
  `Image("logo")` from the asset catalog. `cover` → `.scaledToFill()`,
  `contain` → `.scaledToFit()`, `fill` → `.resizable()`, `none` → natural size.
  `alt` becomes `.accessibilityLabel`.
- **Android**: remote → Coil `AsyncImage(model = …)`; bundled →
  `Image(painterResource(pyreonDrawable("logo")))`. `fit` → `ContentScale.Crop /
  Fit / FillBounds / None`. `alt` becomes `contentDescription`.

### Audio

Sound playback. It has no visible UI: build your own controls from other
primitives and drive them with these props.

| Prop | Type | Default |
| --- | --- | --- |
| `src` | `string` (required) | — |
| `autoPlay` | `boolean` | `false` |
| `loop` | `boolean` | `false` |
| `muted` | `boolean` | `false` |
| `volume` | `number` (0–1, clamped) | — |
| `onStatusChange` | `(status: 'waiting' \| 'playing' \| 'paused') => void` | — |

```tsx
// @check
import { Audio, Text, Stack } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function Chime() {
  const status = signal('waiting')
  return (
    <Stack>
      <Audio src="https://example.com/chime.mp3" autoPlay muted onStatusChange={(s) => status.set(s)} />
      <Text>Audio is {status()}</Text>
    </Stack>
  )
}
```

- **Web**: `<audio>` without `controls`. Bare names are served from `/assets/`.
- **iOS**: `PyreonAudioPlayer(url:…, engine: AVFoundationAudioEngine())`.
- **Android**: `PyreonAudioPlayer(url = …, engine = Media3AudioEngine(…))`.
- On native, `autoPlay`, `loop`, `muted` and `volume` must be literal values.
  A value that changes at runtime is dropped with a warning, and a `src` that
  isn't a literal string is not lowered.

### Video

Video playback.

| Prop | Type | Default |
| --- | --- | --- |
| `src` | `string` (required) | — |
| `autoPlay`, `loop`, `muted` | `boolean` | `false` |
| `controls` | `boolean` | `true` |
| `width`, `height` | `number \| string` | — |
| `onStatusChange` | `(status: 'waiting' \| 'playing' \| 'paused') => void` | — |

```tsx
// @check
import { Video } from '@pyreon/primitives'

export function Clip() {
  return (
    <Video
      src="https://example.com/clip.mp4"
      autoPlay
      muted
      loop
      controls={false}
      width={320}
      height={180}
    />
  )
}
```

- **Web**: `<video>`. Browsers only allow muted autoplay reliably, so pair
  `autoPlay` with `muted`.
- **iOS**: `PyreonVideoPlayer(url:)`, which wraps AVKit's `VideoPlayer`, plus a
  `.frame` for the size.
- **Android**: `PyreonVideoPlayer(url = …)`, which wraps a Media3 ExoPlayer.
- The same literal-value rule as `Audio` applies on native.

### Icon

A named icon. The name is the same on every platform; each target maps it to
its own icon set.

| Prop | Type | Default |
| --- | --- | --- |
| `name` | `string` (required) | — |
| `size` | `'sm' \| 'md' \| 'lg'` | `'md'` |
| `color` | color token | inherits the text colour on web |

```tsx
// @check
import { Inline, Icon, Text } from '@pyreon/primitives'

export function Rating() {
  return (
    <Inline gap="xs" align="center">
      <Icon name="star" color="warning" size="sm" />
      <Text>4.8</Text>
    </Inline>
  )
}
```

- **Web**: `<svg><use href="#star" /></svg>`, sized 16 / 20 / 24 px. The
  package ships **no icon set**: add an SVG sprite with `<symbol id="star">`
  to your page once. Icons are `aria-hidden` unless you pass an `aria-*` attribute.
- **iOS**: an SF Symbol, `Image(systemName:)`, with `.imageScale(.small /
  .medium / .large)`.
- **Android**: a Material icon, `Icon(imageVector = Icons.Filled.…)`, sized
  16 / 20 / 24 dp.
- The names with an entry on both platforms: `add`, `arrow-back`, `arrow-down`,
  `arrow-forward`, `arrow-up`, `account`, `calendar`, `cart`, `check`,
  `check-circle`, `close`, `delete`, `edit`, `email`, `exit`, `face`,
  `favorite`, `favorite-outline`, `home`, `info`, `list`, `location`, `lock`,
  `menu`, `more`, `notifications`, `person`, `phone`, `play`, `refresh`,
  `search`, `send`, `settings`, `share`, `star`, `thumb-up`, `warning`. Any
  other name is passed to iOS as a raw SF Symbol name and shows a warning
  placeholder on Android, and the compiler warns.

## Interaction

### Button

A button with the platform's own styling.

| Prop | Type | Default |
| --- | --- | --- |
| `onPress` | `() => void` (required) | — |
| `variant` | `'primary' \| 'secondary' \| 'ghost' \| 'danger'` | `'primary'` |
| `disabled` | `boolean` | `false` |

```tsx
// @check
import { Inline, Button } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function Actions() {
  const saving = signal(false)
  return (
    <Inline gap="sm">
      <Button onPress={() => saving.set(true)} disabled={saving()}>Save</Button>
      <Button variant="ghost" onPress={() => saving.set(false)}>Cancel</Button>
    </Inline>
  )
}
```

| Variant | Web | iOS | Android |
| --- | --- | --- | --- |
| `primary` | filled blue `<button>` | default `Button` | `Button` |
| `secondary` | white with a grey border | `.buttonStyle(.bordered)` | `OutlinedButton` |
| `ghost` | text only | `.buttonStyle(.plain)` | `TextButton` |
| `danger` | filled red | `.buttonStyle(.borderedProminent).tint(.red)` | `Button` in `colors.error` |

`disabled` becomes the `disabled` attribute on web, `.disabled(…)` on iOS and
`enabled = !…` on Android. Note that `primary` on iOS is SwiftUI's default
button, which is tinted text rather than a filled button.

### Press

Makes anything tappable, with no button styling of its own. Use it for
clickable cards and custom controls.

| Prop | Type |
| --- | --- |
| `onPress` | `() => void` (required) |
| `onLongPress` | `() => void` |
| `onSwipeLeft`, `onSwipeRight` | `() => void` |
| `disabled` | `boolean` |

```tsx
// @check
import { Press, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function SwipeCard() {
  const last = signal('none')
  return (
    <Press
      onPress={() => last.set('tap')}
      onLongPress={() => last.set('long press')}
      onSwipeLeft={() => last.set('swipe left')}
      onSwipeRight={() => last.set('swipe right')}
    >
      <Stack padding={4} background="surface" radius="md">
        <Text>Last gesture: {last()}</Text>
      </Stack>
    </Press>
  )
}
```

- **Web**: `<div role="button" tabindex="0">`. Enter and Space trigger
  `onPress`. A long press fires after holding for 500ms. A swipe is a mostly
  horizontal drag of at least 40px, and a swipe does not also count as a tap.
- **iOS**: `Button(action:) { … }.buttonStyle(.plain)`, plus a
  `LongPressGesture(minimumDuration: 0.5)` and a high-priority `DragGesture`
  for the swipes (same 40pt rule).
- **Android**: `Box(Modifier.combinedClickable(onClick, onLongClick))` (or
  `Modifier.clickable`) plus `detectHorizontalDragGestures` for the swipes
  (same 40dp rule).

### Gesture

Reports continuous gestures (pan, pinch and rotate) so their values can drive
content. Discrete gestures (tap, long press, swipe) belong on `Press`.

| Prop | Type |
| --- | --- |
| `onPan` | `(e: { dx, dy, x, y, phase }) => void` |
| `onPinch` | `(e: { scale, centerX, centerY, phase }) => void` |
| `onRotate` | `(e: { degrees, phase }) => void` |

Every value is cumulative since the gesture began: `dx`/`dy` are the
translation so far, `scale` is `1` until the fingers move apart, and `degrees`
is positive clockwise. `x`/`y` and `centerX`/`centerY` are in the region's own
coordinates. Each gesture delivers one `'start'`, any number of `'change'`,
then one `'end'`, including when the system cancels it. Pinch and rotate begin
only once two pointers are down.

```tsx
// @check
import { Gesture, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function FloorPlan() {
  const zoom = signal(1.0)
  const baseZoom = signal(1.0)
  const x = signal(0.0)
  const baseX = signal(0.0)
  return (
    <Gesture
      onPinch={(e) => {
        zoom.set(baseZoom() * e.scale)
        if (e.phase === 'end') baseZoom.set(zoom())
      }}
      onPan={(e) => {
        x.set(baseX() + e.dx)
        if (e.phase === 'end') baseX.set(x())
      }}
    >
      <Stack translateX={x()} scale={zoom()} padding={4} background="muted">
        <Text>Drag or pinch</Text>
      </Stack>
    </Gesture>
  )
}
```

Put the transform on a child, as above, not on the `Gesture` itself. The values
are measured in the region's own coordinates, so transforming the region feeds
each update back into the next one (the compiler warns about this).

- **Web**: a `<div style="touch-action: none">` driven by pointer events.
  Pointer capture is taken only once a gesture passes the 10px slop, so a
  button inside the region still receives its click.
- **iOS**: `PyreonGesture { … }`: a simultaneous `DragGesture`,
  `MagnifyGesture` and `RotateGesture`. Only the gestures you pass a handler
  for take part.
- **Android**: `PyreonGesture { … }`: one `pointerInput` loop over
  `calculatePan`, `calculateZoom` and `calculateRotation`, which consumes the
  pointer only past the platform touch slop (so a `verticalScroll` around it
  does not also scroll).

During a two-finger gesture the pan follows the centre point of the fingers on
web and Android, and the first finger on iOS, because SwiftUI's `DragGesture`
tracks a single touch.

### Canvas

A fixed-size vector drawing surface. Its children are the shape primitives,
drawn in source order (later ones on top) in the canvas's own coordinates:
`(0, 0)` is the top-left corner, y points down, and units are px on the web,
pt on iOS and dp on Android. Anything outside the canvas is clipped.

| Shape | Props |
| --- | --- |
| `CanvasRect` | `x`, `y`, `width`, `height`, `radius?` |
| `CanvasCircle` | `cx`, `cy`, `r` |
| `CanvasLine` | `x1`, `y1`, `x2`, `y2` (stroke only) |
| `CanvasPath` | `d`: SVG path data, every command (M L H V C S Q T A Z, absolute and relative) |
| `CanvasText` | `x`, `y` (the top-left of the text), `size?` (default 14), text as children |

Every shape takes `fill`, `stroke` and `strokeWidth` (`CanvasLine` and
`CanvasText` take only the ones that apply). A colour is a theme token or a
`#hex` literal. A shape with neither `fill` nor `stroke` is filled with the
`text` colour, and a stroke defaults to a width of 1.

```tsx
// @check
import { Canvas, CanvasCircle, CanvasPath, CanvasRect, CanvasText } from '@pyreon/primitives'
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export function SeatMap() {
  const taken = signal([{ id: 1, x: 40 }, { id: 2, x: 80 }])
  return (
    <Canvas width={240} height={140} background="surface">
      <CanvasRect x={10} y={10} width={220} height={30} radius={6} fill="muted" />
      <CanvasText x={90} y={18} size={12}>Stage</CanvasText>
      <For each={taken()} by={(s) => s.id}>
        {(s) => <CanvasCircle cx={s.x} cy={90} r={10} fill="danger" />}
      </For>
      <CanvasPath d="M10 130 L230 130" stroke="text" strokeWidth={2} />
    </Canvas>
  )
}
```

Shapes are ordinary JSX children, so `For`, `Show` and signal-driven props such
as `d={trail()}` work inside a canvas. To make a drawing pannable and zoomable,
put the canvas inside a [`Gesture`](#gesture) and drive its transform props.

- **Web**: a `position: relative` box; each shape is its own absolutely
  positioned `<svg>` layer (so shapes can sit next to `For` and `Show`).
- **iOS**: `PyreonCanvas { … }`, a clipped top-leading `ZStack` of SwiftUI
  `Path`s. `CanvasPath` data is parsed by the runtime, arcs included.
- **Android**: `PyreonCanvas { … }`, a clipped `Box` of Compose `Canvas` draw
  layers. `CanvasPath` data goes through androidx's `PathParser`.

Text inside a canvas is `CanvasText`. A plain `Text` would be laid out rather
than placed at coordinates. For a static vector asset, a `CanvasPath` with the
asset's path data is the multiplatform option; `Image` does not render SVG
files on native.

### Link

Navigation to another route.

| Prop | Type |
| --- | --- |
| `to` | `string` (required) |
| `external` | `boolean` |

```tsx
// @check
import { Link, Text, init } from '@pyreon/primitives'

// Once, at app start: send internal links through your router.
init({ navigate: (to) => history.pushState(null, '', to) })

export function Nav() {
  return (
    <Link to="/about">
      <Text color="primary">About us</Text>
    </Link>
  )
}
```

- **Web**: a real `<a href>`, so it works without JavaScript and can be opened
  in a new tab. This package does not depend on a router: call
  `init({ navigate })` once and ordinary left clicks go through your
  `navigate` function instead. Clicks with a modifier key are left to the
  browser. `external` renders `target="_blank" rel="noopener noreferrer"`.
- **iOS**: `PyreonLink("/about") { … }`, a button that pushes the path onto the
  app's native router (`@pyreon/native-router-swift`, iOS 17+).
- **Android**: `PyreonLink("/about") { navigate -> Box(Modifier.clickable { navigate() }) { … } }`
  from `@pyreon/native-router-kotlin`.
- **The text in it**: `style={{ color: '#2563eb', fontWeight: 'bold' }}` on the
  link reaches its text on all three platforms: `color`, `fontSize`,
  `fontWeight`, `fontStyle` and `letterSpacing`. A `<Text>` in the link with a
  color or a size of its own keeps it. On iOS and Android a color is `#hex`,
  `rgb()` or `rgba()`, and the build names what it can't write.
- **Not on native**: `external` is ignored on iOS and Android, and the compiler
  warns. The link still pushes the URL onto the in-app router. To open a
  website, keep `const linking = useLinking()` (from `@pyreon/hooks`) in the
  component and call `linking.openUrl(url)`.

## Input

### Field

A single-line text input, or a date / time picker (see [Dates and times](#dates-and-times)).

| Prop | Type | Default |
| --- | --- | --- |
| `value` | `string` (or a signal read) (required) | — |
| `onChangeText` | `(next: string) => void` (required) | — |
| `kind` | `'text' \| 'number' \| 'password' \| 'email' \| 'search' \| 'tel' \| 'url' \| 'date' \| 'time' \| 'datetime'` | `'text'` |
| `placeholder` | `string` | — |
| `disabled` | `boolean` | `false` |
| `onSubmit` | `() => void` (not on date kinds) | — |
| `min` / `max` | `string` in the kind's value format (date kinds only) | — |

```tsx
// @check
import { Stack, Field, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function EmailForm() {
  const email = signal('')
  const sent = signal(false)
  return (
    <Stack gap="sm">
      <Field
        kind="email"
        placeholder="you@example.com"
        value={email()}
        onChangeText={(t) => email.set(t)}
        onSubmit={() => sent.set(true)}
      />
      <Text>{sent() ? 'Sent!' : ''}</Text>
    </Stack>
  )
}
```

| `kind` | Web `type` | iOS | Android |
| --- | --- | --- | --- |
| `text` | `text` | `TextField` | `TextField` |
| `password` | `password` | `SecureField` | `PasswordVisualTransformation()` |
| `email` | `email` | `.keyboardType(.emailAddress)` | `KeyboardType.Email` |
| `number` | `number` | `.numberPad` | `KeyboardType.Number` |
| `tel` | `tel` | `.phonePad` | `KeyboardType.Phone` |
| `url` | `url` | `.URL` | `KeyboardType.Uri` |
| `search` | `search` | `.webSearch` | `KeyboardType.Text` |

`onSubmit` runs on Enter on the web, `.onSubmit` on iOS, and the keyboard's
Done action on Android (`ImeAction.Done`). **Both `value` and `onChangeText`
are required on native.** Without them the element can't be lowered and the
compiler warns.

#### Dates and times

`kind="date"`, `kind="time"` and `kind="datetime"` turn the field into the
platform's own picker. The value is the same zone-free wall-clock **string** an
`<input type="date" | "time" | "datetime-local">` produces, on every target:

| `kind` | Value format | Example | Web `type` | iOS | Android |
| --- | --- | --- | --- | --- | --- |
| `date` | `YYYY-MM-DD` | `"2026-10-22"` | `date` | `DatePicker` (`.date`) | Material 3 `DatePickerDialog` |
| `time` | `HH:mm` (24-hour) | `"09:30"` | `time` | `DatePicker` (`.hourAndMinute`) | Material 3 `TimePicker` |
| `datetime` | `YYYY-MM-DDTHH:mm` | `"2026-10-22T09:30"` | `datetime-local` | `DatePicker` (both) | date dialog, then time dialog |

- `''` means **no value**. The web input is then empty; natively the field shows
  the `placeholder` (or the locale's date pattern) and a tap starts at the
  current date or time. A clear button returns it to `''`.
- `min` / `max` are strings in the SAME format and bound what can be picked. A
  static bound in the wrong format (or a date that does not exist, like
  `"2026-02-30"`) is ignored by a browser, so the compiler drops it on iOS and
  Android too, with a named warning. `min` after `max` is kept but named.
- There is no time zone: the string is the wall-clock value the user picked,
  read in the device's zone. Convert to an instant yourself if you need one.
- **Android caveat:** Material's time picker cannot disable hours, so a time
  bound is applied when the choice is confirmed (an out-of-range time snaps to
  the bound). iOS stops the wheel at the bound, and the web marks it invalid.
- `onSubmit` is not allowed on a date kind (a picker has no keyboard submit) —
  the types forbid it and the compiler names it.

```tsx
// @check
import { Stack, Field, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function Booking() {
  const day = signal('')
  return (
    <Stack gap="sm">
      <Field
        kind="date"
        placeholder="Pick a day"
        min="2026-01-01"
        max="2026-12-31"
        value={day()}
        onChangeText={(d) => day.set(d)}
      />
      <Text>{day() === '' ? 'No day yet' : day()}</Text>
    </Stack>
  )
}
```

### Toggle

An on/off switch.

| Prop | Type |
| --- | --- |
| `value` | `boolean` (or a signal read) (required) |
| `onChange` | `(next: boolean) => void` (required) |
| `disabled` | `boolean` |

```tsx
// @check
import { Inline, Toggle, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function WifiSetting() {
  const on = signal(true)
  return (
    <Inline gap="sm" align="center">
      <Toggle value={on()} onChange={(v) => on.set(v)} accessibilityLabel="Wi-Fi" />
      <Text>Wi-Fi is {on() ? 'on' : 'off'}</Text>
    </Inline>
  )
}
```

- **Web**: `<input type="checkbox" role="switch">`.
- **iOS**: `Toggle("", isOn: $on).labelsHidden()` (sized to the switch, like the web checkbox and the Compose `Switch`). **Android**: `Switch(checked = on, onCheckedChange = …)`.

### Select

A single choice from a list, with each platform's own picker: a `<select>` on
the web, a menu-style `Picker` on iOS, a Material 3 exposed dropdown on Android.

| Prop | Type |
| --- | --- |
| `value` | `string` (or a signal read) (required) — the chosen option's `value`; `''` selects nothing |
| `options` | `SelectOption[]` — `{ value: string; label: string; disabled?: boolean }` (required) |
| `onChange` | `(next: string) => void` (required) |
| `placeholder` | `string` — shown while nothing is selected |
| `disabled` | `boolean` |

A value that no option has selects nothing, and the placeholder is shown in its
place on every target (blank without one). The placeholder cannot be chosen
again once something is, and a `disabled` option is listed but not selectable.
Every choice the user makes goes through `onChange`; the control shows whatever
`value` you pass back.

```tsx
// @check
import { Stack, Select, Text } from '@pyreon/primitives'
import type { SelectOption } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function FruitPicker() {
  const fruit = signal('')
  const options = signal<SelectOption[]>([
    { value: 'apple', label: 'Apple' },
    { value: 'durian', label: 'Durian', disabled: true },
  ])
  return (
    <Stack gap="sm">
      <Select value={fruit()} options={options()} onChange={(v) => fruit.set(v)} placeholder="Pick a fruit" />
      <Text>{fruit() || 'nothing yet'}</Text>
    </Stack>
  )
}
```

On native, a list typed `SelectOption[]` reaches the runtime as it is. A list of
your own type is mapped to it, which reads `value`, `label` and — when your type
declares it — `disabled`; a type without `value` and `label` is a named compiler
warning.

- **Web**: `<select>`, with a disabled empty `<option>` carrying the placeholder.
- **iOS**: `PyreonSelect` — `Picker(selection:…).pickerStyle(.menu)`. **Android**: `PyreonSelect` — `ExposedDropdownMenuBox` with a read-only field.

### Modal

A dialog shown over the page.

| Prop | Type |
| --- | --- |
| `open` | `boolean` (or a signal read) (required) |
| `onClose` | `() => void` (required) |

```tsx
// @check
import { Stack, Button, Modal, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function ConfirmDelete() {
  const open = signal(false)
  return (
    <Stack>
      <Button variant="danger" onPress={() => open.set(true)}>Delete</Button>
      <Modal open={open()} onClose={() => open.set(false)}>
        <Stack gap="md" padding={4}>
          <Text>Delete this item?</Text>
          <Button onPress={() => open.set(false)}>Cancel</Button>
        </Stack>
      </Modal>
    </Stack>
  )
}
```

- **Web**: the browser's `<dialog>`, opened with `showModal()`. That gives you
  focus trapping, a backdrop and top-layer stacking for free. Pressing Escape
  or clicking the backdrop calls `onClose`; the dialog does not close itself,
  so your `open` signal stays accurate.
- **iOS**: a `.sheet(isPresented:)` attached to an invisible anchor view.
  Swiping the sheet down calls `onClose`.
- **Android**: `if (open) { Dialog(onDismissRequest = onClose) { … } }`.

## Navigation

App-structure primitives: a tab bar and a list/detail split. Both are
router-agnostic, like `<Link>` — the selected tab and the visible pane are
signals you own, so a tab can hold any screen. A `<Tabs>` can also be bound to
a router with per-tab back stacks (`<Tabs router={router}>`, below).

### Tabs

Top-level tab navigation. The children are `<Tab>` entries, each holding that
tab's content.

| Prop | Type |
| --- | --- |
| `value` | `string` (or a signal) — required unless `router` is passed |
| `onChange` | `(next: string) => void` — required unless `router` is passed |
| `router` | a router created with `createRouter({ tabs })` — selection follows the router (see below) |

| `<Tab>` prop | Type |
| --- | --- |
| `value` | `string` literal (required) |
| `label` | `string` (required) |
| `icon` | a canonical [`Icon`](#icon) name |
| `data-testid` | identifies the bar item (web button, Android item) |

```tsx
// @check
import { Stack, Tabs, Tab, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function AppShell() {
  const tab = signal('feed')
  return (
    <Tabs value={tab()} onChange={(v) => tab.set(v)}>
      <Tab value="feed" label="Feed" icon="home">
        <Stack padding={4}><Text>Your feed</Text></Stack>
      </Tab>
      <Tab value="me" label="Me" icon="person">
        <Stack padding={4}><Text>Your profile</Text></Stack>
      </Tab>
    </Tabs>
  )
}
```

A tab mounts the first time it is selected and then **stays mounted** while
another tab is shown, so its local state, typed text and scroll position
survive switching away and back — on every target.

- **Web**: the WAI-ARIA tabs pattern (`tablist`, `tab` with `aria-selected`
  and a roving `tabindex`, `tabpanel`; arrow keys, Home and End select). A
  bottom bar below 600px of viewport width, a side rail at 600px and wider.
- **iOS**: `TabView(selection:)`. On iOS 18+ it uses the `Tab` API with
  `.sidebarAdaptable`, so iPad can turn the bar into a sidebar. Tab bar buttons
  carry no identifier in SwiftUI; select them by label in UI tests.
- **Android**: Material `BottomNavigation` below 600dp of window width,
  `NavigationRail` at 600dp and wider — the same breakpoint as `useSizeClass()`.

The native tab bar is built at compile time, so write each `<Tab>` out with a
literal `value` (no `<For>`); anything else is dropped with a warning. A signal
typed by a string-literal union (`signal<'feed' | 'me'>('feed')`) works too: it
becomes a native enum.

#### Tabs with their own back stacks

With a signal-bound `<Tabs>`, a route pushed from inside a tab uses the
router's single stack, so on iOS and Android it covers the tab bar. For a
tab-bar app where every tab keeps its own stack, configure `tabs` on the router
and pass it to `<Tabs router>`, with a `<RouterView />` in each `<Tab>`:

```tsx
<RouterProvider router={router}>
  <Tabs router={router}>
    <Tab value="feed" label="Feed" icon="home"><RouterView /></Tab>
    <Tab value="me" label="Me" icon="person"><RouterView /></Tab>
  </Tabs>
</RouterProvider>
```

Each `<Tab value>` names one of the router's `tabs`. A push from inside a tab
stays in that tab (the tab bar stays visible), switching tabs keeps every stack,
and tapping the active tab pops it to its root. On iOS each tab is its own
`NavigationStack` inside the `TabView`; on Android the system Back pops the
active tab first. See [Tab stacks](/docs/router#tab-stacks) for how navigation
and browser history map onto the stacks.

### Split

A list/detail layout. `sidebar` is the list; the children are the detail.

| Prop | Type |
| --- | --- |
| `sidebar` | JSX (required) |
| `showDetail` | `boolean` (or a signal read) (required) |
| `onBack` | `() => void` (required) |
| `backLabel` | `string` — web only, the narrow-window back button text (default `Back`) |

```tsx
// @check
import { Button, Split, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function Inbox() {
  const picked = signal('')
  return (
    <Split
      sidebar={
        <Stack gap={2} padding={4}>
          <Button onPress={() => picked.set('Welcome')}>Welcome</Button>
          <Button onPress={() => picked.set('Invoice')}>Invoice</Button>
        </Stack>
      }
      showDetail={picked() !== ''}
      onBack={() => picked.set('')}
    >
      <Stack padding={4}><Text>{picked() === '' ? 'Pick a message' : picked()}</Text></Stack>
    </Split>
  )
}
```

At 600px/dp of window width and wider both panes show side by side, so render
a placeholder detail for "nothing selected". Below it exactly one pane shows:
the sidebar, or the detail while `showDetail` is true. Going back calls
`onBack` — the web back button, the iOS navigation back button or swipe-back,
the Android system back gesture.

- **Web**: two columns at 600px+; one pane below, with a back button that
  takes focus when the detail opens.
- **iOS**: `NavigationSplitView` in a regular-width window; in a compact one
  the detail is pushed onto a navigation stack. Inside a `RouterProvider` it
  reuses the router's stack (SwiftUI does not support nested stacks) and lays
  wide windows out as two plain panes.
- **Android**: two panes at 600dp+; one pane below, with `BackHandler`
  calling `onBack`.

## Animation

Import both from `@pyreon/primitives`. The versions in `@pyreon/runtime-dom`
are web-only and the native compiler flags them.

### Transition

Animates its children in and out as `show` changes.

| Prop | Type | Default |
| --- | --- | --- |
| `show` | `boolean` (or a signal read) (required) | — |
| `name` | `'fade' \| 'scale' \| 'scaleIn' \| 'slideUp' \| 'slideDown' \| 'slideLeft' \| 'slideRight'` (kebab-case such as `'slide-up'` also works) | `'fade'` |
| `duration` | `number` (ms) | `300` |
| `easing` | `'linear' \| 'ease-in' \| 'ease-out' \| 'ease-in-out'` | `'ease-in-out'` |
| `enterDuration`, `leaveDuration` | `number` (ms) | `duration` |
| `enterEasing`, `leaveEasing` | easing | `easing` |

```tsx
// @check
import { Stack, Button, Text, Transition } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function Toast() {
  const visible = signal(false)
  return (
    <Stack gap="sm">
      <Button onPress={() => visible.set(!visible())}>Toggle</Button>
      <Transition show={visible()} name="slideUp" enterDuration={150} leaveDuration={400}>
        <Text>Saved</Text>
      </Transition>
    </Stack>
  )
}
```

- **Web**: a wrapper `<div>` whose `opacity` and `transform` use CSS transitions.
- **iOS**: `ZStack { if show { Group { … }.transition(…) } }` with
  `.animation(…, value: show)`. `slideUp` is `.move(edge: .bottom)` combined
  with a fade. Separate enter/leave settings use `.asymmetric(insertion:removal:)`.
- **Android**: `AnimatedVisibility(visible = show, enter = …, exit = …)` with
  `tween` specs.
- On native, the durations must be literal numbers. Other values fall back to
  the default, and the compiler warns.

### TransitionGroup

Animates its own height when the list inside it grows or shrinks. It takes
only children.

```tsx
// @check
import { For } from '@pyreon/core'
import { Stack, Button, Text, TransitionGroup } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function GrowingList() {
  const items = signal<string[]>([])
  return (
    <Stack gap="sm">
      <Button onPress={() => items.set([...items(), `Item ${items().length + 1}`])}>Add</Button>
      <TransitionGroup>
        <For each={items()} by={(i) => i}>
          {(i) => <Text>{i}</Text>}
        </For>
      </TransitionGroup>
    </Stack>
  )
}
```

- **Web**: a wrapper whose height is measured with `ResizeObserver` and
  animated over 300ms.
- **iOS**: `VStack { … }.animation(.default, value: items.count)`.
- **Android**: `Column(Modifier.animateContentSize())`.

## WebView

Shows web content inside a native app: an inline HTML string or a page. This is
how a native app can use web-only components (ECharts, code editors, rich
tables). `data` is sent into the page and `onMessage` receives strings the
page sends back.

| Prop | Type |
| --- | --- |
| `html` | `string` (takes precedence over `src`) |
| `src` | bundled asset name, or an `http(s)` URL |
| `data` | any JSON value, re-sent when it changes |
| `onMessage` | `(message: string) => void` |
| `domStorage` | `boolean`, default `true`; native only, literal value |
| `grow` | `boolean`, default `false`; literal value on native |
| `onLoad` | `() => void`, each time the page finishes loading |
| `onError` | `(error: WebViewError) => void`, when the page fails to load; native only |
| `reloadKey` | `string \| number`; a change loads the page again |
| `backNavigation` | `boolean`, default `true` with `grow`, else `false`; native only |
| `onDownload` | `(download: { url, filename, mimeType }) => void`; native only |
| `onDownloadError` | `(error: { url, filename, message, reason }) => void`; native only |
| `saveDownloads` | `boolean`, default `true`; native only, literal value |

```tsx
// @check
import { WebView } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function ChartHost() {
  const points = signal([3, 1, 4, 1, 5])
  const clicked = signal('')
  return (
    <WebView
      src="chart.html"
      data={points()}
      onMessage={(m) => clicked.set(m)}
      data-testid="chart"
    />
  )
}
```

- **Web**: an `<iframe>` (`srcdoc` for `html`), full width and height.
- **iOS**: `PyreonWebView(…)` on `WKWebView`. **Android**: `PyreonWebView(…)`
  on Android's `WebView`. On both, `data` is JSON-encoded and pushed into the
  page without reloading it.
- **DOM storage**: `localStorage` works in the hosted page by default. Android's
  WebView ships with it disabled, so the host turns it on; pass
  `domStorage={false}` to opt out (iOS uses a non-persistent data store, since
  WebKit cannot switch Web Storage off). Storage is per origin; every page
  loaded with inline `html` shares the app's `file:///android_asset/` origin on
  Android, so give a page that needs isolated storage a `src`.
- **Renderer loss**: the page runs in a separate process (Android's renderer,
  iOS's web content process), which the system can reclaim and a page can
  crash. The host then loads the page again (on Android in a new view) instead
  of going blank, or on Android instead of letting WebView end the whole app.
  Losses less than 60 seconds apart count as in a row: each one after the
  first waits twice as long before reloading (1 s, 2 s, … up to 30 s), and
  after the third crash in a row the view stays **empty** and logs a
  `[Pyreon] <WebView>` warning. On Android every WebView in the app shares the
  renderer, so that can empty several views at once, including ones whose
  page did not cause it. An empty view stays empty until its `html`, `src` or
  `reloadKey` changes: a new value loads it and starts a fresh count. When the
  host gives up it calls `onError` with `kind: 'crash'`. iOS does not say
  whether its process crashed or was reclaimed, so every termination counts
  towards the cap there.
- **Load errors and retry**: `onLoad` runs each time the page (the main frame)
  finishes loading a document, the first one and every page the user follows
  inside the view. `onError` gets a `WebViewError` when the page fails to load:
  `kind` is `'load'` (offline, DNS failure, connection refused, TLS), `'http'`
  (the server answered 400 or more; `code` is the status) or `'crash'` (above).
  A download that could not be saved is not a load failure: it goes to
  `onDownloadError` (see Downloads below).
  `code` is otherwise the platform's error code and `description` its message,
  so branch on `kind`. A failed image or request inside the page is not
  reported, and neither is a cancelled navigation. To retry, change
  `reloadKey`: setting the same `src` again is not a change, so nothing would
  reload. On Android the system error page stays under your own screen; on iOS
  the view is blank. On the web `onLoad` is the `<iframe>`'s `load` event and
  `onError` is never called, because a browser does not tell the page that an
  `<iframe>` failed to load.

  ```tsx
  // @check
  import { Show } from '@pyreon/core'
  import { Button, Stack, Text, WebView } from '@pyreon/primitives'
  import { signal } from '@pyreon/reactivity'

  export function Support() {
    const failed = signal(false)
    const attempt = signal(0)
    return (
      <Stack>
        <Show when={() => failed()}>
          <Text>Support can't be reached.</Text>
          <Button
            onPress={() => {
              failed.set(false)
              attempt.update((n) => n + 1)
            }}
          >
            Try again
          </Button>
        </Show>
        <WebView
          src="https://support.example/"
          grow
          reloadKey={attempt()}
          onLoad={() => failed.set(false)}
          onError={() => failed.set(true)}
        />
      </Stack>
    )
  }
  ```

- **Back navigation**: a `grow` web view is usually a whole screen the user
  navigates inside, so by default system Back on Android goes back in the
  page's history while there is one (at the first page Back leaves the screen
  as before), and iOS turns on the edge swipe back and forward. Set
  `backNavigation={false}` to turn that off, or `backNavigation` to turn it on
  for a view without `grow`. The web ignores the prop: the browser's own Back
  already walks an `<iframe>`'s history. When the app gives the view a new
  `html`, `src` or `reloadKey`, that page starts a new history: Back and the
  swipe never return to the page the app replaced. A web view in a hidden tab
  (`<Tabs>` keeps visited tabs alive) never takes Back from the visible tab.
- **Handler types**: `WebViewError` is exported for annotating a named handler
  (`function report(e: WebViewError) { … }`); both native runtimes declare it as
  an alias of their `PyreonWebViewError`.
- **Downloads (native)**: when the page starts a download (an `<a download>`
  link, including the `blob:` and `data:` URLs a page builds for an export, a
  `Content-Disposition: attachment` response, or a file type the engine cannot
  display), the host saves the file where the user can find it and calls
  `onDownload` with the URL, a safe file name (one path component, at most 255
  UTF-8 bytes, bidi controls removed) and the MIME type:

  | | `http(s)` | `blob:` / `data:` |
  | --- | --- | --- |
  | iOS | WebKit fetches it, then the share sheet (Save to Files, AirDrop, …) | same |
  | Android | `DownloadManager` → Downloads, with the system notification | `blob:` streamed from the page, `data:` decoded by the host, then the system "save as" picker |

  Only the page the app loaded can download, and only for the user: a
  download must come from the MAIN frame on the host's origin, after a tap or
  key press there (each one allows a single download), and one at a time. A
  download from an iframe (an ad), without a gesture, or while another is in
  flight is refused with a `[Pyreon] <WebView>` log, and `onDownload` is not
  called. `onDownload` fires once the file is ready to hand over. A download
  that cannot be fetched, read or saved is never silent: `onDownloadError`
  gets its `url`, `filename`, a `message` and a `reason` (`'csp'`,
  `'unreadable'`, `'too-large'`, `'fetch'`, `'storage'`, `'save'` or
  `'navigated'`), and the host logs a `[Pyreon] <WebView>` warning whether or
  not you pass the prop. It is never an `onError`: the page itself is fine.
  On Android an `http(s)` download reaches `onDownload` once `DownloadManager`
  has queued it; if it then fails (a 404, the network, a full disk),
  `onDownloadError` follows. Dismissing the share sheet or the "save as"
  picker, or cancelling the system download, is the user's choice and is not
  reported.

  `saveDownloads={false}` turns the saving off, so every allowed download only
  reaches `onDownload` (as it starts) and the app decides (open an `http(s)`
  URL itself, ignore it, or ask the page for the content over `onMessage`).
  Nothing is written where the user can see it without the user choosing it.
  On Android the page's cookies go only to its own origin (the host follows
  redirects itself before `DownloadManager` gets the URL), a `blob:` link is
  taken as it is clicked, so the usual `a.click(); URL.revokeObjectURL(url)`
  works, and a `blob:` download streams over in chunks (up to 256 MB). The
  host keeps the Blob the page passed to `URL.createObjectURL` and reads it
  with `FileReader`, so a page Content-Security-Policy with
  `connect-src 'self'` (which refuses `fetch` of a `blob:` URL) does not stop
  the download; iOS is not affected either, because WebKit reads the blob
  itself. The exception is a blob URL minted before the host's script reached
  the page (while its first scripts run) or in another frame or a worker: that
  one is read with `fetch`, so under such a policy it fails with
  `reason: 'csp'`. The host keeps at most 32 such Blobs (256 MB in all),
  oldest first, so one evicted from a page that mints many without revoking
  them through `URL.revokeObjectURL` fails the same way. Create the URL in the
  click handler, or allow `blob:` in `connect-src`. A `data:` URL is decoded
  by the host, so no CSP applies to it. A `blob:` URL a page starts downloading without clicking a link is
  refused (no gesture on a link). Before Android 10,
  `DownloadManager` saves into the app's own Downloads directory unless the
  app holds `WRITE_EXTERNAL_STORAGE`. On the web the browser downloads from
  the `<iframe>` itself, with its own UI and errors, and `onDownload`,
  `onDownloadError` and `saveDownloads` are ignored.

  ```tsx
  <WebView
    src="https://reports.example/q3"
    grow
    onDownload={(d) => lastExport.set(d.filename)}
    onDownloadError={(e) => exportFailed.set(e.reason)}
  />
  ```

- **`window.open` (Android)**: a user-tapped `window.open(url)` hands `url` to
  the system browser. `w = window.open('')` followed later by
  `w.location = url` works too, however long it takes, until the page opens
  another window or the host goes away; a window that never named a URL is
  then discarded with a `[Pyreon] <WebView>` warning.
- **Sizing**: without `grow` a web view is what an `<iframe>` with no CSS is,
  on every target: as wide as its parent and **150 high**. With `grow` it takes
  the free space of its parent `<Stack>` (height) or `<Inline>` (width) after
  the siblings, and several growing views share it equally. Outside a stack it
  fills its parent. Inside a `<Scroll>` there is no free space to take, so it
  stays 150 high (the compiler warns and drops the prop). On the web, a root
  `<Stack>` only has free height when the page gives it one (`height: 100vh`),
  which a native screen always does.

  ```tsx
  <Stack>
    <Text>Checkout</Text>
    <WebView src="https://shop.example/checkout" grow />
  </Stack>
  ```

- **Browser chrome**: what a hosted page asks of the browser around it works on
  iOS and Android, not only on the web:

  | page uses | iOS | Android |
  | --- | --- | --- |
  | `<input type="file">` | the system chooser | the document picker; the camera for `capture` (needs the scaffold's FileProvider) |
  | `alert` / `confirm` / `prompt` | a native alert | a native dialog |
  | `navigator.geolocation` | WebKit's per-site prompt | a per-site prompt, then the runtime permission |
  | `getUserMedia` | WebKit's per-site prompt | a per-site prompt, then the runtime permission |
  | `window.open`, `target="_blank"` | opened in the system browser | opened in the system browser |

  Location, camera and microphone need the app to declare them: an Info.plist
  usage string (`NSLocationWhenInUseUsageDescription`, `NSCameraUsageDescription`,
  `NSMicrophoneUsageDescription`) and the AndroidManifest permission
  (`ACCESS_FINE_LOCATION`, `CAMERA`, `RECORD_AUDIO`). The `create-multiplatform`
  scaffold lists them commented out; uncomment the ones your pages use. An
  undeclared one is refused, and Android logs which entry to add. Only
  `http(s)`, `mailto`, `tel` and `sms` links are handed to the system, so a
  hosted page cannot launch other apps through a custom scheme.
- **Origin scope**: `data` and `onMessage` belong to the page the app loaded.
  On iOS and Android the host pins the origin its own load lands on (after
  server redirects): `file://` for `html` and bundled files, otherwise the
  remote page's origin. The main frame then stays on that origin. A tapped link
  to another origin opens in the system browser, and any other navigation off
  it (a script redirect, a form post, a `data:` URL) is cancelled. Only the
  main frame of that origin receives `data` and can send messages; an iframe
  inside the page gets neither (a same-origin one can only call its parent's
  `window.pyreonPostMessage`, as on the web). The web host has the same reach,
  because a cross-origin frame is unreachable from its parent. A
  bundled `src` must not contain a `..` segment, and any other `src` must be
  an `http(s)` URL. Android also turns off file and content access outside
  the bundled assets.
- Inside the page, `connectWebHost()` from this package reads the data
  (`window.__pyreonData`, updated on each `pyreondata` event) and sends messages
  back. See the [multiplatform guide](/docs/multiplatform) for the full pattern.
- **When the bridge exists**: before the page's first script on iOS, on Android
  when the system WebView supports androidx.webkit's document-start scripts, and
  on the web for `html`. Elsewhere it appears after the page started and the
  host dispatches a `pyreonready` window event. A page posting at startup uses
  `window.pyreonPostMessage` if it is a function and otherwise waits for that
  event; `connectWebHost().emit` queues until then.

## Escape hatches

`<Web>`, `<NativeIOS>` and `<NativeAndroid>` render their children on one target
only. Use them when one platform needs a different arrangement.

```tsx
// @check
import { Stack, Text, Web, NativeIOS, NativeAndroid } from '@pyreon/primitives'

export function PlatformNote() {
  return (
    <Stack>
      <Web><Text>Running in a browser</Text></Web>
      <NativeIOS><Text>Running on iOS</Text></NativeIOS>
      <NativeAndroid><Text>Running on Android</Text></NativeAndroid>
    </Stack>
  )
}
```

- **Web**: `<Web>` renders its children without a wrapper element; the other
  two render nothing.
- **iOS** keeps only the `<NativeIOS>` branch, and **Android** only the
  `<NativeAndroid>` branch.
- The children are still ordinary primitives. You cannot write raw Swift or
  Kotlin here. For that, use
  [`useNativeModule`](/docs/multiplatform#layer-4-platform-escape-hatches).

## When to use `@pyreon/elements` instead

`@pyreon/primitives` is deliberately small and uses fixed tokens. Choose
[`@pyreon/elements`](/docs/elements) when the app is **web-only** and needs
responsive breakpoints, theme-aware CSS, pseudo-state styles or
rocketstyle-style components. Those are not available on native.

## See also

- [Multiplatform overview](/docs/multiplatform): how the compiler works, what
  runs on native, and device-test status.
- [Multiplatform pattern](/docs/patterns/multiplatform): the TypeScript subset
  that compiles to native.
- [`@pyreon/create-multiplatform`](/docs/create-multiplatform): start a new
  multiplatform app.
- [API reference](/docs/reference/primitives): the generated reference, with
  common mistakes for each API.

<BenchCallout id="primitives" />

<ComingFrom id="primitives" />

<InlineSell id="native" />

<CrossSell id="primitives" />
