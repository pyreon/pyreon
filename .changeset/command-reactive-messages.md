---
'@pyreon/command': patch
---

The palette's own words can follow a locale switch (#4937). Every text field of `messages` (`label`, `placeholder`, `noResults`, `loading`, `recent`, `back`, `close`) now takes a string or an accessor, like `label` and `placeholder` already did. The palette resolves it when the word is rendered or announced, so `() => i18n.t('…')` updates open and closed palettes without remaking them: the query and the page stay. `palette.messages` resolves each field when it is read. A getter in `messages` is no longer read only once, and the default dialog, `<CommandEmpty>`, `<CommandLoading>`, the Recent heading and the live region read the words reactively. Plain strings work as before. The new `PaletteMessagesInput` type is the shape `messages` accepts.

Three things to know when upgrading:

- `palette.messages` is a read-only view (typed `Readonly<PaletteMessages>`): assigning to one of its fields throws. Pass `messages` to `createPalette` or `<CommandPalette>` instead.
- A function message (`results`, `unavailable`) is called without `this`. A method that read another field through `this` should close over the value instead.
- Code that reads `options.messages?.back` (or another text field) from `PaletteOptions` or `CommandPaletteProps` now gets a string or an accessor. Read the resolved word from `palette.messages`.
