---
"@pyreon/native-compiler": patch
"@pyreon/native-router-swift": patch
"@pyreon/primitives": patch
---

A tap anywhere in the box of a `<Press>` calls `onPress` on iOS and Android, as on the web. Before, its own padding took no tap on either, and on iOS neither did its background and the empty space between its children, such as the gap of a `<Spacer>` in a row.

- On iOS the gap in a `<Link to="…">` takes the tap too.
- While a `<Press>` is pressed or disabled, the system's feedback covers its padding and background, not only its children: the dimming on iOS, the ripple on Android.
- On iOS, several children of a `<Press>` with an `active` style are in a row, as they are without one. They were laid out under each other.

Upgrade: none.
