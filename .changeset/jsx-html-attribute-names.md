---
'@pyreon/core': minor
---

JSX accepts every attribute in the spelling of the standards: `tabindex`, `autocomplete`, `readonly`, `maxlength`, `popovertarget` and all others in HTML, and every attribute of SVG 2. The camelCase spelling (`tabIndex`) keeps working.

`<foreignObject>`, `<animate>`, `<animateMotion>`, `<animateTransform>`, `<mpath>` and `<set>` are typed as SVG elements, and the HTML attributes `autocorrect`, `writingsuggestions`, `headingoffset`, `headingreset` and a few for single elements are new.

Attributes with a fixed set of values take all values of the standard, among them `hidden="until-found"`, `popover="hint"`, `autocapitalize="none"`, `<form method="dialog">` and `crossorigin=""`.

SVG attributes with a dash, such as `marker-end` and `stroke-dasharray`, take a function that reads signals, and `null` or `false` for no attribute.

A custom element (a tag with a dash) takes any attribute, property and event. Before, everything that the element defines itself was a type error.

The global HTML attributes keep their types on it, and an app can still declare an element in `JSX.IntrinsicElements` to have its own attributes checked.

Four things no longer compile:

- **Your own declaration of a name that was missing**, when it has another type: an attribute such as `readonly` in `InputAttributes`, or a tag such as `animate` in `JSX.IntrinsicElements`. Delete the declaration.
- **A component whose props extend these types and give one of the new names another type**, for example `side?: 'top' | 'bottom'` on top of `SvgAttributes`. Leave the attribute out: `interface TipProps extends Omit<SvgAttributes, 'side'>`.
- **An object you spread into an element, with another type for one of the new names**, for example `{...{ tabindex: '-1' }}`. Write `tabindex={-1}`.
- **Reading an attribute into a type that is narrower than it**, for example `const size: string | number | undefined = props['font-size']`, or `hidden` as a plain boolean. Use the type of the attribute, `SvgAttributes['font-size']`: the value can also be a function.
