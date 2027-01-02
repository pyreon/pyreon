---
"@pyreon/native-compiler": minor
"@pyreon/native-cli": minor
---

A `<Text>` inside a `<Text>` or a `<Heading>` works on iOS and Android. It can have a `color`, a `size` and a `weight` of its own and takes the rest from the text around it, as on the web. It can stand in a condition (`? :`, `&&`, `||`, `??`) and in a `<Show>`.

```tsx
<Text>
  Your order: <Text weight="bold">{open()} items</Text>
  {open() > 0 ? <Text color="warning"> not paid</Text> : null}
</Text>
```

An element that has no place in a text (an `<Icon>`, an `<Image>`, a `<Link>`, a component, a list of elements) stops the build at its line, and the message says what to write.

Upgrade: manual — a build for iOS or Android can stop now at an element inside a text, which was shown as the name of a type before. The message names the line and what to write.
