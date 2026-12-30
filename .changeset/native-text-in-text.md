---
"@pyreon/native-compiler": minor
"@pyreon/native-cli": minor
---

A `<Text>` inside a `<Text>` or a `<Heading>` works on iOS and Android. It can have a `color`, a `size` and a `weight` of its own and takes the rest from the text around it, as on the web. It can stand in a condition and in a `<Show>`.

```tsx
<Text>
  Your order: <Text weight="bold">{open()} items</Text>
  {open() > 0 ? <Text color="warning"> not paid</Text> : null}
</Text>
```

An element that has no place in a text (an `<Icon>`, an `<Image>`, a `<Link>`, a component, a list of elements) stops the build at its line, and the message says what to write.

Upgrade: nothing to change in a build that works on iOS. A build for Android only can stop now: it showed a wrong word in the place of such an element. Put it beside the text in an `<Inline>`.
