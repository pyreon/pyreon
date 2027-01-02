---
'@pyreon/charts': patch
'@pyreon/feature': patch
'@pyreon/form': patch
'@pyreon/format': patch
'@pyreon/hooks': patch
---

More props follow a signal. Each of these kept its first value:

- **form**: `<Form disabled={busy()}>` and `readOnly={…}`. Only an accessor, `disabled={busy}`, was followed. Also the `class` of `<Form>` and `<Submit>`. A form that is disabled while it submits, `disabled={form.pending}`, sends its values: `onSubmit` got an empty object.
- **feature**: `label`, `type`, `options`, `placeholder`, `class` and `inputClass` of `<feature.Field>`, so a password field can show its text. A select whose `options` change keeps the value of the form. Also `class` and `sortable` of `<feature.Table>`.
- **format**: the `style` of `<Num>`, `<DateTime>` and `<RelativeTime>`, and their `isolate` and `tabular`. A `<Num>` that starts without any of these is plain text, without an element, as before.
- **charts**: `class` and `facetColumns` of `<Chart>`.
- **hooks**: `height` and `data-testid` of `<MapView>` on the web.

Upgrade: none
