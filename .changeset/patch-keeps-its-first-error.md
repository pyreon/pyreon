---
'@pyreon/store': patch
---

If a `patch()` throws (from a getter in the patch object, or in the function form) and a reader of the fields it had already written throws too, `patch()` throws its own error and the other one goes to the error handler. Before, the reader's error replaced it.
