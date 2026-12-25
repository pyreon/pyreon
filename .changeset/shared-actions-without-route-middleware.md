---
'@pyreon/zero': patch
---

A server action in a shared file such as `src/actions.ts` runs in an app without route middleware, also when a page exports `action`. In an app with route middleware it is still refused with `403`, because no page says which middleware guards it.
