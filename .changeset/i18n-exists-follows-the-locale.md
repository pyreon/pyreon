---
'@pyreon/i18n': minor
---

`i18n.exists(key)` is reactive like `t`: in an effect, a computed or JSX it runs again on a language switch and when messages load, so `<Show when={() => i18n.exists(key)}>` follows both. For one answer that does not follow, use `untrack(() => i18n.exists(key))`.

It also finds a text that has only plural forms (`items_one`, `items_other`), and takes the values of `t` (`exists(key, { count, context })`) to ask for one form.
