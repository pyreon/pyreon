---
'@pyreon/cli': patch
---

New `pyreon upgrade` codemod `form-register-name-last`: it moves a `name` written before a `register()` spread behind it, because `register()` returns a `name` of its own from 0.60. A form it cannot follow in the file is listed under "by hand".
