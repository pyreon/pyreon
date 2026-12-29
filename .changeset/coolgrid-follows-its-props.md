---
"@pyreon/coolgrid": minor
---

`Container`, `Row` and `Col` follow a signal in their layout props: `size`, `gap`, `padding`, `columns`, `gutter`, `contentAlignX`, `width` and `css`. `<Col size={wide() ? 12 : 6}>` gets a new class, and the element with its content stays. The columns and rows below follow a value that they take from the `Row` or `Container` above. Before, these props were read once, when the component was created.

A layout prop that is `undefined` now counts as not set, so the value from above is used. Before, `<Row gap={undefined}>` switched off the `gap` of the `Container`.

A grid whose props do not change appears faster: equal columns share the class that was worked out for the first one.

Upgrade: manual — where a layout prop is `undefined` to switch off the value of the `Row` or `Container` above, pass a value: `gap={0}`.
