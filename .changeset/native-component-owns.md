---
'@pyreon/native-compiler': patch
---

Plugin API: `ComponentInfo.owns(name)` tells a lowering whether a name is one of the component's props or body-level declarations. A lowering that moves a callback out of the component's body (a stored property's initializer, a `remember` block) uses it to name a callback that would no longer read the component's current value.
