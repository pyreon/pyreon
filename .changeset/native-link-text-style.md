---
"@pyreon/native-compiler": patch
"@pyreon/native-cli": patch
---

The text in a `<Link>` has the color and the font of the link's `style` on iOS and Android, as on the web

`color`, `fontSize`, `fontWeight`, `fontStyle` and `letterSpacing` in the `style` of a link reach the text in it. A text with a color or a size of its own keeps it.

```tsx
<Link to="/news" style={{ color: '#2563eb', fontWeight: 'bold' }}>News</Link>
<Link to="/" style={{ fontWeight: isHome() ? 'bold' : undefined }}>Home</Link>
```

Before, Android left all of them out and iOS all but the color, each with a warning. A `style` in parentheses was left out as a whole.

A color that native code can't write, such as `color: 'red'`, is named as one on Android too. The warning there said that it works on iOS, and it does not.

Upgrade: none
