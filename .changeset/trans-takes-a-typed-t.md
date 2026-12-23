---
'@pyreon/i18n': patch
---

`<Trans t={t}>` accepts the `t` of a typed instance (`createI18n<typeof en>()`), and `i18nKey` is then checked against its keys: a wrong key is a type error that names the nearest one. With a plain `t`, or without `t`, any key is accepted as before. `TransProps` has an optional type parameter for the keys. Types only.
