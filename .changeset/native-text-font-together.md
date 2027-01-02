---
"@pyreon/native-compiler": patch
---

A `<Text>` on iOS keeps its font, its size and its weight together, and a color in its `style` wins

SwiftUI has one font for a text, and the compiler could write two of them or an incomplete one. Now it writes one, with what the props and the `style` say. A `style` wins over a prop, as on the web and on Android.

- `<Text style={{ fontWeight: 'bold' }}>` without a `fontSize` builds. Before, the Swift code did not compile.
- `<Text weight="bold" style={{ fontSize: 20 }}>` is bold, and `<Text size="lg" style={{ fontWeight: 'bold' }}>` keeps its size and builds.
- `<Text font="Brand" size="lg" weight="bold">` has that size and weight. Before, it was always 17 pt and regular, and a `fontSize` in the `style` replaced the font of the app with the one of the system.
- `<Text color="danger" style={{ color: '#0000ff' }}>` is blue, and so is a `<Heading>`. Before, the color of the prop was drawn.

A font of the app that has one face only is drawn in that face on iOS, whatever the `weight` says.

Upgrade: none
