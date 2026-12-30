---
"@pyreon/charts": patch
---

`<Chart>` follows everything it draws. A new `height`, `width`, `title`, `yTitle`, `legendPosition` or another option that only the drawing reads was not shown until the chart was drawn again for another reason, such as new data. Now the chart draws again at once.

- A signal that an accessor, a `curve` or a `format` reads changes the chart too: `<Bar y={(row) => row.price * rate()} />` follows `rate`, in the drawing, the navigator, the description and the table.
- A bar or area with a `pattern` image shows the image as soon as it has loaded.

Upgrade: none
