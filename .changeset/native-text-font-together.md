---
"@pyreon/native-compiler": patch
---

A `<Text>` on iOS keeps its font, its size and its weight together, and a color in its `style` wins

SwiftUI has one font for a text, and the compiler could write two of them or an incomplete one. Now it writes one, with what the props and the `style` say. A `style` wins over a prop, as on the web and on Android.

- `<Text style={{ fontWeight: 'bold' }}>` without a `fontSize` builds. Before, the Swift code did not compile.
- `<Text weight="bold">` keeps its size. Before, it was 16 pt, and a plain text on iOS is 17 pt.
- `<Text weight="bold" style={{ fontSize: 20 }}>` is 20 pt and bold. Before, it was bold and 16 pt. And `<Text size="lg" style={{ fontWeight: 'bold' }}>` keeps its size and builds.
- `<Text font="Brand" size="lg" weight="bold">` has that size and weight. Before, it was always 17 pt and regular, also with a `fontSize` in the `style`.
- A text with a weight of its own keeps it when what stands around it has another, such as a bold link. Before, one with a size too was drawn with the weight around it.
- `<Text color="danger" style={{ color: '#0000ff' }}>` is blue, and so is a `<Heading>`. Before, the color of the prop was drawn.
- A `style` in parentheses, `style={({ color: '#0000ff' })}`, counts as one without them, on iOS and on Android. Before, the build left it out with a warning.

A font of the app is drawn in the faces that it has. With one face only, the `weight` changes nothing on iOS. With regular and bold only, iOS draws `medium` in bold.

Upgrade: none
