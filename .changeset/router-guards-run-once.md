---
'@pyreon/router': patch
---

Every navigation guard and hook runs once per navigation, also when one of them is removed meanwhile. Guards and blockers that keep adding more of them cancel the navigation with an error that says so.
