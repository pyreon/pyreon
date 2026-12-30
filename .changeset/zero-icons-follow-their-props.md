---
"@pyreon/zero": minor
---

`Icon`, the components of `createIcon` and `createNamedIcon`, an SVG imported with `?component`, `ColorModeToggle` and `Meta` follow a signal in every prop. `<CheckIcon class={done() ? 'green' : 'grey'} />` changes the icon on the page, `<Icon name={iconKey()} />` shows the other glyph, and `<Meta title={post().title} />` writes the new title. Before, these props were read once, when the component was created.

An icon from raw markup that has children too keeps its glyph on a page from the server. Before, the HTML of the server had the glyph only, and the page in the browser the children only.

Upgrade: an icon prop that is `undefined` counts as not given, as in other components. Before, `style={undefined}` and `fill={undefined}` took the icon's default away. A component that hands its own props on, `<CheckIcon class={props.class} style={props.style} />`, now shows an icon that fills its container when it gets no `style`. Write `style={props.style ?? null}` there to leave the default style out, and `fill={props.fill ?? null}` for the fill.
