---
'@pyreon/compiler': patch
---

A component written as a whole `{…}` child (`<div>{<Icon />}</div>`, also inside static DOM or a fragment there) is no longer moved to module scope. The module threw while it loaded when the component was a prop, a local variable or a `const` in the same file, and it rendered the wrong component, without an error, when the file also imported one of the same name. Static DOM elements are still created once at module scope.
