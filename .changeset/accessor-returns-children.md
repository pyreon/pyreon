---
'@pyreon/core': patch
'@pyreon/table': patch
'@pyreon/toast': patch
---

A component can end with `return () => props.children`: the type of an accessor child (`VNodeChildAccessor`) covers an accessor that returns another one, as the renderers mount it. Code that calls an accessor child itself gets the type `VNodeChild` back.
