---
'@pyreon/native-router-kotlin': patch
'@pyreon/native-router-swift': patch
---

On Android and iOS the query of an address is read as on the web

On Android `?q=caf%C3%A9` was read as `cafÃ©`, and a text with `é` was written as `%E9`. So a link from the web or from an email gave the Android app a wrong text, and a link that the app made could not be read anywhere else. Both directions are UTF-8 now, for every letter and sign, emoji included.

A `%` that is not an escape stays as it is, on both platforms, and the rest of the value is read. On iOS such a value was not read at all: `a+b%` stayed `a+b%`, now it is `a b%`. An address with `%E9`, as an older version of the Android app wrote it, reads as `�`, as in `URLSearchParams`.

Upgrade: none
