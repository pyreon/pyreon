---
"@pyreon/primitives": patch
---

On the web, every prop of every primitive follows a signal: `<Button disabled={busy()}>`, `<Text color={…}>`, `<Stack gap={…}>`, `<Field placeholder={…}>`, `<Image src={…}>`, and also `id`, `class`, `style`, `data-*`, `aria-*` and `accessibility*`. The element stays, with its focus and its content. Before, most of them kept the value they had when the primitive appeared.

A control that becomes disabled stops at once, and one that starts disabled works as soon as it no longer is: `<Button>` and `<Press>` ask `disabled` at the moment of the press.

- A change of `level` on `<Heading>` or of `multiline` on `<Field>` draws a new element.
- The timing, the easing and the `name` of a `<Transition>` count from the next animation. After an animation the element has the `opacity` and `transform` again that the app gave it.
- `onPress` of a `<Button>` is called without an argument, as its type says and as on iOS and Android.
- `<Image src={photo() ?? ''} …>` waits for its source: there is no `src` attribute until there is one. For a `<Video>` or an `<Audio>`, show the player when there is a source: `<Show when={() => clip()}>{() => <Video src={clip()!} />}</Show>`.
- A `<Press>` that is removed during a long press no longer calls `onLongPress`.

Upgrade: a handler that read the click event from `onPress` of a `<Button>`, against its type, gets nothing now. Use a plain `<button onClick={…}>` where you need the event.
