---
"@pyreon/primitives": minor
"@pyreon/native-compiler": minor
"@pyreon/native-runtime-swift": minor
---

An attribute of a primitive either reaches iOS and Android, or the build says that it does not.

`aria-label`, `aria-hidden` and `role` work on all three platforms. `role` takes `button`, `heading` and `img` on iOS and Android, and any role on the web. On the web it also replaces the role that `<Press>` and `<Toggle>` set by themselves. All three can follow a signal. One that is `undefined` or `null` is not there. Where an element has both spellings, `aria-label` and `accessibilityLabel`, the web's wins as long as it has a value, as in a browser.

```tsx
<Text role="heading" aria-label={title()}>…</Text>
<Stack aria-hidden={menuOpen()}>…</Stack>
```

They, `style`, `data-testid` and the transforms (`scale`, `rotate`, `translateX`, `translateY`) also reach a `<Modal>`, a `<Link>`, a `<TransitionGroup>` and a `<Transition>` with a duration or an easing of its own on both platforms. A `<Modal>` has them on its content.

Anything else that a native app does not get is a warning with the file, the line and what to write instead:

```text
src/App.tsx:12:7: <Text>: there is no attribute `onClick`, so iOS and Android leave it out. Put the element into `<Press onPress={…}>`.
```

`data-*`, `id` and `class` are for the page and get no warning.

For authors of native plugins: `rewriteElement` gets `report(message)`, which adds the file and the line, and `writtenValue(value)`, the value that the emitters will see.

Upgrade: manual — read the new warnings of the native build, each has its line. If you pass a `role` to `<Press>` or `<Toggle>`, it reaches the page now: remove it where you want `button` or `switch`.
