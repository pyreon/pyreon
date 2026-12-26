---
"@pyreon/form": minor
---

A submit that is refused because of a field that is not on the page gets an answer. `form.error()` is set, `formMessage(form, failed)` returns your text, and the console names the field in development. What the server says about such a field becomes the message of the form.

Upgrade: manual — a form that shows the error of a field only through `form.errors()` shows the message of the form too. Bind the element with `form.errorProps(name)`, and only the error of the field is left.
