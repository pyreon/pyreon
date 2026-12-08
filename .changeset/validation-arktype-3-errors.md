---
'@pyreon/validation': patch
---

`arktypeSchema` and `arktypeField` report failures with ArkType 3. ArkType 3's error collection is a plain object with the errors in `issues`, no longer an array; the adapter required an array, so every ArkType 3 failure was read as a success and invalid input passed. Both shapes (ArkType 2 and 3) are recognised by ArkType's own brand.
