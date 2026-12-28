---
"@pyreon/zero": minor
---

`Icon`, the components of `createIcon` and `createNamedIcon`, an SVG imported with `?component`, `ColorModeToggle` and `Meta` follow a signal in every prop. `<CheckIcon class={done() ? 'green' : 'grey'} />` changes the icon on the page, `<Icon name={iconKey()} />` shows the other glyph, and `<Meta title={post().title} />` writes the new title. Before, these props were read once, when the component was created.

Upgrade: none
