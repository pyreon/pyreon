---
'@pyreon/i18n': patch
---

On iOS and Android a number in a translated text now reads as on the web. `t('distance', { m: meters / 4 })` wrote `5.0 m` for 20 meters and writes `5 m` now; very large and very small numbers, `NaN` and `-0` read as JavaScript writes them. This also holds for `{{count}}`. Which plural form is chosen has not changed, and a string stays as it is.
